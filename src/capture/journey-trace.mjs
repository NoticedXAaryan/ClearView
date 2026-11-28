import { performance } from 'node:perf_hooks';
import { patternToRegExp } from '../discover/index.mjs';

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
export function recordJourney(origin, { routes = [], phases = [] } = {}) {
  const start = performance.now();
  const now = () => performance.now() - start;
  const patterns = routes.map((route) => ({ route, match: patternToRegExp(route) }));
  const allowed = new Set(phases);
  const requests = [];
  const actions = [];
  const listeners = [];
  const pendingHeaders = new Set();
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
      active.set(req, item);
    };
    const onResponse = (response) => {
      const item = active.get(response.request());
      if (!item) return;
      item.status = response.status();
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
    checkpoint() { return { atMs: now(), dropped }; },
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
