import { readCrawlerPolicy } from '../analyze/crawler-policy.mjs';
// `clearview mcp`: a Model Context Protocol server over stdio (JSON-RPC 2.0, no SDK needed) so Claude Code, Codex
// and other MCP clients can read screens, findings and tasks, and claim and finish work, as tool calls.
//
//   Claude Code:  claude mcp add clearview -- pnpm exec clearview mcp -c /path/to/clearview.config.mjs
//   Codex:        ~/.codex/config.toml →  [mcp_servers.clearview]  command = "pnpm"  args = ["exec", "clearview", "mcp", "-c", "/path/to/clearview.config.mjs"]
import packageInfo from '../../package.json' with { type: 'json' };
import path from 'node:path';
import fs from 'node:fs';
import readline from 'node:readline';
import { loadManifest } from '../capture/capture.mjs';
import { loadReview, addComment, updateComment } from '../review/store.mjs';
import { claimNext, completeTask, ensureTask, listTasks, rolesFor, startTask, taskBrief, updateClaim } from './tasks.mjs';
import { openProject, OPERATIONS } from '../project/index.mjs';
import { readJson, toPosix } from '../util/common.mjs';
import { readSearchPerformance } from '../analyze/search-performance.mjs';
import { journeyTrace, projectSettings } from '../analyze/inspect.mjs';

const PROTOCOL = '2025-06-18';

export function mcpTools(config) {
  const meta = () => ({ manifest: loadManifest(config), roles: rolesFor(config), galleryRel: toPosix(path.relative(config.review.dir, config.outDir)) || '.' });
  const index = () => readJson(path.join(config.outDir, 'index.json'), null);
  const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
  // New tools answer without indentation: the same facts for fewer tokens.
  const compact = (value) => text(JSON.stringify(value));
  const project = openProject(config, { background: true, tasks: () => { const roles = rolesFor(config); return loadReview(config.review.dir).comments.map((c) => ensureTask(c, roles)); } });
  const snapshot = () => project.snapshot()?.snapshot ?? undefined;
  const s = (props, required = []) => ({ type: 'object', properties: props, required });
  return {
    clearview_project: {
      description: `Ask about the source without reading files. Read-only; never claims a task. Answers cite path:line, list what is unknown and fit \`budget\` tokens. Start with op "find" or "summary".\n${Object.entries(OPERATIONS).map(([k, v]) => `${k}: ${v}`).join('\n')}`,
      inputSchema: s({
        op: { type: 'string', enum: Object.keys(OPERATIONS) }, query: { type: 'string' }, target: { type: 'string', description: 'File path, symbol, package, route, table or an ID from an earlier answer' }, targets: { type: 'array', items: { type: 'string' } },
        kind: { type: 'string' }, scope: { type: 'string', description: 'App ID or package name' }, from: { type: 'string' }, to: { type: 'string' }, since: { type: 'string' }, changed: { type: 'boolean' }, dependency: { type: 'string' }, task: { type: 'string' },
        journey: { type: 'string' }, screen: { type: 'string' }, run: { type: 'string' }, state: { type: 'string' }, observation: { type: 'number' }, element: { type: 'string' }, role: { type: 'string' }, step: { type: 'number' }, id: { type: 'string' }, path: { type: 'string' }, check: { type: 'boolean' }, depth: { type: 'number' }, limit: { type: 'number' }, cursor: { type: 'string' }, budget: { type: 'number' }, fresh: { type: 'string', enum: ['saved', 'current'] }, snapshot: { type: 'string' },
      }, ['op']),
      run: async ({ op, ...args }) => {
        if (!project.snapshot() && !['investigate', 'working', 'diagnose', 'states', 'elements', 'transitions', 'compare'].includes(op)) await project.scan();
        return compact(await project.run(op, { budget: { summary: 600, context: 1800 }[op] ?? 1500, ...args }));
      },
    },
    clearview_rescan: {
      description: 'Refresh the source index after edits. Only changed files are read again.',
      inputSchema: s({}),
      run: async () => { const before = snapshot(); const { index, stats } = await project.scan(); return compact({ snapshot: index.snapshot, previous: before ?? null, parsed: stats.parsed, complete: index.complete }); },
    },
    clearview_claim: {
      description: 'Claim, renew or release one task by ID. Fails without side effects when someone else holds it. Pass `request` to make a retry safe.',
      inputSchema: s({ id: { type: 'string' }, agent: { type: 'string' }, action: { type: 'string', enum: ['claim', 'renew', 'release'] }, claim: { type: 'string' }, minutes: { type: 'number' }, note: { type: 'string' }, request: { type: 'string' } }, ['id', 'agent', 'action']),
      run: ({ id, agent, action, claim, minutes, note, request }) => {
        const t = action === 'claim' ? startTask(config.review.dir, id, agent, meta(), { minutes, request, snapshot: snapshot() }) : updateClaim(config.review.dir, id, action, { agent, claim, minutes, note }, meta());
        return compact({ id: t.id, state: t.state, claim: t.claim ?? null });
      },
    },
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
        return text(Object.fromEntries(Object.entries(sc.shots).map(([d, sh]) => [d, { status: sh.status, mode: sh.mode ?? 'live', issues: sh.issues, perf: sh.perf, a11y: sh.a11y, accessChecks: sh.accessChecks, assets: sh.assets, file: sh.file }])));
      },
    },
    clearview_list_tasks: {
      description: 'List tasks, optionally for a registered agent ID and state ("todo", "doing", "review", "done").',
      inputSchema: s({ agent: { type: 'string' }, state: { type: 'string' } }),
      run: ({ agent, state } = {}) => text(listTasks(config.review.dir, { agent, state, roles: rolesFor(config) }).map((t) => ({ id: t.id, owner: t.owner, kind: t.kind, state: t.state, blockedBy: t.blockedBy ?? null, screen: t.screen ?? t.flow, text: t.text.slice(0, 200) }))),
    },
    clearview_next_task: {
      description: 'Claim the next task for an agent and return its brief. This changes the task; use clearview_list_tasks or clearview_task_brief to look first.',
      inputSchema: s({ agent: { type: 'string', description: 'Registered agent ID, for example codex, claude or antigravity' }, request: { type: 'string', description: 'Your own ID for this call. Repeating it returns the same task.' } }, ['agent']),
      run: ({ agent, request }) => {
        const t = claimNext(config.review.dir, agent, meta(), { request, snapshot: snapshot() });
        if (!t) return text(`Nothing waiting for ${agent}.`);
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
      inputSchema: s({ id: { type: 'string' }, agent: { type: 'string' }, note: { type: 'string', description: 'What you changed or made' }, outputs: { type: 'array', items: { type: 'string' } }, claim: { type: 'string', description: 'Claim ID from the brief' }, request: { type: 'string' }, handoff: { type: 'object', properties: { changed: { type: 'array', items: { type: 'string' } }, checks: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, outcome: { type: 'string', enum: ['passed', 'failed', 'skipped', 'not-run'] }, detail: { type: 'string' } } } }, decisions: { type: 'string' }, risks: { type: 'string' }, next: { type: 'string' } } } }, ['id', 'agent']),
      run: ({ id, agent, note, outputs, claim, request, handoff }) => { const t = completeTask(config.review.dir, id, { agent, note, outputs: outputs ?? [], claim, request, handoff, snapshot: snapshot() }, meta()); return text({ id: t.id, state: t.state }); },
    },
    clearview_reply: {
      description: 'Ask the person a question or leave an update on a task.',
      inputSchema: s({ id: { type: 'string' }, text: { type: 'string' }, agent: { type: 'string' } }, ['id', 'text']),
      run: ({ id, text: body, agent }) => { updateComment(config.review.dir, id, { reply: body, author: agent ?? 'agent' }, meta()); return text('Reply saved.'); },
    },
    clearview_add_note: {
      description: 'Add a task on a screen, or on a file or package with `target`.',
      inputSchema: s({ target: { type: 'string' }, scope: { type: 'array', items: { type: 'string' }, description: 'Files this task may change' }, blockedBy: { type: 'string' }, screen: { type: 'string' }, device: { type: 'string' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, agent: { type: 'string' } }, ['text']),
      run: ({ screen, target, scope, blockedBy, device, text: body, x, y, agent }) => { const c = addComment(config.review.dir, { screen, target, scope, blockedBy, device, text: body, x, y, author: agent ?? 'agent' }, meta()); return text({ id: c.id, owner: c.owner, kind: c.kind }); },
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
  const resource = { uri: 'clearview://review/tasks', name: 'Review task updates', mimeType: 'application/json' };
  const file = path.join(config.review.dir, 'comments.json');
  const changed = () => send({ jsonrpc: '2.0', method: 'notifications/resources/updated', params: { uri: resource.uri } });
  // Take the baseline before acknowledging subscribe. An asynchronous first
  // stat can otherwise swallow an edit made as soon as the client gets its reply.
  const revision = () => {
    const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
    return stat && `${stat.ino}:${stat.mtimeNs}:${stat.size}`;
  };
  let subscription;
  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); continue; }
    const { id, method, params } = msg;
    const reply = (result) => id !== undefined && send({ jsonrpc: '2.0', id, result });
    const fail = (code, message) => id !== undefined && send({ jsonrpc: '2.0', id, error: { code, message } });
    try {
      if (method === 'initialize') reply({ protocolVersion: params?.protocolVersion ?? PROTOCOL, capabilities: { tools: {}, resources: { subscribe: true } }, serverInfo: { name: 'clearview', version: packageInfo.version }, instructions: 'For questions about the code call clearview_project first; it is cheaper than reading files and says what is unknown. For review work start with clearview_overview. In a review session subscribe to clearview://review/tasks for changes. Read updated briefs before editing. Claim assigned work with clearview_next_task and return it for review with clearview_complete_task.' });
      else if (method === 'resources/list') reply({ resources: [resource] });
      else if (method === 'resources/templates/list') reply({ resourceTemplates: [] });
      else if (['resources/read', 'resources/subscribe', 'resources/unsubscribe'].includes(method)) {
        if (params?.uri !== resource.uri) fail(-32602, 'Unknown review resource');
        else if (method === 'resources/read') {
          const tasks = listTasks(config.review.dir, { roles: rolesFor(config) }).map(({ id, owner, state, updatedAt }) => ({ id, owner, state, updatedAt }));
          reply({ contents: [{ uri: resource.uri, mimeType: resource.mimeType, text: JSON.stringify(tasks) }] });
        } else {
          if (method === 'resources/subscribe' && !subscription) {
            let previous = revision();
            subscription = setInterval(() => {
              let current;
              try { current = revision(); } catch { return; }
              if (current === previous) return;
              previous = current;
              changed();
            }, 500).unref();
          } else if (method === 'resources/unsubscribe') {
            clearInterval(subscription);
            subscription = undefined;
          }
          reply({});
        }
      }
      else if (method === 'notifications/initialized' || method?.startsWith('notifications/')) { /* no response */ }
      else if (method === 'ping') reply({});
      else if (method === 'tools/list') reply({ tools: Object.entries(tools).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
      else if (method === 'tools/call') {
        const tool = tools[params?.name];
        if (!tool) fail(-32602, `Unknown tool ${params?.name}`);
        else {
          try { reply(await tool.run(params.arguments ?? {})); }
          catch (error) { reply({ content: [{ type: 'text', text: `Error: ${error.message}${error.code && /^[A-Z_]+$/.test(error.code) ? ` [${error.code}]` : ''}` }], isError: true }); }
        }
      } else fail(-32601, `Method not found: ${method}`);
    } catch (error) { fail(-32603, error.message); }
  }
  clearInterval(subscription);
}
