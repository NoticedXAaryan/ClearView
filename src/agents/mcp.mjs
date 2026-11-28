import { readCrawlerPolicy } from '../analyze/crawler-policy.mjs';
// `clearview mcp`: a Model Context Protocol server over stdio (JSON-RPC 2.0, no SDK needed) so Claude Code, Codex
// and other MCP clients can read screens, findings and tasks, and claim and finish work, as tool calls.
//
//   Claude Code:  claude mcp add clearview -- pnpm exec clearview mcp -c /path/to/clearview.config.mjs
//   Codex:        ~/.codex/config.toml →  [mcp_servers.clearview]  command = "pnpm"  args = ["exec", "clearview", "mcp", "-c", "/path/to/clearview.config.mjs"]
import packageInfo from '../../package.json' with { type: 'json' };
import path from 'node:path';
import readline from 'node:readline';
import { loadManifest } from '../capture/capture.mjs';
import { loadReview, addComment, updateComment } from '../review/store.mjs';
import { listTasks, nextTask, startTask, completeTask, taskBrief, rolesFor } from './tasks.mjs';
import { readJson, toPosix } from '../util/common.mjs';
import { readSearchPerformance } from '../analyze/search-performance.mjs';
import { journeyTrace, projectSettings } from '../analyze/inspect.mjs';

const PROTOCOL = '2025-06-18';

export function mcpTools(config) {
  const meta = () => ({ manifest: loadManifest(config), roles: rolesFor(config), galleryRel: toPosix(path.relative(config.review.dir, config.outDir)) || '.' });
  const index = () => readJson(path.join(config.outDir, 'index.json'), null);
  const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
  const s = (props, required = []) => ({ type: 'object', properties: props, required });
  return {
    clearview_overview: {
      description: 'Project overview: apps, number of screens, health scores, open tasks per agent. Call this first.',
      inputSchema: s({}),
      run: () => {
        const m = loadManifest(config); const h = readJson(path.join(config.outDir, 'health.json'), null);
        const roles = rolesFor(config);
        const tasks = listTasks(config.review.dir, { roles });
        const openTasks = Object.fromEntries(Object.keys(roles.agents).map((id) => [id, 0]));
        for (const task of tasks) if (task.state !== 'done') openTasks[task.owner] = (openTasks[task.owner] ?? 0) + 1;
        return text({ project: config.name, apps: config.apps.map((a) => ({ id: a.id, name: a.name, baseUrl: a.baseUrl })), screens: m.screens.length, flows: m.flows?.length ?? 0,
          health: h ? { overall: h.overall, scores: h.scores } : 'run `clearview audit`', openTasks,
          files: { index: 'index.json', health: 'HEALTH.md', map: 'MAP.md', tasks: path.relative(config.root, path.join(config.review.dir, 'TASKS.md')) } });
      },
    },
    clearview_find_screen: {
      description: 'Find screens by name, route or URL. Returns route, source file, screenshot paths, findings and open tasks.',
      inputSchema: s({ query: { type: 'string', description: 'Words from the screen name, a route like /settings, or a URL' } }, ['query']),
      run: ({ query }) => {
        const q = String(query).toLowerCase();
        const list = (index()?.screens ?? []).filter((x) => `${x.app} ${x.name} ${x.route} ${x.url}`.toLowerCase().includes(q)).slice(0, 20);
        return text(list.length ? list : 'No match. Run `clearview capture` and `clearview build` to refresh the index.');
      },
    },
    clearview_screen_findings: {
      description: 'All findings (errors, layout, speed, accessibility) for one screen id, per device.',
      inputSchema: s({ id: { type: 'string', description: 'Screen id like "business/journal"' } }, ['id']),
      run: ({ id }) => {
        const sc = loadManifest(config).screens.find((x) => x.id === id);
        if (!sc) return text(`No screen ${id}`);
        return text(Object.fromEntries(Object.entries(sc.shots).map(([d, sh]) => [d, { status: sh.status, issues: sh.issues, perf: sh.perf, a11y: sh.a11y, file: sh.file }])));
      },
    },
    clearview_list_tasks: {
      description: 'List tasks, optionally for a registered agent ID and state ("todo", "doing", "review", "done").',
      inputSchema: s({ agent: { type: 'string' }, state: { type: 'string' } }),
      run: ({ agent, state } = {}) => text(listTasks(config.review.dir, { agent, state, roles: rolesFor(config) }).map((t) => ({ id: t.id, owner: t.owner, kind: t.kind, state: t.state, blockedBy: t.blockedBy ?? null, screen: t.screen ?? t.flow, text: t.text.slice(0, 200) }))),
    },
    clearview_next_task: {
      description: 'Get the next task for an agent with a complete brief, and mark it as started. Returns null when nothing is waiting.',
      inputSchema: s({ agent: { type: 'string', description: 'Registered agent ID, for example codex, claude or antigravity' } }, ['agent']),
      run: ({ agent }) => {
        const t = nextTask(config.review.dir, agent, meta());
        if (!t) return text(`Nothing waiting for ${agent}.`);
        startTask(config.review.dir, t.id, agent, meta());
        return text(taskBrief(t, { config, manifest: loadManifest(config), index: index() }));
      },
    },
    clearview_task_brief: {
      description: 'Get the full brief for one task id without changing its state.',
      inputSchema: s({ id: { type: 'string' } }, ['id']),
      run: ({ id }) => {
        const t = loadReview(config.review.dir).comments.find((c) => c.id === id);
        return text(t ? taskBrief(t, { config, manifest: loadManifest(config), index: index() }) : `No task ${id}`);
      },
    },
    clearview_complete_task: {
      description: 'Mark a task finished. List any files you created in outputs (asset tasks hand off to the developer agent automatically).',
      inputSchema: s({ id: { type: 'string' }, agent: { type: 'string' }, note: { type: 'string', description: 'What you changed or made' }, outputs: { type: 'array', items: { type: 'string' } } }, ['id', 'agent']),
      run: ({ id, agent, note, outputs }) => { const t = completeTask(config.review.dir, id, { agent, note, outputs: outputs ?? [] }, meta()); return text({ id: t.id, state: t.state }); },
    },
    clearview_reply: {
      description: 'Ask the person a question or leave an update on a task.',
      inputSchema: s({ id: { type: 'string' }, text: { type: 'string' }, agent: { type: 'string' } }, ['id', 'text']),
      run: ({ id, text: body, agent }) => { updateComment(config.review.dir, id, { reply: body, author: agent ?? 'agent' }, meta()); return text('Reply saved.'); },
    },
    clearview_add_note: {
      description: 'Add a new note/task on a screen (for example a problem you found while working).',
      inputSchema: s({ screen: { type: 'string' }, device: { type: 'string' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, agent: { type: 'string' } }, ['screen', 'text']),
      run: ({ screen, device, text: body, x, y, agent }) => { const c = addComment(config.review.dir, { screen, device, text: body, x, y, author: agent ?? 'agent' }, meta()); return text({ id: c.id, owner: c.owner, kind: c.kind }); },
    },
    clearview_health: {
      description: 'Audit scores, timestamp and finding counts. Request full detail when investigating individual findings.',
      inputSchema: s({ full: { type: 'boolean' } }),
      run: ({ full = false } = {}) => {
        const h = readJson(path.join(config.outDir, 'health.json'), null);
        if (!h) return text('No health report yet. Run `clearview audit`.');
        return text(full ? h : { generatedAt: h.generatedAt, overall: h.overall, scores: h.scores, counts: h.counts });
      },
    },
    clearview_visibility: {
      description: 'Read observed search signals for a public screen and its imported Google Search performance, when available.',
      inputSchema: s({ id: { type: 'string' } }, ['id']),
      run: ({ id }) => {
        const screen = loadManifest(config).screens.find((entry) => entry.id === id && !entry.auth);
        if (!screen) return text('No matching public capture.');
        const report = readSearchPerformance(config)[screen.appId];
        return text({
          capture: Object.fromEntries(Object.entries(screen.shots).map(([device, shot]) => [device, {
            at: shot.capturedAt, status: shot.status, title: shot.meta?.title, search: shot.meta?.search ?? null,
          }])),
          suppliedCrawlerRules: readCrawlerPolicy(config)[screen.appId]?.screens?.[id] ?? null,
          google: report?.screens?.[id] ? { from: report.from, to: report.to, ...report.screens[id] } : null,
        });
      },
    },
    clearview_journey_trace: {
      description: 'Read a recorded journey by ID or name, with screenshots, actions, same-app request metadata and selected backend timings.',
      inputSchema: s({ journey: { type: 'string' } }, ['journey']),
      run: ({ journey }) => text(journeyTrace(config, journey) ?? 'No matching recorded journey.'),
    },
    clearview_project_settings: {
      description: 'List environment variable names, where they are declared, and which project files or services use them. Optionally filter by name.',
      inputSchema: s({ query: { type: 'string' } }),
      run: ({ query = '' } = {}) => text(projectSettings(config, query)),
    },
  };
}

export async function runMcp(config, { input = process.stdin, output = process.stdout } = {}) {
  const tools = mcpTools(config);
  const send = (msg) => output.write(JSON.stringify(msg) + '\n');
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    const { id, method, params } = msg;
    const reply = (result) => id !== undefined && send({ jsonrpc: '2.0', id, result });
    const fail = (code, message) => id !== undefined && send({ jsonrpc: '2.0', id, error: { code, message } });
    try {
      if (method === 'initialize') reply({ protocolVersion: params?.protocolVersion ?? PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'clearview', version: packageInfo.version }, instructions: 'Clear View: screens, findings and review tasks for this project. Start with clearview_overview; agents get work with clearview_next_task and finish with clearview_complete_task.' });
      else if (method === 'notifications/initialized' || method?.startsWith('notifications/')) { /* no response */ }
      else if (method === 'ping') reply({});
      else if (method === 'tools/list') reply({ tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
      else if (method === 'tools/call') {
        const tool = tools[params?.name];
        if (!tool) fail(-32602, `Unknown tool ${params?.name}`);
        else {
          try { reply(await tool.run(params.arguments ?? {})); }
          catch (error) { reply({ content: [{ type: 'text', text: `Error: ${error.message}` }], isError: true }); }
        }
      } else fail(-32601, `Method not found: ${method}`);
    } catch (error) { fail(-32603, error.message); }
  }
}
