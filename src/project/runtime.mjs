// Join what was recorded (screens, journeys, imported traces) to what the source declares.
// A recorded request proves that the browser saw a response. It never proves which handler ran, unless a correlated
// trace says so, and a fixture response never counts as a live one.
import { patternToRegExp } from '../discover/index.mjs';
import { hashText } from './inventory.mjs';
import { normalizeRoute, pathFit } from './graph.mjs';
import { label, subjects } from './states.mjs';
import { provenEndpoint, traceFor } from './traces.mjs';

const edge = (from, to, kind, basis, extra = {}) => ({ id: 'e_' + hashText(`${from}|${to}|${kind}`).slice(0, 12), from, to, kind, basis, path: null, line: null, ...extra });
const observed = (mode) => ({ fixture: 'fixture-observed', imported: 'imported-observed' }[mode] ?? 'live-observed');

/** Which endpoints could have answered a recorded request from this app. */
export function matchObserved(index, { method, route }, packageId) {
  if (!route || route === 'Unlabelled route') return { candidates: [], match: 'unlabelled' };
  const wanted = normalizeRoute(route);
  let list = index.endpoints.filter((e) => e.method === 'ANY' || e.method === method).map((e) => ({ e, fit: pathFit(wanted, e.route) })).filter((x) => x.fit);
  const best = Math.max(0, ...list.map((x) => x.fit));
  list = list.filter((x) => x.fit === best);
  const own = list.filter((x) => x.e.package === packageId);
  if (own.length) list = own;
  else if (list.length > 1 && packageId) {
    // Prefer endpoints that this app's own code, or a package it imports, sends this request to.
    const local = new Set([packageId, ...index.declared.filter((d) => d.from === packageId).map((d) => d.to)]);
    const files = new Map(index.files.map((f) => [f.path, f.owner]));
    const sent = new Set(index.requests.filter((r) => local.has(files.get(r.path)) && r.method === method && pathFit(wanted, r.route)).flatMap((r) => r.candidates));
    const narrowed = list.filter((x) => sent.has(x.e.id));
    if (narrowed.length) list = narrowed;
  }
  return { candidates: list.map((x) => x.e.id), match: list.length === 1 ? 'single' : list.length ? 'ambiguous' : 'none' };
}

/** Plain explanation and next check for one step, from its own evidence only. */
export function explainStep(flow, step) {
  const failed = (step.checks ?? []).find((c) => c.outcome === 'failed') ?? (step.checks ?? []).find((c) => c.outcome === 'unavailable') ?? null;
  if (!failed && !(step.checks ?? []).length) return { outcome: 'unchecked', text: 'This step was recorded without an expected result.', next: 'Add an expectation to check it automatically.' };
  if (!failed) return flow.mode === 'fixture'
    ? { outcome: 'passed', text: 'The page handled sample data. The live service still needs checking.', next: 'Run this journey against the live app to check the service.' }
    : { outcome: 'passed', text: 'Every expected result was observed in this run.', next: null };
  const seen = failed.observed ?? [];
  if (failed.contract?.length) {
    const c = failed.contract[0];
    return { outcome: 'failed', text: c.observed === 'missing' ? `The response did not include "${c.field}" this time. The contract says it should be ${c.expected}.` : `"${c.field}" arrived as ${c.observed}. The contract says ${c.expected}.`, next: c.observed === 'missing' ? 'Check another response before treating this as a removed field.' : 'Compare the handler with the declared contract, then check the code that reads this field.' };
  }
  if (failed.kind === 'request' && seen.some((r) => r.outcome === 'pending')) return { outcome: failed.outcome, text: 'The recording ended before a response arrived.', next: 'Check the time limit, then record again with a longer wait.' };
  if (failed.kind === 'request' && !seen.length && failed.outcome === 'failed') return { outcome: 'failed', text: 'We didn’t see the expected request during this step.', next: 'Check the action, the app address and when the step was recorded.' };
  const wrong = seen.find((r) => r.status != null && !(failed.expected?.statuses ?? []).includes(String(r.status)));
  if (wrong) return { outcome: 'failed', text: `The ${flow.mode === 'fixture' ? 'sample response was' : 'service responded with'} ${wrong.status}. This check expected ${(failed.expected?.statuses ?? ['another status']).join(' or ')}.`, next: 'Open the matching request and its service evidence.' };
  const broken = seen.find((r) => r.outcome === 'failed');
  if (broken) return { outcome: 'failed', text: 'The request started but no complete response arrived.', next: 'Check that the service is running and reachable from this app.' };
  if (failed.outcome === 'unavailable') return { outcome: 'unavailable', text: `${failed.detail}. This is missing evidence, not a failure.`, next: 'Record the missing signal, then run the check again.' };
  return { outcome: 'failed', text: `${failed.label}: ${failed.detail}.`, next: 'Compare the saved screen with the expected result.' };
}

export function runtimeOverlay(index, manifest, traces = [], { readRun = () => null } = {}) {
  const nodes = [], edges = [];
  const packageOf = (appId) => { const app = index.apps.find((a) => a.id === appId); return app?.dir ? index.packages.find((p) => p.dir === app.dir) : null; };
  const routeFor = (appId, pathname, pattern) => {
    const app = index.apps.find((a) => a.id === appId);
    if (!app?.dir) return null;
    const own = index.routes.filter((r) => r.dir === app.dir);
    return (pattern && own.find((r) => r.pattern === pattern || r.route === normalizeRoute(pattern))) || own.find((r) => r.route === pathname) || own.find((r) => patternToRegExp(r.route.replace(/\/\*\w*/g, '/*')).test(pathname ?? '')) || null;
  };
  const pathOf = (url) => { try { return new URL(url).pathname; } catch { return null; } };
  for (const s of manifest.screens ?? []) {
    const shot = Object.values(s.shots ?? {}).find((x) => x.file) ?? null;
    const route = routeFor(s.appId, (s.path ?? '').split('?')[0], s.pattern);
    nodes.push({ id: `screen:${s.id}`, type: 'screen', name: s.name, app: s.appId, appName: s.app, path: route?.path ?? null, line: route?.line ?? null, package: packageOf(s.appId)?.id ?? null, route: s.pattern ?? s.path, mode: shot?.mode ?? null, capturedAt: shot?.capturedAt ?? null });
    if (route) edges.push(edge(`screen:${s.id}`, route.id, 'shows', 'convention', { path: route.path, line: route.line }));
  }
  for (const flow of manifest.flows ?? []) {
    const pkg = packageOf(flow.appId);
    nodes.push({ id: `journey:${flow.id}`, type: 'journey', name: flow.name, app: flow.appId, path: null, package: pkg?.id ?? null, mode: flow.mode ?? 'live', capturedAt: flow.capturedAt });
    for (const step of flow.steps ?? []) {
      const id = `step:${flow.id}#${step.n}`;
      const said = explainStep(flow, step);
      nodes.push({ id, type: 'step', n: step.n, journey: flow.name, name: step.name, app: flow.appId, path: null, package: pkg?.id ?? null, mode: flow.mode ?? 'live', capturedAt: flow.capturedAt, summary: said.text });
      const route = routeFor(flow.appId, pathOf(step.url));
      if (route) edges.push(edge(id, route.id, 'shows', observed(flow.mode), { path: route.path, line: route.line }));
      for (const r of step.trace?.requests ?? []) {
        if (r.type === 'document') continue;
        const hit = matchObserved(index, r, pkg?.id);
        const trace = ['fixture', 'imported'].includes(flow.mode) ? null : traceFor(traces, r);
        const proven = provenEndpoint(index, trace, hit.candidates, { normalize: normalizeRoute });
        for (const c of proven ? [proven] : hit.candidates) {
          const ep = index.endpoints.find((e) => e.id === c);
          const ran = c === proven;
          edges.push(edge(id, c, ran ? 'reached' : 'mayReach', ran ? 'trace-observed' : 'inferred', { path: ep.path, line: ep.line, status: r.status ?? r.outcome, match: proven ? 'single' : hit.match }));
        }
      }
    }
  }
  addStates(nodes, edges, index, manifest, readRun);
  return { nodes, edges };
}

/** Named states and lasting controls from the newest run of each recording, so search can find them. */
function addStates(nodes, edges, index, manifest, readRun) {
  const known = new Set(nodes.map((n) => n.id));
  for (const s of subjects(manifest).filter((x) => x.summary).slice(0, 60)) {
    const run = readRun(s.summary.run);
    if (!run) continue;
    for (const state of run.states) {
      if (known.has(state.id)) continue;
      known.add(state.id);
      const first = run.observations.find((o) => o.state === state.id);
      nodes.push({ id: state.id, type: 'state', name: state.name, app: run.appId, path: null, package: null, mode: run.mode, capturedAt: run.at, recording: s.id, run: run.run, n: first.n, summary: `State "${state.name}" of ${s.name}, seen ${state.visits} time${state.visits === 1 ? '' : 's'} in a ${{ fixture: 'sample-data', imported: 'imported' }[run.mode] ?? 'live'} run.` });
      const matches = (index.states ?? []).filter((c) => c.value && state.keys.includes(c.value));
      for (const c of matches) edges.push(edge(state.id, c.id, 'mayMatch', 'inferred', { path: c.path, line: c.line, match: matches.length === 1 ? 'single' : 'ambiguous' }));
    }
    for (const [set, list] of Object.entries(run.sets)) for (const e of list) {
      if (e.identity === 'instance' || !CONTROLS.has(e.role) || known.has(e.id) || e.covered) continue;
      known.add(e.id);
      const at = run.observations.find((o) => o.set === set);
      nodes.push({ id: e.id, type: 'element', name: label(e), app: run.appId, path: null, package: null, mode: run.mode, recording: s.id, run: run.run, n: at.n, summary: `${e.role} "${label(e)}" in ${s.name}, state "${run.states.find((x) => x.id === at.state).name}".` });
    }
  }
}
const CONTROLS = new Set(['button', 'link', 'tab', 'menuitem', 'checkbox', 'radio', 'switch', 'combobox', 'textbox', 'searchbox']);

/**
 * The evidence path for one step: Screen → Action → Request → Endpoint → Handler → Data.
 * `known` says whether the link to the previous item is supported; a false link is drawn as a gap with its reason.
 */
export function evidencePath(q, flow, step, traces = []) {
  const index = q.index;
  const pkg = index.packages.find((p) => p.dir === index.apps.find((a) => a.id === flow.appId)?.dir);
  const id = `step:${flow.id}#${step.n}`;
  const route = q.edges.find((e) => e.from === id && e.kind === 'shows');
  const routeNode = route && q.nodes.get(route.to);
  const view = routeNode && q.edges.find((e) => e.from === routeNode.id && e.kind === 'renders');
  const path = [{ kind: 'screen', name: step.name, known: true, basis: observed(flow.mode) }];
  if (routeNode) path.push({ kind: 'route', name: routeNode.route, at: `${routeNode.path}:${routeNode.line}`, id: routeNode.id, known: true, basis: view ? view.basis : routeNode.basis });
  else path.push({ kind: 'route', name: 'Source route unknown', known: false, reason: index.apps.some((a) => a.id === flow.appId && a.dir) ? 'No route in source matches this address.' : 'This app has no source folder in the Clear View config.' });
  const action = step.trace?.actions?.at(-1);
  if (action) path.push({ kind: 'action', name: action.label ?? 'Click', known: action.matched, basis: observed(flow.mode), ...(action.matched ? {} : { reason: 'The control was not found, so nothing was clicked.' }) });
  const requests = (step.trace?.requests ?? []).filter((r) => r.type !== 'document').map((r, i) => {
    const hit = matchObserved(index, r, pkg?.id);
    const trace = ['fixture', 'imported'].includes(flow.mode) ? null : traceFor(traces, r);
    const proven = provenEndpoint(index, trace, hit.candidates, { normalize: normalizeRoute });
    if (proven) Object.assign(hit, { match: 'single', candidates: [proven] });
    const item = { index: i, kind: 'request', name: `${r.method} ${r.route}`, status: r.status, outcome: r.outcome, durationMs: r.durationMs, known: true, basis: observed(flow.mode), match: hit.match, candidates: hit.candidates.map((c) => { const e = index.endpoints.find((x) => x.id === c); return { id: c, name: `${e.method} ${e.route}`, at: `${e.path}:${e.line}`, package: index.packages.find((p) => p.id === e.package)?.name ?? e.package, handler: e.handler, middleware: e.middleware }; }) };
    const chain = [];
    if (hit.match === 'single') {
      const [c] = item.candidates;
      const verified = !!proven;
      // `seen` keeps "it ran" apart from "the source says so": ran, source, likely or unknown.
      chain.push({ kind: 'endpoint', name: c.handler ?? c.name, at: c.at, id: c.id, known: verified, seen: verified ? 'ran' : 'likely', basis: verified ? 'trace-observed' : 'inferred', ...(verified ? {} : { reason: flow.mode === 'fixture' ? 'Sample data answered this request. The service did not run.' : trace ? 'A trace is linked, but no span shows this handler running.' : 'The route matches, but this run has no service trace.' }) });
      for (const s of q.chain(c.id, { depth: 5, limit: 12 })) if (s.via !== 'guardedBy' && s.name !== c.handler && (s.kind === 'table' || q.nodes.get(s.id)?.kind !== 'value')) chain.push({ kind: s.kind === 'table' ? 'data' : 'code', name: s.name, at: s.at, id: s.id, known: s.basis !== 'inferred', seen: s.basis === 'inferred' ? 'likely' : 'source', basis: s.basis, ...(s.basis === 'inferred' ? { reason: 'The query is in source. No run confirmed the access.' } : {}) });
    } else chain.push({ kind: 'endpoint', name: hit.match === 'ambiguous' ? 'Several possible handlers' : 'Handler unknown', known: false, seen: 'unknown', reason: { ambiguous: 'More than one service declares this route.', none: 'No endpoint in this project declares this route.', unlabelled: 'The route is not on this journey’s trace list.' }[hit.match] });
    return { ...item, chain, background: trace ? { elapsedMs: trace.elapsedMs, services: trace.services, spans: trace.spans, missingParents: trace.missingParents, unfinished: trace.unfinished } : null, backgroundGap: trace || flow.mode === 'fixture' ? null : r.correlation ? 'No imported trace has this request’s correlation ID.' : 'This response carried no correlation ID, so later work cannot be linked to it.' };
  });
  return { id, n: step.n, name: step.name, mode: flow.mode ?? 'live', explanation: explainStep(flow, step), path, requests };
}
