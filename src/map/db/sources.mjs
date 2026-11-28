// Live Postgres (information_schema + pg_catalog), Prisma schema files and Drizzle TypeScript table definitions.
import fs from 'node:fs';
import path from 'node:path';
import { createSchema, table as makeTable, finalizeSchema } from './model.mjs';
import { walk } from '../../util/common.mjs';

/** Read a live Postgres schema. Needs the optional `pg` package. Only reads catalog views; never table data. */
export async function schemaFromPostgres({ url, name = 'postgres', schemas = ['public'] }) {
  if (!url) throw new Error('Postgres source needs a connection URL (use { env: "DATABASE_URL" }).');
  let pg;
  try { pg = (await import('pg')).default; } catch { throw new Error('Reading a live Postgres database needs the optional "pg" package: pnpm add pg'); }
  const client = new pg.Client({ connectionString: url, statement_timeout: 20000, application_name: 'clear-view' });
  await client.connect();
  try {
    await client.query('SET default_transaction_read_only = on');
    const cols = await client.query(`
      SELECT c.table_schema, c.table_name, c.column_name, c.is_nullable, c.column_default,
             CASE WHEN c.data_type = 'USER-DEFINED' THEN c.udt_name WHEN c.data_type = 'ARRAY' THEN substr(c.udt_name, 2) || '[]' ELSE c.data_type END AS type
      FROM information_schema.columns c JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name
      WHERE c.table_schema = ANY($1) AND t.table_type = 'BASE TABLE'
      ORDER BY c.table_schema, c.table_name, c.ordinal_position`, [schemas]);
    const cons = await client.query(`
      SELECT con.contype, ns.nspname AS schema, rel.relname AS table_name, frel.relname AS ref_table, con.confdeltype,
             ARRAY(SELECT a.attname FROM unnest(con.conkey) WITH ORDINALITY k(n, i) JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.n ORDER BY k.i)::text[] AS columns,
             ARRAY(SELECT a.attname FROM unnest(con.confkey) WITH ORDINALITY k(n, i) JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.n ORDER BY k.i)::text[] AS ref_columns
      FROM pg_constraint con JOIN pg_class rel ON rel.oid = con.conrelid JOIN pg_namespace ns ON ns.oid = rel.relnamespace
      LEFT JOIN pg_class frel ON frel.oid = con.confrelid
      WHERE ns.nspname = ANY($1) AND con.contype IN ('p', 'u', 'f')`, [schemas]);
    const views = await client.query(`SELECT table_name FROM information_schema.views WHERE table_schema = ANY($1)`, [schemas]);
    const schema = createSchema({ name, dialect: 'postgres', source: `live database (${schemas.join(', ')})` });
    for (const r of cols.rows) {
      const key = r.table_name;
      if (!schema.tables.has(key)) schema.tables.set(key, makeTable(key, { schema: r.table_schema, source: 'database' }));
      schema.tables.get(key).columns.push({ name: r.column_name, type: r.type, nullable: r.is_nullable === 'YES', pk: false, unique: false, default: r.column_default?.slice(0, 60) ?? undefined });
    }
    const delMap = { c: 'cascade', n: 'set null', d: 'set default', r: 'restrict', a: 'no action' };
    for (const r of cons.rows) {
      const t = schema.tables.get(r.table_name);
      if (!t) continue;
      if (r.contype === 'p') { t.primaryKey = r.columns; for (const c of t.columns) if (r.columns.includes(c.name)) c.pk = true; }
      if (r.contype === 'u') { t.uniques.push(r.columns); if (r.columns.length === 1) { const c = t.columns.find((x) => x.name === r.columns[0]); if (c) c.unique = true; } }
      if (r.contype === 'f') t.foreignKeys.push({ columns: r.columns, table: r.ref_table, refColumns: r.ref_columns, onDelete: delMap[r.confdeltype] });
    }
    for (const v of views.rows) schema.views.add(v.table_name);
    return finalizeSchema(schema);
  } finally {
    await client.end().catch(() => {});
  }
}

/** Parse a Prisma schema file (models, @id, @unique, @relation, @@id, @@map, @map). */
export function schemaFromPrisma(file, { name, root } = {}) {
  const text = fs.readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '');
  const provider = text.match(/datasource\s+\w+\s*\{[^}]*provider\s*=\s*"(\w+)"/)?.[1] ?? 'unknown';
  const schema = createSchema({ name: name ?? 'prisma', dialect: provider === 'postgresql' ? 'postgres' : provider, source: root ? path.relative(root, file).split(path.sep).join('/') : file });
  const models = [...text.matchAll(/model\s+(\w+)\s*\{([^}]*)\}/g)];
  const modelNames = new Set(models.map((m) => m[1]));
  const enums = new Set([...text.matchAll(/enum\s+(\w+)\s*\{/g)].map((m) => m[1]));
  const tableName = new Map(models.map(([, n, body]) => [n, body.match(/@@map\("([^"]+)"\)/)?.[1] ?? n]));
  for (const [, model, body] of models) {
    const t = makeTable(tableName.get(model), { source: 'schema.prisma' });
    for (const line of body.split('\n').map((l) => l.trim()).filter(Boolean)) {
      if (line.startsWith('@@')) {
        let m;
        if ((m = line.match(/^@@id\(\[([^\]]+)\]/))) { t.primaryKey = m[1].split(',').map((s) => s.trim()); for (const c of t.columns) if (t.primaryKey.includes(c.name)) c.pk = true; }
        if ((m = line.match(/^@@unique\(\[([^\]]+)\]/))) t.uniques.push(m[1].split(',').map((s) => s.trim()));
        continue;
      }
      const m = line.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);
      if (!m) continue;
      const [, field, type, list, optional, attrs] = m;
      if (modelNames.has(type)) {
        const rel = attrs.match(/@relation\([^)]*fields:\s*\[([^\]]+)\][^)]*references:\s*\[([^\]]+)\]/);
        if (rel) t.foreignKeys.push({ columns: rel[1].split(',').map((s) => s.trim()), table: tableName.get(type), refColumns: rel[2].split(',').map((s) => s.trim()), onDelete: attrs.match(/onDelete:\s*(\w+)/)?.[1]?.toLowerCase() });
        continue; // relation fields are virtual
      }
      const colName = attrs.match(/@map\("([^"]+)"\)/)?.[1] ?? field;
      t.columns.push({ name: colName, type: (enums.has(type) ? `enum ${type}` : type).toLowerCase() + (list ? '[]' : ''), nullable: !!optional, pk: /@id\b/.test(attrs), unique: /@unique\b/.test(attrs), default: attrs.match(/@default\(([^)]*\)?)\)/)?.[1] });
      // Prisma field names in @relation(fields: …) refer to fields, not mapped columns.
      if (colName !== field) t.columns[t.columns.length - 1].field = field;
    }
    for (const fk of t.foreignKeys) fk.columns = fk.columns.map((f) => t.columns.find((c) => c.field === f)?.name ?? f);
    schema.tables.set(t.name, t);
  }
  return finalizeSchema(schema);
}

/**
 * Best-effort parse of Drizzle ORM table definitions in TypeScript (pgTable / sqliteTable / mysqlTable).
 * Prefer the SQL migrations drizzle-kit generates when they exist; this covers projects that only keep schema.ts.
 */
export function schemaFromDrizzle(dir, { name = 'drizzle', root, include = /schema|tables|db/i } = {}) {
  const files = fs.statSync(dir).isFile() ? [''] : walk(dir, (rel) => /\.(ts|js|mts|mjs)$/.test(rel) && include.test(rel));
  const base = fs.statSync(dir).isFile() ? dir : null;
  const schema = createSchema({ name, dialect: 'postgres', source: root ? path.relative(root, dir).split(path.sep).join('/') : dir });
  const varToTable = new Map();
  const pending = [];
  for (const rel of files) {
    const file = base ?? path.join(dir, rel);
    const text = fs.readFileSync(file, 'utf8');
    if (!/(pg|sqlite|mysql)Table\s*\(/.test(text)) continue;
    if (/sqliteTable\s*\(/.test(text)) schema.dialect = 'sqlite';
    if (/mysqlTable\s*\(/.test(text)) schema.dialect = 'mysql';
    const re = /(?:export\s+)?const\s+(\w+)\s*=\s*(?:pg|sqlite|mysql)Table\s*\(\s*["'`]([^"'`]+)["'`]\s*,\s*\{/g;
    let m;
    while ((m = re.exec(text))) {
      const [, varName, tableName] = m;
      // Find the matching closing brace of the columns object.
      let depth = 1, i = re.lastIndex;
      while (i < text.length && depth) { if (text[i] === '{') depth++; else if (text[i] === '}') depth--; i++; }
      const body = text.slice(re.lastIndex, i - 1);
      const t = makeTable(tableName, { source: rel || path.basename(file) });
      for (const cm of body.matchAll(/(\w+)\s*:\s*(\w+)\s*\(\s*(?:["'`]([^"'`]+)["'`])?([^)]*)\)((?:\s*\.\s*\w+\s*\((?:[^()]|\([^()]*\)|\([^()]*\([^()]*\)[^()]*\))*\))*)/g)) {
        const [, key, fn, colName, , chain] = cm;
        const col = { name: colName ?? key, type: fn.toLowerCase(), nullable: !/\.notNull\(\)|\.primaryKey\(\)/.test(chain), pk: /\.primaryKey\(\)/.test(chain), unique: /\.unique\(/.test(chain) };
        const ref = chain.match(/\.references\(\s*\(\)\s*(?::\s*\w+\s*)?=>\s*(\w+)\.(\w+)/);
        if (ref) pending.push({ t, col: col.name, varName: ref[1], refKey: ref[2] });
        const dflt = chain.match(/\.default(?:Now|Random)?\(([^)]*)\)/);
        if (dflt) col.default = dflt[1] || 'now()';
        t.columns.push({ ...col, key });
      }
      varToTable.set(varName, t);
      schema.tables.set(tableName, t);
    }
  }
  for (const p of pending) {
    const target = varToTable.get(p.varName);
    if (!target) continue;
    const refCol = target.columns.find((c) => c.key === p.refKey)?.name ?? p.refKey;
    p.t.foreignKeys.push({ columns: [p.col], table: target.name, refColumns: [refCol] });
  }
  for (const t of schema.tables.values()) for (const c of t.columns) delete c.key;
  return finalizeSchema(schema);
}
