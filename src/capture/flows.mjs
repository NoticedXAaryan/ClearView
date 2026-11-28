// Scripted flows: a config function drives the page, and every `step()` saves a screenshot. Playwright records a
// video of the whole flow so motion (transitions, countdowns, loaders) stays visible. Steps keep their offset into
// the video so the gallery can jump to the moment each screenshot was taken.
import fs from 'node:fs';
import path from 'node:path';
import { launch, newContext, contextOptions, authProfile } from './browser.mjs';
import { inspectPage, issuesFor, watchPage } from './checks.mjs';
import { loadManifest, saveManifest } from './capture.mjs';
import { resolveSecret } from '../config.mjs';
import { slug, sleep, log } from '../util/common.mjs';
import { recordJourney } from './journey-trace.mjs';

/** Click the first visible, enabled control whose text or aria-label matches one of the patterns, in priority order. */
export async function clickText(page, patterns) {
  const sources = (Array.isArray(patterns) ? patterns : [patterns]).map((p) => (p instanceof RegExp ? { s: p.source, f: p.flags } : { s: String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), f: 'i' }));
  return page.evaluate((list) => {
    const els = [...document.querySelectorAll('button, a, [role=button], [role=tab], [role=link], input[type=submit]')]
      .filter((b) => b.offsetParent && !b.disabled && b.getAttribute('aria-disabled') !== 'true');
    for (const { s, f } of list) {
      const re = new RegExp(s, f.includes('i') ? f : f + 'i');
      const hit = els.find((b) => re.test((b.innerText || b.value || b.getAttribute('aria-label') || '').trim()));
      if (hit) { hit.click(); return (hit.innerText || hit.value || hit.getAttribute('aria-label') || '').trim().slice(0, 60); }
    }
    return null;
  }, sources);
}

export async function runFlows(config, { only } = {}) {
  const flows = config.flows.filter((f) => !only || slug(f.name) === slug(only) || f.name === only);
  if (!flows.length) { log('No flows matched.'); return { count: 0 }; }
  const manifest = loadManifest(config);
  manifest.flows ??= [];
  const browser = await launch(config);
  try {
    for (const flow of flows) {
      log(`\n▶ flow: ${flow.name}`);
      const result = await runFlow(browser, config, flow);
      manifest.flows = [...manifest.flows.filter((f) => f.id !== result.id), result];
      saveManifest(config, manifest);
      log(`  ${result.steps.length} steps${result.video ? ', video ' + result.video : ''}${result.error ? ', ERROR ' + result.error : ''}`);
    }
  } finally {
    await browser.close();
  }
  return { count: flows.length, manifest };
}

async function runFlow(browser, config, flow) {
  const id = slug(flow.name);
  const app = config.apps.find((a) => a.id === flow.app || a.name === flow.app) ?? null;
  const device = flow.device ?? 'desktop';
  const dir = path.join(config.outDir, 'flows', id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const videoDir = path.join(config.outDir, '.video-tmp', id);
  const record = flow.video !== false;
  const extra = record ? { recordVideo: { dir: videoDir, size: config.devices[device].viewport } } : {};
  const { context, auth } = await newContext(browser, config, device, flow.auth ?? null, extra);
  const page = await context.newPage();
  const started = Date.now();
  const steps = [];
  const extraContexts = [];
  const watcher = watchPage(page, config, app ? new URL(app.baseUrl).origin : 'http://');
  const traceOrigin = app?.baseUrl ?? flow.startUrl;
  const traceRoutes = manifestRoutes(app, config);
  const trace = flow.trace === false ? null : recordJourney(traceOrigin ? new URL(traceOrigin).origin : null, { routes: traceRoutes, ...(flow.trace ?? {}) });
  const boundaries = [];
  trace?.attach(page);
  let error = null;

  const step = async (name, opts = {}) => {
    const target = opts.page ?? page;
    const stepDevice = opts.device ?? target.__clearviewDevice ?? device;
    if (opts.settleMs !== 0) await sleep(opts.settleMs ?? 600);
    const n = String(steps.length + 1).padStart(2, '0');
    const label = name ?? (await inspectPage(target, config)).heading ?? `step ${n}`;
    const file = `flows/${id}/${n}-${slug(label)}.png`;
    await target.screenshot({ path: path.join(config.outDir, file), fullPage: opts.fullPage ?? false, animations: 'allow' }).catch(() => {});
    const inspection = await inspectPage(target, config);
    const issues = issuesFor({ status: 200, requestedUrl: target.url(), finalUrl: target.url(), inspection, events: target === page ? { ...watcher.events } : {} });
    watcher.events.console = []; watcher.events.pageErrors = []; watcher.events.requests = [];
    steps.push({ n: steps.length + 1, name: label, file, url: target.url(), device: stepDevice, heading: inspection.heading, issues, t: target === page ? (Date.now() - started) / 1000 : null });
    if (trace) boundaries.push(trace.checkpoint());
    log(`  ${n} ${label}${issues.some((i) => i.severity !== 'info') ? ' ⚠ ' + issues.map((i) => i.kind).join(',') : ''}`);
    return steps[steps.length - 1];
  };
  /** Open another page (for example a phone visiting a QR link) that can be used with step({ page }). */
  const openPage = async ({ device: d = 'phone', auth: a = null } = {}) => {
    const ctx = await newContext(browser, config, d, a);
    extraContexts.push(ctx.context);
    const p = await ctx.context.newPage();
    p.__clearviewDevice = d;
    trace?.attach(p);
    return p;
  };

  try {
    if (flow.startPath || flow.startUrl) await page.goto(flow.startUrl ?? app.baseUrl + flow.startPath, { waitUntil: 'domcontentloaded', timeout: config.capture.timeoutMs });
    await flow.run({
      page, context, step, openPage, app, baseUrl: app?.baseUrl, device, sleep, auth,
      click: async (patterns, label) => {
        const at = trace?.now();
        const matched = await clickText(page, patterns);
        trace?.click(at, matched !== null, label);
        return matched;
      },
      clickText,
      secret: (v) => resolveSecret(v, config.baseDir),
      log: (...a) => log('   ', ...a),
    });
  } catch (e) {
    error = String(e.message).split('\n')[0].slice(0, 300);
    await step('error state').catch(() => {});
  }
  if (trace) {
    if (boundaries.length) boundaries[boundaries.length - 1] = trace.checkpoint();
    const recorded = await trace.finish(boundaries);
    steps.forEach((s, i) => { s.trace = recorded[i]; });
  }
  watcher.stop();
  const video = page.video();
  for (const c of extraContexts) await c.close().catch(() => {});
  await context.close();
  let videoFile = null;
  if (record && video) {
    const src = await video.path().catch(() => null);
    if (src && fs.existsSync(src)) {
      videoFile = `flows/${id}/${id}.webm`;
      fs.renameSync(src, path.join(config.outDir, videoFile));
    }
  }
  fs.rmSync(videoDir, { recursive: true, force: true });
  return {
    id, name: flow.name, app: app?.name ?? null, appId: app?.id ?? null, device, description: flow.description ?? null,
    auth: authProfile(config, flow.auth)?.name ?? null, steps, video: videoFile, error,
    durationSec: Math.round((Date.now() - started) / 100) / 10, capturedAt: new Date().toISOString(),
    viewport: contextOptions(config, device).viewport,
  };
}

function manifestRoutes(app, config) {
  const discovered = loadManifest(config).apps?.find((a) => a.id === app?.id)?.routes ?? [];
  return [...new Set([...discovered.map((item) => item.pattern), ...((app?.screens ?? []).map((s) => s.path))].filter((route) => typeof route === 'string' && route.startsWith('/') && !/[?#]/.test(route)))];
}
