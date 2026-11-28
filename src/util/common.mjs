// Small helpers shared by every module. No dependencies.
import fs from 'node:fs';
import path from 'node:path';

export const slug = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'screen';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const toPosix = (p) => p.split(path.sep).join('/');
export const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** JSON that is safe to inline inside a <script> element. */
const LS = new RegExp(String.fromCharCode(0x2028), 'g'), PS = new RegExp(String.fromCharCode(0x2029), 'g');
const BS = String.fromCharCode(92); // backslash, spelled out to keep this file plain ASCII
export const inlineJson = (value) => JSON.stringify(value).replace(/</g, BS + 'u003c').replace(LS, BS + 'u2028').replace(PS, BS + 'u2029');

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
}
export function writeText(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

const IGNORED_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'out', '.turbo', '.vercel', 'coverage', '.clearview', '.cache', 'target', '.venv', 'vendor', '.builds', '.tmp', 'archive']);

/**
 * Walk a directory tree and return files (relative POSIX paths) that pass `filter`.
 * Skips dependency and build folders; never follows symlinks.
 */
export function walk(root, filter = () => true, { maxFiles = 50000, ignore = [] } = {}) {
  const out = [];
  const extra = new Set(ignore);
  const stack = [''];
  while (stack.length && out.length < maxFiles) {
    const rel = stack.pop();
    let entries;
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || extra.has(entry.name) || extra.has(childRel)) continue;
        stack.push(childRel);
      } else if (filter(childRel, entry.name)) out.push(childRel);
    }
  }
  return out.sort();
}

/** Minimal glob → RegExp (supports **, *, ?, {a,b}). Matching is on POSIX paths. */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') { re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += glob[i + 2] === '/' ? 2 : 1; } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else if (c === '{') { const end = glob.indexOf('}', i); re += '(?:' + glob.slice(i + 1, end).split(',').map((p) => p.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|') + ')'; i = end; }
    else re += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}
export const matchesAny = (file, globs = []) => globs.some((g) => globToRegExp(g).test(file));

export function relativeTo(root, file) { return toPosix(path.relative(root, file)); }

/** Find a short, stable id for a comment or attachment. */
export function shortId(prefix = 'c') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function log(...args) { if (!process.env.CLEARVIEW_QUIET) console.log(...args); }
