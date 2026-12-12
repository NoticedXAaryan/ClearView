// A person's corrections to detected targets. They live with the review files, not in the cache, so a rescan or a
// deleted cache keeps them. A correction whose target disappeared is reported as orphaned instead of being reattached.
import path from 'node:path';
import { readJson, writeJson } from '../util/common.mjs';

const KINDS = ['web', 'api', 'library', 'cli', 'worker', 'mobile', 'desktop', 'program', 'ignore'];
const file = (ctx) => path.join(ctx.reviewDir, 'project.json');

export function readCorrections(ctx) {
  const saved = readJson(file(ctx), null);
  return saved?.version === 1 && saved.targets && typeof saved.targets === 'object' ? saved.targets : {};
}

export function correctTarget(ctx, index, id, { kind, url, note, remove = false }) {
  const saved = { ...readCorrections(ctx) };
  if (remove) { delete saved[id]; writeJson(file(ctx), { version: 1, targets: saved }); return null; }
  const target = index.targets.find((t) => t.id === id);
  if (!target) throw new Error('Choose a target ID from `clearview project summary`.');
  if (kind != null && !KINDS.includes(kind)) throw new Error(`Choose a kind: ${KINDS.join(', ')}.`);
  let address = null;
  if (url != null) {
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) throw new Error('Use an http or https address.');
    const parsed = new URL(url);
    if (parsed.username || parsed.password || parsed.search) throw new Error('Leave sign-in details and query values out of the address.');
    address = parsed.origin + parsed.pathname.replace(/\/$/, '');
  }
  saved[id] = { ...saved[id], ...(kind ? { kind } : {}), ...(address ? { url: address } : {}), ...(note ? { note: String(note).slice(0, 300) } : {}), detected: { kind: target.detected?.kind ?? target.kind, package: target.package }, at: new Date().toISOString() };
  writeJson(file(ctx), { version: 1, targets: saved });
  return saved[id];
}

export function applyCorrections(ctx, project) {
  const saved = readCorrections(ctx);
  const result = [];
  for (const [id, c] of Object.entries(saved).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const target = project.targets.find((t) => t.id === id);
    if (!target) {
      result.push({ id, status: 'orphaned', kind: c.kind ?? null, url: c.url ?? null });
      project.diagnostics.push({ kind: 'orphaned-correction', path: id.replace(/^target:|#.*$/g, ''), message: `Your correction for ${id} no longer matches a detected target. Review it or remove it.` });
      continue;
    }
    const changed = c.detected?.kind && c.detected.kind !== target.kind;
    result.push({ id, status: changed ? 'detection-changed' : 'applied', kind: c.kind ?? null, url: c.url ?? null });
    target.detected = { kind: target.kind };
    if (c.kind) target.kind = c.kind;
    if (c.url) target.url = c.url;
    target.corrected = { note: c.note ?? null, at: c.at };
  }
  return result;
}
