import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { schemaFromSqlDir, splitTop, stripComments } from '../src/map/db/sql.mjs';
import { schemaFromPrisma, schemaFromDrizzle } from '../src/map/db/sources.mjs';
import { erdMermaid, toDbml } from '../src/map/db/model.mjs';
import { mapInfrastructure, infraMermaid, parseCaddyfile } from '../src/map/infra.mjs';
import fs from 'node:fs';

const fx = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test('SQL helpers keep strings and skip comments and function bodies', () => {
  assert.deepEqual(splitTop("a, b(1, 2), 'x,y'"), ['a', 'b(1, 2)', "'x,y'"]);
  assert.ok(!stripComments('select 1; -- gone\n').includes('gone'));
  assert.ok(!stripComments('DO $$ BEGIN CREATE TABLE x (id int); END $$;').includes('CREATE TABLE x'));
});

test('replays SQL migrations into a final schema', () => {
  const s = schemaFromSqlDir(path.join(fx, 'sql'), { name: 'shop' });
  const names = s.tables.map((t) => t.name);
  assert.deepEqual(names, ['customers', 'order_lines', 'orders']);
  const orders = s.tables.find((t) => t.name === 'orders');
  assert.deepEqual(orders.columns.map((c) => c.name), ['id', 'account_id', 'total', 'status']);
  assert.equal(orders.columns.find((c) => c.name === 'status').unique, true);
  const rel = s.relations.find((r) => r.from === 'orders');
  assert.equal(rel.to, 'customers', 'renamed table is followed by foreign keys');
  assert.equal(rel.onDelete, 'cascade');
  assert.ok(s.relations.some((r) => r.from === 'order_lines' && r.to === 'orders'));
  assert.equal(s.tables.find((t) => t.name === 'customers').columns.find((c) => c.name === 'email').unique, true);
  assert.deepEqual(s.views, ['open_orders']);
  assert.ok(!names.includes('not_real'));
  assert.match(erdMermaid(s), /orders }o--\|\| customers/);
  assert.match(toDbml(s), /Ref: orders\.\(account_id\) > customers\.\(id\)/);
});

test('reads Prisma models, mapped names and relations', () => {
  const s = schemaFromPrisma(path.join(fx, 'schema.prisma'));
  assert.deepEqual(s.tables.map((t) => t.name), ['Post', 'users']);
  const post = s.tables.find((t) => t.name === 'Post');
  assert.ok(post.columns.some((c) => c.name === 'author_id'));
  assert.equal(post.columns.find((c) => c.name === 'tags').type, 'string[]');
  assert.deepEqual(s.relations.map((r) => [r.from, r.columns[0], r.to]), [['Post', 'author_id', 'users']]);
});

test('reads Drizzle table definitions', () => {
  const s = schemaFromDrizzle(path.join(fx, 'drizzle-schema.ts'));
  assert.deepEqual(s.tables.map((t) => t.name), ['team_members', 'teams']);
  assert.deepEqual(s.relations.map((r) => [r.from, r.columns[0], r.to]), [['team_members', 'team_id', 'teams']]);
});

test('parses Caddy snippets, site lists and upstreams', () => {
  const sites = parseCaddyfile(fs.readFileSync(path.join(fx, 'infra/deploy/Caddyfile'), 'utf8'));
  assert.deepEqual(sites.map((s) => s.addresses[0]), ['www.example.test', 'api.example.test', 'static.example.test']);
  assert.deepEqual(sites[0].upstreams, ['127.0.0.1:3100']);
  assert.deepEqual(sites[1].upstreams, ['localhost:4100']);
  assert.equal(sites[2].fileServer, true);
});

test('maps services, ports, deploy units and env names without reading values', () => {
  const infra = mapInfrastructure(path.join(fx, 'infra'));
  const byId = Object.fromEntries(infra.nodes.map((n) => [n.id, n]));
  assert.deepEqual(byId['app:@mono/web'].ports, [3100]);
  assert.deepEqual(byId['app:@mono/api'].ports, [4100]);
  assert.equal(byId['pkg:@mono/ui'].kind, 'library');
  const edge = (from, to) => infra.edges.some((e) => e.from === from && e.to === to);
  assert.ok(edge('site:www.example.test', 'app:@mono/web'), 'Caddy upstream port resolves to the app');
  assert.ok(edge('site:api.example.test', 'app:@mono/api'));
  assert.ok(edge('app:@mono/api', 'db:postgres'));
  assert.ok(edge('app:@mono/web', 'pkg:@mono/ui'));
  assert.ok(edge('unit:api.service', 'app:@mono/api'), 'systemd WorkingDirectory links to the app');
  assert.ok(edge('unit:api.service', 'unit:api-migrate.service'));
  assert.ok(edge('unit:report.timer', 'unit:report.service'));
  assert.ok(edge('vercel:apps/web/vercel.json', 'app:@mono/web'));
  assert.ok(edge('compose:compose.yaml:api', 'compose:compose.yaml:db'));
  const names = infra.env.map((v) => v.name);
  for (const n of ['API_URL', 'STRIPE_SECRET_KEY', 'VITE_PUBLIC_NAME', 'DATABASE_URL', 'REDIS_URL', 'SECRET_TOKEN', 'POSTGRES_PASSWORD', 'APP_MODE']) assert.ok(names.includes(n), n);
  assert.equal(infra.env.find((v) => v.name === 'STRIPE_SECRET_KEY').secret, true);
  const dump = JSON.stringify(infra);
  for (const secret of ['sk_test_should_never_be_copied', 'do-not-copy', 'compose-secret-never-read']) assert.ok(!dump.includes(secret), `value leaked: ${secret}`);
  assert.match(infraMermaid(infra), /^flowchart LR/);
});
