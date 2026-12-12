// One account of every file in a project. Nothing is executed and sensitive files are never opened.
// Every enumerated file gets exactly one outcome; pruned folders are counted as boundaries, not as files.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const PARSE_LIMIT = 1024 * 1024;
const PRUNED = new Map([
  ...['node_modules', '.pnpm-store', 'bower_components', 'vendor', '.venv', 'venv', '__pycache__'].map((n) => [n, 'dependencies']),
  ...['.git', '.hg', '.svn'].map((n) => [n, 'version-control']),
  ...['.next', '.nuxt', '.output', '.svelte-kit', '.turbo', '.vercel', '.cache', 'dist', 'build', 'out', 'target', 'coverage', '.builds', '.tmp', 'storybook-static', 'test-results', 'playwright-report'].map((n) => [n, 'generated']),
]);
// Names only: these files are listed but never read, hashed or previewed.
const SENSITIVE = /^(\.env(\..+)?|\.npmrc|\.netrc|\.pypirc|\.htpasswd|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|credentials(\..+)?|.*\.(pem|key|p12|pfx|jks|keystore|kdbx)|(.*[._-])?secrets?\.(json|ya?ml|toml|env|txt|ini))$/i;
const SAFE_ENV = /^\.env(\..+)?\.(example|sample|template|dist)$/i;
export const isSensitive = (name) => SENSITIVE.test(name) && !SAFE_ENV.test(name);

const LANGUAGES = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  vue: 'vue', svelte: 'svelte', astro: 'astro', py: 'python', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', kts: 'kotlin', cs: 'csharp', fs: 'fsharp',
  php: 'php', rb: 'ruby', swift: 'swift', dart: 'dart', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', sh: 'shell', ps1: 'powershell', sql: 'sql',
  css: 'css', scss: 'scss', sass: 'sass', less: 'less', html: 'html', graphql: 'graphql', gql: 'graphql', proto: 'protobuf', prisma: 'prisma',
};
const ASSET = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'mp3', 'mp4', 'webm', 'wav', 'ogg', 'mov', 'glb', 'gltf', 'pdf']);
const BINARY = new Set(['zip', 'gz', 'tgz', 'tar', '7z', 'rar', 'exe', 'dll', 'so', 'dylib', 'wasm', 'class', 'jar', 'node', 'bin', 'db', 'sqlite', 'sqlite3', 'pyc', 'apk', 'aab', 'ipa', 'dmg', 'msi']);
const CONFIG = new Set(['json', 'jsonc', 'json5', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'xml', 'properties', 'env', 'mod', 'sum', 'work', 'lock', 'gradle', 'sln', 'csproj', 'fsproj', 'service', 'timer', 'socket', 'editorconfig']);
/** Languages whose imports and symbols are read. Everything else keeps navigation and ownership only. */
export const PARSED = new Set(['javascript', 'typescript', 'vue', 'svelte', 'astro', 'python', 'css', 'scss', 'less', 'sql', 'prisma']);

export function classify(rel) {
  const name = rel.slice(rel.lastIndexOf('/') + 1);
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  const language = LANGUAGES[ext] ?? null;
  const category = () => {
    if (ASSET.has(ext)) return 'asset';
    if (BINARY.has(ext)) return 'binary';
    if (/\.(min|bundle)\.(js|css)$|\.map$|\.generated\.|(^|\/)(generated|__generated__)\//i.test(rel)) return 'generated';
    if (/^(pnpm-lock\.yaml|package-lock\.json|npm-shrinkwrap\.json|go\.sum|bun\.lockb?|[\w-]+\.lock)$/i.test(name)) return 'generated';
    if (/(^|\/)(migrations?|alembic\/versions)\//i.test(rel) && ['sql', 'py', 'js', 'ts', 'mjs', 'rb', 'php'].includes(ext)) return 'migration';
    if (language && (/\.(test|spec|e2e|cy)\.[a-z]+$/i.test(name) || /(^|\/)(__tests__|tests?|e2e|spec)\//i.test(rel) || (ext === 'py' && /^(test_.+|.+_test|conftest)\.py$/.test(name)) || /_test\.go$/.test(name))) return 'test';
    if (['md', 'mdx', 'rst', 'adoc', 'txt'].includes(ext) || /^(license|notice|changelog|readme|contributing|authors)$/i.test(name)) return 'docs';
    if (CONFIG.has(ext) || /^(Dockerfile|Caddyfile|Makefile|Procfile|Jenkinsfile|Gemfile|Rakefile)/.test(name) || /^\./.test(name) || /(^|\.)(config|rc)\.[cm]?[jt]s$/.test(name)) return 'config';
    return language ? 'source' : 'unknown';
  };
  return { category: category(), language };
}

/** Compile one .gitignore. The last matching rule wins, as in Git. */
export function ignoreRules(text) {
  return text.split(/\r?\n/).flatMap((raw) => {
    let line = raw.replace(/(?<!\\)\s+$/, '');
    if (!line || line.startsWith('#')) return [];
    const negated = line.startsWith('!');
    if (negated) line = line.slice(1);
    line = line.replace(/^\\([#!])/, '$1');
    const dirOnly = line.endsWith('/');
    if (dirOnly) line = line.slice(0, -1);
    const anchored = line.includes('/');
    line = line.replace(/^\//, '');
    let re = '';
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '*' && line[i + 1] === '*') {
        if (line[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i++; }
      } else if (c === '*') re += '[^/]*';
      else if (c === '?') re += '[^/]';
      else if (c === '[' && line.indexOf(']', i + 2) > 0) {
        const end = line.indexOf(']', i + 2);
        re += '[' + line.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']';
        i = end;
      } else if (c === '\\' && i + 1 < line.length) re += line[++i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
    try { return [{ negated, dirOnly, match: new RegExp(`^${anchored ? '' : '(?:.*/)?'}${re}$`) }]; } catch { return []; }
  });
}

function ignoredBy(stack, rel, isDir) {
  let ignored = false;
  for (const { base, rules } of stack) {
    const local = base ? rel.slice(base.length + 1) : rel;
    for (const rule of rules) if ((!rule.dirOnly || isDir) && rule.match.test(local)) ignored = !rule.negated;
  }
  return ignored;
}

export const pause = () => new Promise((resolve) => setImmediate(resolve));
export const hashText = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
export const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * Enumerate a project. Yields to the event loop so a local server stays responsive, and stops cleanly on abort.
 * Returns partial results with a reason instead of throwing.
 */
export async function inventory(root, options = {}) {
  const walk = enumerate(root, options);
  for (let step = walk.next(); ; step = walk.next()) {
    if (step.done) return step.value;
    options.onProgress?.(step.value);
    await pause();
  }
}
/** The same enumeration for short synchronous callers such as setup and the map. */
export function inventorySync(root, options = {}) {
  const walk = enumerate(root, options);
  for (let step = walk.next(); ; step = walk.next()) if (step.done) return step.value;
}

function* enumerate(root, { signal, maxFiles = 200000, exclude = [], own = [] } = {}) {
  const base = path.resolve(root);
  const files = [];
  const pruned = [];
  const diagnostics = [];
  const excludeRules = ignoreRules(exclude.join('\n'));
  // Clear View's own output and notes are not part of the project, so saving a note never looks like a code change.
  const skip = new Set(['.clearview', ...own]);
  const counts = { ignoredFiles: 0, ignoredFolders: 0, links: 0 };
  let stopped = null;
  let visited = 0;
  const stack = [{ rel: '', ignores: excludeRules.length ? [{ base: '', rules: excludeRules }] : [] }];
  while (stack.length) {
    if (signal?.aborted) { stopped = 'cancelled'; break; }
    if (files.length >= maxFiles) { stopped = 'file-limit'; break; }
    const { rel: dir, ignores } = stack.pop();
    let entries;
    try { entries = fs.readdirSync(path.join(base, dir), { withFileTypes: true }); } catch (error) {
      diagnostics.push({ kind: 'unreadable-folder', path: dir || '.', message: `This folder could not be read (${error.code ?? 'unknown reason'}).` });
      continue;
    }
    let scope = ignores;
    if (entries.some((e) => e.name === '.gitignore' && e.isFile())) {
      const rel = dir ? `${dir}/.gitignore` : '.gitignore';
      try { scope = [...ignores, { base: dir, rules: ignoreRules(fs.readFileSync(path.join(base, rel), 'utf8')) }]; } catch { diagnostics.push({ kind: 'unreadable-file', path: rel, message: 'Ignore rules could not be read.' }); }
    }
    entries.sort((a, b) => (a.name < b.name ? 1 : -1));
    for (const entry of entries) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) { counts.links++; pruned.push({ path: rel, reason: 'link' }); continue; }
      if (entry.isDirectory()) {
        if (entry.name === '.clearview' || skip.has(rel)) continue;
        const reason = PRUNED.get(entry.name);
        if (reason) { pruned.push({ path: rel, reason }); continue; }
        if (ignoredBy(scope, rel, true)) { counts.ignoredFolders++; pruned.push({ path: rel, reason: 'ignored' }); continue; }
        if (fs.existsSync(path.join(base, rel, '.git'))) { pruned.push({ path: rel, reason: 'nested-repository' }); continue; }
        stack.push({ rel, ignores: scope });
      } else if (entry.isFile()) {
        if (ignoredBy(scope, rel, false)) { counts.ignoredFiles++; continue; }
        if (isSensitive(entry.name)) { files.push({ path: rel, size: null, mtime: null, category: 'config', language: null, outcome: 'skipped', reason: 'sensitive' }); continue; }
        try {
          const stat = fs.statSync(path.join(base, rel));
          files.push({ path: rel, size: stat.size, mtime: stat.mtimeMs, ctime: stat.ctimeMs, ...classify(rel), outcome: 'pending' });
        } catch { files.push({ path: rel, size: null, mtime: null, ...classify(rel), outcome: 'failed', reason: 'unreadable' }); }
      }
    }
    if (++visited % 50 === 0) yield { stage: 'discovery', files: files.length };
  }
  if (stopped === 'file-limit') diagnostics.push({ kind: 'file-limit', path: '.', message: `Stopped after ${files.length} files. Choose a smaller folder with --root.` });
  return { root: base, files: files.sort(byPath), pruned: pruned.sort(byPath), diagnostics, counts, stopped };
}

/** Read a project file only when it is small, regular, not sensitive and really inside the root. */
export function readProjectFile(root, rel, limit = PARSE_LIMIT, enumerated = false) {
  const base = path.resolve(root);
  const file = path.resolve(base, rel);
  if (!file.startsWith(base + path.sep) || isSensitive(path.basename(file))) return null;
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > limit) return null;
    // Enumerated files are never links and their folders were walked, so only other callers need the full check.
    if (!enumerated && !fs.realpathSync(file).startsWith(fs.realpathSync(base) + path.sep)) return null;
    return fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  } catch { return null; }
}
