// End-to-end: runs the whole pipeline against examples/basic in a real browser.
// Needs Chromium (npx playwright install chromium). Runs when CLEARVIEW_E2E=1 (the local CI script sets it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.mjs';
import { capture } from '../src/capture/capture.mjs';
import { runFlows } from '../src/capture/flows.mjs';
import { buildMap } from '../src/map/index.mjs';
import { audit } from '../src/analyze/audit.mjs';
import { buildGallery } from '../src/gallery/build.mjs';
import { startWebServers } from '../src/util/webserver.mjs';
import { launch } from '../src/capture/browser.mjs';
import { serve } from '../src/review/server.mjs';
import { loadReview } from '../src/review/store.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

test('basic example: capture, flows, map, audit and gallery', { skip: process.env.CLEARVIEW_E2E !== '1', timeout: 300000 }, async () => {
  process.env.DEMO_PORT = String(4500 + Math.floor(Math.random() * 400));
  process.env.DEMO_PASSWORD = 'demo-password';
  process.env.CLEARVIEW_QUIET = '1';
  const config = await loadConfig(path.join(here, '..', 'examples/basic/clearview.config.mjs'));
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'clearview-e2e-'));
  config.outDir = out;
  config.review.dir = path.join(out, 'review');
  const stop = await startWebServers(config);
  try {
    const { manifest } = await capture(config);
    const byId = Object.fromEntries(manifest.screens.map((s) => [s.id, s]));
    assert.ok(byId['web/account'].shots.desktop.issues.every((i) => i.kind !== 'auth'), 'signed in for /account');
    assert.ok(byId['web/about'].shots.desktop.issues.some((i) => i.kind === 'http'), '404 page flagged');
    assert.ok(byId['web/wide-table-checks-demo'].shots.phone.issues.some((i) => i.kind === 'overflow'), 'sideways scroll flagged');
    assert.ok(byId['web/wide-table-checks-demo'].shots.desktop.issues.some((i) => i.kind === 'console'), 'console error flagged');
    assert.ok(byId['web/home'].shots.desktop.perf, 'timings recorded');
    const flows = await runFlows(config);
    assert.equal(flows.manifest.flows[0].steps.length, 3);
    assert.ok(fs.existsSync(path.join(out, flows.manifest.flows[0].video)), 'video saved');
    const map = await buildMap(config);
    assert.equal(map.databases.length, 2);
    const health = await audit(config, { deps: false });
    assert.ok(health.overall > 0 && health.overall <= 100);
    const g = buildGallery(config);
    assert.ok(fs.existsSync(g.file));
    assert.ok(fs.existsSync(path.join(out, 'index.json')));
    assert.ok(fs.readFileSync(path.join(out, 'data.js'), 'utf8').startsWith('window.CLEARVIEW = '));

    const { server, url } = await serve(config, { port: 0 });
    let browser;
    try {
      browser = await launch(config);
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light', reducedMotion: 'reduce' });
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(url + '#pages|web%2Fhome|desktop');
      const search = page.getByRole('searchbox', { name: 'Find a page' });
      await search.pressSequentially('pricing');
      assert.equal(await search.inputValue(), 'pricing');
      await page.getByRole('button', { name: /pricing/i }).waitFor();

      await page.getByRole('button', { name: 'Add note' }).press('Enter');
      const note = page.getByRole('dialog', { name: 'Add a note' });
      await note.getByLabel('What should change?').fill('Adjust the spacing on this page.');
      await note.getByRole('button', { name: 'Save note' }).press('Enter');
      await page.getByRole('status').filter({ hasText: 'Note saved' }).waitFor();
      assert.equal(loadReview(config.review.dir).comments[0].x, null, 'a page note has no pin');

      await page.locator('.shot > img').click({ position: { x: 100, y: 60 } });
      const pin = page.getByRole('dialog', { name: 'Note on a point' });
      await pin.getByLabel('What should change?').fill('Review the CTA label.');
      await pin.getByRole('button', { name: 'Save note' }).click();
      await page.getByRole('button', { name: /Note .* Review the CTA label/ }).waitFor();

      const captureBounds = await page.locator('.shot > img').boundingBox();
      assert.ok(captureBounds);
      await page.mouse.move(captureBounds.x + 175, captureBounds.y + 100);
      await page.mouse.down();
      await page.mouse.move(captureBounds.x + 250, captureBounds.y + 170, { steps: 5 });
      await page.mouse.up();
      const area = page.getByRole('dialog', { name: 'Note on an area' });
      await area.waitFor();
      await page.keyboard.press('Escape');
      await area.waitFor({ state: 'hidden' });
      await page.locator('.area.drawing').waitFor({ state: 'detached' });

      const board = page.getByRole('button', { name: /Agent board/ });
      await board.click();
      assert.equal(await page.getByRole('region', { name: 'To do' }).locator('article').count(), 2);
      assert.equal(await page.locator('.agent-guide').evaluate((element) => element.open), false);
      await page.setViewportSize({ width: 390, height: 844 });
      const nav = page.getByRole('button', { name: 'Open navigation' });
      await nav.press('Enter');
      assert.equal(await page.locator('.app').getAttribute('class'), 'app menu-open');
      await page.getByRole('button', { name: 'Settings' }).press('Enter');
      await page.getByRole('button', { name: 'Dark' }).press('Enter');
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      assert.equal(await page.getByRole('button', { name: 'Open navigation' }).getAttribute('aria-expanded'), 'false');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await stop();
  }
});
