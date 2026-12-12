// Read structure out of one source file: imports, exports, symbols, requests, endpoints, routes and table references.
// Returns names, paths and line numbers only. Source text, string values and request payloads never leave this module.
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parse } from '@babel/parser';

/** Raise when extraction changes, so cached facts from an older version are not reused. */
export const PARSER_VERSION = 5;

const VERBS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'all']);
const CREATORS = /^(express|Router|fastify|Fastify|Hono|Koa|KoaRouter|createRouter|createApp)$/;
const ROUTER_NAME = /^(app|api|server|router|routes|fastify|hono|\w*Router)$/;
const CLIENTS = /^(axios|ky|got|http|https?Client|client|api|apiClient|request|\$http|\$fetch)$/;
const FETCHERS = new Set(['fetch', '$fetch', 'useFetch', 'ofetch', 'axios', 'ky', 'got']);
const SQL = /^\s*(?:\/\*.*?\*\/\s*)?(select|insert|update|delete|with|merge|truncate)\b/i;
const PRISMA = { findMany: 'read', findFirst: 'read', findUnique: 'read', findUniqueOrThrow: 'read', findFirstOrThrow: 'read', count: 'read', aggregate: 'read', groupBy: 'read', create: 'write', createMany: 'write', update: 'write', updateMany: 'write', upsert: 'write', delete: 'write', deleteMany: 'write' };

const empty = () => ({ imports: [], dynamic: [], decls: [], exports: [], refs: [], requests: [], endpoints: [], mounts: [], routes: [], tables: [], tableDefs: [], listens: [], proxies: [], aliases: [], env: [], states: [], ui: [] });
const compact = (facts) => Object.fromEntries(Object.entries(facts).filter(([, v]) => !Array.isArray(v) || v.length));

export function parseFile(rel, language, text) {
  try {
    if (language === 'python') return compact(parsePython(text));
    if (language === 'sql') return compact({ ...empty(), tableDefs: sqlTables(text) });
    if (language === 'prisma') return compact({ ...empty(), tableDefs: prismaModels(text) });
    if (['css', 'scss', 'less'].includes(language)) return compact(parseCss(text));
    if (['vue', 'svelte'].includes(language)) return compact(parseBlocks(rel, text));
    if (language === 'astro') {
      const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
      return compact(front ? parseScript(rel, front[1], 'ts', 2) : empty());
    }
    return compact(parseScript(rel, text, rel.split('.').pop().toLowerCase()));
  } catch (error) {
    return { error: error.loc ? `Syntax could not be read near line ${error.loc.line}.` : 'This file could not be parsed.' };
  }
}

const STATE_LIMIT = 300;
/** Labels in source are matched to observed controls by digest, so no source text is stored. */
export const labelDigest = (text) => createHash('sha256').update(String(text).replace(/\s+/g, ' ').trim().toLowerCase()).digest('hex').slice(0, 12);
const KEY_ATTRS = new Set(['data-cv-key', 'data-testid', 'data-test', 'data-test-id', 'data-cv-state', 'id']);
const plainValue = (v) => (typeof v === 'string' && /^[A-Za-z][\w:. -]{0,48}$/.test(v) ? v : null);

/** Component choices in Vue and Svelte templates. Simple comparisons are read; other conditions keep their names only. */
function templateStates(text, facts, offset = 0) {
  const add = (k, cond, to, index) => {
    if (facts.states.length >= STATE_LIMIT) return;
    const eq = /^\s*([\w.$]+)\s*===?\s*['"]([\w:-]+)['"]\s*$/.exec(cond);
    facts.states.push({ k, on: eq?.[1] ?? null, v: eq ? plainValue(eq[2]) : null, to, l: lineAt(text, index) + offset, d: null, g: eq ? [] : [...new Set([...cond.matchAll(/(?<![\w.'"])([a-z_$][\w$]*(?:\.[a-z_$][\w$]*)*)(?!\s*\()/gi)].map((m) => m[1]).filter((n) => !/^(true|false|null|undefined)$/.test(n)))].slice(0, 6) });
  };
  for (const m of text.matchAll(/<([A-Z][\w.]*|[a-z][\w]*-[\w-]+)\b[^>]*?\sv-(if|else-if|show)\s*=\s*"([^"]*)"/g)) add('conditional', m[3], m[1], m.index);
  for (const m of text.matchAll(/\{(?:#if|:else if)\s+([^}]+)\}\s*<([A-Z][\w.]*)/g)) add('conditional', m[1], m[2], m.index);
  for (const m of text.matchAll(/<(\w[\w-]*)\b[^>]*?\s(data-cv-key|data-testid|data-test|data-test-id|data-cv-state)\s*=\s*"([^"{}]+)"/g)) if (plainValue(m[3])) facts.ui.push({ a: m[2], v: m[3], l: lineAt(text, m.index) + offset, d: null, tag: m[1] });
  for (const m of text.matchAll(/<(button|a|summary|label)\b[^>]*>([^<{}]{1,60})<\/\1>/g)) if (m[2].trim()) facts.ui.push({ a: 'label', v: labelDigest(m[2]), l: lineAt(text, m.index) + offset, d: null, tag: m[1] });
}

const lineAt = (text, index) => { let line = 1; for (let i = text.indexOf('\n'); i >= 0 && i < index; i = text.indexOf('\n', i + 1)) line++; return line; };
const blank = (s) => s.replace(/[^\n]/g, ' ');

function parseCss(text) {
  const facts = empty();
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  for (const m of clean.matchAll(/@(?:import|use|forward)\s+(?:url\()?\s*["']([^"']+)["']/g)) facts.imports.push({ s: m[1].startsWith('.') || /^[a-z]+:|^\/\//i.test(m[1]) ? m[1] : './' + m[1], l: lineAt(clean, m.index), k: 'style' });
  return facts;
}

function parseBlocks(rel, text) {
  const facts = empty();
  for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/.test(m[1])) continue;
    const lang = /\blang\s*=\s*["']?(\w+)/.exec(m[1])?.[1] ?? 'js';
    const part = parseScript(rel, m[2], lang, lineAt(text, m.index + m[0].indexOf('>') + 1));
    for (const [name, list] of Object.entries(part)) facts[name].push(...list);
  }
  templateStates(text.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, blank), facts);
  // A single-file component is imported by its default export.
  if (!facts.exports.some((e) => e.n === 'default')) facts.exports.push({ n: 'default', l: 1 });
  return facts;
}

const sqlTables = (text) => {
  const clean = text.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, blank);
  return [...clean.matchAll(/\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?((?:["`[]?\w+["`\]]?\.)?["`[]?\w+["`\]]?)/gi)].map((m) => ({ n: null, t: cleanTable(m[1]), l: lineAt(clean, m.index), how: 'migration' }));
};
const prismaModels = (text) => [...text.matchAll(/^\s*model\s+(\w+)\s*\{([\s\S]*?)^\s*\}/gm)].map((m) => ({ n: m[1], t: /@@map\("([^"]+)"\)/.exec(m[2])?.[1] ?? m[1], l: lineAt(text, m.index + m[0].indexOf('model')), how: 'prisma' }));
const cleanTable = (name) => name.replace(/["`[\]]/g, '').replace(/^public\./i, '');

/** Tables named in one SQL statement. Common table expressions are not tables. */
export function sqlReferences(sql) {
  // Ordinary sentences also start with "select" or "update". Ask for a column list, an operator or a clause.
  if (!SQL.test(sql) || !/^\s*select\s+(distinct\s+|\*|[\w".]+\s*(,|\(|from\b|as\b))|[=*;$]|\b(where|values|set|returning|group by|order by|limit|join)\b/i.test(sql)) return [];
  const clean = sql.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, ' ').replace(/'(?:[^']|'')*'/g, "''");
  const ctes = new Set([...clean.matchAll(/(?:\bwith\s+(?:recursive\s+)?|,\s*)(\w+)\s*(?:\([^)]*\)\s*)?as\s*\(/gi)].map((m) => m[1].toLowerCase()));
  const found = new Map();
  for (const m of clean.matchAll(/\b(from|join|into|update|truncate(?:\s+table)?)\s+(?:only\s+)?((?:["`]?\w+["`]?\.)?["`]?[a-z_]\w*["`]?)(?!\s*\()/gi)) {
    const table = cleanTable(m[2]);
    if (ctes.has(table.toLowerCase()) || /^(select|set|lateral|unnest|values|the|a|an|your|this|that|my|our|all|it|here|there)$/i.test(table)) continue;
    const write = /^(into|update|truncate)/i.test(m[1]) || (/^from$/i.test(m[1]) && /\bdelete\s+$/i.test(clean.slice(0, m.index)));
    if (!found.has(table) || write) found.set(table, write ? 'write' : 'read');
  }
  return [...found];
}

function parsePython(text) {
  const facts = empty();
  const docless = text.replace(/("""|''')[\s\S]*?\1/g, (s) => blank(s)).replace(/(^|\s)#[^\n]*/g, (s) => blank(s));
  const lines = docless.split('\n');
  const prefixes = new Map();
  let decorators = [];
  lines.forEach((line, i) => {
    const l = i + 1;
    let m;
    if ((m = /^\s*from\s+(\.*[\w.]*)\s+import\s+(.+)$/.exec(line))) facts.imports.push({ s: 'py:' + m[1], l, k: 'static', n: m[2].replace(/[()\\]/g, '').split(',').map((x) => x.trim().split(/\s+as\s+/)).filter(([x]) => x).map(([a, b]) => [a, b ?? a]) });
    else if ((m = /^\s*import\s+([\w., ]+)$/.exec(line))) for (const part of m[1].split(',')) { const [a, b] = part.trim().split(/\s+as\s+/); if (a) facts.imports.push({ s: 'py:' + a, l, k: 'static', ns: b ?? a }); }
    if ((m = /^(\w+)\s*(?::[^=]+)?=\s*(FastAPI|APIRouter|Flask|Blueprint)\s*\((.*)$/.exec(line))) {
      const prefix = /\b(?:prefix|url_prefix)\s*=\s*["']([^"']*)["']/.exec(m[3])?.[1] ?? '';
      prefixes.set(m[1], prefix);
    }
    if ((m = /^(\w+)\.(?:include_router|register_blueprint)\s*\(\s*([\w.]+)(.*)$/.exec(line))) facts.mounts.push({ r: m[1], t: m[2].split('.')[0], member: m[2].split('.')[1] ?? null, p: /\b(?:prefix|url_prefix)\s*=\s*["']([^"']*)["']/.exec(m[3])?.[1] ?? '', l });
    if ((m = /^@(\w+)\.(get|post|put|patch|delete|head|options|route|websocket)\s*\(\s*["']([^"']*)["'](.*)$/.exec(line))) {
      const methods = m[2] === 'route' ? [...(/methods\s*=\s*\[([^\]]*)\]/.exec(m[4])?.[1] ?? '"GET"').matchAll(/["'](\w+)["']/g)].map((x) => x[1].toUpperCase()) : [m[2].toUpperCase()];
      if (m[2] !== 'websocket') for (const method of methods) decorators.push({ m: method, p: (prefixes.get(m[1]) ?? '') + m[3].replace(/\{(\w+)(?::[^}]*)?\}|<(?:\w+:)?(\w+)>/g, (_, a, b) => ':' + (a ?? b)), l, r: m[1], basis: 'static' });
    } else if ((m = /^(?:async\s+)?def\s+(\w+)|^class\s+(\w+)/.exec(line))) {
      const name = m[1] ?? m[2];
      facts.decls.push({ n: name, k: m[1] ? 'function' : 'class', l, e: l, x: true });
      facts.exports.push({ n: name, local: name, l });
      for (const d of decorators) facts.endpoints.push({ ...d, h: name, mw: [] });
      decorators = [];
    } else if (/^\S/.test(line) && !/^[@)\]]/.test(line)) decorators = [];
    if (/^\S/.test(line) === false && line.trim() && facts.decls.length) facts.decls.at(-1).e = l;
  });
  for (const m of docless.matchAll(/\b(?:environ(?:\.get\(|\[)|getenv\()\s*["']([A-Z][A-Z0-9_]+)["']/g)) if (!facts.env.some(([n]) => n === m[1])) facts.env.push([m[1], lineAt(docless, m.index)]);
  const owner = (l) => facts.decls.findLast((d) => d.l <= l && d.e >= l)?.n ?? null;
  for (const [name] of prefixes) if (!facts.exports.some((e) => e.n === name)) facts.exports.push({ n: name, local: name, l: 1 });
  for (const m of text.matchAll(/("""|'''|"|')((?:(?!\1)[\s\S])*)\1/g)) for (const [t, op] of sqlReferences(m[2])) { const l = lineAt(text, m.index); facts.tables.push({ t, op, l, d: owner(l), how: 'sql' }); }
  const known = new Map(facts.decls.map((d) => [d.n, d]).concat(facts.imports.flatMap((i) => (i.n ?? []).map(([, local]) => [local, null]))));
  lines.forEach((line, i) => { const d = owner(i + 1); for (const m of line.matchAll(/(?<![.\w])(\w+)\s*\(/g)) if (known.has(m[1]) && m[1] !== d && !/^\s*(async\s+)?(def|class)\b/.test(line)) facts.refs.push([d, m[1], null, i + 1]); });
  return facts;
}

const literal = (n) => n?.type === 'StringLiteral' ? n.value : n?.type === 'TemplateLiteral' && !n.expressions.length ? n.quasis[0].value.cooked : null;
const keyName = (p) => p.computed ? null : p.key?.name ?? p.key?.value ?? null;
const prop = (obj, name) => obj?.type === 'ObjectExpression' ? obj.properties.find((p) => p.type !== 'SpreadElement' && keyName(p) === name) : null;
const isFn = (n) => ['ArrowFunctionExpression', 'FunctionExpression', 'ObjectMethod'].includes(n?.type);
const unwrap = (n) => { while (n && ['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression', 'AwaitExpression', 'TSTypeAssertion'].includes(n.type)) n = n.expression ?? n.argument; return n; };

/** Turn a URL expression into a path template. Query strings are dropped and unknown parts become :param. */
function urlTemplate(node, depth = 0) {
  node = unwrap(node);
  if (!node || depth > 8) return null;
  if (node.type === 'StringLiteral') return node.value;
  if (node.type === 'TemplateLiteral') return node.quasis.map((q, i) => q.value.cooked + (i < node.expressions.length ? ':param' : '')).join('');
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const left = urlTemplate(node.left, depth + 1), right = urlTemplate(node.right, depth + 1);
    return left == null && right == null ? null : (left ?? ':param') + (right ?? ':param');
  }
  if (node.type === 'NewExpression' && node.callee.name === 'URL') return urlTemplate(node.arguments[0], depth + 1);
  return null;
}

export function splitUrl(template) {
  if (template == null) return null;
  let rest = template.split(/[?#]/)[0];
  let host = null, base = false;
  const absolute = /^(?:https?:)?\/\/([^/]+)/i.exec(rest);
  if (absolute) { host = absolute[1].includes(':param') ? null : absolute[1].replace(/^.*@/, ''); base = !host; rest = rest.slice(absolute[0].length) || '/'; }
  else if (rest.startsWith(':param')) { base = true; rest = rest.slice(6); }
  if (!rest.startsWith('/')) return null;
  // A value appended after the last path segment (`/orders${query}`) is usually a query string, not a segment.
  // A long mixed token in a path is probably a key. Keep the shape, not the value.
  rest = rest.split('/').map((part) => (part.length >= 20 && /\d/.test(part) && /[a-z]/i.test(part) && !part.includes(':param') ? ':value' : part)).join('/');
  rest = rest.replace(/([^/]):param$/, '$1').replace(/[^/]*:param[^/]*/g, ':param').replace(/\/+$/, '') || '/';
  return { path: rest.slice(0, 200), host, base };
}

const NESTED = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ObjectMethod', 'ClassMethod', 'ClassPrivateMethod']);
function patternNames(node, out = []) {
  if (!node) return out;
  if (node.type === 'Identifier') out.push(node.name);
  else if (node.type === 'ObjectPattern') node.properties.forEach((p) => patternNames(p.type === 'RestElement' ? p.argument : p.value, out));
  else if (node.type === 'ArrayPattern') node.elements.forEach((e) => patternNames(e, out));
  else if (node.type === 'AssignmentPattern') patternNames(node.left, out);
  else if (node.type === 'RestElement') patternNames(node.argument, out);
  else if (node.type === 'TSParameterProperty') patternNames(node.parameter, out);
  return out;
}
const children = function* (node) {
  for (const k in node) {
    if (k === 'loc' || k === 'extra' || k === 'errors' || k === 'tokens' || k.endsWith('Comments')) continue;
    const v = node[k];
    if (Array.isArray(v)) { for (const x of v) if (x && typeof x.type === 'string') yield [k, x]; } else if (v && typeof v.type === 'string') yield [k, v];
  }
};
/** Names declared inside a function, so a local variable is not mistaken for an import with the same name. */
function localNames(fn) {
  const names = new Set(fn.params.flatMap((p) => patternNames(p)));
  if (fn.type === 'FunctionExpression' && fn.id) names.add(fn.id.name);
  const stack = [fn.body];
  while (stack.length) {
    const node = stack.pop();
    if (node.type === 'VariableDeclarator') patternNames(node.id).forEach((n) => names.add(n));
    if (node.type === 'CatchClause') patternNames(node.param).forEach((n) => names.add(n));
    if ((node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') && node.id) names.add(node.id.name);
    if (NESTED.has(node.type)) continue;
    for (const [, child] of children(node)) stack.push(child);
  }
  return names;
}

function parseScript(rel, text, ext, startLine = 1) {
  const facts = empty();
  const ts = ['ts', 'tsx', 'mts', 'cts'].includes(ext);
  const ast = parse(text, {
    sourceType: 'unambiguous', startLine, errorRecovery: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true, allowUndeclaredExports: true, allowImportExportEverywhere: true,
    plugins: [...(ts ? ['typescript'] : []), ...(!ts || ext === 'tsx' ? ['jsx'] : []), 'decorators-legacy', 'importAttributes', 'explicitResourceManagement'].filter((p, i, all) => all.indexOf(p) === i),
  });
  const line = (n) => n.loc.start.line;
  const top = new Set();     // names declared at module level
  const bound = new Set();   // imported names
  const routers = new Map(); // local name → { prefix }
  const importedFrom = new Map();
  const isRouterLib = (name) => /^(vue-router|react-router(-dom)?|@tanstack\/react-router|wouter)$/.test(importedFrom.get(name) ?? '');

  const declare = (n, k, node, x) => { top.add(n); facts.decls.push({ n, k, l: line(node), e: node.loc.end.line, x }); };
  const declaration = (d, exported) => {
    const names = [];
    if (!d) return names;
    if ((d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') && d.id) { declare(d.id.name, d.type === 'ClassDeclaration' ? 'class' : 'function', d, exported); names.push(d.id.name); }
    else if (d.type === 'VariableDeclaration') for (const v of d.declarations) for (const n of patternNames(v.id)) { declare(n, isFn(unwrap(v.init)) ? 'function' : 'value', v, exported); names.push(n); }
    else if (/^TS(Interface|TypeAlias|Enum)Declaration$/.test(d.type)) { declare(d.id.name, d.type === 'TSEnumDeclaration' ? 'enum' : 'type', d, exported); names.push(d.id.name); }
    return names;
  };

  for (const node of ast.program.body) {
    if (node.type === 'ImportDeclaration') {
      const item = { s: node.source.value, l: line(node), k: node.importKind === 'type' ? 'type' : 'static', n: [] };
      for (const sp of node.specifiers) {
        bound.add(sp.local.name); importedFrom.set(sp.local.name, node.source.value);
        if (sp.type === 'ImportNamespaceSpecifier') item.ns = sp.local.name;
        else item.n.push([sp.type === 'ImportDefaultSpecifier' ? 'default' : sp.imported.name ?? sp.imported.value, sp.local.name]);
      }
      if (!node.specifiers.length) item.k = 'side-effect';
      facts.imports.push(item);
    } else if (node.type === 'ExportNamedDeclaration') {
      if (node.source) {
        const item = { s: node.source.value, l: line(node), k: node.exportKind === 'type' ? 'type' : 'reexport', n: [] };
        for (const sp of node.specifiers) {
          const name = sp.exported.name ?? sp.exported.value;
          if (sp.type === 'ExportNamespaceSpecifier') { facts.exports.push({ n: name, from: node.source.value, star: true, l: line(node) }); item.n.push(['*', name]); continue; }
          const from = sp.local.name ?? sp.local.value;
          facts.exports.push({ n: name, from: node.source.value, as: from, l: line(node) });
          item.n.push([from, name]);
        }
        facts.imports.push(item);
      } else {
        for (const n of declaration(node.declaration, true)) facts.exports.push({ n, local: n, l: line(node) });
        for (const sp of node.specifiers) facts.exports.push({ n: sp.exported.name ?? sp.exported.value, local: sp.local.name, l: line(sp) });
      }
    } else if (node.type === 'ExportAllDeclaration') {
      facts.exports.push({ n: '*', from: node.source.value, l: line(node) });
      facts.imports.push({ s: node.source.value, l: line(node), k: 'reexport', n: [['*', '*']] });
    } else if (node.type === 'ExportDefaultDeclaration') {
      const d = node.declaration;
      const named = d.type === 'Identifier' ? d.name : d.id?.name ?? null;
      if (d.type !== 'Identifier') declare(named ?? 'default', d.type === 'ClassDeclaration' ? 'class' : 'function', d, true);
      facts.exports.push({ n: 'default', local: named ?? 'default', l: line(node) });
    } else declaration(node, false);
  }
  for (const e of facts.exports) if (e.local) { const d = facts.decls.find((x) => x.n === e.local); if (d) d.x = true; }

  const routerInit = (init) => {
    init = unwrap(init);
    if (!init || !['CallExpression', 'NewExpression'].includes(init.type)) return null;
    const c = init.callee;
    if (c.type === 'MemberExpression') {
      if (c.property.name === 'Router') return { prefix: '' };
      const inner = c.property.name === 'basePath' ? routerInit(c.object) : null;
      return inner && { prefix: inner.prefix + (literal(init.arguments[0]) ?? '') };
    }
    if (!CREATORS.test(c.name ?? '') || isRouterLib(c.name) || importedFrom.get(c.name) === 'vue') return null;
    return { prefix: literal(prop(init.arguments[0], 'prefix')?.value) ?? '' };
  };
  const handlerName = (n) => {
    n = unwrap(n);
    if (n?.type === 'Identifier') return n.name;
    if (n?.type === 'MemberExpression' && n.object.type === 'Identifier' && !n.computed) return `${n.object.name}.${n.property.name}`;
    if (n?.type === 'CallExpression') return handlerName(n.arguments.findLast((a) => a.type === 'Identifier' || isFn(a)) ?? n.callee);
    return null;
  };
  const component = (n) => {
    n = unwrap(n);
    if (!n) return {};
    if (n.type === 'Identifier') return { c: n.name };
    if (n.type === 'JSXElement') return { c: n.openingElement.name.name ?? null };
    if (isFn(n) || n.type === 'CallExpression') {
      let spec = null;
      const stack = [n];
      while (stack.length && !spec) { const x = stack.pop(); if (x.type === 'CallExpression' && x.callee.type === 'Import' || x.type === 'ImportExpression') spec = literal(x.arguments?.[0] ?? x.source); else for (const [, c] of children(x)) stack.push(c); }
      return spec ? { s: spec } : {};
    }
    return {};
  };
  // ---------- possible states ----------
  const pathOf = (n, depth = 0) => { n = unwrap(n); if (!n || depth > 5) return null; if (n.type === 'Identifier') return n.name; if (n.type === 'ThisExpression') return 'this'; if (/MemberExpression$/.test(n.type) && !n.computed) { const o = pathOf(n.object, depth + 1); return o && `${o}.${n.property.name}`; } if (n.type === 'CallExpression') return pathOf(n.callee, depth + 1); return null; };
  const namesIn = (n, out = new Set()) => { if (!n || out.size >= 6) return out; const p = pathOf(n); if (p) { out.add(p); return out; } for (const [, c] of children(n)) namesIn(c, out); return out; };
  /** What a branch shows: a JSX component, a component passed to a render function, or a call to one. */
  const shows = (n, depth = 0) => {
    n = unwrap(n);
    if (!n || depth > 4) return null;
    if (n.type === 'JSXElement') { const t = n.openingElement.name; const name = t.name ?? (t.type === 'JSXMemberExpression' ? `${t.object.name}.${t.property.name}` : null); if (/^[A-Z]/.test(name ?? '')) return name; for (const c of n.children) { const inner = c.type === 'JSXElement' && shows(c, depth + 1); if (inner) return inner; } return name; }
    if (n.type === 'JSXFragment') { for (const c of n.children) { const inner = c.type === 'JSXElement' && shows(c, depth + 1); if (inner) return inner; } return 'fragment'; }
    if (n.type === 'CallExpression') { const name = pathOf(n.callee); if (/^(h|createElement|React\.createElement|jsxs?)$/.test(name ?? '')) return pathOf(n.arguments[0]) ?? literal(n.arguments[0]); return /^[A-Z][a-z]/.test(name ?? '') && (top.has(name) || bound.has(name)) ? name : null; }
    return null;
  };
  const NEXT = /^(status|state|phase|step|mode|view|screen|stage|tab)$/;
  const leaves = (list) => { const last = list.at(-1); if (!last) return false; return last.type === 'BlockStatement' ? leaves(last.body) : ['BreakStatement', 'ReturnStatement', 'ThrowStatement', 'ContinueStatement'].includes(last.type); };
  const result = (list) => { for (const s of list) { const inner = s.type === 'BlockStatement' ? result(s.body) : s.type === 'ReturnStatement' ? shows(s.argument) : s.type === 'ExpressionStatement' && s.expression.type === 'AssignmentExpression' ? shows(s.expression.right) : null; if (inner) return inner; } return null; };
  const nextState = (list) => { let hit = null; const stack = [...list]; for (let n = 0; stack.length && !hit && n < 200; n++) { const x = stack.pop(); if (x.type === 'ObjectProperty' && NEXT.test(keyName(x) ?? '')) hit = plainValue(literal(x.value)); if (!NESTED.has(x.type)) for (const [, c] of children(x)) stack.push(c); } return hit; };
  const addState = (item) => { if (facts.states.length < STATE_LIMIT) facts.states.push(item); };
  const equality = (test) => { test = unwrap(test); if (test?.type !== 'BinaryExpression' || !/^===?$/.test(test.operator)) return null; const right = literal(test.right), left = literal(test.left); const on = pathOf(right != null ? test.left : test.right), v = plainValue(right ?? left); return on && v ? { on, v } : null; };
  const branch = (k, test, shown, node, owner, guards) => { if (!shown) return; const eq = equality(test); addState({ k, on: eq?.on ?? null, v: eq?.v ?? null, to: shown, l: line(node), d: owner, g: [...new Set([...guards, ...(eq ? [] : namesIn(test))])].slice(0, 8) }); };
  const machine = (node, owner, prefix, depth) => {
    for (const p of prop(node, 'states')?.value?.properties ?? []) {
      const name = plainValue(keyName(p));
      if (!name || p.value?.type !== 'ObjectExpression') continue;
      const moves = (prop(p.value, 'on')?.value?.properties ?? []).map((e) => ({ e: plainValue(keyName(e)), t: plainValue((literal(e.value) ?? literal(prop(e.value, 'target')?.value) ?? '').replace(/^[.#]/, '')) })).filter((m) => m.e);
      addState({ k: 'machine', on: 'machine', v: prefix + name, to: null, l: line(p), d: owner, g: [], ...(moves.length ? { moves: moves.slice(0, 20) } : {}) });
      if (depth < 3) machine(p.value, owner, `${prefix}${name}.`, depth + 1);
    }
  };

  const seenRoutes = new WeakSet();
  const joinRoute = (parent, p) => p.startsWith('/') ? p : `${parent.replace(/\/$/, '')}/${p}`.replace(/\/$/, '') || '/';
  const routeObject = (node, parent) => {
    const own = prop(node, 'path'), index = prop(node, 'index');
    const kids = prop(node, 'children')?.value;
    const shown = ['component', 'Component', 'element', 'lazy'].map((k) => prop(node, k)).find(Boolean);
    if (!own && !index && !kids) return false;
    const value = own ? literal(own.value) : '';
    if (own && value == null) { facts.dynamic.push({ l: line(node), k: 'route' }); return true; }
    seenRoutes.add(node);
    const full = joinRoute(parent, value ?? '');
    if (shown) facts.routes.push({ p: full, l: line(node), ...component(shown.type === 'ObjectMethod' ? shown : shown.value) });
    if (kids?.type === 'ArrayExpression') for (const el of kids.elements) if (el?.type === 'ObjectExpression') routeObject(el, full);
    return true;
  };
  const jsxRoute = (node, parent) => {
    if (node.type !== 'JSXElement') return;
    if (node.openingElement.name.name !== 'Route') { node.children.forEach((c) => jsxRoute(c, parent)); return; }
    seenRoutes.add(node);
    const attr = (name) => node.openingElement.attributes.find((a) => a.name?.name === name)?.value;
    const own = attr('path');
    const value = own ? literal(own.type === 'JSXExpressionContainer' ? own.expression : own) : '';
    if (value == null) { facts.dynamic.push({ l: line(node), k: 'route' }); return; }
    const full = joinRoute(parent, value);
    const shown = attr('element') ?? attr('component');
    if (shown) facts.routes.push({ p: full, l: line(node), ...component(shown.expression ?? shown) });
    node.children.forEach((c) => jsxRoute(c, full));
  };
  const routed = [...importedFrom.values()].some((s) => /^(vue-router|react-router(-dom)?|@tanstack\/react-router|wouter)$/.test(s));
  const isServer = /\bcreateServer\b/.test(text);
  const knownRef = (n, scopes) => (top.has(n) || bound.has(n)) && !scopes.some((s) => s.has(n));

  const visit = (node, owner, scopes, parent, guards = []) => {
    if (NESTED.has(node.type)) scopes = [...scopes, localNames(node)];
    switch (node.type) {
      case 'ImportDeclaration': case 'ExportAllDeclaration': case 'ImportSpecifier': case 'ExportSpecifier': return;
      case 'Identifier':
        if (knownRef(node.name, scopes) && node.name !== owner) facts.refs.push([owner, node.name, null, line(node)]);
        break;
      case 'JSXIdentifier':
        if (/^[A-Z]/.test(node.name) && knownRef(node.name, scopes) && node.name !== owner) facts.refs.push([owner, node.name, null, line(node)]);
        return;
      case 'VariableDeclarator': {
        const made = node.id.type === 'Identifier' && routerInit(node.init);
        if (made) routers.set(node.id.name, made);
        const init = unwrap(node.init);
        if (init?.type === 'CallExpression' && /^(pg|mysql|sqlite)Table$/.test(init.callee.name ?? '') && literal(init.arguments[0])) facts.tableDefs.push({ n: node.id.name, t: literal(init.arguments[0]), l: line(node), how: 'drizzle' });
        if (init?.type === 'CallExpression' && init.callee.name === 'require' && literal(init.arguments[0]) != null) {
          const names = node.id.type === 'ObjectPattern' ? node.id.properties.filter((p) => p.value?.type === 'Identifier').map((p) => [keyName(p), p.value.name]) : [];
          facts.imports.push({ s: literal(init.arguments[0]), l: line(node), k: 'require', n: names, ...(node.id.type === 'Identifier' ? { ns: node.id.name } : {}) });
          patternNames(node.id).forEach((n) => { bound.add(n); importedFrom.set(n, literal(init.arguments[0])); });
          return;
        }
        break;
      }
      case 'StringLiteral': case 'TemplateLiteral': {
        const sql = node.type === 'StringLiteral' ? node.value : node.quasis.map((q) => q.value.cooked).join(' $ ');
        if (sql && sql.length < 20000) for (const [t, op] of sqlReferences(sql)) facts.tables.push({ t, op, l: line(node), d: owner, how: 'sql' });
        if (node.type === 'StringLiteral') return;
        break;
      }
      case 'ObjectExpression':
        if (routed && !seenRoutes.has(node) && prop(node, 'path') && ['component', 'Component', 'element', 'lazy', 'children'].some((k) => prop(node, k))) routeObject(node, '/');
        if (/(^|\/)vite\.config\.[cm]?[jt]s$/.test(rel)) viteSettings(node, facts);
        break;
      case 'SwitchStatement': {
        const on = pathOf(node.discriminant);
        const shared = node.cases.map((c) => result(c.consequent));
        if (on) node.cases.forEach((c, i) => {
          // An empty case, or one that does not leave, continues into the next.
          let to = shared[i], through = false;
          for (let j = i; !to && j < node.cases.length && !leaves(node.cases[j].consequent); j++) { through = true; to = shared[j + 1] ?? null; }
          const v = c.test ? plainValue(literal(c.test)) : null;
          const next = to ? null : nextState(c.consequent);
          if (c.test && !v) return;
          if (to || next) addState({ k: to ? 'switch' : 'reducer', on, v, to: to ?? null, l: line(c), d: owner, g: guards, ...(c.test ? {} : { otherwise: true }), ...(through ? { through: true } : {}), ...(next ? { next } : {}) });
        });
        visit(node.discriminant, owner, scopes, node, guards);
        node.cases.forEach((c) => { const v = c.test ? plainValue(literal(c.test)) : null; for (const x of c.consequent) visit(x, owner, scopes, node, on ? [...guards, `${on} is ${v ?? 'anything else'}`].slice(0, 8) : guards); });
        return;
      }
      case 'IfStatement': {
        const shown = result([node.consequent]);
        if (shown) branch('guard', node.test, shown, node, owner, guards);
        const names = [...namesIn(node.test)];
        visit(node.test, owner, scopes, node, guards);
        visit(node.consequent, owner, scopes, node, [...guards, ...names].slice(0, 8));
        if (node.alternate) visit(node.alternate, owner, scopes, node, [...guards, ...names.map((x) => 'not ' + x)].slice(0, 8));
        return;
      }
      case 'ConditionalExpression':
        branch('conditional', node.test, shows(node.consequent), node.consequent, owner, guards);
        if (shows(node.alternate)) addState({ k: 'conditional', on: equality(node.test)?.on ?? null, v: null, to: shows(node.alternate), l: line(node.alternate), d: owner, g: [...guards, ...[...namesIn(node.test)].map((x) => 'not ' + x)].slice(0, 8), otherwise: true });
        break;
      case 'JSXAttribute': {
        const name = node.name.name, value = node.value?.type === 'JSXExpressionContainer' ? literal(node.value.expression) : literal(node.value);
        if (KEY_ATTRS.has(name) && plainValue(value)) facts.ui.push({ a: name, v: value, l: line(node), d: owner, tag: parent?.name?.name ?? null });
        if (name === 'aria-label' && value) facts.ui.push({ a: 'label', v: labelDigest(value), l: line(node), d: owner, tag: parent?.name?.name ?? null });
        break;
      }
      case 'ObjectProperty': {
        // Render functions such as h('button', { 'data-cv-key': 'send' }).
        const name = keyName(node), value = literal(node.value);
        if (name !== 'id' && (KEY_ATTRS.has(name) || name === 'aria-label') && value) { if (name === 'aria-label') facts.ui.push({ a: 'label', v: labelDigest(value), l: line(node), d: owner, tag: null }); else if (plainValue(value)) facts.ui.push({ a: name, v: value, l: line(node), d: owner, tag: null }); }
        break;
      }
      case 'JSXElement': {
        const own = node.openingElement.name.name;
        if (/^(button|a|summary|label|[A-Z]\w*(Button|Link|Tab))$/.test(own ?? '')) { const t = node.children.filter((c) => c.type === 'JSXText').map((c) => c.value).join(' ').trim(); if (t) facts.ui.push({ a: 'label', v: labelDigest(t), l: line(node), d: owner, tag: own }); }
        const attr = (names) => node.openingElement.attributes.find((a) => names.includes(a.name?.name))?.value;
        if (/(Dialog|Modal|Drawer|Sheet|Popover|Overlay)$/.test(own ?? '')) { const open = attr(['open', 'isOpen', 'show', 'visible']); if (open) addState({ k: 'overlay', on: null, v: null, to: own, l: line(node), d: owner, g: [...guards, ...namesIn(open.expression)].slice(0, 8) }); }
        if (/(ErrorBoundary|Suspense)$/.test(own ?? '')) { const back = attr(['fallback', 'FallbackComponent']); addState({ k: 'boundary', on: null, v: null, to: shows(back?.expression) ?? pathOf(back?.expression) ?? own, l: line(node), d: owner, g: guards }); }
        if (routed && !seenRoutes.has(node) && node.openingElement.name.name === 'Route') jsxRoute(node, '/');
        break;
      }
      case 'BinaryExpression':
        if (isServer && node.operator === '===') {
          const value = literal(node.right) ?? literal(node.left);
          const other = literal(node.right) != null ? node.left : node.right;
          if (value?.startsWith('/') && (other.property?.name === 'pathname' || ['pathname', 'path'].includes(other.name) || (other.property?.name === 'url' && other.object?.name?.startsWith('req')))) facts.endpoints.push({ m: node.method ?? 'ANY', p: value, l: line(node), h: owner, mw: [], r: null, basis: 'static' });
        }
        break;
      case 'LogicalExpression': {
        if (node.operator === '&&') branch('conditional', node.left, shows(node.right), node.right, owner, guards);
        // `req.method === 'GET' && url.pathname === '/x'`: give the path check its method.
        const parts = [];
        const flat = (n) => { if (n.type === 'LogicalExpression' && n.operator === '&&') { flat(n.left); flat(n.right); } else parts.push(n); };
        flat(node);
        const verb = parts.map((p) => p.type === 'BinaryExpression' && p.left.property?.name === 'method' ? literal(p.right) : null).find(Boolean);
        if (verb) for (const p of parts) if (p.type === 'BinaryExpression') p.method = verb;
        break;
      }
      case 'ImportExpression': {
        const spec = literal(node.source);
        if (spec != null) facts.imports.push({ s: spec, l: line(node), k: 'dynamic' }); else facts.dynamic.push({ l: line(node), k: 'import' });
        break;
      }
      case 'MemberExpression': case 'OptionalMemberExpression': {
        const env = node.object, name = node.computed ? literal(node.property) : node.property.name;
        if (env.type === 'MemberExpression' && env.property.name === 'env' && (env.object.name === 'process' || env.object.type === 'MetaProperty') && /^[A-Z][A-Z0-9_]{1,80}$/.test(name ?? '') && !facts.env.some(([n]) => n === name)) facts.env.push([name, line(node)]);
        break;
      }
      case 'CallExpression': case 'OptionalCallExpression': call(node, owner, scopes); break;
      default:
    }
    for (const [k, child] of children(node)) {
      if (child.type === 'Identifier') {
        if ((node.type === 'MemberExpression' || node.type === 'OptionalMemberExpression') && k === 'property' && !node.computed) continue;
        if (['ObjectProperty', 'ObjectMethod', 'ClassMethod', 'ClassProperty', 'TSPropertySignature', 'TSEnumMember', 'TSMethodSignature'].includes(node.type) && k === 'key' && !node.computed) continue;
        if (['id', 'params', 'label'].includes(k)) continue;
        if (node.type === 'MemberExpression' && k === 'object' && !node.computed && knownRef(child.name, scopes) && child.name !== owner) { facts.refs.push([owner, child.name, node.property.name, line(child)]); continue; }
      }
      if (child.type === 'JSXIdentifier' && node.type === 'JSXAttribute') continue;
      visit(child, owner, scopes, node, guards);
    }
  };

  function call(node, owner, scopes) {
    const c = node.callee, args = node.arguments;
    if (/^(createMachine|Machine|setup|createStateMachine)$/.test(c.name ?? c.property?.name ?? '')) for (const a of args) if (a?.type === 'ObjectExpression') machine(a, owner, '', 0);
    if (c.type === 'Identifier' && /^set[A-Z]/.test(c.name) && plainValue(literal(args[0])) && NEXT.test(c.name[3].toLowerCase() + c.name.slice(4))) addState({ k: 'set', on: c.name[3].toLowerCase() + c.name.slice(4), v: literal(args[0]), to: null, l: line(node), d: owner, g: [] });
    if (c.type === 'Import') {
      const spec = literal(args[0]);
      if (spec != null) facts.imports.push({ s: spec, l: line(node), k: 'dynamic' }); else facts.dynamic.push({ l: line(node), k: 'import' });
      return;
    }
    const request = (method, urlNode) => {
      const template = urlTemplate(urlNode);
      const url = splitUrl(template);
      if (url) facts.requests.push({ m: method, p: url.path, ...(url.host ? { host: url.host } : {}), ...(url.base ? { base: true } : {}), l: line(node), d: owner });
      else if (urlNode && template == null) facts.dynamic.push({ l: line(node), k: 'request', d: owner });
    };
    const methodOf = (o) => (literal(prop(o, 'method')?.value) ?? 'GET').toUpperCase();
    if (c.type === 'Identifier') {
      if (c.name === 'require' && literal(args[0]) != null && !scopes.some((s) => s.has('require'))) facts.imports.push({ s: literal(args[0]), l: line(node), k: 'require' });
      if (FETCHERS.has(c.name) && !scopes.some((s) => s.has(c.name))) request(methodOf(args[1]), args[0]);
      return;
    }
    if (!/MemberExpression$/.test(c.type) || c.computed) return;
    const name = c.property.name, obj = unwrap(c.object);
    if (name === 'fetch' && ['window', 'globalThis', 'self'].includes(obj.name)) { request(methodOf(args[1]), args[0]); return; }
    const receiver = obj.type === 'Identifier' ? obj.name : null;
    const first = literal(args[0]);
    const last = unwrap(args.at(-1));
    const known = receiver && routers.has(receiver) && !scopes.some((s) => s.has(receiver));
    if (name === 'listen') {
      const port = unwrap(args[0]);
      const value = port?.type === 'NumericLiteral' ? port.value : port?.type === 'LogicalExpression' ? unwrap(port.right).value : null;
      if (Number(value) > 0) facts.listens.push({ port: Number(value), l: line(node) });
    }
    if (VERBS.has(name) && first?.startsWith('/') && args.length > 1 && (known || (receiver && ROUTER_NAME.test(receiver) && (isFn(last) || last.type === 'Identifier' || last.type === 'MemberExpression')))) {
      const chain = args.slice(1).flatMap((a) => a.type === 'ArrayExpression' ? a.elements : [a]).filter((a) => a && a.type !== 'ObjectExpression');
      const names = chain.map((a) => isFn(a) ? `line ${line(a)}` : handlerName(a) ?? 'unnamed');
      facts.endpoints.push({ m: name === 'all' ? 'ANY' : name.toUpperCase(), p: (routers.get(receiver)?.prefix ?? '') + first, l: line(node), r: receiver, mw: names.slice(0, -1), h: isFn(chain.at(-1)) ? owner : handlerName(chain.at(-1)), ...(isFn(chain.at(-1)) ? { inline: chain.at(-1).loc.end.line } : {}), basis: known ? 'static' : 'inferred' });
      return;
    }
    if (name === 'route' && args[0]?.type === 'ObjectExpression') {
      const url = literal(prop(args[0], 'url')?.value ?? prop(args[0], 'path')?.value);
      if (url?.startsWith('/')) facts.endpoints.push({ m: methodOf(args[0]), p: url, l: line(node), r: receiver, mw: [], h: handlerName(prop(args[0], 'handler')?.value), basis: known ? 'static' : 'inferred' });
      return;
    }
    if (known && ['use', 'route', 'register'].includes(name)) {
      const prefix = first ?? literal(prop(args[1], 'prefix')?.value) ?? '';
      for (const a of args) { const t = handlerName(a); if (t && a.type !== 'CallExpression') facts.mounts.push({ r: receiver, t: t.split('.')[0], member: t.split('.')[1] ?? null, p: prefix, l: line(node) }); }
    }
    if (VERBS.has(name) && receiver && CLIENTS.test(receiver) && !known) { request(name.toUpperCase(), args[0]); return; }
    if (PRISMA[name] && obj.type === 'MemberExpression' && /prisma|^db$|^tx$/i.test(obj.object.name ?? obj.object.property?.name ?? '')) facts.tables.push({ t: obj.property.name, op: PRISMA[name], l: line(node), d: owner, how: 'prisma' });
    const table = unwrap(args[0]);
    if (['from', 'insert', 'update', 'delete', 'innerJoin', 'leftJoin'].includes(name) && table?.type === 'Identifier' && (top.has(table.name) || bound.has(table.name))) facts.tables.push({ t: table.name, op: ['insert', 'update', 'delete'].includes(name) ? 'write' : 'read', l: line(node), d: owner, how: 'drizzle' });
  }

  for (const node of ast.program.body) {
    const d = node.type.startsWith('Export') ? node.declaration : node;
    if (!d) continue;
    if (d.type === 'VariableDeclaration') for (const v of d.declarations) visit(v, patternNames(v.id)[0] ?? null, [], d);
    else visit(d, d.id?.name ?? (node.type === 'ExportDefaultDeclaration' ? 'default' : null), [], node);
  }
  // Keep one reference per owner, name and member; the first line is enough to navigate.
  const seen = new Set();
  facts.refs = facts.refs.filter(([a, b, m]) => { const k = `${a}|${b}|${m}`; if (seen.has(k)) return false; seen.add(k); return true; });
  return facts;
}

/** Literal aliases and dev-server proxies from a Vite config. Computed values are left out. */
function viteSettings(node, facts) {
  const server = prop(node, 'server')?.value;
  for (const p of prop(server, 'proxy')?.value?.properties ?? []) {
    const prefix = keyName(p);
    const target = literal(p.value) ?? literal(prop(p.value, 'target')?.value);
    if (prefix?.startsWith('/') && target) facts.proxies.push({ p: prefix, port: Number(/:(\d{2,5})(?:\/|$)/.exec(target)?.[1]) || null, strip: !!prop(p.value, 'rewrite'), l: p.loc.start.line });
  }
  const alias = prop(prop(node, 'resolve')?.value, 'alias')?.value;
  for (const p of alias?.properties ?? []) {
    const name = keyName(p);
    let value = literal(p.value);
    if (value == null && p.value?.type === 'CallExpression') {
      const parts = [];
      const stack = [p.value];
      while (stack.length) { const x = stack.pop(); const s = literal(x); if (s != null) parts.unshift(s); for (const [, c] of children(x)) stack.push(c); }
      value = parts.length === 1 ? parts[0] : null;
    }
    if (name && value != null && !path.isAbsolute(value)) facts.aliases.push({ from: name, to: value.replace(/^\.\//, ''), l: p.loc.start.line });
    else if (name) facts.dynamic.push({ l: p.loc.start.line, k: 'alias' });
  }
}
