// Scan a project into a versioned snapshot and publish it atomically.
// Each generation lives in its own folder; `current.json` names the one readers use. An interrupted or failed scan
// never touches the last good generation, and deleting the whole folder loses nothing a person wrote.
import fs from 'node:fs';
import path from 'node:path';
import { inventory, readProjectFile, hashText, pause, PARSED, PARSE_LIMIT } from './inventory.mjs';
import { describeProject, ownerIndex } from './packages.mjs';
import { parseFile, PARSER_VERSION } from './parse.mjs';
import { linkProject } from './graph.mjs';
import { readLockfile } from './lockfile.mjs';
import { applyCorrections } from './corrections.mjs';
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
export function readSnapshot(ctx) {
  const current = readJson(pointer(ctx.dir), null);
  for (const id of [current?.snapshot, ...(current?.history ?? [])]) {
    if (typeof id !== 'string' || !/^s_[a-f0-9]+$/.test(id)) continue;
    const snapshot = readJson(path.join(ctx.dir, id, 'index.json'), null);
    if (snapshot?.schemaVersion === SCHEMA_VERSION) return snapshot;
  }
  return null;
}
export function readSnapshotById(ctx, id) {
  if (!/^s_[a-f0-9]+$/.test(id ?? '')) return null;
  const snapshot = readJson(path.join(ctx.dir, id, 'index.json'), null);
  return snapshot?.schemaVersion === SCHEMA_VERSION ? snapshot : null;
}

function publish(ctx, snapshot, facts) {
  fs.mkdirSync(ctx.dir, { recursive: true });
  // The cache ignores itself, so a first scan does not have to edit the project's .gitignore.
  const ignore = path.join(ctx.dir, '.gitignore');
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '*\n');
  const staging = path.join(ctx.dir, `.staging-${process.pid}-${Date.now()}`);
  fs.mkdirSync(staging);
  try {
    fs.writeFileSync(path.join(staging, 'index.json'), JSON.stringify(snapshot));
    fs.writeFileSync(path.join(staging, 'facts.json'), JSON.stringify({ parserVersion: PARSER_VERSION, facts: Object.fromEntries(facts) }));
    const target = path.join(ctx.dir, snapshot.snapshot);
    if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(staging, target);
  } catch (error) { fs.rmSync(staging, { recursive: true, force: true }); throw error; }
  const previous = readJson(pointer(ctx.dir), null);
  const history = [previous?.snapshot, ...(previous?.history ?? [])].filter((id) => id && id !== snapshot.snapshot).slice(0, KEEP - 1);
  const next = `${pointer(ctx.dir)}.${process.pid}`;
  fs.writeFileSync(next, JSON.stringify({ snapshot: snapshot.snapshot, history, scannedAt: snapshot.scannedAt }));
  fs.renameSync(next, pointer(ctx.dir));
  for (const name of fs.readdirSync(ctx.dir)) if (/^s_[a-f0-9]+$/.test(name) && name !== snapshot.snapshot && !history.includes(name)) fs.rmSync(path.join(ctx.dir, name), { recursive: true, force: true });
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
export async function scanProject(ctx, { signal, onProgress, write = true, fresh = false } = {}) {
  const started = performance.now();
  if (!fs.existsSync(ctx.root) || !fs.statSync(ctx.root).isDirectory()) throw new Error('Choose an existing project folder with --root.');
  const inv = await inventory(ctx.root, { signal, exclude: ctx.exclude, own: ctx.own, maxFiles: ctx.maxFiles, onProgress });
  if (signal?.aborted) throw cancelled();
  const discovered = performance.now();
  const before = fresh ? null : readSnapshot(ctx);
  const cached = before ? readJson(path.join(ctx.dir, before.snapshot, 'facts.json'), null) : null;
  const reusable = cached?.parserVersion === PARSER_VERSION ? cached.facts : {};
  const known = new Map((before?.files ?? []).map((f) => [f.path, f]));
  const facts = new Map();
  let parsed = 0, reused = 0, sliceAt = performance.now();
  for (const f of inv.files) {
    if (f.outcome !== 'pending') continue;
    const old = known.get(f.path);
    const readable = PARSED.has(f.language) && f.category !== 'generated';
    const hashed = readable || ['docs', 'config', 'source', 'test', 'migration'].includes(f.category);
    const same = old && old.size === f.size && old.mtime === f.mtime && old.hash;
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
  if (write) publish(ctx, index, facts);
  const done = performance.now();
  return { index, stats: { parsed, reused, files: inv.files.length, ms: { discovery: Math.round(discovered - started), parse: Math.round(read - discovered), link: Math.round(done - read), total: Math.round(done - started) } } };
}

/** Use the saved index, or scan when there is none. */
export async function ensureSnapshot(ctx, options) {
  return readSnapshot(ctx) ?? (await scanProject(ctx, options)).index;
}
