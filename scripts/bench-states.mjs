#!/usr/bin/env node
// What observation costs: the same actions on the same page with recording off and on.
//   node scripts/bench-states.mjs [samples]
// Times are read inside the page, from the click until the next painted frame.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createRecorder, observeOptions, readRun } from '../src/capture/observe/recorder.mjs';
import { openProject } from '../src/project/index.mjs';

const samples = Number(process.argv[2]) || 40;
const made = [];
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-bench-')); made.push(d); return d; };
const pct = (list, p) => list.slice().sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];
const size = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).reduce((n, f) => { const s = fs.statSync(path.join(dir, f)); return n + (s.isFile() ? s.size : 0); }, 0) : 0;
const measure = `window.T=[];window.LONG=0;new PerformanceObserver(l=>{for(const e of l.getEntries())LONG+=e.duration}).observe({entryTypes:['longtask']});
document.addEventListener('click',e=>{const t=e.timeStamp;requestAnimationFrame(()=>setTimeout(()=>T.push(performance.now()-t)))},true);`;
const rows = (n) => Array.from({ length: n }, (_, i) => `<p>Row ${i}</p>`).join('');
const button = '<main id="m" data-cv-state="s0"><h1>Bench</h1><button id="b" data-cv-key="next">Next</button></main>';
const change = `let n=0;b.onclick=()=>{m.dataset.cvState='s'+(++n%3)};`;
const PAGES = {
  'small page': [button, change],
  '10,000 nodes': [button + `<div>${rows(9990)}</div>`, change],
  '2,000 controls': [button + `<div>${Array.from({ length: 2000 }, (_, i) => `<button data-cv-key="k${i}">Open ${i}</button>`).join('')}</div>`, change],
  'updates every frame': [button + '<p id="c">0</p>', change + `let k=0;(function f(){c.textContent=++k;requestAnimationFrame(f)})();`],
};

const browser = await chromium.launch();
async function run(body, script, on, clicks, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await context.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><title>B</title><body>${body}<script>${measure}${script}</script></body></html>` }));
  const outDir = temp();
  const app = { id: 'a', baseUrl: 'http://localhost:49997' };
  const recorder = on ? createRecorder({ outDir }, { subject: 'bench', name: 'Bench', appId: 'a', app, options: observeOptions(options), masks: [], mode: 'fixture', device: 'desktop' }) : null;
  await recorder?.attach(context);
  const page = await context.newPage();
  await page.goto('http://localhost:49997/');
  await page.waitForTimeout(300);
  const started = performance.now();
  for (let i = 0; i < clicks; i++) { await page.locator('#b').click(); await page.waitForTimeout(100); }
  const elapsed = performance.now() - started;
  const { T, LONG } = await page.evaluate(() => ({ T, LONG }));
  const cdp = await context.newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  const heap = (await cdp.send('Runtime.getHeapUsage')).usedSize;
  const f0 = performance.now();
  const states = await recorder?.finish();
  const result = { p50: pct(T, 0.5), p95: pct(T, 0.95), long: LONG, elapsed, heap, finish: performance.now() - f0, bytes: size(path.join(outDir, 'states')), states, outDir };
  await context.close();
  return result;
}

console.log(`${os.type()} ${os.release()} · ${os.cpus()[0].model.trim()} · Node ${process.version} · Chromium ${browser.version()} · ${samples} clicks each, 100 ms apart\n`);
console.log('Page | Click to paint p50/p95 off | on | Blocked main thread off | on | Page memory off | on | Saved');
const ms = (n) => `${n.toFixed(0)} ms`, mb = (n) => `${(n / 1048576).toFixed(1)} MB`;
for (const [name, [body, script]] of Object.entries(PAGES)) {
  const off = await run(body, script, false, samples), on = await run(body, script, true, samples);
  console.log(`${name} | ${ms(off.p50)} / ${ms(off.p95)} | ${ms(on.p50)} / ${ms(on.p95)} | ${ms(off.long)} | ${ms(on.long)} | ${mb(off.heap)} | ${mb(on.heap)} | ${mb(on.bytes)}, ${on.states.observations} observations, ${on.states.omitted} left out`);
}

// A long recording: size, reading time and answer time.
const long = await run(button, change, true, 400, { maxObservations: 300 });
const file = fs.readdirSync(path.join(long.outDir, 'states')).find((f) => f.endsWith('.js'));
const r0 = performance.now(); const saved = readRun(long.outDir, file.replace(/\.js$/, '')); const read = performance.now() - r0;
console.log(`\nLong recording: 400 actions, ${saved.observations.length} observations kept, ${saved.limits.omitted} reported as left out, ${mb(long.bytes)}, record file ${mb(fs.statSync(path.join(long.outDir, 'states', file)).size)}, read in ${ms(read)}`);
await browser.close();

// Answer time and size over that recording.
fs.writeFileSync(path.join(long.outDir, 'manifest.json'), JSON.stringify({ screens: [], apps: [], flows: [{ id: 'bench', name: 'Bench', steps: [], states: long.states }] }));
const project = openProject(null, { root: long.outDir });
project.ctx.outDir = long.outDir;
console.log('\nQuestion | p50 | p95 | Answer, bytes');
for (const [op, args] of [['states', { journey: 'bench' }], ['elements', { journey: 'bench' }], ['transitions', { journey: 'bench' }], ['diagnose', { journey: 'bench', budget: 600 }]]) {
  const times = []; let bytes = 0;
  for (let i = 0; i < 100; i++) { const t = performance.now(); const a = await project.run(op, args); times.push(performance.now() - t); bytes = Buffer.byteLength(JSON.stringify(a)); if (a.error) throw new Error(a.error.message); }
  console.log(`${op} | ${pct(times, 0.5).toFixed(1)} ms | ${pct(times, 0.95).toFixed(1)} ms | ${bytes}`);
}
for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
