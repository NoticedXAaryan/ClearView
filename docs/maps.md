# Maps

`clearview map` (part of `clearview up`) writes `.clearview/MAP.md`, `.clearview/map/map.json`, Mermaid files (`*.mmd`) and DBML files (`*.dbml`), and fills the diagrams in the gallery's Explore view.

## How pages connect

Built from the links on each captured page. Links that appear on most pages are folded into one "Navigation menu" node, so the diagram shows the paths that matter.

## Infrastructure

Treat this view as a starting point for investigation. A driver dependency suggests a connection to a database. A matching port suggests a possible service. To see what a browser requested in a particular run, open [Journeys](gallery.md). To confirm what happened inside a service, check that service’s own evidence. A [fixture run](simulation.md) can show the interface working while the service is offline.

Clear View reads, without running anything:

- `package.json` files: apps and libraries, frameworks, dev/start ports, database drivers, workspace links;
- `process.env` / `import.meta.env` names in code and `.env.example` files (names only);
- Dockerfiles (`EXPOSE`, base image, command) and Compose files (services, ports, `depends_on`, environment names);
- systemd `.service` and `.timer` units (what runs, schedules, dependencies, environment names);
- Caddyfiles (sites, snippets, reverse proxies; upstream ports are matched to apps);
- `vercel.json` / `vercel.ts` (crons, rewrites), pm2 `ecosystem.config.js`.

Add what cannot be discovered (third-party services, template instances) with `map.infra.nodes` and `map.infra.edges`.

## Databases

| Source | Config |
|---|---|
| Live Postgres | `{ type: 'postgres', url: { env: 'DATABASE_URL' } }` — needs `pg` (installed as an optional dependency); reads catalog views in a read-only session |
| SQL migrations | `{ type: 'sql', dir: 'migrations' }` — replays CREATE/ALTER/DROP/RENAME in file order; works with drizzle-kit and Prisma output |
| Prisma | `{ type: 'prisma', file: 'prisma/schema.prisma' }` |
| Drizzle | `{ type: 'drizzle', dir: 'src/db' }` — best effort from `pgTable` / `sqliteTable` / `mysqlTable` |

Tables are grouped into areas by name prefix (override with `groups: { billing: /^invoice|payment/ }` on a source). In the gallery, large schemas open by area; pick one table to see it with everything it links to.
