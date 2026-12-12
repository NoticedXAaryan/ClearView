// Read a project's own guides locally and check them against the current index.
// Markdown becomes a small block structure that the gallery renders with text nodes. Raw HTML, scripts, remote images
// and unsafe links are never passed on. Private, hidden, ignored and generated files are not listed at all.
import path from 'node:path';
import { readProjectFile } from './inventory.mjs';
import { normalizeRoute, pathFit } from './graph.mjs';
import { dirOf, joinDir } from './packages.mjs';
import { matchesAny } from '../util/common.mjs';

const PRIVATE = /(^|\/)(\.[^/]+|private|local-only|drafts?|confidential)(\/|$)/i;
const LIMIT = 512 * 1024;
export const slugHeading = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');

/** Guides that may be shown. Everything else is left out without being counted. */
export function listDocs(index, options = {}) {
  return index.files.filter((f) => f.category === 'docs' && /\.(md|mdx)$/i.test(f.path) && !PRIVATE.test(f.path) && !(options.exclude?.length && matchesAny(f.path, options.exclude))
    && (options.include?.length ? matchesAny(f.path, options.include) : /(^|\/)(readme|contributing|troubleshooting|testing|development|architecture|changelog|security|faq)[^/]*$/i.test(f.path) || /(^|\/)(docs?|documentation|guides?|adr|decisions)\//i.test(f.path))
    && !/(^|\/)(test|tests|fixtures|__fixtures__)\//.test(f.path));
}
const topicOf = (rel) => /troubleshoot|faq|failure|debug|incident|runbook/i.test(rel) ? 'failures' : /changelog|release|history|worklog/i.test(rel) ? 'changes' : /readme|getting-started|setup|install|contributing|development|quick/i.test(rel) ? 'running' : 'features';

function inline(text, context) {
  const out = [];
  const push = (value) => { if (!value) return; const last = out.at(-1); if (last?.t === 'text') last.v += value; else out.push({ t: 'text', v: value }); };
  const re = /(`+)([\s\S]+?)\1|!\[([^\]]*)\]\(([^)\s]*)[^)]*\)|\[((?:[^[\]]|\[[^\]]*\])+)\]\(\s*<?([^)\s>]+)>?[^)]*\)|\*\*([\s\S]+?)\*\*|(?<![\w*])\*([^*\s][^*]*)\*|(?<!\w)_([^_\s][^_]*)_(?!\w)|<(https?:\/\/[^>\s]+)>|<\/?[a-zA-Z][^>]*>|<!--[\s\S]*?-->/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    push(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[2] != null) out.push({ t: 'code', v: m[2].trim() });
    else if (m[4] != null) { if (m[3]) out.push({ t: 'image', v: m[3] }); } else if (m[6] != null) out.push({ t: 'link', c: inline(m[5], context), ...context.link(m[6]) });
    else if (m[7] != null) out.push({ t: 'strong', c: inline(m[7], context) });
    else if (m[8] != null || m[9] != null) out.push({ t: 'em', c: inline(m[8] ?? m[9], context) });
    else if (m[10]) out.push({ t: 'link', c: [{ t: 'text', v: m[10] }], ...context.link(m[10]) });
  }
  push(text.slice(last).replace(/\\([\\`*_{}[\]()#+.!|-])/g, '$1'));
  return out;
}

/** Parse constrained Markdown into blocks. Unsupported syntax stays readable as plain text. */
export function parseMarkdown(text, context = { link: () => ({ kind: 'none' }) }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks = [];
  const used = new Map();
  let i = 0;
  if (lines[0] === '---') { const end = lines.indexOf('---', 1); if (end > 0) i = end + 1; }
  const starts = (line) => /^\s*(#{1,6}\s|```|~~~|>|[-*+]\s|\d+[.)]\s)|^\s*\|.*\|\s*$|^\s*([-*_])(\s*\2){2,}\s*$/.test(line);
  while (i < lines.length) {
    const line = lines[i], at = i + 1;
    let m;
    if (!line.trim()) { i++; continue; }
    if ((m = /^\s*<!--/.exec(line))) { while (i < lines.length && !lines[i].includes('-->')) i++; i++; continue; }
    if ((m = /^\s*(```+|~~~+)\s*([\w+-]*)/.exec(line))) {
      const body = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(m[1]); i++) body.push(lines[i]);
      i++;
      blocks.push({ t: 'code', lang: m[2] || null, v: body.join('\n'), line: at });
    } else if ((m = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line))) {
      const c = inline(m[2], context);
      const plain = plainText(c);
      const root = slugHeading(plain), n = used.get(root) ?? 0;
      used.set(root, n + 1);
      blocks.push({ t: 'heading', level: m[1].length, c, text: plain, slug: n ? `${root}-${n}` : root, line: at });
      i++;
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { blocks.push({ t: 'rule', line: at }); i++; } else if (/^\s*>/.test(line)) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ''));
      blocks.push({ t: 'quote', c: inline(body.join(' '), context), line: at });
    } else if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] ?? '')) {
      const cells = (row) => row.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => inline(c.trim().replace(/\\\|/g, '|'), context));
      const head = cells(line), rows = [];
      for (i += 2; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++) rows.push(cells(lines[i]));
      blocks.push({ t: 'table', head, rows, line: at });
    } else if ((m = /^(\s*)([-*+]|\d+[.)])\s+/.exec(line))) {
      const ordered = /\d/.test(m[2]), items = [];
      while (i < lines.length) {
        const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (item) items.push({ depth: Math.min(4, Math.floor(item[1].length / 2)), text: item[2] });
        else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length && !/^\s*```/.test(lines[i])) items.at(-1).text += ' ' + lines[i].trim();
        else break;
        i++;
      }
      blocks.push({ t: 'list', ordered, items: items.map((x) => ({ depth: x.depth, c: inline(x.text, context) })), line: at });
    } else {
      const body = [line.trim()];
      for (i++; i < lines.length && lines[i].trim() && !starts(lines[i]); i++) body.push(lines[i].trim());
      const c = inline(body.join(' '), context);
      if (plainText(c).trim()) blocks.push({ t: 'p', c, line: at });
    }
  }
  return blocks;
}
export const plainText = (nodes) => nodes.map((n) => n.v ?? plainText(n.c ?? [])).join('');
const walkInline = function* (nodes) { for (const n of nodes ?? []) { yield n; yield* walkInline(n.c); } };
const inlineOf = (b) => b.t === 'list' ? b.items.flatMap((x) => x.c) : b.t === 'table' ? [...b.head, ...b.rows.flat()].flat() : b.c ?? [];

function linkTarget(from, href, allowed, fileSet) {
  if (/^https?:\/\//i.test(href) && URL.canParse(href)) return { kind: 'external', href: new URL(href).href };
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(href)) return { kind: 'blocked' };
  const [raw, anchor] = href.split('#');
  let target;
  try { target = decodeURIComponent(raw.split('?')[0]); } catch { return { kind: 'blocked' }; }
  const rel = !target ? from : target.startsWith('/') ? target.slice(1) : joinDir(dirOf(from), target);
  if (rel.startsWith('..')) return { kind: 'outside' };
  const clean = rel.replace(/\/$/, '');
  if (allowed.has(clean)) return { kind: 'doc', doc: clean, ...(anchor ? { anchor } : {}) };
  if (fileSet.has(clean)) return { kind: 'file', path: clean };
  if ([...fileSet].some((f) => f.startsWith(clean + '/'))) return { kind: 'folder', path: clean };
  return { kind: 'missing', path: clean };
}

/** Read one listed guide. Anything not on the list is refused with the same message, so its existence is not revealed. */
export function readDoc(root, index, rel, options) {
  const docs = listDocs(index, options);
  const allowed = new Set(docs.map((d) => d.path));
  if (!allowed.has(rel)) {
    const near = docs.filter((d) => path.posix.basename(d.path) === path.posix.basename(String(rel))).map((d) => d.path);
    return { error: { code: 'not-found', message: 'This guide is not available.', replacements: near.slice(0, 5) } };
  }
  const text = readProjectFile(root, rel, LIMIT);
  if (text == null) return { error: { code: 'unreadable', message: 'This guide could not be read. Scan the project again.' } };
  const fileSet = new Set(index.files.filter((f) => f.reason !== 'sensitive').map((f) => f.path));
  const blocks = parseMarkdown(text, { link: (href) => linkTarget(rel, href, allowed, fileSet) });
  const title = blocks.find((b) => b.t === 'heading')?.text ?? rel;
  return { path: rel, title, topic: topicOf(rel), headings: blocks.filter((b) => b.t === 'heading').map(({ text: name, slug, level, line }) => ({ text: name, slug, level, line })), blocks };
}

/** List guides with headings and stale instructions. `before` is an older index, used to recognise removed routes. */
export function checkDocs(root, index, options = {}, before = null) {
  const docs = listDocs(index, options);
  const fileSet = new Set(index.files.map((f) => f.path));
  const byName = new Map();
  for (const f of index.files) { const n = path.posix.basename(f.path); byName.set(n, [...(byName.get(n) ?? []), f.path]); }
  const known = [...index.routes.map((r) => r.route), ...index.endpoints.map((e) => e.route)];
  const was = before ? [...before.routes.map((r) => r.route), ...before.endpoints.map((e) => e.route)] : [];
  const scripts = new Set(index.packages.flatMap((p) => p.scripts));
  const pages = new Map(docs.map((d) => [d.path, readDoc(root, index, d.path, options)]));
  const list = [];
  for (const [rel, page] of pages) {
    if (page.error) { list.push({ path: rel, title: rel, topic: topicOf(rel), headings: [], warnings: [{ kind: 'unreadable', line: 1, message: page.error.message }], links: [] }); continue; }
    const warnings = [], links = new Set();
    const warn = (line, kind, message, replacement) => { if (!warnings.some((w) => w.message === message)) warnings.push({ kind, line, message, ...(replacement ? { replacement } : {}) }); };
    for (const b of page.blocks) {
      const nodes = [...walkInline(inlineOf(b))];
      for (const n of nodes) {
        if (n.t === 'link' && n.kind === 'missing') { const alt = byName.get(path.posix.basename(n.path)) ?? []; warn(b.line, 'broken-link', `The link to ${n.path} no longer works.`, alt.length === 1 ? alt[0] : null); }
        if (n.t === 'link' && n.kind === 'doc' && n.anchor) { const target = pages.get(n.doc); if (target && !target.error && !target.headings.some((h) => h.slug === n.anchor.toLowerCase())) warn(b.line, 'broken-anchor', `${n.doc} has no section called "${n.anchor.slice(0, 80)}".`); }
        if (n.t === 'link' && ['file', 'folder'].includes(n.kind)) links.add(n.path);
      }
      const codes = [...nodes.filter((n) => n.t === 'code').map((n) => n.v), ...(b.t === 'code' && /^(sh|bash|shell|powershell|console|)$/.test(b.lang ?? '') ? b.v.split('\n').map((x) => x.replace(/^\s*[$>]\s+/, '').trim()) : [])];
      for (const code of codes) {
        const file = code.replace(/:\d+$/, '').replace(/^\.\//, '');
        if (/^[\w@.-]+(\/[\w@.[\]()-]+)+\.\w{1,5}$/.test(file)) {
          const options2 = [file, joinDir(dirOf(rel), file)];
          const hit = options2.find((p) => fileSet.has(p)) ?? (byName.get(path.posix.basename(file)) ?? []).find((p) => p.endsWith('/' + file));
          if (hit) links.add(hit);
          else { const alt = byName.get(path.posix.basename(file)) ?? []; if (alt.length) warn(b.line, 'moved-file', `${file} is not where this page says.`, alt.length === 1 ? alt[0] : null); else if (before?.files.some((f) => f.path === file)) warn(b.line, 'removed-file', `${file} was removed.`); }
        }
        const route = /^(?:(?:GET|POST|PUT|PATCH|DELETE)\s+)?(\/[\w/:.[\]{}-]*)$/.exec(code)?.[1];
        if (route && route.length > 1 && !/\.\w{2,4}$/.test(route)) {
          const wanted = normalizeRoute(route);
          const hit = known.find((r) => r === wanted || pathFit(wanted, r));
          if (hit) links.add(hit);
          else if (was.some((r) => r === wanted || pathFit(wanted, r))) { const near = known.filter((r) => r.split('/').length === wanted.split('/').length); warn(b.line, 'removed-route', `The route ${route} is no longer in the source.`, near.length === 1 ? near[0] : null); }
        }
        const command = /^(?:pnpm|npm|yarn|bun)\s+(?:--filter\s+\S+\s+|-r\s+)*run\s+([\w:.-]+)/.exec(code)?.[1];
        if (command && scripts.size && !scripts.has(command)) warn(b.line, 'removed-command', `No package has a script called "${command}".`);
      }
    }
    list.push({ path: rel, title: page.title, topic: page.topic, headings: page.headings.map(({ text, slug, level }) => ({ text, slug, level })).slice(0, 60), warnings, links: [...links].slice(0, 40) });
  }
  const order = { running: 0, features: 1, failures: 2, changes: 3 };
  return { snapshot: index.snapshot, scannedAt: index.scannedAt, docs: list.sort((a, b) => order[a.topic] - order[b.topic] || a.path.split('/').length - b.path.split('/').length || (a.path < b.path ? -1 : 1)) };
}

/** Search titles, headings and text of listed guides. Returns the section, never file contents beyond a short extract. */
export function searchDocs(root, index, query, options, limit = 10) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  const hits = [];
  for (const d of listDocs(index, options)) {
    const page = readDoc(root, index, d.path, options);
    if (page.error) continue;
    let heading = null;
    for (const b of page.blocks) {
      if (b.t === 'heading') heading = b;
      const text = b.t === 'code' ? b.v : plainText(inlineOf(b));
      const lower = text.toLowerCase();
      if (!words.every((w) => lower.includes(w) || heading?.text.toLowerCase().includes(w))) continue;
      const i = Math.max(0, lower.indexOf(words[0]) - 40);
      hits.push({ path: d.path, title: page.title, section: heading?.text ?? null, slug: heading?.slug ?? null, line: b.line, extract: text.slice(i, i + 140).replace(/\s+/g, ' ').trim(), score: (b.t === 'heading' ? 10 : 0) + (b.level === 1 ? 5 : 0) });
      if (b.t !== 'heading') break;
    }
  }
  return hits.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : 1)).slice(0, limit).map(({ score, ...x }) => x);
}

/** A reviewable patch for warnings that have exactly one replacement. Nothing is written. */
export function suggestPatch(root, index, rel, options, before) {
  const doc = checkDocs(root, index, options, before).docs.find((d) => d.path === rel);
  if (!doc) return null;
  const lines = (readProjectFile(root, rel, LIMIT) ?? '').split('\n');
  const edits = [];
  for (const w of doc.warnings.filter((x) => x.replacement)) {
    const old = /(?:link to |^|route )([^\s]+?)(?: no longer| is not where| is no longer)/.exec(w.message)?.[1];
    if (!old) continue;
    for (let i = w.line - 1; i < Math.min(lines.length, w.line + 40); i++) {
      const relative = path.posix.relative(dirOf(rel), old), next = w.kind === 'broken-link' ? path.posix.relative(dirOf(rel), w.replacement) : w.replacement;
      const found = [old, relative, './' + relative].find((x) => x && lines[i].includes(x));
      if (found) { edits.push({ line: i + 1, from: lines[i], to: lines[i].replace(found, next) }); break; }
    }
  }
  return edits.length ? [`--- a/${rel}`, `+++ b/${rel}`, ...edits.flatMap((e) => [`@@ -${e.line} +${e.line} @@`, '-' + e.from.replace(/\r$/, ''), '+' + e.to.replace(/\r$/, '')])].join('\n') + '\n' : null;
}
