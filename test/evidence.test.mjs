import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { watchSource } from '../src/capture/watch.mjs';
import { audit } from '../src/analyze/audit.mjs';
import { attachAndroidScreen } from '../src/capture/android.mjs';
import { mcpTools } from '../src/agents/mcp.mjs';
import { addComment, loadReview } from '../src/review/store.mjs';

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-evidence-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, outDir: root, name: 'Demo', devices: {}, apps: [], review: { dir: path.join(root, 'review') } };
}

test('empty audit has no passing scores and MCP can expand the compact result', async (t) => {
  const config = workspace(t);
  const report = await audit(config, { links: false, deps: false, secrets: false });
  assert.equal(report.overall, null);
  assert.ok(Object.values(report.scores).every((v) => v === null));
  const tool = mcpTools(config).clearview_health;
  const summary = JSON.parse(tool.run().content[0].text);
  assert.equal(summary.generatedAt, report.generatedAt);
  assert.deepEqual(summary.scores, report.scores);
  assert.ok(!('site' in summary));
  assert.deepEqual(JSON.parse(tool.run({ full: true }).content[0].text), report);
});

test('Android screenshot import preserves the image on its task and rejects incomplete output', (t) => {
  const config = workspace(t);
  const note = addComment(config.review.dir, { screen: 'android/settings', text: 'Check the switch label' });
  const png = path.join(config.root, 'screen.png');
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=', 'base64');
  fs.writeFileSync(png, bytes);
  const task = attachAndroidScreen(config, note.id, { png });
  assert.deepEqual(fs.readFileSync(path.join(config.review.dir, task.attachments[0])), bytes);
  fs.writeFileSync(png, bytes.subarray(0, 24));
  assert.throws(() => attachAndroidScreen(config, note.id, { png }), /complete PNG/);
  assert.equal(loadReview(config.review.dir).comments[0].attachments.length, 1);
});

test('watch captures a save during refresh and ignores unchanged files', { timeout: 3000 }, async (t) => {
  const config = workspace(t);
  const file = path.join(config.root, 'source');
  fs.writeFileSync(file, 'initial');
  const controller = new AbortController();
  const values = [];
  const stop = setTimeout(() => controller.abort(), 500);
  try {
    await watchSource(file, async () => {
      values.push(fs.readFileSync(file, 'utf8'));
      if (values.length === 1) fs.writeFileSync(file, 'changed during capture');
    }, { signal: controller.signal, interval: 10 });
  } finally { clearTimeout(stop); }
  assert.deepEqual(values, ['initial', 'changed during capture']);
});

