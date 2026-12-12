import { readCrawlerPolicy } from '../analyze/crawler-policy.mjs';
// Build the static review gallery: index.html + data.js + assets/ inside the output folder.
// Opens straight from disk; `clearview serve` adds saving comments into the repo.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readSearchPerformance } from '../analyze/search-performance.mjs';
import { assetModels } from '../agents/assets.mjs';
import { SECTION_REFERENCES } from '../agents/section-references.mjs';
import { mobileReports } from '../analyze/mobile.mjs';
import { loadManifest } from '../capture/capture.mjs';
import { writeCoverage } from '../coverage.mjs';
import { loadReview } from '../review/store.mjs';
import { ensureTask, KIND_WORDS, rolesFor } from '../agents/tasks.mjs';
import { CONNECTORS, connectionSnippet, LAZYWEB_MCP, REFERENCE_SOURCES, RESEARCH_GUIDANCE } from '../agents/integrations.mjs';
import { DEVICE_PRESETS } from '../capture/presets.mjs';
import { uiMap, uiMapMermaid, writeAgentIndex } from '../analyze/uimap.mjs';
import { EXPLAIN, SCORE_HELP } from '../explain.mjs';
import { galleryProjection, openProject } from '../project/index.mjs';
import { investigations, readHistory } from '../project/history.mjs';
import { scenarioVersion } from '../capture/simulation.mjs';
import { readExpected } from '../review/expected.mjs';
import { escapeHtml, inlineJson, readJson, slug, toPosix, writeText } from '../util/common.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const CLIENT = ['app.js', 'workspace.js', 'states.js', 'app.css', 'journeys.css', 'workspace.css'];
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
    throw new Error('Could not find the mermaid package. Reinstall Clear View using the project’s getting-started guide.');
  }
}

/** Every screen, state and device with what is known about it. Missing cells stay visible as missing. */
export function stateMatrix(config, manifest) {
  return config.apps.filter((app) => app.scenarios).map((app) => {
    const screens = manifest.screens.filter((s) => s.appId === app.id);
    const cell = (screen, scenario, device) => {
      const shot = scenario ? screen.states?.[scenario]?.[device] : screen.shots?.[device];
      const recipe = `clearview capture --screen ${screen.id} --device ${device}${scenario ? ` --scenario ${scenario}` : ''}`;
      if (!shot) return { status: 'never', recipe };
      if (!shot.file) return { status: 'failed', recipe, at: shot.capturedAt };
      if (scenario && shot.scenarioVersion !== scenarioVersion(app, scenario)) return { status: 'outdated', recipe, at: shot.capturedAt, file: shot.file };
      const issues = shot.issues.filter((i) => i.severity !== 'info' && !['request', 'console', 'slow'].includes(i.kind));
      return { status: shot.expected?.outcome === 'failed' ? 'unexpected' : issues.length ? 'issues' : shot.expected ? 'verified' : 'captured', recipe, at: shot.capturedAt, file: shot.file, issues: issues.map((i) => i.kind), unmatched: shot.unmatched ?? [] };
    };
    return { appId: app.id, app: app.name, scenarios: [{ id: null, label: 'Normal' }, ...Object.entries(app.scenarios).map(([id, s]) => ({ id, label: s.label ?? id }))], devices: app.devices, screens: screens.map((s) => ({ id: s.id, name: s.name, cells: Object.fromEntries([null, ...Object.keys(app.scenarios)].flatMap((sc) => app.devices.map((d) => [`${sc ?? ''}|${d}`, cell(s, sc, d)]))) })) };
  });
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
  for (const name of CLIENT) fs.copyFileSync(path.join(here, 'client', name), path.join(assets, name));
  for (const icon of ['icon.svg', 'icon-192.png', 'icon-512.png']) {
    fs.copyFileSync(path.join(here, 'client', icon), path.join(assets, icon));
  }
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
    code: galleryProjection(openProject(config)),
    inventoryOnly: !!config.inventoryOnly,
    investigations: investigations(manifest, readHistory(config.outDir)),
    expected: readExpected(config),
    states: stateMatrix(config, manifest),
    runs: readHistory(config.outDir).runs.slice(0, 60),
    configuredJourneys: (config.flows ?? []).map((flow) => ({ id: slug(flow.name), name: flow.name, app: flow.app ?? null, scenarios: Object.entries(config.apps.find((a) => a.id === flow.app || a.name === flow.app)?.scenarios ?? {}).map(([id, s]) => ({ id, label: s.label ?? id })) })),
    mobileReports: mobileReports(config),
    searchPerformance: readSearchPerformance(config),
    crawlerPolicy: readCrawlerPolicy(config),
    tools: [
      ['Playwright', 'Browser captures and recorded journeys'],
      ['axe-core', config.checks?.a11y === false ? 'Disabled in this config' : 'Accessibility checks during capture'],
      ['Mermaid', 'Renders diagrams when a map is opened'],
      ['robots-parser', 'Matches Googlebot and ChatGPT Search rules from a supplied robots.txt'],
      ['YAML', 'Reads infrastructure configuration'],
      ['PostgreSQL driver', 'Optional, for configured PostgreSQL database readers'],
      ['Git', 'Local prototype worktrees and tracked-file auditing'],
      ['ADB / Xcode Simulator', 'Optional live captures for Android / iOS'],
      ['Maestro / JUnit', 'Imports results from your existing mobile test runner'],
      ...(config.plugins ?? []).map((plugin) => [typeof plugin === 'string' ? path.basename(plugin) : plugin.name ?? 'Custom plugin', 'Configured project plugin']),
    ],
    coverage,
    map,
    review,
    health,
    ui,
    explain: EXPLAIN,
    scoreHelp: SCORE_HELP,
    agents: roles.agents,
    roleMap: roles.roles,
    assetModels: assetModels(config),
    noteRules: KIND_WORDS.map(([kind, pattern]) => [kind, pattern.source]),
    connectors: CONNECTORS.map((connector) => ({ ...connector, snippet: connectionSnippet(connector.id) })),
    research: { sections: SECTION_REFERENCES, sources: REFERENCE_SOURCES, guidance: RESEARCH_GUIDANCE, lazywebMcp: LAZYWEB_MCP },
    author: config.review.author,
    reviewPath: toPosix(path.relative(config.root, config.review.dir)) || '.',
    reviewRel: toPosix(path.relative(config.outDir, config.review.dir)) || '.',
  };
  writeText(path.join(config.outDir, 'data.js'), `window.CLEARVIEW = ${inlineJson(data)};\n`);
  writeText(path.join(config.outDir, 'manifest.webmanifest'), JSON.stringify({
    name: config.name + ' · Clear View', short_name: 'Clear View', start_url: './', scope: './', display: 'standalone',
    background_color: '#f4f3ef', theme_color: '#18213a', icons: [192, 512].map((size) => ({ src: `assets/icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png' })).concat({ src: 'assets/icon.svg', sizes: 'any', type: 'image/svg+xml' }),
  }));
  writeText(path.join(config.outDir, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(config.name)} · Clear View</title>
<link rel="manifest" href="manifest.webmanifest"><meta name="theme-color" content="#18213a">
<link rel="stylesheet" href="assets/app.css">
<link rel="stylesheet" href="assets/journeys.css">
<link rel="stylesheet" href="assets/workspace.css">
<link rel="icon" href="assets/icon.svg" type="image/svg+xml">
<script>try{const t=JSON.parse(localStorage.getItem("clearview:theme"));if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch{}</script>
</head><body>
<div id="app" class="app"><p class="loading">Loading…</p></div>
<noscript>This gallery needs JavaScript.</noscript>
<script src="data.js"></script>
<script src="assets/workspace.js"></script>
<script src="assets/states.js"></script>
<script src="assets/app.js"></script>
</body></html>
`);
  writeText(path.join(config.outDir, 'revision.json'), JSON.stringify({ generatedAt: data.generatedAt }));
  return { file: path.join(config.outDir, 'index.html'), screens: manifest.screens.length, flows: manifest.flows?.length ?? 0, coverage };
}
