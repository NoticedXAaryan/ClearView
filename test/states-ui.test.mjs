// The States view and element inspector in a real browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { launch } from '../src/capture/browser.mjs';
import { runFlows } from '../src/capture/flows.mjs';
import { loadConfig } from '../src/config.mjs';
import { buildGallery } from '../src/gallery/build.mjs';
import { openProject } from '../src/project/index.mjs';
import { taskBrief } from '../src/agents/tasks.mjs';
import { loadManifest } from '../src/capture/capture.mjs';
import { serve } from '../src/review/server.mjs';
import { loadReview } from '../src/review/store.mjs';

const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

test('states, inspector, notes and links for one unchanged address', { skip: process.env.CLEARVIEW_E2E !== '1', timeout: 180000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-states-ui-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  fs.cpSync('examples/service-desk', root, { recursive: true, filter: (f) => !/\.clearview$|clearview-review$/.test(f) });
  const config = await loadConfig(path.join(root, 'clearview.config.mjs'));
  await runFlows(config, { only: 'Fail and retry', scenario: 'busy' });
  const observed = config.flows[0].observe;
  delete config.flows[0].observe;
  await runFlows(config, { only: 'Choose and cancel' });
  config.flows[0].observe = observed;
  await openProject(config).scan();
  buildGallery(config);
  const { server, url } = await serve(config, { port: 0 });
  const browser = await launch(config);
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const link = (...parts) => url + '#' + parts.map(encodeURIComponent).join('|');

  // An older recording explains itself and stays usable.
  await page.goto(link('flows', 'choose-and-cancel', 1, 'states'));
  await page.getByRole('heading', { name: 'State detail unavailable for this run' }).waitFor();
  await page.getByText('clearview flows --flow choose-and-cancel --observe').waitFor();

  await page.goto(link('flows', 'fail-and-retry--busy', 1, 'states'));
  const strip = page.getByRole('group', { name: 'States in order' });
  await strip.getByRole('button', { name: /^start/ }).waitFor();
  assert.match(await page.locator('.state-summary').innerText(), /at one address.*Never seen: countdown, done, supervisor/s);
  await page.getByRole('button', { name: 'Go to this state' }).click();
  await page.getByRole('heading', { name: 'failed', exact: true, level: 2 }).waitFor();
  await page.getByText('GET /api/requests/retry answered 503 before the page changed.', { exact: true }).waitFor();
  assert.match(page.url(), /states\|10/);
  await page.goBack();
  await page.getByRole('heading', { name: 'start', exact: true, level: 2 }).waitFor();
  await strip.getByRole('button', { name: /^start/ }).focus();
  for (let i = 0; i < 2; i++) await page.keyboard.press('ArrowRight');
  await page.getByRole('heading', { name: 'choices', exact: true, level: 2 }).waitFor();

  // Pointing at the icon selects the button that owns it, with the icon one step away.
  await page.getByRole('button', { name: 'Inspect element' }).click();
  const image = page.locator('.state-image.picking img');
  await image.evaluate((img) => img.decode());
  await image.scrollIntoViewIfNeeded();
  const box = await image.boundingBox();
  const run = JSON.parse((await page.evaluate(() => JSON.stringify(Object.values(window.CLEARVIEW_STATES)[0]))));
  const third = run.observations[2], icon = run.sets[third.set].find((e) => e.role === 'graphic');
  await image.click({ position: {
    x: ((icon.box[0] + icon.box[2] / 2 - third.imageBox.x) / third.imageBox.width) * box.width,
    y: ((icon.box[1] + icon.box[3] / 2 - third.imageBox.y) / third.imageBox.height) * box.height,
  } });
  const card = page.locator('.element-card');
  await card.getByRole('heading', { name: 'Open Printer' }).waitFor();
  await card.getByRole('button', { name: 'icon', exact: true }).first().waitFor();
  await card.getByRole('button', { name: 'app/main.js:31', exact: true }).waitFor();
  await card.getByRole('button', { name: 'icon', exact: true }).first().click();
  await card.getByText(/This graphic is part of "Open Printer"/).waitFor();

  // The same by keyboard, on a control whose state is explained.
  await strip.getByRole('button', { name: /^details/ }).first().click();
  await page.getByRole('searchbox', { name: 'Find an element in this state' }).fill('continue');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await card.getByText(/Continue is disabled\. In this recording it became enabled when Share this/).waitFor();
  const deep = page.url();
  await page.reload();
  await card.getByRole('heading', { name: 'Continue' }).waitFor();
  assert.equal(page.url(), deep, 'the link keeps the state and the element');

  // A note stays with its control, and a new recording follows it only when the identity is certain.
  await card.getByRole('button', { name: 'Note on this element' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a note' });
  await dialog.getByText(/Continue \(button\) in “details”/).waitFor();
  await dialog.locator('textarea').fill('Say why this is disabled');
  await dialog.getByRole('button', { name: 'Save note' }).click();
  await page.getByRole('status').filter({ hasText: 'Note saved' }).waitFor();
  const saved = loadReview(config.review.dir).comments[0];
  assert.deepEqual([saved.anchor.stateName, saved.anchor.name, saved.anchor.identity, saved.anchor.observation], ['details', 'Continue', 'key', 4]);
  assert.ok(saved.anchor.box.w > 0);
  assert.match(taskBrief(saved, { config, manifest: loadManifest(config) }), /State: "details", observation 4.*The address alone does not reach it/s);
  await runFlows(config, { only: 'Fail and retry', scenario: 'busy' });
  buildGallery(config);
  await page.goto('about:blank');
  await page.goto(link('flows', 'fail-and-retry--busy', 1, 'states', 4));
  await page.getByText('Continue · an earlier recording, same control').waitFor();
  await page.getByText('Compare with the recording before').click();
  await page.getByText('No differences in the states both runs showed.').waitFor();
  await page.getByRole('button', { name: 'Decide later' }).click();
  await page.getByRole('status').filter({ hasText: 'Left for later' }).waitFor();

  // Search reaches a state and a control directly.
  await page.keyboard.press('/');
  const search = page.getByRole('dialog', { name: 'Search' });
  await search.getByRole('searchbox').fill('failed');
  await search.getByRole('button', { name: /^failed/ }).first().click();
  await page.getByRole('heading', { name: 'failed', exact: true, level: 2 }).waitFor();

  for (const [width, height, theme] of [[1440, 900, 'light'], [1024, 768, 'dark'], [390, 844, 'dark'], [320, 640, 'light']]) {
    const p = await browser.newPage({ viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce' });
    for (const parts of [['flows', 'fail-and-retry--busy', 1, 'states', 6], ['flows', 'fail-and-retry--busy', 1, 'states', 4, '', 'inspect']]) {
      await p.goto('about:blank'); await p.goto(link(...parts)); await p.locator('.state-strip').waitFor(); await p.waitForFunction(() => !document.querySelector('[aria-busy]'));
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${parts} ${width}`);
      await p.evaluate(axe);
      assert.deepEqual(await p.evaluate(async () => (await axe.run(document, { resultTypes: ['violations'] })).violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id} ${v.nodes[0].target}`)), [], `${parts} ${width} ${theme}`);
    }
    await p.close();
  }
  // Browser zoom: at 200% and 400% a 1440-pixel window has this much room. The task still works by keyboard alone.
  for (const zoom of [2, 4]) {
    const context = await browser.newContext({ viewport: { width: 1440 / zoom, height: 900 / zoom }, deviceScaleFactor: zoom });
    const p = await context.newPage();
    await p.goto(link('flows', 'fail-and-retry--busy', 1, 'states', 4, '', 'inspect'));
    const find = p.getByRole('searchbox', { name: 'Find an element in this state' });
    await find.waitFor();
    for (let i = 0; i < 80 && !(await find.evaluate((el) => el === document.activeElement)); i++) await p.keyboard.press('Tab');
    await p.keyboard.type('continue');
    for (let i = 0; i < 2; i++) await p.keyboard.press('Tab');
    await p.keyboard.press('Enter');
    await p.locator('.element-card').getByText(/Continue is disabled/).waitFor();
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `zoom ${zoom}`);
    await context.close();
  }
  // A saved copy opened as a file still shows the states.
  const file = await browser.newPage();
  await file.goto(pathToFileURL(path.join(config.outDir, 'index.html')).href + '#' + ['flows', 'fail-and-retry--busy', 1, 'states', 3, '', 'inspect'].map(encodeURIComponent).join('|'));
  await file.getByRole('button', { name: /^Open Printer/ }).click();
  await file.getByText('Source, tests and history need the local service.').waitFor();
  assert.ok(!fs.readFileSync(path.join(config.outDir, 'data.js'), 'utf8').includes('"sets"'), 'recordings load on demand');
  assert.deepEqual(errors, []);
});
