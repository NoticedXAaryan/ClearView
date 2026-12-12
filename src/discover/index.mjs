// Route discovery: read a project's source and list the screens it can show.
// - Next.js App Router (app/**/page.*) and Pages Router (pages/**/*.tsx)
// - React Router / TanStack-style route objects (<Route path="…"> and `path: "…"`) as a best-effort heuristic
// - Anything else comes from the config's `screens` list (SPAs, state-driven screens, ?tab= views).
import fs from 'node:fs';
import path from 'node:path';
import { walk, matchesAny } from '../util/common.mjs';
import { parseFile } from '../project/parse.mjs';

const PAGE_EXT = /\.(tsx|ts|jsx|js|mdx|md)$/;

/** Turn an App Router folder path into a route pattern. Returns null for files that never render a URL. */
export function appRouterPattern(relDir) {
  const parts = relDir.split('/').filter(Boolean);
  const out = [];
  for (const part of parts) {
    if (part.startsWith('_')) return null; // private folder
    if (part.startsWith('@')) continue; // parallel route slot: renders inside the parent URL
    if (/^\(\.{1,3}\)|^\(\.\.\)/.test(part)) return null; // intercepting route: same URL as its target
    if (/^\(.*\)$/.test(part)) continue; // route group
    out.push(part);
  }
  return '/' + out.join('/');
}

/** Turn a Pages Router file path (relative to pages/) into a route pattern. */
export function pagesRouterPattern(relFile) {
  const noExt = relFile.replace(PAGE_EXT, '');
  if (/^(_app|_document|_error|api\/|middleware)/.test(noExt) || noExt.startsWith('api/') || noExt === 'api') return null;
  const parts = noExt.split('/');
  if (parts[parts.length - 1] === 'index') parts.pop();
  return '/' + parts.join('/');
}

/** Parse the dynamic segments in a pattern. */
export function routeParams(pattern) {
  const params = [];
  for (const part of pattern.split('/')) {
    let m;
    if ((m = part.match(/^\[\[\.\.\.(.+)\]\]$/))) params.push({ name: m[1], kind: 'optional-catch-all' });
    else if ((m = part.match(/^\[\.\.\.(.+)\]$/))) params.push({ name: m[1], kind: 'catch-all' });
    else if ((m = part.match(/^\[(.+)\]$/))) params.push({ name: m[1], kind: 'dynamic' });
    else if ((m = part.match(/^:([A-Za-z0-9_]+)\??$/))) params.push({ name: m[1], kind: part.endsWith('?') ? 'optional' : 'dynamic' });
    else if (part === '*') params.push({ name: '*', kind: 'catch-all' });
  }
  return params;
}

/** Fill a pattern's dynamic segments from a params map. Returns null if a required value is missing. */
export function fillPattern(pattern, params = {}) {
  let missing = false;
  const filled = pattern.split('/').map((part) => {
    let m;
    if ((m = part.match(/^\[\[\.\.\.(.+)\]\]$/))) return params[m[1]] ?? '';
    if ((m = part.match(/^\[\.\.\.(.+)\]$/)) || (m = part.match(/^\[(.+)\]$/)) || (m = part.match(/^:([A-Za-z0-9_]+)\??$/))) {
      const value = params[m[1]];
      if (value == null) { if (!part.endsWith('?')) missing = true; return ''; }
      return Array.isArray(value) ? value.join('/') : String(value);
    }
    if (part === '*') return params['*'] ?? '';
    return part;
  }).join('/').replace(/\/+/g, '/');
  if (missing) return null;
  return filled.length > 1 ? filled.replace(/\/$/, '') : '/';
}

/** RegExp that matches concrete pathnames against a route pattern (used by the coverage report). */
export function patternToRegExp(pattern) {
  const body = pattern.split('/').filter(Boolean).map((part) => {
    if (/^\[\[\.\.\..+\]\]$/.test(part)) return '(?:/.*)?';
    if (/^\[\.\.\..+\]$/.test(part) || part === '*') return '/.+';
    if (/^\[.+\]$/.test(part) || /^:[A-Za-z0-9_]+$/.test(part)) return '/[^/]+';
    if (/^:[A-Za-z0-9_]+\?$/.test(part)) return '(?:/[^/]+)?';
    return '/' + part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return new RegExp('^' + (body || '/?') + '/?$');
}

function findRouterRoots(dir) {
  const candidates = ['app', 'src/app', 'pages', 'src/pages'];
  return candidates.filter((c) => fs.existsSync(path.join(dir, c)) && fs.statSync(path.join(dir, c)).isDirectory());
}

export function discoverNext(dir) {
  const routes = [];
  for (const rootRel of findRouterRoots(dir)) {
    const base = path.join(dir, rootRel);
    const isApp = rootRel.endsWith('app');
    const files = walk(base, (rel, name) => (isApp ? /^page\.(tsx|ts|jsx|js|mdx)$/.test(name) : PAGE_EXT.test(name)));
    for (const rel of files) {
      const pattern = isApp ? appRouterPattern(path.posix.dirname(rel) === '.' ? '' : path.posix.dirname(rel)) : pagesRouterPattern(rel);
      if (!pattern) continue;
      routes.push({ pattern, source: `${rootRel}/${rel}`, router: isApp ? 'next-app' : 'next-pages', params: routeParams(pattern) });
    }
  }
  return dedupe(routes);
}

/** Heuristic scan for client-side routers. Picks up `<Route path="/x">` and `{ path: '/x' }` literals. */
export function discoverReactRouter(dir, { include = ['**/*.{tsx,jsx,ts,js}'] } = {}) {
  const routes = [];
  const files = walk(dir, (rel) => matchesAny(rel, include) && !/\.(test|spec|d)\.[jt]sx?$/.test(rel));
  for (const rel of files) {
    const text = fs.readFileSync(path.join(dir, rel), 'utf8');
    if (!/react-router|@tanstack\/react-router|createBrowserRouter|<Route\b|wouter/.test(text)) continue;
    const re = /<Route\b[^>]*\bpath=["'`]([^"'`]+)["'`]|\bpath\s*:\s*["'`](\/[^"'`]*)["'`]/g;
    let m;
    while ((m = re.exec(text))) {
      const raw = m[1] ?? m[2];
      const pattern = raw.startsWith('/') ? raw : '/' + raw;
      routes.push({ pattern, source: rel, router: 'react-router', params: routeParams(pattern) });
    }
  }
  return dedupe(routes);
}

/** Vue Router tables, read from syntax: nested children, lazy components and Vite-style single-file components. */
export function discoverVueRouter(dir) {
  const routes = [];
  for (const rel of walk(dir, (r) => /\.([cm]?[jt]sx?|vue)$/.test(r) && !/\.(test|spec|d)\.[jt]sx?$/.test(r))) {
    const text = fs.readFileSync(path.join(dir, rel), 'utf8');
    if (!/vue-router/.test(text)) continue;
    for (const r of parseFile(rel, rel.endsWith('.vue') ? 'vue' : 'typescript', text).routes ?? []) routes.push({ pattern: r.p, source: rel, router: 'vue-router', params: routeParams(r.p) });
  }
  return dedupe(routes);
}

function dedupe(routes) {
  const seen = new Map();
  for (const r of routes) if (!seen.has(r.pattern)) seen.set(r.pattern, r);
  return [...seen.values()].sort((a, b) => a.pattern.localeCompare(b.pattern));
}

/** Discover routes for one configured app. */
export function discoverApp(app) {
  if (!app.discover?.dir) return [];
  const kind = app.discover.framework ?? 'auto';
  let routes = [];
  if (kind === 'next' || kind === 'auto') routes = discoverNext(app.discover.dir);
  if ((kind === 'react-router' || (kind === 'auto' && routes.length === 0))) routes = discoverReactRouter(app.discover.dir, app.discover);
  if (kind === 'vue-router' || (kind === 'auto' && routes.length === 0)) routes = discoverVueRouter(app.discover.dir);
  const exclude = [...(app.discover.exclude ?? []), ...(app.exclude ?? [])];
  return routes.map((r) => ({ ...r, excluded: exclude.some((e) => (e instanceof RegExp ? e.test(r.pattern) : e === r.pattern)) }));
}

const words = (x) => x.replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const staticParts = (pattern) => pattern.split('/').filter((p) => p && !/^\[|^:|^\*$/.test(p));

/**
 * Human name for a route pattern. Uses the last static segment ("/dashboard/finance/journal" → "Journal") and adds
 * the parent only when another route in the same app ends the same way ("/documents/settings" → "Documents · Settings").
 */
export function nameFromPattern(pattern, siblings = []) {
  if (pattern === '/') return 'Home';
  const parts = staticParts(pattern);
  if (!parts.length) return words(pattern.split('/').filter(Boolean).pop().replace(/[[\].:]/g, ''));
  const last = parts[parts.length - 1];
  const clash = siblings.some((p) => p !== pattern && staticParts(p).pop() === last);
  return clash && parts.length > 1 ? `${words(parts[parts.length - 2])} · ${words(last)}` : words(last);
}

/** Which auth profile a screen uses: an explicit `auth` on the screen, else the app's, unless the path is public. */
export function authFor(app, screen) {
  if (Object.prototype.hasOwnProperty.call(screen, 'auth')) return screen.auth ?? null;
  const pub = app.public ?? [];
  if (pub.some((p) => (p instanceof RegExp ? p.test(screen.path) : p === screen.path))) return null;
  return app.auth ?? null;
}

/**
 * Build the list of screens to capture for an app: discovered routes (filled with `params`) merged with
 * the explicit `screens` list. Explicit screens win on name and add state-driven views.
 */
export function planScreens(app, routes = discoverApp(app)) {
  const screens = [];
  const byPath = new Map();
  for (const s of app.screens ?? []) {
    const screen = { app: app.name, appId: app.id, name: s.name ?? nameFromPattern(s.path.split('?')[0]), source: 'config', ...s, auth: authFor(app, s) };
    screens.push(screen);
    byPath.set(s.path, screen);
  }
  const skipped = [];
  if (app.discover?.capture !== false) {
    for (const route of routes) {
      if (route.excluded) { skipped.push({ ...route, reason: 'excluded' }); continue; }
      const concrete = fillPattern(route.pattern, { ...app.params, ...(typeof app.params?.[route.pattern] === 'object' ? app.params[route.pattern] : {}) });
      if (concrete == null) { skipped.push({ ...route, reason: `needs params: ${route.params.map((p) => p.name).join(', ')}` }); continue; }
      if (byPath.has(concrete) || screens.some((s) => s.pattern === route.pattern)) continue;
      const screen = { app: app.name, appId: app.id, name: nameFromPattern(route.pattern, routes.map((r) => r.pattern)), path: concrete, pattern: route.pattern, source: route.source };
      screen.auth = authFor(app, screen);
      screens.push(screen);
      byPath.set(concrete, screen);
    }
  }
  // Unique names inside an app.
  const names = new Map();
  for (const s of screens) {
    const n = (names.get(s.name) ?? 0) + 1;
    names.set(s.name, n);
    if (n > 1) s.name = `${s.name} (${s.path})`;
  }
  return { screens, skipped };
}
