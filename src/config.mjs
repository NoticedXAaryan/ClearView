// Load and normalise clearview.config.(mjs|js|json). The config is code, so it can read secrets from
// environment variables or a git-ignored file at run time; the tool itself never writes secrets anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { slug } from './util/common.mjs';
import { observeOptions } from './capture/observe/recorder.mjs';
import { checkFixtures, checkScenarios } from './capture/simulation.mjs';

export const CONFIG_NAMES = ['clearview.config.mjs', 'clearview.config.js', 'clearview.config.json'];

export const DEFAULT_DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

export const DEFAULT_ERROR_TEXT = [
  'Application error', 'Unhandled Runtime Error', 'Internal Server Error', 'This page could not be found',
  'Something went wrong', 'Cannot GET', '404: NOT_FOUND',
];

/** Identity helper so config files get editor completion via JSDoc. */
export const defineConfig = (config) => config;

export function findConfig(cwd = process.cwd()) {
  for (const name of CONFIG_NAMES) {
    const file = path.join(cwd, name);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

export async function loadConfig(file) {
  const resolved = file ? path.resolve(file) : findConfig();
  if (!resolved || !fs.existsSync(resolved)) throw new Error(`No config found. Run \`clearview init\` or pass --config <file>.`);
  const raw = resolved.endsWith('.json')
    ? JSON.parse(fs.readFileSync(resolved, 'utf8'))
    : (await import(pathToFileURL(resolved).href + `?t=${Date.now()}`)).default;
  const config = typeof raw === 'function' ? await raw() : raw;
  return normalizeConfig(config, path.dirname(resolved), resolved);
}

/** Settings for a folder that has no config yet: the inventory works, captures stay off. */
export function inventoryConfig(root) {
  return { ...normalizeConfig({ name: path.basename(root), apps: [] }, root), file: null, inventoryOnly: true };
}

/** Resolve `{ env: 'NAME' }` / `{ file, key }` / plain strings into secret values at run time. */
export function resolveSecret(value, baseDir = process.cwd()) {
  if (value == null) return undefined;
  if (typeof value === 'string') return value;
  if (typeof value === 'function') return value();
  if (value.env) return process.env[value.env];
  if (value.file) {
    const file = path.resolve(baseDir, value.file);
    if (!fs.existsSync(file)) return undefined;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value.key ? value.key.split('.').reduce((o, k) => o?.[k], data) : data;
  }
  return undefined;
}

export function normalizeConfig(config, baseDir = process.cwd(), file = null) {
  if (!config || typeof config !== 'object') throw new Error('Config must export an object.');
  const root = path.resolve(baseDir, config.root ?? '.');
  const outDir = path.resolve(baseDir, config.outDir ?? '.clearview');
  const devices = config.devices ?? DEFAULT_DEVICES;
  const apps = (config.apps ?? []).map((app, i) => {
    if (!app.name) throw new Error(`apps[${i}] needs a name.`);
    if (!app.baseUrl) throw new Error(`apps[${i}] (${app.name}) needs a baseUrl.`);
    if (app.fixtures != null) checkFixtures(app.fixtures);
    if (app.observe != null) observeOptions(app.observe);
    if (app.scenarios != null) checkScenarios(app.scenarios, app);
    if (app.nativeDevice && !Object.hasOwn(devices, app.nativeDevice)) throw new Error(`Unknown native device for ${app.name}: ${app.nativeDevice}`);
    return {
      id: app.id ?? slug(app.name),
      screens: [],
      params: {},
      exclude: [],
      ...app,
      devices: app.nativeDevice ? [app.nativeDevice] : app.devices ?? Object.keys(devices),
      baseUrl: app.baseUrl.replace(/\/$/, ''),
      discover: app.discover ? { ...app.discover, dir: app.discover.dir ? path.resolve(root, app.discover.dir) : undefined } : null,
    };
  });
  const ids = new Set();
  for (const app of apps) { if (ids.has(app.id)) throw new Error(`Duplicate app id "${app.id}".`); ids.add(app.id); }
  if (apps.some((app) => app.fixtures) && config.flows?.some((flow) => !flow.app)) throw new Error('Choose an app for each journey when using fixtures.');
  for (const flow of config.flows ?? []) observeOptions(flow.observe);
  const flowIds = (config.flows ?? []).map((flow) => slug(flow.name));
  if (new Set(flowIds).size !== flowIds.length) throw new Error('Journey names must produce unique IDs. Rename a duplicate journey.');
  return {
    ...config,
    file,
    baseDir,
    root,
    name: config.name ?? path.basename(root),
    outDir,
    devices,
    apps,
    flows: config.flows ?? [],
    capture: { settleMs: 1200, timeoutMs: 60000, fullPage: true, concurrency: 1, ...(config.capture ?? {}) },
    checks: {
      ...config.checks,
      errorTextScope: config.checks?.errorTextScope ?? (config.checks?.errorText ? 'body' : 'error-surface'),
      errorText: config.checks?.errorText ?? DEFAULT_ERROR_TEXT,
      ignoreConsole: config.checks?.ignoreConsole ?? [],
      ignoreRequests: config.checks?.ignoreRequests ?? [],
      overflow: config.checks?.overflow ?? true,
    },
    review: { dir: path.resolve(baseDir, config.review?.dir ?? 'clearview-review'), author: config.review?.author ?? process.env.CLEARVIEW_AUTHOR ?? null },
    map: config.map ?? null,
    openDesign: config.openDesign ?? null,
    browser: { headless: true, ...(config.browser ?? {}) },
  };
}
