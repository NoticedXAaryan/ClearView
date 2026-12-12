// Regression tests for answers that were wrong or incomplete in an independent review.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createServer } from '../src/review/server.mjs';
import { mcpTools } from '../src/agents/mcp.mjs';
import { inventoryConfig } from '../src/config.mjs';
import { openProject } from '../src/project/index.mjs';
import { explainStep, evidencePath, runtimeOverlay } from '../src/project/runtime.mjs';
import { correlationKey, sanitizeTrace } from '../src/project/traces.mjs';
import { launch, videoSupport } from '../src/capture/browser.mjs';
import { runFlows } from '../src/capture/flows.mjs';
import { capture } from '../src/capture/capture.mjs';
import { maskSelectors, recordingPolicy, safeText, safeUrl } from '../src/capture/privacy.mjs';
import { normalizeConfig } from '../src/config.mjs';
import { diagnose } from '../src/util/webserver.mjs';

const bin = path.resolve('bin/clearview.mjs');
const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-reliable-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); return dir; };
const write = (dir, files) => { for (const [rel, text] of Object.entries(files)) { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); } };
const consumers = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`consumer-${i}.js`, `import { badge } from './badge.js';\nexport const c${i} = badge;\n`]));
const tokens = (value) => Math.ceil(Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value)) / 4);
async function collect(ask, pick) {
  const seen = [];
  let cursor;
  for (let i = 0; i < 100; i++) {
    const a = await ask(cursor);
    assert.ok(!a.error, JSON.stringify(a.error));
    assert.ok(tokens(a) <= 400, `page of ${tokens(a)} tokens`);
    seen.push(...pick(a));
    cursor = a.nextCursor;
    if (!cursor) return seen;
  }
  throw new Error('paging never ended');
}

test('every result is reachable by following cursors, through each interface', async (t) => {
  const root = temp(t);
  write(root, { 'badge.js': 'export const badge = 1;\n', ...consumers(80), 'docs/consumer.md': '# Consumer guide\n\nEvery consumer uses the badge.\n' });
  const config = inventoryConfig(root);
  const project = openProject(config);
  await project.scan();
  const find = { query: 'consumer', kind: ['file'], limit: 20, budget: 400 };
  const impact = { target: 'badge.js', limit: 20, budget: 400 };
  const tools = mcpTools(config);
  const server = createServer(config);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const query = (o) => new URLSearchParams(Object.entries(o).flatMap(([k, v]) => [v].flat().filter((x) => x != null).map((x) => [k, x])));
  const via = {
    service: (op, args) => project.run(op, args),
    mcp: async (op, args) => JSON.parse((await tools.clearview_project.run({ op, ...args })).content[0].text),
    http: async (op, args) => (await fetch(`http://127.0.0.1:${server.address().port}/api/project/${op}?${query(args)}`)).json(),
    cli: async (op, args) => JSON.parse(spawnSync(process.execPath, [bin, 'project', op, op === 'find' ? args.query : args.target, ...(args.kind ? ['--kind', args.kind.join()] : []), '--limit', '20', '--budget', '400', '--json', ...(args.cursor ? ['--cursor', args.cursor] : []), '--root', root], { encoding: 'utf8' }).stdout),
  };
  for (const [name, ask] of Object.entries(via)) {
    const files = await collect((cursor) => ask('find', { ...find, cursor }), (a) => a.results.map((r) => r.id));
    assert.equal(files.length, new Set(files).size, `${name}: no repeats`);
    assert.equal(files.filter((f) => /consumer-\d+\.js$/.test(f)).length, 80, name);
    const users = await collect((cursor) => ask('impact', { ...impact, cursor }), (a) => [...a.direct, ...a.possible].map((r) => r.path));
    assert.deepEqual([users.length, new Set(users).size], [80, 80], name);
  }
  const mixed = await collect((cursor) => project.run('find', { query: 'consumer', limit: 20, budget: 400, cursor }), (a) => a.results.map((r) => r.id));
  assert.equal(new Set(mixed).size, mixed.length);
  assert.ok(mixed.filter((f) => /^file:consumer-/.test(f)).length === 80, 'matching guides do not hide results');
  assert.equal((await project.run('find', { ...find, budget: 90 })).error.code, 'budget-too-small');
});

test('a trace proves only the operations it names', async () => {
  const key = correlationKey('t1');
  const trace = (spans) => sanitizeTrace({ traceId: 't1', spans: spans.map((s, i) => ({ id: String(i), startMs: i, durationMs: 1, outcome: 'ok', ...s })) });
  const endpoint = (pkg, extra = {}) => ({ id: `endpoint:${pkg}#GET /orders`, method: 'GET', route: '/orders', package: `pkg:${pkg}`, path: `${pkg}/store.js`, line: 1, handler: 'read', middleware: [], ...extra });
  const index = (endpoints) => ({ apps: [{ id: 'web', dir: null }], packages: [{ id: 'pkg:orders', name: '@x/orders', dir: 'orders' }, { id: 'pkg:legacy', name: 'legacy', dir: 'legacy' }], routes: [], endpoints, declared: [], requests: [], files: [] });
  const flow = (mode = 'live') => ({ id: 'f', name: 'f', appId: 'web', mode, steps: [{ n: 1, name: 's', url: 'http://localhost/', checks: [], trace: { actions: [], requests: [{ method: 'GET', route: '/orders', type: 'fetch', status: 200, outcome: 'finished', correlation: key }] } }] });
  const judge = (endpoints, spans, mode) => {
    const i = index(endpoints), f = flow(mode), traces = trace(spans);
    const overlay = runtimeOverlay(i, { flows: [f] }, traces);
    const view = evidencePath({ index: i, edges: overlay.edges, nodes: new Map(), chain: () => [] }, f, f.steps[0], traces).requests[0];
    return { graph: overlay.edges.filter((e) => e.kind === 'reached').map((e) => e.to), inspector: view.chain[0].seen, spans: view.background?.spans.length ?? 0 };
  };
  const one = [endpoint('orders')];
  assert.deepEqual(judge(one, [{ service: 'mail', name: 'send' }]), { graph: [], inspector: 'likely', spans: 1 }, 'downstream only');
  assert.deepEqual(judge(one, [{ service: 'gateway', name: 'GET /orders', kind: 'client' }]), { graph: [], inspector: 'likely', spans: 1 }, 'proxy only');
  assert.deepEqual(judge(one, [{ service: 'orders', name: 'GET /orders', kind: 'client' }]).inspector, 'likely', 'an outgoing call is not the handler');
  assert.deepEqual(judge(one, [{ service: 'orders', name: 'GET /orders', kind: 'server' }]), { graph: ['endpoint:orders#GET /orders'], inspector: 'ran', spans: 1 });
  assert.deepEqual(judge([endpoint('orders'), endpoint('legacy')], [{ service: 'legacy', name: 'GET /orders' }]).graph, ['endpoint:legacy#GET /orders'], 'a matching service settles an ambiguous route');
  assert.deepEqual(judge([endpoint('orders'), endpoint('legacy')], [{ service: 'mail', name: 'send' }]), { graph: [], inspector: 'unknown', spans: 1 });
  assert.deepEqual(judge(one, [{ service: 'orders', name: 'GET /orders', kind: 'server' }], 'fixture'), { graph: [], inspector: 'likely', spans: 0 });
  assert.equal(judge(one, [{ service: 'x', name: 'y', handler: 'orders/store.js#read' }]).inspector, 'ran', 'an instrumented handler is explicit');
});

test('impact never reports "no use" from an index that predates the users', async (t) => {
  const root = temp(t);
  write(root, { 'badge.js': 'export const badge = 1;\n' });
  const project = openProject(null, { root });
  const first = await project.scan();
  write(root, consumers(80));
  const saved = await project.run('impact', { target: 'badge.js', fresh: 'saved' });
  assert.equal(saved.freshness.state, 'saved');
  assert.ok(saved.unknown.some((u) => /saved index/i.test(u)) && saved.refresh, 'a negative saved answer says so');
  const now = await project.run('impact', { target: 'badge.js' });
  assert.deepEqual([now.freshness.state, now.totals.direct], ['current', 80]);
  fs.rmSync(path.join(root, 'consumer-3.js'));
  assert.equal((await project.run('impact', { target: 'badge.js' })).totals.direct, 79);
  write(root, { 'tsconfig.json': '{"compilerOptions":{"paths":{"~badge":["./badge.js"]}}}', 'alias.js': "import { badge } from '~badge';\nbadge;\n" });
  assert.equal((await project.run('impact', { target: 'badge.js' })).totals.direct, 80);
  // Same size and modification time, different content.
  const file = path.join(root, 'consumer-5.js'), stat = fs.statSync(file), text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, text.replace('./badge.js', './other.js'));
  fs.utimesSync(file, stat.atime, stat.mtime);
  assert.equal((await project.run('impact', { target: 'badge.js' })).totals.direct, 79, 'an equal-size replacement is noticed');
  const old = await project.run('impact', { target: 'badge.js', snapshot: first.index.snapshot });
  assert.ok(old.error?.code === 'unknown-snapshot' || (old.freshness.state === 'historical' && old.totals.direct === 0));
});

test('budgets cover the whole answer, for any number of changed files', async (t) => {
  const root = temp(t);
  const git = (...a) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  write(root, { '.gitignore': '.clearview/\n', 'badge.js': 'export const badge = 1;\n' });
  git('add', '-A'); git('commit', '-qm', 'base');
  const project = openProject(null, { root });
  await project.scan();
  for (const count of [0, 1, 81, 501]) {
    write(root, consumers(count));
    const a = await project.run('impact', { changed: true, budget: 600 });
    assert.ok(!a.error, `${count}: ${JSON.stringify(a.error)}`);
    assert.ok(tokens(a) <= 600, `${count}: ${tokens(a)} tokens`);
    if (!count) continue;
    assert.ok(Math.abs(a.budget.estimatedTokens - tokens(a)) <= 8, `${a.budget.estimatedTokens} against ${tokens(a)}`);
    assert.equal(a.totals.changes, count);
    assert.equal(a.totals.examined, count, 'every changed file was examined');
    if (count > 80) assert.ok(a.omitted.changes > 0, 'left-out files are counted');
  }
  const big = await project.run('impact', { targets: Array.from({ length: 5200 }, (_, i) => `none-${i}.js`), budget: 600 });
  assert.ok(big.partial && big.totals.examined < 5200);
});

test('waiting longer is suggested only for the expected request', () => {
  const step = (observed, requests) => ({ checks: [{ label: 'Orders', kind: 'request', outcome: 'failed', detail: 'x', expected: { method: 'GET', route: '/orders', statuses: ['200'] }, observed }], trace: { requests } });
  const metrics = { method: 'GET', route: '/metrics', outcome: 'pending', status: null };
  const say = (...a) => explainStep({ mode: 'live' }, step(...a)).text;
  assert.match(say([], [metrics]), /didn’t see the expected request/);
  assert.match(say([], []), /didn’t see the expected request/);
  assert.match(say([{ status: null, outcome: 'pending' }], [metrics]), /ended before a response/);
  assert.match(say([{ status: 503, outcome: 'finished' }], [metrics]), /responded with 503/);
});

test('simultaneous scans publish one at a time and readers always find an index', async (t) => {
  const root = temp(t);
  write(root, { 'badge.js': 'export const badge = 1;\n', ...consumers(60) });
  const project = openProject(null, { root });
  await project.scan();
  let reading = true, reads = 0;
  const reader = (async () => { while (reading) { assert.ok(openProject(null, { root }).snapshot(), 'a reader found no index'); reads++; await new Promise((r) => setImmediate(r)); } })();
  const code = `import { openProject } from ${JSON.stringify('file:///' + path.resolve('src/project/index.mjs').replaceAll('\\', '/'))}; import fs from 'node:fs'; const p = openProject(null, { root: ${JSON.stringify(root)} }); for (let i = 0; i < 6; i++) { fs.writeFileSync(${JSON.stringify(path.join(root, 'w'))} + process.pid + '.js', 'export const x = ' + i); await p.scan(); }`;
  const { spawn } = await import('node:child_process');
  const runs = Array.from({ length: 3 }, () => new Promise((resolve) => { const c = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; c.stderr.on('data', (d) => { err += d; }); c.on('close', (s) => resolve([s, err])); }));
  const done = await Promise.all(runs);
  reading = false;
  await reader;
  assert.deepEqual(done, [[0, ''], [0, ''], [0, '']]);
  assert.ok(reads > 5);
  const [a, b] = await Promise.all([project.scan(), project.scan()]);
  assert.equal(a, b, 'duplicate requests share one scan');
});

test('addresses, labels and start-up errors lose what could identify someone', () => {
  assert.equal(safeUrl('https://u:p@x.test/orders/a1b2c3d4e5f6a7b8c9d0e1?tab=billing&token=abc&email=a@b.c&page=2#access_token=zz'), 'https://x.test/orders/:value?tab=billing&token=:value&email=:value&page=2#:value');
  assert.equal(safeUrl('/settings?tab=billing#panel-2', { base: 'http://x' }), '/settings?tab=billing#panel-2');
  assert.equal(safeText('Mail sam@example.test or +44 7700 900123 · ref 9f8e7d6c5b4a39281706f5e4'), 'Mail [email] or [number] · ref [value]');
  assert.equal(safeText('Order 24 · 3 items'), 'Order 24 · 3 items');
  assert.deepEqual(maskSelectors({ capture: { mask: ['.a'] } }, { mask: ['.b'] }, undefined, { mask: ['.a'] }), ['.a', '.b']);
  assert.equal(recordingPolicy({}, ['.x']).record, false);
  assert.equal(recordingPolicy({ allowUnmaskedVideo: true }, ['.x']).record, true);
  assert.throws(() => recordingPolicy({ video: 'required' }, ['.x']), /requires video but covers/);
  assert.match(diagnose('Error: listen EADDRINUSE: address already in use 127.0.0.1:4571\n at x'), /Port 4571 is already in use/);
  assert.ok(!diagnose('Error: cannot find C:\\Users\\someone\\app\\x.js?token=SENTINEL').match(/someone|SENTINEL/));
});

const page = (body) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>T</title><body style="margin:0;background:#fff">${body}</body></html>`;
const browserApp = (t, flows, extra = {}) => normalizeConfig({ name: 'x', apps: [{ name: 'A', id: 'a', baseUrl: 'http://localhost:49999', screens: [{ name: 'Home', path: '/', settleMs: 10, idleTimeoutMs: 50 }], fixtures: [{ path: '/', contentType: 'text/html', body: page('<div class="secret" style="width:400px;height:300px;background:rgb(0,200,0)">SENTINEL-NAME</div><button class="secret">SENTINEL-ACTION</button><button onclick="window.clicks=(window.clicks||0)+1">Go</button>') }] }], flows, devices: { desktop: { viewport: { width: 400, height: 400 } } }, ...extra }, temp(t));

test('no encoder: the journey is checked first, runs once and keeps its images', { skip: process.env.CLEARVIEW_E2E !== '1' }, async (t) => {
  const actions = [];
  const run = async ({ step, click }) => { await step('One', { settleMs: 0 }); actions.push(await click('Go')); await step('Two', { settleMs: 0 }); };
  const config = browserApp(t, [{ name: 'Optional', app: 'a', startPath: '/', run }, { name: 'Needed', app: 'a', startPath: '/', video: 'required', run }]);
  const previous = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const browser = await launch(config);
  t.after(async () => { await browser.close(); if (previous == null) delete process.env.PLAYWRIGHT_BROWSERS_PATH; else process.env.PLAYWRIGHT_BROWSERS_PATH = previous; });
  // A browser whose recorder cannot start, as when the encoder is not installed.
  const broken = new Proxy(browser, { get(target, key) { if (key === 'newContext') return async (o) => { if (o?.recordVideo) throw new Error("Executable doesn't exist at ffmpeg"); return target.newContext(o); }; if (key === 'close') return async () => {}; const v = target[key]; return typeof v === 'function' ? v.bind(target) : v; } });
  assert.equal((await videoSupport(broken, config.outDir)).ok, false);
  const { manifest } = await runFlows(config, { only: 'Optional', browser: broken });
  const flow = manifest.flows[0];
  assert.deepEqual([flow.error, flow.video, flow.steps.length, flow.steps.every((s) => s.file)], [null, null, 2, true]);
  assert.match(flow.videoNote, /playwright install ffmpeg/);
  assert.deepEqual(actions, ['Go'], 'the action ran once');
  await assert.rejects(runFlows(config, { only: 'Needed', browser: broken }), /requires video/);
  assert.equal(actions.length, 1, 'nothing ran when video was required');
});

test('covered regions stay covered in step images, names and video', { skip: process.env.CLEARVIEW_E2E !== '1' }, async (t) => {
  const config = browserApp(t, [{ name: 'Masked', app: 'a', startPath: '/', run: async ({ step }) => { await step('One', { settleMs: 0 }); } }], { capture: { mask: ['.secret'], settleMs: 10 } });
  const { manifest } = await runFlows(config);
  assert.equal(manifest.flows[0].video, null);
  assert.match(manifest.flows[0].videoNote, /private regions/);
  await capture(config);
  const saved = fs.readFileSync(path.join(config.outDir, 'manifest.json'), 'utf8');
  assert.ok(!JSON.stringify(JSON.parse(saved).screens[0].shots.desktop.visible).includes('SENTINEL'));
  const browser = await launch(config);
  t.after(() => browser.close());
  const p = await browser.newPage();
  for (const file of [manifest.flows[0].steps[0].file, JSON.parse(saved).screens[0].shots.desktop.file]) {
    const data = 'data:image/png;base64,' + fs.readFileSync(path.join(config.outDir, file)).toString('base64');
    const [r, g, b] = await p.evaluate(async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return [...x.getImageData(100, 100, 1, 1).data]; }, data);
    assert.ok(!(g > 150 && r < 60 && b < 60), `${file} still shows the private region`);
  }
});
