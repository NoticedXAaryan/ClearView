// What one app needs before it runs, worked out from its own manifests. Nothing is installed, started or edited.
// Every item says whether it was declared, checked, unavailable or unknown, and only one next action is offered.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const major = (v) => String(v).replace(/^v/, '').split('.').map(Number);
/** Enough range checking for `engines.node`: >=, ^, ~, x-ranges and alternatives. Unknown syntax returns null. */
export function satisfies(version, range) {
  const v = major(version);
  const compare = (a, b) => { for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) - (b[i] ?? 0); return 0; };
  const one = (part) => {
    const m = /^(>=|<=|>|<|\^|~|=)?\s*v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?$/.exec(part.trim());
    if (!m) return null;
    const loose = m[3] == null || /[x*]/.test(m[3]);
    const b = [m[2], m[3], m[4]].map((x) => (x == null || /[x*]/.test(x) ? 0 : Number(x)));
    const c = compare(v, b);
    switch (m[1]) {
      case '>=': return c >= 0; case '>': return c > 0; case '<': return c < 0; case '<=': return c <= 0;
      case '^': return v[0] === b[0] && c >= 0;
      case '~': return v[0] === b[0] && (loose || v[1] === b[1]) && c >= 0;
      default: return v[0] === b[0] && (loose || v[1] === b[1]) && (m[4] == null || /[x*]/.test(m[4]) || v[2] === b[2]);
    }
  };
  const groups = String(range).split('||').map((g) => g.trim().replace(/(>=|<=|>|<|\^|~|=)\s+/g, '$1').split(/\s+/).map(one));
  if (groups.some((g) => g.length && g.every((x) => x === true))) return true;
  return groups.some((g) => g.includes(null)) ? null : false;
}

const listening = (url) => new Promise((resolve) => {
  const u = new URL(url);
  const socket = net.connect({ host: u.hostname.replace(/^\[|\]$/g, ''), port: Number(u.port) || (u.protocol === 'https:' ? 443 : 80) });
  const done = (ok) => { socket.destroy(); resolve(ok); };
  socket.setTimeout(1500, () => done(false));
  socket.once('connect', () => done(true));
  socket.once('error', () => done(false));
});
const isLocal = (url) => /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/.test(new URL(url).hostname);

/** `check` connects to local addresses only, and only when the person asked for it. */
export async function runbook(ctx, q, { target, check = false } = {}) {
  const { index } = q;
  const runnable = index.targets.filter((t) => ['web', 'api', 'worker', 'mobile', 'desktop', 'program'].includes(t.kind));
  const t = target ? index.targets.find((x) => x.id === target) ?? runnable.find((x) => x.package === q.scopeOf(target)?.package) : runnable.length === 1 ? runnable[0] : null;
  if (!t) return { schemaVersion: 1, snapshot: index.snapshot, error: { code: runnable.length ? 'choose-target' : 'nothing-to-run', message: runnable.length ? 'Choose the app you want to run.' : 'No app or service was detected. You can still browse files and packages.', candidates: runnable.map((x) => ({ id: x.id, name: index.packages.find((p) => p.id === x.package).name ?? x.dir, kind: x.kind })) } };
  const p = index.packages.find((x) => x.id === t.package);
  const root = index.packages.find((x) => x.id === (index.workspaces.find((w) => w.id === p.workspace) ? `pkg:${index.workspaces.find((w) => w.id === p.workspace).dir}` : p.id)) ?? p;
  const manager = index.workspaces.find((w) => w.id === p.workspace)?.manager ?? (index.locks.some((l) => l.endsWith('pnpm-lock.yaml')) ? 'pnpm' : index.locks.some((l) => l.endsWith('yarn.lock')) ? 'yarn' : 'npm');
  const items = [];
  const item = (name, status, detail, extra = {}) => items.push({ name, status, detail, ...extra });
  const has = (rel) => fs.existsSync(path.join(ctx.root, rel));
  if (p.ecosystem === 'node') {
    const range = p.engine ?? root.engine;
    const ok = range ? satisfies(process.version, range) : null;
    item('Node.js', !range ? 'unknown' : ok == null ? 'declared' : ok ? 'checked' : 'unavailable', range ? `This project asks for ${range}. This terminal runs ${process.version}.` : 'No version is declared.', { at: (p.engine ? p : root).manifest, ...(ok === false ? { blocking: true, fix: `Switch to a Node.js version that matches ${range}.` } : {}) });
    const declares = p.dependencies.some((d) => !d.local && d.scope !== 'peer');
    const installed = has(path.posix.join(p.dir, 'node_modules')) || has(path.posix.join(root.dir, 'node_modules'));
    if (declares || p.dependencies.length) item('Packages', installed ? 'checked' : 'unavailable', installed ? 'A node_modules folder is present. Its contents were not verified.' : 'Packages are not installed.', installed ? {} : { blocking: true, fix: 'Install the packages from the project root.', command: `${manager} install`, writes: true });
  } else item('Runtime', 'unknown', `Clear View does not check ${p.ecosystem} tools. Use the instructions in this project.`, { at: p.manifest });
  const settings = index.settings.filter((s) => s.usedBy[p.id]);
  for (const s of settings.slice(0, 20)) item(`Setting ${s.name}`, 'declared', s.declaredIn.length ? `Example in ${s.declaredIn[0]}. Its value is not read.` : 'Used in code with no example file. Its value is not read.', { at: s.usedBy[p.id][0] });
  const address = q.addressesOf(t)[0];
  const conflict = index.conflicts.find((c) => c.targets.includes(t.id));
  if (conflict) { const others = conflict.targets.filter((id) => id !== t.id).map((id) => index.packages.find((x) => x.id === index.targets.find((y) => y.id === id).package)); item('Port', 'declared', `${conflict.port} is also claimed by ${others.map((x) => x.name ?? x.dir).join(', ')}. Run one at a time, or give this app its own port.`, { at: t.ports[0]?.evidence?.path ?? p.manifest, conflict: true }); }
  const services = new Map();
  const visited = new Set([p.id]);
  const queue = [p.id];
  while (queue.length) { const id = queue.pop(); for (const d of index.declared) if (d.from === id && !visited.has(d.to)) { visited.add(d.to); queue.push(d.to); } }
  const ownerOf = new Map(index.files.map((f) => [f.path, f.owner]));
  for (const r of index.requests) if (visited.has(ownerOf.get(r.path)) && !r.test) for (const c of r.candidates) { const e = index.endpoints.find((x) => x.id === c); if (e.package !== p.id) services.set(e.package, r.match); }
  const app = ctx.apps.find((a) => a.dir === t.dir);
  const fixtures = ctx.apps.some((a) => a.fixtures && (a.dir === t.dir || a.id === app?.id));
  for (const [id, match] of services) {
    const s = index.packages.find((x) => x.id === id), st = index.targets.find((x) => x.package === id && x.kind === 'api');
    const url = st && q.addressesOf(st)[0]?.url;
    let status = 'declared', detail = `${s.name ?? s.dir} ${match === 'single' ? 'declares the routes this app calls' : 'may serve the routes this app calls'}.`;
    if (check && url && isLocal(url)) { const up = await listening(url); status = up ? 'checked' : 'unavailable'; detail = up ? `Something is listening at ${url}.` : `Nothing is listening at ${url}.`; }
    item(`Service ${s.name ?? s.dir}`, status, detail, { at: s.manifest, ...(status === 'unavailable' ? { blocking: !fixtures, fix: fixtures ? 'Use sample data while the service is unavailable.' : 'Start this service, then check again.', command: startCommand(index, s, manager) } : {}) });
  }
  for (const store of p.stack.datastores.filter((x) => x !== 'orm')) item(`Data store ${store}`, 'unknown', 'A driver is installed. Whether the database is reachable was not checked, and nothing was read from it.', { at: p.manifest, optional: true });
  if (check && address && isLocal(address.url)) { const up = await listening(address.url); item('App address', up ? 'checked' : 'unavailable', up ? `Something is listening at ${address.url}.${conflict ? ' It may be the other app that claims this port.' : ''}` : `Nothing is listening at ${address.url}.`, up ? {} : { fix: 'Start the app.', command: startCommand(index, p, manager) }); }
  const start = startCommand(index, p, manager);
  const first = items.find((i) => i.status === 'unavailable' && i.blocking) ?? items.find((i) => i.status === 'unavailable');
  return {
    schemaVersion: 1, snapshot: index.snapshot, target: t.id, name: p.name ?? p.dir, checkedAt: check ? new Date().toISOString() : null,
    answer: first ? `${first.name}: ${first.detail}` : start ? `Run ${start} from the project root.` : 'No start command is declared for this app.',
    items, start: start ? { command: start, at: `${p.manifest}:/scripts`, startsProcess: true } : null, address: address ?? null,
    sampleData: fixtures ? { available: true, command: 'clearview flows', detail: 'Journeys in this project can run with sample data and no service.' } : { available: false },
    stillWorks: ['Browse files, packages and connections', ...(fixtures ? ['Run journeys with sample data'] : []), 'Review saved screens'],
    unknown: address || t.kind !== 'web' ? [] : ['No address is declared. Add one before capturing screens.'],
    next: first ? { action: 'fix', text: first.fix ?? first.detail, command: first.command ?? null, writes: !!first.writes } : { action: check ? 'capture' : 'check', text: check ? 'Capture this app.' : 'Check local addresses.', command: null },
  };
}

function startCommand(index, p, manager) {
  const script = ['dev', 'start', 'serve'].find((s) => p.scripts.includes(s));
  if (!script || p.ecosystem !== 'node') return null;
  if (p.dir === '.') return `${manager} run ${script}`;
  if (!/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/i.test(p.name ?? '')) return null;
  return manager === 'pnpm' ? `pnpm --filter ${p.name} ${script}` : manager === 'yarn' ? `yarn workspace ${p.name} ${script}` : `npm run ${script} --workspace ${p.name}`;
}
