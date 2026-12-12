// A short local history of runs, and grouped findings that point at the first useful debugging step.
// Grouping keeps every event. It says what was seen together, never that one thing caused another.
import path from 'node:path';
import { hashText } from './inventory.mjs';
import { changedPaths } from './git.mjs';
import { cleanMessage } from './reports.mjs';
import { explainStep } from './runtime.mjs';
import { readJson, writeJson } from '../util/common.mjs';

const PER_SUBJECT = 20;
const file = (outDir) => path.join(outDir, 'history.json');
export function readHistory(outDir) {
  const saved = readJson(file(outDir), null);
  return saved?.version === 1 ? saved : { version: 1, runs: [], findings: {} };
}

const template = (message) => cleanMessage(message).replace(/\b\d[\d.,]*(px|ms|s|kb|%)?\b/gi, '#').replace(/\/(?:[0-9a-f-]{8,}|\d+)(?=\/|$|\s)/gi, '/:id');
const REQUEST = /^(?:failed )?(?:(\d{3}) )?([A-Z]+) (\/\S*)/;

/** Every finding as one event with a stable, app-scoped identity. */
function eventsOf(manifest) {
  const events = [];
  const add = (appId, app, place, at, issue) => {
    const request = issue.kind === 'request' ? REQUEST.exec(issue.message) : null;
    const signature = request ? `request|${request[2]}|${request[3].replace(/\/(?:[0-9a-f-]{8,}|\d+)(?=\/|$)/gi, '/:id')}|${request[1] ?? 'failed'}` : `${issue.kind}|${issue.rule ?? template(issue.message)}`;
    events.push({ key: 'f_' + hashText(`${appId}|${signature}`).slice(0, 12), appId, app, kind: issue.kind, severity: issue.severity, message: cleanMessage(issue.message), request: request ? { method: request[2], route: request[3], status: request[1] ? Number(request[1]) : null } : null, at, ...place });
  };
  for (const s of manifest.screens ?? []) for (const [device, shot] of Object.entries(s.shots ?? {})) for (const issue of shot.issues ?? []) if (issue.severity !== 'info') add(s.appId, s.app, { place: `screen:${s.id}|${device}`, screen: s.id, screenName: s.name, device, mode: shot.mode ?? 'live' }, shot.capturedAt, issue);
  for (const f of manifest.flows ?? []) for (const step of f.steps ?? []) {
    const place = { place: `step:${f.id}|${step.n}`, flow: f.id, flowName: f.name, step: step.n, stepName: step.name, device: f.device, mode: f.mode ?? 'live' };
    for (const issue of step.issues ?? []) if (issue.severity !== 'info') add(f.appId, f.app, place, f.capturedAt, issue);
    for (const c of step.checks ?? []) if (c.outcome === 'failed') add(f.appId, f.app, place, f.capturedAt, { kind: 'expectation', severity: 'error', message: `${c.label}: ${c.detail}`, rule: `${f.id}|${step.n}|${c.label}` });
  }
  return events;
}

/**
 * Group repeated findings. When a request failed on a screen or step, other findings from the same place and run are
 * listed as "seen together". The same message in another app stays a separate group.
 */
export function investigations(manifest, history = { findings: {} }) {
  const events = eventsOf(manifest);
  const roots = new Map();
  for (const e of events) if (e.kind === 'request') roots.set(e.place, [...(roots.get(e.place) ?? []), e]);
  const groups = new Map();
  for (const e of events) {
    const root = e.kind !== 'request' && roots.get(e.place)?.length === 1 ? roots.get(e.place)[0] : null;
    const lead = root ?? e;
    const g = groups.get(lead.key) ?? { id: lead.key, app: lead.app, appId: lead.appId, kind: lead.kind, severity: lead.severity, message: lead.message, request: lead.request, events: [] };
    g.events.push({ ...e, ...(root ? { together: true } : {}) });
    if (e.severity === 'error') g.severity = 'error';
    groups.set(lead.key, g);
  }
  return [...groups.values()].map((g) => {
    const past = history.findings?.[g.id];
    const screens = [...new Set(g.events.map((e) => e.screen ?? e.flow))];
    const first = g.events[0];
    const next = g.request ? { text: `Open the ${g.request.method} ${g.request.route} request and its handler.`, find: g.request.route } : { text: { overflow: 'Open the screen at this device size and check the widest element.', expectation: 'Open the step and compare expected with observed.', a11y: 'Open the screen and check the named element.', script: 'Open the screen and reproduce the error in the console.' }[g.kind] ?? 'Open the saved screen and repeat the capture.', find: null };
    return { ...g, affected: screens.length, occurrences: g.events.length, firstSeen: past?.first ?? first.at, lastSeen: g.events.map((e) => e.at).filter(Boolean).sort().at(-1) ?? null, runs: past?.runs ?? 1, next };
  }).sort((a, b) => (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1) || b.affected - a.affected || (a.id < b.id ? -1 : 1));
}

/** Remember a finished capture or journey. Bounded, and free of URLs, payloads and raw errors. */
export function recordHistory(config, manifest, { flows = [], captured = false, snapshot = null } = {}) {
  const history = readHistory(config.outDir);
  const git = changedPaths(config.root);
  const revision = git.available ? git.revision : null;
  const dirty = git.available ? git.changes.length > 0 : null;
  for (const id of flows) {
    const f = manifest.flows.find((x) => x.id === id);
    if (!f) continue;
    const failed = f.error || f.steps.some((s) => (s.checks ?? []).some((c) => c.outcome !== 'passed'));
    history.runs.unshift({
      id: 'run_' + hashText(`${f.id}|${f.capturedAt}`).slice(0, 12), subject: f.id, name: f.name, appId: f.appId, at: f.capturedAt, mode: f.mode, scenario: f.scenario ?? null, device: f.device, revision, dirty, snapshot,
      outcome: f.error ? 'error' : failed ? 'failed' : f.steps.some((s) => s.checks?.length) ? 'passed' : 'unchecked',
      steps: f.steps.map((s) => ({ n: s.n, name: s.name, definition: hashText(JSON.stringify([s.name, (s.checks ?? []).map((c) => [c.label, c.expected ?? null])])).slice(0, 10), file: s.file, ms: s.elapsedMs, checks: (s.checks ?? []).map(({ label, outcome, detail }) => ({ label, outcome, detail })), requests: (s.trace?.requests ?? []).filter((r) => r.type !== 'document').map(({ method, route, status, outcome, durationMs }) => ({ method, route, status, outcome, durationMs })) })),
    });
  }
  const count = new Map();
  history.runs = history.runs.filter((r) => { const k = `${r.subject}|${r.scenario}`; const n = (count.get(k) ?? 0) + 1; count.set(k, n); return n <= PER_SUBJECT; });
  if (flows.length || captured) {
    const now = new Date().toISOString();
    for (const g of investigations(manifest)) { const past = history.findings[g.id]; history.findings[g.id] = { first: past?.first ?? now, last: now, runs: (past?.runs ?? 0) + 1 }; }
    // Forget findings that have not been seen for a long time once the list grows.
    const entries = Object.entries(history.findings).sort((a, b) => b[1].last.localeCompare(a[1].last)).slice(0, 1000);
    history.findings = Object.fromEntries(entries);
  }
  writeJson(file(config.outDir), history);
  return history;
}

/** Compare two runs of one journey by step identity. Changed definitions and different conditions are called out. */
export function compareRuns(a, b) {
  const gaps = [];
  if (a.mode !== b.mode) gaps.push(`One run used ${a.mode === 'fixture' ? 'sample data' : 'the live app'} and the other ${b.mode === 'fixture' ? 'sample data' : 'the live app'}.`);
  if (a.scenario !== b.scenario) gaps.push('The two runs used different scenarios.');
  if (a.device !== b.device) gaps.push('The two runs used different devices.');
  const names = [...new Set([...a.steps, ...b.steps].map((s) => s.name))];
  const steps = names.map((name) => {
    const x = a.steps.find((s) => s.name === name), y = b.steps.find((s) => s.name === name);
    if (!x || !y) return { name, change: x ? 'removed' : 'added', before: x ?? null, after: y ?? null };
    const bad = (s) => s.checks.some((c) => c.outcome !== 'passed');
    return { name, change: x.definition !== y.definition ? 'definition-changed' : bad(x) === bad(y) ? 'same' : bad(y) ? 'newly-failing' : 'fixed', before: x, after: y };
  });
  return { comparable: !gaps.length, gaps, before: { id: a.id, at: a.at, outcome: a.outcome, mode: a.mode, revision: a.revision }, after: { id: b.id, at: b.at, outcome: b.outcome, mode: b.mode, revision: b.revision }, steps, first: steps.find((s) => ['newly-failing', 'added', 'removed'].includes(s.change)) ?? null };
}

/** Last working run against the first failing run after it, with what changed in the same interval. */
export function sinceWorking(ctx, q, subject, { previousIndex = () => null } = {}) {
  const runs = readHistory(ctx.outDir).runs.filter((r) => r.subject === subject);
  const latest = runs[0];
  if (!latest) return { error: { code: 'no-runs', message: 'No run of this journey has been recorded.' } };
  if (!['failed', 'error'].includes(latest.outcome)) return { answer: 'The latest run passed.', latest: { id: latest.id, at: latest.at, outcome: latest.outcome }, unknown: [] };
  const same = runs.filter((r) => r.mode === latest.mode && r.scenario === latest.scenario && r.device === latest.device);
  const good = same.findIndex((r) => r.outcome === 'passed');
  if (good < 0) return { answer: 'No earlier comparable run passed, so there is no working baseline.', latest: { id: latest.id, at: latest.at, outcome: latest.outcome }, unknown: [`${runs.length - same.length} other runs used a different device, scenario or data source.`] };
  const broke = same[good - 1], worked = same[good];
  const comparison = compareRuns(worked, broke);
  const unknown = [...comparison.gaps];
  let changed = null, contracts = [];
  const before = previousIndex(worked.snapshot), after = previousIndex(broke.snapshot) ?? q?.index;
  if (worked.snapshot && worked.snapshot === broke.snapshot) { changed = []; unknown.push('The indexed source did not change between these runs. Check the environment, the data or the service.'); } else if (before && after) {
    const old = new Map(before.files.map((f) => [f.path, f.hash]));
    changed = [...after.files.filter((f) => old.get(f.path) !== f.hash).map((f) => f.path), ...before.files.filter((f) => !after.files.some((x) => x.path === f.path)).map((f) => f.path)];
    const diff = (label, key, value = key) => { const x = new Map(before[label].map((i) => [i[key], JSON.stringify(i[value])])), y = new Map(after[label].map((i) => [i[key], JSON.stringify(i[value])])); for (const [k, v] of y) if (!x.has(k)) contracts.push({ type: label, change: 'added', name: k }); else if (x.get(k) !== v) contracts.push({ type: label, change: 'changed', name: k }); for (const k of x.keys()) if (!y.has(k)) contracts.push({ type: label, change: 'removed', name: k }); };
    diff('endpoints', 'id', 'handler'); diff('routes', 'id'); diff('tables', 'id'); diff('settings', 'name', 'name');
    const ranges = (i) => new Map(i.packages.flatMap((p) => p.dependencies.map((d) => [`${p.name ?? p.dir} → ${d.name}`, d.range])));
    const x = ranges(before), y = ranges(after);
    for (const [k, v] of y) if (x.get(k) !== v) contracts.push({ type: 'packages', change: x.has(k) ? 'changed' : 'added', name: k, from: x.get(k) ?? null, to: v });
    for (const k of x.keys()) if (!y.has(k)) contracts.push({ type: 'packages', change: 'removed', name: k });
  } else if (worked.revision && !worked.dirty) {
    const git = changedPaths(ctx.root, { since: worked.revision });
    changed = git.available ? [...new Set(git.changes.map((c) => c.path))] : null;
  }
  if (changed == null) unknown.push('The source for the working run is no longer stored, so changed files are unknown.');
  return { answer: `It last passed ${worked.at.slice(0, 16).replace('T', ' ')} and first failed ${broke.at.slice(0, 16).replace('T', ' ')}.`, comparison, changed: changed?.slice(0, 50) ?? null, contracts: contracts.slice(0, 50), note: 'These changed in the same interval. That does not show which one caused the failure.', unknown };
}

/** A short reproduction brief for one group of findings. */
export function reproduction(group, config) {
  const e = group.events[0];
  return {
    title: group.message, app: group.app, firstSeen: group.firstSeen, lastSeen: group.lastSeen, mode: e.mode, device: e.device,
    where: e.screen ? `${e.screenName} on ${e.device}` : `${e.flowName}, step ${e.step} (${e.stepName})`,
    command: e.screen ? `clearview capture --screen ${e.screen} --device ${e.device}` : `clearview flows --flow ${e.flow}`,
    events: group.events.map((x) => ({ kind: x.kind, message: x.message, where: x.screenName ?? `${x.flowName} · ${x.stepName}`, at: x.at })),
    unknown: group.request || !config ? [] : ['No failed request was recorded with this finding.'],
  };
}

/** Outline a journey as numbered steps. Possible navigation and added notes never look like recorded steps. */
export function workflowOutline(q, manifest, flow, { notes = [], definition = null } = {}) {
  const steps = flow.steps.map((s) => ({ n: s.n, name: s.name, type: 'recorded', mode: flow.mode, file: s.file, explanation: explainStep(flow, s), checks: (s.checks ?? []).map(({ label, outcome }) => ({ label, outcome })), requests: (s.trace?.requests ?? []).filter((r) => r.type !== 'document').length, code: q ? q.chain(`step:${flow.id}#${s.n}`, { depth: 3, limit: 4 }).map((x) => x.at).filter(Boolean) : [] }));
  const visited = new Set(flow.steps.map((s) => { try { return new URL(s.url).pathname; } catch { return null; } }));
  const screens = (manifest.screens ?? []).filter((s) => s.appId === flow.appId);
  const links = new Map();
  for (const s of screens) if (visited.has((s.path ?? '').split('?')[0])) for (const shot of Object.values(s.shots)) for (const l of shot.links ?? []) { const p = l.split(/[?#]/)[0]; if (!visited.has(p)) links.set(p, (links.get(p) ?? new Set()).add(s.name)); }
  const branches = [...links].filter(([p]) => !/(sign|log)-?out|delete|remove/i.test(p)).map(([p, from]) => ({ path: p, from: [...from], type: 'possible', captured: screens.some((s) => (s.path ?? '').split('?')[0] === p) }));
  const unknown = [];
  if (flow.mode === 'fixture') unknown.push('This run used sample data. The live service was not checked.');
  if (!steps.some((s) => s.checks.length)) unknown.push('No step has an expected result, so completion is not verified.');
  if (flow.error) unknown.push('The recording stopped before the journey finished.');
  if (!branches.length) unknown.push('No other links were captured on these pages.');
  return { id: flow.id, name: flow.name, description: flow.description, actor: flow.auth ? `Signed in as the "${flow.auth}" test profile` : 'Signed out', start: definition?.startPath ?? null, device: flow.device, mode: flow.mode, capturedAt: flow.capturedAt, steps, notes: notes.map((n) => ({ after: n.after, text: n.text, type: 'note' })), branches: branches.slice(0, 20), done: steps.at(-1)?.checks.map((c) => c.label) ?? [], unknown };
}

export function workflowMarkdown(o) {
  const L = [`# ${o.name}`, '', o.description ?? '', '', `- Person: ${o.actor}`, `- Starts at: ${o.start ?? 'not declared'}`, `- Device: ${o.device}`, `- Data: ${o.mode === 'fixture' ? 'sample data' : 'live app'}, recorded ${o.capturedAt?.slice(0, 10) ?? 'never'}`, '', '## Steps', ''];
  for (const s of o.steps) {
    L.push(`${s.n}. **${s.name}** (${s.explanation.outcome}). ${s.explanation.text}`);
    for (const at of s.code) L.push(`   - Code: [${at}](${at.replace(/:(\d+)$/, '#L$1')})`);
    for (const n of o.notes.filter((x) => x.after === s.n)) L.push(`   - Added by a person, not recorded: ${n.text}`);
  }
  if (o.branches.length) L.push('', '## Other links on these pages', '', ...o.branches.map((b) => `- \`${b.path}\` from ${b.from.join(', ')}${b.captured ? '' : ' (not captured)'}`));
  L.push('', '## Finished when', '', ...(o.done.length ? o.done.map((d) => `- ${d}`) : ['- Not declared']), '', '## Unknown', '', ...(o.unknown.length ? o.unknown.map((u) => `- ${u}`) : ['- Nothing recorded']), '');
  return L.join('\n').replace(/\n{3,}/g, '\n\n');
}
