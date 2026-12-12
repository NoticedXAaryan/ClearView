// Resolved dependency versions per importing package, read from a lockfile as data.
// Registry URLs, integrity values and tokens are never copied. Without a lockfile, versions are unknown.
import YAML from 'yaml';
import { readProjectFile } from './inventory.mjs';
import { dirOf, joinDir } from './packages.mjs';

const LIMIT = 25 * 1024 * 1024;
const clean = (v) => String(v).replace(/\(.*$/, '');
const plain = (v) => /^\d[\w.+-]*$/.test(v) ? v : /^link:/.test(v) ? 'local' : 'external source';

export function readLockfile(root, project) {
  const diagnostics = [];
  const importers = {};
  const sources = [];
  for (const rel of project.locks) {
    const name = rel.split('/').pop();
    if (!['pnpm-lock.yaml', 'package-lock.json'].includes(name)) { diagnostics.push({ kind: 'unsupported-lockfile', path: rel, message: `${name} is listed, but installed versions are only read from pnpm and npm lockfiles.` }); continue; }
    const text = readProjectFile(root, rel, LIMIT);
    if (text == null) { diagnostics.push({ kind: 'unreadable-lockfile', path: rel, message: 'This lockfile could not be read. Installed versions are unknown.' }); continue; }
    try {
      if (name === 'pnpm-lock.yaml') readPnpm(text, dirOf(rel), importers, rel);
      else readNpm(JSON.parse(text), dirOf(rel), importers, rel);
      sources.push(rel);
    } catch { diagnostics.push({ kind: 'invalid-lockfile', path: rel, message: 'This lockfile could not be parsed. Installed versions are unknown.' }); }
  }
  return { source: sources, importers, diagnostics };
}

function readPnpm(text, base, importers, source) {
  // Two documents can appear when pnpm records its own configuration dependencies; the project is the last one.
  const docs = YAML.parseAllDocuments(text, { maxAliasCount: 20 }).map((d) => d.toJS());
  const doc = docs.findLast((d) => d?.importers) ?? docs.at(-1);
  if (!doc) return;
  const roots = doc.importers ?? { '.': doc };
  const graph = doc.snapshots ?? doc.packages ?? {};
  const children = (id) => Object.entries({ ...graph[id]?.dependencies, ...graph[id]?.optionalDependencies }).map(([name, v]) => [name, graph[`${name}@${v}`] ? `${name}@${v}` : graph[`/${name}@${v}`] ? `/${name}@${v}` : String(v), v]);
  for (const [dir, entry] of Object.entries(roots)) {
    const direct = [];
    for (const [field, scope] of [['dependencies', 'runtime'], ['optionalDependencies', 'optional'], ['devDependencies', 'dev']]) for (const [name, value] of Object.entries(entry[field] ?? {})) {
      const version = typeof value === 'object' ? value.version : value;
      direct.push({ name, scope, version: plain(clean(version)), key: `${name}@${version}` });
    }
    importers[`pkg:${joinDir(base, dir)}`] = { source, direct: direct.map(({ key, ...d }) => d), tree: walkTree(direct.map((d) => [d.name, d.key, d.version]), children) };
  }
}

function readNpm(doc, base, importers, source) {
  const packages = doc.packages ?? {};
  const find = (from, name) => { for (let dir = from; ; dir = dir.replace(/(^|\/)(node_modules\/(@[^/]+\/)?[^/]+|[^/]+)$/, '')) { const at = (dir ? dir + '/' : '') + 'node_modules/' + name; if (packages[at]) return at; if (!dir) return null; } };
  for (const [dir, entry] of Object.entries(packages)) {
    if (dir.includes('node_modules/') || dir.startsWith('node_modules')) continue;
    const direct = [['dependencies', 'runtime'], ['optionalDependencies', 'optional'], ['devDependencies', 'dev']].flatMap(([field, scope]) => Object.keys(entry[field] ?? {}).map((name) => { const at = find(dir, name); return { name, scope, version: !at ? 'not installed' : packages[at].link ? 'local' : plain(clean(packages[at].version ?? '')), key: at }; }));
    const children = (at) => Object.keys({ ...packages[at]?.dependencies, ...packages[at]?.optionalDependencies }).map((name) => [name, find(at, name), packages[find(at, name)]?.version]);
    importers[`pkg:${joinDir(base, dir || '.')}`] = { source, direct: direct.map(({ key, ...d }) => d), tree: walkTree(direct.filter((d) => d.key).map((d) => [d.name, d.key, d.version]), children) };
  }
}

/** Shortest parent chain and number of distinct parents for everything installed below one importer. */
function walkTree(direct, children) {
  const tree = {};
  const seen = new Set();
  const parents = new Map();
  let queue = direct.map(([name, id, version]) => ({ name, id, version, via: [] }));
  for (let depth = 0; queue.length && depth < 40; depth++) {
    const next = [];
    for (const item of queue) {
      if (!item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      (tree[item.name] ??= []).push({ version: plain(clean(item.version)), via: item.via, id: item.id });
      for (const [name, id, version] of children(item.id)) if (id) { parents.set(id, (parents.get(id) ?? new Set()).add(item.name)); next.push({ name, id, version, via: [...item.via, item.name] }); }
    }
    queue = next;
  }
  for (const list of Object.values(tree)) for (const t of list) { t.parents = [...(parents.get(t.id) ?? [])].length; delete t.id; }
  return tree;
}
