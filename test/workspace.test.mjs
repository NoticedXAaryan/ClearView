import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizeConfig } from '../src/config.mjs';
import { addComment, loadReview } from '../src/review/store.mjs';
import { prototype } from '../src/review/prototype.mjs';
import { setupConnection } from '../src/agents/integrations.mjs';
import { importSearchPerformance, readSearchPerformance } from '../src/analyze/search-performance.mjs';
import { processTree } from '../src/analyze/processes.mjs';
import { saveMobileReport } from '../src/analyze/mobile.mjs';
import { attachMobileScreen } from '../src/capture/android.mjs';

function workspace(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-review-workspace-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'app');
  fs.mkdirSync(root);
  const config = normalizeConfig({ apps: [{ id: 'web', name: 'Web', baseUrl: 'http://localhost:9999', publicOrigin: 'https://public.example' }], checks: { a11y: false, slowMs: 9000 } }, root);
  fs.mkdirSync(config.outDir);
  return config;
}

test('project connection setup and check settings preserve user choices', (t) => {
  const c = workspace(t);
  assert.equal(c.checks.a11y, false);
  assert.equal(c.checks.slowMs, 9000);
  const file = path.join(c.root, 'clearview.config.mjs');
  setupConnection('claude', file);
  const dest = path.join(c.root, '.mcp.json');
  assert.ok(JSON.parse(fs.readFileSync(dest)).mcpServers.clearview.args.includes(file));
  fs.writeFileSync(dest, '{"custom":true}');
  assert.match(setupConnection('claude', file), /existing/);
  assert.equal(fs.readFileSync(dest, 'utf8'), '{"custom":true}');
});

test('Search Console import matches captured public URLs and preserves a previous report on mismatch', (t) => {
  const c = workspace(t);
  const screens = ['home', 'private'].map((name) => ({ id: 'web/' + name, url: 'http://localhost:9999/' + name, appId: 'web', auth: name === 'private' ? 'member' : null }));
  fs.writeFileSync(path.join(c.outDir, 'manifest.json'), JSON.stringify({ screens }));
  const csv = path.join(c.root, 'Pages.csv');
  const head = 'Top pages,Clicks,Impressions,CTR,Position\r\n';
  fs.writeFileSync(csv, head + 'https://public.example/home,10,100,10%,4.2\r\nhttps://public.example/private,5,8,62%,3');
  const opts = { from: '2026-11-01', to: '2026-11-25' };
  assert.equal(importSearchPerformance(c, csv, opts), 1);
  assert.deepEqual(readSearchPerformance(c).web.screens, { 'web/home': { clicks: 10, impressions: 100, position: 4.2 } });
  fs.writeFileSync(csv, head);
  assert.throws(() => importSearchPerformance(c, csv, opts), /No captured/);
  assert.equal(readSearchPerformance(c).web.screens['web/home'].position, 4.2);
});

test('mobile imports retain test outcomes and accept an iOS PNG on any host', (t) => {
  const c = workspace(t);
  const report = saveMobileReport(c, { platform: 'ios', cases: [{ name: 'Settings', outcome: 'failed', log: 'discard' }] });
  assert.deepEqual(report.ios.tests, [{ name: 'Settings', outcome: 'failed' }]);
  assert.throws(() => saveMobileReport(c, { platform: 'ios', cases: [] }));
  const task = addComment(c.review.dir, { screen: 'mobile/ios', text: 'Compare Settings' });
  const file = path.join(c.root, 'screen.png');
  fs.writeFileSync(file, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=', 'base64'));
  assert.equal(attachMobileScreen(c, task.id, 'ios', { png: file }).attachments.length, 1);
});

test('one task can preview two independent changes and apply just one', (t) => {
  const c = workspace(t);
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore','pipe','pipe'] }).trim();
  git(c.root, 'init', '-b', 'main');
  git(c.root, 'config', 'user.name', 'Test');
  git(c.root, 'config', 'user.email', 'test@example.test');
  git(c.root, 'commit', '--allow-empty', '-m', 'base');
  const task = addComment(c.review.dir, { screen: 'web/home', device: 'phone', text: 'Prototype two changes' });
  prototype(c, 'start', task.id);
  const dir = c.root + '-preview-' + task.id;
  const gallery = path.join(dir, '.clearview');
  fs.mkdirSync(gallery);
  fs.writeFileSync(path.join(gallery, 'screen.png'), Buffer.from('preview fixture'));
  fs.writeFileSync(path.join(gallery, 'manifest.json'), JSON.stringify({ screens: [{ id: 'web/home', shots: { phone: { file: 'screen.png' } } }] }));
  prototype(c, 'compare', task.id);
  const note = loadReview(c.review.dir).comments.find((n) => n.id === task.id);
  assert.equal(fs.readFileSync(path.join(c.outDir, note.preview.file), 'utf8'), 'preview fixture');
  let first;
  for (const name of ['keep', 'omit']) {
    fs.writeFileSync(path.join(dir, name), name);
    git(dir, 'add', name);
    git(dir, 'commit', '-m', name);
    if (!first) first = git(dir, 'rev-parse', 'HEAD');
  }
  assert.match(prototype(c, 'inspect', task.id), /omit/);
  prototype(c, 'apply', task.id, first);
  assert.ok(fs.existsSync(path.join(c.root, 'keep')));
  assert.ok(!fs.existsSync(path.join(c.root, 'omit')));
  prototype(c, 'apply', task.id, 'all');
  assert.ok(fs.existsSync(path.join(c.root, 'omit')));
});

test('process snapshot keeps sibling PIDs distinct and omits unrelated trees', () => {
  const rows = [[1,0,'server'],[2,1,'worker'],[3,1,'worker'],[4,0,'other']].map(([pid,parent,name]) => ({ pid,parent,name }));
  assert.deepEqual(processTree(rows,1).map((p) => p.pid), [1,2,3]);
});
