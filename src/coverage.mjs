// Coverage: routes found in source code versus screens captured.
import path from 'node:path';
import { patternToRegExp } from './discover/index.mjs';
import { writeJson, writeText } from './util/common.mjs';
import { tone } from './capture/checks.mjs';

export function computeCoverage(manifest) {
  const apps = [];
  const totals = { routes: 0, captured: 0, skipped: 0, missing: 0, extra: 0, issues: 0, percent: 0 };
  const appIds = [...new Set([...(manifest.apps ?? []).map((a) => a.id), ...manifest.screens.map((s) => s.appId)])];
  for (const id of appIds) {
    const info = (manifest.apps ?? []).find((a) => a.id === id) ?? { id, name: manifest.screens.find((s) => s.appId === id)?.app ?? id, routes: [], skipped: [] };
    const screens = manifest.screens.filter((s) => s.appId === id && Object.values(s.shots ?? {}).some((sh) => sh.file));
    const matched = new Set();
    const pathOf = (s) => (s.path ?? '').split('?')[0].split('#')[0] || '/';
    const staticPatterns = new Set((info.routes ?? []).filter((r) => !/[[\]:*]/.test(r.pattern)).map((r) => r.pattern));
    const routes = (info.routes ?? []).map((r) => {
      const re = patternToRegExp(r.pattern);
      const dynamic = /[[\]:*]/.test(r.pattern);
      // A screen counts for a route if discovery planned it from that route, or its path matches the pattern
      // (a concrete path that equals a static route never counts toward a dynamic sibling).
      const hits = screens.filter((s) => s.pattern === r.pattern || (s.path != null && re.test(pathOf(s)) && !(dynamic && staticPatterns.has(pathOf(s)))));
      const skip = (info.skipped ?? []).find((x) => x.pattern === r.pattern);
      const status = hits.length ? 'captured' : r.excluded ? 'excluded' : skip ? 'skipped' : 'missing';
      return { pattern: r.pattern, source: r.source, router: r.router, status, reason: !hits.length && skip ? skip.reason : null, screens: hits.map((s) => s.id) };
    });
    for (const r of routes) for (const sid of r.screens) matched.add(sid);
    const extra = screens.filter((s) => !matched.has(s.id)).map((s) => ({ id: s.id, name: s.name, path: s.path }));
    const counted = routes.filter((r) => r.status !== 'excluded');
    const captured = counted.filter((r) => r.status === 'captured').length;
    const issues = screens.filter((s) => Object.values(s.shots).some((sh) => tone(sh.issues) !== 'ok')).length;
    const app = {
      id, name: info.name, routes, extra, captured,
      skipped: routes.filter((r) => r.status === 'skipped' || r.status === 'excluded').length,
      missing: routes.filter((r) => r.status === 'missing').length,
      screens: screens.length, issues,
      percent: counted.length ? Math.round((captured / counted.length) * 100) : 100,
    };
    apps.push(app);
    totals.routes += counted.length; totals.captured += captured; totals.skipped += app.skipped; totals.missing += app.missing; totals.extra += extra.length; totals.issues += issues;
  }
  totals.percent = totals.routes ? Math.round((totals.captured / totals.routes) * 100) : 100;
  return { generatedAt: new Date().toISOString(), totals, apps };
}

export function coverageMarkdown(cov, project) {
  const t = cov.totals;
  const lines = [`# ${project}: screen coverage`, '', `${t.captured} of ${t.routes} routes found in code are captured (${t.percent}%). ${t.skipped} skipped, ${t.missing} not captured, ${t.extra} captured screens have no route in code (state-driven or SPA screens). ${t.issues} screens have findings.`, ''];
  for (const app of cov.apps) {
    lines.push(`## ${app.name} — ${app.captured}/${app.routes.filter((r) => r.status !== 'excluded').length} routes (${app.percent}%)`, '');
    if (app.routes.length) {
      lines.push('| Route | Status | Source |', '|---|---|---|');
      for (const r of app.routes) lines.push(`| \`${r.pattern}\` | ${r.status}${r.reason ? ` (${r.reason})` : ''} | \`${r.source}\` |`);
      lines.push('');
    }
    if (app.extra.length) lines.push(`Captured without a route in code: ${app.extra.map((x) => `${x.name}${x.path ? ` (\`${x.path}\`)` : ''}`).join(', ')}`, '');
  }
  return lines.join('\n');
}

export function writeCoverage(config, manifest) {
  const cov = computeCoverage(manifest);
  writeJson(path.join(config.outDir, 'coverage.json'), cov);
  writeText(path.join(config.outDir, 'COVERAGE.md'), coverageMarkdown(cov, config.name));
  return cov;
}
