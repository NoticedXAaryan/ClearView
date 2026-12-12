// Findings a reviewer has marked as expected. The finding itself is kept; only its place in the list changes.
// When the source changes, the decision is shown as due for another look.
import path from 'node:path';
import { readJson, writeJson } from '../util/common.mjs';

const file = (config) => path.join(config.review.dir, 'expected.json');
export function readExpected(config) {
  const saved = readJson(file(config), null);
  return saved?.version === 1 ? saved : { version: 1, findings: {} };
}

export function markExpected(config, { id, reason, scope = 'everywhere', by = null, remove = false, snapshot = null }) {
  if (!/^f_[a-f0-9]{6,20}$/.test(id ?? '')) throw new Error('Choose a finding from the list.');
  const saved = readExpected(config);
  if (remove) delete saved.findings[id];
  else {
    if (typeof reason !== 'string' || !reason.trim()) throw new Error('Say why this is expected.');
    saved.findings[id] = { reason: reason.trim().slice(0, 500), scope: String(scope).slice(0, 120), by: by ? String(by).slice(0, 80) : null, at: new Date().toISOString(), snapshot };
  }
  writeJson(file(config), saved);
  return saved;
}

const decisions = (config) => path.join(config.review.dir, 'state-reviews.json');
/** A person's view of the differences between two recordings. It never blocks anything. */
export function reviewStates(config, { from, to, decision, reason = '', by = null }) {
  if (![from, to].every((r) => /^[a-z0-9-]{1,80}$/i.test(r ?? ''))) throw new Error('Name the two recordings.');
  if (!['accepted', 'rejected', 'deferred'].includes(decision)) throw new Error('Choose accepted, rejected or deferred.');
  const saved = readJson(decisions(config), null);
  const list = saved?.version === 1 ? saved.reviews : [];
  const entry = { from, to, decision, reason: String(reason).trim().slice(0, 500), by: by ? String(by).slice(0, 80) : null, at: new Date().toISOString() };
  writeJson(decisions(config), { version: 1, reviews: [entry, ...list.filter((r) => r.from !== from || r.to !== to)].slice(0, 500) });
  return entry;
}
