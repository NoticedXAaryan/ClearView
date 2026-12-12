// What recording misses, what it must never keep, and what it costs on a large page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { taskBrief } from '../src/agents/tasks.mjs';
import { launch } from '../src/capture/browser.mjs';
import { capture, loadManifest } from '../src/capture/capture.mjs';
import { runFlows } from '../src/capture/flows.mjs';
import { pageObserver } from '../src/capture/observe/page.mjs';
import { readRun, transitions } from '../src/capture/observe/recorder.mjs';
import { loadConfig, normalizeConfig } from '../src/config.mjs';
import { buildGallery } from '../src/gallery/build.mjs';
import { openProject, OPERATIONS } from '../src/project/index.mjs';
import { addComment, loadReview, renderMarkdown } from '../src/review/store.mjs';

const skip = process.env.CLEARVIEW_E2E !== '1';
const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-cover-')); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return d; };

test('measured against the written truth: nothing missed, nothing split, unreachable stays unseen', { skip, timeout: 90000 }, async (t) => {
  const truth = JSON.parse(fs.readFileSync('examples/service-desk/expected-states.json', 'utf8'));
  const config = await loadConfig('examples/service-desk/clearview.config.mjs');
  config.outDir = temp(t);
  const { manifest } = await runFlows(config);
  let missed = 0, falseSplits = 0, checkpoints = 0;
  for (const flow of manifest.flows) {
    const run = readRun(config.outDir, flow.states.run);
    const names = run.observations.map((x) => run.states.find((s) => s.id === x.state).keys.at(-1));
    const visits = names.filter((x, i) => x !== names[i - 1]);
    const want = truth[flow.name];
    checkpoints += want.visits.length;
    missed += want.visits.filter((x, i) => visits[i] !== x).length;
    falseSplits += new Set(run.states.map((s) => s.logical)).size - want.distinct;
    for (const never of truth.Unreachable.never) assert.ok(!names.includes(never));
    // A handler is only said to have run when a trace proves it. No trace was imported here.
    assert.ok(!/"known":true|trace-observed/.test(JSON.stringify(run)));
  }
  t.diagnostic(`${checkpoints} checkpoints, ${missed} missed, ${falseSplits} false splits`);
  assert.deepEqual([checkpoints, missed, falseSplits], [16, 0, 0]);
});

test('an action after the recording limit is not reported as doing nothing', () => {
  const observations = [{ n: 1, context: 'main', at: 0, reason: 'first view', cause: null }, { n: 2, context: 'main', at: 100, reason: 'page changed', cause: { action: 'a', link: 'same-task' } }];
  const actions = [{ id: 'a', context: 'main', type: 'click', at: 99, seen: true }, { id: 'b', context: 'main', type: 'click', at: 900, seen: false }];
  assert.equal(transitions(observations, actions, [], { until: 100 }).length, 1);
  assert.equal(transitions(observations, actions, []).filter((x) => x.unchanged).length, 1, 'without a limit it is still reported');
});

test('a long session keeps its answer small', { skip, timeout: 60000 }, async (t) => {
  const config = normalizeConfig({ name: 'x', apps: [{ name: 'A', id: 'a', baseUrl: 'http://localhost:49996', fixtures: [{ path: '/', contentType: 'text/html', body: '<!doctype html><html lang="en"><title>T</title><main id="m" data-cv-state="a"><h1>T</h1><button id="b">Next</button><p id="e" role="alert" hidden>It broke</p></main><script>let n=0;b.onclick=()=>{m.dataset.cvState=++n%2?"b":"a";if(n===30)e.hidden=false}</script>' }] }],
    flows: [{ name: 'Long', app: 'a', startPath: '/', video: false, observe: { images: false }, run: async ({ page, step }) => { for (let i = 0; i < 30; i++) await page.locator('#b').click(); await step('end'); } }] }, temp(t));
  await runFlows(config);
  const d = await openProject(config).run('diagnose', { journey: 'long', budget: 700 });
  assert.equal(d.error, undefined);
  assert.equal(d.reproduce.steps.length, 12);
  assert.equal(d.reproduce.earlier, 18);
});

test('private values appear on no surface', { skip, timeout: 90000 }, async (t) => {
  const root = temp(t);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/app.js'), 'export function save() { return fetch("/api/save"); }\n');
  fs.writeFileSync(path.join(root, '.env'), 'TOKEN=SENTINEL-env\n');
  const body = `<!doctype html><html lang="en"><title>T</title><main data-cv-state="form"><h1>Account</h1>
    <label for="e">Email</label><input id="e" value="SENTINEL-prefilled"><input type="password" aria-label="Password">
    <section class="private" aria-label="SENTINEL-region" data-cv-region="SENTINEL-part" data-cv-state="SENTINEL-state" data-cv-note="SENTINEL-note" data-cv-source="SENTINEL.js"><h2>SENTINEL-name</h2><button data-cv-key="SENTINEL-key" data-cv-item="SENTINEL-item">SENTINEL-button</button></section>
    <button data-cv-key="save" id="s">Save</button><p role="status" id="o"></p></main>
    <script>s.onclick=async()=>{const r=await fetch('/api/save?token=SENTINEL-query',{method:'POST',body:'SENTINEL-body'});await r.text();o.textContent='Saved';document.querySelector('main').dataset.cvState='saved';history.replaceState({},'','?session=SENTINEL-session#SENTINEL%20hash')}</script>`;
  const config = normalizeConfig({ name: 'x', apps: [{ name: 'A', id: 'a', baseUrl: 'http://localhost:49995', discover: { dir: '.' }, routes: ['/'], fixtures: [{ path: '/', contentType: 'text/html', body }, { path: '/api/save', method: 'POST', contentType: 'application/json', body: '{"id":"SENTINEL-response"}' }] }],
    capture: { mask: ['.private'] }, devices: { desktop: { viewport: { width: 900, height: 600 } } },
    flows: [{ name: 'Save', app: 'a', startPath: '/', observe: true, run: async ({ page, step }) => { await step('Open'); await page.locator('#e').fill('SENTINEL-typed'); await page.locator('[type=password]').fill('SENTINEL-password'); await page.locator('#s').click(); await page.getByText('Saved').waitFor(); await step('Saved'); } }] }, root);
  const { manifest } = await runFlows(config);
  assert.equal(manifest.flows[0].error, null);
  await capture(config, { observe: true });
  const project = openProject(config);
  await project.scan();
  addComment(config.review.dir, { flow: 'save', text: 'Look here', anchor: { run: manifest.flows[0].states.run, observation: 1, state: 'x', stateName: 'form', element: 'el_x', name: 'Save', identity: 'key', role: 'button' } });
  buildGallery(config);
  const review = loadReview(config.review.dir);
  const surfaces = { brief: taskBrief(review.comments[0], { config, manifest: loadManifest(config) }), markdown: renderMarkdown(review, loadManifest(config)) };
  for (const op of Object.keys(OPERATIONS)) for (const args of [{ journey: 'save' }, { journey: 'save', state: 'form', query: 'sentinel' }, { query: 'SENTINEL', target: 'src/app.js' }]) {
    // The question itself may be repeated back, so compare with the question removed.
    surfaces[`${op} ${Object.keys(args)}`] = JSON.stringify(await project.run(op, args)).replaceAll(`\\"${args.query}\\"`, '').replaceAll(JSON.stringify(args.query ?? '-'), '');
  }
  for (const dir of [config.outDir, config.review.dir]) for (const f of fs.readdirSync(dir, { recursive: true })) {
    const file = path.join(dir, f);
    if (fs.statSync(file).isFile() && !/mermaid/.test(f)) surfaces[f] = f + fs.readFileSync(file, 'latin1');
  }
  const leaks = Object.entries(surfaces).filter(([, text]) => /SENTINEL/i.test(text)).map(([name, text]) => `${name}: ${text.slice(Math.max(0, text.search(/SENTINEL/i) - 60), text.search(/SENTINEL/i) + 40)}`);
  assert.deepEqual(leaks, []);
  // The check can fail: the same words are found when nothing is covered.
  const open = { ...config, capture: { ...config.capture, mask: [] }, outDir: temp(t) };
  const again = await runFlows(open);
  assert.match(fs.readFileSync(path.join(open.outDir, again.manifest.flows[0].states.file), 'utf8'), /SENTINEL-name/);
});

test('reading a page grows with its size, not with the square of it', { skip, timeout: 60000 }, async (t) => {
  const browser = await launch({ browser: {} });
  t.after(() => browser.close());
  const cost = async (n) => {
    const page = await browser.newPage();
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<body><h1>B</h1><button>x</button><ul>${'<li>Row</li>'.repeat(n)}</ul>` }));
    await page.goto('http://localhost:49994/');
    await page.evaluate(() => { window.__cvEmit = () => {}; });
    await page.evaluate(pageObserver, { origins: ['http://localhost:49994'], masks: [], ignore: [], include: [], keys: ['data-cv-key'], itemKeys: ['data-cv-item'], markers: true, quiet: 60, maxWait: 250, maxNodes: 50000, maxObservations: 100 });
    const ms = await page.evaluate(() => Math.min(...Array.from({ length: 7 }, () => { window.__cv.look(); return window.__cv.cost(); })));
    await page.close();
    return ms;
  };
  await cost(500);
  const small = await cost(5000), large = await cost(20000);
  t.diagnostic(`5,000 nodes ${small.toFixed(1)} ms, 20,000 nodes ${large.toFixed(1)} ms`);
  assert.ok(large < Math.max(60, small * 9), `${small} → ${large}`);
});

test('a server scans a large project on another thread, can be cancelled, and gives the same index', async (t) => {
  const root = temp(t);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"big"}');
  for (let i = 0; i < 2100; i++) fs.writeFileSync(path.join(root, 'src', `f${i}.js`), `${i ? `import { v${i - 1} } from './f${i - 1}.js';` : ''}\nexport const v${i} = ${i};\n`);
  const direct = await openProject(null, { root }).scan({ write: false });
  const project = openProject(null, { root, background: true });
  const stages = new Set();
  const away = await project.scan({ onProgress: (p) => stages.add(p.stage) });
  assert.equal(away.index.snapshot, direct.index.snapshot);
  assert.ok(stages.has('link'));
  assert.equal(project.snapshot().snapshot, away.index.snapshot);
  const abort = new AbortController();
  const cancelled = project.scan({ fresh: true, signal: abort.signal, onProgress: () => abort.abort() });
  await assert.rejects(cancelled, (e) => e.code === 'CANCELLED');
  assert.equal(project.snapshot().snapshot, away.index.snapshot, 'the last good index stays');
  assert.equal((await project.run('impact', { target: 'src/f5.js' })).direct[0].path, 'src/f6.js');
});
