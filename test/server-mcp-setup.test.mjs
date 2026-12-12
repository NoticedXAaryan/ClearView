import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { createServer } from '../src/review/server.mjs';
import { runMcp } from '../src/agents/mcp.mjs';
import { addComment, updateComment } from '../src/review/store.mjs';
import { normalizeConfig } from '../src/config.mjs';
import { detectApps, setup, writeAgentDocs } from '../src/setup.mjs';
import { scanSecrets } from '../src/analyze/audit.mjs';
import { computeCoverage } from '../src/coverage.mjs';
import { uiMap } from '../src/analyze/uimap.mjs';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
const rawGet = (base, p, headers) => new Promise((resolve, reject) => { const u = new URL(base); http.get({ host: u.hostname, port: u.port, path: p, headers }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject); });

const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'clearview-'));
const cfg = (dir) => normalizeConfig({ name: 'T', outDir: '.clearview', apps: [{ name: 'Web', baseUrl: 'http://localhost:1' }], review: { dir: 'clearview-review' } }, dir);

async function withServer(config, fn) {
  const server = createServer(config);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}

test('review server saves notes, refuses cross-site writes and foreign hosts, and never escapes its folders', async () => {
  const dir = tmp();
  const config = cfg(dir);
  fs.mkdirSync(config.outDir, { recursive: true });
  fs.writeFileSync(path.join(config.outDir, 'index.html'), '<h1>gallery</h1>');
  fs.writeFileSync(path.join(dir, 'secret.txt'), 'nope');
  await withServer(config, async (base) => {
    assert.equal((await fetch(base + '/')).status, 200);
    const created = await fetch(base + '/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ screen: 'web/home', text: 'hello' }) });
    assert.equal(created.status, 201);
    const c = await created.json();
    assert.equal((await (await fetch(base + '/api/review')).json()).comments[0].id, c.id);
    const evil = await fetch(base + '/api/comments', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.test' }, body: JSON.stringify({ screen: 's', text: 'x' }) });
    assert.equal(evil.status, 403);
    for (const endpoint of ['/api/capture', '/api/agents', '/api/journeys/run']) {
      const reply = await fetch(base + endpoint, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.test' }, body: '{}' });
      assert.equal(reply.status, 403);
    }
    assert.equal((await fetch(base + '/api/journeys/run', { method: 'POST', body: '{}' })).status, 415);
    assert.equal((await fetch(base + '/api/journeys/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"flow":"unknown"}' })).status, 404);
    assert.equal(await rawGet(base, '/api/review', { host: 'attacker.test' }), 403);
    assert.notEqual(await rawGet(base, '/../../secret.txt', {}), 200);
    const trav = await fetch(base + '/..%2F..%2Fsecret.txt');
    assert.notEqual(trav.status, 200);
    const patch = await fetch(base + `/api/comments/${c.id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'resolved' }) });
    assert.equal((await patch.json()).state, 'done');
  });
});

test('MCP server answers initialize, lists tools and runs them', async () => {
  const dir = tmp();
  const config = cfg(dir);
  const input = new PassThrough(); const output = new PassThrough();
  const lines = [];
  output.on('data', (d) => lines.push(...String(d).trim().split('\n')));
  const done = runMcp(config, { input, output });
  const send = (m) => input.write(JSON.stringify(m) + '\n');
  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  send({ jsonrpc: '2.0', method: 'notifications/initialized' });
  send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'clearview_add_note', arguments: { screen: 'web/home', text: 'Need an icon here' } } });
  send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'clearview_next_task', arguments: { agent: 'codex' } } });
  send({ jsonrpc: '2.0', id: 5, method: 'nope' });
  input.end();
  await done;
  const byId = Object.fromEntries(lines.map((l) => JSON.parse(l)).map((m) => [m.id, m]));
  assert.equal(byId[1].result.serverInfo.name, 'clearview');
  assert.ok(byId[2].result.tools.some((t) => t.name === 'clearview_next_task'));
  assert.match(byId[3].result.content[0].text, /"owner": "codex"/);
  assert.match(byId[4].result.content[0].text, /# Task c_/);
  assert.equal(byId[5].error.code, -32601);
});

test('MCP review subscription surfaces edits made in the workspace', { timeout: 5000 }, async () => {
  const config = cfg(tmp());
  const note = addComment(config.review.dir, { screen: 'web/home', text: 'Old request' });
  const input = new PassThrough();
  const output = new PassThrough();
  const done = runMcp(config, { input, output });
  const send = (message) => input.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  let deadline;
  try {
    const notice = new Promise((resolve, reject) => {
      deadline = setTimeout(() => reject(new Error('No review update arrived')), 3000);
      output.on('data', (bytes) => {
        const message = JSON.parse(bytes);
        if (message.id === 1) {
          updateComment(config.review.dir, note.id, { text: 'New request', acceptance: 'The new control is labelled' });
        }
        if (message.method === 'notifications/resources/updated') resolve(message.params.uri);
      });
    });
    const uri = 'clearview://review/tasks';
    send({ id: 1, method: 'resources/subscribe', params: { uri } });
    assert.equal(await notice, uri);
    const brief = new Promise((resolve) => output.on('data', (bytes) => {
      const message = JSON.parse(bytes);
      if (message.id === 2) resolve(message.result.content[0].text);
    }));
    send({ id: 2, method: 'tools/call', params: { name: 'clearview_task_brief', arguments: { id: note.id } } });
    assert.match(await brief, /The new control is labelled/);
  } finally {
    clearTimeout(deadline);
    input.end();
    await done;
  }
});

test('setup detects apps and ports, writes config, gitignore and agent notes idempotently', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'apps/site'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'apps/site/package.json'), JSON.stringify({ name: '@x/site', scripts: { dev: 'next dev -p 3005' }, dependencies: { next: '16' } }));
  fs.mkdirSync(path.join(dir, 'apps/admin'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'apps/admin/package.json'), JSON.stringify({ name: 'admin', devDependencies: { vite: '7' } }));
  assert.deepEqual(detectApps(dir).map((a) => [a.id, a.port]).sort(), [['admin', 5173], ['site', 3005]]);
  const r = setup(dir, { agents: true });
  assert.ok(r.created);
  assert.match(fs.readFileSync(path.join(dir, 'clearview.config.mjs'), 'utf8'), /localhost:3005/);
  assert.match(fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'), /\.clearview\//);
  writeAgentDocs(dir);
  const agents = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8');
  assert.equal(agents.split('clearview:start').length, 2, 'block written once');
});

test('secret scan finds committed keys, masks them and skips placeholders', () => {
  const dir = tmp();
  spawnSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'config.js'), "const key = 'AKIAABCDEFGHIJKLMNOP';\nconst api_key = 'your-api-key-here-xxxx';\n");
  fs.writeFileSync(path.join(dir, '.env'), 'X=1\n');
  spawnSync('git', ['add', '.'], { cwd: dir });
  const r = scanSecrets(dir);
  assert.deepEqual(r.findings.map((f) => f.rule).sort(), ['AWS access key', 'Environment file committed']);
  assert.ok(!JSON.stringify(r).includes('AKIAABCDEFGHIJKLMNOP'));
});

test('coverage and UI map from a manifest', () => {
  const manifest = {
    apps: [{ id: 'web', name: 'Web', routes: [{ pattern: '/', source: 'app/page.tsx' }, { pattern: '/items/[id]', source: 'x' }, { pattern: '/items/new', source: 'y' }, { pattern: '/gone', source: 'z' }], skipped: [] }],
    screens: [
      { id: 'web/home', appId: 'web', app: 'Web', name: 'Home', path: '/', shots: { desktop: { file: 'a.png', links: ['/items/1', '/items/new'], issues: [] } } },
      { id: 'web/item', appId: 'web', app: 'Web', name: 'Item', path: '/items/1', shots: { desktop: { file: 'b.png', links: ['/'], issues: [] } } },
      { id: 'web/new', appId: 'web', app: 'Web', name: 'New', path: '/items/new', shots: { desktop: { file: 'c.png', links: [], issues: [] } } },
      { id: 'web/tab', appId: 'web', app: 'Web', name: 'Tab', path: '/?tab=x', shots: { desktop: { file: 'd.png', links: [], issues: [] } } },
    ],
  };
  const cov = computeCoverage(manifest);
  const routes = Object.fromEntries(cov.apps[0].routes.map((r) => [r.pattern, r]));
  assert.equal(routes['/items/[id]'].status, 'captured');
  assert.deepEqual(routes['/items/[id]'].screens, ['web/item'], 'static sibling does not count for the dynamic route');
  assert.equal(routes['/gone'].status, 'missing');
  assert.equal(cov.totals.percent, 75);
  const ui = uiMap(manifest)[0];
  assert.ok(ui.edges.some((e) => e.from === 'web/home' && e.to === 'web/item'));
});
