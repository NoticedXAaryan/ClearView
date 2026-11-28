// `clearview map`: database schemas + infrastructure → map/map.json, MAP.md, Mermaid (.mmd) and DBML files.
import fs from 'node:fs';
import path from 'node:path';
import { resolveSecret } from '../config.mjs';
import { schemaFromSqlDir } from './db/sql.mjs';
import { schemaFromPostgres, schemaFromPrisma, schemaFromDrizzle } from './db/sources.mjs';
import { erdMermaid, toDbml } from './db/model.mjs';
import { mapInfrastructure, infraMermaid } from './infra.mjs';
import { slug, writeJson, writeText, walk, log } from '../util/common.mjs';

/** Find schema sources automatically when the config does not list them. */
export function detectDatabases(root) {
  const found = [];
  for (const rel of walk(root, (r, name) => name === 'schema.prisma')) found.push({ type: 'prisma', file: rel });
  const sqlDirs = new Set(walk(root, (r) => r.endsWith('.sql') && /migrat|drizzle|schema|sql/i.test(r)).map((r) => path.posix.dirname(r)));
  for (const dir of sqlDirs) found.push({ type: 'sql', dir });
  return found;
}

async function readSource(src, config) {
  const root = config.root;
  const name = src.name ?? src.dir ?? src.file ?? src.type;
  switch (src.type) {
    case 'postgres': {
      const url = resolveSecret(src.url, config.baseDir);
      return schemaFromPostgres({ url, name: src.name ?? 'postgres', schemas: src.schemas });
    }
    case 'sql': case 'migrations': case 'drizzle-sql':
      return schemaFromSqlDir(path.resolve(root, src.dir), { name, dialect: src.dialect ?? 'postgres', root });
    case 'prisma':
      return schemaFromPrisma(path.resolve(root, src.file), { name, root });
    case 'drizzle':
      return schemaFromDrizzle(path.resolve(root, src.dir ?? src.file), { name, root });
    default:
      throw new Error(`Unknown database source type "${src.type}" (use postgres, sql, prisma or drizzle).`);
  }
}

export async function buildMap(config) {
  const conf = config.map ?? {};
  const out = path.join(config.outDir, 'map');
  fs.mkdirSync(out, { recursive: true });
  const sources = conf.databases ?? (conf.detect !== false ? detectDatabases(config.root) : []);
  const databases = [];
  const errors = [];
  for (const src of sources) {
    try {
      const schema = await readSource(src, config);
      if (src.groups) {
        for (const t of schema.tables) {
          const hit = Object.entries(src.groups).find(([, pat]) => (pat instanceof RegExp ? pat.test(t.name) : pat.includes(t.name)));
          if (hit) t.group = hit[0];
        }
      }
      schema.description = src.description ?? null;
      databases.push(schema);
      const base = slug(schema.name);
      writeText(path.join(out, `erd-${base}.mmd`), erdMermaid(schema));
      writeText(path.join(out, `erd-${base}.dbml`), toDbml(schema));
      log(`  database ${schema.name}: ${schema.tables.length} tables, ${schema.relations.length} relations (${schema.source})`);
    } catch (error) {
      errors.push({ source: src.name ?? src.type, error: error.message });
      log(`  database ${src.name ?? src.type}: ${error.message}`);
    }
  }
  let infra = null;
  if (conf.infra !== false) {
    const opts = conf.infra ?? {};
    infra = mapInfrastructure(path.resolve(config.root, opts.root ?? '.'), opts);
    infra.mermaid = infraMermaid(infra);
    writeText(path.join(out, 'infra.mmd'), infra.mermaid);
    log(`  infrastructure: ${infra.nodes.length} nodes, ${infra.edges.length} connections, ${infra.env.length} env var names`);
  }
  const map = { generatedAt: new Date().toISOString(), project: config.name, databases, infra, errors };
  writeJson(path.join(out, 'map.json'), map);
  writeText(path.join(config.outDir, 'MAP.md'), mapMarkdown(map));
  return map;
}

export function mapMarkdown(map) {
  const lines = [`# ${map.project}: infrastructure and data map`, '', `Generated ${map.generatedAt.slice(0, 16).replace('T', ' ')} by Clear View. Environment variables are listed by name only; values are never read.`, ''];
  if (map.infra) {
    lines.push('## Infrastructure', '', '```mermaid', map.infra.mermaid, '```', '', '| Name | Kind | Ports | Detail | Source |', '|---|---|---|---|---|');
    for (const n of map.infra.nodes) lines.push(`| ${n.label} | ${n.kind} | ${(n.ports ?? []).join(', ')} | ${(n.detail ?? '').replace(/\|/g, '/')} | \`${n.source ?? ''}\` |`);
    lines.push('', '### Connections', '');
    const label = (id) => map.infra.nodes.find((n) => n.id === id)?.label ?? id;
    for (const e of map.infra.edges) lines.push(`- ${label(e.from)} → ${label(e.to)}${e.label ? ` (${e.label})` : ''}`);
    lines.push('', '### Environment variable names', '', '| Variable | Used by | Declared in |', '|---|---|---|');
    for (const v of map.infra.env) lines.push(`| \`${v.name}\`${v.secret ? ' 🔒' : ''} | ${v.usedBy.join(', ')} | ${v.declaredIn.join(', ')} |`);
    lines.push('');
  }
  for (const db of map.databases) {
    lines.push(`## Database: ${db.name}`, '', `${db.dialect}, ${db.tables.length} tables, ${db.relations.length} relations, from \`${db.source}\`.`, '');
    if (db.tables.length <= 60) lines.push('```mermaid', erdMermaid(db), '```', '');
    else lines.push(`The full diagram has ${db.tables.length} tables; open the gallery's Map tab to browse it by area, or \`map/erd-${slug(db.name)}.mmd\`.`, '');
    lines.push('| Table | Area | Columns | References |', '|---|---|---|---|');
    for (const t of db.tables) lines.push(`| \`${t.name}\` | ${t.group} | ${t.columns.length} | ${db.relations.filter((r) => r.from === t.name).map((r) => `${r.columns.join(',')} → ${r.to}`).join('; ')} |`);
    lines.push('');
  }
  for (const e of map.errors ?? []) lines.push(`> Could not read ${e.source}: ${e.error}`);
  return lines.join('\n');
}
