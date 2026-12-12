// Scan a project into a versioned snapshot and publish it atomically.
// Each generation lives in its own folder; `current.json` names the one readers use. An interrupted or failed scan
// never touches the last good generation, and deleting the whole folder loses nothing a person wrote.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { inventory, readProjectFile, hashText, pause, PARSED, PARSE_LIMIT } from './inventory.mjs';
import { describeProject, ownerIndex } from './packages.mjs';
import { parseFile, PARSER_VERSION } from './parse.mjs';
import { linkProject } from './graph.mjs';
import { readLockfile } from './lockfile.mjs';
import { applyCorrections, readCorrections } from './corrections.mjs';
import { readJson, toPosix } from '../util/common.mjs';

export const SCHEMA_VERSION = 1;
const KEEP = 3;

/** Where the index lives and what it covers. Works with a config, or with only a folder. */
export function projectContext(config, { root } = {}) {
  const base = path.resolve(root ?? config?.root ?? process.cwd());
  const within = (dir) => { const rel = toPosix(path.relative(base, dir)); return rel === '' ? '.' : rel.startsWith('..') ? null : rel; };
  const configured = config && base === config.root;
  return {
    root: base,
    name: (configured && config.name) || path.basename(base),
    dir: path.join(configured ? config.outDir : path.join(base, '.clearview'), 'project'),
    reviewDir: configured ? config.review.dir : path.join(base, 'clearview-review'),
    outDir: configured ? config.outDir : path.join(base, '.clearview'),
    own: [within(configured ? config.outDir : path.join(base, '.clearview')), within(configured ? config.review.dir : path.join(base, 'clearview-review'))].filter((d) => d && d !== '.'),
    exclude: config?.project?.exclude ?? [],
    maxFiles: config?.project?.maxFiles,
    config: configured ? config : null,
    apps: configured ? config.apps.map((a) => ({ id: a.id, name: a.name, baseUrl: a.baseUrl, dir: a.discover?.dir ? within(a.discover.dir) : null, framework: a.discover?.framework ?? null, fixtures: !!a.fixtures })) : [],
  };
}

const pointer = (dir) => path.join(dir, 'current.json');
const statsFile = (dir) => path.join(dir, 'stats.json');
const VALID_ID = /^s_[a-f0-9]+$/;
const open = (ctx, id) => { if (!VALID_ID.test(id ?? '')) return null; const value = readJson(path.join(ctx.dir, id, 'index.json'), null); return value?.schemaVersion === SCHEMA_VERSION ? value : null; };
const nap = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The newest readable generation. A publisher may replace it while we look, so look again before giving up. */
export function readSnapshot(ctx) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const current = readJson(pointer(ctx.dir), null);
    for (const id of [current?.snapshot, ...(current?.history ?? [])]) {
      const snapshot = open(ctx, id);
      if (snapshot) return id === current.snapshot ? { ...snapshot, scannedAt: current.scannedAt ?? snapshot.scannedAt } : snapshot;
    }
    if (!current && !fs.existsSync(pointer(ctx.dir))) return null;
    nap(5);
  }
  return null;
}
export const readSnapshotById = (ctx, id) => open(ctx, id);

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };
/** One publisher at a time across processes. Reading never waits for this. */
async function withPublisher(dir, fn) {
  const lock = path.join(dir, '.publish.lock');
  const token = `${process.pid}:${Date.now()}:${Math.random()}`;
  for (const deadline = Date.now() + 60000; ;) {
    try { fs.writeFileSync(lock, token, { flag: 'wx' }); break; } catch (error) {
      if (!['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      let held = ''; try { held = fs.readFileSync(lock, 'utf8'); } catch { /* just released */ }
      const pid = Number(held.split(':')[0]);
      if (pid && !alive(pid)) { try { if (fs.readFileSync(lock, 'utf8') === held) fs.rmSync(lock, { force: true }); } catch { /* cleared by another process */ } }
      if (Date.now() > deadline) throw new Error('Another scan has been saving for over a minute. Try again later.');
      await new Promise((resolve) => setTimeout(resolve, 15 + Math.random() * 25));
    }
  }
  try { return fn(); } finally { try { if (fs.readFileSync(lock, 'utf8') === token) fs.rmSync(lock, { force: true }); } catch { /* already gone */ } }
}
function replaceFile(file, text) {
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(temp, text);
  for (let attempt = 0; ; attempt++) {
    // Windows refuses to replace a file that a reader has open.
    try { fs.renameSync(temp, file); return; } catch (error) { if (attempt > 100 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) { fs.rmSync(temp, { force: true }); throw error; } nap(5); }
  }
}

async function publish(ctx, snapshot, facts, stats, startedAt, inputs) {
  fs.mkdirSync(ctx.dir, { recursive: true });
  // The cache ignores itself, so a first scan does not have to edit the project's .gitignore.
  const ignore = path.join(ctx.dir, '.gitignore');
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '*\n');
  const target = path.join(ctx.dir, snapshot.snapshot);
  const staging = path.join(ctx.dir, `.staging-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const exists = () => !!open(ctx, snapshot.snapshot);
  const stage = () => {
    fs.mkdirSync(staging);
    fs.writeFileSync(path.join(staging, 'index.json'), JSON.stringify(snapshot));
    fs.writeFileSync(path.join(staging, 'facts.json'), JSON.stringify({ parserVersion: PARSER_VERSION, facts: Object.fromEntries(facts) }));
  };
  try {
    if (!exists()) stage();
    await withPublisher(ctx.dir, () => {
      // The ID is the content, so a generation that already exists is kept and never rewritten under a reader.
      // It may have been there a moment ago and been rotated out by another publisher, so stage it now if needed.
      if (!exists()) { if (!fs.existsSync(staging)) stage(); fs.rmSync(target, { recursive: true, force: true, maxRetries: 5 }); fs.renameSync(staging, target); }
      const previous = readJson(pointer(ctx.dir), null);
      // A slow scan that started earlier must not replace a newer result.
      if (previous?.startedAt > startedAt && open(ctx, previous.snapshot)) return;
      const history = [previous?.snapshot, ...(previous?.history ?? [])].filter((id) => id && id !== snapshot.snapshot).slice(0, KEEP - 1);
      replaceFile(statsFile(ctx.dir), JSON.stringify({ parserVersion: PARSER_VERSION, snapshot: snapshot.snapshot, files: stats }));
      replaceFile(pointer(ctx.dir), JSON.stringify({ snapshot: snapshot.snapshot, history, scannedAt: snapshot.scannedAt, startedAt, inputs }));
      for (const name of fs.readdirSync(ctx.dir)) if (VALID_ID.test(name) && name !== snapshot.snapshot && !history.includes(name)) try { fs.rmSync(path.join(ctx.dir, name), { recursive: true, force: true, maxRetries: 3 }); } catch { /* a reader still has it open; the next scan removes it */ }
    });
  } finally { fs.rmSync(staging, { recursive: true, force: true }); }
}

/** Setting names by package, with where they are declared. Values are never read. */
function settingNames(root, files, facts, owner) {
  const found = new Map();
  const entry = (name) => found.get(name) ?? found.set(name, { name, usedBy: {}, declaredIn: [] }).get(name);
  for (const [rel, f] of facts) for (const [name, line] of f.env ?? []) (entry(name).usedBy[owner(rel) ?? 'unowned'] ??= []).push(`${rel}:${line}`);
  for (const f of files) {
    if (!/(^|\/)(\.env(\..+)?\.(example|sample|template|dist)|example\.env)$/i.test(f.path)) continue;
    for (const line of (readProjectFile(root, f.path) ?? '').split('\n')) { const m = /^\s*(?:export\s+)?([A-Z][A-Z0-9_]+)\s*=/.exec(line); if (m) entry(m[1]).declaredIn.push(f.path); }
  }
  return [...found.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** An app named in the config is an app, even when its manifest does not show which framework it uses. */
function addConfigured(ctx, project) {
  for (const app of ctx.apps) {
    if (app.dir == null || project.targets.some((t) => t.dir === app.dir && t.kind === 'web')) continue;
    const pkg = project.packages.find((p) => p.dir === app.dir);
    if (!pkg) continue;
    const target = { id: `target:${app.dir}#web`, package: pkg.id, dir: app.dir, kind: 'web', framework: null, ui: [], router: app.framework === 'auto' ? null : app.framework, ports: [], contradictions: [], confidence: 'configured', evidence: [{ basis: 'declared', path: 'clearview.config.mjs', note: 'listed under apps' }] };
    project.targets.push(target);
    pkg.targets.push(target.id);
  }
  project.targets.sort((a, b) => (a.id < b.id ? -1 : 1));
}

const cancelled = () => Object.assign(new Error('Scan cancelled. The previous index is unchanged.'), { code: 'CANCELLED' });

/**
 * Scan and publish. Unchanged files are not reparsed. Throws with code CANCELLED when aborted; the last good
 * snapshot stays current in every failure case.
 */
const running = new Map();
const LARGE = 2000;
/** A long-lived server scans a large project on another thread, so requests are still answered meanwhile. */
function choose(ctx, options) {
  const files = ctx.background && options.write !== false ? readSnapshot(ctx)?.counts.files ?? Infinity : 0;
  return files > LARGE ? scanAway(ctx, options) : runScan(ctx, options);
}
function scanAway({ config: _config, background: _background, ...ctx }, { signal, onProgress, fresh = false }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelled());
    const worker = new Worker(new URL('./scan-worker.mjs', import.meta.url), { workerData: { ctx, fresh } });
    const stop = () => worker.postMessage('abort');
    signal?.addEventListener('abort', stop, { once: true });
    const end = (fn, value) => { signal?.removeEventListener('abort', stop); fn(value); };
    worker.on('message', (m) => {
      if (m.progress) onProgress?.(m.progress);
      else if (m.error) end(reject, Object.assign(new Error(m.error.message), m.error.code ? { code: m.error.code } : {}));
      else { const index = readSnapshot(ctx); if (index) end(resolve, { index, stats: m.stats }); else end(reject, new Error('The scan finished but its result could not be read. Scan again.')); }
    });
    worker.once('error', (error) => end(reject, error));
    worker.once('exit', () => end(reject, new Error('The scan stopped early. The last saved index is still in use.')));
  });
}
/** Scan once even when several callers ask at the same time. Callers that can cancel get their own scan. */
export function scanProject(ctx, options = {}) {
  if (options.signal || options.fresh || options.write === false) return choose(ctx, options);
  const key = `${ctx.root}|${ctx.dir}`;
  if (!running.has(key)) running.set(key, choose(ctx, options).finally(() => running.delete(key)));
  return running.get(key);
}

export async function runScan(ctx, { signal, onProgress, write = true, fresh = false } = {}) {
  const started = performance.now();
  const startedAt = Date.now();
  if (!fs.existsSync(ctx.root) || !fs.statSync(ctx.root).isDirectory()) throw new Error('Choose an existing project folder with --root.');
  const inv = await inventory(ctx.root, { signal, exclude: ctx.exclude, own: ctx.own, maxFiles: ctx.maxFiles, onProgress });
  if (signal?.aborted) throw cancelled();
  const discovered = performance.now();
  const before = fresh ? null : readSnapshot(ctx);
  // Nothing moved since the last scan: keep it and skip parsing and linking altogether.
  const inputs = hashText(JSON.stringify([SCHEMA_VERSION, PARSER_VERSION, ctx.name, ctx.apps, readCorrections(ctx), inv.stopped, inv.pruned, inv.files.map((f) => [f.path, f.size, f.mtime, f.ctime])]));
  const last = before && write ? readJson(pointer(ctx.dir), null) : null;
  if (last?.inputs === inputs && last.snapshot === before.snapshot) {
    const scannedAt = new Date().toISOString();
    await withPublisher(ctx.dir, () => { const now = readJson(pointer(ctx.dir), null); if (now?.snapshot === before.snapshot && now.inputs === inputs) replaceFile(pointer(ctx.dir), JSON.stringify({ ...now, scannedAt, startedAt })); });
    const total = Math.round(performance.now() - started);
    return { index: { ...before, scannedAt }, stats: { parsed: 0, reused: before.counts.parsed + before.counts.failed, files: inv.files.length, unchanged: true, ms: { discovery: total, parse: 0, link: 0, total } } };
  }
  const cached = before ? readJson(path.join(ctx.dir, before.snapshot, 'facts.json'), null) : null;
  const reusable = cached?.parserVersion === PARSER_VERSION ? cached.facts : {};
  // Sizes and times live apart from the index, so the index depends on content alone.
  const seen = before ? readJson(statsFile(ctx.dir), null) : null;
  const times = seen?.parserVersion === PARSER_VERSION && seen.snapshot === before.snapshot ? seen.files : {};
  const known = new Map((before?.files ?? []).map((f) => [f.path, f]));
  const facts = new Map();
  let parsed = 0, reused = 0, sliceAt = performance.now();
  for (const f of inv.files) {
    if (f.outcome !== 'pending') continue;
    const old = known.get(f.path);
    const readable = PARSED.has(f.language) && f.category !== 'generated';
    const hashed = readable || ['docs', 'config', 'source', 'test', 'migration'].includes(f.category);
    const was = times[f.path];
    // The change time moves even when a replacement keeps the size and the modification time.
    const same = old?.hash && was && was[0] === f.size && was[1] === f.mtime && was[2] === f.ctime;
    if (f.size > PARSE_LIMIT) { f.outcome = 'skipped'; f.reason = 'too-large'; f.hash = `size:${f.size}`; } else if (!hashed) { f.outcome = 'metadata'; f.hash = `size:${f.size}`; } else if (same && (!readable || reusable[f.path])) {
      f.hash = old.hash; f.outcome = old.outcome; if (old.reason) f.reason = old.reason;
      if (readable) { facts.set(f.path, reusable[f.path]); reused++; }
    } else {
      const text = readProjectFile(ctx.root, f.path, PARSE_LIMIT, true);
      if (text == null) { f.outcome = 'failed'; f.reason = 'unreadable'; continue; }
      f.hash = hashText(text);
      if (!readable) f.outcome = 'metadata';
      else if (old?.hash === f.hash && reusable[f.path]) { facts.set(f.path, reusable[f.path]); f.outcome = old.outcome; reused++; } else {
        const result = parseFile(f.path, f.language, text);
        facts.set(f.path, result);
        parsed++;
        f.outcome = result.error ? 'failed' : 'parsed';
        if (result.error) f.reason = 'syntax';
      }
    }
    if (performance.now() - sliceAt > 20) {
      onProgress?.({ stage: 'parse', parsed, reused, files: inv.files.length });
      await pause();
      if (signal?.aborted) throw cancelled();
      sliceAt = performance.now();
    }
  }
  const read = performance.now();
  onProgress?.({ stage: 'link', files: inv.files.length });
  await pause();
  const project = describeProject(ctx.root, inv.files);
  addConfigured(ctx, project);
  const corrections = applyCorrections(ctx, project);
  const graph = linkProject(ctx.root, inv.files, facts, project, { apps: ctx.apps });
  const lock = readLockfile(ctx.root, project);
  const owner = ownerIndex(project.packages);
  for (const f of inv.files) f.owner = owner(f.path);
  if (signal?.aborted) throw cancelled();
  const outcomes = { parsed: 0, metadata: 0, skipped: 0, failed: 0, pending: 0 };
  const categories = {}, languages = {};
  for (const f of inv.files) { outcomes[f.outcome]++; categories[f.category] = (categories[f.category] ?? 0) + 1; if (f.language) languages[f.language] = (languages[f.language] ?? 0) + 1; }
  // The ID depends on content and settings only, never on time, order or the checkout location.
  const snapshot = 's_' + hashText(JSON.stringify([SCHEMA_VERSION, PARSER_VERSION, inv.stopped, ctx.apps, corrections, inv.files.map((f) => [f.path, f.hash ?? f.reason]), inv.pruned]));
  const stats = Object.fromEntries(inv.files.filter((f) => f.hash).map((f) => [f.path, [f.size, f.mtime, f.ctime]]));
  for (const f of inv.files) { delete f.mtime; delete f.ctime; }
  const index = {
    schemaVersion: SCHEMA_VERSION, snapshot, scannedAt: new Date().toISOString(), name: ctx.name, complete: !inv.stopped, stopped: inv.stopped,
    counts: { files: inv.files.length, ...outcomes, prunedFolders: inv.pruned.filter((p) => p.reason !== 'link').length, ...inv.counts, categories, languages, unparsedLanguages: [...new Set(inv.files.filter((f) => f.language && !PARSED.has(f.language)).map((f) => f.language))].sort() },
    apps: ctx.apps, ...project, corrections, lock: { source: lock.source, importers: lock.importers },
    files: inv.files, pruned: inv.pruned,
    declared: project.edges, ...graph, symbols: [...facts].flatMap(([p, f]) => (f.decls ?? []).map((d) => [p, d.n, d.k, d.l, d.e, d.x ? 1 : 0])),
    // After the spreads above, which carry their own partial lists.
    diagnostics: [...inv.diagnostics, ...project.diagnostics, ...graph.diagnostics, ...lock.diagnostics],
    settings: settingNames(ctx.root, inv.files, facts, owner),
  };
  if (write) await publish(ctx, index, facts, stats, startedAt, inputs);
  const done = performance.now();
  return { index, stats: { parsed, reused, files: inv.files.length, ms: { discovery: Math.round(discovered - started), parse: Math.round(read - discovered), link: Math.round(done - read), total: Math.round(done - started) } } };
}

/** Use the saved index, or scan when there is none. */
export async function ensureSnapshot(ctx, options) {
  return readSnapshot(ctx) ?? (await scanProject(ctx, options)).index;
}
