// One address, many states: observation, identity, geometry, privacy and limits, against hand-written expectations.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from '../src/capture/browser.mjs';
import { capture, loadManifest } from '../src/capture/capture.mjs';
import { runFlows } from '../src/capture/flows.mjs';
import { createRecorder, identify, observeOptions, readRun, transitions } from '../src/capture/observe/recorder.mjs';
import { loadConfig, normalizeConfig } from '../src/config.mjs';

const skip = process.env.CLEARVIEW_E2E !== '1';
const roots = [];
let browser;
before(async () => { if (!skip) browser = await launch({ browser: {} }); });
after(async () => { await browser?.close(); for (const d of roots) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-states-')); roots.push(d); return d; };
const shared = () => new Proxy(browser, { get: (t, k) => (k === 'close' ? async () => {} : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
const html = (body, script = '') => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>T</title><style>body{margin:0;font:16px sans-serif}</style><body>${body}<script>${script}</script></body></html>`;

/** Observe a small page. `act` drives it; the result is the saved run with states by name. */
async function observe(body, script, act = async () => {}, { observe: options = {}, mask, fixtures = [], device } = {}) {
  const config = normalizeConfig({ name: 'x', apps: [{ name: 'A', id: 'a', baseUrl: 'http://localhost:49998', fixtures: [{ path: '/', contentType: 'text/html', body: html(body, script) }, ...fixtures] }], capture: mask ? { mask } : {}, devices: { desktop: device ?? { viewport: { width: 800, height: 600 } } },
    flows: [{ name: 'F', app: 'a', startPath: '/', video: false, observe: options, run: act }] }, temp());
  const { manifest } = await runFlows(config, { browser: shared() });
  const flow = manifest.flows[0];
  assert.equal(flow.error, null);
  const run = readRun(config.outDir, flow.states.run);
  const name = Object.fromEntries(run.states.map((s) => [s.id, s.name]));
  return { run, flow, config, names: run.observations.map((x) => name[x.state]), at: (n) => run.sets[run.observations[n - 1].set], last: () => run.sets[run.observations.at(-1).set], find: (n, pred) => run.sets[run.observations[n - 1].set].find(pred) };
}
const collapse = (list) => list.filter((x, i) => x !== list[i - 1]);

test('derived dialog and icon labels respect masked descendants', { skip }, async () => {
  const r = await observe('<div role="dialog"><h2 class="private">Synthetic Violet</h2><button>Next<svg><title class="private">Synthetic Amber</title></svg></button></div>', '', undefined, { mask: ['.private'], observe: { images: false } });
  assert.doesNotMatch(JSON.stringify(r.run), /Synthetic Violet|Synthetic Amber/i);
  assert.ok(r.last().some((e) => e.name === 'Next'));
});

test('state checks stay live when no more observations can be saved', { skip }, async () => {
  const r = await observe('<main data-cv-state="waiting">Ready</main>', '', async ({ page, step }) => {
    await step('First');
    await page.locator('main').evaluate((el) => { el.dataset.cvState = 'finished'; });
    await step('Second', { expect: [{ state: 'waiting', withinMs: 150 }, { state: 'finished', withinMs: 150 }] });
  }, { observe: { maxObservations: 1, images: false } });
  assert.deepEqual(r.flow.steps[1].checks.map((c) => c.outcome), ['failed', 'passed']);
  assert.equal(r.flow.steps[1].observation, undefined);
  assert.equal(r.run.observations.length, 1);
});

test('a label-only edit updates a keyed icon without a forced checkpoint', { skip }, async () => {
  const r = await observe('<button data-cv-key="action" aria-label="Start"></button>', '', async ({ page, step }) => {
    await step('Initial');
    await page.locator('button').evaluate((el) => el.setAttribute('aria-label', 'Finish'));
    await step('Renamed');
  }, { observe: { images: false } });
  const button = (n) => r.find(n, (e) => e.key === 'action');
  assert.equal(button(1).name, 'Start');
  assert.equal(r.last().find((e) => e.id === button(1).id).name, 'Finish');
});

test('state checks remain live after the element data budget is exhausted', { skip }, async () => {
  const buttons = Array.from({ length: 600 }, (_, n) => `<button>Choice ${n}</button>`).join('');
  const r = await observe(`<main data-cv-state="waiting">${buttons}</main>`, '', async ({ page, step }) => {
    await step('First');
    await page.locator('main').evaluate((el) => { el.dataset.cvState = 'finished'; });
    await step('Second', { expect: [{ state: 'finished', withinMs: 250 }] });
  }, { observe: { maxBytes: 100000, images: false } });
  assert.ok(r.run.limits.omitted > 0);
  assert.equal(r.flow.steps[1].checks[0].outcome, 'passed');
  assert.equal(r.flow.steps[1].observation, undefined);
});

test('identical embedded controls keep distinct action paths across frames and reloads', { skip }, async () => {
  const r = await observe('<iframe src="/inner"></iframe><iframe src="/inner"></iframe>', '', async ({ page, step }) => {
    const frame = page.frameLocator('iframe').nth(1);
    await frame.getByRole('button').waitFor();
    await step('Initial');
    await frame.getByRole('button').click();
    await step('Clicked');
    await page.frames()[2].goto('http://localhost:49998/inner');
    await frame.getByRole('button').click();
    await step('Again');
  }, { observe: { images: false }, fixtures: [{ path: '/inner', contentType: 'text/html', body: html('<button onclick="this.disabled=true">Continue</button>') }] });
  const buttons = r.at(r.flow.steps[0].observation).filter((e) => e.name === 'Continue');
  assert.equal(buttons.length, 2);
  assert.notEqual(buttons[0].uid, buttons[1].uid);
  assert.ok(buttons.every((button) => /^[\w:]{1,60}$/.test(button.uid)), 'instance IDs can anchor notes');
  const clicks = r.run.actions.filter((a) => a.type === 'click');
  assert.equal(clicks.length, 2);
  assert.notEqual(clicks[0].id, clicks[1].id);
  assert.notEqual(clicks[0].path[0], clicks[1].path[0]);
  assert.ok(r.at(r.flow.steps[1].observation).some((e) => e.uid === clicks[0].path[0] && e.flags.disabled));
  assert.ok(clicks.every((a) => !a.id.includes('http')));
});

test('the service desk shows every declared state at one address, and keeps both visits', { skip, timeout: 60000 }, async () => {
  const truth = JSON.parse(fs.readFileSync('examples/service-desk/expected-states.json', 'utf8'));
  const config = await loadConfig('examples/service-desk/clearview.config.mjs');
  config.outDir = temp();
  const { manifest, failed } = await runFlows(config, { browser: shared() });
  assert.equal(failed, 0, 'every state expectation held');
  for (const flow of manifest.flows) {
    const run = readRun(config.outDir, flow.states.run);
    const last = Object.fromEntries(run.states.map((s) => [s.id, s.keys.at(-1)]));
    const want = truth[flow.name];
    assert.deepEqual(collapse(run.observations.map((x) => last[x.state])), want.visits, flow.name);
    assert.equal(new Set(run.states.map((s) => s.logical)).size, want.distinct);
    assert.equal(new Set(run.observations.map((x) => x.url)).size, 1, 'the address never changed');
    assert.ok(!run.states.some((s) => truth.Unreachable.never.some((k) => s.keys.includes(k))));
    assert.ok(run.observations.every((x) => x.image || x.imageNote), 'a missing image is explained');
    assert.ok(run.observations.length <= want.visits.length + 3, 'the countdown does not flood the run');
    for (const x of run.observations.filter((o) => o.image)) assert.ok(fs.existsSync(path.join(config.outDir, x.image)));
  }
  const retry = readRun(config.outDir, manifest.flows[1].states.run);
  const button = (n) => retry.sets[retry.observations.find((x) => retry.states.find((s) => s.id === x.state).keys.includes(n)).set].find((e) => e.key === 'send');
  assert.equal(button('failed').name, 'Continue');
  assert.notEqual(button('failed').id, button('confirm').id, 'the same key in a dialog is a different control');
});

test('same status, different permission: different screens', { skip, timeout: 60000 }, async () => {
  const config = await loadConfig('examples/service-desk/clearview.config.mjs');
  config.outDir = temp();
  config.flows = [{ ...config.flows[0], run: async ({ page, step }) => { await page.locator('[data-cv-key=begin]').click(); await step('Topics', { expect: [{ state: 'choices' }] }); } }];
  const a = await runFlows(config, { browser: shared() });
  const b = await runFlows(config, { browser: shared(), scenario: 'ineligible' });
  const at = (flow) => { const r = readRun(config.outDir, flow.states.run); return r.states.find((s) => s.keys.includes('choices')); };
  const [one, two] = [at(a.manifest.flows[0]), at(b.manifest.flows.find((f) => f.scenario))];
  assert.equal(one.logical, two.logical);
  assert.notEqual(one.id, two.id);
});

test('panes, stacked dialogs and focus', { skip, timeout: 60000 }, async () => {
  const r = await observe(`<main aria-label="Work"><section aria-label="Left"><button id="l">Left one</button></section><section aria-label="Right"><button id="show">Open</button></section></main><dialog id="first" aria-label="First"><button id="more">More</button></dialog><dialog id="second" aria-label="Second"><button id="done">Close second</button></dialog>`,
    `show.onclick=()=>first.showModal();more.onclick=()=>second.showModal();done.onclick=()=>second.close();l.onclick=()=>{l.textContent='Left two'}`,
    async ({ page, step }) => { for (const id of ['l', 'show', 'more', 'done']) { await step(id); await page.locator('#' + id).click(); } await step('end'); });
  assert.deepEqual(r.run.observations.map((x) => r.run.states.find((s) => s.id === x.state).dialogs), [[], [], ['First'], ['First', 'Second'], ['First']]);
  assert.deepEqual(r.run.observations[1].changed, ['left']);
  assert.deepEqual(r.run.observations[3].changed, ['dialog:second']);
  assert.equal(r.run.observations[4].state, r.run.observations[2].state, 'closing the top dialog restores the one below');
  assert.equal(r.find(5, (e) => e.flags.focused)?.name, 'More');
  assert.equal(r.find(4, (e) => e.name === 'More').flags.obscured, true);
});

test('noise stays out, completion stays in, and ignored regions can be chosen', { skip, timeout: 60000 }, async () => {
  const noisy = `<main><h1>Upload</h1><p role="status" id="s">0% done</p><progress id="p" max="100" value="0"></progress><canvas id="c" width="40" height="40"></canvas><aside aria-label="Ads"><button id="ad">Offer 1</button></aside></main>`;
  const script = `let n=0;const t=setInterval(()=>{n++;s.textContent=n*5+'% done';p.value=n*5;p.setAttribute('aria-valuenow',n*5);p.setAttribute('aria-valuemax',100);c.getContext('2d').fillRect(n,0,1,40);ad.textContent=['Shoes','Hats','Bags'][n%3];if(n>=20){clearInterval(t);s.textContent='Complete'}},25)`;
  const r = await observe(noisy, script, async ({ page, step }) => { await page.getByText('Complete').waitFor(); await step('done'); }, { observe: { ignore: ['aside'] } });
  assert.ok(r.run.observations.length <= 3, `${r.run.observations.length} observations`);
  assert.ok(r.last().some((e) => e.role === 'status' && e.name === 'Complete'));
  assert.ok(!r.last().some((e) => e.key === 'ad'));
  assert.ok(r.run.observations.at(-1).boundaries.some((b) => b.kind === 'canvas'));
});

test('a short-lived declared state is kept without borrowing a later image', { skip, timeout: 60000 }, async () => {
  const r = await observe('<main data-cv-state="a" id="m"><h1>A</h1></main><button id="go">Go</button>', `go.onclick=()=>{m.dataset.cvState='flash';m.innerHTML='<h1>Flash</h1>';setTimeout(()=>{m.dataset.cvState='b';m.innerHTML='<h1>B</h1>'},15)}`, async ({ page, step }) => { await step('a'); await page.locator('#go').click(); await step('b', { expect: [{ state: 'b' }] }); await step('not a', { expect: [{ state: 'a', withinMs: 100 }] }).then((s) => assert.match(s.checks[0].detail, /appeared earlier/)); });
  assert.deepEqual(collapse(r.names), ['a', 'flash', 'b']);
  const flash = r.run.observations.find((x, i) => r.names[i] === 'flash');
  assert.ok(flash.image === null && /passed before|changed while/.test(flash.imageNote));
  const step = r.run.transitions.find((x) => x.to === flash.n);
  assert.deepEqual([step.trigger, step.basis], ['action', 'direct']);
  assert.equal(r.run.transitions.find((x) => x.from === flash.n).basis, 'order', 'a timer change is not blamed on the click');
});

test('identity: reordered rows keep theirs, twins stay unresolved, labels may change', { skip, timeout: 60000 }, async () => {
  const row = (id) => `<li data-cv-item="${id}"><button data-cv-key="remove">Remove</button></li>`;
  const r = await observe(`<main><ul id="k">${['a', 'b', 'c'].map(row).join('')}</ul><div id="u"><button>Edit</button><button>Edit</button></div><button data-cv-key="retry" id="r">Retry</button><button id="b1" data-cv-item="sam@example.test">Row</button></main>`,
    `r.onclick=()=>{k.append(k.firstElementChild);u.append(u.firstElementChild);r.textContent='Working';r.setAttribute('aria-busy','true');r.disabled=true}`, async ({ page, step }) => { await step('1'); await page.locator('#r').click(); await step('2'); });
  const [first, last] = [r.at(1), r.last()];
  const pick = (list, item) => list.find((e) => e.item === item && e.key === 'remove');
  for (const item of ['a', 'b', 'c']) assert.equal(pick(first, item).id, pick(last, item).id);
  assert.ok(pick(last, 'a').box[1] > pick(first, 'a').box[1], 'row a moved, its identity did not');
  assert.equal(new Set(['a', 'b', 'c'].map((i) => pick(first, i).id)).size, 3);
  const twins = first.filter((e) => e.name === 'Edit');
  assert.deepEqual(twins.map((e) => [e.identity, e.twins]), [['instance', 2], ['instance', 2]]);
  const retry = (list) => list.find((e) => e.key === 'retry');
  assert.equal(retry(first).id, retry(last).id);
  assert.deepEqual([retry(last).name, retry(last).flags.disabled, retry(last).flags.busy], ['Working', true, true]);
  assert.ok(!JSON.stringify(r.run).includes('sam@example'), 'a personal row key is dropped');
});

test('geometry: scroll, clipping, frames, shadow roots, icons and layers', { skip, timeout: 60000 }, async () => {
  const r = await observe(`<main style="height:1500px"><button id="far" style="position:absolute;top:900px;left:50px;width:100px;height:40px">Far</button><div style="position:absolute;top:700px;left:300px;width:100px;height:60px;overflow:hidden"><button style="width:200px;height:40px" id="wide">Wide</button></div><button style="position:fixed;right:0;bottom:0;width:80px;height:30px" id="fix">Fixed</button><iframe id="f" title="Inner" style="position:absolute;top:600px;left:20px;width:200px;height:80px;border:0" srcdoc=""></iframe><x-box id="x"></x-box><x-shut id="y"></x-shut><button aria-label="Delete" id="del" style="position:absolute;top:800px;left:500px"><svg width="20" height="20"><path d="M0 0h20"/></svg></button></main>`,
    `customElements.define('x-box',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'open'}).innerHTML='<button>Inside</button>'}});customElements.define('x-shut',class extends HTMLElement{constructor(){super();this.attachShadow({mode:'closed'}).innerHTML='<button>Secret</button>'}});f.src='/inner';f.removeAttribute('srcdoc');scrollTo(0,500)`,
    async ({ page, step }) => { await page.frameLocator('#f').getByRole('button').waitFor(); await step('s'); }, { fixtures: [{ path: '/inner', contentType: 'text/html', body: html('<button style="position:absolute;top:10px;left:15px">In frame</button>') }] });
  const el = (pred) => r.last().find(pred), last = r.run.observations.at(-1);
  assert.deepEqual(el((e) => e.key === 'far' || e.name === 'Far').box, [50, 900, 100, 40], 'document coordinates, not screen ones');
  assert.deepEqual(el((e) => e.name === 'Wide').clip, [300, 700, 100, 40]);
  assert.equal(el((e) => e.name === 'Fixed').layer, 'fixed');
  assert.equal(last.imageBox?.y ?? last.view.scrollY, 500);
  const framed = el((e) => e.name === 'In frame');
  assert.equal(framed.frame, 1);
  assert.deepEqual([last.frames[0].x, last.frames[0].y], [20, 100], 'the frame’s place on the image');
  assert.equal(el((e) => e.name === 'Inside').shadow, 1);
  assert.ok(!r.last().some((e) => e.name === 'Secret'));
  assert.ok(last.boundaries.some((b) => b.kind === 'closed-component'));
  const icon = el((e) => e.role === 'graphic'), del = el((e) => e.name === 'Delete');
  assert.equal(icon.part, del.uid, 'the icon belongs to its button');
});

test('covered text, typed values and other sites are never read', { skip, timeout: 60000 }, async () => {
  const r = await observe('<main><h1>Form</h1><label for="n">Name</label><input id="n" value="SENTINEL-value"><textarea aria-label="Notes"></textarea><div class="private"><h2>SENTINEL-name</h2><button>SENTINEL-button</button></div><p contenteditable aria-label="Free text">SENTINEL-edit</p><iframe src="http://other.localhost:49998/" title="Other"></iframe></main>', '',
    async ({ page, step }) => { await page.locator('textarea').fill('SENTINEL-typed'); await page.keyboard.type('SENTINEL-keys'); await step('1'); }, { mask: ['.private'] });
  const text = fs.readdirSync(path.join(r.config.outDir, 'states')).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(r.config.outDir, 'states', f), 'utf8')).join();
  assert.ok(!text.includes('SENTINEL') && !fs.readFileSync(path.join(r.config.outDir, 'manifest.json'), 'utf8').includes('SENTINEL'));
  const covered = r.last().filter((e) => e.covered);
  assert.ok(covered.length >= 2 && covered.every((e) => e.name === '' && e.box), 'covered controls keep their place, not their text');
  assert.ok(r.run.observations.at(-1).boundaries.some((b) => b.kind === 'frame'));
});

test('addresses: meaningful variants separate, tracking values do not', { skip, timeout: 60000 }, async () => {
  const r = await observe('<main><h1>Tabs</h1></main>', '', async ({ page, step }) => {
    for (const u of ['?tab=one', '?tab=two', '?tab=two&utm_source=x&gclid=1', '?tab=two&token=SENTINEL123', '#panel-a']) { await page.evaluate((x) => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, u); await step('tab'); }
  });
  assert.equal(new Set(r.run.states.map((s) => s.id)).size, r.run.states.length);
  const urls = r.run.observations.map((x) => x.url.replace(/^.*49998/, ''));
  assert.ok(urls.includes('/?tab=one') && urls.includes('/?tab=two') && urls.some((u) => u.endsWith('#panel-a')));
  assert.equal(urls.filter((u) => u.includes('utm_')).length, 0, 'a tracking value alone is not a new observation');
  assert.ok(!JSON.stringify(r.run).includes('SENTINEL'));
});

test('a second window has its own timeline', { skip, timeout: 60000 }, async () => {
  const r = await observe('<main><h1>One</h1><button id="w">Open</button></main>', "w.onclick=()=>open('/two')", async ({ page, step, context }) => { const opened = context.waitForEvent('page'); await page.locator('#w').click(); const p = await opened; await p.locator('#x').click(); await step('second', { page: p }); await step('first'); }, { fixtures: [{ path: '/two', contentType: 'text/html', body: html('<main><h1>Two</h1><button id="x">Press</button></main>', "x.onclick=()=>{x.textContent='Pressed'}") }] });
  assert.deepEqual(r.run.contexts, ['main', 'window-2']);
  assert.ok(r.run.transitions.every((t) => r.run.observations[t.from - 1].context === r.run.observations[t.to - 1].context));
});

test('limits are reported, never hidden', { skip, timeout: 60000 }, async () => {
  const r = await observe('<main id="m" data-cv-state="s0"><h1>0</h1></main>', "let n=0;const t=setInterval(()=>{m.dataset.cvState='s'+(++n);if(n>=30)clearInterval(t)},40)", async ({ page, step }) => { await page.locator('[data-cv-state=s30]').waitFor(); await step('end', { settleMs: 0 }); }, { observe: { maxObservations: 5, maxImages: 1 } });
  assert.equal(r.run.observations.length, 5);
  assert.ok(r.run.limits.omitted > 0 && r.run.limits.complete === false && r.flow.states.complete === false);
  assert.throws(() => observeOptions({ keys: 'x' }), /list of text/);
  assert.throws(() => observeOptions('yes'), /true or an object/);
});

test('waiting ends at the deadline and says what was missing', { skip, timeout: 60000 }, async () => {
  const started = Date.now();
  const r = await observe('<main><h1 id="h">0</h1></main>', "const w=['Red','Green','Blue','Amber'];let n=0;setInterval(()=>{h.textContent=w[n++%4]},30)", async ({ step }) => { await step('busy', { readyMs: 600 }); await step('marker', { ready: '#never', readyMs: 300 }); });
  assert.ok(Date.now() - started < 8000);
  assert.deepEqual(r.flow.steps.map((s) => s.unsettled), ['The page kept changing until the deadline.', 'The ready marker did not appear in time.']);
});

test('screens can be observed too, and older captures still open', { skip, timeout: 60000 }, async () => {
  const config = await loadConfig('examples/service-desk/clearview.config.mjs');
  config.outDir = temp();
  await capture(config, { observe: true, device: 'desktop' });
  const shot = loadManifest(config).screens[0].shots.desktop;
  assert.equal(readRun(config.outDir, shot.states.run).states[0].name, 'start');
  await capture(config, { device: 'desktop' });
  assert.equal(loadManifest(config).screens[0].shots.desktop.states, undefined);
  assert.equal(readRun(config.outDir, '../../etc/passwd'), null);
});

test('transitions: order is not cause, and unanswered clicks are kept', () => {
  const o = (n, at, extra = {}) => ({ n, at, context: 'main', url: '/', reason: 'page changed', cause: null, ...extra });
  const requests = [{ atMs: 5, durationMs: 100 }, { atMs: 200, durationMs: 10 }];
  const list = transitions([o(1, 0), o(2, 110), o(3, 215, { cause: { action: 'a', link: 'followed' } })], [{ id: 'a', context: 'main', type: 'click', at: 120, seen: true }, { id: 'b', context: 'main', type: 'click', at: 400, seen: false }], requests);
  assert.deepEqual(list.map((t) => [t.from, t.to, t.trigger, t.basis, t.requests, !!t.unchanged]), [[1, 2, 'background', 'order', [0], false], [2, 3, 'action', 'order', [1], false], [3, 3, 'action', 'direct', [], true]]);
  const twins = identify([{ uid: '1', region: 'm', role: 'button', name: 'A' }, { uid: '2', region: 'm', role: 'button', name: 'A' }, { uid: '3', region: 'm', role: 'button', name: 'B' }], 'app', 'run');
  assert.deepEqual(twins.map((e) => e.identity), ['instance', 'instance', 'name']);
  assert.ok(createRecorder);
});

// ---------- questions ----------
import { openProject } from '../src/project/index.mjs';
import { mcpTools } from '../src/agents/mcp.mjs';
import { createServer } from '../src/review/server.mjs';
import { compareElements, diagnose, phaseOf, sourceFor } from '../src/project/states.mjs';
import { spawnSync } from 'node:child_process';

test('which Continue failed after the retry: one answer from every interface', { skip, timeout: 90000 }, async (t) => {
  const root = temp();
  fs.cpSync('examples/service-desk', root, { recursive: true, filter: (f) => !/\.clearview$|clearview-review$/.test(f) });
  const file = path.join(root, 'clearview.config.mjs');
  const config = await loadConfig(file);
  await runFlows(config, { browser: shared(), only: 'Fail and retry', scenario: 'busy' });
  const project = openProject(config);
  await project.scan();
  const ask = { journey: 'fail-and-retry--busy', query: 'continue', budget: 1500 };
  const d = await project.run('diagnose', ask);
  assert.deepEqual([d.state.name, d.phase, d.control.name, d.control.pressedIn, d.control.region], ['failed', 'response', 'Continue', 'failed', 'desk'], 'the one on the error page, not the form or the dialog');
  assert.match(d.evidence, /\/api\/requests\/retry answered 503/);
  assert.match(d.control.sourceCandidates[0].at, /^app\/main\.js:46$/);
  assert.equal(d.control.source, null, 'a matching key is a candidate, not a fact');
  assert.equal(d.reproduce.steps.at(-1).do, 'Click Continue');
  const server = createServer(config);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const http = await (await fetch(`http://127.0.0.1:${server.address().port}/api/project/diagnose?${new URLSearchParams(ask)}`)).json();
  const mcp = JSON.parse((await mcpTools(config).clearview_project.run({ op: 'diagnose', ...ask })).content[0].text);
  const cli = JSON.parse(spawnSync(process.execPath, [path.resolve('bin/clearview.mjs'), 'project', 'diagnose', ask.journey, '--query', 'continue', '--budget', '1500', '--json', '-c', file], { encoding: 'utf8' }).stdout);
  const plain = JSON.parse(JSON.stringify(d));
  for (const [name, other] of Object.entries({ http, mcp, cli })) assert.deepEqual(other, plain, name);
  assert.ok(Math.ceil(Buffer.byteLength(JSON.stringify(mcp)) / 4) <= 1500);
  // Source, search and coverage around the same run.
  const seen = await project.run('states', { journey: ask.journey });
  assert.deepEqual(seen.coverage.notSeen, ['countdown', 'done', 'supervisor']);
  assert.ok(seen.coverage.candidatesNotSeen.includes('supervisor') && !JSON.stringify(seen.observations).includes('supervisor'));
  const never = await project.run('states', { journey: ask.journey, state: 'supervisor' });
  assert.match(never.error.message, /exists in source but was never seen/);
  const open = (await project.run('elements', { journey: ask.journey, state: 'choices', query: 'printer' })).elements[0];
  const detail = await project.run('elements', { journey: ask.journey, state: 'choices', element: open.id });
  assert.deepEqual([detail.definition.at, detail.definition.how], ['app/main.js:31', 'named by the page']);
  const icon = (await project.run('elements', { journey: ask.journey, state: 'choices', all: true })).elements.find((e) => e.role === 'graphic');
  assert.match((await project.run('elements', { journey: ask.journey, state: 'choices', element: icon.id })).answer, /part of "Open Printer"/);
  const off = (await project.run('elements', { journey: ask.journey, state: 'details', query: 'continue' })).elements[0];
  assert.match((await project.run('elements', { journey: ask.journey, state: 'details', element: off.id })).answer, /disabled\. In this recording it became enabled when Share this with the desk team was checked/);
  assert.ok((await project.run('find', { query: 'failed', kind: ['state'] })).results.length);
  for (const op of ['elements', 'transitions', 'states']) {
    const names = []; let cursor;
    do { const a = await project.run(op, { journey: ask.journey, budget: 420, cursor }); assert.ok(!a.error, JSON.stringify(a.error)); names.push(...(a.elements ?? a.transitions ?? a.observations)); cursor = a.nextCursor; } while (cursor);
    const whole = await project.run(op, { journey: ask.journey, limit: 200 });
    assert.deepEqual(names, whole.elements ?? whole.transitions ?? whole.observations, op);
  }
});

test('a page failure after a good response is not blamed on the service', { skip, timeout: 60000 }, async () => {
  const r = await observe('<main id="m" data-cv-state="list"><h1>Orders</h1><button data-cv-key="load" id="l">Load</button></main>', `l.onclick=async()=>{const d=await(await fetch('/api/orders')).json();m.dataset.cvState='broken';m.innerHTML='<h1>Orders</h1><p role="alert">Something broke on this page</p>';d.missing.length}`, async ({ page, step }) => { await step('list'); await page.locator('#l').click(); await step('loaded', { expect: [{ state: 'ready', withinMs: 300 }] }); }, { fixtures: [{ path: '/api/orders', json: {} }] });
  const d = diagnose(r.run);
  assert.equal(d.phase, 'rendering');
  assert.match(d.evidence, /answered 200/);
  const quiet = await observe('<main data-cv-state="a"><h1>A</h1><button data-cv-key="go">Go</button></main>', '', async ({ page, step }) => { await step('a'); await page.locator('button').click(); await step('b', { expect: [{ state: 'b', withinMs: 200 }] }); });
  const none = diagnose(quiet.run);
  assert.ok(quiet.run.transitions.some((x) => x.unchanged), 'a click with no effect is recorded');
  assert.ok(none.found && none.control.name === 'Go');
});

test('source claims need a real file; comparisons say when runs are not alike', async () => {
  const index = { files: [{ path: 'src/Button.tsx', category: 'source' }, { path: 'src/Other.tsx', category: 'source' }], symbols: [], states: [], ui: [{ a: 'data-testid', v: 'save', path: 'src/Other.tsx', l: 4, d: 'Other' }] };
  const e = { role: 'button', name: 'Save', key: 'save', keyFrom: 'data-testid', from: 'text', flags: {} };
  assert.equal(sourceFor(index, { ...e, src: { at: 'C:/work/app/src/Button.tsx:12', by: 'react' } }, 'C:/work/app').verified.at, 'src/Button.tsx:12');
  assert.equal(sourceFor(index, { ...e, src: { at: '/etc/passwd:1', by: 'attribute' } }, '/work').verified, null);
  assert.deepEqual(sourceFor(index, e).candidates.map((c) => c.at), ['src/Other.tsx:4']);
  const el = (id, extra) => ({ id, uid: id, role: 'button', name: id, region: 'm', identity: 'name', box: [0, 0, 1, 1], flags: {}, ...extra });
  const diff = compareElements([el('a'), el('b'), el('x', { identity: 'instance' })], [el('b', { flags: { disabled: true }, box: [50, 0, 1, 1] }), el('c')], { sameRun: false });
  assert.deepEqual([diff.added.map((x) => x.id), diff.removed.map((x) => x.id), diff.changed[0].what, diff.moved, diff.unresolved], [['c'], ['a'], ['disabled'], 1, 1]);
  assert.equal(phaseOf({ requests: [] }, { requests: [] }).phase, 'before-request');
  const project = openProject(normalizeConfig({ name: 'old', apps: [] }, temp()));
  fs.mkdirSync(project.ctx.outDir, { recursive: true });
  fs.writeFileSync(path.join(project.ctx.outDir, 'manifest.json'), JSON.stringify({ screens: [], flows: [{ id: 'f', name: 'F', steps: [] }] }));
  const old = await project.run('states', { journey: 'F' });
  assert.deepEqual([old.error.code, /--observe/.test(old.error.command)], ['no-state-detail', true]);
});

test('two runs of one journey are compared by state', { skip, timeout: 90000 }, async () => {
  const config = await loadConfig('examples/service-desk/clearview.config.mjs');
  config.outDir = temp();
  await runFlows(config, { browser: shared(), only: 'Choose and cancel' });
  const project = openProject({ ...config, root: path.resolve('examples/service-desk') });
  assert.equal((await project.run('compare', { journey: 'Choose and cancel' })).error.code, 'no-earlier-run');
  const main = config.apps[0].fixtures.find((f) => f.path === '/app/main.js');
  main.body = main.body.replace("}, 'Cancel')", "}, 'Not now')").replace("el('button', { 'data-cv-key': 'back', onclick: () => go('choices') }, 'Back')", "''");
  await runFlows(config, { browser: shared(), only: 'Choose and cancel' });
  const c = await project.run('compare', { journey: 'Choose and cancel' });
  assert.equal(c.comparable, true);
  const text = JSON.stringify(c.differences);
  assert.match(text, /Not now/);
  assert.ok(c.differences.some((d) => d.removed.some((e) => e.name === 'Back')));
});
