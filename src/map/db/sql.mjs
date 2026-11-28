// Schema from SQL migrations (Postgres, SQLite, MySQL flavoured DDL, including drizzle-kit and Prisma output).
// Replays CREATE TABLE / ALTER TABLE / DROP TABLE / RENAME in file order and keeps the final shape.
import fs from 'node:fs';
import path from 'node:path';
import { walk } from '../../util/common.mjs';
import { createSchema, table as makeTable, finalizeSchema } from './model.mjs';

/** Remove comments, keep string literals intact. */
export function stripComments(sql) {
  let out = '', i = 0;
  while (i < sql.length) {
    const c = sql[i], n = sql[i + 1];
    if (c === "'" || c === '"' || c === '`') {
      const q = c; let j = i + 1;
      while (j < sql.length) { if (sql[j] === q) { if (sql[j + 1] === q) { j += 2; continue; } break; } j++; }
      out += sql.slice(i, j + 1); i = j + 1;
    } else if (c === '-' && n === '-') { while (i < sql.length && sql[i] !== '\n') i++; }
    else if (c === '/' && n === '*') { const end = sql.indexOf('*/', i + 2); i = end < 0 ? sql.length : end + 2; out += ' '; }
    else if (c === '$') {
      // Postgres dollar quoting ($$ … $$ or $tag$ … $tag$): skip bodies of functions/DO blocks.
      const m = sql.slice(i).match(/^\$[A-Za-z0-9_]*\$/);
      if (m) { const end = sql.indexOf(m[0], i + m[0].length); out += ' $body$ '; i = end < 0 ? sql.length : end + m[0].length; } else { out += c; i++; }
    } else { out += c; i++; }
  }
  return out;
}

/** Split on a separator character at parenthesis depth 0, outside quotes. */
export function splitTop(text, sep = ',') {
  const parts = []; let depth = 0, cur = '', q = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { cur += c; if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; cur += c; continue; }
    if (c === '(') depth++;
    if (c === ')') depth--;
    if (c === sep && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

const unquote = (s) => s?.trim().replace(/^["`[]|["`\]]$/g, '');
/** "schema"."table" → { schema, name } */
export function parseName(raw) {
  const parts = raw.trim().match(/("[^"]+"|`[^`]+`|\[[^\]]+\]|[^.\s]+)/g) ?? [];
  const clean = parts.map(unquote);
  return clean.length > 1 ? { schema: clean[0], name: clean[clean.length - 1] } : { schema: null, name: clean[0] };
}
const NAME = String.raw`(?:"[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|[\w$]+)(?:\s*\.\s*(?:"[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|[\w$]+))?`;
const nameList = (s) => splitTop(s).map((x) => unquote(x.trim().split(/\s+/)[0]));

function parseColumn(def) {
  const m = def.match(new RegExp(String.raw`^("[^"]+"|\x60[^\x60]+\x60|\[[^\]]+\]|[\w$]+)\s*(.*)$`, 's'));
  if (!m) return null;
  const name = unquote(m[1]);
  const rest = m[2];
  // Type: words up to the first constraint keyword, including (precision) and [] suffixes.
  const typeMatch = rest.match(/^((?:[\w$]+(?:\s*\([^)]*\))?(?:\s*\[\])*\s*)*?)(?=\b(?:NOT|NULL|PRIMARY|UNIQUE|DEFAULT|REFERENCES|CHECK|CONSTRAINT|GENERATED|COLLATE|AUTO_?INCREMENT|ON)\b|$)/is);
  const type = (typeMatch?.[1] ?? '').trim().replace(/\s+/g, ' ') || 'any';
  const col = { name, type: type.toLowerCase(), nullable: !/\bNOT\s+NULL\b/i.test(rest) && !/\bPRIMARY\s+KEY\b/i.test(rest), pk: /\bPRIMARY\s+KEY\b/i.test(rest), unique: /\bUNIQUE\b/i.test(rest) };
  const def2 = rest.match(/\bDEFAULT\s+((?:'[^']*'|\([^)]*\)|[^\s,]+)(?:\s*::\s*[\w ]+)?)/i);
  if (def2) col.default = def2[1].slice(0, 60);
  const ref = rest.match(new RegExp(String.raw`\bREFERENCES\s+(${NAME})\s*(?:\(([^)]*)\))?(.*)$`, 'is'));
  if (ref) col.ref = { table: parseName(ref[1]).name, columns: ref[2] ? nameList(ref[2]) : ['id'], onDelete: ref[3]?.match(/ON\s+DELETE\s+(CASCADE|SET NULL|SET DEFAULT|RESTRICT|NO ACTION)/i)?.[1]?.toLowerCase() };
  return col;
}

function parseTableConstraint(def, t) {
  const body = def.replace(/^CONSTRAINT\s+\S+\s+/i, '');
  let m;
  if ((m = body.match(/^PRIMARY\s+KEY\s*\(([^)]*)\)/i))) { for (const c of nameList(m[1])) { const col = t.columns.find((x) => x.name === c); if (col) { col.pk = true; col.nullable = false; } } t.primaryKey = nameList(m[1]); return true; }
  if ((m = body.match(/^UNIQUE\s*(?:KEY\s+\S+\s*)?\(([^)]*)\)/i))) { const cols = nameList(m[1]); if (cols.length === 1) { const col = t.columns.find((x) => x.name === cols[0]); if (col) col.unique = true; } t.uniques.push(cols); return true; }
  if ((m = body.match(new RegExp(String.raw`^FOREIGN\s+KEY\s*\(([^)]*)\)\s*REFERENCES\s+(${NAME})\s*(?:\(([^)]*)\))?(.*)$`, 'is')))) {
    t.foreignKeys.push({ columns: nameList(m[1]), table: parseName(m[2]).name, refColumns: m[3] ? nameList(m[3]) : ['id'], onDelete: m[4]?.match(/ON\s+DELETE\s+(CASCADE|SET NULL|SET DEFAULT|RESTRICT|NO ACTION)/i)?.[1]?.toLowerCase() });
    return true;
  }
  return /^(CHECK|EXCLUDE|INDEX|KEY|FULLTEXT|SPATIAL)\b/i.test(body);
}

/** Apply one SQL file's statements to a schema in place. */
export function applySql(schema, sql, source = 'sql') {
  const statements = splitTop(stripComments(sql).replace(/-->\s*statement-breakpoint/g, ''), ';');
  for (const raw of statements) {
    const st = raw.trim();
    let m;
    if ((m = st.match(new RegExp(String.raw`^CREATE\s+(?:(?:GLOBAL\s+|LOCAL\s+)?(?:TEMP|TEMPORARY)\s+|UNLOGGED\s+|VIRTUAL\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(${NAME})\s*\(([\s\S]*)\)[^)]*$`, 'i')))) {
      if (/^CREATE\s+VIRTUAL/i.test(st)) continue; // SQLite FTS tables
      const { schema: ns, name } = parseName(m[1]);
      const t = makeTable(name, { schema: ns, source });
      for (const def of splitTop(m[2])) {
        if (/^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|FOREIGN\s+KEY|CHECK|EXCLUDE|INDEX|KEY|FULLTEXT|SPATIAL)\b/i.test(def)) { parseTableConstraint(def, t); continue; }
        const col = parseColumn(def);
        if (col) t.columns.push(col);
      }
      schema.tables.set(name, t);
      continue;
    }
    if ((m = st.match(new RegExp(String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(${NAME})\s+([\s\S]*)$`, 'i')))) {
      const { name } = parseName(m[1]);
      const t = schema.tables.get(name);
      if (!t) continue;
      let am;
      if ((am = m[2].match(new RegExp(String.raw`^RENAME\s+TO\s+(${NAME})`, 'i')))) {
        const next = parseName(am[1]).name;
        schema.tables.delete(name); t.name = next; schema.tables.set(next, t);
        for (const other of schema.tables.values()) for (const fk of other.foreignKeys) if (fk.table === name) fk.table = next;
        for (const other of schema.tables.values()) for (const c of other.columns) if (c.ref?.table === name) c.ref.table = next;
        continue;
      }
      for (const action of splitTop(m[2])) {
        let a;
        if ((a = action.match(/^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?([\s\S]+)$/i)) && !/^ADD\s+(CONSTRAINT|PRIMARY|UNIQUE|FOREIGN|CHECK|INDEX|KEY)\b/i.test(action)) {
          const col = parseColumn(a[1]);
          if (col && !t.columns.some((c) => c.name === col.name)) t.columns.push(col);
        } else if ((a = action.match(/^ADD\s+([\s\S]+)$/i))) parseTableConstraint(a[1], t);
        else if ((a = action.match(/^DROP\s+(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?("[^"]+"|\x60[^\x60]+\x60|[\w$]+)/i)) && !/^DROP\s+(CONSTRAINT|DEFAULT|NOT)\b/i.test(action)) {
          const col = unquote(a[1]);
          t.columns = t.columns.filter((c) => c.name !== col);
          t.foreignKeys = t.foreignKeys.filter((fk) => !fk.columns.includes(col));
        } else if ((a = action.match(/^RENAME\s+(?:COLUMN\s+)?("[^"]+"|\x60[^\x60]+\x60|[\w$]+)\s+TO\s+("[^"]+"|\x60[^\x60]+\x60|[\w$]+)/i))) {
          const col = t.columns.find((c) => c.name === unquote(a[1]));
          if (col) col.name = unquote(a[2]);
        } else if ((a = action.match(/^ALTER\s+(?:COLUMN\s+)?("[^"]+"|[\w$]+)\s+(?:SET\s+DATA\s+)?TYPE\s+([\w ]+(?:\([^)]*\))?)/i))) {
          const col = t.columns.find((c) => c.name === unquote(a[1]));
          if (col) col.type = a[2].trim().toLowerCase().replace(/\s+using.*$/, '');
        } else if ((a = action.match(/^ALTER\s+(?:COLUMN\s+)?("[^"]+"|[\w$]+)\s+(SET|DROP)\s+NOT\s+NULL/i))) {
          const col = t.columns.find((c) => c.name === unquote(a[1]));
          if (col) col.nullable = a[2].toUpperCase() === 'DROP';
        }
      }
      continue;
    }
    if ((m = st.match(new RegExp(String.raw`^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(${NAME}(?:\s*,\s*${NAME})*)`, 'i')))) {
      for (const n of splitTop(m[1])) schema.tables.delete(parseName(n).name);
      continue;
    }
    if ((m = st.match(new RegExp(String.raw`^CREATE\s+(UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(?:${NAME}\s+)?ON\s+(?:ONLY\s+)?(${NAME})\s*(?:USING\s+\w+\s*)?\(([^)]*)\)`, 'i')))) {
      const t = schema.tables.get(parseName(m[2]).name);
      if (t) {
        const cols = nameList(m[3]);
        t.indexes.push({ columns: cols, unique: !!m[1] });
        if (m[1] && cols.length === 1) { const c = t.columns.find((x) => x.name === cols[0]); if (c) c.unique = true; }
      }
      continue;
    }
    if ((m = st.match(new RegExp(String.raw`^CREATE\s+(?:OR\s+REPLACE\s+)?(?:MATERIALIZED\s+)?VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?(${NAME})`, 'i')))) {
      schema.views.add(parseName(m[1]).name);
    }
  }
  return schema;
}

/** Read every .sql file in a folder (sorted by name, the usual migration order). */
export function schemaFromSqlDir(dir, { name, dialect = 'postgres', root } = {}) {
  const schema = createSchema({ name: name ?? path.basename(dir), dialect, source: root ? path.relative(root, dir).split(path.sep).join('/') : dir });
  const files = walk(dir, (rel) => rel.endsWith('.sql')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const rel of files) applySql(schema, fs.readFileSync(path.join(dir, rel), 'utf8'), rel);
  schema.files = files.length;
  return finalizeSchema(schema);
}
