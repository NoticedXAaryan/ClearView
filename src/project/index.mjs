// The project service: one entry point shared by the CLI, the local server, the gallery build and MCP.
// Reading never scans, writes or claims anything unless the caller asks for a scan.
import fs from 'node:fs';
import path from 'node:path';
import { projectContext, readSnapshot, readSnapshotById, scanProject } from './snapshot.mjs';
import { createQueries, fit, formerUsers, QUERY_VERSION } from './query.mjs';
import { runtimeOverlay, evidencePath } from './runtime.mjs';
import { loadTraces, traceFor } from './traces.mjs';
import { changedPaths } from './git.mjs';
import { checkDocs, readDoc, searchDocs, suggestPatch } from './docs.mjs';
import { runbook } from './runbook.mjs';
import { readReports, testStatus } from './reports.mjs';
import { investigations, readHistory, reproduction, sinceWorking, compareRuns, workflowOutline } from './history.mjs';
import { createStateQueries } from './states.mjs';
import { readRun } from '../capture/observe/recorder.mjs';
import { correctTarget } from './corrections.mjs';
import { readJson, writeJson } from '../util/common.mjs';

export { projectContext, scanProject, readSnapshot } from './snapshot.mjs';

const EMPTY = { screens: [], flows: [], apps: [] };
const EMPTY_INDEX = { snapshot: null, complete: true, scannedAt: null, name: '', counts: { failed: 0, unparsedLanguages: [] }, apps: [], packages: [], targets: [], files: [], symbols: [], edges: [], declared: [], routes: [], endpoints: [], requests: [], tables: [], gaps: [], conflicts: [], workspaces: [], locks: [], deploy: [], settings: [], diagnostics: [], externals: {}, states: [], ui: [], lock: { source: [], importers: {} } };
const stamp = (file) => { try { const s = fs.statSync(file); return `${s.mtimeMs}:${s.size}`; } catch { return '-'; } };
const noIndex = () => ({ schemaVersion: QUERY_VERSION, error: { code: 'no-index', message: 'This project has not been scanned yet.' }, next: { action: 'scan', command: 'clearview scan' } });

/** Questions about source, which can be asked of the saved index, an older snapshot or the files as they are now. */
const CODE_QUESTIONS = new Set(['summary', 'find', 'explain', 'path', 'impact', 'why']);

export const OPERATIONS = {
  summary: 'What is in this project: apps, services, libraries, conflicts and gaps. (budget)',
  find: 'Search screens, routes, endpoints, files, symbols, packages, tables and tasks by name. (query, kind, scope, limit, cursor)',
  explain: 'One item: location, what it uses, what uses it, tests and unknowns. (target)',
  path: 'Shortest supported connection between two items. (from, to)',
  impact: 'Direct and possible users of files, symbols or packages, with the quickest relevant tests. (target or targets, or changed: true). Reads changed files first; fresh: "saved" answers at once.',
  changes: 'Files and contracts that changed since a snapshot. (since)',
  why: 'Why a dependency is installed, and which versions. (dependency, scope)',
  context: 'Source, tests and overlap for one task. (task, budget)',
  step: 'Evidence path for one recorded step, from screen to data. (journey, step)',
  investigate: 'Grouped failures with the first useful step, or one group by ID. (id)',
  working: 'Last working run compared with the first failing one. (journey)',
  diagnose: 'What went wrong in a recording: the control, the state, what changed, whether a request failed, and the next check. (journey or screen, query)',
  states: 'Recorded states of a journey or screen, or one state by name or number. Several states can share one address. (journey, screen, run, state)',
  elements: 'Controls and content in a state, or one element with its source, history and effect. (journey, state or observation, query, element)',
  transitions: 'How a recording moved between states, with requests in time order. (journey)',
  compare: 'Two recordings or two observations: added, removed and changed controls. (journey, or from and to as run#observation)',
  runbook: 'What an app needs before it runs, and the next thing to fix. (target, check)',
  docs: 'Project guides and stale instructions, one guide, or a search. (path, query)',
  tests: 'Imported test results with the cheapest rerun.',
};

/** `background` is for servers: large scans then run on another thread. */
export function openProject(config, { root, tasks = () => [], background = false } = {}) {
  const ctx = { ...projectContext(config, { root }), background };
  const options = config?.project?.docs ?? {};
  let cache = null;
  const manifest = () => readJson(path.join(ctx.outDir, 'manifest.json'), EMPTY);
  const history = () => readJson(path.join(ctx.dir, 'current.json'), null)?.history ?? [];
  const older = () => history().map((id) => readSnapshotById(ctx, id)).filter(Boolean);

  /** Queries over the current snapshot, rebuilt only when the index, captures, traces or notes change. */
  function queries() {
    const key = [path.join(ctx.dir, 'current.json'), path.join(ctx.outDir, 'manifest.json'), path.join(ctx.outDir, 'traces'), path.join(ctx.reviewDir, 'comments.json')].map(stamp).join('|');
    if (cache?.key === key) return cache.q;
    const index = cache?.indexKey === key.split('|')[0] ? cache.index : readSnapshot(ctx);
    if (!index) return null;
    const q = createQueries(index, { overlay: runtimeOverlay(index, manifest(), loadTraces(ctx.outDir), { readRun: (run) => readRun(ctx.outDir, run) }), tasks: tasks(), previous: formerUsers({ *[Symbol.iterator]() { yield* older(); } }) });
    cache = { key, indexKey: key.split('|')[0], index, q };
    return q;
  }
  const stored = (id) => (id === readSnapshot(ctx)?.snapshot ? readSnapshot(ctx) : readSnapshotById(ctx, id));
  const flowBy = (m, id) => m.flows?.find((f) => f.id === id || f.name === id);
  const wrap = (q, body, budget, trim) => fit({ schemaVersion: QUERY_VERSION, snapshot: q?.index.snapshot ?? null, ...body }, budget, trim);

  const operations = {
    summary: (q, a) => q.summary(a),
    find(q, a) {
      // Guides are part of the first page, inside the same size limit.
      const guides = !a.cursor && !a.kind && typeof a.query === 'string' ? searchDocs(ctx.root, q.index, a.query, options, 4) : [];
      return q.find({ ...a, guides });
    },
    explain: (q, a) => q.explain(a),
    path: (q, a) => q.path(a),
    impact(q, a) {
      if (!a.changed && !a.since) return q.impact(a);
      const git = changedPaths(ctx.root, { since: a.since });
      if (!git.available) return { schemaVersion: QUERY_VERSION, snapshot: q.index.snapshot, error: { code: 'no-git', message: git.reason } };
      const files = [...git.changes].sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));
      if (!files.length) return wrap(q, { answer: 'No local changes were found.', changes: [], totals: { changes: 0, examined: 0 }, unknown: [], next: null }, a.budget);
      const renamed = Object.fromEntries(files.filter((c) => c.state === 'renamed').map((c) => [c.path, c.from]));
      return q.impact({ ...a, targets: files.map((c) => c.path), renamed, changes: files, revision: git.revision });
    },
    changes: (q, a) => q.changes(stored(a.since), a),
    why: (q, a) => q.why(a),
    context: (q, a) => q.context(a),
    step(q, a) {
      const m = manifest();
      const flow = flowBy(m, a.journey);
      if (!flow) return { schemaVersion: QUERY_VERSION, error: { code: 'not-found', message: 'No recorded journey has that name.', candidates: (m.flows ?? []).map((f) => f.id).slice(0, 10) } };
      const bad = flow.steps.find((s) => (s.checks ?? []).some((c) => c.outcome === 'failed'));
      const step = a.step != null ? flow.steps.find((s) => s.n === Number(a.step)) : bad ?? flow.steps[0];
      if (!step) return { schemaVersion: QUERY_VERSION, error: { code: 'not-found', message: `This journey has ${flow.steps.length} steps.` } };
      return wrap(q, { journey: flow.id, ...evidencePath(q, flow, step, loadTraces(ctx.outDir)) }, a.budget, ['requests']);
    },
    runbook: (q, a) => runbook(ctx, q, a),
    docs(q, a) {
      if (a.path) return { schemaVersion: QUERY_VERSION, snapshot: q.index.snapshot, ...readDoc(ctx.root, q.index, a.path, options), patch: a.patch ? suggestPatch(ctx.root, q.index, a.path, options, older()[0] ?? null) : undefined };
      if (a.query) return wrap(q, { results: searchDocs(ctx.root, q.index, a.query, options, a.limit) }, a.budget, ['results']);
      return wrap(q, checkDocs(ctx.root, q.index, options, older()[0] ?? null), a.budget, ['docs']);
    },
    tests: (q, a) => wrap(q, testStatus(q.index, readReports(ctx.outDir), q.testCommand), a.budget, ['tests']),
  };
  /** Bring the index up to date, or report false when that takes longer than the caller can wait. The scan continues. */
  async function refresh(wait) {
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve(false), wait); });
    try { return await Promise.race([scanProject(ctx).then(() => true, () => false), late]); } finally { clearTimeout(timer); }
  }
  /** State questions work from recordings alone; the source index only adds locations. */
  function stateQueries() {
    const q = queries() ?? createQueries(EMPTY_INDEX);
    return createStateQueries({ outDir: ctx.outDir, root: ctx.root, manifest: manifest(), index: q.index === EMPTY_INDEX ? null : q.index, paged: q.paged, base: q.base });
  }
  const sized = (value, budget) => (value.error ? value : fit(value, budget, ['boundaries', 'contains', 'history', 'candidates', 'inside', 'source', 'leads']));
  const withoutIndex = {
    states: (a) => { const v = stateQueries().states(a); return a.state != null ? sized(v, a.budget) : v; },
    elements: (a) => { const v = stateQueries().elements(a); return a.element ? sized(v, a.budget) : v; },
    transitions: (a) => stateQueries().transitions(a),
    diagnose(a) { const v = stateQueries().diagnose(a); if (v.changed && a.budget) for (const k of ['added', 'removed', 'changed']) v.changed[k] = v.changed[k].slice(0, 6); return sized(v, a.budget); },
    compare: (a) => stateQueries().compare(a),
    investigate(a) {
      const groups = investigations(manifest(), readHistory(ctx.outDir));
      if (a.id) { const g = groups.find((x) => x.id === a.id); return g ? { schemaVersion: QUERY_VERSION, ...g, reproduce: reproduction(g, config) } : { schemaVersion: QUERY_VERSION, error: { code: 'not-found', message: 'This finding is no longer in the latest results.' } }; }
      return wrap(null, { answer: groups.length ? `${groups.length} group${groups.length === 1 ? '' : 's'} to look at.` : 'No failures in the latest saved results.', groups: groups.map((g) => ({ id: g.id, app: g.app, kind: g.kind, severity: g.severity, message: g.message, affected: g.affected, occurrences: g.occurrences, firstSeen: g.firstSeen, lastSeen: g.lastSeen, next: g.next.text })) }, a.budget, ['groups']);
    },
    working(a) {
      const flow = flowBy(manifest(), a.journey);
      if (!flow) return { schemaVersion: QUERY_VERSION, error: { code: 'not-found', message: 'No recorded journey has that name.' } };
      return { schemaVersion: QUERY_VERSION, journey: flow.id, ...sinceWorking(ctx, queries(), flow.id, { previousIndex: stored }) };
    },
  };

  return {
    ctx, queries, manifest,
    snapshot: () => readSnapshot(ctx),
    scan: (opts) => scanProject(ctx, opts),
    /** Run a read-only operation by name. */
    async run(op, args = {}) {
      if (Object.hasOwn(withoutIndex, op)) return withoutIndex[op](args);
      if (!Object.hasOwn(operations, op)) return { schemaVersion: QUERY_VERSION, error: { code: 'unknown-operation', message: 'Choose one of the listed operations.', choices: Object.keys(OPERATIONS) } };
      if (!queries()) return noIndex();
      if (args.snapshot && CODE_QUESTIONS.has(op)) {
        const index = stored(args.snapshot);
        return index ? operations[op](createQueries(index, { historical: index.snapshot !== readSnapshot(ctx)?.snapshot }), args) : { schemaVersion: QUERY_VERSION, error: { code: 'unknown-snapshot', message: 'That snapshot is no longer stored.', current: readSnapshot(ctx)?.snapshot } };
      }
      if (!CODE_QUESTIONS.has(op)) return operations[op](queries(), args);
      // Impact is about the files as they are now. Other lookups answer from the saved index at once.
      const wanted = args.fresh ?? (op === 'impact' ? 'current' : 'saved');
      let state = 'saved';
      // Following a cursor continues the same answer, so it must not move to a new index underneath.
      if (wanted === 'current' && !args.cursor) state = await refresh(Number(args.wait) || 4000) ? 'current' : 'provisional';
      const q = queries();
      const marked = { ...args, budget: args.budget ? Math.max(1, args.budget - 45) : args.budget };
      let answer = await operations[op](q, marked);
      const empty = (a) => op === 'find' ? a.total === 0 : op === 'impact' ? a.totals?.direct === 0 : a.error?.code === 'not-found';
      if (empty(answer) && state === 'saved' && args.fresh !== 'saved' && !args.cursor && await refresh(Number(args.wait) || 1500)) { state = 'current'; answer = await operations[op](queries(), marked); }
      if (answer.freshness) return answer;
      answer.freshness = { state, scannedAt: readSnapshot(ctx)?.scannedAt };
      delete answer.scannedAt;
      if (state !== 'current' && (empty(answer) || state === 'provisional')) {
        answer.unknown = [...(answer.unknown ?? []), state === 'provisional' ? 'The project is being read again. Files changed since the saved index may be missing.' : 'This is the saved index. Files added since then are not included.'];
        answer.refresh = { fresh: 'current', command: 'clearview scan' };
      }
      if (answer.budget && args.budget) { answer.budget.limit = args.budget; answer.budget.estimatedTokens = Math.ceil(Buffer.byteLength(JSON.stringify(answer)) / 4); }
      return answer;
    },
    compareRuns(a, b) {
      const runs = readHistory(ctx.outDir).runs;
      const [x, y] = [runs.find((r) => r.id === a), runs.find((r) => r.id === b)];
      return x && y && x.subject === y.subject ? compareRuns(x, y) : { error: { code: 'not-found', message: 'Choose two runs of the same journey.' } };
    },
    runs: (subject) => readHistory(ctx.outDir).runs.filter((r) => !subject || r.subject === subject),
    correct: (id, change) => { const index = readSnapshot(ctx); if (!index) throw new Error('Scan the project first.'); return correctTarget(ctx, index, id, change); },
    outline(id) {
      const m = manifest();
      const flow = flowBy(m, id);
      if (!flow) return null;
      const saved = readJson(path.join(ctx.reviewDir, 'journeys.json'), {});
      return workflowOutline(queries(), m, flow, { notes: saved[flow.id] ?? [], definition: config?.flows.find((f) => f.name === flow.name) });
    },
    noteJourney(id, { after, text }) {
      const flow = flowBy(manifest(), id);
      if (!flow || !flow.steps.some((s) => s.n === Number(after))) throw new Error('Choose a recorded journey and step.');
      if (typeof text !== 'string' || !text.trim() || text.length > 500) throw new Error('Describe the missing step in up to 500 characters.');
      const file = path.join(ctx.reviewDir, 'journeys.json');
      const saved = readJson(file, {});
      saved[flow.id] = [...(saved[flow.id] ?? []), { after: Number(after), text: text.trim(), at: new Date().toISOString() }];
      writeJson(file, saved);
      return saved[flow.id];
    },
    traceFor: (request) => traceFor(loadTraces(ctx.outDir), request),
  };
}

/** A small, bounded view of the index for the static gallery. The full graph never goes into data.js. */
export function galleryProjection(project, { limit = 200 } = {}) {
  const q = project.queries();
  if (!q) return null;
  const { index } = q;
  const name = (id) => index.packages.find((p) => p.id === id)?.name ?? index.packages.find((p) => p.id === id)?.dir ?? null;
  const imports = new Map();
  const owner = new Map(index.files.map((f) => [f.path, f.owner]));
  for (const e of index.edges) if (['imports', 'uses'].includes(e.kind)) { const a = owner.get(e.path), b = owner.get(e.to.slice(5)); if (a && b && a !== b) imports.set(`${a}|${b}`, `${e.path}:${e.line}`); }
  const cut = (list) => list.slice(0, limit);
  return {
    snapshot: index.snapshot, scannedAt: index.scannedAt, complete: index.complete, stopped: index.stopped, name: index.name, counts: index.counts,
    targets: cut(index.targets).map((t) => ({ id: t.id, package: t.package, name: name(t.package), dir: t.dir, kind: t.kind, framework: t.framework, router: t.router, confidence: t.confidence, says: q.describe(t), addresses: q.addressesOf(t), evidence: t.evidence.map((e) => ({ basis: e.basis, at: e.pointer ? `${e.path}:${e.pointer}` : e.path, note: e.note ?? null })), contradictions: t.contradictions, corrected: !!t.corrected, routes: index.routes.filter((r) => r.package === t.package).length })),
    packages: cut(index.packages).map((p) => ({ id: p.id, name: p.name ?? p.dir, dir: p.dir, ecosystem: p.ecosystem, membership: p.membership, files: index.files.filter((f) => f.owner === p.id).length, uses: [...new Set([...index.declared.filter((d) => d.from === p.id).map((d) => d.to), ...[...imports.keys()].filter((k) => k.startsWith(p.id + '|')).map((k) => k.slice(p.id.length + 1))])], usedBy: [...new Set([...index.declared.filter((d) => d.to === p.id).map((d) => d.from), ...[...imports.keys()].filter((k) => k.endsWith('|' + p.id)).map((k) => k.slice(0, -p.id.length - 1))])].map((id) => ({ id, name: name(id), imports: imports.has(`${id}|${p.id}`), at: imports.get(`${id}|${p.id}`) ?? null })) })),
    conflicts: index.conflicts.map((c) => ({ port: c.port, targets: c.targets.map((id) => ({ id, name: name(index.targets.find((t) => t.id === id).package) })) })),
    endpoints: cut(index.endpoints).map((e) => ({ id: e.id, name: `${e.method} ${e.route}`, package: name(e.package), at: `${e.path}:${e.line}` })),
    tables: cut(index.tables).map((t) => ({ id: t.id, name: t.name, at: t.path ? `${t.path}:${t.line}` : null })),
    totals: { targets: index.targets.length, packages: index.packages.length, endpoints: index.endpoints.length, routes: index.routes.length, tables: index.tables.length, gaps: index.gaps.length },
    diagnostics: index.diagnostics.slice(0, 20), workspaces: index.workspaces.map((w) => ({ source: w.source, members: w.members.length, excluded: w.excluded.length })),
    limited: index.packages.length > limit || index.targets.length > limit || index.endpoints.length > limit,
  };
}
