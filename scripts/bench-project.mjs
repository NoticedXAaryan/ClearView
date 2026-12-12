#!/usr/bin/env node
// Measure the source index on generated projects, and the size of answers against reading the files they replace.
//   node scripts/bench-project.mjs [1000 10000 50000]
// Sizes are bytes; tokens are estimated as bytes / 4. Results depend on the machine, so it is printed with them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openProject } from '../src/project/index.mjs';

const sizes = process.argv.slice(2).map(Number).filter(Boolean);
const made = [];
const temp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-bench-')); made.push(d); return d; };
const pct = (list, p) => list.slice().sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];
const mb = (n) => Math.round(n / 1024 / 1024);

function generate(count) {
  const root = temp();
  const packages = Math.max(2, Math.round(count / 250));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'bench', private: true, workspaces: ['packages/*'] }));
  for (let p = 0; p < packages; p++) {
    const dir = path.join(root, 'packages', `p${p}`, 'src');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '../package.json'), JSON.stringify({ name: `@bench/p${p}`, exports: './src/index.ts', dependencies: p ? { [`@bench/p${p - 1}`]: '*' } : {} }));
    const each = Math.floor(count / packages) - 1;
    let index = '';
    for (let f = 0; f < each; f++) {
      index += `export { value${f} } from './f${f}';\n`;
      const from = f ? `import { value${f - 1} } from './f${f - 1}';` : p ? `import { value0 as value } from '@bench/p${p - 1}';` : '';
      fs.writeFileSync(path.join(dir, `f${f}.ts`), `${from}\n// A file of ordinary size.\nexport function value${f}(input: number) {\n  const rows = [1, 2, 3].map((x) => x * input);\n  return rows.reduce((a, b) => a + b, ${f ? `value${f - 1}(1)` : '0'});\n}\nexport const label${f} = 'item ${f}';\n`);
    }
    fs.writeFileSync(path.join(dir, 'index.ts'), index);
  }
  return root;
}

console.log(`${os.type()} ${os.release()} · ${os.cpus()[0].model.trim()} · Node ${process.version}`);
for (const size of sizes.length ? sizes : [1000, 10000]) {
  const root = generate(size);
  const project = openProject(null, { root });
  let peak = 0, worst = 0, last = performance.now();
  const timer = setInterval(() => { const now = performance.now(); worst = Math.max(worst, now - last - 20); last = now; peak = Math.max(peak, process.memoryUsage().rss); }, 20);
  const cold = await project.scan();
  const warm = await project.scan();
  fs.appendFileSync(path.join(root, 'packages/p1/src/f5.ts'), '\nexport const edited = 1;\n');
  const edit = await project.scan();
  clearInterval(timer);
  const q0 = performance.now(); await project.run('summary'); const first = performance.now() - q0;
  const times = [];
  for (let i = 0; i < 40; i++) { const t = performance.now(); await project.run('impact', { target: `packages/p1/src/f${i}.ts` }); await project.run('find', { query: `value${i}` }); times.push((performance.now() - t) / 2); }
  const disk = fs.readdirSync(project.ctx.dir, { recursive: true }).reduce((n, f) => { const s = fs.statSync(path.join(project.ctx.dir, f)); return n + (s.isFile() ? s.size : 0); }, 0);
  // The same work as a server does it: how long could a request have waited?
  const server = openProject(null, { root, background: true });
  let wait = 0, then = performance.now();
  const beat = setInterval(() => { const now = performance.now(); wait = Math.max(wait, now - then - 20); then = now; }, 20);
  fs.appendFileSync(path.join(root, 'packages/p1/src/f6.ts'), '\nexport const edited = 1;\n');
  const away = performance.now();
  await server.scan({ fresh: true });
  const awayMs = performance.now() - away;
  clearInterval(beat);
  const saved = [];
  for (let i = 0; i < 40; i++) { const t = performance.now(); await project.run('impact', { target: `packages/p1/src/f${i}.ts`, fresh: 'saved' }); saved.push(performance.now() - t); }
  console.log(`  saved-index impact p50 ${pct(saved, 0.5).toFixed(1)} ms p95 ${pct(saved, 0.95).toFixed(1)} ms; full scan from the server ${Math.round(awayMs)} ms with a longest pause of ${Math.round(wait)} ms`);
  console.log(`${cold.index.counts.files} files: cold ${cold.stats.ms.total} ms, unchanged ${warm.stats.ms.total} ms (${warm.stats.parsed} parsed), one edit ${edit.stats.ms.total} ms (${edit.stats.parsed} parsed), first answer ${Math.round(first)} ms, answer checked against current files p50 ${pct(times, 0.5).toFixed(1)} ms p95 ${pct(times, 0.95).toFixed(1)} ms, longest pause ${Math.round(worst)} ms, peak memory ${mb(peak)} MB, disk ${mb(disk)} MB for ${fs.readdirSync(project.ctx.dir).filter((f) => f.startsWith('s_')).length} snapshots`);
}

// Context cost on the fixture. The baseline is the files a person would have to read to reach the same answer.
const root = temp();
fs.cpSync('test/fixtures/shop', root, { recursive: true });
const project = openProject(null, { root });
await project.scan();
const read = (files) => files.reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
const all = project.snapshot().files.filter((f) => ['source', 'test'].includes(f.category)).map((f) => f.path);
const manifests = project.snapshot().files.map((f) => f.path).filter((f) => /package\.json|pnpm-workspace/.test(f));
const list = Buffer.byteLength(project.snapshot().files.map((f) => f.path).join('\n'));
const cases = [
  ['What is in this repository?', manifests, 'summary', {}, (a) => a.targets.length === 5 && a.conflicts.length === 1],
  ['Who uses the status badge?', all, 'impact', { target: 'packages/ui/src/StatusBadge.ts' }, (a) => a.direct.length === 2],
  ['Who uses the SDK?', all, 'impact', { target: 'packages/sdk/src/index.ts' }, (a) => a.direct.length === 1],
  ['How does the order page reach its table?', ['apps/store/src/router.ts', 'apps/store/src/OrderDetail.vue', 'packages/sdk/src/index.ts', 'services/orders/src/server.ts', 'services/orders/src/orders.ts', 'services/orders/src/repository.ts', 'services/orders/migrations/001_orders.sql'], 'path', { from: '/orders/:id', to: 'orders' }, (a) => a.path.length === 7],
];
console.log('\nQuestion | Files read, bytes | Answer, bytes | Change | Correct');
for (const [question, files, op, args, ok] of cases) { const before = list + read(files); const answer = await project.run(op, args); const after = Buffer.byteLength(JSON.stringify(answer)); console.log(`${question} | ${before} | ${after} | ${Math.round(100 * (after - before) / before)}% | ${ok(answer) ? 'yes' : 'NO'}`); }
// The same comparison on this checkout, where files have ordinary sizes. The baseline reads the target and its direct users.
const own = openProject(null, { root: process.cwd() });
own.ctx.dir = path.join(temp(), 'project');
await own.scan();
const names = Buffer.byteLength(own.snapshot().files.map((f) => f.path).join('\n'));
for (const target of ['src/review/store.mjs', 'src/discover/index.mjs', 'src/explain.mjs']) {
  const answer = await own.run('impact', { target, depth: 1 });
  const before = names + [target, ...answer.direct.map((d) => d.path)].reduce((n, f) => n + fs.statSync(f).size, 0);
  const after = Buffer.byteLength(JSON.stringify(answer));
  const truth = own.snapshot().files.filter((f) => ['source', 'test'].includes(f.category) && !f.path.startsWith('test/') && /\.mjs$/.test(f.path) && f.path !== target && new RegExp(`from '[./\\w-]*${path.basename(target).replace('.', '\\.')}'`).test(fs.readFileSync(f.path, 'utf8')) && answer.direct.some((d) => d.path === f.path)).length;
  console.log(`This checkout: who uses ${target}? | ${before} | ${after} | ${Math.round(100 * (after - before) / before)}% | ${truth === answer.direct.length ? 'yes' : `${truth} of ${answer.direct.length} confirmed by text search`}`);
}
for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
