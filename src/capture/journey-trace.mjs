import { performance } from 'node:perf_hooks';
import { patternToRegExp } from '../discover/index.mjs';
import { compareShape } from './contracts.mjs';
import { correlationKey } from '../project/traces.mjs';

const REQUEST_LIMIT = 250;
const TYPES = new Set(['document', 'xhr', 'fetch']);

export function serverPhases(header, allowed) {
  return (header ?? '').replace(/"(?:[^"\\]|\\.)*"/g, '""').split(',').flatMap((metric) => {
    const [rawName, ...params] = metric.split(';');
    const name = rawName.trim();
    if (!allowed.has(name)) return [];
    const rawDuration = params.map((p) => p.match(/^\s*dur\s*=\s*(\d+(?:\.\d+)?)\s*$/i)?.[1]).find(Boolean);
    const duration = Number(rawDuration);
    return [{ name, durationMs: Number.isFinite(duration) ? duration : null }];
  }).slice(0, 16);
}

/** Store only configured structural route labels, HTTP metadata and selected server timing phases. */
export function recordJourney(origin, { routes = [], phases = [], correlation = null, operations = null } = {}) {
  const start = performance.now();
  const now = () => performance.now() - start;
  const patterns = routes.map((route) => ({ route, match: patternToRegExp(route) }));
  const allowed = new Set(phases);
  const requests = [];
  const owners = new WeakMap();
  const pathnames = new WeakMap();
  const actions = [];
  const listeners = [];
  const pendingHeaders = new Set();
  const shapes = new WeakMap();
  const correlationHeader = typeof correlation === 'string' && /^[a-z0-9-]{1,60}$/i.test(correlation) ? correlation.toLowerCase() : null;
  const declared = [...(operations?.values() ?? [])].filter((op) => op.schemas).map((op) => ({ op, match: patternToRegExp(op.route) }));
  let dropped = 0;
  function attach(page) {
    if (!origin) return;
    const active = new Map();
    const onRequest = (req) => {
      if (!TYPES.has(req.resourceType())) return;
      const url = new URL(req.url());
      if (url.origin !== origin) return;
      const atMs = now();
      if (requests.length >= REQUEST_LIMIT) { dropped++; return; }
      const route = patterns.find(({ match }) => match.test(url.pathname))?.route ?? 'Unlabelled route';
      const item = { route, method: req.method(), type: req.resourceType(), atMs, durationMs: null, status: null, outcome: 'pending', phases: [] };
      requests.push(item);
      owners.set(item, page);
      pathnames.set(item, url.pathname);
      active.set(req, item);
    };
    const onResponse = (response) => {
      const item = active.get(response.request());
      if (!item) return;
      item.status = response.status();
      const wait = (work) => { const job = work.catch(() => {}).finally(() => pendingHeaders.delete(job)); pendingHeaders.add(job); };
      // Only a digest of the correlation value is kept, to join a local trace file later.
      if (correlationHeader) wait(response.headerValue(correlationHeader).then((value) => { if (value) item.correlation = correlationKey(value); }));
      const contract = declared.find(({ op, match }) => op.method === item.method && match.test(pathnames.get(item)));
      const schema = contract?.op.schemas[item.status] ?? contract?.op.schemas[`${Math.floor(item.status / 100)}XX`];
      // The body is read in memory to compare declared fields. Only field names and types leave this function.
      if (schema) wait(response.json().then((body) => { shapes.set(item, compareShape(schema, body, contract.op.document)); }, () => { shapes.set(item, [{ field: '(response)', expected: 'JSON', observed: 'unreadable' }]); }));
      if (!allowed.size) return;
      const read = response.headerValue('server-timing').then((header) => { item.phases = serverPhases(header, allowed); }).catch(() => {})
        .finally(() => pendingHeaders.delete(read));
      pendingHeaders.add(read);
    };
    function finishRequest(req, outcome) {
      const item = active.get(req);
      if (!item) return;
      item.durationMs = Math.max(0, Math.round(now() - item.atMs));
      item.outcome = outcome;
      active.delete(req);
    }
    const handlers = { request: onRequest, response: onResponse, requestfinished: (req) => finishRequest(req, 'finished'), requestfailed: (req) => finishRequest(req, 'failed') };
    for (const [event, handler] of Object.entries(handlers)) page.on(event, handler);
    listeners.push(() => { for (const [event, handler] of Object.entries(handlers)) page.off(event, handler); });
  }
  return {
    now, attach,
    /** Every recorded request in start order, for state transitions. */
    all: () => requests.map((r) => ({ ...r, atMs: Math.round(r.atMs) })),
    checkpoint() { return { atMs: now(), dropped }; },
    since(page, previous) {
      const recent = requests.filter((item) => owners.get(item) === page && item.atMs > (previous?.atMs ?? -1));
      return {
        matching(route, method) {
          const pattern = patternToRegExp(route);
          return recent.filter((item) => item.method === method && pattern.test(pathnames.get(item)));
        },
        dropped: dropped - (previous?.dropped ?? 0),
        phaseAllowed: (name) => allowed.has(name),
        readPhases: () => Promise.allSettled(pendingHeaders),
        shapeOf: (item) => shapes.get(item) ?? null,
      };
    },
    click(atMs, matched, label) {
      if (actions.length < REQUEST_LIMIT) actions.push({ atMs, type: 'click', matched, label: typeof label === 'string' ? label.slice(0, 80) : null });
    },
    async finish(boundaries) {
      listeners.forEach((detach) => detach());
      await Promise.allSettled(pendingHeaders);
      let lower = { atMs: -1, dropped: 0 };
      const compact = (item) => ({ ...item, atMs: Math.round(item.atMs) });
      return boundaries.map((upper) => {
        const inStep = ({ atMs }) => atMs > lower.atMs && atMs <= upper.atMs;
        const trace = { requests: requests.filter(inStep).map(compact), actions: actions.filter(inStep).map(compact), dropped: upper.dropped - lower.dropped };
        lower = upper;
        return trace;
      });
    },
  };
}
