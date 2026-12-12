// Changed paths from local Git, kept apart by state. Reads only; never fetches, stages or writes.
import { spawnSync } from 'node:child_process';

const git = (root, args) => spawnSync('git', ['-c', 'core.quotepath=off', '-c', 'core.fsmonitor=false', ...args], { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 20000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });

function parseStatus(text) {
  const parts = text.split('\0');
  const list = [];
  for (let i = 0; i < parts.length - 1;) {
    const code = parts[i++];
    if (!code) continue;
    if (/^[RC]/.test(code)) list.push({ state: code[0] === 'R' ? 'renamed' : 'added', from: parts[i++], path: parts[i++] });
    else list.push({ state: { A: 'added', D: 'deleted' }[code[0]] ?? 'modified', path: parts[i++] });
  }
  return list;
}

/** Staged, unstaged and untracked changes, or everything since a commit you name. */
export function changedPaths(root, { since } = {}) {
  if (git(root, ['rev-parse', '--is-inside-work-tree']).stdout?.trim() !== 'true') return { available: false, reason: 'This folder is not in a Git repository. Name the changed files instead.', changes: [] };
  if (since != null) {
    if (!/^[\w./~^@{}-]{1,120}$/.test(since) || since.startsWith('-')) throw new Error('Use a branch, tag or commit name.');
    if (git(root, ['rev-parse', '--verify', '--quiet', `${since}^{commit}`]).status !== 0) throw new Error(`Git does not know "${since}".`);
  }
  const diff = (args, group) => { const r = git(root, ['diff', '--name-status', '-z', '-M', '--relative', '--no-ext-diff', ...args]); return r.status === 0 ? parseStatus(r.stdout).map((c) => ({ ...c, group })) : []; };
  const hasHead = git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).status === 0;
  const list = since ? diff([since], 'since') : [...(hasHead ? diff(['--cached'], 'staged') : diff(['--cached', '4b825dc642cb6eb9a060e54bf8d69288fbee4904'], 'staged')), ...diff([], 'unstaged')];
  const untracked = git(root, ['ls-files', '--others', '--exclude-standard', '-z']);
  if (untracked.status === 0) for (const p of untracked.stdout.split('\0').filter(Boolean)) list.push({ state: 'added', path: p, group: 'untracked' });
  const changes = [...new Map(list.map((c) => [`${c.group}|${c.path}`, c])).values()];
  return { available: true, since: since ?? null, branch: git(root, ['branch', '--show-current']).stdout?.trim() || null, revision: git(root, ['rev-parse', '--short', 'HEAD']).stdout?.trim() || null, changes };
}
