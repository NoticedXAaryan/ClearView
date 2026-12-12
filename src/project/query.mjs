// One read-only query layer for the CLI, the gallery and MCP. Every answer carries its snapshot, scope, evidence and
// what is unknown, and fits a declared size. Nothing here reads source text or changes a file.
import { hashText } from './inventory.mjs';
import { dirOf } from './packages.mjs';

export const QUERY_VERSION = 1;
const FLOW = new Set(['renders', 'wrappedBy', 'references', 'sends', 'mayReach', 'reached', 'handledBy', 'guardedBy', 'mayRead', 'mayWrite', 'shows', 'ran', 'called', 'mayMatch']);
const USE = new Set(['imports', 'uses', 'reexports', 'references']);
export const BASIS_WORDS = {
  declared: 'Declared in a manifest', static: 'Read from source', convention: 'Matched by file convention', inferred: 'Likely, not confirmed',
  'fixture-observed': 'Seen with sample data', 'live-observed': 'Seen in a live run', 'trace-observed': 'Seen in an imported trace', 'imported-observed': 'Seen in an imported screen',
};
const rank = { 'imported-observed': 1, 'live-observed': 0, 'trace-observed': 0, 'fixture-observed': 1, declared: 2, static: 2, convention: 3, inferred: 4 };
const fileOf = (id) => id.startsWith('file:') ? id.slice(5) : id.startsWith('symbol:') ? id.slice(7).replace(/#[^#]*$/, '') : null;
const at = (p, line) => p ? (line ? `${p}:${line}` : p) : null;
const unique = (list) => [...new Set(list)];
const tokens = (s) => String(s).toLowerCase().split(/[^a-z0-9@:*[\].]+/).filter(Boolean);
const estimate = (value) => Math.ceil(Buffer.byteLength(JSON.stringify(value)) / 4);

const problem = (code, message, extra = {}) => ({ schemaVersion: QUERY_VERSION, error: { code, message, ...extra } });

/**
 * Fit a response into a size budget. `trim` names the lists that may shrink, least important first.
 * Uncertainty and the next step are never dropped; if they alone do not fit, return a small error.
 * The size is the compact JSON answer: what a tool reads, before any protocol envelope around it.
 */
export function fit(response, budget, trim = []) {
  if (!budget) return response;
  const limit = Math.max(1, Number(budget) || 0);
  const value = structuredClone(response);
  // Five digits reserve room for the estimate itself.
  value.budget = { limit, estimatedTokens: 99999, method: 'UTF-8 bytes / 4' };
  const size = () => estimate(value);
  for (const name of trim) {
    const list = value[name];
    if (!Array.isArray(list)) continue;
    const start = list.length;
    while (size() > limit && list.length) {
      // Drop in proportion to the overshoot so large lists do not need thousands of passes.
      list.splice(-Math.max(1, Math.floor(list.length * Math.min(0.5, 1 - limit / size()))));
      value.truncated = true;
      value.omitted = { ...value.omitted, [name]: (response.omitted?.[name] ?? 0) + start - list.length };
    }
  }
  if (size() > limit) return { ...problem('budget-too-small', `The shortest complete answer needs about ${size()} tokens.`, { minimum: size() }), snapshot: response.snapshot, next: { action: 'raise-budget', budget: size() + 40 } };
  value.budget.estimatedTokens = size();
  return value;
}

export function createQueries(index, { overlay = { nodes: [], edges: [] }, tasks = [], previous = () => null, packageManager = null, historical = false } = {}) {
  const files = new Map(index.files.map((f) => [f.path, f]));
  const packages = new Map(index.packages.map((p) => [p.id, p]));
  const targets = new Map(index.targets.map((t) => [t.id, t]));
  const edges = [...index.edges, ...overlay.edges];
  const symbols = new Map(index.symbols.map(([p, name, kind, line, end, exported]) => [`symbol:${p}#${name}`, { id: `symbol:${p}#${name}`, name, kind, path: p, line, end, exported: !!exported }]));
  const inside = new Map();
  for (const s of symbols.values()) inside.set(s.path, [...(inside.get(s.path) ?? []), s.id]);
  const nodes = new Map();
  for (const f of index.files) nodes.set(`file:${f.path}`, { id: `file:${f.path}`, type: 'file', name: f.path.split('/').pop(), path: f.path, package: f.owner, category: f.category });
  for (const s of symbols.values()) nodes.set(s.id, { ...s, type: 'symbol', package: files.get(s.path)?.owner });
  for (const p of index.packages) nodes.set(p.id, { id: p.id, type: 'package', name: p.name ?? p.dir, path: p.manifest, package: p.id });
  for (const t of index.targets) nodes.set(t.id, { id: t.id, type: 'target', name: `${packages.get(t.package)?.name ?? t.dir} (${t.kind})`, path: packages.get(t.package)?.manifest, package: t.package });
  for (const r of index.routes) nodes.set(r.id, { ...r, type: 'route', name: r.route });
  for (const e of index.endpoints) nodes.set(e.id, { ...e, type: 'endpoint', name: `${e.method} ${e.route}` });
  for (const r of index.requests) nodes.set(r.id, { ...r, type: 'request', name: `${r.method} ${r.route}`, package: files.get(r.path)?.owner });
  for (const t of index.tables) nodes.set(t.id, { ...t, type: 'table', package: t.path ? files.get(t.path)?.owner : null });
  for (const c of index.states ?? []) nodes.set(c.id, { ...c, type: 'candidate', name: c.value ?? c.shows ?? c.kind, package: files.get(c.path)?.owner });
  for (const n of overlay.nodes) nodes.set(n.id, n);
  for (const t of tasks) nodes.set(`task:${t.id}`, { id: `task:${t.id}`, type: 'task', name: t.text.split('\n')[0].slice(0, 100), path: null, state: t.state, owner: t.owner, package: null });
  const out = new Map(), into = new Map();
  const push = (map, key, e) => { const list = map.get(key); if (list) list.push(e); else map.set(key, [e]); };
  for (const e of edges) { push(out, e.from, e); push(into, e.to, e); }
  const byId = new Map(edges.map((e) => [e.id, e]));
  for (const e of index.declared) { const id = 'e_' + hashText(`${e.from}|${e.to}|${e.scope}`).slice(0, 12); const full = { ...e, id }; byId.set(id, full); push(out, e.from, full); push(into, e.to, full); }
  const leaving = (id) => id.startsWith('file:') ? [...(out.get(id) ?? []), ...(inside.get(id.slice(5)) ?? []).flatMap((s) => out.get(s) ?? [])] : out.get(id) ?? [];
  const entering = (id) => id.startsWith('file:') ? [...(into.get(id) ?? []), ...(inside.get(id.slice(5)) ?? []).flatMap((s) => into.get(s) ?? [])] : into.get(id) ?? [];
  const isTest = (p) => files.get(p)?.category === 'test';

  // ---------- scope ----------
  const appFor = (dir) => index.apps.find((a) => a.dir === dir);
  function scopeOf(scope) {
    if (!scope || scope === 'all') return { label: 'all', has: () => true };
    const app = index.apps.find((a) => a.id === scope || a.name === scope);
    const pkg = index.packages.find((p) => p.id === scope || p.name === scope || p.dir === scope || (app?.dir && p.dir === app.dir))
      ?? index.packages.filter((p) => p.dir.split('/').pop() === scope || p.name?.split('/').pop() === scope).filter((p, i, all) => all.length === 1)[0];
    const dir = pkg?.dir ?? app?.dir;
    if (dir == null && !app) return null;
    return { label: app?.id ?? pkg?.name ?? pkg?.dir ?? scope, app: app?.id, package: pkg?.id, has: (n) => (app && n.app === app.id) || (pkg && n.package === pkg.id) || (n.path != null && (dir === '.' || n.path.startsWith(dir + '/'))) };
  }
  const badScope = (scope) => problem('unknown-scope', `No app or package called "${String(scope).slice(0, 60)}".`, { choices: unique([...index.apps.map((a) => a.id), ...index.packages.map((p) => p.name ?? p.dir)]).slice(0, 12) });
  const base = (scope = 'all') => ({ schemaVersion: QUERY_VERSION, snapshot: index.snapshot, scope, scannedAt: index.scannedAt, ...(historical ? { freshness: { state: 'historical' } } : {}), ...(index.complete ? {} : { partial: index.stopped }) });

  // ---------- pages ----------
  // A cursor is tied to the question, the index and the recorded evidence it was made from.
  const generation = hashText(JSON.stringify([overlay.nodes.map((n) => [n.id, n.capturedAt ?? null]), overlay.edges.map((e) => e.id), tasks.map((t) => [t.id, t.updatedAt])])).slice(0, 8);
  const cursorFor = (query, offset) => Buffer.from(JSON.stringify([hashText(JSON.stringify(query)), index.snapshot, generation, offset])).toString('base64url');
  function offsetFrom(cursor, query) {
    if (!cursor) return 0;
    try {
      const [q, snapshot, made, offset] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
      if (q !== hashText(JSON.stringify(query)) || !Number.isInteger(offset) || offset < 0) return problem('invalid-cursor', 'This cursor belongs to a different query. Start again without it.');
      if (snapshot !== index.snapshot || made !== generation) return problem('stale-cursor', 'The project or its recordings changed. Start the query again without a cursor.');
      return offset;
    } catch { return problem('invalid-cursor', 'This cursor could not be read. Start again without it.'); }
  }
  /**
   * Answer with one page of a stable list. The next page starts after the last row that was really sent,
   * so trimming for size can make a page shorter but can never skip a row.
   * `place(rows)` puts the rows into the answer; `lists` names where they go, most important first.
   */
  function paged(rows, query, { cursor, limit, budget, lists, trim = [], body, place }) {
    const offset = offsetFrom(cursor, query);
    if (offset.error) return offset;
    const size = Math.min(200, Math.max(1, Number(limit) || 10));
    const slice = rows.slice(offset, offset + size);
    const first = offset === 0;
    const sent = (a) => lists.reduce((n, name) => n + (a[name]?.length ?? 0), 0);
    // Reserve space for the longest cursor this list can need.
    const reserve = rows.length ? cursorFor(query, rows.length) : null;
    const value = fit({ ...body(first), ...place(slice), truncated: offset + slice.length < rows.length, nextCursor: reserve }, budget, [...trim, ...lists.toReversed()]);
    if (value.error) return value;
    const end = offset + sent(value);
    if (slice.length && end === offset) {
      const least = fit({ ...body(first), ...place(slice.slice(0, 1)), nextCursor: reserve }, 1, []);
      return { ...least, next: { action: 'raise-budget', budget: least.error.minimum + 40 } };
    }
    if (value.omitted) { for (const name of lists) delete value.omitted[name]; if (!Object.keys(value.omitted).length) delete value.omitted; }
    value.nextCursor = end < rows.length ? cursorFor(query, end) : null;
    value.truncated = end < rows.length || !!value.omitted;
    if (value.budget) value.budget.estimatedTokens = estimate(value);
    return value;
  }

  // ---------- find ----------
  let searchable;
  const entries = () => searchable ??= [...nodes.values()].filter((n) => n.type !== 'symbol' || n.kind !== 'value' || n.exported).map((n) => ({ n, name: String(n.name ?? '').toLowerCase(), text: `${n.name} ${n.path ?? ''} ${n.id} ${n.heading ?? ''}`.toLowerCase() }));
  const TYPE_WEIGHT = { package: 9, target: 8, screen: 8, route: 7, endpoint: 7, journey: 6, step: 4, table: 6, task: 5, symbol: 4, file: 3, request: 2, state: 6, element: 5, candidate: 3 };
  function match(query, { kind, scope }) {
    const wanted = tokens(query);
    const phrase = String(query).trim().toLowerCase();
    if (!wanted.length) return [];
    const kinds = kind ? new Set([kind].flat()) : null;
    const hits = [];
    for (const { n, name, text } of entries()) {
      if (kinds && !kinds.has(n.type) && !(n.type === 'file' && kinds.has(n.category))) continue;
      if (!wanted.every((t) => text.includes(t)) || !scope.has(n)) continue;
      const words = name.split(/[^a-z0-9]+|(?=[A-Z])/);
      let score = TYPE_WEIGHT[n.type] ?? 1;
      let why = 'path';
      if (n.id.toLowerCase() === phrase || n.path?.toLowerCase() === phrase) { score += 120; why = 'exact path'; } else if (name === phrase) { score += 100; why = 'exact name'; } else if (name.startsWith(phrase)) { score += 60; why = 'name starts with it'; } else if (wanted.every((t) => words.includes(t))) { score += 50; why = 'words in the name'; } else if (wanted.every((t) => name.includes(t))) { score += 35; why = 'part of the name'; }
      if (n.exported) score += 3;
      if (n.category === 'test' || (n.path && isTest(n.path))) score -= 6;
      if (n.category === 'generated') score -= 15;
      hits.push({ n, score: score - Math.min(5, text.length / 80), why });
    }
    return hits.sort((a, b) => b.score - a.score || (a.n.id < b.n.id ? -1 : 1));
  }
  const brief = (n) => ({ id: n.id, kind: n.type === 'file' ? n.category : n.type, name: n.name, at: at(n.path, n.line), ...(n.package && packages.get(n.package)?.name ? { package: packages.get(n.package).name } : {}), ...(n.mode ? { mode: n.mode } : {}), ...(n.state ? { state: n.state } : {}), ...(n.recording ? { recording: n.recording, observation: n.n } : {}) });
  function find({ query, kind, scope: wanted, limit = 10, cursor, budget, guides = [] } = {}) {
    if (typeof query !== 'string' || !query.trim()) return problem('missing-query', 'Add a name, route, path or word to find.');
    if (query.length > 300) return problem('query-too-long', 'Use at most 300 characters.');
    const scope = scopeOf(wanted);
    if (!scope) return badScope(wanted);
    const hits = match(query, { kind, scope });
    const elsewhere = !hits.length && scope.label !== 'all' ? match(query, { kind, scope: { has: () => true } }).length : 0;
    return paged(hits, ['find', query, [kind ?? []].flat().sort(), scope.label], {
      cursor, limit, budget, lists: ['results'], trim: ['guides'],
      body: (first) => ({
        ...base(scope.label),
        answer: hits.length ? `${hits.length} match${hits.length === 1 ? '' : 'es'} for "${query}".` : elsewhere ? `Nothing in ${scope.label}. ${elsewhere} in other apps.` : `Nothing matches "${query}".`,
        total: hits.length, ...(elsewhere ? { elsewhere } : {}), ...(first && guides.length ? { guides } : {}),
        unknown: hits.length ? [] : unknownFor(),
        next: hits.length ? { action: 'explain', target: hits[0].n.id } : elsewhere ? { action: 'find', query, scope: 'all' } : { action: 'scan' },
      }),
      place: (rows) => ({ results: rows.map(({ n, why }) => ({ ...brief(n), matched: why })) }),
    });
  }
  function unknownFor() {
    const list = [];
    if (!index.complete) list.push(`The last scan stopped early (${index.stopped}).`);
    if (index.counts.failed) list.push(`${index.counts.failed} files could not be read or parsed.`);
    if (index.counts.unparsedLanguages.length) list.push(`Symbols are not read from ${index.counts.unparsedLanguages.slice(0, 5).join(', ')} files.`);
    return list;
  }

  /** Find the one node a person means, or say why it is unclear. */
  function locate(text, scope = { has: () => true }) {
    const raw = String(text ?? '').trim().replaceAll('\\', '/').replace(/^\.\//, '');
    if (nodes.has(raw)) return { node: nodes.get(raw) };
    const clean = raw.replace(/:(\d+)$/, '').replace(/\/$/, '');
    const line = Number(/:(\d+)$/.exec(raw)?.[1]);
    if (files.has(clean)) {
      const symbol = line && (inside.get(clean) ?? []).map((id) => symbols.get(id)).filter((s) => s.line <= line && s.end >= line).sort((a, b) => b.line - a.line)[0];
      return { node: nodes.get(symbol ? symbol.id : `file:${clean}`) };
    }
    if (nodes.has('symbol:' + clean)) return { node: nodes.get('symbol:' + clean) };
    const exact = [...nodes.values()].filter((n) => scope.has(n) && (n.name === raw || n.name === clean || (n.type === 'package' && n.path && dirOf(n.path) === clean)));
    const order = ['package', 'screen', 'journey', 'route', 'endpoint', 'table', 'symbol', 'file'];
    for (const type of order) { const same = exact.filter((n) => n.type === type && (type !== 'symbol' || n.exported || exact.length === 1)); if (same.length === 1) return { node: same[0] }; if (same.length > 1) return { candidates: same }; }
    const near = match(raw, { scope }).slice(0, 5).map((h) => h.n);
    return { candidates: near, missing: true };
  }
  const unclear = (text, found) => problem(found.missing ? 'not-found' : 'ambiguous', found.missing ? `Nothing is called "${String(text).slice(0, 120)}".` : `"${String(text).slice(0, 120)}" matches several things. Choose an ID.`, { candidates: found.candidates.slice(0, 6).map(brief) });

  // ---------- relations ----------
  const link = (e, to) => { const n = nodes.get(to); return { id: to, kind: n?.type ?? 'unknown', name: n?.type === 'file' ? n.path : n?.name ?? to, at: at(e.path, e.line ?? e.pointer), basis: e.basis, via: e.kind, e: e.id, ...(e.scope ? { scope: e.scope } : {}), ...(e.match === 'ambiguous' ? { ambiguous: true } : {}), ...(e.status ? { status: e.status } : {}) }; };
  /** Files that use a file or symbol directly. Named imports through an index file count for the declaring file only. */
  function directUsers(id, names = null) {
    const own = fileOf(id);
    const users = new Map();
    const symbolName = id.startsWith('symbol:') ? symbols.get(id)?.name : null;
    const list = symbolName ? [...(into.get(id) ?? []), ...(into.get(`file:${own}`) ?? []).filter((e) => e.namespace || (e.names ?? []).some((n) => n === symbolName || (n === 'default' && exportsAs(own, symbolName, 'default'))))] : entering(id);
    for (const e of list) {
      if (!USE.has(e.kind)) continue;
      const user = fileOf(e.from);
      if (!user || user === own) continue;
      const previousEdge = users.get(user);
      if (!previousEdge || (previousEdge.kind === 'imports' && e.kind !== 'imports') || (e.kind === 'references' && e.from.startsWith('symbol:'))) users.set(user, { ...e, reexport: e.kind === 'reexports' || previousEdge?.reexport });
    }
    return users;
  }
  const exportsAs = (file, local, name) => (into.get(`file:${file}`) ?? []).some((e) => e.names?.includes(name)) && (inside.get(file) ?? []).length > 0 && symbols.get(`symbol:${file}#${local}`)?.exported;
  const testsFor = (paths) => { const found = new Map(); for (const p of paths) if (isTest(p)) found.set(p, true); return [...found.keys()]; };

  /** Follow the code path behind a node: component, request, endpoint, handler, table. */
  function chain(start, { depth = 8, limit = 40 } = {}) {
    const steps = [];
    const seen = new Set([start]);
    let queue = [{ id: start, depth: 0 }];
    while (queue.length && steps.length < limit) {
      const item = queue.shift();
      if (item.depth >= depth) continue;
      const list = leaving(item.id).filter((e) => FLOW.has(e.kind)).sort((a, b) => (a.step ?? 99) - (b.step ?? 99) || (a.line ?? 0) - (b.line ?? 0) || (a.id < b.id ? -1 : 1));
      for (const e of list) {
        if (seen.has(e.to) || (item.id.startsWith('file:') && fileOf(e.to) === item.id.slice(5))) continue;
        seen.add(e.to);
        steps.push({ depth: item.depth + 1, from: item.id, ...link(e, e.to) });
        queue.push({ id: e.to, depth: item.depth + 1 });
      }
    }
    return steps;
  }
  function reverseChain(start, { depth = 8 } = {}) {
    const seen = new Map([[start, 0]]);
    const found = [];
    const queue = [start];
    while (queue.length) {
      const id = queue.shift();
      const d = seen.get(id);
      if (d >= depth) continue;
      const sources = [...(into.get(id) ?? []), ...(id.startsWith('symbol:') && !symbols.get(id)?.exported ? [] : [])];
      // Reaching a symbol also means reaching the component file that renders it, when the file is the unit (Vue, Svelte, Astro).
      const own = fileOf(id);
      if (id.startsWith('symbol:') && /\.(vue|svelte|astro)$/.test(own)) sources.push(...(into.get(`file:${own}`) ?? []));
      for (const e of sources) if (FLOW.has(e.kind) && !seen.has(e.from)) { seen.set(e.from, d + 1); found.push({ depth: d + 1, ...link(e, e.from), kind: nodes.get(e.from)?.type }); queue.push(e.from); }
    }
    return found;
  }
  const gapsIn = (paths) => { const set = new Set(paths); return index.gaps.filter((g) => set.has(g.path)); };
  const gapText = (g) => ({ 'dynamic-import': 'An import is chosen at run time', 'dynamic-request': 'A request address is built at run time', 'dynamic-route': 'A route path is built at run time', 'dynamic-alias': 'An import alias is computed', 'unresolved-import': `Import "${g.spec}" was not found`, 'unresolved-name': `"${g.spec}" was not found in ${g.target}`, 'unresolved-handler': 'The endpoint handler was not identified', 'unresolved-component': 'The route component was not identified', 'parse-error': 'This file could not be parsed', 'duplicate-endpoint': g.reason }[g.kind] ?? g.kind) + ` (${at(g.path, g.line)}).`;

  function explain({ target, depth = 1, budget, scope: wanted } = {}) {
    if (/^(st|el)_/.test(target ?? '') && nodes.has(target)) { const n = nodes.get(target); return fit({ ...base(), answer: n.summary, subject: brief(n), unknown: [], next: { action: n.type === 'state' ? 'state' : 'element', target } }, budget); }
    if (byId.has(target)) { const e = byId.get(target); return fit({ ...base(), answer: `${BASIS_WORDS[e.basis] ?? e.basis}: ${e.from} ${e.kind} ${e.to}.`, evidence: { ...e, at: at(e.path, e.line ?? e.pointer) }, unknown: [], next: { action: 'explain', target: e.to } }, budget); }
    const scope = scopeOf(wanted);
    if (!scope) return badScope(wanted);
    const found = locate(target, scope);
    if (!found.node) return unclear(target, found);
    const n = found.node;
    const unknown = [];
    const body = { subject: { ...brief(n), kind: n.type } };
    const lists = [];
    const list = (name, value) => { if (value.length) { body[name] = value; lists.unshift(name); } };
    let answer = `${n.name} is defined in ${at(n.path, n.line) ?? 'the recorded evidence'}.`;
    let next = null;
    if (n.type === 'package' || n.type === 'target') {
      const p = packages.get(n.package);
      const own = p.targets.map((id) => targets.get(id));
      const imported = new Map();
      for (const e of index.edges) if (['imports', 'uses'].includes(e.kind) && files.get(fileOf(e.to))?.owner === p.id) { const user = files.get(e.path); if (user?.owner && user.owner !== p.id && !imported.has(user.owner)) imported.set(user.owner, e); }
      const declared = (into.get(p.id) ?? []).filter((e) => e.kind === 'declaresDependency');
      answer = `${p.name ?? p.dir} is ${own.length ? own.map((t) => describe(t)).join(' and ') : 'a package with no detected app or published entry'}, in ${p.dir === '.' ? 'the project root' : p.dir}.`;
      Object.assign(body, { membership: p.membership, entrypoints: p.entrypoints.slice(0, 6), scripts: p.scripts.slice(0, 12), ...(p.engine ? { node: p.engine } : {}) });
      list('targets', own.map((t) => ({ id: t.id, kind: t.kind, framework: t.framework, router: t.router, confidence: t.confidence, addresses: addressesOf(t), evidence: t.evidence.map((x) => at(x.path, x.pointer)), ...(t.contradictions.length ? { contradictions: t.contradictions } : {}), ...(t.corrected ? { corrected: true } : {}) })));
      list('usedBy', unique([...imported.keys(), ...declared.map((e) => e.from)]).sort().map((id) => { const i = imported.get(id), d = declared.find((e) => e.from === id); return { id, name: packages.get(id)?.name ?? id, imports: !!i, declared: d?.scope ?? null, at: i ? at(i.path, i.line) : at(d.path, d.pointer), basis: i ? i.basis : 'declared', e: i?.id ?? d.id }; }));
      const lock = index.lock.importers[p.id];
      list('dependencies', p.dependencies.map((d) => ({ name: d.name, range: d.range, scope: d.scope, ...(d.local ? { local: d.local } : { installed: lock?.direct.find((x) => x.name === d.name)?.version ?? 'unknown' }), imported: d.local ? index.edges.some((e) => e.kind === 'imports' && files.get(e.path)?.owner === p.id && files.get(fileOf(e.to))?.owner === d.local) : !!index.externals[p.id]?.[d.name] })));
      list('routes', index.routes.filter((r) => r.package === p.id).map((r) => ({ id: r.id, route: r.route, at: at(r.path, r.line) })));
      list('endpoints', index.endpoints.filter((e) => e.package === p.id).map((e) => ({ id: e.id, name: `${e.method} ${e.route}`, at: at(e.path, e.line) })));
      list('tests', index.files.filter((f) => f.owner === p.id && f.category === 'test').map((f) => f.path));
      list('deploys', index.deploy.filter((d) => p.dir === '.' ? !d.includes('/') || d.startsWith('.github') : d.startsWith(p.dir + '/')));
      if (!lock && p.dependencies.some((d) => !d.local)) unknown.push('Installed versions are unknown because no supported lockfile covers this package.');
      if (p.ecosystem !== 'node') unknown.push(`Dependencies and entry points are not resolved for ${p.ecosystem} packages.`);
      for (const t of own) if (t.kind === 'web' && !t.router && !index.routes.some((r) => r.package === p.id)) unknown.push(`We found ${t.framework ?? 'a web app'} but no supported router. Add a page address to capture it.`);
      const peers = p.dependencies.filter((d) => d.scope === 'peer' && !d.local);
      if (peers.length) unknown.push(`Peer versions (${peers.map((d) => d.name).slice(0, 4).join(', ')}) depend on the app that uses this package.`);
      next = body.usedBy ? { action: 'impact', target: p.id } : { action: 'find', query: p.dir };
    } else if (n.type === 'table') {
      const readers = entering(n.id).filter((e) => ['mayRead', 'mayWrite'].includes(e.kind));
      list('definitions', (n.defined ?? []).map((d) => ({ at: at(d.path, d.line), how: d.how })));
      list('access', readers.map((e) => ({ ...link(e, e.from), operation: e.kind === 'mayWrite' ? 'write' : 'read' })));
      const up = reverseChain(n.id);
      list('reachedFrom', up.filter((x) => ['endpoint', 'route', 'screen', 'step', 'request'].includes(x.kind)));
      answer = `${n.name} is ${n.defined?.length ? `defined in ${at(n.path, n.line)}` : 'named in a query but not defined in a schema we read'}. ${readers.length ? `${readers.length} place${readers.length === 1 ? '' : 's'} may read or write it.` : 'No code reference was found.'}`;
      unknown.push('A query in source shows possible access. It does not prove the query ran.');
      next = { action: 'impact', target: n.path ?? n.id };
    } else if (['route', 'endpoint', 'request', 'screen', 'step', 'journey'].includes(n.type)) {
      const steps = chain(n.id, { depth: Math.max(8, depth) });
      list('related', reverseChain(n.id).filter((x) => x.kind !== 'file' || x.via !== 'references').slice(0, 20));
      list('path', steps.map(({ from, ...s }) => s));
      if (n.type === 'endpoint') { body.middleware = n.middleware; answer = `${n.name} is registered at ${at(n.path, n.line)}${n.handler ? ` and handled by ${n.handler}` : ''}.`; }
      if (n.type === 'route') answer = `${n.name} is rendered by ${steps.find((s) => s.via === 'renders')?.name ?? 'a component we could not identify'}.`;
      if (n.type === 'request') { answer = `${n.name}: ${n.why}`; body.match = n.match; }
      if (n.type === 'screen') answer = `${n.name} shows ${steps.find((s) => s.via === 'shows')?.name ?? 'an address with no matching route in source'}.`;
      if (n.type === 'step') answer = n.summary ?? `Step ${n.n} of ${n.journey}.`;
      for (const s of steps) if (s.kind === 'request') { const r = nodes.get(s.id); if (r.match !== 'single') unknown.push(`${r.name}: ${r.why}`); }
      if (n.type === 'endpoint' && !entering(n.id).some((e) => ['reached', 'ran'].includes(e.kind))) unknown.push('No recorded run reached this endpoint.');
      const inner = steps.map((s) => fileOf(s.id)).filter(Boolean);
      unknown.push(...gapsIn([...inner, n.path]).slice(0, 4).map(gapText));
      next = inner.length ? { action: 'impact', target: inner.at(-1) } : { action: 'find', query: n.name };
    } else if (n.type === 'task') {
      return context({ task: n.id.slice(5), budget });
    } else {
      const own = n.path;
      const users = directUsers(n.id);
      if (n.type === 'file') {
        const f = files.get(own);
        Object.assign(body, { category: f.category, language: f.language, status: f.outcome });
        list('exports', (inside.get(own) ?? []).map((id) => symbols.get(id)).filter((s) => s.exported).map((s) => ({ name: s.name, kind: s.kind, line: s.line })));
        if (f.outcome !== 'parsed') unknown.push(f.reason === 'sensitive' ? 'This file may hold secrets, so it is listed but never opened.' : f.reason === 'syntax' ? 'This file could not be parsed, so its imports are unknown.' : f.reason === 'too-large' ? 'This file is larger than 1 MB and was not parsed.' : 'This file type is listed without reading its structure.');
      }
      list('uses', unique(leaving(n.id).filter((e) => USE.has(e.kind) && fileOf(e.to) !== own).map((e) => e.to)).map((to) => link(leaving(n.id).find((e) => e.to === to && USE.has(e.kind)), to)));
      list('defines', [...index.routes, ...index.endpoints].filter((r) => r.path === own && n.type === 'file').map((r) => ({ id: r.id, name: nodes.get(r.id).name, line: r.line })));
      list('tables', leaving(n.id).filter((e) => ['mayRead', 'mayWrite'].includes(e.kind)).map((e) => link(e, e.to)));
      list('usedBy', [...users].filter(([p]) => !isTest(p)).map(([p, e]) => ({ ...link(e, `file:${p}`), package: packages.get(files.get(p)?.owner)?.name })));
      list('tests', [...users.keys()].filter(isTest));
      answer = `${n.type === 'symbol' ? n.name : own} ${users.size ? `is used directly by ${users.size} file${users.size === 1 ? '' : 's'}` : 'has no direct users that we could find'}.`;
      unknown.push(...gapsIn([own]).slice(0, 4).map(gapText));
      if (!users.size) unknown.push('Config loaders, plugins and run-time lookups can use a file without importing it.');
      next = { action: 'impact', target: n.id };
    }
    return fit({ ...base(scope.label), answer, ...body, truncated: false, unknown: unique(unknown), next }, budget, lists);
  }
  const describe = (t) => `${{ web: 'a web app', api: 'an API', library: 'a library', cli: 'a command-line tool', worker: 'a worker', mobile: 'a mobile app', desktop: 'a desktop app', program: 'a program', ignore: 'ignored' }[t.kind]}${t.framework ? ` (${t.framework})` : ''}`;
  function addressesOf(t) {
    const app = appFor(t.dir);
    if (t.kind === 'web' && app) return [{ url: app.baseUrl, basis: 'configured' }];
    if (t.url) return [{ url: t.url, basis: 'corrected' }];
    return t.ports.map((p) => ({ url: `http://localhost:${p.port}`, basis: p.basis, ...(index.conflicts.some((c) => c.port === p.port) ? { conflict: true } : {}) }));
  }

  function summary({ budget = 600, scope: wanted } = {}) {
    const scope = scopeOf(wanted);
    if (!scope) return badScope(wanted);
    const visible = index.targets.filter((t) => t.kind !== 'ignore' && scope.has({ ...t, path: packages.get(t.package).manifest }));
    const kinds = {};
    for (const t of visible) kinds[t.kind] = (kinds[t.kind] ?? 0) + 1;
    const word = { web: 'web app', api: 'API', library: 'library', cli: 'command-line tool', worker: 'worker', mobile: 'mobile app', desktop: 'desktop app', program: 'program' };
    const parts = Object.entries(kinds).map(([k, n]) => `${n} ${n === 1 ? word[k] : k === 'library' ? 'libraries' : word[k] + 's'}`);
    const c = index.counts;
    return fit({
      ...base(scope.label), project: index.name,
      answer: parts.length ? `${index.name} has ${parts.join(', ')}.` : `${index.name} has ${c.files} files and no detected app or package.`,
      targets: visible.map((t) => ({ id: t.id, name: packages.get(t.package).name ?? t.dir, dir: t.dir, kind: t.kind, ...(t.framework ? { framework: t.framework } : {}), ...(addressesOf(t).length ? { address: addressesOf(t)[0] } : {}), confidence: t.confidence })),
      conflicts: index.conflicts.map((x) => `Port ${x.port} is claimed by ${x.targets.map((id) => packages.get(targets.get(id).package).name ?? targets.get(id).dir).join(' and ')}. Verify the address.`),
      counts: { files: c.files, parsed: c.parsed, metadataOnly: c.metadata, skipped: c.skipped, failed: c.failed, routes: index.routes.length, endpoints: index.endpoints.length, tables: index.tables.length, gaps: index.gaps.length },
      unknown: unique([...unknownFor(), ...index.diagnostics.slice(0, 3).map((d) => `${d.path}: ${d.message}`)]),
      truncated: false, next: { action: 'find', hint: 'Search by name, route, path, table or task.' },
    }, budget, ['targets', 'conflicts']);
  }

  // ---------- path ----------
  function path({ from, to, budget } = {}) {
    const a = locate(from), b = locate(to);
    if (!a.node) return unclear(from, a);
    if (!b.node) return unclear(to, b);
    const walk = (start, end, kinds) => {
      const seen = new Map([[start, null]]);
      let layer = [start], ways = 0;
      while (layer.length && !ways) {
        const next = [];
        for (const id of layer) for (const e of leaving(id).filter((x) => kinds.has(x.kind)).sort((x, y) => rank[x.basis] - rank[y.basis] || (x.id < y.id ? -1 : 1))) {
          const hit = e.to === end || (end.startsWith('file:') && fileOf(e.to) === end.slice(5));
          if (hit) { ways++; if (!seen.has(end)) seen.set(end, { e, id }); continue; }
          if (!seen.has(e.to)) { seen.set(e.to, { e, id }); next.push(e.to); }
        }
        layer = next;
      }
      if (!ways) return null;
      const steps = [];
      for (let id = end; seen.get(id); id = seen.get(id).id) steps.unshift(link(seen.get(id).e, seen.get(id).e.to));
      return { steps, ways };
    };
    const all = new Set([...FLOW, 'imports', 'uses', 'reexports', 'declaresDependency']);
    const tries = [[a.node.id, b.node.id, FLOW, false], [b.node.id, a.node.id, FLOW, true], [a.node.id, b.node.id, all, false], [b.node.id, a.node.id, all, true]];
    for (const [start, end, kinds, reversed] of tries) {
      const hit = walk(start, end, kinds);
      if (!hit) continue;
      const weakest = hit.steps.reduce((w, s) => (rank[s.basis] > rank[w] ? s.basis : w), 'declared');
      return fit({ ...base(), answer: `${nodes.get(start).name} reaches ${nodes.get(end).name} in ${hit.steps.length} step${hit.steps.length === 1 ? '' : 's'}.`, direction: reversed ? 'to-from' : 'from-to', start: brief(nodes.get(start)), path: hit.steps, weakestBasis: weakest, alternatives: hit.ways - 1, truncated: false, unknown: weakest === 'inferred' ? ['At least one step is likely but not confirmed by a run.'] : [], next: { action: 'impact', target: end } }, budget, ['path']);
    }
    return fit({ ...base(), answer: `No connection was found between ${a.node.name} and ${b.node.name}.`, path: [], alternatives: 0, truncated: false, unknown: ['Missing evidence is not proof that they are unrelated.', ...gapsIn([a.node.path, b.node.path]).slice(0, 3).map(gapText)], next: { action: 'explain', target: a.node.id } }, budget);
  }

  // ---------- impact ----------
  const commandFor = (p) => {
    if (!p.scripts.includes('test') || p.ecosystem !== 'node') return null;
    const manager = packageManager ?? index.workspaces.find((w) => w.id === p.workspace)?.manager ?? (index.locks.some((l) => l.endsWith('package-lock.json')) ? 'npm' : index.locks.some((l) => l.endsWith('yarn.lock')) ? 'yarn' : index.locks.some((l) => l.endsWith('pnpm-lock.yaml')) ? 'pnpm' : 'npm');
    const safe = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(p.name ?? '');
    if (p.dir === '.') return `${manager} test`;
    if (!safe) return null;
    return manager === 'pnpm' ? `pnpm --filter ${p.name} test` : manager === 'yarn' ? `yarn workspace ${p.name} test` : manager === 'npm' ? `npm test --workspace ${p.name}` : null;
  };
  /** More inputs than this are examined in part, and the answer says so. */
  const MAX_TARGETS = 5000;
  function impact({ targets: wanted, target, depth = 3, limit = 50, cursor, budget, renamed = {}, changes = null, revision } = {}) {
    const all = unique([wanted ?? target ?? []].flat().map(String)).filter(Boolean);
    const asked = all.slice(0, MAX_TARGETS);
    if (!asked.length) return problem('missing-target', 'Choose a file, symbol or package to check.');
    const reach = Math.min(8, Math.max(1, Number(depth) || 3));
    const seeds = [], removed = [], unknown = [], broad = [], missingPaths = [];
    for (const text of asked) {
      const clean = text.replaceAll('\\', '/').replace(/^\.\//, '');
      const found = files.has(clean) ? { node: nodes.get(`file:${clean}`) } : /^[\w@.[\]()$-]+(\/[\w@.[\]()$ -]+)+\.\w+$/.test(clean) ? {} : locate(text);
      if (found.node) { seeds.push(found.node); continue; }
      const old = previous(clean);
      if (old) { removed.push({ path: clean, ...old }); continue; }
      if (asked.length === 1) { const again = locate(text); if (again.node) { seeds.push(again.node); continue; } return unclear(text, again); }
      missingPaths.push(clean);
    }
    if (missingPaths.length) unknown.push(missingPaths.length === 1 ? `${missingPaths[0]} is not in the index.` : `${missingPaths.length} files are not in the index, for example ${missingPaths[0]}. They may be ignored or in a format that is not listed.`);
    const affected = new Map(); // path → { depth, edge, from, sure }
    const queue = [];
    const visit = (p, entry) => { if (affected.has(p) || seeds.some((s) => s.type === 'file' && s.path === p)) return; affected.set(p, entry); queue.push(p); };
    const spread = (id, d, origin) => { for (const [user, e] of directUsers(id)) visit(user, { depth: d, edge: e, from: origin, pass: e.reexport }); };
    for (const s of seeds) {
      const f = s.type === 'file' ? files.get(s.path) : null;
      if (s.type === 'package' || s.type === 'target') { for (const file of index.files) if (file.owner === s.package) for (const [user, e] of directUsers(`file:${file.path}`)) if (files.get(user)?.owner !== s.package) visit(user, { depth: 1, edge: e, from: s.name }); continue; }
      if (s.type === 'table') { for (const e of entering(s.id)) if (fileOf(e.from)) visit(fileOf(e.from), { depth: 1, edge: e, from: s.name }); continue; }
      if (['endpoint', 'route', 'request'].includes(s.type)) { visit(s.path, { depth: 1, edge: { id: null, kind: 'defines', basis: s.basis ?? 'static', path: s.path, line: s.line }, from: s.name }); continue; }
      if (!f && s.type !== 'symbol') { unknown.push(`${s.name} is recorded evidence, not source. Choose the file behind it.`); continue; }
      spread(s.id, 1, s.path);
      if (f && /(^|\/)(package\.json|pnpm-workspace\.yaml|pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/.test(f.path)) broad.push({ path: f.path, why: 'Dependencies can change for every package it covers. Run the full checks.' });
      else if (f && /(^|\/)(tsconfig[^/]*\.json|jsconfig\.json|vite\.config\.\w+|next\.config\.\w+|\.babelrc|postcss\.config\.\w+|tailwind\.config\.\w+)$/.test(f.path)) broad.push({ path: f.path, why: 'Build settings affect every file in this folder. Run the checks for that app.' });
      else if (f && ['css', 'scss', 'less', 'sass'].includes(f.language)) broad.push({ path: f.path, why: 'Global styles can affect any screen that loads them. Recapture the affected app.' });
      if (f?.category === 'migration') for (const t of index.tables) if (t.defined.some((d) => d.path === f.path)) for (const e of entering(t.id)) if (fileOf(e.from)) visit(fileOf(e.from), { depth: 1, edge: e, from: t.name });
    }
    for (const r of removed) for (const u of r.users) if (files.has(u.path)) visit(u.path, { depth: 1, edge: { id: null, kind: 'imports', basis: 'static', path: u.path, line: u.line }, from: r.path, former: true });
    const barrels = new Set();
    while (queue.length) {
      const p = queue.shift();
      const item = affected.get(p);
      if (item.pass) {
        // An index file only passes names along. Its importers were already matched by the name they use.
        barrels.add(p);
        for (const [user, e] of directUsers(`file:${p}`)) if (e.namespace || !(e.names?.length)) visit(user, { depth: item.depth + 1, edge: e, from: p });
        continue;
      }
      if (item.depth < reach) spread(`file:${p}`, item.depth + 1, p);
    }
    // Callers of an endpoint whose code is affected, across the HTTP boundary.
    const core = new Set([...seeds.map((s) => s.path), ...[...affected].filter(([, x]) => !x.pass).map(([p]) => p)]);
    const reachable = (ep) => [ep.path, ...chain(ep.id, { depth: 5 }).filter((s) => ['symbol', 'file'].includes(s.kind)).map((s) => fileOf(s.id))];
    const endpoints = index.endpoints.filter((ep) => core.size && reachable(ep).some((p) => p !== ep.path && core.has(p)) || seeds.some((s) => s.id === ep.id));
    for (const ep of endpoints) for (const e of entering(ep.id)) if (e.kind === 'mayReach') { const r = nodes.get(e.from); if (r && !affected.has(r.path) && !r.test) { affected.set(r.path, { depth: reach + 1, edge: e, from: `${ep.method} ${ep.route}`, http: true }); for (const [user, u] of directUsers(`file:${r.path}`)) if (!affected.has(user)) affected.set(user, { depth: reach + 2, edge: u, from: r.path, http: true, pass: u.reexport }); } }
    const row = ([p, x]) => ({ path: p, package: packages.get(files.get(p)?.owner)?.name ?? files.get(p)?.owner ?? null, because: `${{ references: 'uses', imports: 'imports', uses: 'imports', reexports: 're-exports', mayRead: 'may read', mayWrite: 'may write', mayReach: 'may call', defines: 'defines' }[x.edge.kind]} ${x.from}`, at: at(x.edge.path, x.edge.line), basis: x.edge.basis, depth: x.depth, ...(x.edge.id ? { e: x.edge.id } : {}), ...(x.http ? { overHttp: true } : {}), ...(x.former ? { former: true } : {}) });
    const entriesList = [...affected].filter(([p]) => !barrels.has(p) && !affected.get(p).pass);
    const order = (a, b) => a[1].depth - b[1].depth || (rank[a[1].edge.basis] - rank[b[1].edge.basis]) || (a[0] < b[0] ? -1 : 1);
    const sure = entriesList.filter(([, x]) => x.depth === 1 && !x.http && !['inferred'].includes(x.edge.basis)).sort(order);
    const maybe = entriesList.filter((x) => !sure.includes(x)).sort(order);
    const source = (list) => list.filter(([p]) => !isTest(p));
    const tests = unique([...testsFor(seeds.map((s) => s.path)), ...[...sure, ...maybe].map(([p]) => p).filter(isTest)]);
    const touched = new Set([...seeds.map((s) => files.get(s.path)?.owner ?? s.package), ...entriesList.map(([p]) => files.get(p)?.owner)].filter(Boolean));
    const apps = [...touched].flatMap((id) => (packages.get(id)?.targets ?? []).map((t) => targets.get(t))).filter((t) => ['web', 'api', 'worker', 'cli', 'mobile', 'desktop'].includes(t.kind));
    const routes = index.routes.filter((r) => leaving(r.id).some((e) => ['renders', 'wrappedBy'].includes(e.kind) && core.has(fileOf(e.to))) || [...affected].some(([p, x]) => x.http && leaving(r.id).some((e) => fileOf(e.to) === p)));
    const screens = overlay.nodes.filter((n) => n.type === 'screen' && leaving(n.id).some((e) => e.kind === 'shows' && routes.some((r) => r.id === e.to)));
    const checks = [];
    for (const id of touched) { const p = packages.get(id); const own = tests.filter((t) => files.get(t).owner === id); const command = own.length && commandFor(p); if (own.length) checks.push({ app: p.name ?? p.dir, command: command || null, tests: own.slice(0, 5), ...(command ? {} : { note: 'No test script is declared. Run these files with your usual test command.' }) }); }
    for (const s of screens.slice(0, 5)) checks.push({ app: s.appName, command: `clearview capture --screen ${s.id.slice(7)}`, screen: s.name });
    const untested = source(sure).map(([p]) => p).filter((p) => ![...directUsers(`file:${p}`).keys()].some(isTest));
    const missing = untested.slice(0, 8).map((p) => `${p} has no test that imports it.`);
    const consumers = new Set([...touched]);
    const dynamic = index.gaps.filter((g) => g.kind === 'dynamic-import' && !isTest(g.path) && (consumers.has(files.get(g.path)?.owner)));
    unknown.push(...dynamic.slice(0, 3).map(gapText));
    if (dynamic.length > 3) unknown.push(`${dynamic.length - 3} more run-time imports could hide a use.`);
    for (const r of removed.slice(0, 3)) unknown.push(`${r.path} was removed. Its former users come from snapshot ${r.snapshot}.`);
    if (removed.length > 3) unknown.push(`${removed.length - 3} more removed files were checked the same way.`);
    if (Object.keys(renamed).length) unknown.push('Renamed files are checked under their new path.');
    const n = source(sure).length;
    const subject = all.length === 1 ? (seeds[0]?.type === 'file' ? seeds[0].path : seeds[0]?.name ?? asked[0]) : `${all.length} changed files`;
    const names = unique(source(sure).map(([path]) => packages.get(files.get(path)?.owner)?.name).filter(Boolean));
    const partial = asked.length < all.length;
    if (partial) unknown.unshift(`Only the first ${asked.length} of ${all.length} files were examined. Check the rest with \`targets\` or a smaller range.`);
    const rows = [...source(sure).map((x) => [x, true]), ...source(maybe).map((x) => [x, false])];
    return paged(rows, ['impact', asked.length > 50 ? hashText(asked.join('\n')) : asked, reach], {
      cursor, limit, budget, lists: ['direct', 'possible'], trim: ['changes', 'routes', 'endpoints', 'screens', 'coverageMissing', 'checks', 'apps'],
      body: (first) => ({
        ...base(), ...(asked.length <= 20 && !changes ? { targets: asked } : {}), ...(partial ? { partial: 'too-many-files' } : {}),
        answer: n ? `${n} file${n === 1 ? ' uses' : 's use'} ${subject} directly${names.length ? `, in ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}` : ''}.` : broad.length ? `${subject} can affect a whole app.` : `No direct use of ${subject} was found.`,
        ...(first ? {
          ...(changes ? { changes, revision } : {}),
          apps: apps.map((t) => ({ id: t.id, name: packages.get(t.package).name ?? t.dir, kind: t.kind })), checks, routes: routes.map((r) => ({ id: r.id, route: r.route, at: at(r.path, r.line) })), endpoints: endpoints.map((e) => ({ id: e.id, name: `${e.method} ${e.route}` })),
          screens: screens.map((s) => ({ id: s.id.slice(7), name: s.name })), coverageMissing: missing, broad: broad.slice(0, 5),
        } : { apps: [], checks: [], routes: [], endpoints: [], screens: [], coverageMissing: [], broad: [] }),
        totals: { direct: n, possible: source(maybe).length, tests: tests.length, ...(changes ? { changes: changes.length } : {}), examined: asked.length },
        unknown: unique(unknown).slice(0, 8),
        next: checks[0]?.command ? { action: 'run', command: checks[0].command } : n ? { action: 'explain', target: `file:${source(sure)[0][0]}` } : all.length === 1 ? { action: 'find', query: subject } : null,
      }),
      place: (page) => ({ direct: page.filter(([, sureRow]) => sureRow).map(([x]) => row(x)), possible: page.filter(([, sureRow]) => !sureRow).map(([x]) => row(x)) }),
    });
  }

  // ---------- dependencies ----------
  function why({ dependency, scope: wanted, budget } = {}) {
    if (typeof dependency !== 'string' || !dependency) return problem('missing-target', 'Choose a dependency name.');
    const scope = scopeOf(wanted);
    if (!scope) return badScope(wanted);
    const rows = [];
    for (const p of index.packages) {
      if (scope.package && p.id !== scope.package) continue;
      const declared = p.dependencies.filter((d) => d.name === dependency);
      const installed = index.lock.importers[p.id]?.tree[dependency] ?? [];
      const imported = index.externals[p.id]?.[dependency];
      if (!declared.length && !installed.length && !imported) continue;
      rows.push({ package: p.name ?? p.dir, declared: declared.map((d) => ({ range: d.range, scope: d.scope })), versions: installed.map((v) => ({ version: v.version, via: v.via, parents: v.parents })), installed: installed.length ? undefined : 'unknown', imported: imported ? { files: imported.files, example: imported.example } : null });
    }
    const versions = unique(rows.flatMap((r) => r.versions.map((v) => v.version)));
    const direct = rows.filter((r) => r.declared.length);
    const unknown = [];
    if (!index.lock.source.length) unknown.push('No supported lockfile was found, so installed versions are unknown.');
    for (const r of direct) if (!r.imported && r.declared.some((d) => d.scope === 'runtime')) unknown.push(`${r.package} declares it, but no import was found. Plugins, scripts and config files can use it without an import.`);
    return fit({ ...base(scope.label), dependency, answer: !rows.length ? `${dependency} is not declared or installed here.` : `${dependency} is ${direct.length ? `declared by ${direct.map((r) => r.package).join(', ')}` : 'installed only through other packages'}${versions.length > 1 ? `. ${versions.length} versions are installed: ${versions.join(', ')}` : versions.length ? ` (${versions[0]})` : ''}.`, results: rows, truncated: false, unknown, next: rows.length ? { action: 'explain', target: rows[0].package } : { action: 'find', query: dependency } }, budget, ['results']);
  }

  // ---------- task context ----------
  function context({ task: id, budget = 1800 } = {}) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return problem('not-found', `No task ${String(id).slice(0, 40)}.`);
    const unknown = [];
    const seeds = [];
    if (task.target) { const found = locate(task.target); if (found.node) seeds.push(found.node); else unknown.push(`The task is attached to ${task.target}, which is not in the current index.`); }
    const screen = task.screen && nodes.get(`screen:${task.screen}`);
    const step = task.flow && nodes.get(`step:${task.flow}#${task.step}`);
    for (const n of [screen, step]) if (n) seeds.push(n);
    if (!seeds.length) unknown.push('This task is not linked to source. Search for the feature by name.');
    const steps = seeds.flatMap((n) => [...(fileOf(n.id) ? [{ depth: 0, id: n.id, kind: n.type, name: n.path, at: at(n.path, n.line), basis: 'static', via: 'target' }] : []), ...chain(n.id, { depth: 7, limit: 24 }).map(({ from, ...s }) => s)]);
    const paths = unique(steps.map((s) => fileOf(s.id)).filter(Boolean));
    const shared = paths.map((p) => [p, unique([...directUsers(`file:${p}`).keys()].map((u) => files.get(u)?.owner)).length]).filter(([, n]) => n > 1).map(([p, n]) => `${p} is used in ${n} packages.`);
    const tests = unique(paths.flatMap((p) => [...directUsers(`file:${p}`).keys()].filter(isTest)));
    const overlap = tasks.filter((t) => t.id !== id && t.state === 'doing' && ((t.screen && t.screen === task.screen) || (t.scope ?? []).some((s) => paths.some((p) => p === s || p.startsWith(s.replace(/\/?$/, '/')))))).map((t) => ({ id: t.id, by: t.claimedBy ?? t.owner, about: t.text.split('\n')[0].slice(0, 80) }));
    const commands = unique(paths.map((p) => packages.get(files.get(p)?.owner)).filter(Boolean).map(commandFor).filter(Boolean));
    unknown.push(...gapsIn(paths).slice(0, 4).map(gapText));
    return fit({
      ...base(), task: { id, state: task.state, owner: task.owner, goal: task.text.slice(0, 600), ...(task.acceptance ? { acceptance: task.acceptance.slice(0, 400) } : {}), ...(task.blockedBy ? { blockedBy: task.blockedBy } : {}), ...(task.baseSnapshot && task.baseSnapshot !== index.snapshot ? { claimedAt: task.baseSnapshot } : {}) },
      answer: paths.length ? `Start at ${steps.find((s) => fileOf(s.id))?.at}.` : 'No source location is known for this task yet.',
      path: steps, shared, tests: tests.slice(0, 10), commands, overlap, truncated: false, unknown: unique(unknown),
      next: task.baseSnapshot && task.baseSnapshot !== index.snapshot ? { action: 'changes', since: task.baseSnapshot } : paths.length ? { action: 'impact', target: paths[0] } : { action: 'find', query: task.text.split(/\s+/).slice(0, 4).join(' ') },
    }, budget, ['path', 'tests', 'shared', 'commands']);
  }

  /** What changed between an earlier snapshot and this one. */
  function changes(before, { budget, limit = 50 } = {}) {
    if (!before) return problem('unknown-snapshot', 'That snapshot is no longer stored. Ask for a new summary instead.', { current: index.snapshot });
    const old = new Map(before.files.map((f) => [f.path, f]));
    const changed = [], added = [], removed = [];
    for (const f of index.files) { const o = old.get(f.path); if (!o) added.push(f.path); else if (o.hash !== f.hash) changed.push(f.path); }
    for (const p of old.keys()) if (!files.has(p)) removed.push(p);
    const total = changed.length + added.length + removed.length;
    const names = (list, key) => new Set(list.map((x) => x[key]));
    const contracts = [['endpoints', 'id'], ['routes', 'id'], ['tables', 'id'], ['targets', 'id']].flatMap(([list, k]) => { const a = names(before[list], k), b = names(index[list], k); return [...[...b].filter((x) => !a.has(x)).map((x) => ({ change: 'added', id: x })), ...[...a].filter((x) => !b.has(x)).map((x) => ({ change: 'removed', id: x }))]; });
    const size = Math.min(500, Number(limit) || 50);
    return fit({ ...base(), since: before.snapshot, answer: total ? `${total} file${total === 1 ? '' : 's'} changed since ${before.snapshot}.` : 'Nothing changed.', contracts: contracts.slice(0, size), changed: changed.slice(0, size), added: added.slice(0, size), removed: removed.slice(0, size), totals: { changed: changed.length, added: added.length, removed: removed.length }, truncated: total > size, unknown: [], next: total ? { action: 'impact', targets: [...changed, ...removed].slice(0, 5) } : null }, budget, ['added', 'changed', 'removed', 'contracts']);
  }

  return { paged, base, index, nodes, edges, summary, find, explain, path, impact, why, context, changes, chain, locate, directUsers, scopeOf, describe, addressesOf, fileOf, testCommand: (id) => (packages.has(id) ? commandFor(packages.get(id)) : null) };
}

/** Former users of a deleted file, from the newest stored snapshot that still knew it. */
export function formerUsers(snapshots) {
  return (path) => {
    for (const s of snapshots) {
      if (!s.files.some((f) => f.path === path)) continue;
      const users = new Map();
      for (const e of s.edges) if (USE.has(e.kind) && fileOf(e.to) === path && fileOf(e.from) !== path && e.kind !== 'reexports') users.set(fileOf(e.from), { path: fileOf(e.from), line: e.line });
      return { snapshot: s.snapshot, users: [...users.values()] };
    }
    return null;
  };
}
