// Browser launch and per-(auth, device) contexts, built on Playwright (Apache-2.0).
import fs from 'node:fs';
import path from 'node:path';
import { resolveSecret } from '../config.mjs';
import { sleep } from '../util/common.mjs';
import { attachFixtures } from './simulation.mjs';

export async function launch(config) {
  const playwright = await import('playwright');
  const engine = config.browser.engine ?? 'chromium';
  if (!['chromium', 'firefox', 'webkit'].includes(engine)) throw new Error('browser.engine must be chromium, firefox or webkit.');
  const { chromium } = playwright;
  const opts = { headless: config.browser.headless !== false, args: config.browser.args ?? [] };
  if (config.browser.channel) opts.channel = config.browser.channel;
  if (config.browser.executablePath) opts.executablePath = config.browser.executablePath;
  if (engine !== 'chromium') {
    try { return await playwright[engine].launch(opts); } catch (error) {
      if (/Executable doesn't exist|playwright install/i.test(error.message)) throw new Error(`${engine === 'webkit' ? 'WebKit' : 'Firefox'} is not installed. Run: npx playwright install ${engine}. Source questions and saved recordings still work.`);
      throw error;
    }
  }
  try {
    return await chromium.launch(opts);
  } catch (error) {
    // Bundled Chromium missing: fall back to an installed Chrome before giving up.
    if (!opts.channel && /Executable doesn't exist|playwright install/i.test(error.message)) {
      return chromium.launch({ ...opts, channel: 'chrome' });
    }
    throw error;
  }
}

export function contextOptions(config, deviceName, extra = {}) {
  const d = config.devices[deviceName];
  if (!d) throw new Error(`Unknown device "${deviceName}". Known: ${Object.keys(config.devices).join(', ')}`);
  const { viewport, screen, deviceScaleFactor, isMobile, hasTouch, userAgent, colorScheme, locale, timezoneId } = d;
  return {
    viewport, screen, deviceScaleFactor, ...(config.browser?.engine === 'firefox' ? {} : { isMobile }), hasTouch, userAgent,
    colorScheme: colorScheme ?? config.capture.colorScheme,
    locale: locale ?? config.capture.locale,
    timezoneId: timezoneId ?? config.capture.timezoneId,
    reducedMotion: config.capture.reducedMotion,
    ignoreHTTPSErrors: config.browser.ignoreHTTPSErrors ?? false,
    ...extra,
  };
}

/** Resolve an auth reference (profile name or inline object) to a profile. */
export function authProfile(config, ref) {
  if (!ref) return null;
  if (typeof ref === 'object') return ref;
  const profile = config.auth?.[ref];
  if (!profile) throw new Error(`Unknown auth profile "${ref}". Define it under config.auth.`);
  return { name: ref, ...profile };
}

/**
 * Sign in a fresh context. Supported profile types:
 *  - { type: 'form', loginUrl, username, password, usernameSelector?, passwordSelector?, submitSelector?, success? }
 *  - { type: 'storageState', path }
 *  - { type: 'script', run: async ({ page, context, secret }) => boolean }
 * Credentials are resolved at run time ({ env: 'NAME' } or { file, key }); they never reach the manifest.
 */
export async function signIn(context, profile, config) {
  if (!profile) return { ok: true };
  const secret = (v) => resolveSecret(v, config.baseDir);
  const page = await context.newPage();
  try {
    if (profile.type === 'script') {
      const ok = await profile.run({ page, context, secret, config });
      return { ok: ok !== false };
    }
    if (profile.type === 'form' || !profile.type) {
      const username = secret(profile.username);
      const password = secret(profile.password);
      if (!username || !password) return { ok: false, reason: `credentials missing for auth profile "${profile.name ?? 'inline'}"` };
      await page.goto(profile.loginUrl, { waitUntil: 'domcontentloaded', timeout: config.capture.timeoutMs });
      const user = page.locator(profile.usernameSelector ?? 'input[type=email], input[name=email], input[name=username], input[autocomplete=username]').first();
      await user.waitFor({ state: 'visible', timeout: 20000 });
      await user.fill(username);
      if (profile.twoStep) { await page.keyboard.press('Enter'); await sleep(800); }
      const pass = page.locator(profile.passwordSelector ?? 'input[type=password]').first();
      await pass.waitFor({ state: 'visible', timeout: 20000 });
      await pass.fill(password);
      if (profile.submitSelector) await page.locator(profile.submitSelector).first().click();
      else await pass.press('Enter');
      await page.waitForURL((url) => !String(url).includes(new URL(profile.loginUrl).pathname), { timeout: 30000 }).catch(() => {});
      await page.waitForLoadState('domcontentloaded').catch(() => {});
      await sleep(800);
      const stillOnLogin = page.url().includes(new URL(profile.loginUrl).pathname);
      const ok = profile.success ? await profile.success(page) : !stillOnLogin;
      return { ok, reason: ok ? undefined : `still on ${page.url()} after sign-in` };
    }
    throw new Error(`Unknown auth type "${profile.type}"`);
  } finally {
    await page.close().catch(() => {});
  }
}

export async function newContext(browser, config, deviceName, authRef, extra = {}, app = null) {
  if (app?.fixtures && authRef) throw new Error('Fixture apps use synthetic signed-in pages. Remove the live auth profile.');
  const profile = authProfile(config, authRef);
  const opts = contextOptions(config, deviceName, extra);
  if (app?.fixtures) opts.serviceWorkers = 'block';
  if (profile?.type === 'storageState') {
    const file = path.resolve(config.baseDir, profile.path);
    if (fs.existsSync(file)) opts.storageState = file;
  }
  const context = await browser.newContext(opts);
  const unmatched = app?.fixtures ? await attachFixtures(context, app) : null;
  let auth = { ok: true };
  if (profile && profile.type !== 'storageState') {
    auth = await signIn(context, profile, config).catch((e) => ({ ok: false, reason: e.message }));
    // Dev servers sometimes compile the sign-in route on first hit; one retry avoids a false "sign-in failed".
    if (!auth.ok && !/credentials missing|Set /.test(auth.reason ?? '')) auth = await signIn(context, profile, config).catch((e) => ({ ok: false, reason: e.message }));
  }
  return { context, auth, profile, unmatched };
}

const videoChecks = new WeakMap();
/** Can this browser record? Checked once, before any journey acts, so a missing encoder never interrupts a run. */
export function videoSupport(browser, dir) {
  if (!videoChecks.has(browser)) videoChecks.set(browser, (async () => {
    let context;
    try {
      context = await browser.newContext({ viewport: { width: 64, height: 64 }, recordVideo: { dir, size: { width: 64, height: 64 } } });
      const page = await context.newPage();
      await page.close();
      await context.close();
      return { ok: true };
    } catch (error) {
      await context?.close().catch(() => {});
      return { ok: false, reason: /ffmpeg|Executable doesn't exist/i.test(error.message) ? 'The video encoder is not installed. Run: npx playwright install ffmpeg' : 'This browser could not start a recording.' };
    }
  })());
  return videoChecks.get(browser);
}

/** Attach to a test app that already runs with a debugging port, such as an Electron or WebView2 test build. This computer only. */
export async function attachTo(address) {
  const url = new URL(address);
  if (!['http:', 'ws:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Attach only to an address on this computer, for example http://127.0.0.1:9222.');
  const { chromium } = await import('playwright');
  try { return await chromium.connectOverCDP(address, { timeout: 5000 }); } catch { throw new Error(`Nothing is accepting a debugging connection at ${url.host}. Start the test app with --remote-debugging-port=${url.port || 9222}.`); }
}
