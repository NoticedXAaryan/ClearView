// The workspace in a real browser: first run, search, evidence, navigation, states, comparison and saved copies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { launch } from '../src/capture/browser.mjs';
import { capture } from '../src/capture/capture.mjs';
import { runFlows } from '../src/capture/flows.mjs';
import { inventoryConfig, loadConfig } from '../src/config.mjs';
import { buildGallery } from '../src/gallery/build.mjs';
import { openProject } from '../src/project/index.mjs';
import { serve } from '../src/review/server.mjs';
import { addComment, loadReview } from '../src/review/store.mjs';
import { completeTask } from '../src/agents/tasks.mjs';
import { startWebServers } from '../src/util/webserver.mjs';

const skip = process.env.CLEARVIEW_E2E !== '1';
const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-ui-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); return dir; };
const freePorts = async (n) => { const servers = await Promise.all(Array.from({ length: n }, () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => r(s)); }))); const ports = servers.map((s) => String(s.address().port)); await Promise.all(servers.map((s) => new Promise((r) => s.close(r)))); return ports; };
async function open(t, config, options = {}) {
  const { server, url } = await serve(config, { port: 0 });
  const browser = await launch(config);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, ...options });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); });
  return { page, url, errors, browser };
}
async function sound(page, label) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: no sideways scroll`);
  await page.evaluate(axe);
  const bad = await page.evaluate(async () => (await axe.run(document, { resultTypes: ['violations'] })).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id} ${v.nodes[0].target}`));
  assert.deepEqual(bad, [], label);
}

test('first run: scan a folder with no config, find the consumers, and cancel without losing the index', { skip, timeout: 90000 }, async (t) => {
  const root = temp(t);
  fs.cpSync('test/fixtures/shop', root, { recursive: true });
  const config = inventoryConfig(root);
  buildGallery(config);
  const { page, url, errors } = await open(t, config);
  await page.goto(url);
  await page.getByRole('heading', { name: 'See what’s in this project' }).waitFor();
  await page.getByRole('button', { name: 'Scan project' }).click();
  await page.getByRole('heading', { name: 'In this project' }).waitFor();
  assert.ok(!fs.existsSync(path.join(root, 'clearview.config.mjs')), 'scanning writes no config');
  await page.getByRole('button', { name: 'Explore', exact: true }).first().click();
  await page.getByText(/Port 5173 is claimed by/).waitFor();
  await page.getByRole('button', { name: /@shop\/ui/ }).click();
  await page.getByRole('heading', { name: '@shop/ui', level: 2 }).waitFor();
  for (const app of ['@ops/web', '@shop/web']) await page.locator('.detail').getByRole('button', { name: new RegExp(app) }).waitFor();
  await page.reload();
  await page.getByRole('heading', { name: '@shop/ui', level: 2 }).waitFor();
  await page.keyboard.press('/');
  const search = page.getByRole('dialog', { name: 'Search' });
  await search.getByRole('searchbox').fill('StatusBadge');
  await search.getByRole('button', { name: /^StatusBadge/ }).first().waitFor();
  await search.getByRole('searchbox').press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'If I change this' }).click();
  await page.getByText('pnpm --filter @shop/ui test', { exact: true }).waitFor();
  await page.goBack();
  await page.getByRole('heading', { name: '@shop/ui', level: 2 }).waitFor();
  await page.keyboard.press('/');
  await page.keyboard.press('Escape');
  await search.waitFor({ state: 'detached' });
  const before = openProject(config).snapshot().snapshot;
  for (let i = 0; i < 400; i++) fs.writeFileSync(path.join(root, `apps/store/src/gen${i}.ts`), `export const v${i} = ${i};\n`.repeat(200));
  await page.evaluate(async () => { const post = (u) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); await post('api/project/scan'); await post('api/project/cancel'); });
  await page.waitForFunction(async () => !(await (await fetch('api/project/status')).json()).scan.running);
  assert.equal(openProject(config).snapshot().snapshot, before);
  assert.deepEqual(errors, []);
});

test('live order journey: failure to handler, honest gaps, guides, saved copy, sizes and themes', { skip, timeout: 240000 }, async (t) => {
  const before = { ORDERS_PORT: process.env.ORDERS_PORT, ORDERS_ADMIN_PORT: process.env.ORDERS_ADMIN_PORT };
  t.after(() => { for (const [k, v] of Object.entries(before)) if (v == null) delete process.env[k]; else process.env[k] = v; });
  [process.env.ORDERS_PORT, process.env.ORDERS_ADMIN_PORT] = await freePorts(2);
  const config = await loadConfig('examples/orders/clearview.config.mjs');
  config.outDir = temp(t);
  config.review.dir = temp(t);
  const stop = await startWebServers(config);
  try { await runFlows(config); } finally { await stop(); }
  await openProject(config).scan();
  buildGallery(config);
  const { page, url, errors, browser } = await open(t, config);
  await page.goto(url);
  await page.getByRole('button', { name: 'Inspect step' }).click();
  await page.getByText('The service responded with 503. This check expected 200.').waitFor();
  const steps = page.getByRole('list', { name: 'Evidence path' });
  await steps.getByRole('button', { name: /getOrder/ }).waitFor();
  assert.match(await steps.innerText(), /this run has no service trace/);
  await steps.getByRole('button', { name: /getOrder/ }).click();
  await page.getByRole('heading', { name: 'GET /api/orders/:id', level: 2 }).waitFor();
  await page.goBack();
  await page.getByText('The service responded with 503. This check expected 200.').waitFor();
  await page.getByRole('tab', { name: 'Evidence', selected: true }).waitFor();
  await page.goto(url + '#docs|' + encodeURIComponent('README.md'));
  await page.locator('.doc').getByRole('link', { name: 'the failure guide' }).click();
  await page.getByRole('heading', { name: 'When an order does not load' }).waitFor();
  for (const [width, height, theme] of [[1440, 900, 'light'], [390, 844, 'dark'], [320, 640, 'light']]) {
    const p = await browser.newPage({ viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce' });
    for (const view of ['overview', 'map|code|' + encodeURIComponent('pkg:packages/ui'), 'flows|read-an-order|2|evidence', 'flows|read-an-unavailable-order|2|runs', 'docs', 'integrations', 'health', 'tasks', 'references', 'library']) {
      await p.goto('about:blank'); await p.goto(url + '#' + view); await p.locator('h1').waitFor(); await p.waitForFunction(() => !document.querySelector('[aria-busy]'));
      await sound(p, `${view} ${width} ${theme}`);
    }
    await p.close();
  }
  const saved = await browser.newPage();
  await saved.goto(pathToFileURL(path.join(config.outDir, 'index.html')).href);
  await saved.getByRole('button', { name: 'Inspect step' }).waitFor();
  await saved.keyboard.press('/');
  await saved.getByRole('searchbox', { name: /Search screens/ }).fill('orders/ui');
  await saved.getByText(/need the local service|1 match/).first().waitFor();
  assert.ok(fs.statSync(path.join(config.outDir, 'data.js')).size < 200000, 'the saved copy holds a summary, not the graph');
  assert.ok(!fs.readFileSync(path.join(config.outDir, 'data.js'), 'utf8').includes('"symbols"'));
  assert.deepEqual(errors, []);
});

test('states matrix, and a false fix that hides a column', { skip, timeout: 240000 }, async (t) => {
  const config = await loadConfig('examples/orders/fixture.config.mjs');
  config.outDir = temp(t); config.review.dir = temp(t); config.capture.settleMs = 100;
  const table = (hide) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>T</title><style>td,th{min-width:105px}${hide}</style><h1>Totals</h1><table><tr><th>Item</th><th>Count</th><th class="t">Total</th></tr><tr><td>A</td><td>1</td><td class="t">9</td></tr></table>`;
  const app = config.apps[0];
  app.fixtures.push({ path: '/table', contentType: 'text/html', body: table('') });
  app.screens.push({ name: 'Totals', path: '/table', settleMs: 50, idleTimeoutMs: 100 });
  await capture(config, { only: 'Order detail' });
  await capture(config, { only: 'Order detail', scenario: 'long-content' });
  await capture(config, { only: 'Totals', device: 'phone' });
  const { page, url, errors } = await open(t, config);
  const meta = { manifest: JSON.parse(fs.readFileSync(path.join(config.outDir, 'manifest.json'), 'utf8')), galleryRel: path.relative(config.review.dir, config.outDir) };
  const task = addComment(config.review.dir, { screen: 'store/totals', device: 'phone', text: 'Fit the table', owner: 'claude' }, meta);
  completeTask(config.review.dir, task.id, { agent: 'claude', note: 'done' }, meta);
  buildGallery(config);
  await page.goto(url + '#library');
  const cells = page.getByRole('region', { name: 'States of Order detail' });
  const phone = cells.getByRole('row', { name: /Long title/ }).getByRole('button').nth(1);
  assert.equal(await phone.innerText(), 'Has findings');
  assert.equal(await cells.getByRole('row', { name: /Long title/ }).getByRole('button').nth(0).innerText(), 'As expected');
  assert.equal(await cells.getByRole('row', { name: /Denied/ }).getByRole('button').first().innerText(), 'Not captured');
  await phone.click();
  await page.getByRole('img', { name: /Order detail, Long title/ }).waitFor();
  app.fixtures.at(-1).body = table('.t{display:none}');
  await page.goto(url + '#tasks');
  await page.getByRole('button', { name: 'Waiting for me (1)' }).click();
  await page.getByRole('button', { name: 'Check the fix' }).click();
  await page.getByText('No longer visible after the fix').waitFor({ timeout: 40000 });
  await page.getByText('column: Total').waitFor();
  await page.getByRole('button', { name: 'Accept fix' }).click();
  await page.getByText('Describe how you manually checked the result.').waitFor();
  assert.equal(loadReview(config.review.dir).comments[0].state, 'review', 'a hidden column cannot be accepted without a reason');
  await page.getByText('Show changed pixels').click();
  await page.getByText(/% of pixels differ/).waitFor();
  await page.getByRole('button', { name: 'Ignore the changed area' }).click();
  await page.getByText(/No pixel differences outside ignored areas/).waitFor();
  await page.getByRole('button', { name: /Include 1 ignored area again/ }).waitFor();
  assert.deepEqual(errors, []);
});
