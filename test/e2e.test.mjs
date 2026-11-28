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
  } finally {
    await stop();
  }
});
