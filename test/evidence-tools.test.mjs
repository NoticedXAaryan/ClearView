// Runtime evidence, imported traces, guides, test reports, runbook and agent parity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareShape } from '../src/capture/contracts.mjs';
import { normalizeConfig } from '../src/config.mjs';
import { mcpTools } from '../src/agents/mcp.mjs';
import { openProject } from '../src/project/index.mjs';
import { compareRuns, investigations } from '../src/project/history.mjs';
import { importReport, parseJUnit } from '../src/project/reports.mjs';
import { explainStep } from '../src/project/runtime.mjs';
import { satisfies } from '../src/project/runbook.mjs';
import { correlationKey, importTrace, sanitizeTrace } from '../src/project/traces.mjs';
import { parseMarkdown } from '../src/project/docs.mjs';
import { createServer } from '../src/review/server.mjs';
import { lostContent } from '../src/review/store.mjs';

function orders(t, manifest) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-evidence-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync('examples/orders', dir, { recursive: true, filter: (f) => !/\.clearview$|clearview-review$/.test(f) });
  const config = normalizeConfig({ name: 'Orders', apps: [{ name: 'Store', id: 'store', baseUrl: 'http://localhost:4571', discover: { dir: 'apps/store', framework: 'next' } }, { name: 'Admin', id: 'admin', baseUrl: 'http://localhost:4572', discover: { dir: 'apps/admin', framework: 'next' } }], flows: [] }, dir);
  fs.mkdirSync(config.outDir, { recursive: true });
  if (manifest) fs.writeFileSync(path.join(config.outDir, 'manifest.json'), JSON.stringify(manifest));
  return { dir, config, project: openProject(config) };
}
const request = (extra) => ({ method: 'GET', route: '/api/orders/:id', type: 'fetch', atMs: 1, durationMs: 5, status: 200, outcome: 'finished', phases: [], ...extra });
const flow = (id, mode, requests, checks = [{ label: 'Answered', outcome: 'passed', detail: '' }]) => ({ id, name: id, appId: 'store', app: 'Store', mode, device: 'desktop', capturedAt: '2026-12-12T10:00:00.000Z', steps: [{ n: 1, name: 'Read', url: 'http://localhost:4571/orders/24', checks, issues: [], trace: { requests, actions: [] } }] });

test('only a correlated trace proves that the service ran', async (t) => {
  const key = correlationKey('synthetic-order-24');
  const { project, config, dir } = orders(t, { screens: [], apps: [], flows: [flow('live', 'live', [request({ correlation: key })]), flow('other', 'live', [request({ correlation: correlationKey('another') })]), flow('sample', 'fixture', [request({ correlation: key })])] });
  await project.scan();
  const step = async (journey) => (await project.run('step', { journey })).requests[0];
  assert.equal((await step('live')).chain[0].seen, 'likely', 'a matching route alone is not proof');
  importTrace(config.outDir, path.join(dir, 'traces/order-24.json'));
  const joined = await step('live');
  assert.deepEqual([joined.chain[0].name, joined.chain[0].seen, joined.background.services.includes('notification')], ['getOrder', 'ran', true]);
  const other = await step('other');
  assert.equal(other.background, null, 'the same route and time do not join a different trace');
  assert.equal(other.chain[0].seen, 'likely');
  const sample = await step('sample');
  assert.equal(sample.background, null);
  assert.match(sample.chain[0].reason, /service did not run/i);
  const table = await project.run('explain', { target: 'table:orders' });
  assert.ok(!JSON.stringify(table.reachedFrom).includes('apps/admin'), 'the shared badge does not connect admin to orders');
});

test('trace import keeps structure, not content', () => {
  const doc = { traceId: 't', spans: [{ id: 'a', service: 'api', name: 'GET /x?token=SENTINEL', startMs: 0, durationMs: 100, outcome: 'ok', attributes: { body: 'SENTINEL' } }, { id: 'b', parent: 'a', service: 'w', name: 'send', startMs: 10, durationMs: 80, outcome: 'error' }, { id: 'c', parent: 'a', service: 'w', name: 'send', startMs: 10, durationMs: 90, outcome: 'ok' }, { id: 'd', parent: 'gone', service: 'z', name: 'late', startMs: 50, outcome: 'nonsense' }] };
  const [trace] = sanitizeTrace(doc);
  assert.ok(!JSON.stringify(trace).includes('SENTINEL'));
  assert.equal(trace.elapsedMs, 100, 'parallel work is not added together');
  assert.deepEqual(trace.spans.filter((s) => s.name === 'send').map((s) => [s.attempt, s.attempts]), [[1, 2], [2, 2]]);
  assert.equal(trace.missingParents, 1);
  assert.equal(trace.unfinished, 1);
  assert.equal(trace.spans.find((s) => s.name === 'late').outcome, 'unknown');
  const nano = (ms) => String(BigInt(ms) * 1000000n);
  const [otlp] = sanitizeTrace({ resourceSpans: [{ resource: { attributes: [{ key: 'service.name', value: { stringValue: 'api' } }] }, scopeSpans: [{ spans: [{ traceId: 'x', spanId: '1', name: 'read', startTimeUnixNano: nano(1765533600000), endTimeUnixNano: nano(1765533600020), status: { code: 2 } }] }] }] });
  assert.deepEqual([otlp.spans[0].service, otlp.spans[0].durationMs, otlp.spans[0].outcome], ['api', 20, 'error']);
  assert.throws(() => sanitizeTrace({ spans: [] }), /no spans/);
  assert.throws(() => sanitizeTrace({ traceId: 't', spans: [{ id: 'a', startMs: 0 }, { id: 'a', startMs: 1 }] }), /same ID/);
  assert.equal(correlationKey('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'), correlationKey('4BF92F3577B34DA6A3CE929D0E0E4736'));
});

test('a failed step is explained from its own evidence', () => {
  const say = (check, mode = 'live', requests = []) => explainStep({ mode }, { checks: [{ label: 'API', kind: 'request', outcome: 'failed', detail: 'x', expected: { statuses: ['200'] }, observed: [], ...check }], trace: { requests } }).text;
  assert.match(say({}), /didn’t see the expected request/);
  assert.match(say({ observed: [{ status: 503, outcome: 'finished' }] }), /responded with 503\. This check expected 200/);
  assert.match(say({ observed: [{ status: null, outcome: 'pending' }] }), /ended before a response/);
  assert.match(say({ outcome: 'passed' }, 'fixture'), /sample data\. The live service still needs checking/);
  assert.match(say({ contract: [{ field: 'status', expected: 'string', observed: 'missing' }] }), /did not include "status" this time/);
  assert.equal(explainStep({ mode: 'live' }, { checks: [] }).outcome, 'unchecked');
});

test('contract comparison reports declared fields and types, never values', () => {
  const schema = { $ref: '#/components/schemas/A' };
  const doc = { components: { schemas: { A: { type: 'object', required: ['id', 'n'], properties: { id: { type: 'string' }, n: { type: 'number' }, list: { type: 'array', items: { type: 'object', required: ['q'], properties: { q: { type: 'integer' } } } } } } } } };
  assert.deepEqual(compareShape(schema, { id: 'a', n: 3, list: [{ q: 1 }], extra: 'SENTINEL' }, doc), []);
  const found = compareShape(schema, { id: 7, list: [{ q: 'SENTINEL' }] }, doc);
  assert.deepEqual(found, [{ field: 'id', expected: 'string', observed: 'integer' }, { field: 'n', expected: 'number', observed: 'missing' }, { field: 'list[].q', expected: 'integer', observed: 'string' }]);
});

test('guides: safe blocks, private pages hidden, stale references found', async (t) => {
  const blocks = parseMarkdown('# Hi <script>alert(1)</script>\n\n<img src=x onerror=y>\n\n[a](javascript:alert(1)) ![p](https://x.test/p.png)\n', { link: () => ({ kind: 'blocked' }) });
  const flat = JSON.stringify(blocks);
  assert.ok(!/<script|onerror|javascript:|x\.test/.test(flat), flat);
  const { project, dir } = orders(t);
  fs.mkdirSync(path.join(dir, 'docs/local-only'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'docs/local-only/plan.md'), '# SENTINEL plan\n');
  fs.writeFileSync(path.join(dir, 'docs/extra.md'), 'Open `/api/orders/:id` and [this](../services/orders/src/old.js). Run `npm run launch`. See `packages/ui/status-badge.js`.\n');
  await project.scan();
  let docs = await project.run('docs');
  assert.ok(!JSON.stringify(docs).includes('SENTINEL') && !JSON.stringify(docs).includes('local-only'));
  assert.equal((await project.run('docs', { path: 'docs/local-only/plan.md' })).error.code, 'not-found');
  assert.equal((await project.run('docs', { path: '../package.json' })).error.code, 'not-found');
  assert.ok(!JSON.stringify(await project.run('docs', { query: 'sentinel' })).includes('plan'));
  assert.ok(!JSON.stringify(await project.run('find', { query: 'SENTINEL' })).includes('SENTINEL plan'));
  assert.deepEqual(docs.docs.find((d) => d.path === 'docs/extra.md').warnings.map((w) => w.kind).sort(), ['broken-link', 'moved-file', 'removed-command']);
  const routes = path.join(dir, 'services/orders/src/routes.js');
  fs.writeFileSync(routes, fs.readFileSync(routes, 'utf8').replace('/api/orders/:id', '/api/v2/orders/:id'));
  await project.scan();
  docs = await project.run('docs');
  assert.ok(docs.docs.find((d) => d.path === 'docs/extra.md').warnings.some((w) => w.kind === 'removed-route'));
  const page = await project.run('docs', { path: 'docs/extra.md', patch: true });
  assert.match(page.patch, /\+.*packages\/ui\/src\/status-badge\.js/);
});

test('test reports: bounded, sanitized, and an old pass never clears a newer failure', async (t) => {
  const { project, dir } = orders(t);
  await project.scan();
  const file = path.join(dir, 'report.xml');
  const xml = (at, body) => `<testsuites><testsuite name="s" timestamp="${at}">${body}</testsuite></testsuites>`;
  const name = 'classname="services/orders/test/read-order.test.mjs" name="reads &amp; shows"';
  const take = (text) => { fs.writeFileSync(file, text); return importReport(project.ctx, project.snapshot(), file); };
  take(xml('2026-12-12T10:00:00Z', `<testcase ${name} time="0.01"><failure message="Expected 1 at C:\\Users\\someone\\work\\a.js?token=SENTINEL">SENTINEL</failure><system-out>SENTINEL</system-out></testcase>`));
  take(xml('2026-12-11T10:00:00Z', `<testcase ${name} time="0.01"/>`));
  const status = await project.run('tests');
  assert.deepEqual([status.tests.length, status.tests[0].outcome, status.tests[0].file, status.tests[0].name], [1, 'failed', 'services/orders/test/read-order.test.mjs', 'reads & shows']);
  assert.match(status.tests[0].rerun, /npm test --workspace @orders\/service/);
  assert.ok(!fs.readFileSync(path.join(project.ctx.outDir, 'test-reports.json'), 'utf8').match(/SENTINEL|someone/));
  fs.writeFileSync(path.join(dir, 'packages/ui/src/tones.js'), 'export const toneFor = () => "calm";\n');
  take(xml('2026-12-12T11:00:00Z', `<testcase ${name}/>`));
  await project.scan();
  assert.equal((await project.run('tests')).totals.outdatedPasses, 1, 'a pass from before the edit is out of date');
  assert.throws(() => parseJUnit('<!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><testsuite/>'), /external entities/);
  assert.throws(() => take('<testsuites><testsuite><testcase name="x">'), /ends early/);
  assert.equal((await project.run('tests')).tests.length, 1, 'a malformed report changes nothing');
});

test('runbook offers one next step and never guesses', async (t) => {
  const { project } = orders(t);
  await project.scan();
  const choose = await project.run('runbook');
  assert.equal(choose.error.code, 'choose-target');
  const r = await project.run('runbook', { target: 'store' });
  assert.ok(r.items.some((i) => i.name === 'Service @orders/service' && i.status === 'declared'));
  assert.ok(r.stillWorks.length);
  assert.deepEqual([satisfies('v22.13.0', '>=22.13'), satisfies('v22.12.0', '>=22.13'), satisfies('v24.1.0', '^20 || ^24.0.0'), satisfies('v22.0.0', '22.x'), satisfies('v22.0.0', 'lts/*')], [true, false, true, true, null]);
});

test('failures are grouped per app and keep every event', () => {
  const issue = (kind, message, severity = 'warn') => ({ kind, message, severity });
  const screen = (appId, id) => ({ id, appId, app: appId, name: id, shots: { desktop: { capturedAt: '2026-12-12T10:00:00Z', issues: [issue('request', '503 GET /api/orders/26'), issue('console', 'Order unavailable'), issue('error-screen', 'shows "Something went wrong"', 'error')] } } });
  const groups = investigations({ screens: [screen('store', 'store/a'), screen('store', 'store/b'), screen('admin', 'admin/a')], flows: [] });
  assert.deepEqual(groups.map((g) => [g.appId, g.kind, g.affected, g.occurrences]).sort(), [['admin', 'request', 1, 3], ['store', 'request', 2, 6]]);
  assert.equal(groups[0].events.filter((e) => e.together).length, groups[0].occurrences - groups[0].affected);
});

test('run comparison aligns steps and calls out changed conditions', () => {
  const run = (mode, outcome, definition = 'a') => ({ id: mode + outcome, mode, scenario: null, device: 'desktop', at: '', outcome, steps: [{ name: 'Read', definition, checks: [{ outcome }] }] });
  assert.equal(compareRuns(run('live', 'passed'), run('live', 'failed')).first.change, 'newly-failing');
  assert.equal(compareRuns(run('live', 'passed'), run('live', 'failed', 'b')).steps[0].change, 'definition-changed');
  assert.equal(compareRuns(run('live', 'passed'), run('fixture', 'failed')).comparable, false);
  assert.deepEqual(lostContent({ actions: ['Save'], columns: ['Total', 'Date'], headings: [] }, { actions: ['Save'], columns: ['Date'], headings: [] }), [{ type: 'column', name: 'Total' }]);
});

test('CLI service, HTTP and MCP give the same answer, and reads change nothing', async (t) => {
  const { project, config } = orders(t);
  await project.scan();
  const direct = await project.run('impact', { target: 'packages/ui/src/status-badge.js', budget: 1500 });
  const tools = mcpTools(config);
  const viaMcp = JSON.parse((await tools.clearview_project.run({ op: 'impact', target: 'packages/ui/src/status-badge.js' })).content[0].text);
  const server = createServer(config);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const viaHttp = await (await fetch(base + 'api/project/impact?target=packages/ui/src/status-badge.js&budget=1500')).json();
  // Each question checks the files again, so only the time of that check differs.
  const facts = ({ freshness, ...a }) => [freshness.state, JSON.parse(JSON.stringify(a))];
  assert.deepEqual(facts(viaMcp), facts(direct));
  assert.deepEqual(facts(viaHttp), facts(viaMcp));
  assert.deepEqual(direct.direct.map((d) => d.path), ['apps/admin/app/page.js', 'apps/store/app/orders/[id]/page.js']);
  assert.ok(!fs.existsSync(config.review.dir), 'questions do not create review files');
  for (const hidden of ['project/current.json', 'project%2Fcurrent.json', 'history.json', 'traces/x.json', 'test-reports.json', 'review-backup.json', '.env', '..%2fpackage.json']) assert.notEqual((await fetch(base + hidden)).status, 200, hidden);
  const write = (url, init) => fetch(base + url, { method: 'POST', ...init });
  assert.equal((await write('api/project/scan', { body: '{}' })).status, 415);
  assert.equal((await write('api/project/scan', { body: '{}', headers: { 'content-type': 'application/json', origin: 'https://evil.test' } })).status, 403);
  assert.equal((await write('api/project/scan', { body: '{}', headers: { 'content-type': 'application/json' } })).status, 202);
  assert.equal((await (await fetch(base + 'api/project/find?query=badge')).json()).error, undefined, 'the saved index answers during a scan');
  for (let i = 0; i < 100; i++) { if (!(await (await fetch(base + 'api/project/status')).json()).scan.running) break; await new Promise((r) => setTimeout(r, 30)); }
});
