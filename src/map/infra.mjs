// Infrastructure map: services, ports, env-var NAMES, deploy units and how they connect.
// Sources: package.json (workspaces), docker-compose, Dockerfile, systemd .service/.timer, Caddyfile, vercel.json,
// pm2 ecosystem files, .env examples and process.env usage in code. Values of env vars are never read or stored.
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { walk, matchesAny, toPosix } from '../util/common.mjs';
import { inventorySync } from '../project/inventory.mjs';
import { describeProject } from '../project/packages.mjs';

const SECRETISH = /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|API_?KEY|_KEY$|^KEY_|DSN|DATABASE_URL|CONNECTION_STRING|WEBHOOK|SALT|HASH/i;
const isEnvName = (s) => /^[A-Z][A-Z0-9_]{1,80}$/.test(s);

class Graph {
  constructor() { this.nodes = new Map(); this.edges = []; this.env = new Map(); }
  node(id, data) {
    const prev = this.nodes.get(id);
    const next = { id, ports: [], ...prev, ...data };
    if (prev?.ports || data.ports) next.ports = [...new Set([...(prev?.ports ?? []), ...(data.ports ?? [])])].sort((a, b) => a - b);
    this.nodes.set(id, next);
    return next;
  }
  edge(from, to, label = '', kind = 'uses') {
    if (from === to || this.edges.some((e) => e.from === from && e.to === to && e.label === label)) return;
    this.edges.push({ from, to, label, kind });
  }
  envVar(name, { usedBy, declaredIn }) {
    if (!isEnvName(name)) return;
    const v = this.env.get(name) ?? { name, usedBy: new Set(), declaredIn: new Set(), secret: SECRETISH.test(name) };
    if (usedBy) v.usedBy.add(usedBy);
    if (declaredIn) v.declaredIn.add(declaredIn);
    this.env.set(name, v);
  }
}

function portsFromScript(script = '') {
  const ports = [];
  for (const m of script.matchAll(/(?:--port[=\s]+|-p\s+|PORT=)(\d{2,5})\b/g)) ports.push(Number(m[1]));
  return ports;
}

const DB_DEPS = {
  postgres: ['pg', 'postgres', '@neondatabase/serverless', '@vercel/postgres', 'pg-promise', 'slonik', '@prisma/client', 'drizzle-orm/node-postgres', 'kysely', '@electric-sql/pglite'],
  sqlite: ['better-sqlite3', 'sqlite3', 'sqlite', '@libsql/client', 'bun:sqlite'],
  mysql: ['mysql', 'mysql2'],
  redis: ['redis', 'ioredis', '@upstash/redis'],
  mongodb: ['mongodb', 'mongoose'],
};

function readText(file) { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } }

function scanCodeEnv(root, dir, g, owner) {
  const files = walk(path.join(root, dir), (rel) => /\.(m?[jt]sx?|cjs)$/.test(rel) && !/\.(test|spec)\.|__tests__|\.d\.ts$/.test(rel), { maxFiles: 4000, ignore: ['tests', 'test', 'e2e', 'fixtures'] });
  const found = new Set();
  let fallbackPort = null;
  for (const rel of files) {
    const text = readText(path.join(root, dir, rel));
    for (const m of text.matchAll(/(?:process\.env|import\.meta\.env|Deno\.env\.get\()\s*(?:\.|\[\s*["'`]|\(\s*["'`]|)([A-Z][A-Z0-9_]+)/g)) found.add(m[1]);
    for (const m of text.matchAll(/\bconst\s*\{([^}]+)\}\s*=\s*process\.env\b/g)) for (const n of m[1].split(',')) found.add(n.split(':')[0].split('=')[0].trim());
    const pm = text.match(/env\.PORT\)?\s*(?:\?\?|\|\|)\s*["'`]?(\d{2,5})/);
    if (pm && !fallbackPort) fallbackPort = Number(pm[1]);
  }
  for (const name of found) g.envVar(name, { usedBy: owner });
  return { count: found.size, fallbackPort };
}

/** Packages come from the shared project reader, so names, membership and purpose match `clearview scan`. */
function scanPackages(root, g, opts) {
  const inv = inventorySync(root, { exclude: opts.ignore });
  const project = describeProject(root, inv.files.filter((f) => !matchesAny(f.path, opts.excludeGlobs ?? [])));
  const byName = new Map();
  const nodeIds = new Map();
  const names = new Map();
  for (const p of project.packages) if (p.name) names.set(p.name, (names.get(p.name) ?? 0) + 1);
  for (const p of project.packages) {
    if (p.ecosystem !== 'node' || p.membership === 'excluded') continue;
    let pkg;
    try { pkg = JSON.parse(readText(path.join(root, p.manifest))); } catch { continue; }
    const rel = p.manifest, dir = p.dir;
    const unique = names.get(p.name) === 1 ? p.name : `${p.name ?? ''} (${dir})`.trim();
    const runtimeDeps = { ...pkg.dependencies, ...pkg.optionalDependencies };
    const scripts = pkg.scripts ?? {};
    const targets = project.targets.filter((t) => t.package === p.id);
    const framework = targets.find((t) => ['web', 'api', 'desktop'].includes(t.kind))?.framework ?? null;
    const ports = [...new Set(Object.entries(scripts).filter(([k]) => /^(dev|start|serve|preview)(:.*)?$/.test(k)).flatMap(([, v]) => portsFromScript(v)))];
    const isRoot = dir === '.';
    if (isRoot && p.membership === 'root' && !targets.length) { byName.set(unique, { id: null, dir }); continue; }
    const published = targets.length > 0 && targets.every((t) => t.kind === 'library');
    if (published && !isRoot || (!targets.length && !scripts.start && !scripts.dev && !pkg.bin && !isRoot)) {
      // Libraries: keep them as small nodes so workspace dependencies stay visible.
      const id = `pkg:${unique}`;
      g.node(id, { kind: 'library', label: unique, detail: pkg.description ?? 'library', source: rel, dir });
      byName.set(unique, { id, dir });
      nodeIds.set(p.id, id);
      continue;
    }
    const id = `app:${unique}`;
    const env = scanCodeEnv(root, dir === '.' ? '' : dir, g, unique);
    if (!ports.length && env.fallbackPort) ports.push(env.fallbackPort);
    g.node(id, { kind: 'app', label: unique, framework, ports, detail: [framework, pkg.description].filter(Boolean).join(' · '), source: rel, dir });
    byName.set(unique, { id, dir });
    nodeIds.set(p.id, id);
    for (const [kind, list] of Object.entries(DB_DEPS)) {
      if (list.some((d) => runtimeDeps[d])) {
        const dbId = kind === 'sqlite' ? `db:sqlite:${unique}` : `db:${kind}`;
        g.node(dbId, { kind: 'database', label: kind === 'sqlite' ? `SQLite (${unique.split('/').pop()})` : { postgres: 'PostgreSQL', mysql: 'MySQL', redis: 'Redis', mongodb: 'MongoDB' }[kind], source: rel });
        // A driver shows that the app can connect. It does not show which tables it reads or writes.
        g.edge(id, dbId, kind === 'redis' ? 'cache driver' : 'has a driver', 'data');
      }
    }
  }
  for (const e of project.edges) if (['runtime', 'optional'].includes(e.scope) && nodeIds.has(e.from) && nodeIds.has(e.to)) g.edge(nodeIds.get(e.from), nodeIds.get(e.to), 'depends on', 'code');
  return byName;
}

function scanEnvExamples(root, g, opts) {
  const files = walk(root, (rel, name) => /^\.env(\..+)?\.(example|sample|template|dist)$|^\.env\.example$|^example\.env$/.test(name), { ignore: opts.ignore });
  for (const rel of files) {
    for (const line of readText(path.join(root, rel)).split('\n')) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]+)\s*=/);
      if (m) g.envVar(m[1], { declaredIn: rel });
    }
  }
}

function parseSystemd(text) {
  const out = {}; let section = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const s = line.match(/^\[(.+)\]$/);
    if (s) { section = s[1]; out[section] ??= {}; continue; }
    const kv = line.match(/^([A-Za-z]+)\s*=\s*(.*)$/);
    if (kv && section) (out[section][kv[1]] ??= []).push(kv[2]);
  }
  return out;
}

function scanSystemd(root, g, packages, opts) {
  const files = walk(root, (rel, name) => /\.(service|timer|socket|path)$/.test(name), { ignore: opts.ignore });
  const units = new Map();
  for (const rel of files) {
    const name = path.posix.basename(rel);
    const u = parseSystemd(readText(path.join(root, rel)));
    const kind = name.endsWith('.timer') ? 'timer' : 'unit';
    const id = `unit:${name}`;
    const exec = (u.Service?.ExecStart ?? []).join(' ');
    const envNames = (u.Service?.Environment ?? []).flatMap((e) => e.replace(/"/g, '').split(/\s+/)).map((kv) => kv.split('=')[0]);
    const ports = (u.Service?.Environment ?? []).flatMap((e) => [...e.matchAll(/\bPORT=(\d{2,5})/g)].map((m) => Number(m[1])));
    const schedule = [...(u.Timer?.OnCalendar ?? []), ...(u.Timer?.OnBootSec ?? []).map((x) => `boot+${x}`), ...(u.Timer?.OnUnitActiveSec ?? []).map((x) => `every ${x}`)].join(', ');
    g.node(id, { kind, label: name, detail: [u.Unit?.Description?.[0], schedule && `schedule ${schedule}`, exec && !kind.includes('timer') && `runs ${shortExec(exec)}`, (u.Service?.EnvironmentFile ?? []).length && `env file ${u.Service.EnvironmentFile.join(', ')}`].filter(Boolean).join(' · '), source: rel, ports, template: name.includes('@.') });
    units.set(name, { id, u, rel });
    for (const n of envNames) g.envVar(n, { usedBy: name, declaredIn: rel });
    // Unit → app: ExecStart / WorkingDirectory mentions a package folder.
    const haystack = `${exec} ${(u.Service?.WorkingDirectory ?? []).join(' ')}`;
    for (const { id: appId, dir } of packages.values()) {
      if (!appId || dir === '.') continue;
      if (haystack.includes(`/${dir}/`) || haystack.endsWith(`/${dir}`) || haystack.includes(`/${dir} `)) g.edge(id, appId, 'runs', 'deploy');
    }
  }
  for (const [name, { id, u }] of units) {
    for (const t of u.Timer?.Unit ?? (name.endsWith('.timer') ? [name.replace(/\.timer$/, '.service')] : [])) if (units.has(t)) g.edge(id, units.get(t).id, 'triggers', 'deploy');
    for (const key of ['Requires', 'Wants', 'BindsTo']) for (const dep of (u.Unit?.[key] ?? []).flatMap((x) => x.split(/\s+/))) if (units.has(dep)) g.edge(id, units.get(dep).id, key.toLowerCase(), 'deploy');
  }
  return units;
}
const shortExec = (s) => s.replace(/^[-@+!]+/, '').split(/\s+/).map((p) => p.split('/').slice(-2).join('/')).slice(0, 4).join(' ');

/**
 * Expand Caddy snippets (`(name) { … }` + `import name args`) and return the top-level site blocks.
 * Caddyfile syntax puts an opening brace at the end of a line and a closing brace on its own line, which is what
 * separates blocks from `{placeholders}`.
 */
export function parseCaddyfile(text) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*$/, '').trimEnd());
  const blocks = [];
  let depth = 0, current = null;
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    const opens = /(^|\s)\{$/.test(t) || t === '{';
    const closes = t === '}';
    if (depth === 0 && opens) { current = { header: t.replace(/\{$/, '').trim(), body: [] }; depth = 1; continue; }
    if (depth === 0) { blocks.push({ header: t, body: [] }); continue; } // single-line site, e.g. `example.com` + next line? keep header
    if (closes) { depth--; if (depth === 0) { blocks.push({ header: current.header, body: current.body.join('\n') }); current = null; continue; } }
    else if (opens) depth++;
    current.body.push(t);
  }
  const snippets = new Map(blocks.filter((b) => /^\(.+\)$/.test(b.header)).map((b) => [b.header.slice(1, -1), b.body]));
  const expand = (body, level = 0) => level > 5 ? body : body.replace(/^\s*import\s+(\S+)(.*)$/gm, (line, name, args) => {
    const snip = snippets.get(name);
    if (snip == null) return line;
    const a = args.trim().split(/\s+/).filter(Boolean);
    return expand(snip.replace(/\{args\[(\d+)\]\}|\{args\.(\d+)\}/g, (_, x, y) => a[Number(x ?? y)] ?? ''), level + 1);
  });
  return blocks
    .filter((b) => b.header && !/^\(.+\)$/.test(b.header) && typeof b.body === 'string')
    .map((b) => {
      const body = expand(b.body);
      const upstreams = [...body.matchAll(/reverse_proxy\s+((?:[^\s{]+\s*)+?)(?:\{|$)/gm)].flatMap((m) => m[1].trim().split(/\s+/)).filter((u) => /:\d+|^https?:/.test(u) && !u.startsWith('@'));
      const roots = [...body.matchAll(/\broot\s+(?:\*\s+)?(\S+)/g)].map((m) => m[1]);
      return { addresses: b.header.split(/[\s,]+/).filter(Boolean), upstreams: [...new Set(upstreams)], fileServer: /\bfile_server\b/.test(body), roots };
    })
    .filter((s) => s.addresses.length && s.addresses[0] !== '{');
}

function scanCaddy(root, g, opts) {
  const files = walk(root, (rel, name) => /^Caddyfile(\..+)?$/.test(name), { ignore: opts.ignore });
  for (const rel of files) {
    const proxyId = `proxy:${rel}`;
    g.node(proxyId, { kind: 'proxy', label: `Caddy (${rel})`, detail: 'reverse proxy / TLS', source: rel, ports: [80, 443] });
    for (const site of parseCaddyfile(readText(path.join(root, rel)))) {
      if (site.addresses.every((a) => /^[{]/.test(a))) continue; // global options block
      const siteId = `site:${site.addresses[0]}`;
      g.node(siteId, { kind: 'site', label: site.addresses.join(', '), detail: site.fileServer ? `static files ${site.roots.join(' ')}` : 'site', source: rel });
      g.edge(proxyId, siteId, 'serves', 'net');
      for (const up of site.upstreams) {
        const port = Number(up.match(/:(\d+)/)?.[1]);
        g.node(siteId, { upstreamPorts: [...(g.nodes.get(siteId).upstreamPorts ?? []), port] });
        g.pendingPorts.push({ from: siteId, port, label: `→ :${port}` });
      }
    }
  }
}

function scanCompose(root, g, opts) {
  const files = walk(root, (rel, name) => /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/.test(name), { ignore: opts.ignore });
  for (const rel of files) {
    let doc; try { doc = YAML.parse(readText(path.join(root, rel))); } catch { continue; }
    for (const [name, svc] of Object.entries(doc?.services ?? {})) {
      const id = `compose:${rel}:${name}`;
      const ports = (svc.ports ?? []).map((p) => Number(String(typeof p === 'object' ? p.published ?? p.target : p).split(':').slice(-2)[0]?.split('/')[0])).filter(Boolean);
      const image = typeof svc.image === 'string' ? svc.image : null;
      const isDb = /postgres|mysql|mariadb|redis|mongo|clickhouse|timescale/i.test(image ?? '');
      g.node(id, { kind: isDb ? 'database' : 'service', label: `${name} (compose)`, detail: [image && `image ${image}`, svc.build && `build ${typeof svc.build === 'string' ? svc.build : svc.build.context ?? '.'}`].filter(Boolean).join(' · '), ports, source: rel });
      if (isDb && /postgres|timescale/i.test(image)) g.edge(id, 'db:postgres', 'same engine', 'data');
      for (const dep of Array.isArray(svc.depends_on) ? svc.depends_on : Object.keys(svc.depends_on ?? {})) g.edge(id, `compose:${rel}:${dep}`, 'depends on', 'deploy');
      const env = Array.isArray(svc.environment) ? svc.environment.map((e) => String(e).split('=')[0]) : Object.keys(svc.environment ?? {});
      for (const n of env) g.envVar(n, { usedBy: `${name} (compose)`, declaredIn: rel });
      if (svc.build) {
        const ctx = typeof svc.build === 'string' ? svc.build : svc.build.context ?? '.';
        const df = toPosix(path.posix.join(path.posix.dirname(rel), ctx, typeof svc.build === 'object' && svc.build.dockerfile ? svc.build.dockerfile : 'Dockerfile'));
        g.edge(id, `docker:${df.replace(/^\.\//, '')}`, 'built from', 'deploy');
      }
    }
  }
}

function scanDockerfiles(root, g, opts) {
  const files = walk(root, (rel, name) => /^Dockerfile(\..+)?$|\.Dockerfile$/.test(name), { ignore: opts.ignore });
  for (const rel of files) {
    const text = readText(path.join(root, rel));
    const ports = [...text.matchAll(/^\s*EXPOSE\s+(.+)$/gim)].flatMap((m) => m[1].split(/\s+/)).map((p) => Number(p.split('/')[0])).filter(Boolean);
    const from = [...text.matchAll(/^\s*FROM\s+(\S+)/gim)].map((m) => m[1]);
    const cmd = text.match(/^\s*(?:CMD|ENTRYPOINT)\s+(.+)$/im)?.[1] ?? '';
    for (const m of text.matchAll(/^\s*(?:ENV|ARG)\s+([A-Z][A-Z0-9_]+)/gm)) g.envVar(m[1], { declaredIn: rel });
    g.node(`docker:${rel}`, { kind: 'image', label: `Docker image (${rel})`, detail: [from.length && `FROM ${from.join(' → ')}`, cmd && `CMD ${cmd.slice(0, 60)}`].filter(Boolean).join(' · '), ports, source: rel });
  }
}

function scanVercel(root, g, packages, opts) {
  const files = walk(root, (rel, name) => name === 'vercel.json' || name === 'vercel.ts', { ignore: opts.ignore });
  for (const rel of files) {
    const dir = path.posix.dirname(rel);
    const text = readText(path.join(root, rel));
    let conf = {};
    if (rel.endsWith('.json')) { try { conf = JSON.parse(text); } catch { /* ignore */ } }
    const crons = conf.crons?.map((c) => `${c.schedule} ${c.path}`) ?? [...text.matchAll(/path:\s*["'`]([^"'`]+)["'`]\s*,\s*schedule:\s*["'`]([^"'`]+)/g)].map((m) => `${m[2]} ${m[1]}`);
    const id = `vercel:${rel}`;
    g.node(id, { kind: 'deploy', label: `Vercel (${dir === '.' ? 'root' : dir})`, detail: [conf.framework && `framework ${conf.framework}`, conf.git?.deploymentEnabled === false && 'git deploys off', crons.length && `crons: ${crons.join('; ')}`, conf.rewrites?.length && `${conf.rewrites.length} rewrites`].filter(Boolean).join(' · '), source: rel });
    const pkg = [...packages.values()].find((p) => p.dir === dir && p.id);
    if (pkg) g.edge(id, pkg.id, 'deploys', 'deploy');
    for (const r of conf.rewrites ?? []) if (/^https?:\/\//.test(r.destination ?? '')) {
      const host = new URL(r.destination).host;
      g.node(`ext:${host}`, { kind: 'external', label: host, detail: 'rewrite target' });
      g.edge(id, `ext:${host}`, `rewrite ${r.source}`, 'net');
    }
  }
}

function scanPm2(root, g, packages, opts) {
  const files = walk(root, (rel, name) => /^ecosystem\.config\.(c?js|json)$/.test(name), { ignore: opts.ignore });
  for (const rel of files) {
    const text = readText(path.join(root, rel));
    for (const m of text.matchAll(/name:\s*["'`]([^"'`]+)["'`][\s\S]*?script:\s*["'`]([^"'`]+)["'`]/g)) {
      const block = text.slice(m.index, m.index + 600);
      const ports = [...block.matchAll(/PORT["']?\s*:\s*["']?(\d{2,5})/g)].map((x) => Number(x[1]));
      const id = `pm2:${m[1]}`;
      g.node(id, { kind: 'unit', label: `${m[1]} (pm2)`, detail: `runs ${m[2]}`, ports, source: rel });
      const rootPkg = [...packages.values()].find((p) => p.id && m[2].includes('dist/server') && fs.existsSync(path.join(root, p.dir, m[2])));
      if (rootPkg) g.edge(id, rootPkg.id, 'runs', 'deploy');
    }
  }
}

export function mapInfrastructure(root, opts = {}) {
  const g = new Graph();
  g.pendingPorts = [];
  const o = { ignore: opts.ignore ?? [], excludeGlobs: opts.exclude ?? [] };
  const packages = scanPackages(root, g, o);
  scanEnvExamples(root, g, o);
  scanSystemd(root, g, packages, o);
  scanCaddy(root, g, o);
  scanCompose(root, g, o);
  scanDockerfiles(root, g, o);
  scanVercel(root, g, packages, o);
  scanPm2(root, g, packages, o);
  // Resolve proxy upstream ports to whatever listens on them.
  for (const p of g.pendingPorts) {
    const targets = [...g.nodes.values()].filter((n) => (n.kind === 'app' || n.kind === 'service') && n.ports?.includes(p.port));
    if (targets.length) for (const t of targets) g.edge(p.from, t.id, `:${p.port}`, 'net');
    else { g.node(`port:${p.port}`, { kind: 'service', label: `:${p.port}`, detail: 'upstream with no matching app', ports: [p.port] }); g.edge(p.from, `port:${p.port}`, `:${p.port}`, 'net'); }
  }
  // Apps that read DATABASE_URL-like variables talk to the database even without a driver dependency.
  for (const v of g.env.values()) {
    if (!/^(DATABASE_URL|POSTGRES_URL|PG(HOST|DATABASE)|POSTGRES_PRISMA_URL)$/.test(v.name)) continue;
    for (const owner of v.usedBy) { const app = [...g.nodes.values()].find((n) => n.kind === 'app' && n.label === owner); if (app) { g.node('db:postgres', { kind: 'database', label: 'PostgreSQL' }); g.edge(app.id, 'db:postgres', 'has an address setting', 'data'); } }
  }
  // Manual additions from config: extra nodes (external services) and edges, plus template instances.
  for (const n of opts.nodes ?? []) g.node(n.id, { kind: n.kind ?? 'external', label: n.label ?? n.id, detail: n.detail ?? '', ports: n.ports ?? [] });
  for (const e of opts.edges ?? []) {
    const resolve = (ref) => g.nodes.has(ref) ? ref : [...g.nodes.values()].find((n) => n.label === ref || n.id.endsWith(':' + ref))?.id ?? ref;
    const from = resolve(e.from), to = resolve(e.to);
    if (!g.nodes.has(from)) g.node(from, { kind: 'external', label: e.from });
    if (!g.nodes.has(to)) g.node(to, { kind: 'external', label: e.to });
    g.edge(from, to, e.label ?? '', e.kind ?? 'uses');
  }
  if (opts.hideLibraries) for (const [id, n] of g.nodes) if (n.kind === 'library') g.nodes.delete(id);
  const nodes = [...g.nodes.values()].map(({ upstreamPorts, ...n }) => n);
  const ids = new Set(nodes.map((n) => n.id));
  const edges = g.edges.filter((e) => ids.has(e.from) && ids.has(e.to));
  const env = [...g.env.values()].map((v) => ({ name: v.name, secret: v.secret, usedBy: [...v.usedBy].sort(), declaredIn: [...v.declaredIn].sort() })).sort((a, b) => a.name.localeCompare(b.name));
  return { nodes: nodes.sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || a.label.localeCompare(b.label)), edges, env };
}
const KINDS = ['external', 'proxy', 'site', 'deploy', 'unit', 'timer', 'service', 'app', 'image', 'library', 'database'];
const kindOrder = (k) => { const i = KINDS.indexOf(k); return i < 0 ? 99 : i; };

/** Mermaid flowchart of the infrastructure graph, grouped into lanes. */
export function infraMermaid(infra) {
  const id = (s) => 'n_' + s.replace(/[^A-Za-z0-9]/g, '_');
  const label = (s) => String(s).replace(/"/g, "'").replace(/[<>]/g, '');
  const lanes = [
    ['Internet & edge', ['external', 'proxy', 'site']],
    ['Deploy units & schedules', ['deploy', 'unit', 'timer', 'image']],
    ['Apps & services', ['app', 'service', 'library']],
    ['Data', ['database']],
  ];
  const shape = (n) => {
    const text = label(n.label) + (n.ports?.length && n.kind !== 'proxy' ? ` :${n.ports.join(',')}` : '');
    switch (n.kind) {
      case 'database': return `[("${text}")]`;
      case 'site': return `(["${text}"])`;
      case 'external': return `{{"${text}"}}`;
      case 'timer': return `[/"⏱ ${text}"/]`;
      case 'library': return `["${text}"]`;
      default: return `["${text}"]`;
    }
  };
  const lines = ['flowchart LR'];
  lanes.forEach(([title, kinds], i) => {
    const members = infra.nodes.filter((n) => kinds.includes(n.kind));
    if (!members.length) return;
    lines.push(`  subgraph lane${i}["${title}"]`, '    direction TB');
    for (const n of members) lines.push(`    ${id(n.id)}${shape(n)}`);
    lines.push('  end');
  });
  for (const e of infra.edges) {
    const arrow = e.kind === 'code' ? '-.->' : e.kind === 'data' ? '==>' : '-->';
    lines.push(`  ${id(e.from)} ${arrow}${e.label ? `|"${label(e.label)}"|` : ''} ${id(e.to)}`);
  }
  lines.push('  classDef database fill:#e0f2fe,stroke:#0369a1,color:#0c4a6e', '  classDef site fill:#ecfdf5,stroke:#047857,color:#064e3b', '  classDef external fill:#fef3c7,stroke:#b45309,color:#78350f', '  classDef timer fill:#f3e8ff,stroke:#7e22ce,color:#581c87', '  classDef library fill:#f4f4f5,stroke:#a1a1aa,color:#52525b');
  for (const k of ['database', 'site', 'external', 'timer', 'library']) {
    const members = infra.nodes.filter((n) => n.kind === k).map((n) => id(n.id));
    if (members.length) lines.push(`  class ${members.join(',')} ${k}`);
  }
  return lines.join('\n');
}
