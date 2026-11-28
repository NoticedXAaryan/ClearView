import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { normalizeConfig } from '../src/config.mjs';
import { addComment, loadReview, updateComment } from '../src/review/store.mjs';
import { assetModels, runAsset } from '../src/agents/assets.mjs';
import { findPublicPatterns } from '../src/agents/section-references.mjs';
import { inspectCrawlerPolicy, readCrawlerPolicy } from '../src/analyze/crawler-policy.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=', 'base64');
const meta = { manifest: { screens: [], flows: [] } };
function setup(t, models = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-studio-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return normalizeConfig({ assets: { models }, apps: [{ name: 'Web', baseUrl: 'http://localhost:8000' }] }, root);
}
function asset(c, spec) {
  return addComment(c.review.dir, { screen: 'project/assets', kind: 'asset', text: 'Create the requested asset', asset: spec, links: ['https://example.com/ref'] });
}

test('a model receives selected evidence and a double click makes one asset', async (t) => {
  let calls = 0;
  const c = setup(t, { studio: { label: 'Local model', format: 'png', async generate({ brief }) {
    calls++; assert.match(brief, /example.com\/ref/);
    await new Promise((done) => setTimeout(done, 40)); return png;
  } } });
  assert.deepEqual(assetModels(c), [{ id: 'studio', label: 'Local model', format: 'png' }]);
  const task = asset(c, { model: 'studio', format: 'png' });
  const first = runAsset(c, task.id, 'generate', meta);
  await assert.rejects(runAsset(c, task.id, 'generate', meta), /already in progress/);
  const done = await first;
  assert.equal(done.state, 'review');
  assert.deepEqual(fs.readFileSync(path.join(c.review.dir, done.generatedAsset)), png);
  await runAsset(c, task.id, 'generate', meta);
  assert.equal(calls, 1);
  updateComment(c.review.dir, task.id, { status: 'open' }, meta);
  assert.equal(loadReview(c.review.dir).comments[0].generatedAsset, undefined);
});

test('ComfyUI submission can be collected after restart without queuing twice', async (t) => {
  let submitted = 0;
  const server = http.createServer(async (req, res) => {
    if (req.url === '/prompt') {
      let body = ''; for await (const chunk of req) body += chunk;
      assert.equal(JSON.parse(body).prompt['6'].inputs.text, 'Create the requested asset');
      submitted++; res.end('{"prompt_id":"job-1"}');
    } else if (req.url === '/history/job-1') res.end(JSON.stringify({ 'job-1': { outputs: { '9': { images: [{ filename: 'test.png', type: 'output' }] } } } }));
    else if (req.url.startsWith('/view?')) res.end(png);
    else res.writeHead(404).end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise((r) => server.close(r)));
  const c = setup(t, { image: { type: 'comfyui', url: 'http://127.0.0.1:' + server.address().port, workflow: 'workflow.json', textNode: '6', outputNode: '9' } });
  fs.writeFileSync(path.join(c.root,'workflow.json'), '{"6":{"inputs":{"text":""}}}');
  const task = asset(c, { format: 'png', model: 'image' });
  assert.equal((await runAsset(c, task.id, 'generate', meta)).generationJob, 'job-1');
  assert.equal((await runAsset(c, task.id, 'collect', meta)).state, 'review');
  assert.equal(submitted, 1);
});

test('GLB model import preserves binary bytes and rejects a mislabeled input', async (t) => {
  const c = setup(t);
  const task = asset(c, { format: 'glb', model: '' });
  const file = path.join(c.root, 'scene.glb');
  fs.writeFileSync(file, png);
  await assert.rejects(runAsset(c, task.id, 'import', meta, file), /format/);
  const json = Buffer.from('{"asset":{"version":"2.0"},"scene":0,"scenes":[{}]} '.padEnd(56));
  const glb = Buffer.alloc(20 + json.length);
  glb.write('glTF'); glb.writeUInt32LE(2,4); glb.writeUInt32LE(glb.length,8); glb.writeUInt32LE(json.length,12); glb.write('JSON',16); json.copy(glb,20);
  fs.writeFileSync(file, glb);
  const saved = await runAsset(c, task.id, 'import', meta, file);
  assert.deepEqual(fs.readFileSync(path.join(c.review.dir, saved.generatedAsset)), glb);
});

test('directory search sends only the query and retains official source links', async () => {
  const hits = await findPublicPatterns('pricing', async (url) => {
    assert.equal(url.hostname, 'wordpress.org'); assert.equal(url.searchParams.get('search'), 'pricing');
    return { ok: true, json: async () => [{ title: {rendered:'Plans &amp; pricing'}, link:'https://wordpress.org/patterns/pattern/pricing/' }, { title:{rendered:'Other'},link:'https://other.test/' }] };
  });
  assert.equal(hits.length, 1); assert.equal(hits[0].name,'Plans & pricing');
});

test('crawler policy matches search agents separately and observes allow exceptions', (t) => {
  const c = setup(t);
  fs.mkdirSync(c.outDir);
  fs.writeFileSync(path.join(c.outDir,'manifest.json'),JSON.stringify({screens:[{id:'web/x',appId:'web',url:'http://localhost:8000/x'}]}));
  const file=path.join(c.root,'robots.txt');
  fs.writeFileSync(file,'User-agent: *\nDisallow: /\nAllow: /x\nUser-agent: OAI-SearchBot\nDisallow: /x');
  inspectCrawlerPolicy(c,file);
  const rules=readCrawlerPolicy(c).web.screens['web/x'];
  assert.equal(rules.Googlebot.allowed,true); assert.equal(rules['OAI-SearchBot'].allowed,false);
});
