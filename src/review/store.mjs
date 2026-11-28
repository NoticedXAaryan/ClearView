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
import { readJson, writeJson, writeText, shortId } from '../util/common.mjs';
import { ensureTask, tasksMarkdown } from '../agents/tasks.mjs';

export const reviewPaths = (dir) => ({
  dir,
  json: path.join(dir, 'comments.json'),
  md: path.join(dir, 'REVIEW.md'),
  tasks: path.join(dir, 'TASKS.md'),
  attachments: path.join(dir, 'attachments'),
});

export function loadReview(dir) {
  const data = readJson(reviewPaths(dir).json, null);
  return data && Array.isArray(data.comments) ? data : { version: 1, comments: [] };
}

export function saveReview(dir, data, meta = {}) {
  const p = reviewPaths(dir);
  data.comments.sort((a, b) => (a.screen ?? a.flow ?? '').localeCompare(b.screen ?? b.flow ?? '') || a.createdAt.localeCompare(b.createdAt));
  writeJson(p.json, data);
  for (const c of data.comments) ensureTask(c, meta.roles);
  writeText(p.md, renderMarkdown(data, meta.manifest, meta));
  writeText(p.tasks, tasksMarkdown(data, meta));
  return data;
}

const clamp01 = (n) => Math.min(1, Math.max(0, Number(n) || 0));
const cleanLinks = (links) => (links ?? []).map(String).map((s) => s.trim()).filter((s) => /^https?:\/\//i.test(s)).slice(0, 20);

export function validateComment(input) {
  const text = String(input.text ?? '').trim();
  if (!text) throw new Error('A comment needs text.');
  if (text.length > 10000) throw new Error('Comment text is too long (10,000 characters max).');
  if (!input.screen && !input.flow) throw new Error('A comment needs a screen or a flow.');
  return {
    screen: input.screen ? String(input.screen) : null,
    device: input.device ? String(input.device) : null,
    flow: input.flow ? String(input.flow) : null,
    step: input.step != null ? Number(input.step) : null,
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

export function saveSnapshot(sourceRoot, outputRoot, shot) {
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
  return { file: baseline, capturedAt: shot.capturedAt ?? null };
}

export function addComment(dir, input, meta = {}) {
  const data = loadReview(dir);
  const now = new Date().toISOString();
  const comment = ensureTask({ id: shortId('c'), ...validateComment(input), status: 'open', createdAt: now, updatedAt: now, attachments: [], replies: [] }, meta.roles);
  const shot = meta.manifest?.screens?.find((s) => s.id === comment.screen)?.shots?.[comment.device];
  const gallery = meta.galleryRel && path.resolve(dir, meta.galleryRel);
  const baseline = gallery && saveSnapshot(gallery, gallery, shot);
  if (baseline) comment.baseline = baseline;
  data.comments.push(comment);
  saveReview(dir, data, meta);
  return comment;
}

export function updateComment(dir, id, patch, meta = {}) {
  const data = loadReview(dir);
  const c = data.comments.find((x) => x.id === id);
  if (!c) throw new Error(`No comment ${id}`);
  if (patch.status) {
    if (!['open', 'resolved'].includes(patch.status)) throw new Error('status must be open or resolved');
    c.status = patch.status;
  }
  if (patch.text != null) c.text = validateComment({ ...c, text: patch.text }).text;
  if (patch.links) c.links = cleanLinks(patch.links);
  if (patch.x != null) c.x = clamp01(patch.x);
  if (patch.y != null) c.y = clamp01(patch.y);
  if (patch.kind) c.kind = validateComment({ ...c, kind: patch.kind }).kind ?? c.kind;
  if (patch.owner) c.owner = String(patch.owner).toLowerCase().slice(0, 30);
  if (patch.status === 'resolved') c.state = 'done';
  if (patch.status === 'open' && ['done', 'review'].includes(c.state)) { c.state = 'todo'; delete c.generatedAsset; }
  if (patch.reply) c.replies.push({ author: patch.author ?? null, text: String(patch.reply).slice(0, 10000), at: new Date().toISOString() });
  c.updatedAt = new Date().toISOString();
  saveReview(dir, data, meta);
  return c;
}

export function deleteComment(dir, id, meta = {}) {
  const data = loadReview(dir);
  const c = data.comments.find((x) => x.id === id);
  if (!c) throw new Error(`No comment ${id}`);
  data.comments = data.comments.filter((x) => x.id !== id);
  for (const a of c.attachments ?? []) fs.rmSync(path.join(dir, a), { force: true });
  saveReview(dir, data, meta);
  return c;
}

const IMAGE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;

/** Store an image attachment (raw bytes) for a comment. Only common image types; size-capped. */
export function addAttachment(dir, id, bytes, contentType, meta = {}) {
  const ext = IMAGE_TYPES[String(contentType).split(';')[0].trim().toLowerCase()];
  if (!ext) throw new Error('Attachments must be PNG, JPEG, WebP or GIF images.');
  if (bytes.length > MAX_ATTACHMENT_BYTES) throw new Error('Attachment is larger than 8 MB.');
  const data = loadReview(dir);
  const c = data.comments.find((x) => x.id === id);
  if (!c) throw new Error(`No comment ${id}`);
  const rel = `attachments/${id}-${(c.attachments?.length ?? 0) + 1}.${ext}`;
  fs.mkdirSync(path.join(dir, 'attachments'), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), bytes);
  c.attachments = [...(c.attachments ?? []), rel];
  c.updatedAt = new Date().toISOString();
  saveReview(dir, data, meta);
  return c;
}

/** Merge comments exported from a browser (localStorage fallback) into the file. New ids only. */
export function importComments(dir, incoming, meta = {}) {
  const data = loadReview(dir);
  const known = new Set(data.comments.map((c) => c.id));
  let added = 0;
  for (const c of incoming.comments ?? incoming) {
    if (known.has(c.id)) continue;
    const clean = validateComment(c);
    data.comments.push({ id: c.id ?? shortId('c'), ...clean, status: c.status === 'resolved' ? 'resolved' : 'open', createdAt: c.createdAt ?? new Date().toISOString(), updatedAt: new Date().toISOString(), attachments: [], replies: Array.isArray(c.replies) ? c.replies : [] });
    added++;
  }
  saveReview(dir, data, meta);
  return added;
}

function where(c, manifest) {
  if (c.flow) {
    const flow = manifest?.flows?.find((f) => f.id === c.flow);
    const step = flow?.steps?.find((s) => s.n === c.step);
    return { title: `Flow · ${flow?.name ?? c.flow}${step ? ` · step ${step.n} ${step.name}` : ''}`, shot: step?.file ?? c.context?.shot, url: step?.url ?? c.context?.url };
  }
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
