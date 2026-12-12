import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, normalizeConfig } from '../src/config.mjs';
import { apiOperations, attachFixtures, stepChecks } from '../src/capture/simulation.mjs';
import { capture } from '../src/capture/capture.mjs';
import { serve } from '../src/review/server.mjs';

const fixtureApp = { name: 'Console', baseUrl: 'http://localhost:49191', fixtures: [{ path: '/api', json: ['demo'] }] };

test('fixture requests fail closed for unmatched paths, methods, cross-origin traffic and websockets', async () => {
  let http, ws;
  await attachFixtures({ route: (_, cb) => { http = cb; }, routeWebSocket: (_, cb) => { ws = cb; } }, fixtureApp);
  let closed = false;
  ws({ close: () => { closed = true; } });
  assert.ok(closed);
  async function request(url, method = 'GET') {
    return http({ request: () => ({ method: () => method, url: () => url }), fulfill: (value) => value, abort: (reason) => reason });
  }
  assert.equal((await request(fixtureApp.baseUrl + '/api?ignored=1')).body, '["demo"]');
  for (const [url, method] of [[fixtureApp.baseUrl + '/missing'], [fixtureApp.baseUrl + '/api', 'POST'], ['http://localhost:49192/api']]) {
    assert.equal(await request(url, method), 'blockedbyclient');
  }
  assert.throws(() => normalizeConfig({ apps: [{ ...fixtureApp, fixtures: [...fixtureApp.fixtures, ...fixtureApp.fixtures] }] }), /Duplicate fixture/);
  assert.throws(() => normalizeConfig({ apps: [{ ...fixtureApp, nativeDevice: 'absent' }] }), /native device/);
});

test('a step distinguishes unfinished, missing, failed, incomplete and declared API outcomes', async () => {
  const operations = apiOperations({ paths: { '/api/{id}': { get: { operationId: 'list', responses: { '2XX': {} } } } } });
  assert.equal(operations.get('list').route, '/api/:id');
  const expected = [{ label: 'API', operationId: 'list' }];
  const check = async (calls, dropped = 0) => (await stepChecks(null, expected, { matching: () => calls, dropped }, operations, 100))[0];
  assert.equal((await check([{ status: 201, outcome: 'finished' }])).outcome, 'passed');
  assert.match((await check([{ status: 200, outcome: 'pending' }])).detail, /pending/);
  assert.equal((await check([{ status: 404, outcome: 'finished' }])).outcome, 'failed');
  assert.match((await check([])).detail, /did not start/);
  assert.equal((await check([], 1)).outcome, 'unavailable');
  assert.equal((await stepChecks(null, expected, null, operations, 100))[0].outcome, 'unavailable');
  const phase = [{ ...expected[0], phase: 'lookup', maxMs: 10 }];
  const timings = { phaseAllowed: () => true, readPhases: async () => {}, matching: () => [{ status: 200, outcome: 'finished', phases: [{ name: 'lookup', durationMs: 12 }] }] };
  assert.equal((await stepChecks(null, phase, timings, operations, 100))[0].outcome, 'failed');
  assert.equal((await stepChecks(null, [{ ...phase[0], maxMs: 12 }], timings, operations, 100))[0].outcome, 'passed');
  assert.equal((await stepChecks(null, phase, { ...timings, phaseAllowed: () => false }, operations, 100))[0].outcome, 'unavailable');
});

test('fixture journey captures a fixed-size frontend and verifies the UI and API without a server', { skip: process.env.CLEARVIEW_E2E !== '1' }, async () => {
  const config = await loadConfig('examples/basic/fixture.config.mjs');
  config.outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clearview-simulation-'));
  try {
    const { manifest, count } = await capture(config);
    assert.equal(count, 1);
    const { console: shot } = manifest.screens[0].shots;
    assert.equal(shot.status, 200);
    assert.equal(shot.mode, 'fixture');
    assert.deepEqual(shot.viewport, { width: 1280, height: 720 });
    assert.ok(!shot.issues.some((issue) => issue.message.includes('no mobile viewport')));
    assert.equal((await capture(config, { device: 'iphone-16' })).count, 0);
    const { server, url } = await serve(config, { port: 0 });
    let flow;
    try {
      const run = () => fetch(new URL('/api/journeys/run', url), { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"flow":"check-dispatch-queue"}' });
      const responses = await Promise.all([run(), run()]);
      assert.deepEqual(responses.map((res) => res.status).sort(), [200, 409]);
      ({ flow } = await responses.find((res) => res.ok).json());
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    assert.equal(flow.error, null);
    assert.equal(flow.mode, 'fixture');
    assert.equal(flow.steps.length, 2);
    assert.deepEqual(flow.steps.flatMap((s) => s.checks.map((c) => c.outcome)), ['passed', 'passed', 'passed']);
    assert.ok(flow.steps[1].elapsedMs >= flow.steps[0].elapsedMs);
    assert.ok(Object.hasOwn(flow.steps[0].resources, 'storageBytes'));
    assert.ok(fs.existsSync(path.join(config.outDir, flow.video)));
  } finally {
    fs.rmSync(config.outDir, { recursive: true, force: true });
  }
});
