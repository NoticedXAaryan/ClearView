// Join per-file facts into one graph: files, symbols, routes, endpoints, requests and tables.
// Linking always runs over the whole project, so an edited alias or export is picked up everywhere without reparsing.
import path from 'node:path';
import { builtinModules } from 'node:module';
import { appRouterPattern, pagesRouterPattern } from '../discover/index.mjs';
import { hashText, readProjectFile } from './inventory.mjs';
import { dirOf, joinDir, ownerIndex } from './packages.mjs';

const BUILTIN = new Set(builtinModules);
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '.json', '.css', '.scss', '.less', '.d.ts'];
const CONDITIONS = ['source', 'development', 'browser', 'import', 'module', 'default', 'node', 'require', 'types'];
const JS_TO_TS = [[/\.js$/, ['.ts', '.tsx']], [/\.jsx$/, ['.tsx']], [/\.mjs$/, ['.mts']], [/\.cjs$/, ['.cts']]];

/** JSON with comments and trailing commas, as tsconfig allows. */
export function parseJsonc(text) {
  const clean = text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : ' ')).replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/g, (m) => (m === ',' ? '' : m));
  return JSON.parse(clean);
}

export function createResolver(root, files, project, facts) {
  const set = new Set(files.map((f) => f.path));
  const byName = new Map();
  for (const p of project.packages) if (p.name && p.ecosystem === 'node') byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
  const byId = new Map(project.packages.map((p) => [p.id, p]));
  const owner = ownerIndex(project.packages);
  const manifests = new Map();
  const diagnostics = [];
  const manifestOf = (pkg) => {
    if (!manifests.has(pkg.id)) { let value = {}; try { value = JSON.parse(readProjectFile(root, pkg.manifest) ?? '{}') ?? {}; } catch { /* reported by the package reader */ } manifests.set(pkg.id, value); }
    return manifests.get(pkg.id);
  };
  const tryFile = (rel) => {
    if (rel.startsWith('../') || rel === '..') return null;
    if (set.has(rel)) return rel;
    for (const ext of EXTENSIONS) if (set.has(rel + ext)) return rel + ext;
    for (const [re, alts] of JS_TO_TS) if (re.test(rel)) for (const ext of alts) if (set.has(rel.replace(re, ext))) return rel.replace(re, ext);
    for (const ext of EXTENSIONS) if (set.has(joinDir(rel || '.', 'index' + ext))) return joinDir(rel || '.', 'index' + ext);
    return null;
  };
  const configs = new Map();
  /** Path aliases from the nearest tsconfig/jsconfig, following local `extends`. */
  const readConfig = (rel, depth = 0) => {
    if (configs.has(rel)) return configs.get(rel);
    let value = null;
    configs.set(rel, null);
    try {
      const doc = parseJsonc(readProjectFile(root, rel) ?? '');
      const bases = [doc.extends ?? []].flat().filter((e) => typeof e === 'string' && depth < 8).map((e) => {
        if (!e.startsWith('.')) { const hit = resolvePackage(e, null); return hit?.file ?? null; }
        const at = joinDir(dirOf(rel), e);
        return set.has(at) ? at : set.has(at + '.json') ? at + '.json' : null;
      }).filter(Boolean).map((b) => readConfig(b, depth + 1)).filter(Boolean);
      const inherited = Object.assign({}, ...bases);
      const o = doc.compilerOptions ?? {};
      const baseDir = typeof o.baseUrl === 'string' ? joinDir(dirOf(rel), o.baseUrl) : inherited.baseDir ?? null;
      value = { baseDir, paths: o.paths ? Object.entries(o.paths).map(([from, to]) => ({ from, to: [to].flat().filter((t) => typeof t === 'string'), dir: baseDir ?? dirOf(rel) })) : inherited.paths ?? [], source: o.paths ? rel : inherited.source ?? rel };
      if (!o.paths && !o.baseUrl && !bases.length && Array.isArray(doc.references)) {
        // Solution-style config: use the first referenced project that declares aliases.
        for (const r of doc.references) { const at = joinDir(dirOf(rel), String(r?.path ?? '')); const ref = readConfig(set.has(at) ? at : joinDir(at, 'tsconfig.json'), depth + 1); if (ref?.paths.length) { value = ref; break; } }
      }
    } catch { if (set.has(rel)) diagnostics.push({ kind: 'invalid-resolver-config', path: rel, message: 'This file could not be read, so its import aliases are unknown.' }); }
    configs.set(rel, value);
    return value;
  };
  const nearest = new Map();
  const configFor = (dir) => {
    if (nearest.has(dir)) return nearest.get(dir);
    const own = ['tsconfig.json', 'jsconfig.json'].map((n) => joinDir(dir, n)).find((p) => set.has(p));
    const value = own ? readConfig(own) : dir === '.' ? null : configFor(dirOf(dir));
    nearest.set(dir, value);
    return value;
  };
  const viteAliases = new Map();
  for (const [rel, f] of facts) if (f.aliases) viteAliases.set(dirOf(rel), f.aliases);

  const pickCondition = (value, depth = 0) => {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) return value.map((v) => pickCondition(v, depth + 1)).find(Boolean) ?? null;
    if (!value || typeof value !== 'object' || depth > 6) return null;
    for (const c of CONDITIONS) if (value[c]) { const hit = pickCondition(value[c], depth + 1); if (hit) return hit; }
    return null;
  };
  const viaMap = (map, sub) => {
    if (map[sub] !== undefined) return pickCondition(map[sub]);
    const star = Object.keys(map).filter((k) => k.includes('*')).sort((a, b) => b.length - a.length).find((k) => { const [a, b] = k.split('*'); return sub.startsWith(a) && sub.endsWith(b) && sub.length >= a.length + b.length; });
    if (!star) return null;
    const [a, b] = star.split('*');
    return pickCondition(map[star])?.replaceAll('*', sub.slice(a.length, sub.length - b.length)) ?? null;
  };
  /** Published entry → source file. Build output is not in the inventory, so try the usual source folder and say so. */
  const entryFile = (pkg, target) => {
    const rel = joinDir(pkg.dir, target);
    const hit = tryFile(rel);
    if (hit) return { file: hit };
    const local = target.replace(/^\.\//, '');
    const source = /^(dist|build|lib|out|es|esm|cjs)\//.test(local) && (tryFile(joinDir(pkg.dir, local.replace(/^\w+\//, 'src/').replace(/(\.d)?\.[cm]?[jt]sx?$/, ''))) ?? tryFile(joinDir(pkg.dir, local.replace(/^\w+\//, 'src/').replace(/^src\/(esm|cjs|es)\//, 'src/').replace(/(\.d)?\.[cm]?[jt]sx?$/, ''))));
    return source ? { file: source, basis: 'inferred', note: 'Build output matched to its source file.' } : null;
  };
  function resolvePackage(spec, from) {
    const parts = spec.split('/');
    const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
    const sub = './' + parts.slice(spec.startsWith('@') ? 2 : 1).join('/');
    let candidates = byName.get(name) ?? [];
    const importer = from && byId.get(owner(from));
    if (candidates.length > 1 && importer) {
      const declared = importer.dependencies.find((d) => d.name === name)?.local;
      candidates = declared ? [byId.get(declared)] : candidates.filter((p) => p.workspace && p.workspace === importer.workspace);
    } else if (candidates.length === 1 && importer && importer.id !== candidates[0].id) {
      // A registry version with the same name as an unrelated local folder is not that folder.
      const dependency = importer.dependencies.find((d) => d.name === name);
      if (dependency && !dependency.local || !dependency && (!candidates[0].workspace || candidates[0].workspace !== importer.workspace)) candidates = [];
    }
    if (!candidates.length) return { external: name };
    if (candidates.length > 1) return { unresolved: 'ambiguous-package', candidates: candidates.map((p) => p.id) };
    const pkg = candidates[0];
    const manifest = manifestOf(pkg);
    const self = sub === './' ? '.' : sub;
    if (manifest.exports) {
      const map = typeof manifest.exports === 'object' && !Array.isArray(manifest.exports) && Object.keys(manifest.exports).some((k) => k.startsWith('.')) ? manifest.exports : { '.': manifest.exports };
      const target = viaMap(map, self);
      if (!target) return { unresolved: 'not-exported', package: pkg.id };
      return entryFile(pkg, target) ?? { unresolved: 'entry-missing', package: pkg.id };
    }
    if (self !== '.') { const file = tryFile(joinDir(pkg.dir, sub)) ?? tryFile(joinDir(pkg.dir, 'src/' + sub)); return file ? { file } : { unresolved: 'entry-missing', package: pkg.id }; }
    for (const entry of [manifest.source, manifest.module, manifest.main].filter((v) => typeof v === 'string')) { const hit = entryFile(pkg, './' + entry.replace(/^\.\//, '')); if (hit) return hit; }
    const file = tryFile(joinDir(pkg.dir, 'src/index')) ?? tryFile(joinDir(pkg.dir, 'index'));
    return file ? { file, basis: 'inferred', note: 'No entry is declared. Using the conventional index file.' } : { unresolved: 'entry-missing', package: pkg.id };
  }
  const python = (from, spec) => {
    const dots = /^\.+/.exec(spec)?.[0].length ?? 0;
    const rest = spec.slice(dots).replaceAll('.', '/');
    const at = (base) => { const rel = joinDir(base, rest || '.'); return [rel + '.py', joinDir(rel, '__init__.py')].find((p) => set.has(p)) ?? null; };
    if (dots) { let base = dirOf(from); for (let i = 1; i < dots; i++) base = dirOf(base); const file = at(base); return file ? { file } : { unresolved: 'missing-file' }; }
    for (let base = dirOf(from); ; base = dirOf(base)) { const file = at(base) ?? at(joinDir(base, 'src')); if (file) return { file }; if (base === '.') break; }
    return { external: spec.split('.')[0] };
  };
  const cache = new Map();
  const resolve = (from, raw) => {
    if (raw.startsWith('py:')) return python(from, raw.slice(3));
    const spec = raw.split(/[?]/)[0];
    if (/^(https?:|data:|\/\/|virtual:|\0)/.test(spec)) return { external: 'url' };
    if (spec.startsWith('node:') || BUILTIN.has(spec)) return { external: 'node' };
    const dir = dirOf(from);
    if (/^\.{1,2}(\/|$)/.test(spec)) { const file = tryFile(joinDir(dir, spec)); return file ? { file } : { unresolved: 'missing-file' }; }
    const pkg = byId.get(owner(from));
    if (spec.startsWith('#') && pkg) {
      const imports = manifestOf(pkg).imports;
      const target = imports && viaMap(imports, spec);
      if (target) return target.startsWith('.') ? entryFile(pkg, target) ?? { unresolved: 'entry-missing' } : resolvePackage(target, from);
    }
    const config = configFor(dir);
    const matches = (config?.paths ?? []).map((p) => ({ ...p, star: p.from.indexOf('*') })).filter((p) => p.star < 0 ? p.from === spec : spec.startsWith(p.from.slice(0, p.star)) && spec.endsWith(p.from.slice(p.star + 1))).sort((a, b) => b.from.length - a.from.length);
    for (const p of matches) for (const to of p.to) {
      const file = tryFile(joinDir(p.dir, p.star < 0 ? to : to.replace('*', spec.slice(p.star, spec.length - (p.from.length - p.star - 1)))));
      if (file) return { file, via: config.source };
    }
    for (const a of viteAliases.get(pkg?.dir ?? '.') ?? []) if (spec === a.from || spec.startsWith(a.from.replace(/\/?$/, '/'))) { const file = tryFile(joinDir(pkg?.dir ?? '.', a.to + spec.slice(a.from.length))); if (file) return { file, via: 'vite.config' }; }
    if (config?.baseDir) { const file = tryFile(joinDir(config.baseDir, spec)); if (file) return { file, via: config.source }; }
    if (matches.length) return { unresolved: 'alias-target-missing' };
    if (spec.startsWith('/')) { const file = pkg && tryFile(joinDir(pkg.dir, spec.slice(1))); return file ? { file } : { unresolved: 'missing-file' }; }
    if (/^[~@]\//.test(spec)) return { unresolved: 'unknown-alias' };
    return resolvePackage(spec, from);
  };
  return {
    owner, set, diagnostics,
    resolve(from, spec) { const k = `${dirOf(from)}\0${spec}`; if (!cache.has(k)) cache.set(k, resolve(from, spec)); return cache.get(k); },
  };
}

const segments = (p) => p.split('/').filter(Boolean);
const isParam = (s) => /^[:*[{]/.test(s);
/** Does a request path fit an endpoint pattern? 2 = exact, 1 = through a parameter, 0 = no. */
export function pathFit(request, pattern) {
  const a = segments(request), b = segments(pattern);
  if (b.at(-1)?.startsWith('*') || /^\[\[?\.\.\./.test(b.at(-1) ?? '')) { if (a.length < b.length - 1) return 0; } else if (a.length !== b.length) return 0;
  let exact = true;
  for (let i = 0; i < b.length; i++) {
    if (b[i].startsWith('*') || /^\[\[?\.\.\./.test(b[i])) return 1;
    if (isParam(b[i])) { if (!isParam(a[i])) exact = false; } else if (a[i] !== b[i]) return 0;
  }
  return exact ? 2 : 1;
}

export const normalizeRoute = (p) => p.replace(/\[\[?\.\.\.(\w+)\]?\]/g, '*$1').replace(/\[(\w+)\]/g, ':$1').replace(/\{(\w+)\}/g, ':$1');

/**
 * Link everything. `apps` are the configured apps with root-relative folders; they can name a route convention
 * (for example Next-style folders) that the manifest alone does not prove.
 */
export function linkProject(root, files, facts, project, { apps = [] } = {}) {
  const resolver = createResolver(root, files, project, facts);
  const edges = new Map();
  const gaps = [];
  const symbols = new Map();
  const add = (from, to, kind, basis, file, line, extra = {}) => {
    if (from === to) return;
    const id = 'e_' + hashText(`${from}|${to}|${kind}|${file}|${line}|${extra.name ?? ''}`).slice(0, 12);
    if (!edges.has(id)) edges.set(id, { id, from, to, kind, basis, path: file, line, ...extra });
  };
  const fileId = (p) => `file:${p}`;
  const symId = (p, n) => `symbol:${p}#${n}`;
  const category = new Map(files.map((f) => [f.path, f.category]));
  for (const [rel, f] of facts) for (const d of f.decls ?? []) symbols.set(symId(rel, d.n), { id: symId(rel, d.n), name: d.n, kind: d.k, path: rel, line: d.l, end: d.e, exported: d.x });

  /** Follow re-exports to the file that declares a name. */
  const declared = (file, name, seen = new Set()) => {
    const k = `${file}#${name}`;
    if (seen.has(k) || seen.size > 40) return null;
    seen.add(k);
    const f = facts.get(file);
    if (!f) return null;
    const direct = (f.exports ?? []).find((e) => e.n === name);
    if (direct) {
      if (!direct.from) {
        if (direct.local) { const imported = (f.imports ?? []).find((i) => i.n?.some(([, local]) => local === direct.local)); if (imported && !symbols.has(symId(file, direct.local))) { const r = resolver.resolve(file, imported.s); return r.file ? declared(r.file, imported.n.find(([, l]) => l === direct.local)[0], seen) ?? { file: r.file, name: null } : null; } }
        return { file, name: direct.local ?? null };
      }
      const r = resolver.resolve(file, direct.from);
      if (!r.file) return null;
      return direct.star ? { file: r.file, name: null } : declared(r.file, direct.as, seen) ?? { file: r.file, name: null };
    }
    for (const star of (f.exports ?? []).filter((e) => e.n === '*')) { const r = resolver.resolve(file, star.from); const hit = r.file && name !== 'default' ? declared(r.file, name, seen) : null; if (hit) return hit; }
    return null;
  };

  const bindings = new Map(); // file → local name → { file, name }
  for (const [rel, f] of facts) {
    const local = new Map();
    bindings.set(rel, local);
    for (const i of f.imports ?? []) {
      const r = resolver.resolve(rel, i.s);
      if (r.external) { if (r.external !== 'url') local.externals = (local.externals ?? new Set()).add(r.external); continue; }
      if (!r.file) { gaps.push({ kind: 'unresolved-import', path: rel, line: i.l, spec: i.s.replace(/^py:/, '').slice(0, 120), reason: r.unresolved, ...(r.candidates ? { candidates: r.candidates } : {}) }); continue; }
      const basis = r.basis ?? 'static';
      const names = (i.n ?? []).map(([n]) => n);
      const extra = { how: i.k, ...(names.length ? { names } : {}), ...(i.ns ? { namespace: true } : {}), ...(r.note ? { note: r.note } : {}), ...(r.via ? { via: r.via } : {}) };
      add(fileId(rel), fileId(r.file), i.k === 'reexport' ? 'reexports' : 'imports', basis, rel, i.l, extra);
      for (const [name, as] of i.n ?? []) {
        if (name === '*') continue;
        const hit = declared(r.file, name);
        // Python `from package import module` binds a module, not a name.
        const submodule = !hit && i.s.startsWith('py:') ? resolver.resolve(rel, `${i.s}${/\.$/.test(i.s) ? '' : '.'}${name}`).file : null;
        if (submodule) { local.set(as, { file: submodule, namespace: true }); add(fileId(rel), fileId(submodule), 'imports', basis, rel, i.l, { how: i.k, namespace: true }); continue; }
        if (!hit) { if (facts.get(r.file) && !facts.get(r.file).error && i.k !== 'type') gaps.push({ kind: 'unresolved-name', path: rel, line: i.l, spec: name, reason: 'not-found-in-source', target: r.file }); continue; }
        local.set(as, hit);
        if (hit.file !== r.file && hit.file !== rel && i.k !== 'reexport') add(fileId(rel), fileId(hit.file), 'uses', basis, rel, i.l, { how: i.k, names: [hit.name ?? name], via: r.file });
      }
      if (i.ns) local.set(i.ns, { file: r.file, namespace: true });
    }
    for (const d of f.dynamic ?? []) gaps.push({ kind: `dynamic-${d.k}`, path: rel, line: d.l, reason: 'computed-at-runtime' });
    if (f.error) gaps.push({ kind: 'parse-error', path: rel, line: null, reason: f.error });
  }
  const nameIn = (rel, name) => {
    if (!name) return null;
    const [head, member] = name.split('.');
    const hit = bindings.get(rel)?.get(head);
    if (hit?.namespace && member) { const d = declared(hit.file, member); return d?.name ? symId(d.file, d.name) : fileId(hit.file); }
    if (hit) return hit.name ? symId(hit.file, hit.name) : fileId(hit.file);
    return symbols.has(symId(rel, head)) ? symId(rel, head) : null;
  };
  const from = (rel, decl) => (decl && symbols.has(symId(rel, decl)) ? symId(rel, decl) : fileId(rel));
  for (const [rel, f] of facts) for (const [decl, name, member, line] of f.refs ?? []) { const to = nameIn(rel, member ? `${name}.${member}` : name); if (to) add(from(rel, decl), to, 'references', 'static', rel, line); }

  // ---------- tables ----------
  const tables = new Map();
  const tableKey = (t) => t.toLowerCase();
  for (const [rel, f] of facts) for (const t of f.tableDefs ?? []) {
    const id = `table:${t.t}`;
    const entry = tables.get(tableKey(t.t)) ?? { id, name: t.t, path: rel, line: t.l, defined: [] };
    entry.defined.push({ path: rel, line: t.l, how: t.how });
    tables.set(tableKey(t.t), entry);
    if (t.how === 'prisma') tables.set('prisma:' + t.n.toLowerCase(), entry);
    if (t.n && t.how === 'drizzle') tables.set(`local:${rel}#${t.n}`, entry);
  }
  for (const [rel, f] of facts) for (const t of f.tables ?? []) {
    let entry = null;
    if (t.how === 'sql') entry = tables.get(tableKey(t.t)) ?? tables.get(tableKey(t.t.split('.').pop()));
    else if (t.how === 'prisma') entry = tables.get('prisma:' + t.t.toLowerCase());
    else { const hit = bindings.get(rel)?.get(t.t) ?? { file: rel, name: t.t }; entry = tables.get(`local:${hit.file}#${hit.name}`); if (!entry) continue; }
    if (!entry) { entry = { id: `table:${t.t}`, name: t.t, path: null, line: null, defined: [] }; tables.set(tableKey(t.t), entry); }
    add(from(rel, t.d), entry.id, t.op === 'write' ? 'mayWrite' : 'mayRead', 'inferred', rel, t.l, { how: t.how });
  }

  // ---------- endpoints ----------
  const ownerOf = (rel) => resolver.owner(rel) ?? 'pkg:.';
  const endpoints = new Map();
  const isNext = (dir) => project.targets.some((t) => t.dir === dir && t.router === 'next') || apps.some((a) => a.dir === dir && a.framework === 'next');
  const routerKey = (rel, name, member) => {
    const hit = bindings.get(rel)?.get(name);
    if (!hit) return `${rel}#${name}`;
    if (hit.namespace) { const d = member && declared(hit.file, member); return d ? `${d.file}#${d.name}` : `${hit.file}#${member ?? 'default'}`; }
    return `${hit.file}#${hit.name}`;
  };
  const mounts = new Map();
  for (const [rel, f] of facts) for (const m of f.mounts ?? []) { const key = routerKey(rel, m.t, m.member); mounts.set(key, [...(mounts.get(key) ?? []), { parent: `${rel}#${m.r}`, prefix: m.p, path: rel, line: m.l }]); }
  const prefixes = (key, seen = new Set()) => {
    if (seen.has(key)) return [];
    const up = mounts.get(key);
    if (!up) return [''];
    return [...new Set(up.flatMap((m) => prefixes(m.parent, new Set([...seen, key])).map((p) => p + m.prefix)))].slice(0, 8);
  };
  const endpoint = (rel, e, order) => {
    const scopes = e.r ? prefixes(`${rel}#${e.r}`) : [''];
    // A router passed into a function (`export function routes(app)`) has no visible mount point.
    for (const prefix of scopes) {
      const full = normalizeRoute((prefix + '/' + e.p).replace(/\/+/g, '/').replace(/(.)\/$/, '$1'));
      const pkg = ownerOf(rel);
      const id = `endpoint:${pkg.slice(4)}#${e.m} ${full}`;
      if (endpoints.has(id)) { gaps.push({ kind: 'duplicate-endpoint', path: rel, line: e.l, reason: `${e.m} ${full} is also declared at ${endpoints.get(id).path}:${endpoints.get(id).line}` }); continue; }
      endpoints.set(id, { id, method: e.m, route: full, package: pkg, path: rel, line: e.l, basis: e.basis, order, router: e.r ? `${rel}#${e.r}` : null, middleware: e.mw ?? [], handler: e.h ?? null });
      const handler = nameIn(rel, e.h);
      if (handler) add(id, handler, 'handledBy', e.basis, rel, e.l);
      else if (e.inline) { add(id, fileId(rel), 'handledBy', e.basis, rel, e.l, { note: 'Inline handler' }); }
      else gaps.push({ kind: 'unresolved-handler', path: rel, line: e.l, reason: 'handler-not-found' });
      // Code inside an inline handler is attributed by line range.
      if (e.inline) inline.push({ id, rel, from: e.l, to: e.inline });
      (e.mw ?? []).forEach((name, step) => { const to = nameIn(rel, name); if (to) add(id, to, 'guardedBy', e.basis, rel, e.l, { step }); });
    }
  };
  const inline = [];
  for (const [rel, f] of facts) (f.endpoints ?? []).forEach((e, i) => endpoint(rel, e, i));
  for (const f of files) {
    const m = /^(?:(.*)\/)?(?:src\/)?app\/(?:(.*)\/)?route\.[cm]?[jt]sx?$/.exec(f.path) ?? /^(?:(.*)\/)?(?:src\/)?pages\/(api\/.*)\.[cm]?[jt]sx?$/.exec(f.path);
    const dir = m && (m[1] ?? '.').replace(/(^|\/)src$/, '') || '.';
    if (!m || !isNext(dir)) continue;
    const pagesApi = /(^|\/)pages\/api\//.test(f.path);
    const pattern = pagesApi ? '/' + m[2].replace(/\/index$/, '') : appRouterPattern(m[2] ?? '');
    if (!pattern) continue;
    for (const e of facts.get(f.path)?.exports ?? []) if (pagesApi ? e.n === 'default' : /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(e.n)) endpoint(f.path, { m: pagesApi ? 'ANY' : e.n, p: pattern, l: e.l, h: e.local ?? e.n, mw: [], basis: 'static' }, 0);
  }
  // Re-point references made inside an inline handler at its endpoint, so the chain does not stop at the file.
  const inlineFiles = new Set(inline.map((span) => span.rel));
  const inner = [...edges.values()].filter((e) => inlineFiles.has(e.path) && ['references', 'mayRead', 'mayWrite'].includes(e.kind));
  for (const span of inline) for (const e of inner) if (e.path === span.rel && e.line >= span.from && e.line <= span.to) add(span.id, e.to, e.kind, e.basis, e.path, e.line, e.how ? { how: e.how } : {});

  // ---------- routes ----------
  const routes = new Map();
  const route = (dir, app, pattern, rel, line, basis, component) => {
    const full = normalizeRoute(pattern);
    const id = `route:${dir}#${full}`;
    if (!routes.has(id)) routes.set(id, { id, route: full, pattern, dir, package: ownerOf(rel), path: rel, line, basis, app: app?.id ?? null });
    if (component) add(id, component, 'renders', basis, rel, line);
    return id;
  };
  const appAt = (dir) => apps.find((a) => a.dir === dir);
  const nextDirs = new Set([...project.targets.filter((t) => t.router === 'next').map((t) => t.dir), ...apps.filter((a) => a.framework === 'next').map((a) => a.dir)]);
  for (const dir of nextDirs) for (const folder of ['app', 'src/app', 'pages', 'src/pages']) {
    const base = joinDir(dir, folder) + '/';
    const isApp = folder.endsWith('app');
    for (const f of files) {
      if (!f.path.startsWith(base)) continue;
      const rel = f.path.slice(base.length);
      if (isApp ? !/(^|\/)page\.(tsx|ts|jsx|js|mdx)$/.test(rel) : !/\.(tsx|ts|jsx|js|mdx)$/.test(rel)) continue;
      const pattern = isApp ? appRouterPattern(dirOf(rel) === '.' ? '' : dirOf(rel)) : pagesRouterPattern(rel);
      if (!pattern) continue;
      const def = (facts.get(f.path)?.exports ?? []).find((e) => e.n === 'default');
      const id = route(dir, appAt(dir), pattern, f.path, def?.l ?? 1, 'convention', def?.local ? from(f.path, def.local) : fileId(f.path));
      if (isApp) for (let d = dirOf(f.path); (d + '/').startsWith(base) || d + '/' === base; d = dirOf(d)) { const layout = ['tsx', 'ts', 'jsx', 'js'].map((x) => `${d}/layout.${x}`).find((p) => resolver.set.has(p)); if (layout) add(id, fileId(layout), 'wrappedBy', 'convention', layout, 1); if (d + '/' === base) break; }
    }
  }
  for (const [rel, f] of facts) for (const r of f.routes ?? []) {
    const pkg = project.packages.find((p) => p.id === ownerOf(rel));
    const target = r.s ? resolver.resolve(rel, r.s).file : null;
    const component = target ? fileId(target) : nameIn(rel, r.c);
    if (!component && (r.s || r.c)) gaps.push({ kind: 'unresolved-component', path: rel, line: r.l, reason: 'component-not-found' });
    route(pkg?.dir ?? '.', appAt(pkg?.dir ?? '.'), r.p, rel, r.l, 'static', component);
  }

  // ---------- requests → endpoints ----------
  const requests = new Map();
  const listens = new Map();
  for (const [rel, f] of facts) for (const l of f.listens ?? []) listens.set(l.port, new Set([...(listens.get(l.port) ?? []), ownerOf(rel)]));
  for (const t of project.targets) if (t.kind === 'api') for (const p of t.ports) if (p.basis === 'declared') listens.set(p.port, new Set([...(listens.get(p.port) ?? []), t.package]));
  const proxies = new Map();
  for (const [rel, f] of facts) if (f.proxies) proxies.set(ownerOf(rel), f.proxies.map((p) => ({ ...p, path: rel })));
  for (const [rel, f] of facts) for (const q of f.requests ?? []) {
    const id = `request:${rel}#${q.m} ${q.p}`;
    const item = { id, method: q.m, route: q.p, host: q.host ?? null, unknownBase: !!q.base, path: rel, line: q.l, test: category.get(rel) === 'test', ...matchEndpoint(q, rel) };
    if (requests.has(id)) continue;
    requests.set(id, item);
    add(from(rel, q.d), id, 'sends', 'static', rel, q.l);
    for (const c of item.candidates) add(id, c, 'mayReach', 'inferred', rel, q.l, { match: item.match });
  }
  function matchEndpoint(q, rel) {
    if (q.host && !/^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(q.host)) return { candidates: [], match: 'external', why: 'This request goes to another host.' };
    const scoped = [...new Set([ownerOf(rel), ...consumersOf(ownerOf(rel))])].flatMap((p) => proxies.get(p) ?? []).filter((p) => q.p === p.p || q.p.startsWith(p.p.replace(/\/?$/, '/')));
    const proxy = scoped.sort((a, b) => b.p.length - a.p.length)[0];
    const port = Number(/:(\d+)$/.exec(q.host ?? '')?.[1]) || proxy?.port;
    const wanted = proxy?.strip ? q.p.slice(proxy.p.length) || '/' : q.p;
    let list = [...endpoints.values()].filter((e) => e.method === 'ANY' || e.method === q.m).map((e) => ({ e, fit: pathFit(wanted, e.route) })).filter((x) => x.fit);
    const best = Math.max(0, ...list.map((x) => x.fit));
    list = list.filter((x) => x.fit === best);
    const ports = port && listens.get(port);
    if (ports) { const narrowed = list.filter((x) => ports.has(x.e.package)); if (narrowed.length) list = narrowed; }
    // Within one router the first registration wins; that is how Express-style routers behave.
    const firsts = list.filter((x) => !list.some((y) => y !== x && x.e.router && y.e.router === x.e.router && y.e.order < x.e.order));
    const why = !firsts.length ? 'No endpoint in this project declares this method and path.' : firsts.length > 1 ? 'More than one service declares this method and path.' : ports ? `Matched by method, path and ${proxy ? 'proxy' : 'port'} ${port}.` : 'Matched by method and path. The service address was not checked.';
    return { candidates: firsts.map((x) => x.e.id).sort(), match: firsts.length === 1 ? 'single' : firsts.length ? 'ambiguous' : 'none', why };
  }
  function consumersOf(pkg) { return project.edges.filter((e) => e.to === pkg).map((e) => e.from); }

  // ---------- possible states ----------
  // A branch in source is something the app could show. It is never reported as seen.
  const states = [], known = new Set();
  for (const [rel, f] of facts) for (const c of f.states ?? []) {
    const id = `candidate:${rel}#${c.l}${c.v ? ':' + c.v : ''}`;
    if (known.has(id)) continue;
    known.add(id);
    const component = c.to && /^[A-Z]/.test(c.to) ? nameIn(rel, c.to) : null;
    states.push({ id, kind: c.k, on: c.on, value: c.v, shows: c.to, path: rel, line: c.l, within: c.d, guards: c.g ?? [], ...(c.otherwise ? { otherwise: true } : {}), ...(c.through ? { through: true } : {}), ...(c.next ? { next: c.next } : {}), ...(c.moves ? { moves: c.moves } : {}) });
    if (component) add(id, component, 'renders', 'static', rel, c.l);
  }
  const ui = [...facts].flatMap(([rel, f]) => (f.ui ?? []).map((u) => ({ ...u, path: rel })));

  const diagnostics = resolver.diagnostics;
  const order = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return {
    edges: [...edges.values()].sort(order), gaps: gaps.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : (a.line ?? 0) - (b.line ?? 0))), diagnostics,
    routes: [...routes.values()].sort(order), endpoints: [...endpoints.values()].sort(order), requests: [...requests.values()].sort(order),
    tables: [...new Map([...tables.values()].map((t) => [t.id, t])).values()].sort(order),
    externals: externalUse(bindings, ownerOf), states: states.sort(order), ui,
  };
}

/** Which registry packages each local package really imports. */
function externalUse(bindings, ownerOf) {
  const use = {};
  for (const [rel, local] of bindings) for (const name of local.externals ?? []) if (name !== 'node') { const p = (use[ownerOf(rel)] ??= {}); (p[name] ??= []).push(rel); }
  for (const p of Object.values(use)) for (const name of Object.keys(p)) p[name] = { files: p[name].length, example: p[name].sort()[0] };
  return use;
}
