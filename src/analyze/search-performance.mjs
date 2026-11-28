import fs from 'node:fs';
import path from 'node:path';
import { loadManifest } from '../capture/capture.mjs';
import { readJson, writeJson } from '../util/common.mjs';

// English Search Console Pages CSV. Quoted fields may contain commas or doubled quotes.
function csvRows(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && char === ',') { row.push(field); field = ''; }
    else if (!quoted && char === '\n') { rows.push([...row, field.trimEnd()]); row = []; field = ''; }
    else field += char;
  }
  if (quoted) throw new Error('Unclosed quote in CSV.');
  if (row.length || field.trim()) rows.push([...row, field.trimEnd()]);
  return rows;
}

export const readSearchPerformance = (config) => readJson(path.join(config.outDir, 'search-performance.json'), {});

export function importSearchPerformance(config, file, { app: id, from, to }) {
  const validDate = (d) => /^\d{4}-\d\d-\d\d$/.test(d ?? '') && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
  if (!file || !validDate(from) || !validDate(to) || from > to) throw new Error('Supply a Pages CSV with its --from and --to dates (YYYY-MM-DD).');
  const app = id ? config.apps.find((a) => a.id === id) : config.apps.length === 1 && config.apps[0];
  if (!app) throw new Error('Choose the configured app with --app.');
  if (fs.statSync(file).size > 8 * 1024 * 1024) throw new Error('Choose a Pages CSV under 8 MB.');
  const [header = [], ...rows] = csvRows(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const columns = ['Top pages', 'Clicks', 'Impressions', 'Position'].map((key) => header.indexOf(key));
  if (columns.includes(-1)) throw new Error('Choose the English Pages.csv export from Search Console performance.');
  const origin = new URL(app.publicOrigin ?? app.baseUrl).origin;
  const byUrl = new Map();
  for (const screen of loadManifest(config).screens.filter((s) => s.appId === app.id && !s.auth)) {
    const url = new URL(screen.url);
    if (url.origin !== new URL(app.baseUrl).origin || url.search || url.hash) continue;
    const key = origin + url.pathname;
    byUrl.set(key, [...(byUrl.get(key) ?? []), screen.id]);
  }
  const screens = {};
  for (const row of rows) {
    const [url, ...values] = columns.map((col) => row[col]?.trim());
    const ids = byUrl.get(url);
    if (!ids) continue;
    const [clicks, impressions, position] = values.map((v) => v && /^\d+(?:\.\d+)?$/.test(v) ? Number(v) : NaN);
    if (!Number.isInteger(clicks) || !Number.isInteger(impressions) || !(position >= 0) || !Number.isFinite(position)) throw new Error('Invalid metrics in a matched page row.');
    for (const screen of ids) screens[screen] = { clicks, impressions, position };
  }
  if (!Object.keys(screens).length) throw new Error('No captured public pages matched. Check the app publicOrigin and recapture the relevant routes.');
  const reports = readSearchPerformance(config);
  reports[app.id] = { from, to, importedAt: new Date().toISOString(), screens };
  writeJson(path.join(config.outDir, 'search-performance.json'), reports);
  return Object.keys(screens).length;
}
