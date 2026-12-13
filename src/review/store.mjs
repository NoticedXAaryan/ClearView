// The review layer's storage: a JSON file that tools read and write, plus a Markdown twin that people and AI
// agents (Claude Code, Codex) can read in a pull request. Both live in the reviewed project's repo.
//
// comments.json
// { "version": 1, "comments": [ {
//     "id": "c_…", "screen": "business/today", "device": "desktop", "x": 0.42, "y": 0.18,   // pin, as fractions of the screenshot
//     "flow": null, "step": null,                                                         // or a flow id + step number
//     "text": "…", "author": "…", "status": "open" | "resolved", "createdAt": "…", "updatedAt": "…",
//     "links": ["https://…"], "attachments": ["attachments/c_…-1.png"],
//     "replies": [ { "author": "…", "text": "…", "at": "…" } ],
//     "context": { "url": "…", "shot": "shots/…png", "app": "Business", "name": "Today" } } ] }
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { readJson, shortId } from '../util/common.mjs';
import { ensureTask, tasksMarkdown } from '../agents/tasks.mjs';

export const reviewPaths = (dir) => ({
  dir,
  json: path.join(dir, 'comments.json'),
  md: path.join(dir, 'REVIEW.md'),
  tasks: path.join(dir, 'TASKS.md'),
  attachments: path.join(dir, 'attachments'),
});

/** Read notes. A damaged file reads as empty and is marked `unreadable`; it is never written over. */
export function loadReview(dir) {
  const file = reviewPaths(dir).json;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return { version: 1, comments: [] }; return { version: 1, comments: [], unreadable: true }; }
  try { const data = JSON.parse(text); if (Array.isArray(data?.comments)) return data; } catch { /* damaged */ }
  return { version: 1, comments: [], unreadable: true };
}

const backupFile = (dir, meta) => (meta.galleryRel ? path.resolve(dir, meta.galleryRel, 'review-backup.json') : null);
const refuse = (message, code, status = 409, extra = {}) => Object.assign(new Error(message), { code, status, ...extra });
const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; } };

/** Hold an exclusive lock while reading, changing and publishing. Covers every process that shares this folder. */
function withLock(dir, fn) {
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, '.comments.lock');
  const token = `${process.pid}:${Date.now()}:${Math.random()}`;
  const deadline = Date.now() + 10000;
  for (;;) {
    try { fs.writeFileSync(lock, token, { flag: 'wx' }); break; } catch (error) {
      if (!['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      // A writer that crashed leaves its lock behind. Remove it only when that process is gone.
      let held = null;
      try { held = fs.readFileSync(lock, 'utf8'); } catch { /* released in the meantime */ }
      const [pid, at] = (held ?? '').split(':').map(Number);
      if (held != null && ((pid && !alive(pid)) || (!pid && Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now()) > 5000) || (at && Date.now() - at > 60000))) {
        const stale = `${lock}.${process.pid}`;
        try { fs.renameSync(lock, stale); if (fs.readFileSync(stale, 'utf8') !== held) fs.renameSync(stale, lock); else fs.rmSync(stale, { force: true }); } catch { /* another process cleared it */ }
        continue;
      }
      if (Date.now() > deadline) throw refuse('Another process is saving notes. Try again in a moment.', 'BUSY', 423);
      wait(15 + Math.random() * 25);
    }
  }
  try { return fn(); } finally {
    // A contender reading the owner token can briefly prevent unlink on Windows.
    // Check ownership again on every retry so a successor's lock stays intact.
    for (let attempt = 0; ; attempt++) {
      try {
        if (fs.readFileSync(lock, 'utf8') === token) fs.unlinkSync(lock);
        break;
      } catch (error) {
        if (attempt >= 40 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) break;
        wait(10);
      }
    }
  }
}

function publish(file, text) {
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(temp, text);
    for (let attempt = 0; ; attempt++) {
      // Windows refuses a rename while another process has the target open for reading.
      try { fs.renameSync(temp, file); break; } catch (error) { if (attempt > 40 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error; wait(10); }
    }
  } finally { fs.rmSync(temp, { force: true }); }
}

/** REVIEW.md and TASKS.md are copies. If writing them fails, the saved notes still stand. */
function refreshDerived(dir, data, meta) {
  const p = reviewPaths(dir);
  try { publish(p.md, renderMarkdown(data, meta.manifest, meta)); publish(p.tasks, tasksMarkdown(data, meta)); } catch (error) { console.error(`Notes are saved. REVIEW.md or TASKS.md could not be updated (${error.code ?? error.message}). Run clearview review md to retry.`); }
}

/**
 * The only way to change notes: lock, read the latest file, change it, check it, publish it, release.
 * `fn` gets fresh data and may throw to leave the file untouched. Markdown is refreshed afterwards.
 */
export function changeReview(dir, meta, fn) {
  const { data, result } = withLock(dir, () => {
    const file = reviewPaths(dir).json;
    const current = loadReview(dir);
    if (current.unreadable) throw refuse('comments.json is damaged, so nothing was changed. Run clearview review recover to restore the last valid copy.', 'REVIEW_UNREADABLE', 409);
    const value = fn(current);
    const ids = new Set(current.comments.map((c) => c.id));
    if (ids.size !== current.comments.length || current.comments.some((c) => typeof c.id !== 'string')) throw new Error('The change was refused because it would duplicate a note.');
    current.comments.sort((a, b) => (a.screen ?? a.flow ?? a.target ?? '').localeCompare(b.screen ?? b.flow ?? b.target ?? '') || a.createdAt.localeCompare(b.createdAt));
    for (const c of current.comments) ensureTask(c, meta.roles);
    current.revision = (current.revision ?? 0) + 1;
    const text = JSON.stringify(current, null, 2) + '\n';
    publish(file, text);
    const backup = backupFile(dir, meta);
    if (backup) try { fs.mkdirSync(path.dirname(backup), { recursive: true }); publish(backup, text); } catch { /* the main file is saved */ }
    // Still inside the lock, so two writers cannot publish Markdown out of order.
    refreshDerived(dir, current, meta);
    return { data: current, result: value };
  });
  return result ?? data;
}

/** Replace all notes. Kept for callers that already hold complete data. */
export function saveReview(dir, data, meta = {}) {
  if (data.unreadable) throw refuse('comments.json is damaged, so nothing was changed.', 'REVIEW_UNREADABLE');
  return changeReview(dir, meta, (current) => { const { revision, ...rest } = data; for (const k of Object.keys(current)) if (k !== 'revision') delete current[k]; Object.assign(current, rest); return current; });
}

/** Restore the last valid local copy. The damaged file is kept beside it. */
export function recoverReview(dir, meta = {}) {
  const file = reviewPaths(dir).json;
  if (!loadReview(dir).unreadable) return { recovered: false, reason: 'comments.json is readable. Nothing was changed.' };
  const backup = backupFile(dir, meta);
  const saved = backup && readJson(backup, null);
  if (!Array.isArray(saved?.comments)) return { recovered: false, reason: 'No valid local copy was found. Restore comments.json from Git.' };
  return withLock(dir, () => {
    const kept = `comments.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    fs.copyFileSync(file, path.join(dir, kept));
    publish(file, JSON.stringify(saved, null, 2) + '\n');
    refreshDerived(dir, saved, meta);
    return { recovered: true, notes: saved.comments.length, kept };
  });
}

const clamp01 = (n) => Math.min(1, Math.max(0, Number(n) || 0));
const cleanLinks = (links) => (links ?? []).map(String).map((s) => s.trim()).filter((s) => /^https?:\/\//i.test(s)).slice(0, 20);

/** Where a note sits in a recording: the observation, the element and a place on its image to fall back on. */
function cleanAnchor(a) {
  if (!a || typeof a !== 'object' || !/^[a-z0-9-]{1,80}$/i.test(a.run ?? '') || !(Number(a.observation) >= 1)) return null;
  const text = (v, n) => String(v ?? '').slice(0, n);
  return { run: a.run, observation: Math.floor(Number(a.observation)), state: /^st_[a-f0-9]{6,20}$/.test(a.state ?? '') ? a.state : null, stateName: text(a.stateName, 80), ...(a.element && /^[\w:]{1,60}$/.test(a.element) ? { element: a.element, identity: ['key', 'name'].includes(a.identity) ? a.identity : 'instance', role: text(a.role, 30), name: text(a.name, 100) } : {}), ...(a.box ? { box: { x: clamp01(a.box.x), y: clamp01(a.box.y), w: clamp01(a.box.w), h: clamp01(a.box.h) } } : {}) };
}

export function validateComment(input) {
  const text = String(input.text ?? '').trim();
  if (!text) throw new Error('A comment needs text.');
  if (text.length > 10000) throw new Error('Comment text is too long (10,000 characters max).');
  if (!input.screen && !input.flow && !input.target) throw new Error('A comment needs a screen or a flow, or a place in the project.');
  return {
    screen: input.screen ? String(input.screen) : null,
    device: input.device ? String(input.device) : null,
    flow: input.flow ? String(input.flow) : null,
    step: input.step != null ? Number(input.step) : null,
    ...(input.target ? { target: String(input.target).slice(0, 300) } : {}),
    ...(Array.isArray(input.scope) && input.scope.length ? { scope: input.scope.map((x) => String(x).replaceAll('\\', '/').slice(0, 200)).filter((x) => !x.startsWith('/') && !x.includes('..')).slice(0, 20) } : {}),
    ...(cleanAnchor(input.anchor) ? { anchor: cleanAnchor(input.anchor) } : {}),
    ...(input.contract ? { contract: String(input.contract).slice(0, 300) } : {}),
    ...(input.blockedBy ? { blockedBy: String(input.blockedBy).slice(0, 40) } : {}),
    x: input.x != null ? clamp01(input.x) : null,
    y: input.y != null ? clamp01(input.y) : null,
    text,
    author: input.author ? String(input.author).slice(0, 80) : null,
    links: cleanLinks(input.links),
    severity: ['blocker', 'major', 'minor', 'idea'].includes(input.severity) ? input.severity : null,
    box: input.box && typeof input.box === 'object' ? { x: clamp01(input.box.x), y: clamp01(input.box.y), w: clamp01(input.box.w), h: clamp01(input.box.h) } : null,
    kind: ['fix', 'design', 'asset', 'motion', 'copy', 'idea'].includes(input.kind) ? input.kind : undefined,
    owner: input.owner ? String(input.owner).toLowerCase().slice(0, 30) : undefined,
    ...(input.asset && ['png', 'glb'].includes(input.asset.format) ? { asset: { format: input.asset.format, model: String(input.asset.model ?? '').slice(0, 80) } } : {}),
    ...(input.acceptance?.trim?.() ? { acceptance: input.acceptance.trim().slice(0, 2000) } : {}),
    ...(input.evidence?.message ? { evidence: {
      message: String(input.evidence.message).slice(0, 1500),
      capturedAt: String(input.evidence.capturedAt || '').slice(0, 40),
    } } : {}),
    context: input.context && typeof input.context === 'object' ? {
      url: input.context.url ?? null, shot: input.context.shot ?? null, app: input.context.app ?? null, name: input.context.name ?? null,
    } : null,
  };
}

export function saveSnapshot(sourceRoot, outputRoot, shot, screen) {
  if (!shot?.file) return null;
  const root = path.resolve(sourceRoot);
  const file = path.resolve(root, shot.file);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return null;
  const real = fs.realpathSync(file);
  if (!real.startsWith(fs.realpathSync(root) + path.sep) || !real.endsWith('.png')) return null;
  const bytes = fs.readFileSync(real);
  const hash = createHash('sha256').update(bytes).digest('hex');
  const baseline = `baselines/${hash}.png`;
  fs.mkdirSync(path.join(outputRoot, 'baselines'), { recursive: true });
  try { fs.writeFileSync(path.join(outputRoot, baseline), bytes, { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  const finalUrl = shot.finalUrl && URL.canParse(shot.finalUrl) ? new URL(shot.finalUrl) : null;
  return {
    file: baseline, capturedAt: shot.capturedAt ?? null,
    viewport: shot.viewport ?? null, auth: screen?.auth ?? null, mode: shot.mode ?? 'live',
    origin: finalUrl ? createHash('sha256').update(finalUrl.origin).digest('hex') : null,
    route: finalUrl ? createHash('sha256').update(finalUrl.pathname + finalUrl.search + finalUrl.hash).digest('hex') : null,
    overflowPx: shot.overflowChecked && Number.isFinite(shot.overflowPx) ? shot.overflowPx : null,
    visible: shot.visible ?? null, scale: shot.scale ?? null, scenario: shot.scenario ?? null, browser: shot.browser ?? null, checks: shot.checks ?? null,
    blocked: shot.issues?.some((issue) => ['navigation', 'auth'].includes(issue.kind)) ?? false,
  };
}

export function addComment(dir, input, meta = {}) {
  const now = new Date().toISOString();
  const comment = ensureTask({ id: shortId('c'), ...validateComment(input), status: 'open', createdAt: now, updatedAt: now, attachments: [], replies: [] }, meta.roles);
  const screen = meta.manifest?.screens?.find((s) => s.id === comment.screen);
  const shot = screen?.shots?.[comment.device];
  const gallery = meta.galleryRel && path.resolve(dir, meta.galleryRel);
  const baseline = gallery && saveSnapshot(gallery, gallery, shot, screen);
  if (baseline) comment.baseline = baseline;
  return changeReview(dir, meta, (data) => {
    if (comment.blockedBy && !data.comments.some((c) => c.id === comment.blockedBy)) throw new Error(`No task ${comment.blockedBy} to wait for.`);
    data.comments.push(comment);
    return comment;
  });
}

/** Actions, table columns and headings that were visible before and are gone now. */
export function lostContent(before, after) {
  if (!before || !after) return [];
  return [['actions', 'action'], ['columns', 'column'], ['headings', 'heading']].flatMap(([key, type]) => (before[key] ?? []).filter((name) => !(after[key] ?? []).includes(name)).map((name) => ({ type, name }))).slice(0, 30);
}

export const recordAttempt = (dir, id, candidate, source, expected, meta) => changeReview(dir, meta, (data) => {
  const task = data.comments.find((c) => c.id === id);
  if (task?.state !== 'review' || (task.attempts?.at(-1)?.id ?? null) !== expected) {
    throw Object.assign(new Error('The review has changed. Refresh this task and try again.'), { status: 409 });
  }
  if (!candidate?.file || candidate.blocked) throw new Error('Capture unavailable or sign-in failed. Check the app and retry.');
  const before = task.baseline;
  let comparison = 'Human review';
  if (!before?.route || !candidate.route) comparison = 'Original capture details unavailable';
  else if (before.route !== candidate.route || (source === 'recapture' && before.origin !== candidate.origin) || before.auth !== candidate.auth || before.mode !== candidate.mode) comparison = 'Page, sign-in profile or test mode differs';
  else if ((before.scenario ?? null) !== (candidate.scenario ?? null)) comparison = 'Sample state differs';
  else if (!before.viewport || before.viewport.width !== candidate.viewport?.width || before.viewport.height !== candidate.viewport?.height) comparison = 'Viewport differs';
  else if (!before.blocked && Number.isFinite(before.overflowPx) && Number.isFinite(candidate.overflowPx)) {
    comparison = `Page overflow: ${before.overflowPx}px → ${candidate.overflowPx}px`;
  }
  const lost = lostContent(before?.visible, candidate.visible);
  (task.attempts ??= []).push({
    id: shortId('check'), at: new Date().toISOString(), source, candidate, comparison, ...(lost.length ? { lost } : {}),
    request: task.text, acceptance: task.acceptance ?? null,
  });
  task.updatedAt = task.attempts.at(-1).at;
  return task;
});

export const updateComment = (dir, id, patch, meta = {}) => changeReview(dir, meta, (data) => {
  const c = data.comments.find((x) => x.id === id);
  if (!c) throw new Error(`No comment ${id}`);
  if (patch.expected != null && patch.expected !== c.updatedAt) throw refuse('This note changed while it was open. Refresh it and try again.', 'STALE');
  if (patch.attempt) {
    const attempt = c.attempts?.at(-1);
    if (c.state !== 'review' || attempt?.id !== patch.attempt || attempt.decision) {
      throw Object.assign(new Error('This check is no longer pending. Refresh the task before deciding.'), { status: 409 });
    }
    if (!['open', 'resolved'].includes(patch.status)) throw new Error('Choose a review decision.');
    const gallery = meta.galleryRel && path.resolve(dir, meta.galleryRel);
    if (!gallery || !fs.existsSync(path.join(gallery, attempt.candidate.file))) throw new Error('The checked image is unavailable. Check the fix again.');
    const baselinePresent = c.baseline?.file && fs.existsSync(path.join(gallery, c.baseline.file));
    if (patch.status === 'resolved' && (!baselinePresent || !attempt.comparison.startsWith('Page overflow:') || attempt.lost?.length) && !String(patch.reply ?? '').trim()) throw new Error('Describe how you manually checked the result.');
    if (attempt.request !== c.text || attempt.acceptance !== (c.acceptance ?? null)) throw new Error('The request has changed. Check the fix again.');
    attempt.decision = { result: patch.status === 'resolved' ? 'Accepted' : 'Changes requested', at: new Date().toISOString(), reason: String(patch.reply ?? '').slice(0, 2000) };
  }
  if (patch.status) {
    if (!['open', 'resolved'].includes(patch.status)) throw new Error('status must be open or resolved');
    c.status = patch.status;
  }
  if (patch.text != null) {
    const text = validateComment({ ...c, text: patch.text }).text;
    const acceptance = typeof patch.acceptance === 'string' ? patch.acceptance.trim().slice(0, 2000) : c.acceptance;
    if (text !== c.text || (acceptance || '') !== (c.acceptance || '')) {
      c.text = text;
      if (acceptance) c.acceptance = acceptance;
      else delete c.acceptance;
      if (c.state === 'review' || c.state === 'done') { c.state = 'todo'; c.status = 'open'; delete c.claim; delete c.claimedBy; }
      c.log ??= [];
      c.log.push({ by: patch.author ?? 'reviewer', at: new Date().toISOString(), text: 'updated the request' });
    }
  }
  if (patch.links) c.links = cleanLinks(patch.links);
  if (patch.x != null) c.x = clamp01(patch.x);
  if (patch.y != null) c.y = clamp01(patch.y);
  if (patch.kind) c.kind = validateComment({ ...c, kind: patch.kind }).kind ?? c.kind;
  if (patch.owner) c.owner = String(patch.owner).toLowerCase().slice(0, 30);
  if (patch.status === 'resolved') { c.state = 'done'; delete c.claim; }
  if (patch.status === 'open' && ['done', 'review'].includes(c.state)) { c.state = 'todo'; delete c.generatedAsset; delete c.claim; delete c.claimedBy; }
  if (patch.reply) (c.replies ??= []).push({ author: patch.author ?? null, text: String(patch.reply).slice(0, 10000), at: new Date().toISOString() });
  c.updatedAt = new Date().toISOString();
  return c;
});

export function deleteComment(dir, id, meta = {}) {
  const removed = changeReview(dir, meta, (data) => {
    const c = data.comments.find((x) => x.id === id);
    if (!c) throw new Error(`No comment ${id}`);
    data.comments = data.comments.filter((x) => x.id !== id);
    return c;
  });
  for (const a of removed.attachments ?? []) fs.rmSync(path.join(dir, a), { force: true });
  return removed;
}

const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

/** Store an image attachment (raw bytes) for a comment. Only common image types; size-capped. */
export function addAttachment(dir, id, bytes, contentType, meta = {}) {
  const ext = IMAGE_TYPES[String(contentType).split(';')[0].trim().toLowerCase()];
  if (!ext) throw new Error('Attachments must be PNG, JPEG, WebP or GIF images.');
  if (bytes.length > MAX_ATTACHMENT_BYTES) throw new Error('Attachment is larger than 8 MB.');
  return changeReview(dir, meta, (data) => {
    const c = data.comments.find((x) => x.id === id);
    if (!c) throw new Error(`No comment ${id}`);
    const rel = `attachments/${id}-${(c.attachments?.length ?? 0) + 1}.${ext}`;
    fs.mkdirSync(path.join(dir, 'attachments'), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), bytes);
    c.attachments = [...(c.attachments ?? []), rel];
    c.updatedAt = new Date().toISOString();
    return c;
  });
}

/** Merge comments exported from a browser (localStorage fallback) into the file. New ids only. */
export const importComments = (dir, incoming, meta = {}) => changeReview(dir, meta, (data) => {
  const known = new Set(data.comments.map((c) => c.id));
  let added = 0;
  for (const c of incoming.comments ?? incoming) {
    if (known.has(c.id)) continue;
    const clean = validateComment(c);
    data.comments.push({ id: c.id ?? shortId('c'), ...clean, status: c.status === 'resolved' ? 'resolved' : 'open', createdAt: c.createdAt ?? new Date().toISOString(), updatedAt: new Date().toISOString(), attachments: [], replies: Array.isArray(c.replies) ? c.replies : [] });
    added++;
  }
  return added;
});

function where(c, manifest) {
  if (c.flow) {
    const flow = manifest?.flows?.find((f) => f.id === c.flow);
    const step = flow?.steps?.find((s) => s.n === c.step);
    return { title: `Flow · ${flow?.name ?? c.flow}${step ? ` · step ${step.n} ${step.name}` : ''}`, shot: step?.file ?? c.context?.shot, url: step?.url ?? c.context?.url };
  }
  if (c.target && !c.screen) return { title: `Project · ${c.target.replace(/^\w+:/, '')}`, shot: null, url: null };
  const screen = manifest?.screens?.find((s) => s.id === c.screen);
  return {
    title: `${screen?.app ?? c.context?.app ?? c.screen?.split('/')[0]} · ${screen?.name ?? c.context?.name ?? c.screen}`,
    shot: screen?.shots?.[c.device]?.file ?? c.context?.shot,
    url: screen?.url ?? c.context?.url,
  };
}

/** Markdown twin of comments.json, grouped by screen; written for both people and coding agents. */
export function renderMarkdown(data, manifest, { galleryRel = '../.clearview' } = {}) {
  galleryRel = galleryRel.replace(/\/$/, '');
  const open = data.comments.filter((c) => c.status !== 'resolved');
  const lines = [
    '# UI review',
    '',
    `<!-- Generated by clearview from comments.json. Edit comments in the gallery or with \`clearview review\`; hand edits here are overwritten. -->`,
    '',
    `${open.length} open, ${data.comments.length - open.length} resolved. Pins are given as x/y percentages of the screenshot (0,0 = top left).`,
    '',
    'For agents: each note is also a task with an owner (see TASKS.md). Get a full brief with `clearview tasks next --agent <codex|claude>`,',
    'and hand it back with `clearview tasks done <id> --agent <name> --note "what changed"`.',
    '',
  ];
  const groups = new Map();
  for (const c of data.comments) {
    const w = where(c, manifest);
    const key = w.title;
    if (!groups.has(key)) groups.set(key, { w, items: [] });
    groups.get(key).items.push(c);
  }
  for (const [title, { w, items }] of groups) {
    lines.push(`## ${title}`, '');
    if (w.url) lines.push(`Live: ${w.url}  `);
    if (w.shot) lines.push(`Screenshot: \`${galleryRel}/${w.shot}\``);
    lines.push('');
    for (const c of items) {
      const pin = c.box ? ` · area ${Math.round(c.box.x * 100)}–${Math.round((c.box.x + c.box.w) * 100)}% × ${Math.round(c.box.y * 100)}–${Math.round((c.box.y + c.box.h) * 100)}%` : c.x != null ? ` · pin ${Math.round(c.x * 100)}% × ${Math.round(c.y * 100)}%` : '';
      const meta = [c.kind, c.owner && `→ ${c.owner}`, c.state, c.device, c.author, c.createdAt?.slice(0, 10)].filter(Boolean).join(' · ');
      lines.push(`- [${c.status === 'resolved' ? 'x' : ' '}] **${c.id}**${pin} — ${meta}`);
      for (const l of c.text.split('\n')) lines.push(`  > ${l}`);
      for (const link of c.links ?? []) lines.push(`  - Reference: <${link}>`);
      for (const a of c.attachments ?? []) lines.push(`  - Attachment: ![${a}](${a})`);
      for (const r of c.replies ?? []) lines.push(`  - Reply${r.author ? ` (${r.author})` : ''}, ${r.at?.slice(0, 10)}: ${r.text.replace(/\n/g, ' ')}`);
    }
    lines.push('');
  }
  if (!data.comments.length) lines.push('_No comments yet. Open the gallery with `clearview serve`, press C and click a screen to pin one._', '');
  return lines.join('\n');
}
