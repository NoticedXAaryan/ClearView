import { realpathSync } from 'node:fs';
import path from 'node:path';
import { loadManifest } from '../capture/capture.mjs';
import { rolesFor } from '../agents/tasks.mjs';
import { readJson } from '../util/common.mjs';
import { execFileSync } from 'node:child_process';
import { changeReview, loadReview, saveSnapshot } from '../review/store.mjs';

export function prototype(config, action, id, choice) {
  const task = loadReview(config.review.dir).comments.find((c) => c.id === id);
  if (!/^[a-zA-Z0-9_-]+$/.test(id ?? '') || !task) {
    throw new Error('Choose an existing review task ID.');
  }
  const git = (...args) => execFileSync('git', args, { cwd: config.root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }).trim();
  const repo = git('rev-parse', '--show-toplevel');
  const branch = 'clearview-preview/' + id;
  const dir = path.join(path.dirname(repo), path.basename(repo) + '-preview-' + id);
  if (action === 'start') {
    const base = git('symbolic-ref', '--short', 'HEAD');
    git('worktree', 'add', '--track', '-b', branch, dir, base);
    return `Preview from committed ${base}: ${dir}\nRun the app there on a separate port. Commit each independently reviewable change separately.`;
  }
  const base = git('rev-parse', '--abbrev-ref', branch + '@{upstream}');
  if (action === 'compare') {
    if (!task.screen || !task.device) throw new Error('Choose a task linked to a captured screen and device.');
    const outputRel = path.relative(realpathSync.native(repo), realpathSync.native(config.outDir));
    if (outputRel.startsWith('..') || path.isAbsolute(outputRel)) throw new Error('Prototype comparison requires a project-local gallery output directory.');
    const output = path.join(dir, outputRel);
    const staged = readJson(path.join(output, 'manifest.json'), null);
    const screen = staged?.screens?.find((s) => s.id === task.screen);
    const shot = screen?.shots?.[task.device];
    if (!shot?.file) throw new Error('Capture this screen and device in the preview worktree first.');
    const snapshot = saveSnapshot(output, config.outDir, shot, screen);
    if (!snapshot) throw new Error('Preview screenshot is unavailable.');
    changeReview(config.review.dir, { manifest: loadManifest(config), roles: rolesFor(config), galleryRel: path.relative(config.review.dir, config.outDir) }, (data) => {
      const current = data.comments.find((c) => c.id === id);
      if (!current) throw new Error('Review task was removed.');
      current.preview = { ...snapshot, branch };
      current.updatedAt = new Date().toISOString();
      return current;
    });
    return 'Preview screenshot saved. Open Compare captures on the task.';
  }
  if (action === 'inspect') {
    return [git('log', '--oneline', '--reverse', base + '..' + branch), git('diff', '--stat', base + '...' + branch)].filter(Boolean).join('\n') || 'No committed preview changes.';
  }
  if (action !== 'apply') throw new Error('Choose prototype start, compare, inspect or apply.');
  if (git('symbolic-ref', '--short', 'HEAD') !== base) throw new Error('Open the original branch before applying a prototype.');
  if (git('status', '--porcelain', '--untracked-files=no')) throw new Error('Commit or set aside tracked changes before applying the preview.');
  if (choice === 'all') return git('merge', '--no-edit', branch);
  if (!/^[0-9a-f]{7,40}$/i.test(choice ?? '')) throw new Error('Choose a preview commit hash or all.');
  const sha = git('rev-parse', '--verify', choice + '^{commit}');
  const candidates = git('rev-list', '--no-merges', base + '..' + branch).split('\n');
  if (!candidates.includes(sha)) throw new Error('Choose a non-merge commit from this preview.');
  return git('cherry-pick', sha);
}
