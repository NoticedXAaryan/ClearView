// Local trace files: what background work did after a request. Only structure is kept (service, operation, timing,
// outcome, parent). Attributes, events, payloads and raw trace IDs are dropped on import.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readJson, writeJson } from '../util/common.mjs';

const LIMIT_BYTES = 2 * 1024 * 1024;
const LIMIT_SPANS = 2000;
/** The correlation value itself is never stored, only this digest. `traceparent` is reduced to its trace ID. */
export const correlationKey = (value) => {
  const id = /^[0-9a-f]{2}-([0-9a-f]{32})-[0-9a-f]{16}-[0-9a-f]{2}$/i.exec(String(value).trim())?.[1] ?? String(value).trim();
  return id ? createHash('sha256').update(id.toLowerCase()).digest('hex').slice(0, 16) : null;
};
const short = (id) => createHash('sha256').update(String(id)).digest('hex').slice(0, 10);
const label = (value) => String(value ?? '').split('?')[0].replace(/[A-Za-z0-9_-]{24,}/g, ':value').replace(/[\u0000-\u001f]/g, ' ').slice(0, 100);
const SPAN_KIND = { 1: 'internal', 2: 'server', 3: 'client', 4: 'producer', 5: 'consumer', internal: 'internal', server: 'server', client: 'client', producer: 'producer', consumer: 'consumer' };
// The only attributes read: where instrumentation says the code lives.
const handlerOf = (attributes = []) => { const get = (key) => attributes.find((a) => a.key === key)?.value?.stringValue; const file = get('code.filepath') ?? get('code.file.path'), fn = get('code.function') ?? get('code.function.name'); return file && fn ? `${file}#${fn}` : null; };
const cleanHandler = (v) => (typeof v === 'string' && /^[\w@.[\]()/-]{1,200}#[\w$.]{1,80}$/.test(v) && !v.startsWith('/') && !v.includes('..') ? v : null);
const OUTCOMES = new Set(['ok', 'error', 'timeout', 'cancelled', 'unknown']);

function fromOtlp(doc) {
  return (doc.resourceSpans ?? []).flatMap((resource) => {
    const service = resource.resource?.attributes?.find((a) => a.key === 'service.name')?.value?.stringValue ?? 'unknown service';
    return (resource.scopeSpans ?? resource.instrumentationLibrarySpans ?? []).flatMap((scope) => (scope.spans ?? []).map((s) => ({
      trace: s.traceId, id: s.spanId, parent: s.parentSpanId || null, links: (s.links ?? []).map((l) => l.spanId), service, name: s.name, kind: SPAN_KIND[String(s.kind).replace(/^SPAN_KIND_/, '').toLowerCase()] ?? SPAN_KIND[s.kind], handler: handlerOf(s.attributes),
      startMs: Number(BigInt(s.startTimeUnixNano ?? 0) / 1000n) / 1000, durationMs: s.endTimeUnixNano ? Number(BigInt(s.endTimeUnixNano) - BigInt(s.startTimeUnixNano ?? 0)) / 1e6 : null,
      outcome: s.status?.code === 2 || s.status?.code === 'STATUS_CODE_ERROR' ? 'error' : s.endTimeUnixNano ? 'ok' : 'unknown',
    })));
  });
}

/** Validate and reduce a trace document. Throws a plain message for anything unexpected. */
export function sanitizeTrace(doc) {
  const raw = Array.isArray(doc?.resourceSpans) ? fromOtlp(doc) : Array.isArray(doc?.spans) ? doc.spans.map((s) => ({ trace: doc.traceId, ...s })) : null;
  if (!raw?.length) throw new Error('This file has no spans. Use a JSON file with `traceId` and `spans`, or an OTLP JSON export.');
  if (raw.length > LIMIT_SPANS) throw new Error(`A trace file can hold up to ${LIMIT_SPANS} spans.`);
  const traces = new Map();
  for (const s of raw) {
    if (typeof s.trace !== 'string' || !s.trace || s.id == null || !Number.isFinite(Number(s.startMs))) throw new Error('Each span needs an ID, a trace ID and a start time.');
    if (s.durationMs != null && !(Number(s.durationMs) >= 0)) throw new Error('A span duration must be zero or more.');
    const key = correlationKey(s.trace);
    traces.set(key, [...(traces.get(key) ?? []), s]);
  }
  return [...traces].map(([key, spans]) => {
    const ids = new Set(spans.map((s) => String(s.id)));
    if (ids.size !== spans.length) throw new Error('Two spans share the same ID.');
    const zero = Math.min(...spans.map((s) => Number(s.startMs)));
    const list = spans.map((s) => ({
      id: short(s.id), parent: s.parent ? short(s.parent) : null, missingParent: !!s.parent && !ids.has(String(s.parent)), links: (s.links ?? []).slice(0, 20).map(short),
      service: label(s.service) || 'unknown service', name: label(s.name) || 'unnamed operation', startMs: Math.round((Number(s.startMs) - zero) * 10) / 10,
      durationMs: s.durationMs == null ? null : Math.round(Number(s.durationMs) * 10) / 10, outcome: OUTCOMES.has(s.outcome) ? s.outcome : 'unknown', ...(SPAN_KIND[s.kind] ? { kind: SPAN_KIND[s.kind] } : {}), ...(cleanHandler(s.handler) ? { handler: s.handler } : {}),
    })).sort((a, b) => a.startMs - b.startMs || (a.id < b.id ? -1 : 1));
    const attempts = new Map();
    for (const s of list) { const k = `${s.parent}|${s.links.join()}|${s.service}|${s.name}`; const n = (attempts.get(k) ?? 0) + 1; attempts.set(k, n); s.attempt = n; }
    for (const s of list) s.attempts = attempts.get(`${s.parent}|${s.links.join()}|${s.service}|${s.name}`);
    const unfinished = list.filter((s) => s.durationMs == null).length;
    return {
      key, spans: list, services: [...new Set(list.map((s) => s.service))],
      // Elapsed time is first start to last end. Parallel work overlaps, so durations are never added together.
      elapsedMs: unfinished === list.length ? null : Math.round(Math.max(...list.map((s) => s.startMs + (s.durationMs ?? 0))) * 10) / 10,
      unfinished, missingParents: list.filter((s) => s.missingParent).length,
    };
  });
}

export function importTrace(outDir, file) {
  const stat = fs.statSync(file);
  if (!stat.isFile() || stat.size > LIMIT_BYTES) throw new Error('Choose a trace file of up to 2 MB.');
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error('This trace file is not valid JSON.'); }
  const traces = sanitizeTrace(doc);
  for (const t of traces) writeJson(path.join(outDir, 'traces', `${t.key}.json`), { version: 1, importedAt: new Date().toISOString(), ...t });
  return traces;
}

export function loadTraces(outDir) {
  const dir = path.join(outDir, 'traces');
  try { return fs.readdirSync(dir).filter((f) => /^[a-f0-9]{16}\.json$/.test(f)).map((f) => readJson(path.join(dir, f), null)).filter((t) => t?.version === 1 && Array.isArray(t.spans)); } catch { return []; }
}

/** Background work for one observed request. Joined by correlation only; never by matching names or times. */
export const traceFor = (traces, request) => (request?.correlation ? traces.find((t) => t.key === request.correlation) ?? null : null);

const plain = (v) => String(v ?? '').toLowerCase();
/**
 * Does a trace show that one of these endpoints handled the request? Sharing a trace ID only shows association.
 * Proof needs a span that names the handler, or a span of the same service with the same method and route that is
 * not an outgoing call. This is the single decision used by the graph, the inspector and briefs.
 */
export function provenEndpoint(index, trace, candidates, { normalize }) {
  if (!trace) return null;
  const proven = candidates.filter((id) => {
    const e = index.endpoints.find((x) => x.id === id);
    const p = index.packages.find((x) => x.id === e.package);
    const names = new Set([p?.name, p?.name?.split('/').pop(), p?.dir, p?.dir?.split('/').pop()].filter((x) => x && x !== '.').map(plain));
    return trace.spans.some((s) => {
      if (s.handler) return s.handler === `${e.path}#${e.handler}` || index.edges?.some((x) => x.kind === 'handledBy' && x.from === e.id && x.to === `symbol:${s.handler}`);
      if (s.kind && s.kind !== 'server') return false;
      const op = /^([A-Z]+)\s+(\/\S*)$/.exec(s.name);
      return !!op && names.has(plain(s.service)) && (e.method === 'ANY' || op[1] === e.method) && normalize(op[2]) === e.route;
    });
  });
  return proven.length === 1 ? proven[0] : null;
}
