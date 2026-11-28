import path from 'node:path';
import fs from 'node:fs';
import robotsParser from 'robots-parser';
import { loadManifest } from '../capture/capture.mjs';
import { readJson, writeJson } from '../util/common.mjs';

export const readCrawlerPolicy = (config) => readJson(path.join(config.outDir, 'crawler-policy.json'), {});

export function inspectCrawlerPolicy(config, file, id) {
  const app = id ? config.apps.find((a) => a.id === id) : config.apps.length === 1 && config.apps[0];
  if (!app || !file) throw new Error('Choose a robots.txt file and its configured --app.');
  if (fs.statSync(file).size > 500 * 1024) throw new Error('Supply a robots.txt file up to 500 KiB.');
  const text = fs.readFileSync(file, 'utf8');
  if (/^\s*</.test(text) || text.includes('\0')) throw new Error('Expected a plain-text robots.txt file.');
  const origin = new URL(app.publicOrigin ?? app.baseUrl).origin;
  const policy = robotsParser(origin + '/robots.txt', text);
  const screens = {};
  for (const screen of loadManifest(config).screens.filter((s) => s.appId === app.id && !s.auth)) {
    const url = new URL(screen.url);
    if (url.origin !== new URL(app.baseUrl).origin) continue;
    const target = origin + url.pathname + url.search;
    screens[screen.id] = Object.fromEntries(['Googlebot', 'OAI-SearchBot'].map((ua) => [ua, {
      allowed: policy.isAllowed(target, ua) ?? null, line: policy.getMatchingLineNumber(target, ua) || null,
    }]));
  }
  if (!Object.keys(screens).length) throw new Error('Capture public pages for this app first.');
  const reports = readCrawlerPolicy(config);
  reports[app.id] = { origin, inspectedAt: new Date().toISOString(), screens };
  writeJson(path.join(config.outDir, 'crawler-policy.json'), reports);
  return Object.keys(screens).length;
}
