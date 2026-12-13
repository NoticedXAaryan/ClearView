// Turns reports from the page into states, observations, elements and transitions for one run.
// A state is a meaningful variant of a screen. An observation is one visit to it. Both are kept: coming back to a
// state is a second observation, never a duplicate to discard.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { pageObserver } from './page.mjs';
import { safeText, safeUrl } from '../privacy.mjs';
import { writeText } from '../../util/common.mjs';

/** Raise when the meaning of a state or element ID changes. Older runs stay readable and are not compared by ID. */
export const NORMALIZER = 2;
export const STATE_SCHEMA = 1;
const hash = (v, n = 12) => createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex').slice(0, n);
const DEFAULTS = { keys: ['data-cv-key', 'data-testid', 'data-test', 'data-test-id'], itemKeys: ['data-cv-item'], ignore: [], include: [], markers: true, quiet: 60, maxWait: 250, maxNodes: 20000, maxObservations: 200, maxImages: 80, maxElements: 600, maxBytes: 8 * 1024 * 1024, images: true, readyMs: 5000 };
const LIMITS = { quiet: [10, 2000], maxWait: [50, 5000], maxNodes: [100, 100000], maxObservations: [1, 1000], maxImages: [0, 500], maxElements: [10, 5000], maxBytes: [100000, 64 * 1024 * 1024], readyMs: [100, 60000] };

export function observeOptions(value) {
  if (!value) return null;
  const given = value === true ? {} : value;
  if (typeof given !== 'object') throw new Error('Set observe to true or an object.');
  const o = { ...DEFAULTS, ...given };
  for (const [k, [min, max]] of Object.entries(LIMITS)) { if (!Number.isFinite(o[k])) throw new Error(`observe.${k} must be a number.`); o[k] = Math.min(max, Math.max(min, o[k])); }
  for (const k of ['keys', 'itemKeys', 'ignore', 'include']) if (!Array.isArray(o[k]) || o[k].some((s) => typeof s !== 'string')) throw new Error(`observe.${k} must be a list of text values.`);
  o.keys = [...new Set(['data-cv-key', ...o.keys])];
  o.itemKeys = [...new Set(['data-cv-item', ...o.itemKeys])];
  if (o.declared && !(Array.isArray(o.declared) && o.declared.every((s) => typeof s === 'string'))) throw new Error('observe.declared must be a list of state names.');
  return o;
}

const ORDER = { dialog: 0, alertdialog: 0, alert: 1, status: 1, heading: 2 };
const INTERACTIVE = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'slider', 'spinbutton', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'file', 'color', 'custom']);
const safeKey = (v) => (v == null ? null : /^[\w@.:/ -]{1,80}$/.test(v) && safeText(v, 80) === v.replace(/\s+/g, ' ').trim() ? v : null);
const markerNames = (markers) => markers.map((x) => safeKey(x.slice(x.indexOf('=') + 1)) ?? 'private');

/**
 * Give each control the strongest identity its own evidence supports:
 * key (written by a developer), name (role and name are unique in the region) or instance (this run only).
 */
export function identify(list, scope, run) {
  const count = (fn) => { const m = new Map(); for (const e of list) { const k = fn(e); if (k != null) m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  const keyed = (e) => (e.key ? [e.region, e.item ?? '', e.key, e.role] : e.item != null && !e.covered ? [e.region, e.item, '~' + e.role, e.name] : null);
  const named = (e) => (e.name && !e.covered ? [e.region, e.role, e.name] : null);
  const join = (a) => (a ? JSON.stringify(a) : null);
  const keys = count((e) => join(keyed(e))), names = count((e) => join(named(e)));
  for (const e of list) {
    const k = join(keyed(e)), n = join(named(e));
    if (k && keys.get(k) === 1) Object.assign(e, { id: 'el_' + hash([NORMALIZER, scope, 'key', k]), identity: 'key' });
    else if (!k && n && names.get(n) === 1) Object.assign(e, { id: 'el_' + hash([NORMALIZER, scope, 'name', n]), identity: 'name' });
    else Object.assign(e, { id: `el_${hash([run, e.frame ?? '', e.uid])}`, identity: 'instance', twins: Math.max(1, (k ? keys.get(k) : n ? names.get(n) : 1)) });
  }
  return list;
}

/** One observer per browser context; consecutive screens hand it on to the next recorder. */
const hubs = new WeakMap();

export function createRecorder(config, { subject, name, appId, app, options, masks = [], mode, device, trace = null, scenario = null, role = null }) {
  const o = options;
  const run = `${subject.replace(/[^a-z0-9-]+/gi, '-').slice(0, 60)}-${randomUUID().slice(0, 8)}`;
  const folder = path.join(config.outDir, 'states', run);
  const origins = [...new Set([app?.baseUrl, ...(o.origins ?? [])].filter(Boolean).map((u) => new URL(u).origin))];
  const script = { origins, masks, ignore: o.ignore, include: o.include, keys: o.keys, itemKeys: o.itemKeys, markers: o.markers, quiet: o.quiet, maxWait: o.maxWait, maxNodes: o.maxNodes, maxObservations: o.maxObservations };
  const startedWall = trace ? Date.now() - trace.now() : Date.now();
  const contexts = new Map();   // page → timeline
  const observations = [], actions = [], states = new Map(), sets = new Map();
  let images = 0, bytes = 0, omitted = 0, closed = false;
  const at = (wall) => Math.max(0, Math.round(wall - startedWall));

  function timeline(page, label) {
    if (!contexts.has(page)) contexts.set(page, { page, id: contexts.size ? `${label ?? 'window'}-${contexts.size + 1}` : 'main', frames: new Map(), last: null, queue: Promise.resolve() });
    return contexts.get(page);
  }
  async function attach(context, label) {
    const known = hubs.get(context);
    const receiver = { receive: (source, text) => { if (!closed) receive(source, text, label); }, page: (page) => timeline(page, label ?? 'window') };
    if (known) { known.current = receiver; return; }
    const hub = { current: receiver };
    hubs.set(context, hub);
    await context.exposeBinding('__cvEmit', (source, text) => hub.current.receive(source, text));
    await context.addInitScript(pageObserver, script);
    // Pages opened by the app keep their own timeline. They are not assumed to follow from a particular click.
    const watchPage = (page) => {
      hub.current.page(page);
      // Some engines only run the init script in the iframe's initial blank document.
      // Recheck on navigation. pageObserver is idempotent and enforces the origin list.
      page.on('framenavigated', (frame) => {
        if (frame !== page.mainFrame()) frame.evaluate(pageObserver, script).catch(() => {});
      });
    };
    context.on('page', watchPage);
    // When joining an app that is already open, its current pages are read too.
    for (const page of context.pages()) { watchPage(page); for (const frame of page.frames()) await frame.evaluate(pageObserver, script).catch(() => {}); }
  }
  function receive({ page, frame }, text, label) {
    const line = timeline(page, label);
    if (text.length > 4 * 1024 * 1024) { omitted++; line.incomplete = true; return; }
    let m; try { m = JSON.parse(text); } catch { return; }
    if (m.kind === 'omitted') { omitted = Math.max(omitted, m.omitted); line.incomplete = true; return; }
    if (m.kind === 'action') { actions.push({ id: `${line.id}/${m.id}`, context: line.id, type: m.type, ...(m.key ? { key: m.key } : {}), path: m.path, at: at(m.wall), seen: false }); return; }
    if (m.kind !== 'observation') return;
    if (bytes >= o.maxBytes || observations.length >= o.maxObservations) { omitted++; line.incomplete = true; return; }
    line.frames.set(frame, m);
    for (const f of line.frames.keys()) if (f.isDetached()) line.frames.delete(f);
    const main = line.frames.get(page.mainFrame());
    if (!main) return; // a child frame reported before its page; the page's own report will include it
    record(line, main, m);
  }
  function record(line, main, m) {
    const frames = [...line.frames].filter(([f]) => f !== line.page.mainFrame());
    const surface = new URL(main.url).pathname;
    const markers = [...main.markers, ...frames.flatMap(([, f]) => f.markers.map((x) => 'frame:' + x))];
    const dialogs = [...main.dialogs, ...frames.flatMap(([, f]) => f.dialogs)];
    const regions = { ...Object.fromEntries(Object.entries(main.regions).map(([k, v]) => [k, hash(v)])), ...Object.fromEntries(frames.flatMap(([, f], i) => Object.entries(f.regions).map(([k, v]) => [`frame${i + 1}:${k}`, hash(v)]))) };
    const signature = [main.signature, ...frames.map(([, f]) => f.signature)].join('\n');
    const documents = [main.document, ...frames.map(([, f]) => f.document)].join('/');
    if (m.reason !== 'checkpoint' && line.last?.signature === signature && line.documents === documents) return;
    line.documents = documents;
    const id = 'st_' + hash([NORMALIZER, appId, signature]);
    const values = markerNames(markers);
    const title = values.length ? values.join(' + ') : safeText(dialogs.at(-1)?.name || m.heading || main.heading || m.status, 60) || surface;
    if (!states.has(id)) states.set(id, { id, name: title, keys: values, basis: values.length ? 'declared' : 'observed', logical: values.length ? 'lg_' + hash([NORMALIZER, appId, markers]) : id, surface: safeUrl(main.url)?.replace(/^https?:\/\/[^/]+/, '') ?? surface, dialogs: dialogs.map((d) => safeText(d.name || d.region, 60)), visits: 0 });
    states.get(id).visits++;
    const list = [...main.elements, ...frames.flatMap(([, f], i) => f.elements.map((e) => ({ ...e, frame: i + 1 })))]
      .map((e) => ({ ...e, uid: String(e.uid), parent: e.parent == null ? null : String(e.parent), ...(e.part == null ? {} : { part: String(e.part) }), name: safeText(e.name, 100), key: safeKey(e.key) ?? undefined, ...(e.item != null ? (safeKey(e.item) ? { item: e.item } : { item: undefined, unsafeItem: true }) : {}) }));
    identify(list, appId, run);
    const total = list.length;
    if (list.length > o.maxElements) { list.sort((a, b) => (INTERACTIVE.has(a.role) ? 0 : ORDER[a.role] ?? 3) - (INTERACTIVE.has(b.role) ? 0 : ORDER[b.role] ?? 3)); list.length = o.maxElements; }
    const setId = 'se_' + hash(list);
    if (!sets.has(setId)) { sets.set(setId, list); bytes += JSON.stringify(list).length; }
    const cause = m.cause?.action ? actions.findLast((a) => a.id === `${line.id}/${m.cause.action.id}`) : null;
    const previous = line.last;
    const changed = previous ? [...new Set([...Object.keys(regions), ...Object.keys(previous.regions)])].filter((r) => regions[r] !== previous.regions[r]) : Object.keys(regions);
    const obs = {
      n: observations.length + 1, context: line.id, state: id, at: at(m.wall), reason: m.reason, url: safeUrl(main.url), view: main.view, changed: changed.slice(0, 20), set: setId, image: null, imageNote: o.images ? null : 'Images are off for this run.',
      cause: cause ? { action: cause.id, link: m.cause.link } : null, boundaries: [...main.boundaries, ...frames.flatMap(([, f]) => f.boundaries)].slice(0, 50).map(({ uid, kind, note }) => ({ uid: String(uid), kind, note })), notes: main.notes.map((x) => safeKey(x)).filter(Boolean),
      counts: { ...main.counts, elements: total, kept: list.length }, ...(main.counts.capped ? { partial: true } : {}),
    };
    if (cause) cause.seen = true;
    Object.defineProperties(obs, { signature: { value: signature, enumerable: false }, regions: { value: regions, enumerable: false }, main: { value: main.signature, enumerable: false } });
    observations.push(obs);
    line.last = obs;
    if (o.images) line.queue = line.queue.then(() => picture(line, obs, frames.map(([f]) => f)));
  }
  /** Save an image only if the page shows the same state before and after it. A later view is never filed under an earlier state. */
  async function picture(line, obs, frames) {
    if (images >= o.maxImages) { obs.imageNote = 'The image limit for this run was reached.'; return; }
    try {
      const now = async () => (await Promise.all([line.page.mainFrame(), ...frames].map((frame) => frame.evaluate(() => window.__cv?.signature())))).join('\n');
      if (await now() !== obs.signature) { obs.imageNote = 'This state passed before an image could be taken.'; return; }
      images++;
      const file = `states/${run}/${String(obs.n).padStart(3, '0')}.png`;
      fs.mkdirSync(folder, { recursive: true });
      const offsets = await Promise.all(frames.map(async (f) => { try { const b = await (await f.frameElement()).boundingBox(); const v = line.frames.get(f)?.view; return b && { x: b.x, y: b.y, width: b.width, height: b.height, scrollX: v?.scrollX ?? 0, scrollY: v?.scrollY ?? 0 }; } catch { return null; } }));
      await line.page.screenshot({ path: path.join(config.outDir, file), fullPage: false, animations: 'allow', timeout: 10000, mask: masks.map((s) => line.page.locator(s)) });
      if (await now() !== obs.signature) { fs.rmSync(path.join(config.outDir, file), { force: true }); obs.imageNote = 'The page changed while the image was taken, so it was not kept.'; return; }
      obs.image = file;
      // The image covers the viewport at this scroll position, in CSS pixels times the scale.
      obs.imageBox = { x: obs.view.scrollX, y: obs.view.scrollY, width: obs.view.width, height: obs.view.height, scale: obs.view.scale };
      if (frames.length) obs.frames = offsets;
    } catch { obs.imageNote = 'The image could not be taken.'; }
  }

  return {
    run, attach,
    /** Wait for a ready marker, or for the page to stay the same for a moment. Always ends by the deadline and says how. */
    async settle(page, { ready = null, quiet = 200, deadline = o.readyMs } = {}) {
      const end = Date.now() + deadline;
      if (ready) {
        const ok = await page.locator(ready).first().waitFor({ state: 'visible', timeout: deadline }).then(() => true, () => false);
        await page.evaluate(() => window.__cv?.flush()).catch(() => {});
        return ok ? { settled: true, by: 'ready marker' } : { settled: false, reason: 'The ready marker did not appear in time.' };
      }
      let last = null, since = Date.now();
      while (Date.now() < end) {
        const sig = await page.evaluate(() => window.__cv?.signature()).catch(() => null);
        if (sig !== last) { last = sig; since = Date.now(); } else if (sig != null && Date.now() - since >= quiet) { await page.evaluate(() => window.__cv?.flush()).catch(() => {}); return { settled: true, by: 'no changes' }; }
        await new Promise((r) => setTimeout(r, Math.min(50, quiet)));
      }
      return { settled: false, reason: 'The page kept changing until the deadline.' };
    },
    /** The observation that describes the page now, taking a fresh look first. */
    async current(page) {
      const signature = await page.evaluate(() => window.__cv?.flush()).catch(() => null);
      const line = contexts.get(page);
      await line?.queue;
      return !signature || line?.incomplete || line?.last?.main !== signature ? null : line.last;
    },
    /** Wait until a named state is showing. Having been there earlier does not count. */
    async waitForState(page, wanted, deadline = o.readyMs) {
      const end = Date.now() + deadline;
      for (;;) {
        const now = await this.current(page);
        // Read the DOM independently of the retention policy. A saved visit may
        // have been superseded while its image was being captured.
        const frames = page.frames().filter((f) => f === page.mainFrame() || origins.includes(URL.parse(f.url())?.origin));
        const live = await Promise.all(frames.map((f) => f.evaluate(() => window.__cv?.live()).catch(() => null)));
        if (!live.length || live.some((x) => !x || x.capped)) return { unavailable: true };
        const keys = markerNames(live.flatMap((x) => x.markers));
        const state = { keys, name: keys.length ? keys.join(' + ') : safeText(live[0].title, 60) };
        if (state.keys.includes(wanted) || state.name === wanted) return { ok: true, observation: now?.n };
        if (Date.now() >= end) return { ok: false, saw: state?.name ?? null, earlier: observations.some((x) => { const s = states.get(x.state); return s.keys.includes(wanted) || s.name === wanted; }) };
        await new Promise((r) => setTimeout(r, 40));
      }
    },
    async finish({ requests = [], steps = [] } = {}) {
      for (const line of contexts.values()) { if (!line.page.isClosed()) await line.page.evaluate(() => window.__cv?.flush()).catch(() => {}); await line.queue; }
      closed = true;
      const result = {
        schema: STATE_SCHEMA, normalizer: NORMALIZER, run, subject, name, appId, mode, device, scenario, role, at: new Date(startedWall).toISOString(), contexts: [...contexts.values()].map((c) => c.id).filter((id) => observations.some((x) => x.context === id)),
        states: [...states.values()], observations, actions: actions.map(({ seen, ...a }) => ({ ...a, changed: seen })), transitions: transitions(observations, actions, requests, omitted ? { until: observations.at(-1)?.at ?? 0 } : {}), requests: requests.map(({ method, route, status, outcome, atMs, durationMs, correlation }) => ({ method, route, status, outcome, at: atMs, ms: durationMs, ...(correlation ? { correlation } : {}) })), steps,
        sets: Object.fromEntries(sets), limits: { omitted, images, bytes, complete: omitted === 0 && !observations.some((x) => x.partial) }, declared: o.declared ?? null,
      };
      if (!observations.length) return null;
      writeText(path.join(config.outDir, 'states', `${run}.js`), `(window.CLEARVIEW_STATES??={})[${JSON.stringify(run)}]=${JSON.stringify(result).replace(/</g, '\\u003c')};\n`);
      prune(config, subject, run);
      return { run, file: `states/${run}.js`, states: states.size, observations: observations.length, transitions: result.transitions.length, omitted, complete: result.limits.complete, normalizer: NORMALIZER };
    },
  };
}

/** Movement between observations in each window. Requests are listed by time; being last does not make one the cause. */
export function transitions(observations, actions, requests, { until = Infinity } = {}) {
  const list = [];
  for (const context of new Set(observations.map((x) => x.context))) {
    const own = observations.filter((x) => x.context === context);
    own.slice(1).forEach((to, i) => {
      const from = own[i];
      const action = to.cause && actions.find((a) => a.id === to.cause.action);
      const during = requests.map((r, n) => ({ r, n })).filter(({ r }) => r.atMs <= to.at && (r.durationMs == null || r.atMs + r.durationMs >= from.at));
      const trigger = action ? 'action' : /address/.test(to.reason) || to.url !== from.url ? 'address' : 'background';
      list.push({
        from: from.n, to: to.n, context, ms: to.at - from.at, trigger, ...(action ? { action: action.id, link: to.cause.link } : {}),
        // Only a change inside the same browser task is tied to the action. Anything later is an order of events.
        basis: action && to.cause.link === 'same-task' ? 'direct' : 'order', requests: during.map(({ n }) => n),
      });
    });
  }
  // A response is noticed a moment after the page used it. Do not list it again for the change that follows.
  for (const t of list) t.requests = t.requests.filter((n) => { const r = requests[n], start = observations[t.from - 1].at; return !(r.atMs < start && r.durationMs != null && r.atMs + r.durationMs - start < 60 && list.some((x) => x !== t && x.context === t.context && x.to === t.from && x.requests.includes(n))); });
  // After the recording limit nobody was watching, so an action there cannot be said to have done nothing.
  for (const a of actions.filter((x) => !x.seen && x.at <= until && ['click', 'submit'].includes(x.type))) {
    const here = observations.findLast((x) => x.context === a.context && x.at <= a.at + 5);
    const twin = actions.some((x) => x !== a && x.seen && x.context === a.context && Math.abs(x.at - a.at) < 60);
    if (here && !twin) list.push({ from: here.n, to: here.n, context: a.context, ms: 0, trigger: 'action', action: a.id, basis: 'direct', requests: [], unchanged: true });
  }
  return list.sort((a, b) => observations[a.to - 1].at - observations[b.to - 1].at || a.from - b.from);
}

const KEEP = 5;
/** Keep the newest runs of each subject. Images go with their run. */
function prune(config, subject, current) {
  const dir = path.join(config.outDir, 'states');
  const prefix = current.slice(0, -8);
  const runs = fs.readdirSync(dir).filter((f) => f.startsWith(prefix) && /^[a-f0-9]{8}\.js$/.test(f.slice(prefix.length))).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const { f } of runs.slice(KEEP)) { fs.rmSync(path.join(dir, f), { force: true }); fs.rmSync(path.join(dir, f.slice(0, -3)), { recursive: true, force: true }); }
}

/** Read a saved run. Only names this module could have written are opened. */
export function readRun(outDir, run) {
  if (!/^[a-z0-9-]{1,80}$/i.test(run ?? '')) return null;
  try { const text = fs.readFileSync(path.join(outDir, 'states', `${run}.js`), 'utf8'); const value = JSON.parse(text.slice(text.indexOf(']=') + 2).replace(/;\s*$/, '')); return value.schema === STATE_SCHEMA ? value : null; } catch { return null; }
}
export function listRuns(outDir) {
  const dir = path.join(outDir, 'states');
  try { return fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => ({ run: f.slice(0, -3), t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t).map((x) => x.run); } catch { return []; }
}
