import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appRouterPattern, pagesRouterPattern, fillPattern, patternToRegExp, discoverNext, discoverReactRouter, planScreens, nameFromPattern, routeParams } from '../src/discover/index.mjs';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');

test('App Router folders map to URL patterns', () => {
  assert.equal(appRouterPattern(''), '/');
  assert.equal(appRouterPattern('(marketing)/pricing'), '/pricing');
  assert.equal(appRouterPattern('dashboard/@modal/settings'), '/dashboard/settings');
  assert.equal(appRouterPattern('_private/thing'), null);
  assert.equal(appRouterPattern('feed/(..)photo/[id]'), null);
  assert.equal(appRouterPattern('blog/[...slug]'), '/blog/[...slug]');
});

test('Pages Router files map to URL patterns', () => {
  assert.equal(pagesRouterPattern('index.tsx'), '/');
  assert.equal(pagesRouterPattern('blog/[id].tsx'), '/blog/[id]');
  assert.equal(pagesRouterPattern('blog/index.jsx'), '/blog');
  assert.equal(pagesRouterPattern('_app.tsx'), null);
  assert.equal(pagesRouterPattern('api/users.ts'), null);
});

test('dynamic segments are parsed, filled and matched', () => {
  assert.deepEqual(routeParams('/a/[id]/[...rest]').map((p) => p.kind), ['dynamic', 'catch-all']);
  assert.equal(fillPattern('/items/[id]', { id: 7 }), '/items/7');
  assert.equal(fillPattern('/items/[id]', {}), null);
  assert.equal(fillPattern('/docs/[[...slug]]', {}), '/docs');
  assert.equal(fillPattern('/docs/[...slug]', { slug: ['a', 'b'] }), '/docs/a/b');
  assert.equal(fillPattern('/users/:id', { id: 'x' }), '/users/x');
  assert.ok(patternToRegExp('/items/[id]').test('/items/42'));
  assert.ok(!patternToRegExp('/items/[id]').test('/items/42/edit'));
  assert.ok(patternToRegExp('/docs/[[...slug]]').test('/docs'));
  assert.ok(patternToRegExp('/docs/[[...slug]]').test('/docs/a/b'));
  assert.ok(patternToRegExp('/').test('/'));
});

test('discovers Next.js routes from the fixture app', () => {
  const routes = discoverNext(path.join(fixtures, 'next-app'));
  assert.deepEqual(routes.map((r) => r.pattern), ['/', '/about', '/blog/[slug]', '/dashboard', '/dashboard/settings', '/legacy', '/pricing']);
  assert.equal(routes.find((r) => r.pattern === '/legacy').router, 'next-pages');
});

test('discovers React Router routes heuristically', () => {
  const routes = discoverReactRouter(path.join(fixtures, 'react-router'));
  assert.deepEqual(routes.map((r) => r.pattern), ['/', '/orders/:orderId', '/settings']);
});

test('plans screens: params, public paths, exclusions and names', () => {
  const app = { id: 'web', name: 'Web', baseUrl: 'http://x', discover: { dir: path.join(fixtures, 'next-app'), exclude: ['/legacy'] }, params: { slug: 'hello' }, auth: 'user', public: ['/', '/about'],
    screens: [{ name: 'Settings · billing tab', path: '/dashboard/settings?tab=billing' }] };
  const { screens, skipped } = planScreens(app);
  const byPath = Object.fromEntries(screens.map((s) => [s.path, s]));
  assert.equal(byPath['/blog/hello'].name, 'Blog');
  assert.equal(byPath['/'].auth, null);
  assert.equal(byPath['/dashboard'].auth, 'user');
  assert.equal(byPath['/dashboard/settings?tab=billing'].source, 'config');
  assert.deepEqual(skipped.map((s) => s.reason), ['excluded']);
  assert.equal(nameFromPattern('/dashboard/finance/profit-loss'), 'Profit loss');
  assert.equal(nameFromPattern('/a/settings', ['/a/settings', '/b/settings']), 'A · Settings');
});
