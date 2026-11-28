// Build the static review gallery: index.html + data.js + assets/ inside the output folder.
// Opens straight from disk; `clearview serve` adds saving comments into the repo.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadManifest } from '../capture/capture.mjs';
import { writeCoverage } from '../coverage.mjs';
import { loadReview } from '../review/store.mjs';
import { ensureTask, KIND_WORDS, rolesFor } from '../agents/tasks.mjs';
import { CONNECTORS, connectionSnippet, LAZYWEB_MCP, REFERENCE_SOURCES, RESEARCH_GUIDANCE } from '../agents/integrations.mjs';
import { DEVICE_PRESETS } from '../capture/presets.mjs';
import { uiMap, uiMapMermaid, writeAgentIndex } from '../analyze/uimap.mjs';
import { EXPLAIN, SCORE_HELP } from '../explain.mjs';
import { escapeHtml, inlineJson, readJson, toPosix, writeText } from '../util/common.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

export function mermaidAsset() {
  try {
    return path.join(path.dirname(require.resolve('mermaid/package.json')), 'dist', 'mermaid.min.js');
  } catch {
    // Fallback: walk up from this file looking for node_modules/mermaid (helps with unusual installs).
    for (let dir = here; dir !== path.dirname(dir); dir = path.dirname(dir)) {
      const candidate = path.join(dir, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js');
      if (fs.existsSync(candidate)) return candidate;
    }
    throw new Error('Could not find the mermaid package. Reinstall Clear View (npm install clear-view).');
  }
}

export function buildGallery(config) {
  const manifest = loadManifest(config);
  const coverage = writeCoverage(config, manifest);
  const map = readJson(path.join(config.outDir, 'map', 'map.json'), null);
  const review = loadReview(config.review.dir);
  const roles = rolesFor(config);
  review.comments.forEach((c) => ensureTask(c, roles));
  const health = readJson(path.join(config.outDir, 'health.json'), null);
  const ui = uiMap(manifest).map((a) => ({ ...a, mermaid: uiMapMermaid(a) }));
  writeAgentIndex(config, { manifest, review, map, health });
  const assets = path.join(config.outDir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  fs.copyFileSync(path.join(here, 'client', 'app.js'), path.join(assets, 'app.js'));
  fs.copyFileSync(path.join(here, 'client', 'app.css'), path.join(assets, 'app.css'));
  fs.copyFileSync(path.join(here, 'client', 'icon.svg'), path.join(assets, 'icon.svg'));
  fs.copyFileSync(path.join(here, 'client', 'workspace-art.webp'), path.join(assets, 'workspace-art.webp'));
  {
    const src = mermaidAsset();
    const dest = path.join(assets, 'mermaid.min.js');
    if (!fs.existsSync(dest) || fs.statSync(dest).size !== fs.statSync(src).size) fs.copyFileSync(src, dest);
  }
  const usedDevices = new Set(manifest.screens.flatMap((s) => Object.keys(s.shots ?? {})));
  const devices = [...new Set([...Object.keys(config.devices), ...usedDevices])];
  const deviceInfo = Object.fromEntries(Object.entries({ ...DEVICE_PRESETS, ...config.devices }).map(([id, device]) => [
    id, { label: device.label, viewport: device.viewport, category: device.category ?? (device.isMobile ? 'Phone' : 'Computer') },
  ]));
  const data = {
    project: config.name,
    generatedAt: new Date().toISOString(),
    devices,
    deviceInfo,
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
    noteRules: KIND_WORDS.map(([kind, pattern]) => [kind, pattern.source]),
    connectors: CONNECTORS.map((connector) => ({ ...connector, snippet: connectionSnippet(connector.id) })),
    research: { sources: REFERENCE_SOURCES, guidance: RESEARCH_GUIDANCE, lazywebMcp: LAZYWEB_MCP },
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
<script>try{const t=JSON.parse(localStorage.getItem("clearview:theme"));if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch{}</script>
</head><body>
<div id="app" class="app"><p class="loading">Loading…</p></div>
<noscript>This gallery needs JavaScript.</noscript>
<script src="data.js"></script>
<script src="assets/app.js"></script>
</body></html>
`);
  return { file: path.join(config.outDir, 'index.html'), screens: manifest.screens.length, flows: manifest.flows?.length ?? 0, coverage };
}
