// Shared schema model. Every reader (SQL migrations, Postgres, Prisma, Drizzle) produces this shape:
// { name, dialect, source, tables: [{ name, schema, group, columns: [{ name, type, nullable, pk, unique, fk, default }] }],
//   relations: [{ from, to, columns, refColumns, nullable, unique, onDelete }], views: [] }

export function createSchema({ name, dialect, source }) {
  return { name, dialect, source, tables: new Map(), views: new Set() };
}

export function table(name, { schema = null, source = null } = {}) {
  return { name, schema, source, columns: [], foreignKeys: [], uniques: [], indexes: [], primaryKey: null };
}

/** Group tables into areas by their name prefix (finance_journal → finance), for readable diagrams. */
export function groupOf(name, all) {
  const parts = name.split(/[_.]/);
  if (parts.length > 1) {
    const prefix = parts[0];
    const siblings = all.filter((n) => n.startsWith(prefix + '_') || n === prefix);
    if (siblings.length >= 2) return prefix;
  }
  return 'core';
}

/** Convert the working Maps into plain arrays and derive relations. */
export function finalizeSchema(schema, { groups } = {}) {
  const tables = [...schema.tables.values()];
  const names = tables.map((t) => t.name);
  const relations = [];
  for (const t of tables) {
    for (const c of t.columns) {
      if (c.ref) t.foreignKeys.push({ columns: [c.name], table: c.ref.table, refColumns: c.ref.columns, onDelete: c.ref.onDelete });
      delete c.ref;
    }
    const seen = new Set();
    t.foreignKeys = t.foreignKeys.filter((fk) => { const k = fk.columns.join(',') + '>' + fk.table; if (seen.has(k)) return false; seen.add(k); return true; });
    for (const fk of t.foreignKeys) {
      for (const col of fk.columns) { const c = t.columns.find((x) => x.name === col); if (c) c.fk = `${fk.table}.${fk.refColumns.join(',')}`; }
      const cols = fk.columns.map((n) => t.columns.find((c) => c.name === n)).filter(Boolean);
      relations.push({
        from: t.name, to: fk.table, columns: fk.columns, refColumns: fk.refColumns, onDelete: fk.onDelete ?? null,
        nullable: cols.some((c) => c.nullable !== false),
        unique: (fk.columns.length === 1 && cols[0]?.unique) || (t.primaryKey && t.primaryKey.join() === fk.columns.join()) || (fk.columns.length === 1 && cols[0]?.pk && t.columns.filter((c) => c.pk).length === 1) || false,
        missing: !names.includes(fk.table),
      });
    }
  }
  const groupFn = typeof groups === 'function' ? groups : (n) => groupOf(n, names);
  return {
    name: schema.name, dialect: schema.dialect, source: schema.source, files: schema.files,
    tables: tables.map((t) => ({
      name: t.name, schema: t.schema, group: groupFn(t.name), source: t.source,
      columns: t.columns.map(({ name, type, nullable, pk, unique, fk, default: d }) => ({ name, type, nullable, pk: !!pk, unique: !!unique, fk: fk ?? null, default: d ?? null })),
      indexes: t.indexes,
    })).sort((a, b) => a.name.localeCompare(b.name)),
    relations,
    views: [...schema.views].sort(),
  };
}

const ident = (s) => String(s).replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1');
const typeIdent = (s) => String(s || 'unknown').replace(/\s+/g, '_').replace(/[^A-Za-z0-9_]/g, '').slice(0, 30) || 'unknown';

/** Mermaid erDiagram text for a schema (or a subset of its tables). */
export function erdMermaid(schema, { tables = schema.tables, columns = 'keys' } = {}) {
  const names = new Set(tables.map((t) => t.name));
  const lines = ['erDiagram'];
  for (const t of tables) {
    const cols = t.columns.filter((c) => columns === 'all' || c.pk || c.fk || c.unique);
    lines.push(`  ${ident(t.name)} {`);
    for (const c of cols.slice(0, 60)) lines.push(`    ${typeIdent(c.type)} ${ident(c.name)}${c.pk ? ' PK' : c.fk ? ' FK' : c.unique ? ' UK' : ''}`);
    if (!cols.length) lines.push('    _ _');
    lines.push('  }');
  }
  for (const r of schema.relations) {
    if (!names.has(r.from) || !names.has(r.to)) continue;
    const card = r.unique ? '|o--||' : r.nullable === false ? '}o--||' : '}o--o|';
    lines.push(`  ${ident(r.from)} ${card} ${ident(r.to)} : "${r.columns.join(', ').replace(/"/g, '')}"`);
  }
  return lines.join('\n');
}

/** DBML (dbdiagram.io, Apache-2.0 format) so the schema can be opened in other ERD tools. */
export function toDbml(schema) {
  const q = (s) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(s) ? s : `"${s}"`);
  const out = [];
  for (const t of schema.tables) {
    out.push(`Table ${q(t.name)} {`);
    for (const c of t.columns) {
      const settings = [c.pk && 'pk', c.unique && !c.pk && 'unique', c.nullable === false && !c.pk && 'not null'].filter(Boolean);
      out.push(`  ${q(c.name)} ${q(c.type.replace(/\s+/g, '_') || 'unknown')}${settings.length ? ` [${settings.join(', ')}]` : ''}`);
    }
    out.push('}', '');
  }
  for (const r of schema.relations) {
    if (r.missing) continue;
    out.push(`Ref: ${q(r.from)}.(${r.columns.map(q).join(', ')}) > ${q(r.to)}.(${r.refColumns.map(q).join(', ')})`);
  }
  return out.join('\n');
}
