// Capture every planned screen on every device. Read-only by design: it signs in and navigates, and only runs
// the per-screen `prepare` hooks you write in the config (for example clicking a tab).
import fs from 'node:fs';
import path from 'node:path';
import { discoverApp, planScreens } from '../discover/index.mjs';
import { launch, newContext, authProfile } from './browser.mjs';
import { cleanIssues, watchPage, inspectPage, issuesFor } from './checks.mjs';
import { measurePage, measurementIssues } from '../analyze/page.mjs';
import { runHook } from '../plugins.mjs';
import { slug, sleep, readJson, writeJson, log } from '../util/common.mjs';
import { createRecorder, observeOptions } from './observe/recorder.mjs';
import { maskSelectors, safeText, safeUrl } from './privacy.mjs';
import { forCaptureDevice } from './presets.mjs';
import { appInScenario, scenarioVersion } from './simulation.mjs';

/** Raise when a check changes meaning, so captures from different versions are not compared as equals. */
export const CHECKS_VERSION = 2;

export const screenId = (appId, name) => `${appId}/${slug(name)}`;

export function planAll(config, { app: onlyApp } = {}) {
  const apps = config.apps.filter((a) => !onlyApp || a.id === onlyApp || a.name === onlyApp);
  const out = [];
  for (const app of apps) {
    const routes = discoverApp(app);
    const { screens, skipped } = planScreens(app, routes);
    out.push({ app, routes, screens: screens.map((s) => ({ ...s, id: screenId(app.id, s.name), url: s.url ?? app.baseUrl + s.path })), skipped });
  }
  return out;
}

export function loadManifest(config) {
  return readJson(path.join(config.outDir, 'manifest.json'), { version: 1, project: config.name, screens: [], flows: [], apps: [] });
}

export function saveManifest(config, manifest) {
  manifest.project = config.name;
  manifest.generatedAt = new Date().toISOString();
  writeJson(path.join(config.outDir, 'manifest.json'), manifest);
}

export async function capture(config, opts = {}) {
  if (opts.scenario === 'all') {
    // Every named state in turn. Each one starts from the same fixtures.
    let total = 0, manifest = loadManifest(config);
    for (const id of new Set(config.apps.flatMap((a) => (!opts.app || a.id === opts.app ? Object.keys(a.scenarios ?? {}) : [])))) { const r = await capture(config, { ...opts, scenario: id }); total += r.count; manifest = r.manifest; }
    return { count: total, manifest };
  }
  config = forCaptureDevice(config, opts.device);
  const plan = planAll(config, opts);
  const manifest = loadManifest(config);
  const devices = opts.device ? [opts.device] : null;
  const filter = opts.only ? new RegExp(opts.only, 'i') : null;
  const browser = await launch(config);
  let count = 0;
  try {
    const version = browser.version?.() ?? null;
    for (const { app: base, routes, screens, skipped } of plan) {
      if (opts.scenario && !Object.hasOwn(base.scenarios ?? {}, opts.scenario)) continue;
      const app = appInScenario(base, opts.scenario);
      // Remember what discovery found so the gallery and coverage report can show it.
      manifest.apps = [...(manifest.apps ?? []).filter((a) => a.id !== app.id), {
        id: app.id, name: app.name, baseUrl: app.baseUrl, description: app.description ?? null,
        nativeDevice: app.nativeDevice ?? null, mode: app.fixtures ? 'fixture' : 'live',
        routes: routes.map(({ pattern, source, router, excluded }) => ({ pattern, source, router, excluded })),
        skipped: skipped.map(({ pattern, reason }) => ({ pattern, reason })),
      }];
      const selected = screens.filter((s) => (!opts.screen || s.id === opts.screen) && (!filter || filter.test(s.name) || filter.test(s.path ?? '')));
      for (const device of devices ?? app.devices) {
        if (app.nativeDevice && device !== app.nativeDevice) continue;
        const contexts = new Map();
        const watching = observeOptions(opts.observe || app.observe || null);
        const allMasks = maskSelectors(config, app, ...selected);
        try {
          for (const screen of selected) {
            if (screen.devices && !screen.devices.includes(device)) continue;
            const key = JSON.stringify(screen.auth ?? null);
            if (!contexts.has(key)) {
              const ctx = await newContext(browser, config, device, screen.auth, {}, app);
              if (screen.auth) log(`  [${device}] ${app.name}: sign-in ${ctx.auth.ok ? 'ok' : 'FAILED ' + (ctx.auth.reason ?? '')}`);
              contexts.set(key, { ...ctx, page: await ctx.context.newPage() });
            }
            const ctx = contexts.get(key);
            const recorder = watching ? createRecorder(config, { subject: `screen-${screen.id}-${device}${opts.scenario ? `--${opts.scenario}` : ''}`, name: screen.name, appId: app.id, app, options: watching, masks: allMasks, mode: app.fixtures ? 'fixture' : 'live', device, scenario: opts.scenario ?? null, role: screen.auth ? authProfile(config, screen.auth)?.name ?? 'inline' : null }) : null;
            await recorder?.attach(ctx.context);
            const shot = await captureScreen(ctx, screen, device, config, app, recorder);
            const observed = await recorder?.finish();
            if (observed) shot.states = observed;
            Object.assign(shot, { browser: version, scale: config.devices[device].deviceScaleFactor ?? 1, checks: CHECKS_VERSION }, opts.scenario ? { scenario: opts.scenario, scenarioVersion: scenarioVersion(base, opts.scenario) } : {}, ctx.unmatched?.size ? { unmatched: [...ctx.unmatched].sort() } : {});
            upsertShot(manifest, screen, device, shot, authProfile(config, screen.auth)?.name ?? (screen.auth ? 'inline' : null), opts.scenario);
            count++;
            const flags = shot.issues.filter((i) => i.severity !== 'info').map((i) => i.kind).join(',');
            log(`${device.padEnd(8)} ${app.name.padEnd(14).slice(0, 14)} ${screen.name.padEnd(28).slice(0, 28)} ${String(shot.status).padEnd(4)} ${flags}`);
            saveManifest(config, manifest);
          }
        } finally {
          for (const c of contexts.values()) await c.context.close().catch(() => {});
        }
      }
    }
  } finally {
    await browser.close();
  }
  saveManifest(config, manifest);
  if (count) { const { remember } = await import('./flows.mjs'); remember(config, manifest, { captured: true }); }
  return { count, manifest };
}

async function captureScreen(ctx, screen, device, config, app, recorder) {
  const { page, auth, profile } = ctx;
  const origin = new URL(screen.url).origin;
  const watcher = watchPage(page, config, origin);
  const file = `shots/${screen.appId}/${slug(screen.name)}-${device}${app.scenario ? `--${app.scenario}` : ''}.png`;
  const abs = path.join(config.outDir, file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  let status = 0, navError = null, response = null, expected = null, missing = null, unsettled = null;
  ctx.unmatched?.clear();
  try {
    response = await page.goto(screen.url, { waitUntil: 'domcontentloaded', timeout: config.capture.timeoutMs });
    status = response?.status() ?? 0;
    // Apps that poll never reach "network idle", so wait for it briefly, then settle for animations.
    await page.waitForLoadState('networkidle', { timeout: screen.idleTimeoutMs ?? 6000 }).catch(() => {});
    // A missed condition keeps the image as a diagnostic and says that the intended page was not confirmed.
    if (screen.waitFor) await page.locator(screen.waitFor).first().waitFor({ timeout: 15000 }).catch(() => { missing = 'The expected content did not appear before the image was taken.'; });
    if (screen.prepare) await screen.prepare({ page, screen, device });
    if (recorder && screen.settleMs == null) { const r = await recorder.settle(page); if (!r.settled) unsettled = r.reason; } else await sleep(screen.settleMs ?? config.capture.settleMs);
    if (app.expected) expected = { ...app.expected, outcome: await page.locator(app.expected.visible).first().isVisible().catch(() => false) ? 'passed' : 'failed' };
    const mask = maskSelectors(config, app, screen).map((sel) => page.locator(sel));
    await page.screenshot({ path: abs, fullPage: app.nativeDevice ? false : screen.fullPage ?? config.capture.fullPage, mask, animations: 'disabled', timeout: 30000 });
  } catch (error) {
    navError = String(error.message).split('\n')[0].slice(0, 300);
  }
  watcher.stop();
  const inspection = await inspectPage(page, config);
  const loginPath = profile?.loginUrl ? new URL(profile.loginUrl).pathname : null;
  const issues = cleanIssues(issuesFor({ status, requestedUrl: screen.url, finalUrl: page.url(), inspection, events: watcher.events, authOk: screen.auth ? auth.ok : undefined, loginPath, navError, expectStatus: screen.expectStatus }));
  const measured = navError ? { perf: null, a11y: null, headers: null, meta: null, links: [] } : await measurePage(page, response, config, maskSelectors(config, app, screen));
  issues.push(...measurementIssues(measured, config, app));
  if (app.expected && expected?.outcome === 'failed') issues.push({ kind: 'scenario', severity: 'error', message: `did not show the "${app.expected.label}" state` });
  if (missing) issues.push({ kind: 'precondition', severity: 'warn', message: missing });
  const shot = {
    ...(unsettled ? { unsettled } : {}),
    mode: app.fixtures ? 'fixture' : 'live',
    file: navError ? null : file,
    status, finalUrl: safeUrl(page.url()), title: safeText(inspection.title), heading: safeText(inspection.heading, 80),
    issues, capturedAt: new Date().toISOString(),
    viewport: config.devices[device].viewport,
    ...(app.expected ? { expected: expected ?? { ...app.expected, outcome: 'unavailable' } } : {}),
    overflowChecked: !navError && inspection.overflowChecked === true,
    overflowPx: !navError && inspection.overflowChecked ? inspection.overflowPx : null,
    ...measured,
  };
  // Plugins can add their own findings for each screen.
  for (const extra of await runHook(config, 'checkScreen', { page, screen, device, shot })) if (Array.isArray(extra)) shot.issues.push(...extra);
  return shot;
}

export function upsertShot(manifest, screen, device, shot, authName, scenario = null) {
  let entry = manifest.screens.find((s) => s.id === screen.id);
  if (!entry) {
    entry = { id: screen.id, shots: {} };
    manifest.screens.push(entry);
  }
  Object.assign(entry, {
    app: screen.app, appId: screen.appId, name: screen.name, path: screen.path ?? null, url: screen.url,
    pattern: screen.pattern ?? null, source: screen.source ?? null, group: screen.group ?? null, notes: screen.notes ?? null, auth: authName,
  });
  if (scenario) ((entry.states ??= {})[scenario] ??= {})[device] = shot;
  else entry.shots[device] = shot;
}
