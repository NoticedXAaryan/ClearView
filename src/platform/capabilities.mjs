// What works where, and how that is known. `verified` names the test and the machine it ran on.
// Building or importing a format is not proof that a platform's own runtime was exercised.
import fs from 'node:fs';
import os from 'node:os';

const V = 'verified', I = 'implemented', N = 'unsupported';
/** Modes: source reading, recorded media, element inspection, live observation, isolated replay with sample data. */
export const CAPABILITIES = [
  { surface: 'Windows 11 x64', kind: 'host', source: V, recorded: V, semantic: V, live: V, replay: V, evidence: 'Full test suite, Node 22.21' },
  { surface: 'Linux x64 (Ubuntu, WSL2)', kind: 'host', source: V, recorded: I, semantic: I, live: I, replay: I, evidence: 'Tests that need no browser, Node 22.21', limits: 'Browsers could not start on the test machine because system libraries were missing, so browser runs are unverified' },
  { surface: 'macOS', kind: 'host', source: I, recorded: I, semantic: I, live: I, replay: I, evidence: 'Not run', limits: 'No machine was available' },
  { surface: 'Chromium', kind: 'browser', source: N, recorded: V, semantic: V, live: V, replay: V, evidence: 'test/states.test.mjs, test/engines.test.mjs' },
  { surface: 'Firefox', kind: 'browser', source: N, recorded: V, semantic: V, live: N, replay: V, evidence: 'test/engines.test.mjs on Windows', limits: 'No attach to a running window. Main-content timing is not measured' },
  { surface: 'WebKit', kind: 'browser', source: N, recorded: V, semantic: V, live: N, replay: V, evidence: 'test/engines.test.mjs on Windows', limits: 'This is Playwright’s WebKit, not Safari on a Mac or iPhone. No attach to a running window' },
  { surface: 'Plain JavaScript and server-rendered HTML', kind: 'framework', source: V, recorded: V, semantic: V, live: V, replay: V, evidence: 'examples/service-desk' },
  { surface: 'React 18', kind: 'framework', source: V, recorded: V, semantic: V, live: V, replay: V, evidence: 'test/engines.test.mjs: portal, hydration, development source locations', limits: 'React 19 removed the location hint, so source files become candidates' },
  { surface: 'Vue 3', kind: 'framework', source: V, recorded: V, semantic: V, live: V, replay: V, evidence: 'test/engines.test.mjs: teleport, development source files' },
  { surface: 'Next.js', kind: 'framework', source: V, recorded: I, semantic: I, live: I, replay: I, evidence: 'Route and state reading from fixtures', limits: 'Not run against a Next.js server for this release' },
  { surface: 'Svelte', kind: 'framework', source: V, recorded: I, semantic: I, live: I, replay: I, evidence: 'Template conditions from fixtures', limits: 'Runtime not exercised' },
  { surface: 'Angular, Nuxt, Astro, SvelteKit', kind: 'framework', source: I, recorded: I, semantic: I, live: I, replay: I, evidence: 'Package recognition only', limits: 'Template states are not read. Add data-cv-state markers to name states' },
  { surface: 'Electron, WebView2 and other Chromium shells', kind: 'shell', source: V, recorded: I, semantic: I, live: I, replay: N, evidence: 'Attaching is verified against Chromium’s debugging port only', limits: 'Native menus and dialogs are outside the page' },
  { surface: 'Android', kind: 'native', source: N, recorded: V, semantic: I, live: N, replay: N, evidence: 'UI Automator files from a synthetic fixture', limits: 'No device or emulator was used. Web content inside an app is a boundary' },
  { surface: 'iOS', kind: 'native', source: N, recorded: V, semantic: I, live: N, replay: N, evidence: 'Page-source files from a synthetic fixture', limits: 'No device or simulator was used' },
  { surface: 'Flutter, React Native and native desktop', kind: 'native', source: N, recorded: I, semantic: I, live: N, replay: N, evidence: 'Portable screen format with synthetic Windows, macOS and Linux files', limits: 'The format is verified. Their runtimes are not' },
  { surface: 'APIs, queues, workers, command-line tools and libraries', kind: 'service', source: V, recorded: V, semantic: N, live: N, replay: N, evidence: 'test/project.test.mjs, imported traces' },
];

/** What this machine can do right now. Nothing is installed or started. */
export async function probe(config = null) {
  const engines = {};
  for (const name of ['chromium', 'firefox', 'webkit']) {
    try { const pw = await import('playwright'); const file = pw[name].executablePath(); engines[name] = fs.existsSync(file) ? 'installed' : 'not installed'; } catch { engines[name] = 'unknown'; }
  }
  const wanted = config?.browser?.engine ?? 'chromium';
  return { host: `${os.type()} ${os.release()} ${os.arch()}`, node: process.version, engines, using: wanted, withoutBrowser: ['source questions', 'saved recordings', 'imports', 'notes and tasks'] };
}
