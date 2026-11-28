// Capture every planned screen on every device. Read-only by design: it signs in and navigates, and only runs
// the per-screen `prepare` hooks you write in the config (for example clicking a tab).
import fs from 'node:fs';
import path from 'node:path';
import { discoverApp, planScreens } from '../discover/index.mjs';
import { launch, newContext, authProfile } from './browser.mjs';
import { watchPage, inspectPage, issuesFor } from './checks.mjs';
import { measurePage, measurementIssues } from '../analyze/page.mjs';
import { runHook } from '../plugins.mjs';
import { slug, sleep, readJson, writeJson, log } from '../util/common.mjs';
import { forCaptureDevice } from './presets.mjs';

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
  config = forCaptureDevice(config, opts.device);
  const plan = planAll(config, opts);
  const manifest = loadManifest(config);
  const devices = opts.device ? [opts.device] : null;
  const filter = opts.only ? new RegExp(opts.only, 'i') : null;
  const browser = await launch(config);
  let count = 0;
  try {
    for (const { app, routes, screens, skipped } of plan) {
      // Remember what discovery found so the gallery and coverage report can show it.
      manifest.apps = [...(manifest.apps ?? []).filter((a) => a.id !== app.id), {
        id: app.id, name: app.name, baseUrl: app.baseUrl, description: app.description ?? null,
        routes: routes.map(({ pattern, source, router, excluded }) => ({ pattern, source, router, excluded })),
        skipped: skipped.map(({ pattern, reason }) => ({ pattern, reason })),
      }];
      const selected = screens.filter((s) => (!opts.screen || s.id === opts.screen) && (!filter || filter.test(s.name) || filter.test(s.path ?? '')));
      for (const device of devices ?? app.devices) {
        const contexts = new Map();
        try {
          for (const screen of selected) {
            if (screen.devices && !screen.devices.includes(device)) continue;
            const key = JSON.stringify(screen.auth ?? null);
            if (!contexts.has(key)) {
              const ctx = await newContext(browser, config, device, screen.auth);
              if (screen.auth) log(`  [${device}] ${app.name}: sign-in ${ctx.auth.ok ? 'ok' : 'FAILED ' + (ctx.auth.reason ?? '')}`);
              contexts.set(key, { ...ctx, page: await ctx.context.newPage() });
            }
            const ctx = contexts.get(key);
            const shot = await captureScreen(ctx, screen, device, config);
            upsertShot(manifest, screen, device, shot, authProfile(config, screen.auth)?.name ?? (screen.auth ? 'inline' : null));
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
  return { count, manifest };
}

async function captureScreen(ctx, screen, device, config) {
  const { page, auth, profile } = ctx;
  const origin = new URL(screen.url).origin;
  const watcher = watchPage(page, config, origin);
  const file = `shots/${screen.appId}/${slug(screen.name)}-${device}.png`;
  const abs = path.join(config.outDir, file);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  let status = 0, navError = null, response = null;
  try {
    response = await page.goto(screen.url, { waitUntil: 'domcontentloaded', timeout: config.capture.timeoutMs });
    status = response?.status() ?? 0;
    // Apps that poll never reach "network idle", so wait for it briefly, then settle for animations.
    await page.waitForLoadState('networkidle', { timeout: screen.idleTimeoutMs ?? 6000 }).catch(() => {});
    if (screen.waitFor) await page.locator(screen.waitFor).first().waitFor({ timeout: 15000 }).catch(() => {});
    if (screen.prepare) await screen.prepare({ page, screen, device });
    await sleep(screen.settleMs ?? config.capture.settleMs);
    const mask = [...(config.capture.mask ?? []), ...(screen.mask ?? [])].map((sel) => page.locator(sel));
    await page.screenshot({ path: abs, fullPage: screen.fullPage ?? config.capture.fullPage, mask, animations: 'disabled', timeout: 30000 });
  } catch (error) {
    navError = String(error.message).split('\n')[0].slice(0, 300);
  }
  watcher.stop();
  const inspection = await inspectPage(page, config);
  const loginPath = profile?.loginUrl ? new URL(profile.loginUrl).pathname : null;
  const issues = issuesFor({ status, requestedUrl: screen.url, finalUrl: page.url(), inspection, events: watcher.events, authOk: screen.auth ? auth.ok : undefined, loginPath, navError, expectStatus: screen.expectStatus });
  const measured = navError ? { perf: null, a11y: null, headers: null, meta: null, links: [] } : await measurePage(page, response, config);
  issues.push(...measurementIssues(measured, config));
  const shot = {
    file: navError ? null : file,
    status, finalUrl: page.url(), title: inspection.title, heading: inspection.heading,
    issues, capturedAt: new Date().toISOString(),
    viewport: config.devices[device].viewport,
    overflowChecked: !navError && inspection.overflowChecked === true,
    ...measured,
  };
  // Plugins can add their own findings for each screen.
  for (const extra of await runHook(config, 'checkScreen', { page, screen, device, shot })) if (Array.isArray(extra)) shot.issues.push(...extra);
  return shot;
}

export function upsertShot(manifest, screen, device, shot, authName) {
  let entry = manifest.screens.find((s) => s.id === screen.id);
  if (!entry) {
    entry = { id: screen.id, shots: {} };
    manifest.screens.push(entry);
  }
  Object.assign(entry, {
    app: screen.app, appId: screen.appId, name: screen.name, path: screen.path ?? null, url: screen.url,
    pattern: screen.pattern ?? null, source: screen.source ?? null, group: screen.group ?? null, notes: screen.notes ?? null, auth: authName,
  });
  entry.shots[device] = shot;
}
