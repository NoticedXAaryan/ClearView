// `clearview setup`: look at a project and write a working clearview.config.mjs without asking questions.
// Finds web apps (Next.js, Vite, Remix, Astro, SvelteKit, Nuxt, plain Node servers), their dev ports, schema files
// and deploy files. Optionally adds a Clear View section to the project's AGENTS.md and CLAUDE.md.
import fs from 'node:fs';
import path from 'node:path';
import { walk } from './util/common.mjs';
import { detectDatabases } from './map/index.mjs';

const FRAMEWORK_PORT = { next: 3000, vite: 5173, astro: 4321, '@sveltejs/kit': 5173, nuxt: 3000, '@remix-run/dev': 3000, 'react-scripts': 3000 };

export function detectApps(root) {
  const apps = [];
  for (const rel of walk(root, (r, name) => name === 'package.json')) {
    let pkg; try { pkg = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')); } catch { continue; }
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const framework = Object.keys(FRAMEWORK_PORT).find((f) => deps[f]);
    if (!framework) continue;
    const dir = path.posix.dirname(rel);
    const scripts = Object.values(pkg.scripts ?? {}).join(' ');
    const port = Number(scripts.match(/(?:--port[=\s]+|-p\s+|PORT=)(\d{2,5})/)?.[1] ?? FRAMEWORK_PORT[framework]);
    const name = (pkg.name ?? path.basename(path.resolve(root, dir))).replace(/^@[^/]+\//, '');
    apps.push({ name: name.replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase()), id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), dir, port, framework: framework === 'next' ? 'next' : framework === 'vite' ? 'react-router' : 'auto' });
  }
  // Same port twice (common when every app uses the framework default): number them so the config is valid.
  const used = new Set();
  for (const a of apps) { while (used.has(a.port)) a.port++; used.add(a.port); }
  return apps;
}

export function renderConfig(root, apps, dbs) {
  const q = (s) => JSON.stringify(s);
  const appBlocks = apps.map((a) => `    {
      name: ${q(a.name)},
      id: ${q(a.id)},
      baseUrl: 'http://localhost:${a.port}',
      discover: { dir: ${q(a.dir)}${a.framework !== 'auto' ? `, framework: ${q(a.framework)}` : ''} },
      // params: { id: '1' },            // values for dynamic routes like /items/[id]
      // public: ['/login'],             // pages to capture signed out when auth is set
      // auth: 'user',                   // sign in with the profile below
      // screens: [{ name: 'Settings · Billing tab', path: '/settings?tab=billing' }],
    },`).join('\n');
  return `// Clear View config, written by \`clearview setup\`. Edit freely; docs: https://github.com/NoticedXAaryan/ClearView/blob/main/docs/configuration.md
// Secrets are read when Clear View runs ({ env: 'NAME' } or a git-ignored clearview.secrets.json); never write them here.
export default {
  name: ${q(path.basename(path.resolve(root)))},
  apps: [
${appBlocks || `    { name: 'Web', id: 'web', baseUrl: 'http://localhost:3000', discover: { dir: '.' } },`}
  ],
  auth: {
    // user: { type: 'form', loginUrl: 'http://localhost:3000/login', username: { env: 'CLEARVIEW_USER' }, password: { env: 'CLEARVIEW_PASSWORD' } },
  },
  flows: [
    // { name: 'Sign up', app: ${q(apps[0]?.id ?? 'web')}, startPath: '/signup', run: async ({ step, click }) => { await step('Empty form'); } },
  ],
  map: {
    databases: [
${dbs.map((d) => `      ${JSON.stringify(d.type === 'prisma' ? { type: 'prisma', file: d.file } : { type: 'sql', dir: d.dir })},`).join('\n')}
      // { type: 'postgres', url: { env: 'DATABASE_URL' } },   // read a live schema (names and types only)
    ],
    infra: {},
  },
  agents: {
    // Who does what. Defaults: images/assets/animation → codex, code → claude, ideas → you.
    // roles: { asset: 'codex', motion: 'codex', design: 'claude', fix: 'claude', copy: 'claude', idea: 'human' },
  },
};
`;
}

const MARK_START = '<!-- clearview:start -->';
const MARK_END = '<!-- clearview:end -->';

export const AGENT_SECTION = `${MARK_START}
## Clear View (UI review and task pipeline)

This project uses [Clear View](https://github.com/NoticedXAaryan/ClearView). People leave notes on screenshots; each note
is a task for an agent. Codex makes images, icons and animation assets; Claude Code changes code.

- See the product: \`.clearview/index.json\` (every screen → route, source file, screenshot, findings) and \`.clearview/HEALTH.md\`.
- Get work: \`pnpm exec clearview tasks next --agent <codex|claude>\` prints a full brief (or use the \`clearview\` MCP server).
- Hand back: \`pnpm exec clearview tasks done <id> --agent <name> --note "what changed" [--output <file>]\`.
- Check your change: \`pnpm exec clearview capture --only "<screen name>"\`, then \`pnpm exec clearview build\`.
- Ask instead of guessing: \`pnpm exec clearview review reply <id> --text "question"\`.
- Never commit \`.clearview/\` or \`clearview.secrets.json\`; do commit \`clearview-review/\` (notes, tasks, delivered assets).
${MARK_END}`;

/** Add or refresh the Clear View block in AGENTS.md and CLAUDE.md (between markers, nothing else touched). */
export function writeAgentDocs(root) {
  const written = [];
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const file = path.join(root, name);
    const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const after = before.includes(MARK_START)
      ? before.replace(new RegExp(`${MARK_START}[\\s\\S]*?${MARK_END}`), AGENT_SECTION)
      : `${before}${before && !before.endsWith('\n') ? '\n' : ''}${before ? '\n' : ''}${AGENT_SECTION}\n`;
    if (after !== before) { fs.writeFileSync(file, after); written.push(name); }
  }
  return written;
}

export function ensureGitignore(root) {
  const gi = path.join(root, '.gitignore');
  const add = ['.clearview/', 'clearview.secrets.json'];
  const have = fs.existsSync(gi) ? fs.readFileSync(gi, 'utf8') : '';
  const missing = add.filter((l) => !have.split(/\r?\n/).includes(l));
  if (missing.length) fs.appendFileSync(gi, (have && !have.endsWith('\n') ? '\n' : '') + '# Clear View output and local secrets\n' + missing.join('\n') + '\n');
  return missing;
}

export function setup(root = process.cwd(), { agents = false, force = false } = {}) {
  const file = path.join(root, 'clearview.config.mjs');
  const apps = detectApps(root);
  const dbs = detectDatabases(root);
  const exists = fs.existsSync(file);
  if (!exists || force) fs.writeFileSync(file, renderConfig(root, apps, dbs));
  const ignored = ensureGitignore(root);
  const docs = agents ? writeAgentDocs(root) : [];
  return { file, created: !exists || force, apps, dbs, ignored, docs };
}
