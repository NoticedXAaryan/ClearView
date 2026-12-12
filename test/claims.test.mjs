// Several processes share one review folder. Claims are exclusive and no note is lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { addComment, changeReview, loadReview, recoverReview, updateComment } from '../src/review/store.mjs';
import { approveTask, assignTask, claimNext, completeTask, dependencyCycles, nextTask, reopenTask, startTask, updateClaim } from '../src/agents/tasks.mjs';

function review(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-claims-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { dir: path.join(root, 'clearview-review'), meta: { galleryRel: '../.clearview' } };
}
const src = (p) => pathToFileURL(path.resolve('src', p)).href;
const run = (code) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; });
  child.on('close', (status) => (status ? reject(new Error(err)) : resolve(out.trim())));
});
const file = (dir) => path.join(dir, 'comments.json');
const expire = (dir, id) => { const data = JSON.parse(fs.readFileSync(file(dir), 'utf8')); data.comments.find((c) => c.id === id).claim.expiresAt = new Date(Date.now() - 1000).toISOString(); fs.writeFileSync(file(dir), JSON.stringify(data)); };

test('six processes race for one task: one claim, every concurrent reply survives', async (t) => {
  const { dir, meta } = review(t);
  const task = addComment(dir, { target: 'file:src/a.ts', text: 'Fix the total', owner: 'claude' }, meta);
  const start = Date.now() + 700;
  const results = await Promise.all(Array.from({ length: 6 }, (_, i) => run(`
    import { claimNext } from ${JSON.stringify(src('agents/tasks.mjs'))};
    import { updateComment } from ${JSON.stringify(src('review/store.mjs'))};
    const dir = ${JSON.stringify(dir)}, meta = { galleryRel: '../.clearview' };
    while (Date.now() < ${start}) {}
    const won = claimNext(dir, 'claude', meta);
    for (let n = 0; n < 5; n++) updateComment(dir, ${JSON.stringify(task.id)}, { reply: 'reply ${i}-' + n, author: 'p${i}' }, meta);
    console.log(won ? won.claim.id : 'none');`)));
  assert.equal(results.filter((r) => r !== 'none').length, 1, results.join());
  const saved = loadReview(dir).comments[0];
  assert.equal(saved.claim.id, results.find((r) => r !== 'none'));
  assert.equal(saved.replies.length, 30);
  assert.ok(!fs.existsSync(path.join(dir, '.comments.lock')));
  assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.tmp')));
});

test('claims: renew, release, expiry and an overtaken owner', (t) => {
  const { dir, meta } = review(t);
  const { id } = addComment(dir, { screen: 'web/home', text: 'Fix it', owner: 'claude' }, meta);
  const first = startTask(dir, id, 'claude', meta, { request: 'r1' }).claim;
  assert.equal(startTask(dir, id, 'claude', meta, { request: 'r1' }).claim.id, first.id, 'a replayed request returns the same claim');
  assert.throws(() => startTask(dir, id, 'codex', meta), { code: 'CLAIMED' });
  assert.throws(() => updateClaim(dir, id, 'renew', { agent: 'codex' }, meta), { code: 'STALE_CLAIM' });
  assert.ok(updateClaim(dir, id, 'renew', { claim: first.id, minutes: 300 }, meta).claim.expiresAt > first.expiresAt);
  assignTask(dir, id, 'codex', meta);
  assert.equal(loadReview(dir).comments[0].claim.by, 'claude', 'a new recommended owner does not take active work');
  expire(dir, id);
  assert.equal(nextTask(dir, 'codex', meta), null, 'expired work is not handed out silently');
  const second = startTask(dir, id, 'codex', meta).claim;
  assert.throws(() => completeTask(dir, id, { agent: 'claude', claim: first.id, note: 'late' }, meta), { code: 'STALE_CLAIM' });
  assert.throws(() => completeTask(dir, id, { agent: 'claude', note: 'late' }, meta), { code: 'STALE_CLAIM' });
  assert.ok(!loadReview(dir).comments[0].replies.length, 'a refused result leaves nothing behind');
  updateClaim(dir, id, 'release', { claim: second.id, note: 'need a decision' }, meta);
  const released = loadReview(dir).comments[0];
  assert.deepEqual([released.state, released.claim, released.claimedBy], ['todo', undefined, undefined]);
});

test('handing back twice, out of order or on a blocked task', (t) => {
  const { dir, meta } = review(t);
  const contract = addComment(dir, { target: 'openapi.json', text: 'Define the order contract', owner: 'claude', scope: ['openapi.json', '/etc/x', '../y'] }, meta);
  const ui = addComment(dir, { target: 'apps/store', text: 'Show the order', owner: 'codex', blockedBy: contract.id, contract: 'openapi.json' }, meta);
  assert.deepEqual(contract.scope, ['openapi.json'], 'scope stays inside the project');
  assert.equal(claimNext(dir, 'codex', meta), null);
  assert.throws(() => startTask(dir, ui.id, 'codex', meta), { code: 'BLOCKED', blockedBy: contract.id });
  const held = claimNext(dir, 'claude', meta, { snapshot: 's_1' });
  const done = { agent: 'claude', claim: held.claim.id, request: 'done-1', note: 'ready', handoff: { changed: ['openapi.json', 'C:/secret/x'], checks: [{ command: 'pnpm test', outcome: 'passed' }], next: 'Build the page' } };
  completeTask(dir, contract.id, done, meta);
  completeTask(dir, contract.id, done, meta);
  const saved = loadReview(dir).comments.find((c) => c.id === contract.id);
  assert.equal(saved.handoffs.length, 1);
  assert.deepEqual(saved.handoffs[0].changed, ['openapi.json']);
  assert.throws(() => completeTask(dir, contract.id, { agent: 'claude', note: 'again' }, meta), { code: 'WRONG_STATE' });
  assert.equal(claimNext(dir, 'codex', meta).id, ui.id, 'the dependent task is free once the contract is ready');
  assert.throws(() => approveTask(dir, ui.id, {}, meta), { code: 'CLAIMED' });
  assert.throws(() => approveTask(dir, contract.id, { attempt: 'old' }, meta), { code: 'STALE_CANDIDATE' });
  assert.equal(reopenTask(dir, contract.id, { note: 'One field is missing' }, meta).state, 'todo');
  assert.deepEqual(dependencyCycles([{ id: 'a', blockedBy: 'b' }, { id: 'b', blockedBy: 'a' }, { id: 'c' }]), [['a', 'b']]);
});

test('a damaged notes file is kept, never blanked, and can be restored', (t) => {
  const { dir, meta } = review(t);
  const note = addComment(dir, { screen: 'web/home', text: 'Keep me' }, meta);
  fs.writeFileSync(file(dir), '{"comments": [');
  assert.equal(loadReview(dir).unreadable, true);
  assert.throws(() => updateComment(dir, note.id, { reply: 'x' }, meta), { code: 'REVIEW_UNREADABLE' });
  assert.equal(fs.readFileSync(file(dir), 'utf8'), '{"comments": [', 'the damaged file is untouched');
  const r = recoverReview(dir, meta);
  assert.equal(r.notes, 1);
  assert.equal(fs.readFileSync(path.join(dir, r.kept), 'utf8'), '{"comments": [');
  assert.equal(loadReview(dir).comments[0].text, 'Keep me');
  assert.equal(recoverReview(dir, meta).recovered, false);
});

test('a crashed writer, a failed change and unwritable Markdown do not lose notes', async (t) => {
  const { dir, meta } = review(t);
  const note = addComment(dir, { screen: 'web/home', text: 'One' }, meta);
  const dead = await run('console.log(process.pid)');
  fs.writeFileSync(path.join(dir, '.comments.lock'), `${dead}:${Date.now()}:x`);
  updateComment(dir, note.id, { reply: 'after a crash' }, meta);
  const before = fs.readFileSync(file(dir), 'utf8');
  assert.throws(() => changeReview(dir, meta, (d) => { d.comments = []; throw new Error('stop'); }), /stop/);
  assert.equal(fs.readFileSync(file(dir), 'utf8'), before);
  fs.rmSync(path.join(dir, 'TASKS.md'));
  fs.mkdirSync(path.join(dir, 'TASKS.md'));
  const quiet = console.error; const said = []; console.error = (m) => said.push(m);
  try { updateComment(dir, note.id, { reply: 'saved anyway' }, meta); } finally { console.error = quiet; }
  assert.equal(loadReview(dir).comments[0].replies.length, 2);
  assert.match(said[0], /Notes are saved/);
  assert.throws(() => updateComment(dir, note.id, { reply: 'x', expected: 'an older time' }, meta), { code: 'STALE' });
});
