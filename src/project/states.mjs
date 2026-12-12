// Answers about recorded states and elements. The CLI, gallery and MCP all call these functions.
// Recorded evidence, source candidates and guesses are kept apart in every answer.
import { labelDigest } from './parse.mjs';
import { listRuns, NORMALIZER, readRun } from '../capture/observe/recorder.mjs';

const problem = (code, message, extra = {}) => ({ schemaVersion: 1, error: { code, message, ...extra } });
const CONTROL = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'slider', 'spinbutton', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'file', 'color', 'custom']);
const FLAG_WORDS = { disabled: ['disabled', 'enabled'], checked: ['checked', 'unchecked'], expanded: ['open', 'closed'], selected: ['selected', 'not selected'], pressed: ['pressed', 'not pressed'], invalid: ['marked invalid', 'no longer marked invalid'], busy: ['busy', 'no longer busy'], offscreen: ['off screen', 'on screen'], obscured: ['covered by something else', 'no longer covered'] };
const UNAVAILABLE = 'State detail is unavailable for this run. Record it again with --observe.';
export const label = (e) => e.name || e.key || (e.covered ? `covered ${e.role}` : `unnamed ${e.role}`);

/** Everything recorded for one manifest entry: a journey or a captured screen. */
export function subjects(manifest) {
  const list = [];
  for (const f of manifest.flows ?? []) list.push({ id: f.id, kind: 'journey', name: f.name, app: f.appId, at: f.capturedAt, mode: f.mode ?? 'live', device: f.device, summary: f.states ?? null, flow: f });
  for (const s of manifest.screens ?? []) for (const [device, shot] of [...Object.entries(s.shots ?? {}), ...Object.entries(s.states ?? {}).flatMap(([sc, by]) => Object.entries(by).map(([d, x]) => [`${d}--${sc}`, x]))]) if (shot?.states) list.push({ id: `${s.id}|${device}`, kind: 'screen', name: `${s.name} on ${device}`, app: s.appId, at: shot.capturedAt, mode: shot.mode ?? 'live', device, summary: shot.states });
  return list;
}

const nameOfState = (run, obs) => run.states.find((s) => s.id === obs.state)?.name ?? 'unknown state';
export const elementsAt = (run, n) => run.sets[run.observations[n - 1]?.set] ?? [];
/** The control a part belongs to. An icon inside a button stands for that button. */
export function ownerOf(list, e) { const by = new Map(list.map((x) => [x.uid, x])); if (e.part != null && by.has(e.part)) return by.get(e.part); if (CONTROL.has(e.role)) return e; for (let p = by.get(e.parent), n = 0; p && n < 20; p = by.get(p.parent), n++) if (CONTROL.has(p.role)) return p; return null; }

/** Where an element may come from. Only a build hint or explicit attribute that names a real file counts as verified. */
export function sourceFor(index, e, root = null, stateKeys = []) {
  if (!index) return { verified: null, candidates: [] };
  const files = new Map(index.files.map((f) => [f.path, f]));
  const rel = (at) => { const m = /^(.*?)(?::(\d+))?(?::\d+)?$/.exec(String(at).replaceAll('\\', '/')); let p = m[1].replace(/^file:\/\/\/?/, '').replace(/[?#].*$/, ''); const base = root?.replaceAll('\\', '/').replace(/\/$/, '') + '/'; if (root && p.toLowerCase().startsWith(base.toLowerCase())) p = p.slice(base.length); p = p.replace(/^\.?\//, ''); if (files.has(p)) return { path: p, line: Number(m[2]) || null }; const tail = [...files.keys()].filter((f) => p.endsWith('/' + f) || f.endsWith('/' + p)); return tail.length === 1 ? { path: tail[0], line: Number(m[2]) || null } : null; };
  let verified = null;
  if (e.src?.at) { const hit = rel(e.src.at); if (hit) verified = { at: hit.line ? `${hit.path}:${hit.line}` : hit.path, path: hit.path, how: { attribute: 'named by the page', react: 'React development build', vue: 'Vue development build', svelte: 'Svelte development build' }[e.src.by], ...(e.src.component ? { component: e.src.component } : {}) }; }
  const found = [];
  const add = (u, why, weight) => { const at = `${u.path}:${u.l ?? u.line}`; const old = found.find((x) => x.at === at); if (old) { old.weight += weight; if (!old.why.includes(why)) old.why.push(why); } else found.push({ at, path: u.path, within: u.d ?? u.within ?? null, why: [why], weight }); };
  if (e.key) for (const u of index.ui ?? []) if (u.v === e.key && (u.a === e.keyFrom || (u.a !== 'id' && u.a !== 'label' && u.a !== 'data-cv-state'))) add(u, `same ${u.a}`, 5);
  if (e.name && e.from !== 'covered') { const d = labelDigest(e.name); for (const u of index.ui ?? []) if (u.a === 'label' && u.v === d) add(u, 'same label', 3); }
  if (e.src?.component) for (const [path, name, , line] of index.symbols) if (name === e.src.component) add({ path, line, d: name }, `component ${name}`, 2);
  // A branch that shows this component for the recorded state makes its copy of a shared key more likely.
  const shownBy = new Set((index.states ?? []).filter((c) => c.value && c.shows && stateKeys.includes(c.value)).map((c) => `${c.path}|${c.shows}`));
  for (const c of found) if (shownBy.has(`${c.path}|${c.within}`)) { c.weight += 4; c.why.push('in the branch for this state'); }
  const candidates = found.filter((c) => !files.get(c.path)?.category?.includes('test')).sort((a, b) => b.weight - a.weight || (a.at < b.at ? -1 : 1)).slice(0, 5);
  return { verified, candidates: candidates.map(({ weight, ...c }) => c) };
}

/** Added, removed, moved, relabelled and changed controls between two lists. Elements without a lasting identity are only counted. */
export function compareElements(a, b, { sameRun = true } = {}) {
  const lasting = (e) => e.identity !== 'instance' || sameRun;
  const key = (e) => (e.identity === 'instance' ? 'uid:' + e.uid : e.id);
  const A = new Map(a.filter(lasting).map((e) => [key(e), e])), B = new Map(b.filter(lasting).map((e) => [key(e), e]));
  const brief = (e) => ({ id: e.id, role: e.role, name: label(e), region: e.region });
  const out = { added: [], removed: [], changed: [], moved: 0, unresolved: sameRun ? 0 : [...a, ...b].filter((e) => !lasting(e)).length };
  for (const [k, e] of B) if (!A.has(k)) out.added.push(brief(e));
  for (const [k, e] of A) if (!B.has(k)) out.removed.push(brief(e));
  for (const [k, after] of B) {
    const before = A.get(k);
    if (!before) continue;
    const what = [];
    if (before.name !== after.name) what.push(`label "${label(before)}" became "${label(after)}"`);
    for (const f of Object.keys(FLAG_WORDS)) if (!!before.flags[f] !== !!after.flags[f]) what.push(FLAG_WORDS[f][after.flags[f] ? 0 : 1]);
    const moved = Math.abs(before.box[0] - after.box[0]) > 4 || Math.abs(before.box[1] - after.box[1]) > 4;
    if (moved) out.moved++;
    if (what.length) out.changed.push({ ...brief(after), what, ...(moved ? { moved: true } : {}) });
  }
  const rank = (e) => (CONTROL.has(e.role) ? 0 : 1);
  for (const list of [out.added, out.removed, out.changed]) list.sort((x, y) => rank(x) - rank(y));
  return out;
}

/** Why a control is disabled, only when the recording supports a reason. */
export function disabledReason(run, n, e) {
  if (!e.flags.disabled) return null;
  const invalid = elementsAt(run, n).filter((x) => x.flags.invalid && x.region === e.region);
  if (invalid.length) return { text: `${label(invalid[0])} is marked invalid in the same area. That may be the reason.`, basis: 'inferred' };
  for (const t of run.transitions) {
    if (t.from === t.to) continue;
    const diff = compareElements(elementsAt(run, t.from), elementsAt(run, t.to));
    const self = diff.changed.find((c) => c.id === e.id && c.what.includes('enabled'));
    const other = self && diff.changed.find((c) => c.id !== e.id && c.what.some((w) => ['checked', 'selected', 'no longer marked invalid'].includes(w)));
    if (other) return { text: `In this recording it became enabled when ${other.name} was ${other.what.find((w) => ['checked', 'selected', 'no longer marked invalid'].includes(w))}.`, basis: 'observed', between: [t.from, t.to] };
  }
  return null;
}

/** What a transition's requests say, without choosing one as the cause. */
export function phaseOf(run, t) {
  const requests = t.requests.map((i) => run.requests[i]).filter(Boolean);
  const bad = requests.filter((r) => r.outcome === 'failed' || r.status >= 400);
  const pending = requests.filter((r) => r.outcome === 'pending');
  if (bad.length) return { phase: 'response', text: `${bad.map((r) => `${r.method} ${r.route} ${r.status ? `answered ${r.status}` : 'did not complete'}`).join(', ')} before the page changed.`, requests: bad };
  if (pending.length) return { phase: 'waiting', text: `${pending[0].method} ${pending[0].route} had not been answered yet.`, requests: pending };
  if (requests.length) return { phase: 'rendering', text: `${requests.map((r) => `${r.method} ${r.route} answered ${r.status}`).join(', ')}. The problem is in what the page did next.`, requests };
  return { phase: 'before-request', text: 'No request was recorded between these two states.', requests: [] };
}

const actionOf = (run, t) => {
  const a = run.actions.find((x) => x.id === t.action);
  if (!a) return null;
  // Look where the action happened, which can be earlier than the state this transition started from.
  const at = run.observations.findLast((o) => o.context === a.context && o.at <= a.at + 1 && o.n <= t.from && o.cause?.action !== a.id) ?? run.observations[t.from - 1];
  const list = elementsAt(run, at.n);
  const hit = a.path.map((uid) => list.find((e) => e.uid === uid)).find(Boolean);
  const control = hit && ownerOf(list, hit);
  return { type: a.type, ...(a.key ? { key: a.key } : {}), element: control ? { id: control.id, name: label(control), role: control.role, identity: control.identity, observation: at.n } : null, at: a.at };
};
export const describeAction = (a) => (!a ? null : `${{ click: 'Click', submit: 'Submit', change: 'Change', key: `Press ${a.key}` }[a.type]}${a.element ? ` ${a.element.name}` : ' an unidentified control'}`);

/**
 * The first useful answer about a run: where it went wrong, which control led there, what changed and what to check.
 * `query` narrows to controls whose name or key matches.
 */
export function diagnose(run, { query = null, index = null, root = null } = {}) {
  const failedStep = run.steps.find((s) => s.failed && s.observation);
  const alerts = run.observations.filter((o) => elementsAt(run, o.n).some((e) => e.role === 'alert' && e.name));
  const words = String(query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (a) => !words.length || (a?.element && words.every((w) => `${a.element.name} ${elementsAt(run, 1).concat(...Object.values(run.sets)).find((e) => e.id === a.element.id)?.key ?? ''}`.toLowerCase().includes(w)));
  const moves = run.transitions.map((t) => ({ t, action: actionOf(run, t) }));
  // Follow the windows in order: the last matching action before each trouble spot led there, as far as order can say.
  const trouble = [...new Set([...alerts.map((o) => o.n), ...(failedStep ? [failedStep.observation] : []), ...moves.filter(({ t }) => t.unchanged).map(({ t }) => t.to)])].sort((a, b) => a - b);
  const led = (n) => moves.filter(({ t, action }) => action && t.from < n + (t.unchanged ? 1 : 0) && run.observations[t.from - 1].context === run.observations[n - 1].context).at(-1);
  const spots = trouble.map((n) => ({ n, lead: led(n) })).filter((x) => matches(x.lead?.action));
  const spot = (failedStep && spots.find((x) => x.n === failedStep.observation)) ?? spots[0];
  if (!spot) return { found: false, answer: words.length ? `No recorded problem involves a control matching "${query}".` : 'No alert, failed expectation or unanswered click was recorded.' };
  const obs = run.observations[spot.n - 1];
  const into = run.transitions.find((t) => t.to === spot.n && t.from !== t.to);
  const arrived = into ? phaseOf(run, into) : { phase: 'first view', text: 'This was the first state seen.', requests: [] };
  const before = spot.lead?.t.from ?? Math.max(1, spot.n - 1);
  const changes = compareElements(elementsAt(run, before), elementsAt(run, spot.n));
  const calm = run.observations.slice(spot.n).filter((o) => o.context === obs.context && !elementsAt(run, o.n).some((e) => e.role === 'alert' && e.name) && run.states.find((s) => s.id === o.state)?.logical !== run.states.find((s) => s.id === obs.state)?.logical);
  // Recovery means the rest of the run stayed clear; name where it ended up.
  const later = calm.length && calm.at(-1) === run.observations.findLast((o) => o.context === obs.context) ? calm.at(-1) : null;
  const control = spot.lead?.action?.element ?? null;
  const full = control && elementsAt(run, control.observation).find((e) => e.id === control.id);
  const keysAt = (n) => run.states.find((s) => s.id === run.observations[n - 1].state).keys;
  const source = full ? sourceFor(index, full, root, keysAt(control.observation)) : { verified: null, candidates: [] };
  const alert = elementsAt(run, spot.n).find((e) => e.role === 'alert' && e.name);
  const next = { response: 'Open the request and its handler.', waiting: 'Record again with a longer wait.', rendering: 'Check the code that handles the response.', 'before-request': 'Check the control’s handler and the conditions around it.', 'first view': 'Check how the page starts.' }[arrived.phase];
  return {
    found: true, observation: spot.n, state: { id: obs.state, name: nameOfState(run, obs) }, at: obs.at, image: obs.image, imageNote: obs.imageNote,
    control: control ? { ...control, region: full?.region ?? null, pressedIn: nameOfState(run, run.observations[control.observation - 1]), source: source.verified?.at ?? null, ...(source.verified ? {} : { sourceCandidates: source.candidates.slice(0, 3) }) } : null, led: describeAction(spot.lead?.action), message: alert?.name ?? null,
    phase: arrived.phase, evidence: arrived.text, changed: changes, recovered: later ? { observation: later.n, state: nameOfState(run, later) } : null,
    answer: `${control ? `After ${describeAction(spot.lead.action).replace(/^./, (c) => c.toLowerCase())} in "${nameOfState(run, run.observations[control.observation - 1])}", the` : 'The'} page showed "${nameOfState(run, obs)}"${alert ? `: ${alert.name.replace(/\.$/, '')}` : ''}. ${arrived.text}${later ? ` It then recovered and reached "${nameOfState(run, later)}".` : ''}`,
    next: { action: next, ...(arrived.requests[0] ? { find: arrived.requests[0].route } : source.verified ? { target: source.verified.at } : {}) },
    unknown: [...(into && into.basis === 'order' ? ['The order of events is recorded. It does not prove that the request caused the change.'] : []), ...(control && !source.verified ? ['No build hint names this control’s source file. Candidates are matched by key or label.'] : []), ...(control?.identity === 'instance' ? ['This control has no stable name or key, so it can only be followed within this run.'] : [])],
  };
}

/** Shortest recorded way to an observation, as steps a person or script can repeat. */
export function reproduction(run, n, command) {
  const target = run.observations[n - 1];
  const used = new Set();
  const steps = run.transitions.filter((t) => t.to <= n && t.action && !t.unchanged && run.observations[t.from - 1].context === target.context && !used.has(t.action) && used.add(t.action)).map((t) => ({ do: describeAction(actionOf(run, t)), from: nameOfState(run, run.observations[t.from - 1]), expect: nameOfState(run, run.observations[t.to - 1]) })).filter((s) => !/unidentified/.test(s.do));
  // The last steps matter most. A long session says how many came before instead of listing them all.
  const kept = steps.slice(-12);
  return { start: run.observations.find((o) => o.context === target.context).url, steps: kept, ...(steps.length > kept.length ? { earlier: steps.length - kept.length } : {}), expect: nameOfState(run, target), command, mode: run.mode };
}

const run0 = (p) => p.run.mode === 'imported' || p.subject.id.startsWith('live-');
export function createStateQueries({ outDir, root, manifest, index, paged, base }) {
  const all = subjects(manifest);
  const load = (subject) => (subject?.summary ? readRun(outDir, subject.summary.run) : null);
  const resolve = (wanted) => all.find((s) => s.id === wanted || s.name === wanted) ?? all.filter((s) => s.id.startsWith(String(wanted) + '|'))[0] ?? all.find((s) => s.name.toLowerCase() === String(wanted).toLowerCase());
  const pick = (args) => {
    if (args.run) { const run = readRun(outDir, args.run); return run ? { run, subject: all.find((s) => s.summary?.run === args.run) ?? { id: run.subject, name: run.name } } : { error: problem('not-found', 'That run is no longer stored.', { runs: listRuns(outDir).slice(0, 10) }) }; }
    const wanted = args.journey ?? args.screen;
    const recorded = all.filter((s) => s.summary);
    const subject = wanted ? resolve(wanted) : recorded.length === 1 ? recorded[0] : null;
    if (!subject) return { error: problem(recorded.length ? 'choose-recording' : 'no-states', recorded.length ? 'Choose a journey or screen.' : 'No states are recorded yet. Run clearview flows --observe.', { candidates: recorded.map((s) => ({ id: s.id, name: s.name, states: s.summary.states })).slice(0, 20) }) };
    const run = load(subject);
    return run ? { run, subject } : { error: problem('no-state-detail', UNAVAILABLE, { command: subject.kind === 'journey' ? `clearview flows --flow ${subject.id} --observe` : `clearview capture --screen ${subject.id.split('|')[0]} --observe` }) };
  };
  const head = (run) => ({ ...base(), run: run.run, mode: run.mode, recordedAt: run.at, device: run.device, ...(run.scenario ? { scenario: run.scenario } : {}) });
  const limits = (run) => [...(run.limits.omitted ? [`${run.limits.omitted} later changes were left out because the run reached its limit.`] : []), ...(run.observations.some((o) => o.partial) ? ['Part of a very large page was not read.'] : []), ...(run.mode === 'imported' ? [`This screen was imported from ${run.platform.host}. Clear View did not run or check the app.`] : []), ...(run.mode === 'fixture' ? ['This run used sample data. It does not show how the live service behaves.'] : [])];
  const candidatesFor = (run) => { const app = index?.apps.find((a) => a.id === run.appId); const dir = app?.dir; return (index?.states ?? []).filter((c) => ['switch', 'conditional', 'guard', 'machine'].includes(c.kind) && (dir == null || dir === '.' || c.path.startsWith(dir + '/'))); };
  const obsRow = (run, o) => ({ n: o.n, state: o.state, name: nameOfState(run, o), at: o.at, ...(o.context !== 'main' ? { window: o.context } : {}), image: o.image, ...(o.imageNote ? { imageNote: o.imageNote } : {}), visit: run.observations.filter((x) => x.state === o.state && x.n <= o.n).length });

  /** Separate counts. A percentage needs a known total, so it is only given for declared states. */
  function coverage(run) {
    const seen = new Set(run.states.flatMap((s) => [...s.keys, s.name]));
    const declared = run.declared;
    const possible = candidatesFor(run).filter((c) => c.value);
    const values = [...new Set(possible.map((c) => c.value))];
    return {
      observedStates: run.states.length, namedStates: new Set(run.states.map((s) => s.logical)).size, observations: run.observations.length, transitions: run.transitions.length, controls: new Set(Object.values(run.sets).flat().filter((e) => CONTROL.has(e.role) && e.identity !== 'instance').map((e) => e.id)).size, boundaries: new Set(run.observations.flatMap((o) => o.boundaries.map((b) => b.kind))).size,
      ...(declared ? { declared: declared.length, declaredSeen: declared.filter((d) => seen.has(d)).length, notSeen: declared.filter((d) => !seen.has(d)) } : {}), candidates: values.length, candidatesNotSeen: values.filter((v) => !seen.has(v)).slice(0, 20),
    };
  }

  return {
    states(args = {}) {
      if (!args.journey && !args.screen && !args.run && !args.state) {
        const rows = all;
        return paged(rows, ['states'], { ...args, limit: args.limit ?? 20, lists: ['recordings'], body: () => ({ ...base(), answer: rows.some((s) => s.summary) ? `${rows.filter((s) => s.summary).length} recording${rows.filter((s) => s.summary).length === 1 ? ' has' : 's have'} state detail.` : 'No states are recorded yet.', possible: { total: (index?.states ?? []).length, note: 'Branches found in source. They are possible, not seen.' }, unknown: [], next: rows.some((s) => s.summary) ? { action: 'states', journey: rows.find((s) => s.summary).id } : { action: 'run', command: 'clearview flows --observe' } }), place: (page) => ({ recordings: page.map((s) => ({ id: s.id, name: s.name, kind: s.kind, mode: s.mode, at: s.at, ...(s.summary ? { states: s.summary.states, observations: s.summary.observations, complete: s.summary.complete } : { note: UNAVAILABLE }) })) }) });
      }
      const p = pick(args); if (p.error) return p.error;
      const { run } = p;
      if (args.state != null) return stateDetail(run, args);
      const c = coverage(run);
      return paged(run.observations, ['states', run.run], { ...args, limit: args.limit ?? 50, lists: ['observations'], body: () => ({ ...head(run), answer: `${run.name} showed ${c.namedStates} different state${c.namedStates === 1 ? '' : 's'} in ${run.observations.length} observations${new Set(run.observations.map((o) => o.url)).size === 1 ? ' at one address' : ''}.`, coverage: c, unknown: [...(c.notSeen?.length ? [`Declared but never seen: ${c.notSeen.join(', ')}.`] : []), ...limits(run)], next: { action: 'diagnose', journey: p.subject.id } }), place: (page) => ({ observations: page.map((o) => obsRow(run, o)) }) });
    },
    elements(args = {}) {
      const p = pick(args); if (p.error) return p.error;
      const { run } = p;
      const n = args.observation != null ? Number(args.observation) : args.state ? run.observations.find((o) => o.state === args.state || nameOfState(run, o) === args.state || run.states.find((s) => s.id === o.state).keys.includes(args.state))?.n : null;
      if ((args.observation != null || args.state) && !run.observations[(n ?? 0) - 1]) return problem('not-found', `This run has ${run.observations.length} observations.`, { states: run.states.map((s) => s.name).slice(0, 30) });
      if (args.element) return elementDetail(run, args.element, n);
      const at = n ?? run.observations.length;
      const words = String(args.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const rows = elementsAt(run, at).filter((e) => (args.all || e.role !== 'graphic') && (!args.role || e.role === args.role) && words.every((w) => `${label(e)} ${e.role} ${e.key ?? ''} ${e.region}`.toLowerCase().includes(w)));
      const o = run.observations[at - 1];
      return paged(rows, ['elements', run.run, at, words, args.role ?? null, !!args.all], { ...args, limit: args.limit ?? 40, lists: ['elements'], body: () => ({ ...head(run), observation: at, state: nameOfState(run, o), answer: `${rows.length} element${rows.length === 1 ? '' : 's'} in "${nameOfState(run, o)}".`, total: rows.length, left: { decorative: o.counts.plain, hiddenControls: o.counts.hidden, covered: o.counts.covered, ignored: o.counts.ignored, notKept: o.counts.elements - o.counts.kept }, boundaries: [...new Map(o.boundaries.map((b) => [b.kind, b])).values()].map(({ kind, note }) => ({ kind, note })), unknown: limits(run), next: rows.length ? { action: 'elements', element: rows[0].id, observation: at } : null }), place: (page) => ({ elements: page.map((e) => ({ id: e.id, role: e.role, name: label(e), region: e.region, ...(e.item ? { item: e.item } : {}), flags: Object.keys(e.flags).filter((k) => e.flags[k] && k !== 'readonly'), identity: e.identity, ...(e.twins > 1 ? { twins: e.twins } : {}), box: e.box })) }) });
    },
    transitions(args = {}) {
      const p = pick(args); if (p.error) return p.error;
      const { run } = p;
      return paged(run.transitions, ['transitions', run.run], { ...args, limit: args.limit ?? 50, lists: ['transitions'], body: () => ({ ...head(run), answer: `${run.transitions.length} transitions. ${run.transitions.filter((t) => t.basis === 'direct').length} followed an action in the same moment; the rest are in order only.`, unknown: limits(run), next: { action: 'diagnose', journey: p.subject.id } }), place: (page) => ({ transitions: page.map((t) => { const a = actionOf(run, t); return { from: t.from, to: t.to, fromState: nameOfState(run, run.observations[t.from - 1]), toState: nameOfState(run, run.observations[t.to - 1]), ms: t.ms, because: describeAction(a) ?? { address: 'The address changed', background: 'No action. A timer, a response or a background event' }[t.trigger], ...(a?.element ? { element: a.element.id } : {}), basis: t.basis, ...(t.unchanged ? { unchanged: true } : {}), requests: t.requests.map((i) => `${run.requests[i].method} ${run.requests[i].route} ${run.requests[i].status ?? run.requests[i].outcome}`) }; }) }) });
    },
    diagnose(args = {}) {
      const p = pick(args); if (p.error) return p.error;
      const d = diagnose(p.run, { query: args.query, index, root });
      return { ...head(p.run), ...d, ...(d.found ? { reproduce: reproduction(p.run, d.observation, run0(p) ? null : p.subject.flow ? `clearview flows --flow ${p.subject.flow.baseId ?? p.subject.id}${p.run.scenario ? ` --scenario ${p.run.scenario}` : ''} --observe` : `clearview capture --screen ${p.subject.id.split('|')[0]} --observe`) } : {}), unknown: [...(d.unknown ?? []), ...limits(p.run)], next: d.next ?? { action: 'states', journey: p.subject.id } };
    },
    compare(args = {}) {
      const side = (ref) => { const [run, n] = String(ref ?? '').split('#'); const value = readRun(outDir, run); return value && (!n || value.observations[Number(n) - 1]) ? { run: value, n: n ? Number(n) : null } : null; };
      let a = side(args.from), b = side(args.to);
      if (!args.from && !args.to) {
        // Default: this recording against the one before it.
        const p = pick(args); if (p.error) return p.error;
        const prefix = p.run.run.slice(0, -8);
        const earlier = listRuns(outDir).filter((r) => r.startsWith(prefix) && r.length === p.run.run.length && r !== p.run.run)[0];
        if (!earlier) return problem('no-earlier-run', 'There is no earlier recording of this to compare with.');
        a = { run: readRun(outDir, earlier), n: null }; b = { run: p.run, n: null };
      }
      if (!a || !b) return problem('not-found', 'Name each side as <run>#<observation>.', { runs: listRuns(outDir).slice(0, 10) });
      const gaps = [['normalizer', 'recorded by different versions'], ['mode', 'sample data against live data'], ['device', 'different devices'], ['role', 'different sign-ins'], ['scenario', 'different sample states'], ['appId', 'different apps']].filter(([k]) => a.run[k] !== b.run[k]).map(([, t]) => t);
      const pairs = a.n && b.n ? [[a.n, b.n]] : b.run.states.filter((s) => !a.run.states.some((x) => x.id === s.id) && a.run.states.some((x) => x.logical === s.logical && !b.run.states.some((y) => y.id === x.id))).map((s) => [a.run.observations.find((o) => { const x = a.run.states.find((y) => y.id === o.state); return x.logical === s.logical && !b.run.states.some((y) => y.id === x.id); }).n, b.run.observations.find((o) => o.state === s.id).n]).filter(([, n], i, l) => l.findIndex((x) => x[1] === n) === i);
      const rows = pairs.map(([x, y]) => ({ state: nameOfState(b.run, b.run.observations[y - 1]), from: x, to: y, ...compareElements(elementsAt(a.run, x), elementsAt(b.run, y), { sameRun: a.run.run === b.run.run }) })).filter((r) => (a.n && b.n) || r.added.length || r.removed.length || r.changed.length);
      const names = (r) => new Set(r.states.map((s) => s.logical));
      const missing = a.n ? [] : a.run.states.filter((s) => !names(b.run).has(s.logical)).map((s) => s.name), fresh = a.n ? [] : b.run.states.filter((s) => !names(a.run).has(s.logical)).map((s) => s.name);
      const unresolved = rows.reduce((n, r) => n + r.unresolved, 0);
      return paged(rows, ['compare', a.run.run, a.n, b.run.run, b.n], { ...args, limit: args.limit ?? 20, lists: ['differences'], body: () => ({ ...base(), from: { run: a.run.run, at: a.run.at, observation: a.n }, to: { run: b.run.run, at: b.run.at, observation: b.n }, comparable: !gaps.length, ...(gaps.length ? { gaps } : {}), answer: `${gaps.length ? `Not like for like (${gaps.join(', ')}). ` : ''}${rows.length ? `${rows.length} shared state${rows.length === 1 ? '' : 's'} differ.` : 'No differences in the states both runs showed.'}`, ...(missing.length ? { statesMissing: missing } : {}), ...(fresh.length ? { statesNew: fresh } : {}), unknown: [...(unresolved ? [`${unresolved} elements have no stable name or key and were not compared.`] : []), ...(gaps.length ? ['Differences may come from the conditions, not from a code change.'] : [])], next: rows[0] ? { action: 'states', run: b.run.run, state: rows[0].to } : null }), place: (page) => ({ differences: page }) });
    },
    coverage, pick,
  };

  function stateDetail(run, args) {
    const want = String(args.state);
    const o = /^\d+$/.test(want) ? run.observations[Number(want) - 1] : run.observations.find((x) => x.state === want || nameOfState(run, x) === want || run.states.find((s) => s.id === x.state).keys.includes(want));
    if (!o) { const c = candidatesFor(run).filter((x) => x.value === want); return problem('not-found', c.length ? `"${want}" exists in source but was never seen in this run.` : `No state called "${want}" was recorded.`, { candidates: c.slice(0, 3).map((x) => ({ at: `${x.path}:${x.line}`, shows: x.shows, guards: x.guards })), states: run.states.map((s) => s.name) }); }
    const s = run.states.find((x) => x.id === o.state);
    const into = run.transitions.find((t) => t.to === o.n && t.from !== t.to);
    const previous = into ? elementsAt(run, into.from) : null;
    const source = candidatesFor(run).filter((c) => c.value && s.keys.includes(c.value));
    const changed = previous ? compareElements(previous, elementsAt(run, o.n)) : null;
    return {
      ...head(run), observation: o.n, state: { id: s.id, name: s.name, basis: s.basis, visits: s.visits, dialogs: s.dialogs }, ...obsRow(run, o), url: o.url, view: o.view, imageBox: o.imageBox ?? null, frames: o.frames ?? null,
      answer: `"${s.name}" was seen ${s.visits === 1 ? 'once' : `${s.visits} times`}. ${into ? `This visit followed "${nameOfState(run, run.observations[into.from - 1])}"${into.action ? ` after ${describeAction(actionOf(run, into)).replace(/^./, (c) => c.toLowerCase())}` : ''}.` : 'It was the first state seen.'}`,
      entry: into ? { from: into.from, basis: into.basis, because: describeAction(actionOf(run, into)), ms: into.ms, requests: phaseOf(run, into) } : null, changed, regions: o.changed,
      leads: run.transitions.filter((t) => t.from === o.n && !t.unchanged).map((t) => ({ to: t.to, name: nameOfState(run, run.observations[t.to - 1]) })),
      source: source.slice(0, 5).map((c) => ({ id: c.id, at: `${c.path}:${c.line}`, shows: c.shows, when: `${c.on} is ${c.value}`, guards: c.guards, basis: 'inferred' })), boundaries: o.boundaries, notes: o.notes,
      unknown: [...(source.length ? [] : ['No branch in source was matched to this state.']), ...(source.length > 1 ? ['Several branches use this value. Any of them may be the one that ran.'] : []), ...(o.imageNote ? [o.imageNote] : []), ...limits(run)], next: { action: 'elements', run: run.run, observation: o.n },
    };
  }

  function elementDetail(run, id, n) {
    const seen = run.observations.filter((o) => elementsAt(run, o.n).some((e) => e.id === id || (n === o.n && e.uid === id)));
    if (!seen.length) return problem('not-found', 'That element is not in this run. Elements without a stable name or key only exist in the run that saw them.');
    const o = n ? run.observations[n - 1] : seen.at(-1);
    const list = elementsAt(run, o.n);
    const e = list.find((x) => x.id === id || x.uid === id) ?? elementsAt(run, seen.at(-1).n).find((x) => x.id === id);
    const owner = ownerOf(list, e);
    const source = sourceFor(index, owner ?? e, root, run.states.find((s) => s.id === o.state).keys);
    const reason = disabledReason(run, o.n, e);
    const history = seen.map((x) => { const i = elementsAt(run, x.n).find((y) => y.id === e.id); return { observation: x.n, state: nameOfState(run, x), name: label(i), flags: Object.keys(i.flags).filter((k) => i.flags[k] && !['readonly', 'required'].includes(k)) }; });
    const used = run.transitions.filter((t) => actionOf(run, t)?.element?.id === (owner ?? e).id).map((t) => ({ from: t.from, to: t.to, result: t.unchanged ? 'No visible change' : nameOfState(run, run.observations[t.to - 1]), basis: t.basis }));
    const by = new Map(list.map((x) => [x.uid, x]));
    const up = []; for (let x = by.get(e.parent); x && up.length < 8; x = by.get(x.parent)) up.push({ id: x.id, role: x.role, name: label(x) });
    const state = e.flags.disabled ? `${label(e)} is disabled. ${reason?.text ?? 'The reason is unknown.'}` : e.flags.obscured ? `${label(e)} is covered by something else at its centre.` : e.flags.offscreen ? `${label(e)} is outside the visible area.` : `${label(e)} is ${CONTROL.has(e.role) ? 'available' : 'shown'}.`;
    return {
      ...head(run), observation: o.n, element: { id: e.id, uid: e.uid, role: e.role, name: label(e), region: e.region, ...(e.item ? { item: e.item } : {}), ...(e.key ? { key: e.key } : {}), identity: e.identity, flags: e.flags, box: e.box, ...(e.clip ? { clip: e.clip } : {}), ...(e.layer ? { layer: e.layer } : {}), ...(e.frame ? { frame: e.frame } : {}) },
      answer: `${owner && owner !== e ? `This ${e.role} is part of "${label(owner)}". ` : ''}${state}`, ...(owner && owner !== e ? { partOf: { id: owner.id, role: owner.role, name: label(owner) } } : {}), ...(reason ? { disabledBecause: reason } : {}), inside: up, contains: list.filter((x) => x.parent === e.uid).slice(0, 20).map((x) => ({ id: x.id, role: x.role, name: label(x) })),
      definition: source.verified, candidates: source.candidates, used, history: history.filter((h, i) => i === 0 || h.name !== history[i - 1].name || h.flags.join() !== history[i - 1].flags.join()), seenIn: [...new Set(seen.map((x) => nameOfState(run, x)))],
      ...(e.twins > 1 ? { twins: list.filter((x) => x.id !== e.id && x.role === e.role && x.name === e.name && x.region === e.region).slice(0, 10).map((x) => ({ id: x.id, box: x.box })) } : {}),
      unknown: [...(source.verified ? [] : [source.candidates.length ? 'The source is not confirmed. These places use the same key or label.' : 'No source location was found for this element.']), ...(e.identity === 'instance' ? [e.twins > 1 ? `${e.twins} elements here share this role and name. Add a key to follow one of them.` : 'This element has no stable name or key, so it is only known in this run.'] : [])],
      next: source.verified ? { action: 'impact', target: source.verified.path } : source.candidates[0] ? { action: 'explain', target: source.candidates[0].at } : { action: 'states', run: run.run, state: o.n },
    };
  }
}
export { NORMALIZER };
