import { inspectCrawlerPolicy } from './analyze/crawler-policy.mjs';
// Command-line interface. `clearview help` for usage. With no command, Clear View does the sensible thing:
// sets the project up if needed, then runs everything and opens the review gallery.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { inventoryConfig, loadConfig, findConfig } from './config.mjs';
import { planAll, capture, loadManifest } from './capture/capture.mjs';
import { watchSource } from './capture/watch.mjs';
import { attachMobileScreen } from './capture/android.mjs';
import { runFlows } from './capture/flows.mjs';
import { buildGallery } from './gallery/build.mjs';
import { importSearchPerformance } from './analyze/search-performance.mjs';
import { inspectProcesses } from './analyze/processes.mjs';
import { runAsset } from './agents/assets.mjs';
import { prototype } from './review/prototype.mjs';
import { serve } from './review/server.mjs';
import { buildMap } from './map/index.mjs';
import { computeCoverage, coverageMarkdown } from './coverage.mjs';
import { exportImages, exportPdf, exportOpenDesign } from './export/index.mjs';
import { loadReview, addComment, updateComment, importComments, changeReview, recoverReview } from './review/store.mjs';
import { claimNext, listTasks, startTask, updateClaim, completeTask, reopenTask, approveTask, assignTask, taskBrief, rolesFor, updateAgentRouting } from './agents/tasks.mjs';
import { CONNECTORS, connectionSnippet, setupConnection, LAZYWEB_MCP, REFERENCE_SOURCES, RESEARCH_GUIDANCE } from './agents/integrations.mjs';
import { DEVICE_PRESETS, forCaptureDevice } from './capture/presets.mjs';
import { runMcp } from './agents/mcp.mjs';
import { audit, plainSummary } from './analyze/audit.mjs';
import { stress } from './analyze/stress.mjs';
import { previewSetup, setup, writeAgentDocs } from './setup.mjs';
import { projectCommand, scanCommand } from './project/cli.mjs';
import { openProject } from './project/index.mjs';
import { pluginCommand, runHook } from './plugins.mjs';
import { explain } from './explain.mjs';
import { readJson, toPosix } from './util/common.mjs';
import { startWebServers } from './util/webserver.mjs';
import { journeyTrace, projectSettings } from './analyze/inspect.mjs';

export const HELP = `Clear View — see every screen of your product, point at what to change, and let AI agents do it.

Start here
  clearview                 set up (first time), check everything and open the review gallery
  clearview setup           look at this project and write clearview.config.mjs  (--agents adds AGENTS.md/CLAUDE.md notes)
  clearview up              capture + flows + map + audit + build, then open the gallery
  clearview explain         plain-language summary of how the product is doing

Understand the code (no config, browser or running app needed)
  scan [--root <dir>]       index files, packages, apps and connections  (--json, --fresh)
  project <question>        ask about the index: summary, find, explain, impact, path, changes, why, runbook, docs, tests
                            run  clearview project help  for every question and its options
  setup --preview           show detected apps and the config that would be written

Look
  capture [--scenario <name>|all]  screenshot every page on every device, with checks
  watch <file> --screen <id> --device <name>  refresh one capture when a source file changes
  flows [--check] [--observe] [--scenario <name>]  record journeys; --check exits nonzero for unmet or unavailable expectations
  observe --connect <address> ["<name>"]  watch a running test app on this computer (--app, --seconds)
  import-view <file> [--png <image>] [--scale <n>]  add a screen from Android, iOS or a desktop toolkit
  capabilities              what is verified on which platform, and what this computer can do
  trace "<journey>"          inspect recorded actions and request timing
  settings [--only <name>]  list project setting names and locations
  map                       database diagrams and an infrastructure map
  audit                     health report: speed, accessibility, security, broken links, gaps
  stress                    short load test of public pages (local hosts only by default)
  build                     rebuild the gallery from what was captured
  serve                     open the gallery and save notes into the repo
  discover                  list the pages found in the code
  ios <task-id>             attach an iOS Simulator display or --png <file>
  android <task-id>         attach the current Android display (--serial <device> or --png <file>)
  assets generate|collect|import <task-id> [file]   run the configured asset model or retrieve its output
  prototype start|compare|inspect|apply <task-id> [commit|all]  review changes in a Git worktree
  crawler-policy <robots.txt> [--app id]   check Googlebot and OAI-SearchBot rules
  search-performance <Pages.csv> --from YYYY-MM-DD --to YYYY-MM-DD [--app id]
  processes <pid>           show a running app and its children (--json for evidence)
  devices                   list additional capture presets

Work with AI agents
  tasks                     list tasks (--agent <id>, --state todo|doing|review|done)
  tasks next --agent <a>    print the next brief for an agent and mark it started
  tasks brief <id>          print one brief
  tasks done <id> --agent <a> [--note ".."] [--output file]   hand work back
  tasks approve|reopen|assign <id> [--to codex]
  tasks add --target <file|id> --text ".." [--scope a,b] [--after <task>]   create a task without a screenshot
  tasks renew|release <id> --agent <a>   keep or give back a claim
  mcp                       run the MCP server for Claude Code, Codex and other MCP clients
  connect <client>          print setup for codex, claude, antigravity, cursor, mcp or lazyweb
  agents list               list the registered agents and default task owners
  agents add <id> "<name>"  register a task owner [--note "<strengths>"]
  agents route <type> --to <id>  change the recommended owner
  references "<query>"      print design source links and a research brief
  review list|add|reply|resolve|reopen|import|md|recover

Share
  export images|pdf|open-design   copy screenshots, print a PDF, or send to Open Design

Options: -c/--config <file> · --app <id> · --device <name> · --only <regex> · --flow <name> · --port <n> · --json
`;

function opts(argv) {
  return parseArgs({
    args: argv, allowPositionals: true, strict: false,
    options: {
      connect: { type: 'string' }, from: { type: 'string' }, png: { type: 'string' }, serial: { type: 'string' },
      config: { type: 'string', short: 'c' }, app: { type: 'string' }, device: { type: 'string' }, only: { type: 'string' }, flow: { type: 'string' },
      port: { type: 'string' }, project: { type: 'string' }, 'dry-run': { type: 'boolean' }, json: { type: 'boolean' }, open: { type: 'boolean' },
      screen: { type: 'string' }, x: { type: 'string' }, y: { type: 'string' }, text: { type: 'string' }, note: { type: 'string' }, author: { type: 'string' },
      link: { type: 'string', multiple: true }, output: { type: 'string', multiple: true }, agent: { type: 'string' }, state: { type: 'string' }, to: { type: 'string' },
      help: { type: 'boolean', short: 'h' }, out: { type: 'string' }, agents: { type: 'boolean' }, force: { type: 'boolean' }, 'no-serve': { type: 'boolean' },
      'no-deps': { type: 'boolean' }, concurrency: { type: 'string' }, seconds: { type: 'string' }, 'allow-remote': { type: 'boolean' }, final: { type: 'boolean' },
      root: { type: 'string' }, saved: { type: 'boolean' }, observe: { type: 'boolean' }, run: { type: 'string' }, observation: { type: 'string' }, scale: { type: 'string' }, query: { type: 'string' }, element: { type: 'string' }, role: { type: 'string' }, all: { type: 'boolean' }, refresh: { type: 'boolean' }, snapshot: { type: 'string' }, fresh: { type: 'boolean' }, preview: { type: 'boolean' }, budget: { type: 'string' }, kind: { type: 'string' }, limit: { type: 'string' }, cursor: { type: 'string' }, depth: { type: 'string' },
      scope: { type: 'string' }, since: { type: 'string' }, changed: { type: 'boolean' }, task: { type: 'string' }, step: { type: 'string' }, check: { type: 'boolean' }, patch: { type: 'boolean' }, url: { type: 'string' }, remove: { type: 'boolean' },
      target: { type: 'string' }, after: { type: 'string' }, contract: { type: 'string' }, acceptance: { type: 'string' }, claim: { type: 'string' }, request: { type: 'string' }, minutes: { type: 'string' }, scenario: { type: 'string' }, markdown: { type: 'boolean' }, stdin: { type: 'boolean' },
    },
  });
}

export { rolesFor };
const meta = (config) => ({ manifest: loadManifest(config), roles: rolesFor(config), galleryRel: toPosix(path.relative(config.review.dir, config.outDir)) || '.' });

async function up(config, o) {
  const stop = await startWebServers(config);
  let health;
  try {
    console.log('1/5  Capturing every page…');
    await capture(config, o);
    if (config.flows.length) { console.log('2/5  Recording flows…'); await runFlows(config, { only: o.flow }); }
    console.log('3/5  Mapping data and infrastructure…');
    if (config.map !== false) await buildMap(config);
    console.log('4/5  Checking health…');
    health = await audit(config, { deps: !o['no-deps'] });
  } finally { await stop(); }
  console.log('5/5  Building the gallery…');
  const r = buildGallery(config);
  await runHook(config, 'afterBuild', { outDir: config.outDir });
  console.log('\n' + plainSummary(health).join('\n'));
  if (o['no-serve']) { console.log(`\nGallery: ${r.file}`); return 0; }
  return serveCmd(config, o, { built: true });
}

async function serveCmd(config, o, { built = false } = {}) {
  if (!built) buildGallery(config);
  const { url } = await serve(config, { port: Number(o.port ?? 6450), meta: () => meta(config) });
  console.log(`\nClear View is open at ${url}\nNotes you leave are saved in ${toPosix(path.relative(process.cwd(), config.review.dir)) || '.'}/. Press Ctrl+C to stop.`);
  return new Promise(() => {});
}

export async function main(argv = process.argv.slice(2)) {
  const { values: o, positionals: [cmd, sub, ...rest] } = opts(argv);
  if (cmd === 'help' || o.help) { console.log(HELP); return 0; }
  if (cmd === 'processes') {
    const snapshot = inspectProcesses(sub);
    if (o.json) console.log(JSON.stringify(snapshot, null, 2));
    else {
      console.log(`${snapshot.processes.length} processes observed at ${snapshot.sampledAt}`);
      for (const row of snapshot.processes) {
        const memory = Number.isFinite(row.residentBytes) ? `${(row.residentBytes / 1024 ** 2).toFixed(1)} MiB resident` : 'memory unavailable';
        console.log(`${'  '.repeat(row.depth)}${row.name} (PID ${row.pid}) · ${memory}`);
      }
    }
    return 0;
  }
  if (cmd === 'capabilities') {
    const { CAPABILITIES, probe } = await import('./platform/capabilities.mjs');
    const here = await probe(findConfig() || o.config ? await loadConfig(o.config).catch(() => null) : null);
    if (o.json) { console.log(JSON.stringify({ here, surfaces: CAPABILITIES }, null, 2)); return 0; }
    console.log(`This computer: ${here.host}, Node ${here.node}`);
    for (const [name, state] of Object.entries(here.engines)) console.log(`  ${name.padEnd(10)} ${state}${state === 'not installed' ? `  (npx playwright install ${name})` : ''}`);
    console.log(`\nWithout a browser you can still use ${here.withoutBrowser.join(', ')}.\n\n${'Surface'.padEnd(58)} source       recorded     elements     live         replay`);
    for (const c of CAPABILITIES) { console.log(`${c.surface.padEnd(58)} ${[c.source, c.recorded, c.semantic, c.live, c.replay].map((x) => ({ verified: 'verified', implemented: 'untested', unsupported: '—' }[x]).padEnd(12)).join(' ')}`); if (c.limits) console.log(`    ${c.limits}.`); }
    return 0;
  }
  if (cmd === 'devices') {
    if (o.json) console.log(JSON.stringify(DEVICE_PRESETS, null, 2));
    else for (const [id, d] of Object.entries(DEVICE_PRESETS)) console.log(`${id.padEnd(17)} ${d.label}  ${d.viewport.width} × ${d.viewport.height}`);
    return 0;
  }
  if (cmd === 'connect' && sub === 'lazyweb') {
    console.log(LAZYWEB_MCP);
    return 0;
  }
  if (cmd === 'references') {
    const query = [sub, ...rest].filter(Boolean).join(' ').trim();
    if (!query) { console.error('Add a search query, for example clearview references "mobile checkout button".'); return 2; }
    const sources = REFERENCE_SOURCES.map((source) => ({ ...source, url: source.url.replace('{query}', encodeURIComponent(query)) }));
    if (o.json) console.log(JSON.stringify({ query, sources, guidance: RESEARCH_GUIDANCE }, null, 2));
    else {
      for (const { name, url } of sources) console.log(`${name}  ${url}`);
      console.log(`\nResearch "${query}": ${RESEARCH_GUIDANCE}`);
    }
    return 0;
  }
  if (cmd === 'scan' || cmd === 'project') {
    // Reading a project never runs its config. A config is used only when it is named or sits in the current folder.
    const config = o.root && !o.config ? null : o.config || findConfig() ? await loadConfig(o.config) : null;
    return cmd === 'scan' ? scanCommand(config, o) : projectCommand(config, sub, rest, o);
  }
  if (cmd === 'setup' && (o.preview || o['dry-run'])) {
    const p = previewSetup(path.resolve(o.root ?? process.cwd()), { apps: o.app?.split(',') });
    if (o.json) { console.log(JSON.stringify(p, null, 2)); return 0; }
    console.log(p.apps.length ? 'Apps found:' : 'No web app was found. Run clearview scan to browse the project.');
    for (const a of p.apps) console.log(`  ${a.id.padEnd(16)} ${a.dir.padEnd(24)} ${a.ui ?? 'web'} · ${a.router ?? 'router unknown'} · ${a.port ? `port ${a.port} ${a.conflict.length ? `also claimed by ${a.conflict.join(', ')}. Check the address.` : a.portBasis === 'declared' ? 'declared' : 'framework default. Check the address.'}` : 'no port declared'}`);
    for (const t of p.others) console.log(`  ${'—'.padEnd(16)} ${t.dir.padEnd(24)} ${t.framework ?? ''} ${t.kind} (not captured)`);
    for (const d of p.diagnostics) console.log(`  ! ${d.path}: ${d.message}`);
    console.log(p.existing ? `\n${p.note}\n\n${p.fragment}` : `\nWould write ${p.writes.join(' and ')}:\n\n${p.config}`);
    return 0;
  }
  if (cmd === 'setup' || cmd === 'init' || (!cmd && !o.config && !findConfig())) {
    if (o.connect && !['codex', 'claude', 'cursor'].includes(o.connect)) throw new Error('Choose codex, claude or cursor with --connect.');
    if (o.agent && !CONNECTORS.some((c) => c.id === o.agent)) throw new Error('Choose a supported MCP client with --agent.');
    const r = setup(process.cwd(), { agents: o.agents, force: o.force, apps: o.app?.split(',') });
    console.log(r.created ? `Wrote ${path.basename(r.file)} with ${r.apps.length} app(s): ${r.apps.map((a) => `${a.name} (${a.port ? ':' + a.port : 'no port declared'})`).join(', ') || 'no web app found'}.` : `${path.basename(r.file)} already exists (use --force to rewrite).`);
    for (const a of r.apps) if (a.conflict.length) console.log(`Port ${a.port} is claimed by ${a.name} and ${a.conflict.join(', ')}. Check the address in the config.`);
    if (r.dbs.length) console.log(`Found database schemas: ${r.dbs.map((d) => d.file ?? d.dir).join(', ')}`);
    if (r.ignored.length) console.log(`Added to .gitignore: ${r.ignored.join(', ')}`);
    if (o.connect) console.log(setupConnection(o.connect, r.file));
    if (o.agent) console.log(connectionSnippet(o.agent, r.file));
    if (r.docs.length) console.log(`Added Clear View notes for agents to ${r.docs.join(' and ')}.`);
    console.log(r.apps.length || !r.created ? '\nNext: start your app, then run  clearview up\nTo browse the code first, run  clearview serve' : '\nNext: run  clearview serve  to browse files, packages and connections.');
    return 0;
  }
  // The gallery and the MCP server are useful before setup: they can show the inventory of any folder.
  const bare = ['serve', 'mcp', 'build', 'import-view'].includes(cmd) && !o.config && (o.root || !findConfig());
  const config = bare ? inventoryConfig(path.resolve(o.root ?? process.cwd())) : await loadConfig(o.config);
  switch (cmd ?? 'up') {
    case 'connect': {
      const client = CONNECTORS.find(({ id }) => id === (sub ?? 'mcp'));
      if (!client) { console.error('Choose codex, claude, antigravity, cursor or mcp.'); return 2; }
      console.log(connectionSnippet(client.id, config.file));
      return 0;
    }
    case 'crawler-policy': {
      const count = inspectCrawlerPolicy(config, sub, o.app);
      buildGallery(config);
      console.log(`Checked the supplied robots.txt against ${count} captured screens.`);
      return 0;
    }
    case 'search-performance': {
      const count = importSearchPerformance(config, sub, o);
      buildGallery(config);
      console.log(`Imported Google Search performance for ${count} captured screens.`);
      return 0;
    }
    case 'assets': {
      const task = await runAsset(config, rest[0], sub, meta(config), rest[1]);
      console.log(task.generatedAsset ?? 'Generation queued. Use assets collect ' + task.id + ' to retrieve the result.');
      return 0;
    }
    case 'prototype': console.log(prototype(config, sub, rest[0], rest[1])); return 0;
    case 'watch': {
      if (!sub || !o.screen || !o.device) throw new Error('Use watch <source-file> --screen <screen-id> --device <name>.');
      forCaptureDevice(config, o.device);
      const target = planAll(config, o).flatMap(({ screens }) => screens).find((s) => s.id === o.screen);
      if (!target || (target.devices && !target.devices.includes(o.device))) throw new Error('Unknown screen or unsupported device for this screen.');
      const controller = new AbortController();
      const cancel = () => controller.abort();
      process.on('SIGINT', cancel);
      process.on('SIGTERM', cancel);
      try {
        const stop = await startWebServers(config);
        try {
          await watchSource(sub, async () => {
            const result = await capture(config, o);
            if (!result.count) throw new Error('No capture matched this screen and device.');
            await runHook(config, 'afterCapture', { manifest: result.manifest });
            buildGallery(config);
            console.log(`Updated ${o.screen} on ${o.device}.`);
          }, { signal: controller.signal });
        } finally { await stop(); }
      } finally {
        process.off('SIGINT', cancel);
        process.off('SIGTERM', cancel);
      }
      return 0;
    }
    case 'ios':
    case 'android': {
      const task = attachMobileScreen(config, sub, cmd, o, meta(config));
      console.log(task.attachments.at(-1));
      return 0;
    }
    case 'up': return up(config, o);
    case 'doctor': return doctor(config);
    case 'discover': {
      const plan = planAll(config, o);
      if (o.json) { console.log(JSON.stringify(plan.map(({ app, routes, screens, skipped }) => ({ app: app.id, routes, screens: screens.map(({ prepare, ...s }) => s), skipped })), null, 2)); return 0; }
      for (const { app, routes, screens, skipped } of plan) {
        console.log(`\n${app.name} (${app.baseUrl}) — ${routes.length} routes in code, ${screens.length} pages planned, ${skipped.length} skipped`);
        for (const s of screens) console.log(`  ${s.auth ? '🔒' : '  '} ${(s.path ?? '').padEnd(40)} ${s.name}`);
        for (const s of skipped) console.log(`  ⤼  ${s.pattern.padEnd(40)} ${s.reason}`);
      }
      return 0;
    }
    case 'capture': { const stop = await startWebServers(config); const r = await capture(config, o).finally(stop); await runHook(config, 'afterCapture', { manifest: r.manifest }); console.log(`\nCaptured ${r.count} shots.`); buildGallery(config); return 0; }
    case 'flows': {
      const stop = await startWebServers(config);
      const result = await runFlows(config, { only: o.flow, scenario: o.scenario, observe: o.observe }).finally(stop);
      buildGallery(config);
      if (o.check && (!result.count || result.failed)) {
        console.error(result.count ? `${result.failed} journey(s) did not complete all checks. Open Journeys to inspect the failing step.` : 'No matching journeys to check.');
        return 1;
      }
      return 0;
    }
    case 'observe': {
      if (!o.connect) { console.error('Pass --connect with the debugging address of a test app on this computer, for example http://127.0.0.1:9222.'); return 2; }
      const { observeLive } = await import('./capture/flows.mjs');
      const abort = new AbortController();
      process.once('SIGINT', () => abort.abort());
      console.log('Watching. Use the app as usual; press Ctrl+C to finish. Nothing is pressed for you.');
      const flow = await observeLive(config, { connect: o.connect, app: o.app, name: sub, seconds: Number(o.seconds ?? 300), signal: abort.signal });
      buildGallery(config);
      console.log(`Saved ${flow.states.states} states in ${flow.states.observations} observations. Open Journeys → ${flow.name} → States.`);
      return 0;
    }
    case 'import-view': {
      const { importView } = await import('./capture/observe/import.mjs');
      const r = importView(config, sub, { name: o.text ?? null, app: o.app, image: o.png, scale: Number(o.scale ?? 1) });
      buildGallery(config);
      console.log(`Imported ${r.observations} view${r.observations === 1 ? '' : 's'} with ${r.elements} elements from ${r.platform.host}. Field contents were left out.`);
      return 0;
    }
    case 'trace': {
      const result = journeyTrace(config, [sub, ...rest].filter(Boolean).join(' '));
      if (!result) { console.error('Choose a recorded journey by name.'); return 2; }
      if (o.json) console.log(JSON.stringify(result, null, 2));
      else for (const { n, name, trace } of result.steps) {
        console.log(`\n${n}. ${name}`);
        if (!trace) { console.log('  Record this journey again to collect requests.'); continue; }
        for (const { label, matched, atMs } of trace.actions) console.log(`  +${atMs} ms  ${matched ? 'Click' : 'Missed click'}${label ? ' · ' + label : ''}`);
        for (const req of trace.requests) {
          console.log(`  ${req.method} ${req.route} · ${req.status ?? req.outcome} · ${req.durationMs == null ? '—' : req.durationMs + ' ms'}`);
          for (const phase of req.phases) console.log(`    ${phase.name}${phase.durationMs == null ? '' : ' · ' + phase.durationMs + ' ms'}`);
        }
      }
      return 0;
    }
    case 'settings': {
      const settings = projectSettings(config, o.only ?? '');
      if (o.json) console.log(JSON.stringify(settings, null, 2));
      else if (!settings.length) console.log('No settings found. Run clearview map to scan the project.');
      else for (const { name, declaredIn, usedBy } of settings) console.log(`${name}\n  Declared in: ${declaredIn.join(', ') || '—'}\n  Used by: ${usedBy.join(', ') || '—'}`);
      return 0;
    }
    case 'map': { await buildMap(config); buildGallery(config); console.log(`Map → ${path.join(config.outDir, 'MAP.md')}`); return 0; }
    case 'audit': { const h = await audit(config, { deps: !o['no-deps'] }); buildGallery(config); console.log('\n' + plainSummary(h).join('\n') + `\n\nDetails: ${path.join(config.outDir, 'HEALTH.md')}`); return 0; }
    case 'stress': { await stress(config, { concurrency: Number(o.concurrency ?? 8), seconds: Number(o.seconds ?? 10), allowRemote: o['allow-remote'], app: o.app }); return 0; }
    case 'explain': return explainCmd(config);
    case 'build': { const r = buildGallery(config); console.log(`Gallery: ${r.screens} pages, ${r.flows} flows → ${r.file}`); return 0; }
    case 'serve': return serveCmd(config, o);
    case 'mcp': await runMcp(config); return 0;
    case 'agents': {
      if (sub === 'list') {
        const { agents, roles } = rolesFor(config);
        if (o.json) console.log(JSON.stringify({ agents, roles }, null, 2));
        else {
          for (const [id, agent] of Object.entries(agents)) console.log(`${id}  ${agent.label}`);
          for (const [kind, owner] of Object.entries(roles)) console.log(`${kind} → ${owner}`);
        }
        return 0;
      }
      if (sub === 'add') {
        const [id, label] = rest;
        updateAgentRouting(config, { agent: { id, label, strengths: o.note } });
        console.log(`Registered ${id}.`);
        return 0;
      }
      if (sub === 'route') {
        updateAgentRouting(config, { kind: rest[0], owner: o.to });
        console.log(`${rest[0]} → ${o.to}`);
        return 0;
      }
      if (sub) { console.error('Choose agents list, add or route.'); return 2; }
      const w = writeAgentDocs(config.root);
      console.log(w.length ? `Updated ${w.join(', ')}` : 'Agent notes already up to date.');
      return 0;
    }
    case 'coverage': { const cov = computeCoverage(loadManifest(config)); console.log(o.json ? JSON.stringify(cov, null, 2) : coverageMarkdown(cov, config.name)); return 0; }
    case 'export': {
      if (sub === 'images') { const r = exportImages(config, { dest: o.out }); console.log(`${r.count} images → ${r.dir}`); return 0; }
      if (sub === 'pdf') { const r = await exportPdf(config, { dest: o.out, devices: o.device ? [o.device] : null }); console.log(`${r.pages} pages → ${r.file}`); return 0; }
      if (sub === 'open-design') { const r = await exportOpenDesign(config, { project: o.project, dryRun: o['dry-run'] }); console.log(`Open Design: ${r.written} artifacts written to ${r.dir}${o['dry-run'] ? '' : `, ${r.created} created, ${r.failed} failed (project ${r.project})`}`); return r.failed ? 1 : 0; }
      console.error('export needs images, pdf or open-design'); return 2;
    }
    case 'tasks': return tasksCmd(config, sub, rest, o);
    case 'review': return reviewCmd(config, sub, rest, o);
    default: {
      const fn = await pluginCommand(config, cmd);
      if (fn) return (await fn({ config, args: [sub, ...rest].filter(Boolean), options: o })) ?? 0;
      console.error(`Unknown command "${cmd}".\n\n${HELP}`); return 2;
    }
  }
}

function explainCmd(config) {
  const h = readJson(path.join(config.outDir, 'health.json'), null);
  if (!h) { console.log('Nothing checked yet. Start your app and run: clearview up'); return 1; }
  console.log(`\n${plainSummary(h).join('\n')}\n`);
  for (const [k, n] of Object.entries(h.counts).sort((a, b) => b[1] - a[1])) {
    const e = explain(k);
    console.log(`• ${e.title} — ${n}\n  ${e.plain}\n  Why it matters: ${e.why}\n`);
  }
  console.log('Open the gallery to see each one on the actual page: clearview serve');
  return 0;
}

function tasksCmd(config, sub, rest, o) {
  const dir = config.review.dir;
  const m = meta(config);
  const index = readJson(path.join(config.outDir, 'index.json'), null);
  const isId = sub && sub.startsWith('c_');
  const id = isId ? sub : rest[0];
  switch (!sub || isId ? 'list' : sub) {
    case 'list': {
      const list = listTasks(dir, { agent: o.agent, state: o.state, roles: m.roles });
      if (o.json) { console.log(JSON.stringify(list, null, 2)); return 0; }
      if (!list.length) { console.log('No tasks. Leave notes in the gallery (clearview serve) to create some.'); return 0; }
      const finished = new Set(list.filter((t) => t.state === 'done' || t.state === 'review').map((t) => t.id));
      for (const t of list) console.log(`${t.state.padEnd(6)} ${t.owner.padEnd(7)} ${t.kind.padEnd(7)} ${t.id}  ${t.text.split('\n')[0].slice(0, 90)}${t.blockedBy && !finished.has(t.blockedBy) ? `  (waits for ${t.blockedBy})` : ''}`);
      return 0;
    }
    case 'next': {
      if (!o.agent) { console.error('Pass --agent followed by an agent ID.'); return 2; }
      const t = claimNext(dir, o.agent, m, { minutes: o.minutes, request: o.request, snapshot: openProject(config).snapshot()?.snapshot });
      if (!t) { console.log(`Nothing waiting for ${o.agent}.`); return 0; }
      console.log(taskBrief(t, { config, manifest: m.manifest, index }));
      return 0;
    }
    case 'brief': { const t = loadReview(dir).comments.find((c) => c.id === id); if (!t) { console.error(`No task ${id}`); return 1; } console.log(taskBrief(t, { config, manifest: m.manifest, index })); return 0; }
    case 'start': { const t = startTask(dir, id, o.agent ?? 'agent', m, { minutes: o.minutes, request: o.request, snapshot: openProject(config).snapshot()?.snapshot }); console.log(`${t.id} → doing${t.claim ? ` (claim ${t.claim.id}, until ${t.claim.expiresAt})` : ''}`); return 0; }
    case 'renew': case 'release': { const t = updateClaim(dir, id, sub, { agent: o.agent, claim: o.claim, minutes: o.minutes, note: o.note }, m); console.log(`${t.id} → ${sub === 'renew' ? `held until ${t.claim.expiresAt}` : 'to do'}`); return 0; }
    case 'add': { const t = addComment(dir, { target: o.target, screen: o.screen, text: o.text, acceptance: o.acceptance, owner: o.agent ?? o.to, scope: o.scope?.split(','), contract: o.contract, blockedBy: o.after, author: o.author ?? config.review.author }, m); console.log(`Added ${t.id} (${t.kind} → ${t.owner})`); return 0; }
    case 'done': { const t = completeTask(dir, id, { agent: o.agent, note: o.note, outputs: o.output ?? [], final: o.final, claim: o.claim, request: o.request, snapshot: openProject(config).snapshot()?.snapshot, handoff: o.stdin ? JSON.parse(fs.readFileSync(0, 'utf8')) : null }, m); console.log(`${t.id} → ${t.state}`); return 0; }
    case 'approve': { const t = approveTask(dir, id, { by: o.author }, m); console.log(`${t.id} → ${t.state}`); return 0; }
    case 'reopen': { const t = reopenTask(dir, id, { by: o.author, note: o.note }, m); console.log(`${t.id} → ${t.state}`); return 0; }
    case 'assign': { const t = assignTask(dir, id, o.to ?? o.agent, m); console.log(`${t.id} → ${t.owner}`); return 0; }
    default: console.error('tasks needs list, next, brief, add, start, renew, release, done, approve, reopen or assign'); return 2;
  }
}

function reviewCmd(config, sub, rest, o) {
  const dir = config.review.dir;
  const m = meta(config);
  switch (sub ?? 'list') {
    case 'list': {
      const list = loadReview(dir).comments.filter((c) => !o.open || c.status !== 'resolved');
      if (o.json) { console.log(JSON.stringify(list, null, 2)); return 0; }
      if (!list.length) { console.log('No notes yet.'); return 0; }
      for (const c of list) {
        const screen = m.manifest.screens.find((s) => s.id === c.screen);
        console.log(`${c.status === 'resolved' ? '✓' : '•'} ${c.id}  ${c.flow ? `flow ${c.flow} step ${c.step}` : `${c.screen} (${c.device ?? 'any'})`}${c.x != null ? ` @ ${Math.round(c.x * 100)}%,${Math.round(c.y * 100)}%` : ''}`);
        console.log(`    ${c.text.replace(/\n/g, '\n    ')}`);
        if (screen?.url) console.log(`    url: ${screen.url}`);
        for (const l of c.links ?? []) console.log(`    ref: ${l}`);
      }
      return 0;
    }
    case 'add': { const c = addComment(dir, { screen: o.screen, device: o.device, x: o.x, y: o.y, text: o.text, author: o.author ?? config.review.author, links: o.link }, m); console.log(`Added ${c.id} (${c.kind} → ${c.owner})`); return 0; }
    case 'resolve': case 'reopen': { const c = updateComment(dir, rest[0], { status: sub === 'resolve' ? 'resolved' : 'open', reply: o.note, author: o.author ?? config.review.author ?? 'agent' }, m); console.log(`${c.id} → ${c.status}`); return 0; }
    case 'reply': { const c = updateComment(dir, rest[0], { reply: o.text, author: o.author ?? o.agent ?? config.review.author }, m); console.log(`Replied on ${c.id}`); return 0; }
    case 'import': { const n = importComments(dir, JSON.parse(fs.readFileSync(rest[0], 'utf8')), m); console.log(`Imported ${n} new notes into ${dir}`); return 0; }
    case 'recover': { const r = recoverReview(dir, m); console.log(r.recovered ? `Restored ${r.notes} notes. The damaged file is kept as ${r.kept}.` : r.reason); return r.recovered ? 0 : 1; }
    case 'md': { changeReview(dir, m, (data) => data); console.log(`Wrote ${path.join(dir, 'REVIEW.md')} and TASKS.md`); return 0; }
    default: console.error('review needs list, add, reply, resolve, reopen, import, md or recover'); return 2;
  }
}

async function doctor(config) {
  let ok = true;
  if (!config.apps.length) console.log('No app is configured, so there is no address to check. Run clearview project runbook to see what this project needs.');
  const line = (good, msg) => { if (!good) ok = false; console.log(`${good ? '✓' : '✗'} ${msg}`); };
  line(true, `config ${config.file} — ${config.apps.length} apps, ${config.flows.length} flows`);
  try { const { launch } = await import('./capture/browser.mjs'); const b = await launch(config); line(true, `browser ${b.version()}`); await b.close(); }
  catch (e) { line(false, `browser: ${e.message.split('\n')[0]} — run: npx playwright install chromium`); }
  for (const app of config.apps) {
    if (app.fixtures) { line(true, `${app.name}: ${app.fixtures.length} fixture responses configured`); continue; }
    try { const r = await fetch(app.baseUrl, { redirect: 'manual', signal: AbortSignal.timeout(8000) }); line(true, `${app.name}: ${app.baseUrl} answers ${r.status}`); }
    catch (e) { line(false, `${app.name}: ${app.baseUrl} is not running (${e.cause?.code ?? e.message}). Start it first.`); }
  }
  const { resolveSecret } = await import('./config.mjs');
  for (const [name, p] of Object.entries(config.auth ?? {})) {
    if (p.type && p.type !== 'form') { line(true, `sign-in ${name}: ${p.type}`); continue; }
    line(!!resolveSecret(p.username, config.baseDir) && !!resolveSecret(p.password, config.baseDir), `sign-in ${name}: credentials ${resolveSecret(p.password, config.baseDir) ? 'found' : 'missing'}`);
  }
  return ok ? 0 : 1;
}
