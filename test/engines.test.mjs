// The same records from other browsers, frameworks, running apps and native platforms.
// Firefox and WebKit run only where they are installed; otherwise the test is skipped and says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import playwright from 'playwright';
import { attachTo, launch } from '../src/capture/browser.mjs';
import { capture, loadManifest } from '../src/capture/capture.mjs';
import { observeLive, runFlows } from '../src/capture/flows.mjs';
import { importView, readNativeXml, readPortable } from '../src/capture/observe/import.mjs';
import { readRun } from '../src/capture/observe/recorder.mjs';
import { loadConfig, normalizeConfig } from '../src/config.mjs';
import { CAPABILITIES } from '../src/platform/capabilities.mjs';
import { openProject } from '../src/project/index.mjs';

const e2e = process.env.CLEARVIEW_E2E === '1';
const require = createRequire(import.meta.url);
const installed = (name) => { try { return fs.existsSync(playwright[name].executablePath()); } catch { return false; } };
const temp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-engine-')); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return d; };

for (const engine of ['chromium', 'firefox', 'webkit']) test(`${engine}: one address, all states, images, controls and history`, { skip: !e2e ? true : installed(engine) ? false : `${engine} is not installed`, timeout: 120000 }, async (t) => {
  const truth = JSON.parse(fs.readFileSync('examples/service-desk/expected-states.json', 'utf8'));
  const config = await loadConfig('examples/service-desk/clearview.config.mjs');
  config.outDir = temp(t); config.browser.engine = engine; config.capture.reducedMotion = 'reduce';
  config.flows.push({ name: 'History', app: 'desk', startPath: '/desk', observe: true, video: false, run: async ({ page, step }) => { await step('a'); await page.evaluate(() => history.pushState({}, '', '?tab=two')); await page.locator('[data-cv-key=begin]').click(); await step('b', { expect: [{ state: 'choices' }] }); await page.goBack(); await step('c'); } });
  const { manifest, failed } = await runFlows(config);
  assert.equal(failed, 0);
  for (const flow of manifest.flows.slice(0, 2)) {
    const run = readRun(config.outDir, flow.states.run);
    const last = run.observations.map((x) => run.states.find((s) => s.id === x.state).keys.at(-1));
    assert.deepEqual(last.filter((x, i) => x !== last[i - 1]), truth[flow.name].visits, flow.name);
    assert.ok(run.observations.filter((x) => x.image).length >= 4);
    assert.equal(run.sets[run.observations.find((x, i) => last[i] === 'choices').set].filter((e) => e.key === 'open').length, 3);
  }
  const urls = readRun(config.outDir, manifest.flows[2].states.run).observations.map((x) => x.url.split('/desk')[1]);
  assert.ok(urls.includes('?tab=two') && urls.at(-1) === '');
  const shots = await capture(config, { device: 'phone' });
  const shot = shots.manifest.screens[0].shots.phone;
  assert.ok(shot.file && shot.status === 200);
  if (engine !== 'chromium') assert.ok(shot.perf === null || shot.perf.lcp === null || Number.isFinite(shot.perf.lcp), 'a missing measurement stays missing');
});

test('a missing browser explains itself and leaves source questions working', async (t) => {
  await assert.rejects(launch({ browser: { engine: 'netscape' } }), /must be chromium, firefox or webkit/);
  const dir = temp(t);
  fs.writeFileSync(path.join(dir, 'a.js'), 'export const a = 1;');
  const p = openProject(normalizeConfig({ name: 'x', apps: [], browser: { engine: 'webkit' } }, dir));
  await p.scan();
  assert.ok((await p.run('find', { query: 'a' })).results.length);
});

const umd = (name, file) => fs.readFileSync(path.join(path.dirname(require.resolve(`${name}/package.json`)), file), 'utf8');
async function framework(t, libs, body, script, act) {
  const root = temp(t);
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  for (const f of ['Save.jsx', 'Panel.vue']) fs.writeFileSync(path.join(root, 'src', f), f.endsWith('vue') ? '<template><button>Save</button></template>' : 'export const Save = () => <button data-testid="save">Save</button>;\n');
  const config = normalizeConfig({ name: 'x', apps: [{ name: 'A', id: 'a', baseUrl: 'http://localhost:49990', discover: { dir: '.' }, fixtures: [{ path: '/', contentType: 'text/html', body: `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>T</title><body>${body}${libs.map((_, i) => `<script src="/lib${i}.js"></script>`).join('')}<script>const ROOT=${JSON.stringify(root.replaceAll('\\', '/'))};${script}</script></body></html>` }, ...libs.map((b, i) => ({ path: `/lib${i}.js`, contentType: 'text/javascript', body: b }))] }], flows: [{ name: 'F', app: 'a', startPath: '/', observe: true, video: false, run: act }] }, root);
  const { manifest } = await runFlows(config);
  assert.equal(manifest.flows[0].error, null);
  const p = openProject(config);
  await p.scan();
  return { run: readRun(config.outDir, manifest.flows[0].states.run), p };
}

test('React: hydration, a portal and the file named by the development build', { skip: !e2e, timeout: 60000 }, async (t) => {
  const { run, p } = await framework(t, [umd('react', 'umd/react.development.js'), umd('react-dom', 'umd/react-dom.development.js')], '<div id="r"><main><h1>Hello</h1><button data-testid="save">Save</button></main></div>',
    `const h=React.createElement;function Save({onClick}){return h('button',{'data-testid':'save',onClick,__source:{fileName:ROOT+'/src/Save.jsx',lineNumber:1}},'Save')}
     function App(){const [open,setOpen]=React.useState(false);return h('main',null,h('h1',null,'Hello'),h(Save,{onClick:()=>setOpen(true)}),open?ReactDOM.createPortal(h('div',{role:'dialog','aria-label':'Saved'},h('button',{onClick:()=>setOpen(false)},'Close')),document.body):null)}
     setTimeout(()=>ReactDOM.hydrateRoot(document.getElementById('r'),h(App)),150)`,
    async ({ page, step }) => { await page.waitForTimeout(400); await step('1'); await page.getByTestId('save').click(); await step('2'); await page.getByText('Close').click(); await step('3'); });
  assert.equal(run.states.length, 2, 'taking over server markup is not a new state');
  assert.deepEqual(run.states.map((s) => s.dialogs), [[], ['Saved']]);
  const save = run.sets[run.observations.at(-1).set].find((e) => e.key === 'save');
  const d = await p.run('elements', { journey: 'f', element: save.id });
  assert.deepEqual([d.definition.at, d.definition.how, d.definition.component], ['src/Save.jsx:1', 'React development build', undefined]);
});

test('Vue: teleport and the component file named by the development build', { skip: !e2e, timeout: 60000 }, async (t) => {
  const { run, p } = await framework(t, [umd('vue', 'dist/vue.global.js')], '<div id="r"></div>',
    `const Panel={__file:ROOT+'/src/Panel.vue',__name:'Panel',emits:['go'],template:'<button data-testid="save" @click="$emit(\\'go\\')">Save</button>'};
     Vue.createApp({components:{Panel},data:()=>({status:'form'}),template:'<main :data-cv-state="status"><h1>Hi</h1><Panel @go="status=\\'sent\\'"/><Teleport to="body"><div v-if="status===\\'sent\\'" role="dialog" aria-label="Sent"><button @click="status=\\'form\\'">OK</button></div></Teleport></main>'}).mount('#r')`,
    async ({ page, step }) => { await step('1', { expect: [{ state: 'form' }] }); await page.getByTestId('save').click(); await step('2', { expect: [{ state: 'sent' }] }); await page.getByText('OK').click(); await step('3'); });
  const name = run.observations.map((x) => run.states.find((s) => s.id === x.state).keys[0]);
  assert.deepEqual(name.filter((x, i) => x !== name[i - 1]), ['form', 'sent', 'form']);
  const save = run.sets[run.observations[0].set].find((e) => e.key === 'save');
  const d = await p.run('elements', { journey: 'f', element: save.id });
  assert.deepEqual([d.definition.at, d.definition.component], ['src/Panel.vue', 'Panel']);
});

test('watching a running window: two windows, a reload, and nothing is pressed', { skip: !e2e, timeout: 60000 }, async (t) => {
  await assert.rejects(attachTo('http://example.test:9222'), /only to an address on this computer/);
  const port = await new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-profile-'));
  const host = await playwright.chromium.launchPersistentContext(profile, { args: [`--remote-debugging-port=${port}`] });
  t.after(async () => { await host.close(); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const page = host.pages()[0];
  await host.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<main id="m" data-cv-state="idle"><h1>Desk</h1><button id="b" onclick="m.dataset.cvState=\'busy\'">Go</button></main>' }));
  await page.goto('http://localhost:49991/');
  const config = normalizeConfig({ name: 'x', apps: [{ name: 'A', id: 'a', baseUrl: 'http://localhost:49991' }] }, temp(t));
  const abort = new AbortController();
  const watching = observeLive(config, { connect: `http://127.0.0.1:${port}`, name: 'Tryout', signal: abort.signal, seconds: 30 });
  await page.waitForFunction(() => window.__cv);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#m').getAttribute('data-cv-state'), 'idle', 'observation did not press anything');
  await page.locator('#b').click();
  await page.waitForTimeout(300);
  await page.reload();
  const second = await host.newPage();
  await second.goto('http://localhost:49991/');
  await second.waitForTimeout(500);
  abort.abort();
  const flow = await watching;
  const run = readRun(config.outDir, flow.states.run);
  const names = run.observations.filter((x) => x.context === 'main').map((x) => run.states.find((s) => s.id === x.state).name);
  assert.deepEqual(names.filter((x, i) => x !== names[i - 1]), ['idle', 'busy', 'idle']);
  assert.equal(run.contexts.length, 2);
  assert.ok(!page.isClosed(), 'the app keeps running');
});

test('native screens import as records, without field contents, and are never called live', async (t) => {
  const config = normalizeConfig({ name: 'x', apps: [] }, temp(t));
  for (const file of ['android.xml', 'ios.xml', 'windows.json', 'macos.json', 'linux.json']) {
    const r = importView(config, path.join('test/fixtures/views', file), { scale: file === 'android.xml' ? 3 : 1 });
    const run = readRun(config.outDir, r.run);
    const list = run.sets[run.observations[0].set], button = list.find((e) => e.role === 'button');
    assert.equal(button.flags.disabled, true, file);
    assert.equal(button.identity, 'key');
    assert.equal(run.mode, 'imported');
    if (file === 'android.xml') { assert.deepEqual(button.box, [20, 1900 / 3, 320, 140 / 3]); assert.equal(run.observations[0].view.width, 360); assert.ok(run.observations[0].boundaries.some((b) => b.kind === 'webview')); assert.equal(list.find((e) => e.key === 'note').name, 'Add a note'); }
    if (file.endsWith('json')) { assert.equal(run.states.length, 2); assert.equal(run.transitions[0].trigger, 'background'); }
  }
  const saved = fs.readdirSync(path.join(config.outDir, 'states')).map((f) => fs.readFileSync(path.join(config.outDir, 'states', f), 'utf8')).join() + JSON.stringify(loadManifest(config));
  assert.ok(!saved.includes('SENTINEL'));
  const p = openProject(config);
  const d = await p.run('states', { journey: 'import-settings-on-macos' });
  assert.ok(d.unknown.some((u) => /imported from macos/.test(u)));
  assert.ok((await p.run('compare', { journey: 'import-settings-on-macos' })).error);
  for (const [bad, why] of [[{ format: 'x' }, /not a Clear View screen/], [{ format: 'clearview-view', version: 1, nodes: [], viewport: {} }, /viewport/], [{ format: 'clearview-view', version: 1, viewport: { width: 1, height: 1 }, nodes: [{ box: [0, 0] }] }, /needs box/]]) assert.throws(() => readPortable(bad), why);
  assert.throws(() => readNativeXml('<!DOCTYPE x><hierarchy/>'), /DOCTYPE/);
  const doc = JSON.parse(fs.readFileSync('test/fixtures/views/linux.json', 'utf8')); doc.views[0].image = '../../../logo.png';
  const f = path.join(temp(t), 'v.json'); fs.writeFileSync(f, JSON.stringify(doc));
  assert.throws(() => importView(config, f), /same folder/);
});

test('every verified capability names its evidence, and gaps name their limit', () => {
  const docs = fs.readFileSync('docs/compatibility.md', 'utf8');
  for (const c of CAPABILITIES) {
    assert.ok(c.evidence, c.surface);
    if ([c.source, c.recorded, c.semantic, c.live, c.replay].includes('implemented')) assert.ok(c.limits, c.surface);
    assert.ok(docs.includes(c.surface), `docs/compatibility.md should list ${c.surface}`);
  }
});
