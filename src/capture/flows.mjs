// Scripted flows: a config function drives the page, and every `step()` saves a screenshot. Playwright records a
// video of the whole flow so motion (transitions, countdowns, loaders) stays visible. Steps keep their offset into
// the video so the gallery can jump to the moment each screenshot was taken.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { attachTo, launch, newContext, contextOptions, authProfile, videoSupport } from './browser.mjs';
import { maskSelectors, recordingPolicy, safeText, safeUrl } from './privacy.mjs';
import { cleanIssues, inspectPage, issuesFor, watchPage } from './checks.mjs';
import { loadManifest, saveManifest } from './capture.mjs';
import { resolveSecret } from '../config.mjs';
import { slug, sleep, log } from '../util/common.mjs';
import { recordJourney } from './journey-trace.mjs';
import { apiOperations, appInScenario, scenarioVersion, stepChecks, stepResources } from './simulation.mjs';
import { createRecorder, observeOptions } from './observe/recorder.mjs';
import { recordHistory } from '../project/history.mjs';
import { projectContext, readSnapshot } from '../project/snapshot.mjs';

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

export async function runFlows(config, { only, scenario = null, browser: given = null, observe = false } = {}) {
  const flows = config.flows.filter((f) => !only || slug(f.name) === slug(only) || f.name === only);
  if (!flows.length) { log('No flows matched.'); return { count: 0 }; }
  const manifest = loadManifest(config);
  manifest.flows ??= [];
  let failed = 0;
  const recorded = [];
  const browser = given ?? await launch(config);
  try {
    for (const flow of flows) {
      log(`\n▶ flow: ${flow.name}`);
      const result = await runFlow(browser, config, flow, scenario, observe);
      recorded.push(result.id);
      if (result.error || result.steps.some((s) => s.checks.some((c) => c.outcome !== 'passed'))) failed++;
      const previous = manifest.flows.findIndex((f) => f.id === result.id);
      if (previous < 0) manifest.flows.push(result);
      else manifest.flows[previous] = result;
      saveManifest(config, manifest);
      log(`  ${result.steps.length} steps${result.video ? ', video ' + result.video : ''}${result.error ? ', ERROR ' + result.error : ''}`);
    }
  } finally {
    await browser.close();
  }
  remember(config, manifest, { flows: recorded });
  return { count: flows.length, failed, manifest };
}

/** Keep a short run history. It is a convenience, so a failure here never fails the run. */
export function remember(config, manifest, what) {
  try { recordHistory(config, manifest, { ...what, snapshot: readSnapshot(projectContext(config))?.snapshot ?? null }); } catch (error) { log(`  Run history was not updated (${error.code ?? error.message}).`); }
}

async function runFlow(browser, config, flow, scenario, watch) {
  const id = slug(flow.name) + (scenario ? `--${scenario}` : '');
  const base = config.apps.find((a) => a.id === flow.app || a.name === flow.app) ?? null;
  const app = scenario ? appInScenario(base, scenario) : base;
  const device = flow.device ?? app?.nativeDevice ?? 'desktop';
  if (app?.nativeDevice && device !== app.nativeDevice) throw new Error(`This app uses its native device "${app.nativeDevice}".`);
  if (flow.app && !app) throw new Error('Unknown journey app: ' + flow.app);
  const operations = apiOperations(app?.openapi);
  const mediaDir = `flows/${id}/${randomUUID()}`;
  const dir = path.join(config.outDir, mediaDir);
  fs.mkdirSync(dir, { recursive: true });
  const videoDir = path.join(dir, '.video-tmp');
  const masks = maskSelectors(config, app, flow);
  const policy = recordingPolicy(flow, masks, config);
  if (policy.record) {
    const support = await videoSupport(browser, videoDir);
    if (!support.ok) {
      if (policy.required) throw new Error(`"${flow.name}" requires video. ${support.reason}`);
      Object.assign(policy, { record: false, reason: `No video. ${support.reason}` });
      log(`  ${policy.reason}. Saving step images only.`.replace('..', '.'));
    }
  }
  const record = policy.record;
  const extra = record ? { recordVideo: { dir: videoDir, size: config.devices[device].viewport } } : {};
  const { context, auth, unmatched } = await newContext(browser, config, device, flow.auth ?? null, extra, app);
  const page = await context.newPage();
  const started = Date.now();
  const steps = [];
  const extraContexts = [];
  const traceOrigin = app?.baseUrl ?? flow.startUrl;
  const watchers = new Map();
  function observe(target) {
    const watcher = watchPage(target, config, traceOrigin ? new URL(traceOrigin).origin : 'http://');
    const offset = Date.now() - started;
    const documentStatus = (response) => {
      const request = response.request();
      if (request.isNavigationRequest() && request.frame() === target.mainFrame()) watcher.status = response.status();
    };
    target.on('response', documentStatus);
    watchers.set(target, { watcher, offset, detach: () => target.off('response', documentStatus) });
  }
  observe(page);
  const traceRoutes = [...new Set([...(flow.trace?.routes ?? []), ...[...operations.values()].map((op) => op.route), ...manifestRoutes(app, config)])];
  const trace = flow.trace === false ? null : recordJourney(traceOrigin ? new URL(traceOrigin).origin : null, { ...flow.trace, routes: traceRoutes, operations });
  const boundaries = [];
  trace?.attach(page);
  let error = null;
  const watching = observeOptions(flow.observe ?? (watch || null));
  const recorder = watching && app ? createRecorder(config, { subject: id, name: flow.name, appId: app.id, app, options: watching, masks, mode: app.fixtures ? 'fixture' : 'live', device, trace, scenario, role: authProfile(config, flow.auth)?.name ?? null }) : null;
  // Watching starts after sign-in, so a sign-in form is never observed.
  await recorder?.attach(context);

  const step = async (name, opts = {}) => {
    const target = opts.page ?? page;
    const stepDevice = opts.device ?? target.__clearviewDevice ?? device;
    if (app?.nativeDevice && stepDevice !== app.nativeDevice) throw new Error('Step device differs from the native display.');
    // With observation on, wait for the page itself rather than for a fixed time.
    const settled = recorder && opts.settleMs == null ? await recorder.settle(target, { ready: opts.ready ?? null, deadline: opts.readyMs }) : null;
    if (!settled && opts.settleMs !== 0) await sleep(opts.settleMs ?? 600);
    const n = String(steps.length + 1).padStart(2, '0');
    const label = name ?? (safeText((await inspectPage(target, config)).heading, 80) || `step ${n}`);
    const file = `${mediaDir}/${n}-${slug(label)}.png`;
    const captured = await target.screenshot({ path: path.join(config.outDir, file), fullPage: !app?.nativeDevice && (opts.fullPage ?? false), animations: 'allow', mask: maskSelectors(config, app, flow, opts).map((sel) => target.locator(sel)) }).then(() => true, () => false);
    const inspection = await inspectPage(target, config);
    const observed = watchers.get(target);
    const issues = cleanIssues(issuesFor({ status: observed?.watcher.status, requestedUrl: target.url(), finalUrl: target.url(), inspection, events: observed?.watcher.events }));
    if (observed) {
      for (const issue of issues) if (issue.firstMs != null) { issue.firstMs += observed.offset; issue.lastMs += observed.offset; }
      const events = observed.watcher.events;
      events.console = []; events.pageErrors = []; events.requests = [];
      events.timing.clear();
    }
    const elapsedMs = Date.now() - started;
    const recent = trace?.since(target, boundaries.at(-1));
    if (trace) boundaries.push(trace.checkpoint());
    const wanted = opts.expect ?? [];
    const stateChecks = [];
    for (const e of wanted.filter((x) => x.state)) {
      const r = recorder ? await recorder.waitForState(target, e.state, e.withinMs) : null;
      const unavailable = !r || r.unavailable;
      const detail = !r ? 'State observation is off for this journey'
        : r.unavailable ? 'The current state could not be inspected'
          : r.ok ? 'This state is showing'
            : `The page shows "${r.saw ?? 'an unknown state'}"${r.earlier ? '. The expected state appeared earlier and has gone' : ''}`;
      stateChecks.push({ label: e.label ?? `State "${e.state}"`, kind: 'state', outcome: unavailable ? 'unavailable' : r.ok ? 'passed' : 'failed', detail, atMs: elapsedMs, expected: { state: e.state } });
    }
    const checks = [...stateChecks, ...await stepChecks(target, wanted.filter((x) => !x.state), recent, operations, elapsedMs)];
    const seen = recorder ? await recorder.current(target) : null;
    const resources = await stepResources(target);
    steps.push({ n: steps.length + 1, name: label, file: captured ? file : null, url: safeUrl(target.url()), device: stepDevice, heading: safeText(inspection.heading, 80), issues, checks, resources, elapsedMs, ...(seen ? { observation: seen.n, state: seen.state } : {}), ...(settled && !settled.settled ? { unsettled: settled.reason } : {}), t: target === page ? elapsedMs / 1000 : null });
    log(`  ${n} ${label}${issues.some((i) => i.severity !== 'info') ? ' ⚠ ' + issues.map((i) => i.kind).join(',') : ''}`);
    return steps[steps.length - 1];
  };
  /** Open another page (for example a phone visiting a QR link) that can be used with step({ page }). */
  const openPage = async ({ device: d = app?.nativeDevice ?? 'phone', auth: a = null } = {}) => {
    if (app?.nativeDevice && d !== app.nativeDevice) throw new Error('This app uses its native display for all steps.');
    const ctx = await newContext(browser, config, d, a, {}, app);
    extraContexts.push(ctx.context);
    await recorder?.attach(ctx.context, 'device');
    const p = await ctx.context.newPage();
    p.__clearviewDevice = d;
    observe(p);
    trace?.attach(p);
    return p;
  };

  try {
    if (flow.startPath || flow.startUrl) await page.goto(flow.startUrl ?? app.baseUrl + flow.startPath, { waitUntil: 'domcontentloaded', timeout: config.capture.timeoutMs });
    await flow.run({
      page, context, step, openPage, app, scenario, baseUrl: app?.baseUrl, device, sleep, auth,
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
  const observed = recorder ? await recorder.finish({ requests: trace?.all() ?? [], steps: steps.map((s) => ({ n: s.n, name: s.name, observation: s.observation ?? null, failed: s.checks.some((c) => c.outcome === 'failed') })) }) : null;
  for (const { watcher, detach } of watchers.values()) { watcher.stop(); detach(); }
  const video = page.video();
  for (const c of extraContexts) await c.close().catch(() => {});
  await context.close();
  let videoFile = null;
  if (record && video) {
    const src = await video.path().catch(() => null);
    if (src && fs.existsSync(src)) {
      videoFile = `${mediaDir}/${id}.webm`;
      fs.renameSync(src, path.join(config.outDir, videoFile));
    }
  }
  fs.rmSync(videoDir, { recursive: true, force: true });
  return {
    mode: app?.fixtures ? 'fixture' : 'live',
    ...(scenario ? { scenario, scenarioLabel: app.scenarios[scenario].label ?? scenario, scenarioVersion: scenarioVersion(base, scenario), baseId: slug(flow.name) } : {}),
    ...(observed ? { states: observed } : {}),
    ...(unmatched?.size ? { unmatched: [...unmatched].sort() } : {}),
    id, name: flow.name + (scenario ? ` · ${app.scenarios[scenario].label ?? scenario}` : ''), app: app?.name ?? null, appId: app?.id ?? null, device, description: flow.description ?? null,
    ...(policy.reason ? { videoNote: policy.reason } : {}),
    auth: authProfile(config, flow.auth)?.name ?? null, steps, video: videoFile, error,
    durationSec: Math.round((Date.now() - started) / 100) / 10, capturedAt: new Date().toISOString(),
    viewport: contextOptions(config, device).viewport,
  };
}

function manifestRoutes(app, config) {
  const discovered = loadManifest(config).apps?.find((a) => a.id === app?.id)?.routes ?? [];
  return [...new Set([...discovered.map((item) => item.pattern), ...((app?.screens ?? []).map((s) => s.path))].filter((route) => typeof route === 'string' && route.startsWith('/') && !/[?#]/.test(route)))];
}

/**
 * Watch a running test app while a person uses it. Clear View presses nothing. Ends after `seconds` or on abort.
 * The result is a live recording with states and no checks.
 */
export async function observeLive(config, { connect, app: wanted, name = 'Live session', seconds = 300, signal } = {}) {
  const app = config.apps.find((a) => !wanted || a.id === wanted || a.name === wanted);
  if (!app) throw new Error('Choose an app from the config with --app.');
  const browser = await attachTo(connect);
  const context = browser.contexts()[0];
  if (!context) { await browser.close(); throw new Error('The app has no open window to watch.'); }
  const id = 'live-' + slug(name), masks = maskSelectors(config, app);
  const recorder = createRecorder(config, { subject: id, name, appId: app.id, app, options: observeOptions(app.observe ?? true), masks, mode: 'live', device: 'running window' });
  await recorder.attach(context);
  await new Promise((resolve) => { const timer = setTimeout(resolve, Math.min(3600, Math.max(1, seconds)) * 1000); const stop = () => { clearTimeout(timer); resolve(); }; if (signal?.aborted) stop(); signal?.addEventListener('abort', stop, { once: true }); browser.once('disconnected', stop); });
  const states = await recorder.finish();
  await browser.close().catch(() => {}); // only disconnects; the app keeps running
  if (!states) throw new Error(`No page at ${app.baseUrl} was seen. Check the app address in the config.`);
  const manifest = loadManifest(config);
  const entry = { mode: 'live', id, name, app: app.name, appId: app.id, device: 'running window', description: 'Watched while a person used the app.', auth: null, steps: [], video: null, error: null, durationSec: null, capturedAt: new Date().toISOString(), viewport: null, states };
  manifest.flows = [...(manifest.flows ?? []).filter((f) => f.id !== id), entry];
  saveManifest(config, manifest);
  return entry;
}
