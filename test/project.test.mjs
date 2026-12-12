// The project index against checked-in expected answers. Expected values are written by hand, never from detector output.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { openProject } from '../src/project/index.mjs';
import { ignoreRules, inventorySync, isSensitive } from '../src/project/inventory.mjs';
import { describeProject } from '../src/project/packages.mjs';
import { parseFile, splitUrl, sqlReferences } from '../src/project/parse.mjs';
import { parseJsonc, pathFit } from '../src/project/graph.mjs';
import { fit } from '../src/project/query.mjs';
import { detectApps, previewSetup, renderConfig } from '../src/setup.mjs';
import { mapInfrastructure } from '../src/map/infra.mjs';
import { discoverApp } from '../src/discover/index.mjs';
import { readLockfile } from '../src/project/lockfile.mjs';

const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
function project(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-project-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  write(dir, files);
  return dir;
}
function write(dir, files) {
  for (const [rel, value] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  }
}
function shop(t) { const dir = project(t); fs.cpSync(path.join(fx, 'shop'), dir, { recursive: true }); return dir; }
const normal = ({ scannedAt, ...index }) => JSON.stringify({ ...index, files: index.files.map(({ mtime, ...f }) => f) });
const describe = (dir) => describeProject(dir, inventorySync(dir).files);

test('truth set: exact members, scoped identities, shared port and declared edges', async (t) => {
  const dir = shop(t);
  const p = openProject(null, { root: dir });
  const { index } = await p.scan();
  assert.deepEqual(index.workspaces[0].members, ['pkg:apps/admin', 'pkg:apps/store', 'pkg:packages/sdk', 'pkg:packages/ui', 'pkg:services/orders']);
  assert.deepEqual(index.workspaces[0].excluded, ['pkg:examples/old']);
  assert.deepEqual(index.targets.map((x) => [x.id, x.framework, x.router]), [
    ['target:apps/admin#web', 'Vue', null], ['target:apps/store#web', 'Vue', 'vue-router'], ['target:packages/sdk#library', null, null],
    ['target:packages/ui#library', 'Vue', null], ['target:services/orders#api', 'Express', null],
  ]);
  assert.deepEqual(index.conflicts, [{ kind: 'port', port: 5173, targets: ['target:apps/admin#web', 'target:apps/store#web'] }]);
  assert.deepEqual(index.declared.map((e) => [e.from, e.to, e.scope]), [['pkg:apps/admin', 'pkg:packages/ui', 'runtime'], ['pkg:apps/store', 'pkg:packages/sdk', 'runtime'], ['pkg:apps/store', 'pkg:packages/ui', 'runtime']]);
  assert.equal(index.counts.files, index.counts.parsed + index.counts.metadata + index.counts.skipped + index.counts.failed + index.counts.pending);
  const again = await p.scan();
  assert.equal(again.stats.parsed, 0, 'a second scan reparses nothing');
  assert.equal(normal(again.index), normal(index));
});

test('setup, map and scan agree, and setup never invents a server', (t) => {
  const dir = shop(t);
  const apps = detectApps(dir);
  assert.deepEqual(apps.map((a) => [a.id, a.port, a.framework]), [['ops-web', 5173, 'auto'], ['shop-web', 5173, 'vue-router']]);
  assert.match(renderConfig(dir, apps, []), /also claimed by @shop\/web/);
  const map = mapInfrastructure(dir);
  assert.deepEqual(map.nodes.filter((n) => n.kind === 'app').map((n) => n.dir).sort(), ['apps/admin', 'apps/store', 'services/orders']);
  assert.ok(!map.nodes.some((n) => n.dir === 'examples/old'));
  assert.ok(!JSON.stringify(map.edges).includes('reads/writes'), 'a driver is not proof of table access');
  const empty = project(t);
  assert.deepEqual(detectApps(empty), []);
  assert.ok(!renderConfig(empty, [], []).includes("baseUrl: 'http://localhost:3000'"));
  assert.deepEqual(discoverApp({ discover: { dir: path.join(dir, 'apps/store') } }).map((r) => r.pattern), ['/', '/orders/:id']);
});

test('setup preview writes nothing and leaves an existing config alone', (t) => {
  const dir = shop(t);
  assert.deepEqual(previewSetup(dir).writes, ['clearview.config.mjs', '.gitignore']);
  assert.ok(!fs.existsSync(path.join(dir, 'clearview.config.mjs')));
  write(dir, { 'clearview.config.mjs': '// keep me\nexport default { name: process.env.X, apps: [] };\n' });
  const p = previewSetup(dir, { apps: ['shop-web'] });
  assert.equal(p.existing, 'clearview.config.mjs');
  assert.match(p.fragment, /shop-web/);
  assert.ok(!p.fragment.includes('ops-web'));
  assert.match(fs.readFileSync(path.join(dir, 'clearview.config.mjs'), 'utf8'), /keep me/);
});

test('purpose comes from evidence: app, library, tool dependency, several targets', (t) => {
  const kinds = (files) => describe(project(t, files)).targets.map((x) => [x.kind, x.framework]);
  assert.deepEqual(kinds({ 'package.json': { name: 'a', dependencies: { vue: '3' }, devDependencies: { vite: '7' }, scripts: { dev: 'vite' } }, 'index.html': '' }), [['web', 'Vue']]);
  assert.deepEqual(kinds({ 'package.json': { name: 'lib', main: 'dist/a.js', devDependencies: { vite: '7' }, scripts: { build: 'vite build' } }, 'vite.config.ts': 'export default { build: { lib: { entry: "src/a.ts" } } }' }), [['library', null]]);
  assert.deepEqual(kinds({ 'package.json': { name: 'demo', devDependencies: { next: '12' } } }), [], 'a tool dependency alone is not an app');
  assert.deepEqual(kinds({}), []);
  assert.deepEqual(kinds({ 'package.json': { name: 'multi', bin: './cli.js', exports: './index.js', dependencies: { express: '5' }, scripts: { start: 'node server.js' } }, 'server.js': 'app.listen(1)', 'cli.js': '', 'index.js': '' }).map(([k]) => k), ['api', 'cli']);
});

test('broken projects still give a usable, explained answer', async (t) => {
  const dir = project(t, {
    'pnpm-workspace.yaml': 'packages: ["apps/*"', 'apps/a/package.json': '{ broken', 'apps/b/package.json': { name: 'same' }, 'apps/c/package.json': { name: 'same' }, 'apps/d/package.json': { dependencies: { same: 'workspace:*' } },
    'src/bad.ts': 'export const = ;;; {{{', 'src/good.ts': 'export const ok = 1;',
  });
  const { index } = await openProject(null, { root: dir }).scan();
  const kinds = index.diagnostics.map((d) => d.kind);
  for (const k of ['invalid-workspace', 'invalid-manifest', 'duplicate-package-name', 'unresolved-local-dependency']) assert.ok(kinds.includes(k), k);
  assert.equal(new Set(index.packages.map((p) => p.id)).size, index.packages.length);
  assert.equal(index.files.find((f) => f.path === 'src/bad.ts').outcome, 'failed');
  assert.ok(index.symbols.some(([, name]) => name === 'ok'));
});

test('workspace rules: npm objects, nested workspaces, conflicts and excluded packages', (t) => {
  const dir = project(t, {
    'package.json': { name: 'root', workspaces: { packages: ['packages/*', '!packages/skip'] } }, 'packages/one/package.json': { name: 'one' }, 'packages/skip/package.json': { name: 'skip' }, 'other/package.json': { name: 'other' },
    'packages/one/inner/package.json': { name: 'inner-root', workspaces: ['p/*'] }, 'packages/one/inner/p/x/package.json': { name: 'x', dependencies: { one: '*' } },
  });
  const p = describe(dir);
  const as = Object.fromEntries(p.packages.map((x) => [x.dir, x.membership]));
  assert.deepEqual(as, { '.': 'root', other: 'undeclared', 'packages/one': 'member', 'packages/one/inner': 'root', 'packages/one/inner/p/x': 'member', 'packages/skip': 'excluded' });
  assert.equal(p.edges.length, 0, 'a name in another workspace is not a local link');
  write(dir, { 'pnpm-workspace.yaml': 'packages:\n  - other\n' });
  const q = describe(dir);
  assert.ok(q.diagnostics.some((d) => d.kind === 'workspace-conflict'));
  assert.deepEqual(q.workspaces[0].members, ['pkg:other']);
});

test('other ecosystems are recognised without claiming deep support', async (t) => {
  const dir = project(t, {
    'api/pyproject.toml': '[project]\nname = "orders-api"\ndependencies = ["fastapi"]\n', 'api/app/__init__.py': '', 'api/app/main.py': 'from fastapi import FastAPI\nfrom app.routes import orders\napp = FastAPI()\napp.include_router(orders.router, prefix="/api")\n',
    'api/app/routes/__init__.py': '', 'api/app/routes/orders.py': 'from fastapi import APIRouter\nfrom app.store import find\nrouter = APIRouter(prefix="/orders")\n\n@router.get("/{order_id}")\nasync def read_order(order_id: str):\n    return find(order_id)\n',
    'api/app/store.py': 'def find(order_id):\n    return db.execute("SELECT id FROM orders WHERE id = %s", [order_id])\n',
    'worker/go.mod': 'module example.test/worker\n', 'worker/main.go': 'package main\n', 'crate/Cargo.toml': '[package]\nname = "tiny"\n', 'crate/src/lib.rs': '',
    'web/package.json': { name: 'web', dependencies: { react: '19' }, devDependencies: { vite: '7' }, scripts: { dev: 'vite' } },
  });
  const p = openProject(null, { root: dir });
  const { index } = await p.scan();
  assert.deepEqual(index.targets.map((x) => [x.id, x.framework]), [['target:api#api', 'fastapi'], ['target:crate#library', null], ['target:web#web', 'React'], ['target:worker#program', null]]);
  assert.deepEqual(index.endpoints.map((e) => `${e.method} ${e.route}`), ['GET /api/orders/:order_id']);
  const route = await p.run('path', { from: index.endpoints[0].id, to: 'orders' });
  assert.deepEqual(route.path.map((s) => s.name), ['read_order', 'find', 'orders']);
  assert.deepEqual(index.counts.unparsedLanguages, ['go', 'rust']);
});

test('ignore rules, sensitive files, links and nested repositories stay outside', async (t) => {
  const marker = 'SENTINEL_VALUE_7f3a';
  const dir = project(t, {
    '.gitignore': '/private/\n*.log\n!keep.log\nnested/*\n!nested/yes.ts\n', 'private/notes.ts': `export const a = "${marker}";`, 'x.log': marker, 'keep.log': '', 'nested/no.ts': 'export const no = 1', 'nested/yes.ts': 'export const yes = 1',
    '.env': `TOKEN=${marker}`, '.env.example': 'TOKEN=\n', 'server.pem': marker, 'app.secrets.json': marker, 'sub/.git/HEAD': 'ref', 'sub/a.ts': 'export const other = 1',
    'src/a.ts': `const key = "${marker}"; export const url = () => fetch("https://user:${marker}@api.example.test/v1/x?token=${marker}"); process.env.TOKEN; fetch("/hooks/${marker}9988776655aa");`,
    'package.json': { name: 'a', dependencies: { lib: `https://${marker}@registry.example.test/lib.tgz` }, scripts: { dev: `TOKEN=${marker} node src/a.ts` } },
  });
  try { fs.symlinkSync(dir, path.join(dir, 'loop'), 'junction'); } catch { /* links need rights on some systems */ }
  const p = openProject(null, { root: dir });
  const { index } = await p.scan();
  const paths = index.files.map((f) => f.path);
  assert.ok(paths.includes('nested/yes.ts') && paths.includes('keep.log'));
  for (const gone of ['private/notes.ts', 'x.log', 'nested/no.ts', 'sub/a.ts']) assert.ok(!paths.includes(gone), gone);
  assert.ok(index.pruned.some((x) => x.path === 'sub' && x.reason === 'nested-repository'));
  assert.equal(index.files.find((f) => f.path === '.env').reason, 'sensitive');
  const everything = fs.readdirSync(p.ctx.dir, { recursive: true }).map((f) => path.join(p.ctx.dir, f)).filter((f) => fs.statSync(f).isFile()).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  assert.ok(!everything.includes(marker), 'no secret value reaches the index');
  assert.ok(!everything.includes(JSON.stringify(dir).slice(1, -1)), 'no absolute path reaches the index');
  assert.deepEqual(index.settings.map((s) => [s.name, s.declaredIn]), [['TOKEN', ['.env.example']]]);
  assert.ok(isSensitive('id_ed25519') && !isSensitive('.env.example') && !isSensitive('secrets.ts'));
  assert.equal(ignoreRules('a/**/b')[0].match.test('a/x/y/b'), true);
});

test('impact: a UI edit reaches both apps, an SDK edit only the store, a README nothing', async (t) => {
  const p = openProject(null, { root: shop(t) });
  await p.scan();
  const ui = await p.run('impact', { target: 'packages/ui/src/StatusBadge.ts' });
  assert.deepEqual(ui.direct.map((d) => d.path), ['apps/admin/src/main.ts', 'apps/store/src/OrderDetail.vue']);
  assert.deepEqual(ui.apps.map((a) => a.name), ['@ops/web', '@shop/web']);
  assert.equal(ui.next.command, 'pnpm --filter @shop/ui test');
  assert.ok(ui.direct.every((d) => d.e && d.at));
  const sdk = await p.run('impact', { target: 'packages/sdk/src/index.ts' });
  assert.deepEqual(sdk.apps.map((a) => a.name), ['@shop/web']);
  const button = await p.run('impact', { target: 'packages/ui/src/Button.ts' });
  assert.equal(button.direct.length + button.possible.length, 0, 'importing one name from an index file does not use the others');
  const readme = await p.run('impact', { target: 'README.md' });
  assert.equal(readme.direct.length + readme.apps.length, 0);
  const evidence = await p.run('explain', { target: ui.direct[0].e });
  assert.equal(evidence.evidence.path, ui.direct[0].path);
  assert.ok(ui.unknown.some((u) => /run time/.test(u)), 'the dynamic import is a visible gap');
});

test('incremental scans match fresh scans after edits, deletes, alias changes and a restored file', async (t) => {
  const dir = shop(t);
  const p = openProject(null, { root: dir });
  await p.scan();
  const same = async (label) => {
    const warm = await p.scan();
    const cold = await openProject(null, { root: dir }).scan({ fresh: true, write: false });
    assert.equal(normal(warm.index), normal(cold.index), label);
    return warm;
  };
  const main = path.join(dir, 'apps/admin/src/main.ts');
  fs.writeFileSync(main, 'export {};\n');
  const edited = await same('edit');
  assert.equal(edited.stats.parsed, 1);
  let pkg = await p.run('explain', { target: '@shop/ui' });
  assert.deepEqual(pkg.usedBy.map((u) => [u.name, u.imports, u.declared]), [['@ops/web', false, 'runtime'], ['@shop/web', true, 'runtime']], 'the import is gone, the declaration stays');

  write(dir, { 'apps/store/src/v2/router.ts': 'export const router = {};', 'apps/store/tsconfig.json': '{"compilerOptions":{"paths":{"~/*":["./src/v2/*"]}}}' });
  const aliased = await same('alias');
  assert.equal(aliased.stats.parsed, 1, 'the importer itself is not reparsed');
  assert.ok(aliased.index.edges.some((e) => e.from === 'file:apps/store/src/main.ts' && e.to === 'file:apps/store/src/v2/router.ts'));

  const badge = path.join(dir, 'packages/ui/src/StatusBadge.ts');
  const text = fs.readFileSync(badge, 'utf8');
  fs.rmSync(badge);
  await same('delete');
  const gone = await p.run('impact', { target: 'packages/ui/src/StatusBadge.ts' });
  assert.ok(gone.direct.some((d) => d.path === 'apps/store/src/OrderDetail.vue' && d.former), 'former users of a deleted file are still reported');
  fs.writeFileSync(badge, text);
  const restored = await same('restore');
  assert.ok((await p.run('changes', { since: 's_0000000000000000' })).error.code === 'unknown-snapshot');
  assert.equal((await p.run('changes', { since: restored.index.snapshot })).answer, 'Nothing changed.');
});

test('a cancelled, limited or damaged index never replaces a good one', async (t) => {
  const dir = shop(t);
  const p = openProject(null, { root: dir });
  const { index } = await p.scan();
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(p.scan({ signal: abort.signal }), { code: 'CANCELLED' });
  assert.equal(p.snapshot().snapshot, index.snapshot);
  fs.appendFileSync(path.join(dir, 'README.md'), '\nmore\n');
  const next = await p.scan();
  fs.writeFileSync(path.join(p.ctx.dir, next.index.snapshot, 'index.json'), '{ damaged');
  assert.equal(p.snapshot().snapshot, index.snapshot, 'falls back to the previous generation');
  assert.equal((await p.scan()).index.snapshot, next.index.snapshot, 'and recovers on the next scan');
  const limited = await openProject({ ...fakeConfig(dir), project: { maxFiles: 5 } }).scan({ write: false });
  assert.equal(limited.index.complete, false);
  assert.equal(limited.index.stopped, 'file-limit');
  assert.ok(!fs.readdirSync(p.ctx.dir).some((f) => f.startsWith('.staging')));
});
const fakeConfig = (root) => ({ root, outDir: path.join(root, '.clearview'), name: 'x', apps: [], flows: [], review: { dir: path.join(root, 'clearview-review') } });

test('the same project gives the same index in another folder', async (t) => {
  const a = await openProject(null, { root: shop(t) }).scan({ write: false });
  const b = await openProject(null, { root: shop(t) }).scan({ write: false });
  const strip = (i) => normal(i).replace(/"name":"cv-project-[^"]+"/g, '"name":"x"');
  assert.equal(strip(a.index), strip(b.index));
});

test('feature path: route to component, request, endpoint, handler and table, and back', async (t) => {
  const p = openProject(null, { root: shop(t) });
  await p.scan();
  const there = await p.run('path', { from: '/orders/:id', to: 'orders' });
  assert.deepEqual(there.path.map((s) => s.kind), ['file', 'symbol', 'request', 'endpoint', 'symbol', 'symbol', 'table']);
  assert.equal(there.path[4].name, 'getOrder');
  assert.equal(there.weakestBasis, 'inferred', 'source alone does not prove the request was answered there');
  const table = await p.run('explain', { target: 'table:orders' });
  const routes = table.reachedFrom.filter((x) => x.kind === 'route').map((x) => x.id);
  assert.deepEqual(routes, ['route:apps/store#/orders/:id'], 'admin shares the badge but not the request');
  const endpoint = await p.run('explain', { target: 'GET /api/orders/:id' });
  assert.deepEqual(endpoint.middleware, ['requireStaff']);
  const server = await p.run('impact', { target: 'services/orders/src/repository.ts' });
  assert.ok(server.possible.some((x) => x.path === 'apps/store/src/OrderDetail.vue' && x.overHttp));
});

test('two services with the same route stay ambiguous until a proxy or port settles it', async (t) => {
  const service = (port) => `import express from 'express';\nconst app = express();\napp.get('/api/orders/:id', function read(req, res) {});\napp.listen(${port});\n`;
  const dir = project(t, {
    'a/package.json': { name: 'a', dependencies: { express: '5' }, scripts: { start: 'node s.js' } }, 'a/s.js': service(4001), 'b/package.json': { name: 'b', dependencies: { express: '5' }, scripts: { start: 'node s.js' } }, 'b/s.js': service(4002),
    'web/package.json': { name: 'web', dependencies: { vue: '3' }, devDependencies: { vite: '7' }, scripts: { dev: 'vite' } }, 'web/src/x.js': 'export const go = (id) => fetch(`/api/orders/${id}`);',
  });
  const p = openProject(null, { root: dir });
  const before = (await p.scan()).index.requests[0];
  assert.equal(before.match, 'ambiguous');
  assert.equal(before.candidates.length, 2);
  write(dir, { 'web/vite.config.js': "export default { server: { proxy: { '/api': { target: 'http://localhost:4002' } } } };" });
  const after = (await p.scan()).index.requests[0];
  assert.deepEqual(after.candidates, ['endpoint:b#GET /api/orders/:id']);
  assert.equal(pathFit('/orders/current', '/orders/:id'), 1);
  assert.equal(pathFit('/orders/:param', '/orders/:id'), 2);
  assert.equal(pathFit('/orders', '/orders/:id'), 0);
});

test('why is this installed: each app shows its own version and parent chain', async (t) => {
  const dir = project(t, {
    'pnpm-workspace.yaml': 'packages: ["apps/*"]\n', 'apps/a/package.json': { name: 'a', dependencies: { tool: '^1.0.0', wrap: '^1.0.0' } }, 'apps/b/package.json': { name: 'b', dependencies: { wrap: '^1.0.0' } },
    'pnpm-lock.yaml': `lockfileVersion: '9.0'\nimporters:\n  apps/a:\n    dependencies:\n      tool: { specifier: ^1.0.0, version: 1.2.0 }\n      wrap: { specifier: ^1.0.0, version: 1.0.0 }\n  apps/b:\n    dependencies:\n      wrap: { specifier: ^1.0.0, version: 1.0.0 }\npackages:\n  tool@1.2.0: { resolution: { integrity: sha512-hidden } }\nsnapshots:\n  tool@1.2.0: {}\n  tool@2.0.0: {}\n  wrap@1.0.0:\n    dependencies: { tool: 2.0.0 }\n`,
  });
  const p = openProject(null, { root: dir });
  await p.scan();
  const why = await p.run('why', { dependency: 'tool' });
  assert.deepEqual(why.results.map((r) => [r.package, r.versions.map((v) => [v.version, v.via.join()])]), [['a', [['1.2.0', ''], ['2.0.0', 'wrap']]], ['b', [['2.0.0', 'wrap']]]]);
  assert.ok(!JSON.stringify(p.snapshot()).includes('sha512'));
  fs.rmSync(path.join(dir, 'pnpm-lock.yaml'));
  await p.scan();
  assert.ok((await p.run('why', { dependency: 'tool' })).unknown.some((u) => /No supported lockfile/.test(u)));
  const npm = project(t, { 'package.json': { name: 'r', dependencies: { x: '1' } }, 'package-lock.json': { packages: { '': { dependencies: { x: '1' } }, 'node_modules/x': { version: '1.0.1', dependencies: { y: '1' }, resolved: 'https://token@host/x.tgz' }, 'node_modules/y': { version: '1.5.0' } } } });
  const lock = readLockfile(npm, describe(npm));
  assert.deepEqual(lock.importers['pkg:.'].tree.y, [{ version: '1.5.0', via: ['x'], parents: 1 }]);
  assert.ok(!JSON.stringify(lock).includes('token'));
});

test('answers fit their budget, keep uncertainty and page without mixing snapshots', async (t) => {
  const dir = shop(t);
  const p = openProject(null, { root: dir });
  await p.scan();
  for (const budget of [250, 400, 600, 1800]) {
    const a = await p.run('impact', { target: 'packages/ui/src/tokens.ts', budget });
    assert.ok(Math.ceil(Buffer.byteLength(JSON.stringify(a)) / 4) <= budget || a.error?.code === 'budget-too-small', `budget ${budget}`);
    if (a.truncated) assert.ok(a.omitted);
    if (!a.error) assert.ok(Array.isArray(a.unknown));
  }
  const tiny = await p.run('summary', { budget: 40 });
  assert.equal(tiny.error.code, 'budget-too-small');
  assert.ok(tiny.error.minimum > 40);
  const first = await p.run('find', { query: 'order', limit: 3 });
  const second = await p.run('find', { query: 'order', limit: 3, cursor: first.nextCursor });
  assert.equal(new Set([...first.results, ...second.results].map((r) => r.id)).size, 6);
  assert.equal((await p.run('find', { query: 'badge', limit: 3, cursor: first.nextCursor })).error.code, 'invalid-cursor');
  write(dir, { 'new.ts': 'export const order = 1;' });
  await p.scan();
  assert.equal((await p.run('find', { query: 'order', limit: 3, cursor: first.nextCursor })).error.code, 'stale-cursor');
  assert.equal(fit({ a: 1, unknown: [] }, 0).a, 1);
});

test('search respects scope and offers the other apps after a miss', async (t) => {
  const p = openProject(null, { root: shop(t) });
  await p.scan();
  const miss = await p.run('find', { query: 'OrderDetail', scope: '@ops/web' });
  assert.equal(miss.results.length, 0);
  assert.ok(miss.elsewhere > 0);
  assert.deepEqual(miss.next, { action: 'find', query: 'OrderDetail', scope: 'all' });
  assert.equal((await p.run('find', { query: 'x', scope: 'nowhere' })).error.code, 'unknown-scope');
  assert.equal((await p.run('explain', { target: 'nothing-here' })).error.code, 'not-found');
  assert.equal((await openProject(null, { root: project(t) }).run('summary')).error.code, 'no-index');
});

test('corrections survive a rescan and a deleted cache, and are orphaned rather than moved', async (t) => {
  const dir = shop(t);
  const p = openProject(null, { root: dir });
  await p.scan();
  p.correct('target:apps/store#web', { url: 'http://localhost:6001/' });
  assert.throws(() => p.correct('target:apps/store#web', { url: 'http://user:pw@localhost/' }), /sign-in details/);
  fs.rmSync(p.ctx.dir, { recursive: true });
  await p.scan();
  assert.equal((await p.run('explain', { target: 'target:apps/store#web' })).targets[0].addresses[0].url, 'http://localhost:6001');
  fs.renameSync(path.join(dir, 'apps/store'), path.join(dir, 'apps/shopfront'));
  const { index } = await p.scan();
  assert.equal(index.corrections[0].status, 'orphaned');
  assert.ok(!index.targets.some((x) => x.corrected));
});

test('changed files come from Git, including renames and untracked files', async (t) => {
  const dir = shop(t);
  const git = (...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' });
  assert.equal((await openAndScan(dir)).result.error.code, 'no-git');
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'base');
  fs.appendFileSync(path.join(dir, 'packages/ui/src/StatusBadge.ts'), '// edit\n');
  git('mv', 'packages/ui/src/Button.ts', 'packages/ui/src/Push.ts');
  write(dir, { 'apps/store/src/new file.ts': 'export const fresh = 1;' });
  const { result } = await openAndScan(dir);
  assert.deepEqual(result.changes.map((c) => [c.state, c.group, c.path]).sort(), [['added', 'untracked', 'apps/store/src/new file.ts'], ['modified', 'unstaged', 'packages/ui/src/StatusBadge.ts'], ['renamed', 'staged', 'packages/ui/src/Push.ts']]);
  assert.ok(result.apps.some((a) => a.name === '@ops/web'));
  await assert.rejects(openProject(null, { root: dir }).run('impact', { since: '--output=x' }), /branch, tag or commit/);
});
async function openAndScan(dir) { const p = openProject(null, { root: dir }); await p.scan(); return { p, result: await p.run('impact', { changed: true }) }; }

test('source reading: syntax, not text matching', () => {
  const ts = (text) => parseFile('a.tsx', 'typescript', text);
  assert.equal(ts('// import x from "no"\nconst s = `import y from "no"`;').imports, undefined);
  assert.deepEqual(ts('import { a } from "./a"; function f(a) { return a(); }').refs, undefined, 'a parameter hides the import');
  assert.deepEqual(ts('export const x = <p>Don\'t <B.C /></p>;').decls[0].n, 'x');
  assert.deepEqual(ts('fetch(API + "/orders?x=1", { method: "POST" })').requests[0], { m: 'POST', p: '/orders', base: true, l: 1, d: null });
  assert.equal(splitUrl('/a/:param:param').path, '/a/:param');
  assert.equal(splitUrl('/orders:param').path, '/orders', 'a value glued to the last segment is a query string');
  assert.deepEqual(sqlReferences('with recent as (select * from orders) select * from recent join users u on true'), [['orders', 'read'], ['users', 'read']]);
  assert.deepEqual(sqlReferences('delete from carts where id = 1'), [['carts', 'write']]);
  assert.deepEqual(parseJsonc('{ // c\n "a": "http://x", /* b */ "b": [1,], }'), { a: 'http://x', b: [1] });
  assert.match(parseFile('b.ts', 'typescript', 'class { {{').error, /could not be/);
});
