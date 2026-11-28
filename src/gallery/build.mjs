// Build the static review gallery: index.html + data.js + assets/ inside the output folder.
// Opens straight from disk; `clearview serve` adds saving comments into the repo.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadManifest } from '../capture/capture.mjs';
import { writeCoverage } from '../coverage.mjs';
import { loadReview } from '../review/store.mjs';
import { ensureTask, DEFAULT_ROLES } from '../agents/tasks.mjs';
import { uiMap, uiMapMermaid, writeAgentIndex } from '../analyze/uimap.mjs';
import { EXPLAIN, SCORE_HELP } from '../explain.mjs';
import { escapeHtml, inlineJson, readJson, toPosix, writeText } from '../util/common.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

export function mermaidAsset() {
  const pkg = require.resolve('mermaid/package.json');
  return path.join(path.dirname(pkg), 'dist', 'mermaid.min.js');
}

export function buildGallery(config) {
  const manifest = loadManifest(config);
  const coverage = writeCoverage(config, manifest);
  const map = readJson(path.join(config.outDir, 'map', 'map.json'), null);
  const review = loadReview(config.review.dir);
  const roles = { ...DEFAULT_ROLES, ...(config.agents ?? {}), roles: { ...DEFAULT_ROLES.roles, ...(config.agents?.roles ?? {}) }, agents: { ...DEFAULT_ROLES.agents, ...(config.agents?.agents ?? {}) } };
  review.comments.forEach((c) => ensureTask(c, roles));
  const health = readJson(path.join(config.outDir, 'health.json'), null);
  const ui = uiMap(manifest).map((a) => ({ ...a, mermaid: uiMapMermaid(a) }));
  writeAgentIndex(config, { manifest, review, map, health });
  const assets = path.join(config.outDir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  fs.copyFileSync(path.join(here, 'client', 'app.js'), path.join(assets, 'app.js'));
  fs.copyFileSync(path.join(here, 'client', 'app.css'), path.join(assets, 'app.css'));
  fs.copyFileSync(path.join(here, 'client', 'icon.svg'), path.join(assets, 'icon.svg'));
  {
    const src = mermaidAsset();
    const dest = path.join(assets, 'mermaid.min.js');
    if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(src).size) fs.copyFileSync(src, dest);
  }
  const usedDevices = new Set(manifest.screens.flatMap((s) => Object.keys(s.shots ?? {})));
  const devices = Object.keys(config.devices).filter((d) => usedDevices.has(d));
  const data = {
    project: config.name,
    generatedAt: new Date().toISOString(),
    devices: devices.length ? devices : Object.keys(config.devices),
    appOrder: config.apps.map((a) => a.id),
    manifest,
    coverage,
    map,
    review,
    health,
    ui,
    explain: EXPLAIN,
    scoreHelp: SCORE_HELP,
    agents: roles.agents,
    roleMap: roles.roles,
    author: config.review.author,
    reviewPath: toPosix(path.relative(config.root, config.review.dir)) || '.',
    reviewRel: toPosix(path.relative(config.outDir, config.review.dir)) || '.',
  };
  writeText(path.join(config.outDir, 'data.js'), `window.CLEARVIEW = ${inlineJson(data)};\n`);
  writeText(path.join(config.outDir, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(config.name)} · Clear View</title>
<link rel="stylesheet" href="assets/app.css">
<link rel="icon" href="assets/icon.svg" type="image/svg+xml">
<script>try{const t=localStorage.getItem("clearview:theme");if(t&&t!=="system")document.documentElement.dataset.theme=t}catch{}</script>
</head><body>
<div id="app" class="app"><p class="loading">Loading…</p></div>
<noscript>This gallery needs JavaScript.</noscript>
<script src="data.js"></script>
<script src="assets/app.js"></script>
</body></html>
`);
  return { file: path.join(config.outDir, 'index.html'), screens: manifest.screens.length, flows: manifest.flows?.length ?? 0, coverage };
}
