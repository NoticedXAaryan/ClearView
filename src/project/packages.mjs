// Workspaces, packages and runnable targets, read from manifests as data. Nothing here imports project code.
// Membership (who belongs to a workspace) is kept apart from purpose (what a package is for).
import path from 'node:path';
import YAML from 'yaml';
import { globToRegExp } from '../util/common.mjs';
import { readProjectFile } from './inventory.mjs';

export const dirOf = (rel) => path.posix.dirname(rel) || '.';
export const joinDir = (dir, rel) => path.posix.normalize(dir === '.' ? rel : `${dir}/${rel}`);
const proof = (basis, file, pointer, note) => ({ basis, path: file, ...(pointer ? { pointer } : {}), ...(note ? { note } : {}) });
const key = (name) => name.replace(/~/g, '~0').replace(/\//g, '~1');
const sorted = (entries) => entries.sort(([a], [b]) => (a < b ? -1 : 1));
export const SCOPES = [['dependencies', 'runtime'], ['optionalDependencies', 'optional'], ['peerDependencies', 'peer'], ['devDependencies', 'dev']];

// dependency, label, role, default port, router, command
const FRAMEWORKS = [
  ['next', 'Next.js', 'web', 3000, 'next', 'next'], ['nuxt', 'Nuxt', 'web', 3000, null, 'nuxt'], ['@remix-run/dev', 'Remix', 'web', 3000, null, 'remix'],
  ['@react-router/dev', 'React Router', 'web', 5173, null, 'react-router'], ['astro', 'Astro', 'web', 4321, null, 'astro'], ['@sveltejs/kit', 'SvelteKit', 'web', 5173, null, 'vite'],
  ['@angular/core', 'Angular', 'web', 4200, null, 'ng'], ['react-scripts', 'Create React App', 'web', 3000, null, 'react-scripts'], ['vite', 'Vite', 'build', 5173, null, 'vite'],
  ['express', 'Express', 'server', null], ['fastify', 'Fastify', 'server', null], ['hono', 'Hono', 'server', null], ['koa', 'Koa', 'server', null], ['@nestjs/core', 'NestJS', 'server', 3000],
  ['electron', 'Electron', 'desktop', null], ['@tauri-apps/api', 'Tauri', 'desktop', null], ['expo', 'Expo', 'mobile', null], ['react-native', 'React Native', 'mobile', null],
];
const UI = [['vue', 'Vue'], ['react', 'React'], ['svelte', 'Svelte'], ['solid-js', 'Solid'], ['preact', 'Preact'], ['lit', 'Lit']];
const ROUTERS = [['react-router', 'react-router'], ['react-router-dom', 'react-router'], ['@tanstack/react-router', 'react-router'], ['wouter', 'react-router'], ['vue-router', 'vue-router']];
const TEST_RUNNERS = ['vitest', 'jest', 'mocha', 'ava', '@playwright/test', 'cypress'];
const DATASTORES = [['postgres', /^(pg|postgres|@neondatabase\/serverless|@vercel\/postgres|slonik|pg-promise)$/], ['mysql', /^mysql2?$/], ['sqlite', /^(better-sqlite3|sqlite3|@libsql\/client)$/], ['redis', /^(redis|ioredis|@upstash\/redis)$/], ['mongodb', /^(mongodb|mongoose)$/], ['orm', /^(@prisma\/client|drizzle-orm|typeorm|sequelize|kysely)$/]];
const JOBS = /^(bullmq|bull|bee-queue|agenda|pg-boss|graphile-worker|kafkajs|amqplib|@temporalio\/worker|inngest|@trigger\.dev\/sdk)$/;
const START_SCRIPT = /^(dev|start|serve|preview)(:.*)?$/;

const portsIn = (script) => [...String(script).matchAll(/(?:--port[=\s]+|(?:^|\s)-p[=\s]+|\bPORT=)(\d{2,5})\b/g)].map((m) => Number(m[1])).filter((n) => n > 0 && n < 65536);
/** Dependency ranges may carry registry or Git URLs with credentials. Keep plain ranges only. */
export const safeVersion = (value) => typeof value !== 'string' ? null : /:\/\/|^git|^[\w-]+\/[\w-]+/i.test(value) ? 'external source' : value.slice(0, 60);

function parseManifest(root, rel, diagnostics) {
  const text = readProjectFile(root, rel);
  if (text == null) { diagnostics.push({ kind: 'unreadable-manifest', path: rel, message: 'The manifest could not be read or is larger than 1 MB.' }); return null; }
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* reported below */ }
  diagnostics.push({ kind: 'invalid-manifest', path: rel, message: 'This manifest is not valid JSON. Its folder is listed without dependencies.' });
  return null;
}

const patternsOf = (value) => (Array.isArray(value) ? value : Array.isArray(value?.packages) ? value.packages : []).filter((p) => typeof p === 'string').slice(0, 500);

/** pnpm-workspace.yaml wins over package.json `workspaces`; a disagreement between them is reported. */
function declarations(root, paths, manifests, diagnostics) {
  const declared = new Map();
  for (const rel of paths.filter((p) => path.posix.basename(p) === 'pnpm-workspace.yaml')) {
    const base = { dir: dirOf(rel), manager: 'pnpm', source: rel, patterns: [] };
    try {
      const doc = YAML.parse(readProjectFile(root, rel) ?? '', { maxAliasCount: 20 });
      if (doc?.packages != null) declared.set(base.dir, { ...base, patterns: patternsOf(doc) });
    } catch {
      diagnostics.push({ kind: 'invalid-workspace', path: rel, message: 'This workspace file is not valid YAML. Its members are unknown.' });
      declared.set(base.dir, { ...base, invalid: true });
    }
  }
  for (const [dir, { rel, pkg }] of manifests) {
    if (!pkg?.workspaces) continue;
    const patterns = patternsOf(pkg.workspaces);
    const existing = declared.get(dir);
    if (!existing) {
      declared.set(dir, { dir, manager: /^(pnpm|npm|yarn|bun)@/.exec(pkg.packageManager ?? '')?.[1] ?? null, source: rel, pointer: '/workspaces', patterns });
    } else if ([...existing.patterns].sort().join('\n') !== [...patterns].sort().join('\n')) {
      diagnostics.push({ kind: 'workspace-conflict', path: rel, message: `${existing.source} and ${rel} declare different members. Using ${existing.source}.` });
    }
  }
  return [...declared.values()].sort((a, b) => (a.dir < b.dir ? -1 : 1));
}

function membership(workspace, dir) {
  if (dir === workspace.dir) return 'root';
  const local = workspace.dir === '.' ? dir : dir.startsWith(workspace.dir + '/') ? dir.slice(workspace.dir.length + 1) : null;
  if (local == null) return null;
  const matches = (p) => globToRegExp(p.replace(/^!/, '').replace(/^\.\//, '').replace(/\/(package\.json)?$/, '')).test(local);
  if (workspace.patterns.some((p) => p.startsWith('!') && matches(p))) return 'excluded';
  return workspace.patterns.some((p) => !p.startsWith('!') && matches(p)) ? 'member' : null;
}

const OTHER_MANIFESTS = [
  [/^pyproject\.toml$/, 'python'], [/^requirements(-\w+)?\.txt$/, 'python'], [/^setup\.py$/, 'python'], [/^go\.mod$/, 'go'], [/^Cargo\.toml$/, 'rust'], [/^pom\.xml$/, 'maven'],
  [/^build\.gradle(\.kts)?$/, 'gradle'], [/\.(cs|fs)proj$/, 'dotnet'], [/^composer\.json$/, 'php'], [/^Gemfile$/, 'ruby'], [/^pubspec\.yaml$/, 'dart'],
];
const OTHER_NAME = { python: /^\s*name\s*=\s*["']([^"']+)/m, go: /^module\s+(\S+)/m, rust: /^\s*name\s*=\s*"([^"]+)"/m, maven: /<artifactId>([^<]+)/, php: /"name"\s*:\s*"([^"]+)/, dart: /^name:\s*(\S+)/m };
const OTHER_FRAMEWORK = {
  python: /\b(fastapi|django|flask|starlette)\b/i, go: /\b(gin-gonic\/gin|labstack\/echo|gofiber\/fiber|go-chi\/chi)\b/, rust: /^\s*(axum|actix-web|rocket)\b/m, php: /laravel\/framework|symfony\/framework-bundle/,
  ruby: /gem ['"](rails|sinatra)['"]/, dotnet: /Microsoft\.NET\.Sdk\.Web/, maven: /spring-boot/, gradle: /spring-boot|com\.android\.application/, dart: /^\s*flutter:/m,
};

/** Recognise packages in other languages. Name, purpose and framework clues only; dependency graphs are not resolved. */
function otherPackages(root, paths, fileSet) {
  const found = new Map();
  for (const rel of paths) {
    const ecosystem = OTHER_MANIFESTS.find(([re]) => re.test(path.posix.basename(rel)))?.[1];
    if (!ecosystem) continue;
    const id = `${dirOf(rel)}@${ecosystem}`;
    const entry = found.get(id) ?? { dir: dirOf(rel), ecosystem, manifest: rel, name: null, text: '' };
    const text = readProjectFile(root, rel, 256 * 1024) ?? '';
    entry.name ??= OTHER_NAME[ecosystem]?.exec(text)?.[1] ?? null;
    if (/pyproject/.test(rel)) entry.manifest = rel;
    entry.text += '\n' + text;
    found.set(id, entry);
  }
  return [...found.values()].filter((p) => p.ecosystem !== 'rust' || /^\s*\[package\]/m.test(p.text)).map(({ text, ...p }) => {
    const has = (file) => fileSet.has(joinDir(p.dir, file));
    const hit = OTHER_FRAMEWORK[p.ecosystem]?.exec(text);
    const framework = hit ? (hit[1] ?? hit[0]).trim().replace(/:$/, '') : null;
    const runnable = { go: has('main.go') || [...fileSet].some((f) => f.startsWith(joinDir(p.dir, 'cmd') + '/')), rust: has('src/main.rs') || /^\s*\[\[bin\]\]/m.test(text), python: ['main.py', 'manage.py', 'app.py', 'app/main.py', 'src/main.py'].some(has) }[p.ecosystem] ?? false;
    return { ...p, framework, kind: /android|flutter/i.test(framework ?? '') ? 'mobile' : framework ? 'api' : runnable ? 'program' : 'library' };
  });
}

/** Which local package a dependency means. Duplicate names and missing members stay unresolved. */
function localTarget(pkg, name, range, byName, byDir) {
  if (/^(link|file|portal):/.test(range)) {
    const dir = path.posix.normalize(joinDir(pkg.dir, range.replace(/^\w+:/, ''))).replace(/\/$/, '');
    return byDir.has(dir) ? { to: byDir.get(dir) } : /\.t(ar\.)?gz$/.test(range) ? null : { reason: 'local-path-missing' };
  }
  const alias = /^workspace:(@?[^@^~*\d][^@]*)@/.exec(range)?.[1];
  const matches = (byName.get(alias ?? name) ?? []).filter((p) => p !== pkg && p.workspace && p.workspace === pkg.workspace && p.membership !== 'excluded' && pkg.membership !== 'excluded');
  if (matches.length === 1) return { to: matches[0] };
  if (matches.length > 1) return { reason: 'duplicate-package-name', candidates: matches.map((p) => p.id) };
  return range.startsWith('workspace:') ? { reason: 'workspace-member-missing' } : null;
}

const exportTargets = (value, depth = 0) => typeof value === 'string' ? [value] : value && typeof value === 'object' && depth < 6 ? Object.values(value).flatMap((v) => exportTargets(v, depth + 1)) : [];

/** Work out what one package runs or publishes. A package can have several targets, each with its own evidence. */
function describeTargets(pkg, manifest, { fileSet, folders, read }) {
  const at = (rel) => joinDir(pkg.dir, rel);
  const has = (rel) => fileSet.has(at(rel));
  const find = (names) => names.map(at).find((p) => fileSet.has(p)) ?? null;
  const fieldOf = (name) => SCOPES.find(([field]) => manifest[field]?.[name] != null)?.[0] ?? null;
  const dep = (name) => fieldOf(name) && proof('declared', pkg.manifest, `/${fieldOf(name)}/${key(name)}`);
  const scripts = Object.fromEntries(Object.entries(manifest.scripts ?? {}).filter(([, v]) => typeof v === 'string'));
  const starts = sorted(Object.entries(scripts).filter(([name]) => START_SCRIPT.test(name)));
  const script = (name) => proof('declared', pkg.manifest, `/scripts/${key(name)}`);
  const runs = (command) => starts.find(([, s]) => new RegExp(`(^|[\\s&;|/])${command}(\\s|$)`).test(s));
  const ui = UI.filter(([name]) => fieldOf(name)).map(([, label]) => label);
  const router = ROUTERS.find(([name]) => fieldOf(name));
  const viteConfig = find(['ts', 'mts', 'js', 'mjs'].map((ext) => `vite.config.${ext}`));
  const viteText = viteConfig ? read(viteConfig) ?? '' : '';
  const declaredPorts = starts.flatMap(([name, s]) => portsIn(s).map((port) => ({ port, basis: 'declared', evidence: script(name) })));
  const configPort = /\bserver\s*:\s*\{[^}]*?\bport\s*:\s*(\d{2,5})/.exec(viteText)?.[1];
  if (!declaredPorts.length && configPort) declaredPorts.push({ port: Number(configPort), basis: 'declared', evidence: proof('declared', viteConfig, null, 'server.port') });
  const ports = [...new Map(declaredPorts.map((p) => [p.port, p])).values()];
  const portsOr = (fallback) => ports.length ? ports : fallback ? [{ port: fallback, basis: 'default', evidence: null }] : [];
  const targets = [];
  const add = (kind, fields) => targets.push({ id: `target:${pkg.dir}#${kind}`, package: pkg.id, dir: pkg.dir, kind, framework: null, ui, router: null, ports: [], contradictions: [], ...fields, evidence: fields.evidence.filter(Boolean) });

  const web = FRAMEWORKS.find(([name, , role]) => role === 'web' && fieldOf(name));
  if (web) {
    const [name, label, , port, knownRouter, command] = web;
    const started = runs(command);
    const folder = name === 'next' ? ['app', 'src/app', 'pages', 'src/pages'].map(at).find((d) => folders.has(d)) : null;
    const config = find([...['ts', 'js', 'mjs'].map((ext) => `${command}.config.${ext}`), 'svelte.config.js', 'angular.json']);
    // A framework that is only a development tool, with nothing that starts or routes it, is not a runnable app.
    if (fieldOf(name) === 'dependencies' || started || folder || config) add('web', {
      framework: label, router: knownRouter ?? router?.[1] ?? null, ports: portsOr(port), confidence: started || folder || config ? 'strong' : 'weak',
      evidence: [dep(name), started && script(started[0]), folder && proof('convention', folder, null, 'route folder'), config && proof('convention', config)],
    });
  } else if (fieldOf('vite')) {
    const html = has('index.html');
    const started = starts.find(([, s]) => /(^|[\s&;|/])vite(\s+(dev|serve|preview)\b|\s+-|\s*$)/.test(s));
    const published = ['exports', 'main', 'module'].find((f) => manifest[f]);
    if (/\bbuild\s*:\s*\{[\s\S]{0,400}?\blib\s*:/.test(viteText)) add('library', { framework: ui[0] ?? null, confidence: 'strong', evidence: [dep('vite'), proof('convention', viteConfig, null, 'build.lib')], contradictions: html ? ['index.html is also present. It may be a playground.'] : [] });
    else if (html || started || !published) add('web', {
      framework: ui[0] ?? 'Vite', router: router?.[1] ?? null, ports: portsOr(5173), confidence: html && started ? 'strong' : html || started ? 'partial' : 'weak',
      evidence: [dep('vite'), ...UI.map(([name]) => dep(name)), started && script(started[0]), html && proof('convention', at('index.html')), router && dep(router[0])],
      contradictions: published ? ['The manifest also publishes a library entry.'] : [],
    });
  }
  const server = FRAMEWORKS.find(([name, , role]) => role === 'server' && ['dependencies', 'optionalDependencies'].includes(fieldOf(name)));
  const entry = starts.map(([name, s]) => [name, /(?:^|\s)(?:node|tsx|ts-node|bun|nodemon)\s+(?:--?[\w-]+(?:=\S+)?\s+)*([\w./-]+\.[cm]?[jt]s)\b/.exec(s)?.[1]]).find(([, file]) => file && has(file));
  const listens = entry && /\.listen\s*\(|\bcreateServer\s*\(|\b(Deno|Bun)\.serve\b/.test(read(at(entry[1])) ?? '');
  if ((server && starts.length) || listens) add('api', {
    framework: server?.[1] ?? 'Node HTTP', ports: targets.length ? [] : portsOr(server?.[3]), confidence: listens ? 'strong' : 'partial',
    evidence: [server && dep(server[0]), entry && script(entry[0]), listens && proof('convention', at(entry[1]), null, 'starts a listener')],
  });
  const native = FRAMEWORKS.find(([name, , role]) => ['mobile', 'desktop'].includes(role) && fieldOf(name));
  if (native) add(native[2], { framework: native[1], confidence: 'partial', evidence: [dep(native[0])] });
  const queue = Object.keys(manifest.dependencies ?? {}).find((name) => JOBS.test(name));
  const worker = Object.keys(scripts).sort().find((name) => /(^|:)(worker|consumer|queue|jobs?)(:|$)/.test(name));
  if (worker) add('worker', { framework: queue ?? null, confidence: queue ? 'strong' : 'partial', evidence: [script(worker), queue && dep(queue)] });
  if (manifest.bin) add('cli', { confidence: 'strong', evidence: [proof('declared', pkg.manifest, '/bin')] });
  const published = ['exports', 'main', 'module', 'types'].find((field) => manifest[field]);
  if (published && !targets.some((t) => ['library', 'web', 'api'].includes(t.kind))) add('library', { framework: ui[0] ?? null, confidence: 'strong', evidence: [proof('declared', pkg.manifest, `/${published}`)] });
  return { targets, scripts, fieldOf };
}

/** Workspaces, packages, targets, declared edges, port conflicts and diagnostics for an inventory. */
export function describeProject(root, files) {
  const diagnostics = [];
  const paths = files.filter((f) => f.reason !== 'sensitive').map((f) => f.path);
  const fileSet = new Set(paths);
  const folders = new Set();
  for (const p of paths) for (let d = dirOf(p); d !== '.' && !folders.has(d); d = dirOf(d)) folders.add(d);
  const cache = new Map();
  const read = (rel) => { if (!cache.has(rel)) cache.set(rel, readProjectFile(root, rel)); return cache.get(rel); };
  const manifests = new Map(sorted(paths.filter((p) => path.posix.basename(p) === 'package.json').map((rel) => [dirOf(rel), { rel, pkg: parseManifest(root, rel, diagnostics) }])));
  const workspaces = declarations(root, paths, manifests, diagnostics).map((w) => ({ id: `workspace:${w.dir}`, ...w, members: [], excluded: [] }));
  const packages = [];
  for (const [dir, { rel, pkg }] of manifests) {
    const claims = workspaces.map((w) => ({ w, as: membership(w, dir) })).filter((c) => c.as);
    const joined = claims.filter((c) => c.as === 'member').sort((a, b) => b.w.dir.length - a.w.dir.length);
    if (joined.length > 1) diagnostics.push({ kind: 'membership-conflict', path: rel, message: `${joined.map(({ w }) => w.source).join(' and ')} both include this package. Using the nearest one.` });
    const claim = claims.find((c) => c.as === 'root') ?? joined[0] ?? claims[0] ?? null;
    const id = `pkg:${dir}`;
    if (claim?.as === 'member') claim.w.members.push(id);
    if (claim?.as === 'excluded') claim.w.excluded.push(id);
    packages.push({
      id, dir, ecosystem: 'node', manifest: rel, name: typeof pkg?.name === 'string' ? pkg.name : null, version: typeof pkg?.version === 'string' ? pkg.version.slice(0, 40) : null, private: pkg?.private === true,
      workspace: claim?.w.id ?? null, membership: claim?.as ?? (workspaces.length ? 'undeclared' : 'standalone'), membershipEvidence: claim ? proof('declared', claim.w.source, claim.w.pointer ?? '/packages') : null,
    });
  }
  const byDir = new Map(packages.map((p) => [p.dir, p]));
  const byName = new Map();
  for (const p of packages) if (p.name) byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
  for (const [name, list] of byName) if (list.length > 1) diagnostics.push({ kind: 'duplicate-package-name', path: list[0].manifest, message: `${name} is declared in ${list.map((p) => p.dir).join(', ')}.` });

  const targets = [];
  const edges = [];
  const unresolved = [];
  for (const p of packages) {
    const manifest = manifests.get(p.dir).pkg ?? {};
    const about = describeTargets(p, manifest, { fileSet, folders, read });
    const keys = manifest.exports && typeof manifest.exports === 'object' && !Array.isArray(manifest.exports) ? Object.keys(manifest.exports).filter((k) => k.startsWith('.')) : [];
    const installed = Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies });
    Object.assign(p, {
      targets: about.targets.map((t) => t.id),
      scripts: Object.keys(about.scripts).sort(),
      entrypoints: [...new Set([manifest.main, manifest.module, manifest.types, ...exportTargets(manifest.bin), ...exportTargets(manifest.exports)].filter((v) => typeof v === 'string'))].map((v) => joinDir(p.dir, v)).filter((v) => fileSet.has(v)).sort(),
      exports: keys.length ? keys.sort() : manifest.exports || manifest.main ? ['.'] : [],
      engine: safeVersion(manifest.engines?.node),
      stack: {
        frameworks: FRAMEWORKS.filter(([n]) => about.fieldOf(n)).map(([n, name, role]) => ({ name, role, scope: SCOPES.find(([f]) => f === about.fieldOf(n))[1] })),
        tests: [...TEST_RUNNERS.filter((n) => about.fieldOf(n)), ...(Object.values(about.scripts).some((s) => /\bnode\s+(--[\w=-]+\s+)*--test\b/.test(s)) ? ['node:test'] : [])],
        datastores: DATASTORES.filter(([, re]) => installed.some((n) => re.test(n))).map(([label]) => label),
      },
      dependencies: [],
    });
    targets.push(...about.targets);
    for (const [field, scope] of SCOPES) for (const [name, range] of sorted(Object.entries(manifest[field] ?? {}))) {
      if (typeof range !== 'string') continue;
      const why = proof('declared', p.manifest, `/${field}/${key(name)}`);
      const local = localTarget(p, name, range, byName, byDir);
      p.dependencies.push({ name, range: safeVersion(range), scope, local: local?.to?.id ?? null });
      if (local?.to) edges.push({ from: p.id, to: local.to.id, kind: 'declaresDependency', scope, ...why });
      else if (local) {
        unresolved.push({ from: p.id, name, reason: local.reason, candidates: local.candidates ?? [], ...why });
        diagnostics.push({ kind: 'unresolved-local-dependency', path: p.manifest, message: `${name} should be a local package but could not be resolved (${local.reason}).` });
      }
    }
  }
  for (const other of otherPackages(root, paths, fileSet)) {
    const suffix = byDir.has(other.dir) ? `@${other.ecosystem}` : '';
    const id = `pkg:${other.dir}${suffix}`;
    if (packages.some((p) => p.id === id)) continue;
    const target = { id: `target:${other.dir}#${other.kind}${suffix}`, package: id, dir: other.dir, kind: other.kind, framework: other.framework, ui: [], router: null, ports: [], contradictions: [], confidence: other.framework ? 'partial' : 'weak', evidence: [proof('declared', other.manifest)] };
    targets.push(target);
    packages.push({ id, dir: other.dir, ecosystem: other.ecosystem, manifest: other.manifest, name: other.name, version: null, private: false, workspace: null, membership: 'standalone', membershipEvidence: null, targets: [target.id], scripts: [], entrypoints: [], exports: [], engine: null, dependencies: [], stack: { frameworks: other.framework ? [{ name: other.framework, role: 'server', scope: 'runtime' }] : [], tests: [], datastores: [] } });
  }
  const claims = new Map();
  for (const t of targets) for (const p of t.ports) claims.set(p.port, new Set([...(claims.get(p.port) ?? []), t.id]));
  const basename = (p) => path.posix.basename(p);
  const tools = { 'nx.json': 'Nx', 'turbo.json': 'Turborepo', 'lerna.json': 'Lerna', 'rush.json': 'Rush', 'go.work': 'Go workspace' };
  return {
    workspaces,
    packages: packages.sort((a, b) => (a.id < b.id ? -1 : 1)),
    targets: targets.sort((a, b) => (a.id < b.id ? -1 : 1)),
    edges, unresolved, diagnostics,
    conflicts: [...claims].filter(([, ids]) => ids.size > 1).sort(([a], [b]) => a - b).map(([port, ids]) => ({ kind: 'port', port, targets: [...ids].sort() })),
    tools: paths.filter((p) => tools[basename(p)]).map((p) => ({ name: tools[basename(p)], path: p })),
    locks: paths.filter((p) => /^(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?)$/.test(basename(p))),
    deploy: paths.filter((p) => /(^|\/)(Dockerfile[^/]*|(docker-)?compose[^/]*\.ya?ml|vercel\.json|netlify\.toml|fly\.toml|render\.yaml)$|^\.github\/workflows\/[^/]+\.ya?ml$|\.tf$/.test(p)),
  };
}

/** Nearest package that owns a path, or null. JavaScript packages win when a folder holds two manifests. */
export function ownerIndex(packages) {
  const dirs = new Map();
  for (const p of packages) if (!dirs.has(p.dir) || p.ecosystem === 'node') dirs.set(p.dir, p.id);
  return (rel) => {
    for (let dir = dirOf(rel); ; dir = dirOf(dir)) {
      if (dirs.has(dir)) return dirs.get(dir);
      if (dir === '.') return null;
    }
  };
}
