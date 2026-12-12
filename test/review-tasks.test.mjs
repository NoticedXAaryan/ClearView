import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addComment, updateComment, deleteComment, addAttachment, loadReview, importComments, recordAttempt, saveSnapshot } from '../src/review/store.mjs';
import { routeNote, nextTask, startTask, completeTask, approveTask, reopenTask, taskBrief, referenceKind, listTasks } from '../src/agents/tasks.mjs';
import { normalizeConfig } from '../src/config.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'clearview-'));
const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

test('notes are validated, stored as JSON and mirrored to REVIEW.md and TASKS.md', () => {
  const dir = tmp();
  assert.throws(() => addComment(dir, { screen: 'a/b', text: '  ' }), /needs text/);
  assert.throws(() => addComment(dir, { text: 'x' }), /screen or a flow/);
  const c = addComment(dir, { screen: 'web/home', device: 'desktop', x: 1.4, y: -1, text: 'Fix the button', links: ['https://ok.test', 'javascript:alert(1)'] });
  assert.equal(c.x, 1); assert.equal(c.y, 0);
  assert.deepEqual(c.links, ['https://ok.test']);
  assert.equal(c.kind, 'fix'); assert.equal(c.owner, 'claude'); assert.equal(c.state, 'todo');
  assert.match(fs.readFileSync(path.join(dir, 'REVIEW.md'), 'utf8'), /Fix the button/);
  assert.match(fs.readFileSync(path.join(dir, 'TASKS.md'), 'utf8'), /Claude Code \(1\)/);
  updateComment(dir, c.id, { reply: 'on it', author: 'agent' });
  assert.equal(loadReview(dir).comments[0].replies[0].text, 'on it');
  addAttachment(dir, c.id, PNG, 'image/png');
  assert.equal(loadReview(dir).comments[0].attachments.length, 1);
  assert.throws(() => addAttachment(dir, c.id, PNG, 'text/html'), /PNG, JPEG/);
  deleteComment(dir, c.id);
  assert.equal(loadReview(dir).comments.length, 0);
  assert.equal(fs.readdirSync(path.join(dir, 'attachments')).length, 0);
});

test('area notes keep their box', () => {
  const dir = tmp();
  const c = addComment(dir, { screen: 's', text: 'this area', box: { x: 0.1, y: 0.2, w: 0.3, h: 2 } });
  assert.deepEqual(c.box, { x: 0.1, y: 0.2, w: 0.3, h: 1 });
});

test('fix decisions stay attached to one immutable result across recaptures and stale approvals', (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const gallery = path.join(dir, 'gallery');
  fs.mkdirSync(gallery);
  fs.writeFileSync(path.join(gallery, 'screen.png'), PNG);
  const shot = { file: 'screen.png', finalUrl: 'http://localhost/app', viewport: { width: 400, height: 850 }, overflowChecked: true, overflowPx: 50 };
  const meta = { galleryRel: 'gallery', manifest: { screens: [{ id: 'web/test', shots: { phone: shot } }] } };
  const task = addComment(dir, { screen: 'web/test', device: 'phone', text: 'Keep every column visible.' }, meta);
  completeTask(dir, task.id);
  const first = recordAttempt(dir, task.id, task.baseline, 'recapture', null, meta).attempts[0];
  fs.writeFileSync(path.join(gallery, 'screen.png'), Buffer.concat([PNG, Buffer.from('new')]));
  const candidate = { ...saveSnapshot(gallery, gallery, { ...shot, overflowPx: 0 }), branch: 'review-worktree' };
  const second = recordAttempt(dir, task.id, candidate, 'preview', first.id, meta).attempts.at(-1);
  assert.equal(second.comparison, 'Page overflow: 50px → 0px');
  assert.throws(() => updateComment(dir, task.id, { status: 'resolved', attempt: first.id }, meta), /no longer pending/);
  const accepted = updateComment(dir, task.id, { status: 'resolved', attempt: second.id }, meta).attempts.at(-1);
  assert.equal(accepted.decision.result, 'Accepted');
  assert.equal(accepted.candidate.branch, 'review-worktree');
  assert.notEqual(accepted.candidate.file, task.baseline.file);
  assert.throws(() => updateComment(dir, task.id, { status: 'resolved', attempt: second.id }, meta), /no longer pending/);
  assert.deepEqual(fs.readFileSync(path.join(gallery, task.baseline.file)), PNG);
});

test('notes route to the right agent from words, tags and mentions', () => {
  assert.deepEqual(routeNote('Add a hero illustration here'), { kind: 'asset', owner: 'codex' });
  assert.deepEqual(routeNote('The card should fade in smoothly'), { kind: 'motion', owner: 'codex' });
  assert.deepEqual(routeNote('Spacing is off, make it Pinterest worthy'), { kind: 'design', owner: 'claude' });
  assert.deepEqual(routeNote('Typo in the headline'), { kind: 'copy', owner: 'claude' });
  assert.deepEqual(routeNote('Button does nothing'), { kind: 'fix', owner: 'claude' });
  assert.deepEqual(routeNote('Button does nothing @codex'), { kind: 'fix', owner: 'codex' });
  assert.deepEqual(routeNote('anything #idea'), { kind: 'idea', owner: 'human' });
  assert.equal(referenceKind('https://www.pinterest.com/pin/1/'), 'Pinterest');
  assert.equal(referenceKind('https://dribbble.com/shots/1'), 'Dribbble');
});

test('the Codex → Claude pipeline: asset delivery opens a linked integration task', () => {
  const dir = tmp();
  const asset = addComment(dir, { screen: 'web/home', device: 'desktop', x: 0.5, y: 0.3, text: 'New hero illustration please' });
  const code = addComment(dir, { screen: 'web/home', device: 'desktop', text: 'Header overlaps on phones' });
  assert.equal(nextTask(dir, 'codex').id, asset.id);
  assert.equal(nextTask(dir, 'claude').id, code.id);
  startTask(dir, asset.id, 'codex');
  assert.equal(nextTask(dir, 'codex'), null);
  completeTask(dir, asset.id, { agent: 'codex', outputs: ['clearview-review/assets/x/hero.svg'], note: 'made it' });
  const all = loadReview(dir).comments;
  const follow = all.find((c) => c.parent === asset.id);
  assert.ok(follow, 'follow-up created');
  assert.equal(follow.owner, 'claude');
  assert.deepEqual(follow.inputs, ['clearview-review/assets/x/hero.svg']);
  assert.equal(all.find((c) => c.id === asset.id).state, 'done');
  completeTask(dir, code.id, { agent: 'claude', note: 'fixed' });
  assert.equal(loadReview(dir).comments.find((c) => c.id === code.id).state, 'review', 'code goes to a person for checking');
  reopenTask(dir, code.id, { note: 'still overlaps' });
  assert.equal(loadReview(dir).comments.find((c) => c.id === code.id).state, 'todo');
  approveTask(dir, code.id);
  assert.equal(loadReview(dir).comments.find((c) => c.id === code.id).status, 'resolved');
  assert.equal(listTasks(dir, { agent: 'claude', state: 'todo' }).length, 1);
});

test('briefs include where to look, references, style direction and the hand-back command', () => {
  const dir = tmp();
  const config = normalizeConfig({ name: 'T', apps: [{ name: 'Web', baseUrl: 'http://x', discover: { dir: 'web' } }], review: { dir } }, dir);
  const manifest = { screens: [{ id: 'web/home', app: 'Web', name: 'Home', url: 'http://x/', shots: { desktop: { file: 'shots/web/home-desktop.png' } } }], flows: [] };
  const c = addComment(dir, { screen: 'web/home', device: 'desktop', x: 0.25, y: 0.5, text: 'New hero image, make it Pinterest worthy', links: ['https://pin.it/abc'] });
  const brief = taskBrief(c, { config, manifest, index: { screens: [{ id: 'web/home', route: '/', sourceFile: 'web/app/page.tsx' }] } });
  for (const part of ['for Codex (asset)', '25% across', 'web/app/page.tsx', '[Pinterest reference]', 'make it Pinterest worthy', `clearview tasks done ${c.id} --agent codex`]) assert.ok(brief.includes(part), part);
});

test('browser exports merge without duplicates', () => {
  const dir = tmp();
  const n = importComments(dir, { comments: [{ id: 'c_a', screen: 's', text: 'one' }, { id: 'c_b', screen: 's', text: 'two' }] });
  assert.equal(n, 2);
  assert.equal(importComments(dir, { comments: [{ id: 'c_a', screen: 's', text: 'one' }] }), 0);
});
