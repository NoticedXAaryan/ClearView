// `clearview setup`: look at a project and write a working clearview.config.mjs without asking questions.
// Detection is shared with `clearview scan` and the project map (src/project/), so all three agree. Nothing is started,
// and an address that was only guessed is labelled as a guess.
import fs from 'node:fs';
import path from 'node:path';
import { slug } from './util/common.mjs';
import { detectDatabases } from './map/index.mjs';
import { describeProject } from './project/packages.mjs';
import { inventorySync } from './project/inventory.mjs';

const describe = (root) => describeProject(root, inventorySync(root).files);

/** Web apps found in a project, with stable IDs and the addresses their own files declare. */
export function detectApps(root, project = describe(root)) {
  const byId = new Map(project.packages.map((p) => [p.id, p]));
  const apps = project.targets.filter((t) => t.kind === 'web' || (t.kind === 'api' && ['app', 'pages'].some((d) => fs.existsSync(path.join(root, t.dir, d))))).filter((t) => byId.get(t.package).membership !== 'excluded').map((t) => {
    const pkg = byId.get(t.package);
    const full = pkg.name ?? path.basename(path.resolve(root, t.dir));
    const port = t.ports[0] ?? null;
    return { target: t.id, full, name: full.replace(/^@[^/]+\//, ''), dir: t.dir, port: port?.port ?? null, portBasis: port?.basis ?? null, framework: t.router === 'next' ? 'next' : t.router ?? (t.kind === 'api' ? 'next' : 'auto'), router: t.router, ui: t.framework, confidence: t.confidence };
  });
  // Short names stay short. When two apps share one, use the scope, then the folder.
  const count = (key) => { const n = new Map(); for (const a of apps) n.set(key(a), (n.get(key(a)) ?? 0) + 1); return n; };
  const short = count((a) => slug(a.name)), scoped = count((a) => slug(a.full));
  for (const a of apps) {
    a.id = short.get(slug(a.name)) === 1 ? slug(a.name) : scoped.get(slug(a.full)) === 1 ? slug(a.full) : slug(a.dir);
    a.name = (a.id === slug(a.name) ? a.name : a.full.replace(/^@/, '').replace('/', ' ')).replace(/[-_]/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
    a.conflict = apps.filter((b) => b !== a && a.port && b.port === a.port).map((b) => b.full);
  }
  return apps.map(({ full, ...a }) => a);
}

export function renderConfig(root, apps, dbs) {
  const q = (s) => JSON.stringify(s);
  const appBlocks = apps.map((a) => `    {
      name: ${q(a.name)},
      id: ${q(a.id)},
${a.conflict?.length ? `      // Port ${a.port} is also claimed by ${a.conflict.join(', ')}. Check this address before capturing.\n` : a.portBasis === 'declared' ? '' : a.port ? `      // ${a.port} is the framework default, not a port declared in this project. Check it.\n` : '      // No port is declared in this project. Set the address your app uses.\n'}      baseUrl: 'http://localhost:${a.port ?? 3000}',
      discover: { dir: ${q(a.dir)}${['next', 'react-router', 'vue-router'].includes(a.framework) ? `, framework: ${q(a.framework)}` : ''} },
${['next', 'react-router', 'vue-router'].includes(a.framework) ? '' : `      // We found ${a.ui ?? 'a web app'} but no supported router. List the pages to capture.\n      screens: [{ name: 'Home', path: '/' }],\n`}      // params: { id: '1' },            // values for dynamic routes like /items/[id]
      // public: ['/login'],             // pages to capture signed out when auth is set
      // auth: 'user',                   // sign in with the profile below
      // screens: [{ name: 'Settings · Billing tab', path: '/settings?tab=billing' }],
    },`).join('\n');
  return `// Clear View config, written by \`clearview setup\`. Edit freely; docs: https://github.com/NoticedXAaryan/ClearView/blob/main/docs/configuration.md
// Secrets are read when Clear View runs ({ env: 'NAME' } or a git-ignored clearview.secrets.json); never write them here.
export default {
  name: ${q(path.basename(path.resolve(root)))},
  apps: [
${appBlocks || `    // No web app was found. You can still browse files, packages and connections with \`clearview serve\`.
    // To capture a site, add: { name: 'Web', id: 'web', baseUrl: 'http://localhost:<port>', screens: [{ name: 'Home', path: '/' }] },`}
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

/** What setup would do, without writing anything. An existing config is never merged into; new apps come as a fragment. */
export function previewSetup(root = process.cwd(), { apps: chosen } = {}) {
  const project = describe(root);
  const found = detectApps(root, project);
  const apps = chosen?.length ? found.filter((a) => chosen.includes(a.id) || chosen.includes(a.target)) : found;
  const existing = ['clearview.config.mjs', 'clearview.config.js', 'clearview.config.json'].find((f) => fs.existsSync(path.join(root, f))) ?? null;
  const dbs = detectDatabases(root);
  const text = renderConfig(root, apps, dbs);
  return {
    root, existing, apps, others: project.targets.filter((t) => !found.some((a) => a.target === t.id)).map((t) => ({ id: t.id, kind: t.kind, framework: t.framework, dir: t.dir })), conflicts: project.conflicts, diagnostics: project.diagnostics,
    writes: existing ? [] : ['clearview.config.mjs', '.gitignore'],
    ...(existing ? { fragment: text.slice(text.indexOf('  apps: ['), text.indexOf('  auth: {')).trimEnd(), note: `${existing} is left as it is. Copy what you need from this fragment.` } : { config: text }),
  };
}

const MARK_START = '<!-- clearview:start -->';
const MARK_END = '<!-- clearview:end -->';

export const AGENT_SECTION = `${MARK_START}
## Clear View (UI review and task pipeline)

This project uses [Clear View](https://github.com/NoticedXAaryan/ClearView). People leave notes on screenshots; each note
is a task for an agent. Codex makes images, icons and animation assets; Claude Code changes code.

- Find code before opening files: \`pnpm exec clearview project find "<name>"\`, then \`project explain <id>\` or \`project impact <file>\`. Answers are short, cite files and say what is unknown.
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

export function setup(root = process.cwd(), { agents = false, force = false, apps: chosen } = {}) {
  const file = path.join(root, 'clearview.config.mjs');
  const found = detectApps(root);
  const apps = chosen?.length ? found.filter((a) => chosen.includes(a.id) || chosen.includes(a.target)) : found;
  const dbs = detectDatabases(root);
  const exists = fs.existsSync(file);
  if (!exists || force) fs.writeFileSync(file, renderConfig(root, apps, dbs));
  const ignored = ensureGitignore(root);
  const docs = agents ? writeAgentDocs(root) : [];
  return { file, created: !exists || force, apps, dbs, ignored, docs };
}
