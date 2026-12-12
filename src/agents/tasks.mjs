// The agent pipeline. Every review note is also a task with a kind, an owner and a state:
//
//   note (person, in the gallery) ──► task  kind: fix | design | asset | motion | copy | idea
//                                        owner: by role (default: assets → codex, code → claude, ideas → human)
//   codex:  asset/motion-asset tasks → makes the image/icon/animation → `done --output file`
//           └─► Clear View opens a follow-up "integrate" task for claude, linked to the asset
//   claude: code tasks → changes the code → `done` → recaptures the screen for review
//   human:  reviews the before/after in the gallery → resolves, or reopens with a reply
//
// States: todo → doing → review → done (reopen goes back to todo). Everything lives in clearview-review/comments.json,
// with TASKS.md written next to it, so any tool (or person) can read it without Clear View.
import path from 'node:path';
import { loadReview, changeReview } from '../review/store.mjs';
import { readJson, shortId, writeJson } from '../util/common.mjs';

export const DEFAULT_ROLES = {
  // Which agent owns each kind of work. Change in config: agents: { roles: { design: 'codex' } }
  roles: { asset: 'codex', motion: 'codex', design: 'claude', fix: 'claude', copy: 'claude', idea: 'human' },
  agents: {
    codex: { label: 'Codex', strengths: 'images, illustrations, icons, visual assets, animation assets (Lottie/SVG), moodboards' },
    claude: { label: 'Claude Code', strengths: 'code changes, layout and styling, wiring assets into the product, tests and verification' },
    antigravity: { label: 'Antigravity', strengths: 'browser-assisted review and implementation' },
    human: { label: 'You', strengths: 'decisions, taste, approvals' },
  },
  // Asset tasks automatically get a follow-up task for the developer agent to put the asset into the product.
  integrateAssetsWith: 'claude',
};

const routingFile = (config) => path.join(config.review.dir, 'agents.json');
export function rolesFor(config) {
  const configured = config.agents ?? {};
  const local = config.review?.dir ? readJson(routingFile(config), {}) ?? {} : {};
  const registrations = { ...DEFAULT_ROLES.agents, ...configured.agents, ...local.agents };
  return {
    ...DEFAULT_ROLES, ...configured,
    roles: { ...DEFAULT_ROLES.roles, ...configured.roles, ...local.roles },
    agents: Object.fromEntries(Object.entries(registrations).map(([id, agent]) => [
      id, { label: agent?.label ?? id, strengths: agent?.strengths ?? '' },
    ])),
  };
}

export function updateAgentRouting(config, input) {
  const settings = readJson(routingFile(config), {});
  const current = rolesFor(config);
  if (input.agent) {
    const { id, label, strengths = '' } = input.agent;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,29}$/.test(id) || ['all', 'me', 'constructor', 'prototype'].includes(id)) {
      throw new Error('Use an agent ID with up to 30 lowercase letters, numbers or hyphens.');
    }
    if (Object.hasOwn(current.agents, id)) throw new Error('That agent ID is already registered.');
    if (typeof label !== 'string' || !label.trim() || label.length > 60 || typeof strengths !== 'string' || strengths.length > 240) {
      throw new Error('Give the agent a name of up to 60 characters and a short description.');
    }
    settings.agents = { ...settings.agents, [id]: { label: label.trim(), strengths: strengths.trim() } };
  } else {
    const { kind, owner } = input;
    if (!Object.hasOwn(DEFAULT_ROLES.roles, kind) || !Object.hasOwn(current.agents, owner)) throw new Error('Choose a known task type and agent.');
    settings.roles = { ...settings.roles, [kind]: owner };
  }
  writeJson(routingFile(config), settings);
  return rolesFor(config);
}

export const KIND_WORDS = [
  ['asset', /\b(image|images|photo|picture|illustration|icon|icons|logo|banner|hero image|background image|artwork|graphic|asset|assets|mockup|thumbnail|avatar|sticker|svg|png|lottie)\b/i],
  ['motion', /\b(animat\w*|transition|motion|hover effect|micro-?interaction|easing|bounce|fade|slide in|parallax)\b/i],
  ['copy', /\b(wording|copy|text says|typo|spelling|rename|label|headline|microcopy|translate)\b/i],
  ['design', /\b(colou?r|spacing|padding|margin|font|typography|layout|align\w*|contrast|look|style|pinterest|dribbble|behance|awwwards|modern|clean|premium|polish\w*|brand)\b/i],
  ['idea', /\b(idea|maybe|what if|consider|could we|nice to have|someday)\b/i],
];

/** Infer kind and owner from the note text, tags (#asset) and mentions (@codex, @claude). */
export function routeNote(text, { kind, owner } = {}, roles = DEFAULT_ROLES) {
  const tag = text.match(/#(fix|design|asset|motion|copy|idea)\b/i)?.[1]?.toLowerCase();
  const k = kind ?? tag ?? KIND_WORDS.find(([, re]) => re.test(text))?.[0] ?? 'fix';
  const roster = roles.agents ?? DEFAULT_ROLES.agents;
  const mention = [...text.matchAll(/(?:^|\s)@([a-z][a-z0-9-]*)\b/gi)].map((m) => m[1].toLowerCase())
    .find((id) => id === 'me' || Object.hasOwn(roster, id) || Object.values(roles.roles ?? {}).includes(id));
  const o = owner ?? (mention === 'me' ? 'human' : mention) ?? roles.roles?.[k] ?? DEFAULT_ROLES.roles[k] ?? 'claude';
  return { kind: k, owner: o };
}

/** Reference links worth calling out to agents (moodboards and design galleries). */
export function referenceKind(url) {
  const host = (() => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } })();
  if (/pinterest\./.test(host) || host === 'pin.it') return 'Pinterest';
  if (/dribbble\.com$/.test(host)) return 'Dribbble';
  if (/behance\.net$/.test(host)) return 'Behance';
  if (/awwwards\.com$/.test(host)) return 'Awwwards';
  if (/mobbin\.com$/.test(host)) return 'Mobbin';
  if (/figma\.com$/.test(host)) return 'Figma';
  if (/lazyweb|land-book|godly\.website|siteinspire/.test(host)) return 'Design gallery';
  return null;
}

export function ensureTask(c, roles = DEFAULT_ROLES) {
  if (!c.kind || !c.owner) Object.assign(c, routeNote(c.text, { kind: c.kind, owner: c.owner }, roles));
  c.state ??= c.status === 'resolved' ? 'done' : 'todo';
  c.log ??= [];
  c.outputs ??= [];
  return c;
}

const ORDER = { todo: 0, doing: 1, review: 2, done: 3 };

export function listTasks(dir, { agent, state, roles } = {}) {
  const data = loadReview(dir);
  return data.comments.map((c) => ensureTask(c, roles)).filter((c) => (!agent || c.owner === agent) && (!state || c.state === state))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.blockedBy ? 1 : 0) - (b.blockedBy ? 1 : 0) || a.createdAt.localeCompare(b.createdAt));
}

const CLAIM_MINUTES = 120;
const now = () => new Date().toISOString();
const conflict = (message, code, extra = {}) => Object.assign(new Error(message), { code, status: 409, ...extra });
export const claimActive = (c, at = Date.now()) => c.state === 'doing' && !!c.claim && Date.parse(c.claim.expiresAt) > at;
const finished = (c) => c.state === 'done' || c.state === 'review';

function mutate(dir, id, meta, fn) {
  return changeReview(dir, meta, (data) => {
    const c = data.comments.find((x) => x.id === id);
    if (!c) throw conflict(`No task ${id}`, 'NOT_FOUND', { status: 404 });
    ensureTask(c, meta.roles);
    const result = fn(c, data);
    c.updatedAt = now();
    return result ?? c;
  });
}

/** Tasks that wait for each other, so a person can break the loop. */
export function dependencyCycles(tasks) {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const cycles = new Map();
  for (const t of tasks) {
    const seen = [];
    for (let x = t; x; x = byId.get(x.blockedBy)) {
      if (seen.includes(x.id)) { const loop = seen.slice(seen.indexOf(x.id)).sort(); cycles.set(loop.join(), loop); break; }
      seen.push(x.id);
    }
  }
  return [...cycles.values()];
}
const blocker = (c, data) => { const b = c.blockedBy && data.comments.find((x) => x.id === c.blockedBy); return b && !finished(ensureTask(b)) ? b : null; };

/** The next waiting task, without claiming it. */
export function nextTask(dir, agent, meta = {}) {
  const data = loadReview(dir);
  data.comments.forEach((c) => ensureTask(c, meta.roles));
  return data.comments.find((c) => c.owner === agent && c.state === 'todo' && !blocker(c, data)) ?? null;
}

function claim(c, agent, { minutes, request, snapshot } = {}) {
  const length = Math.min(24 * 60, Math.max(1, Number(minutes) || CLAIM_MINUTES));
  c.state = 'doing';
  c.claimedBy = agent;
  c.claim = { id: shortId('claim'), by: agent, at: now(), expiresAt: new Date(Date.now() + length * 60000).toISOString(), minutes: length, ...(request ? { request: String(request).slice(0, 80) } : {}) };
  if (snapshot) c.baseSnapshot = snapshot;
  c.log.push({ at: now(), by: agent, text: 'started' });
}

/** Choose and claim the next task in one step, so two agents never receive the same one. */
export function claimNext(dir, agent, meta = {}, options = {}) {
  // Avoid taking the write lock when there is nothing to do.
  if (!options.request && !nextTask(dir, agent, meta)) return null;
  let found = null;
  changeReview(dir, meta, (data) => {
    data.comments.forEach((c) => ensureTask(c, meta.roles));
    found = options.request ? data.comments.find((c) => claimActive(c) && c.claim.request === options.request && c.claim.by === agent) ?? null : null;
    if (found) return found; // the same request replayed after a lost reply
    found = data.comments.find((c) => c.owner === agent && c.state === 'todo' && !blocker(c, data)) ?? null;
    if (found) { claim(found, agent, options); found.updatedAt = now(); }
    return found;
  });
  return found;
}

/** Claim one task. Active work is never taken over silently; an expired claim can be. */
export function startTask(dir, id, agent, meta = {}, options = {}) {
  return mutate(dir, id, meta, (c, data) => {
    if (claimActive(c)) {
      if (c.claim.by === agent && (!options.request || options.request === c.claim.request)) return c;
      throw conflict(`${c.claim.by} is working on this until ${c.claim.expiresAt}. Ask them to release it, or choose another task.`, 'CLAIMED', { claimedBy: c.claim.by, expiresAt: c.claim.expiresAt });
    }
    if (finished(c)) throw conflict(`This task is already ${c.state === 'done' ? 'done' : 'ready to check'}. Reopen it before starting again.`, 'WRONG_STATE');
    const wait = blocker(c, data);
    if (wait) throw conflict(`This task waits for ${wait.id}. You can still read both briefs.`, 'BLOCKED', { blockedBy: wait.id });
    if (c.claim && c.claim.by !== agent) c.log.push({ at: now(), by: agent, text: `took over after ${c.claim.by}'s claim expired` });
    claim(c, agent, options);
  });
}

/** Extend or give back a claim. Only its holder can do either. */
export function updateClaim(dir, id, action, { agent, claim: held, minutes, note } = {}, meta = {}) {
  return mutate(dir, id, meta, (c) => {
    if (c.state !== 'doing' || !c.claim) throw conflict('Nobody holds this task.', 'NOT_CLAIMED');
    if (held ? held !== c.claim.id : c.claim.by !== agent) throw conflict(`${c.claim.by} holds this task now. Your claim is no longer current.`, 'STALE_CLAIM', { claimedBy: c.claim.by });
    if (action === 'renew') {
      if (!claimActive(c)) throw conflict('This claim expired. Claim the task again before continuing.', 'EXPIRED');
      c.claim.expiresAt = new Date(Date.now() + Math.min(24 * 60, Math.max(1, Number(minutes) || c.claim.minutes || CLAIM_MINUTES)) * 60000).toISOString();
      c.claim.renewedAt = now();
    } else if (action === 'release') {
      c.log.push({ at: now(), by: c.claim.by, text: `released${note ? `: ${String(note).slice(0, 300)}` : ''}` });
      c.state = 'todo'; delete c.claim; delete c.claimedBy;
    } else throw new Error('Choose renew or release.');
  });
}

const cleanPaths = (list) => [...new Set((Array.isArray(list) ? list : []).map((p) => String(p).replaceAll('\\', '/').replace(/^\.\//, '')).filter((p) => p && !/^([a-z]:)?\//i.test(p) && !p.split('/').includes('..')))].slice(0, 100);
function cleanHandoff(h) {
  if (!h || typeof h !== 'object') return null;
  const text = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : undefined);
  const value = {
    changed: cleanPaths(h.changed), checks: (Array.isArray(h.checks) ? h.checks : []).slice(0, 20).map((c) => ({ command: text(c?.command, 200), outcome: ['passed', 'failed', 'skipped', 'not-run'].includes(c?.outcome) ? c.outcome : 'not-run', ...(text(c?.detail, 300) ? { detail: text(c.detail, 300) } : {}) })).filter((c) => c.command),
    decisions: text(h.decisions, 1000), risks: text(h.risks, 1000), next: text(h.next, 500),
  };
  return value.changed.length || value.checks.length || value.decisions || value.risks || value.next ? JSON.parse(JSON.stringify(value)) : null;
}

/**
 * Finish a task. Asset tasks with outputs open a linked "integrate" task for the developer agent.
 * Code tasks move to "review" so a person checks the recapture; pass { final: true } to close outright.
 */
export function completeTask(dir, id, { agent, note, outputs = [], final = false, claim: held, request, handoff, snapshot } = {}, meta = {}) {
  const roles = meta.roles ?? DEFAULT_ROLES;
  return mutate(dir, id, meta, (c, data) => {
    const by = agent ?? c.owner;
    if (request && c.lastRequest === request) return c; // the same hand-back sent twice
    if (held && c.claim?.id !== held) throw conflict(c.claim ? `${c.claim.by} holds this task now. Your result was not recorded.` : 'This claim is no longer current. Your result was not recorded.', 'STALE_CLAIM', { claimedBy: c.claim?.by ?? null });
    if (c.claim && c.state === 'doing' && !held && agent && c.claim.by !== agent) throw conflict(`${c.claim.by} holds this task. Your result was not recorded.`, 'STALE_CLAIM', { claimedBy: c.claim.by });
    if (finished(c) && !final) throw conflict(`This task is already ${c.state === 'done' ? 'done' : 'ready to check'}. Reopen it to hand back another result.`, 'WRONG_STATE');
    c.outputs = [...new Set([...(c.outputs ?? []), ...outputs.map((p) => p.replace(/\\/g, '/'))])];
    c.log.push({ at: now(), by, text: note ? `done: ${note}` : 'done' });
    if (note) c.replies = [...(c.replies ?? []), { author: by, text: note, at: now() }];
    const details = cleanHandoff(handoff);
    if (details) (c.handoffs ??= []).push({ at: now(), by, ...details, ...(snapshot ? { snapshot } : {}) });
    if (request) c.lastRequest = String(request).slice(0, 80);
    delete c.claim;
    const isAsset = c.kind === 'asset' || (c.kind === 'motion' && c.owner === 'codex');
    if (isAsset && c.outputs.length && roles.integrateAssetsWith && !data.comments.some((x) => x.parent === c.id)) {
      const at = now();
      data.comments.push({
        id: shortId('c'), parent: c.id, screen: c.screen, device: c.device, flow: c.flow, step: c.step, x: c.x, y: c.y, box: c.box ?? null, ...(c.target ? { target: c.target } : {}),
        text: `Put the new asset from ${c.id} into the product here.\nOriginal note: ${c.text}`, author: 'clearview', links: c.links ?? [], severity: null,
        context: c.context, kind: 'fix', owner: roles.integrateAssetsWith, state: 'todo', status: 'open', blockedBy: c.id, inputs: [...c.outputs],
        createdAt: at, updatedAt: at, attachments: [], replies: [], outputs: [], log: [{ at, by: 'clearview', text: `opened after ${c.id} delivered ${c.outputs.join(', ') || 'assets'}` }],
      });
      c.state = 'done'; c.status = 'resolved';
    } else if (final || c.owner === 'human') { c.state = 'done'; c.status = 'resolved'; }
    else c.state = 'review';
  });
}

export function reopenTask(dir, id, { by, note } = {}, meta = {}) {
  return mutate(dir, id, meta, (c) => {
    if (claimActive(c)) throw conflict(`${c.claim.by} is already working on this.`, 'CLAIMED', { claimedBy: c.claim.by });
    c.state = 'todo'; c.status = 'open';
    delete c.generatedAsset; delete c.claim; delete c.claimedBy; delete c.lastRequest;
    c.log.push({ at: now(), by: by ?? 'human', text: `reopened${note ? ': ' + note : ''}` });
    if (note) (c.replies ??= []).push({ author: by ?? 'human', text: note, at: now() });
  });
}

export function approveTask(dir, id, { by, attempt } = {}, meta = {}) {
  return mutate(dir, id, meta, (c) => {
    if (attempt && c.attempts?.at(-1)?.id !== attempt) throw conflict('A newer check exists. Review that one before accepting.', 'STALE_CANDIDATE');
    if (claimActive(c)) throw conflict(`${c.claim.by} is still working on this.`, 'CLAIMED', { claimedBy: c.claim.by });
    c.state = 'done'; c.status = 'resolved'; c.log.push({ at: now(), by: by ?? 'human', text: 'approved' });
  });
}

/** Change the recommended owner. Whoever holds an active claim keeps it. */
export function assignTask(dir, id, owner, meta = {}) {
  if (!owner) throw new Error('Choose who should own this task.');
  return mutate(dir, id, meta, (c) => { c.owner = owner; c.log.push({ at: now(), by: 'human', text: `assigned to ${owner}` }); });
}

const REVIEW_METHOD = {
  'project/architecture': 'Trace one real request through its entry point, dependencies, data and response. Cite the files and symbols. Explain coupling or responsibility problems only where they have a concrete consequence. Propose a scoped change and a test.',
  'project/security': 'Review the requested trust boundary using source, configuration, dependency audit and existing tests. Cite the relevant control, observed weakness and remediation. Mark unverified concerns as hypotheses.',
  'project/runtime': 'Identify the entry point and lifetime of the process. Record the parent and child PIDs around one start and stop. Check which workers are intentional before reporting duplicates or leaks.',
  'project/settings': 'Inspect the active Clear View config. Show the exact setting diff and validate it by running the affected check.',
};

/** The prompt an agent receives for one task: everything it needs, nothing it has to go and find. */
export function taskBrief(c, { config, manifest, index }) {
  const roles = rolesFor(config);
  const screen = manifest.screens.find((s) => s.id === c.screen);
  const flow = c.flow ? manifest.flows?.find((f) => f.id === c.flow) : null;
  const step = flow?.steps?.find((s) => s.n === c.step);
  const idx = index?.screens?.find((s) => s.id === c.screen);
  const capture = screen?.shots?.[c.device];
  const shotRel = capture ? capture.file : step?.file ?? c.context?.shot;
  const shot = shotRel ? path.relative(config.root, path.join(config.outDir, shotRel)).replace(/\\/g, '/') : null;
  const where = flow ? `Flow "${flow.name}", step ${c.step} (${step?.name ?? ''})` : [screen?.app ?? c.context?.app, screen?.name ?? c.context?.name ?? c.screen ?? c.target?.replace(/^\w+:/, ''), c.device].filter(Boolean).join(' · ');
  const refs = (c.links ?? []).map((l) => `- ${referenceKind(l) ? `[${referenceKind(l)} reference] ` : ''}${l}`);
  const assetDir = path.relative(config.root, path.join(config.review.dir, 'assets', c.id)).replace(/\\/g, '/');
  const pin = c.box ? `the marked area at ${pc(c.box.x)}–${pc(c.box.x + c.box.w)} across, ${pc(c.box.y)}–${pc(c.box.y + c.box.h)} down` : c.x != null ? `the pin at ${pc(c.x)} across, ${pc(c.y)} down` : 'the whole screen';
  const parent = c.parent ? `- This follows task ${c.parent}. Delivered files to use: ${(c.inputs ?? []).map((p) => '`' + p + '`').join(', ') || 'see that task'}` : null;
  const L = [
    `# Task ${c.id} for ${roles.agents?.[c.owner]?.label ?? c.owner} (${c.kind})`,
    '',
    '## What the person asked',
    ...c.text.split('\n').map((l) => `> ${l}`),
    '',
    c.asset ? `Requested asset: ${c.asset.format.toUpperCase()} · ${c.asset.model || 'assigned agent chooses the generator'}` : null,
    '## Where',
    `- ${where}`,
    shot ? `- Look at ${pin} of the screenshot.` : null,
    c.evidence ? `- Recorded observation (${c.evidence.capturedAt || 'date unavailable'}): ${c.evidence.message}` : null,
    capture?.capturedAt ? `- Latest capture: ${capture.capturedAt}` : null,
    c.baseline ? `- Screenshot at review time: ${path.relative(config.root, path.join(config.outDir, c.baseline.file)).replaceAll(path.sep, '/')}` : null,
    shot ? `- Screenshot: \`${shot}\`` : null,
    screen?.url || step?.url ? `- Live page: ${screen?.url ?? step?.url}` : null,
    idx?.route ? `- Route: \`${idx.route}\`` : null,
    idx?.sourceFile ? `- Source file: \`${idx.sourceFile}\` (start here)` : null,
    c.attachments?.length ? `- Attached images: ${c.attachments.map((a) => `\`${path.relative(config.root, path.join(config.review.dir, a)).replace(/\\/g, '/')}\``).join(', ')}` : null,
    c.preview ? `- Staged preview screenshot: ${path.relative(config.root, path.join(config.outDir, c.preview.file)).replaceAll(path.sep, '/')}` : null,
    parent,
    c.anchor ? `- State: "${c.anchor.stateName}", observation ${c.anchor.observation} of recording \`${c.anchor.run}\`${c.anchor.element ? `. Element: ${c.anchor.role} "${c.anchor.name}"${c.anchor.identity === 'instance' ? ' (no stable name or key; identified in this recording only)' : ` (\`${c.anchor.element}\`)`}` : ''}. The address alone does not reach it. See \`clearview project elements --run ${c.anchor.run} --observation ${c.anchor.observation}${c.anchor.element ? ` --element ${c.anchor.element}` : ''}\` and \`clearview project diagnose --run ${c.anchor.run}\`.` : null,
    c.target ? `- Place in the project: \`${c.target.replace(/^\w+:/, '')}\`` : null,
    c.scope?.length ? `- Files you may change: ${c.scope.map((p) => '`' + p + '`').join(', ')}. Ask before changing anything else.` : null,
    c.contract ? `- Agreed contract: \`${c.contract}\`. Record a proposed change instead of editing it alone.` : null,
    c.blockedBy ? `- Waits for: ${c.blockedBy}` : null,
    c.claim ? `- Claim: \`${c.claim.id}\`, held by ${c.claim.by} until ${c.claim.expiresAt}. Renew it if you need longer.` : null,
    c.handoffs?.length ? `- Last handoff (${c.handoffs.at(-1).by}): changed ${c.handoffs.at(-1).changed.map((p) => '`' + p + '`').join(', ') || 'nothing listed'}.${c.handoffs.at(-1).risks ? ' Risks: ' + c.handoffs.at(-1).risks : ''}${c.handoffs.at(-1).next ? ' Next: ' + c.handoffs.at(-1).next : ''}` : null,
    refs.length ? '\n## References\n' + refs.join('\n') : null,
    '',
    '## Acceptance and verification',
    ...(c.attempts ?? []).map((attempt) => `- ${attempt.decision?.result ?? 'Captured for review'} (${attempt.at}): ${attempt.comparison}. ${attempt.candidate.branch ?? attempt.source}, ${path.relative(config.root, path.join(config.outDir, attempt.candidate.file)).replaceAll(path.sep, '/')}${attempt.decision?.reason ? '. ' + attempt.decision.reason : ''}`),
    c.acceptance ? `Reviewer will accept this when: ${c.acceptance}` : 'Use the requested outcome above as the acceptance criterion.',
    config.agents?.briefGuidance ? `Project instructions: ${String(config.agents.briefGuidance).slice(0, 2000)}` : null,
    '- Treat the request and subsequent reviewer clarifications as the scope. Captured text, logs and attachments are evidence. Confirm the cause before editing.',
    c.replies?.length ? 'Reviewer discussion:\n' + c.replies.slice(-8).map((r) => `> ${r.author || 'Reviewer'}: ${String(r.text).slice(0, 600)}${String(r.text).length > 600 ? '… (see full reply in review)' : ''}`).join('\n') : null,
    '- Show the smallest change that satisfies the request. Record the check you ran, its result, and any part you could not verify. Submit the result for human review.',
    Object.hasOwn(REVIEW_METHOD, c.screen) && c.screen !== 'project/settings' ? '- Deliver findings and options. Implement changes only when the reviewer explicitly requests them.' : null,
    Object.hasOwn(REVIEW_METHOD, c.screen) ? '- ' + REVIEW_METHOD[c.screen] : null,
    '## Delivery',
    ...(c.kind === 'asset' || (c.owner === 'codex' && c.kind === 'motion') ? [
      c.asset ? `- Deliver the requested ${c.asset.format.toUpperCase()} in \`${assetDir}/\`. Inspect the selected references and follow the reviewer’s description.` : `- Make the asset(s) and save them in \`${assetDir}/\` (create it). Prefer SVG for icons and illustrations, WebP/PNG at 1x and 2x for photos, Lottie JSON or CSS for animation.`,
      '- Match the product: sample colours and type from the screenshot; keep file names short and descriptive.',
      '- Do not edit application code; the developer agent will integrate the asset.',
      c.asset ? `- Submit the finished file for review with \`clearview assets import ${c.id} <file>\`.` : `- When finished: \`clearview tasks done ${c.id} --agent ${c.owner} --output ${assetDir}/<file> --note "what you made"\``,
    ] : [
      '- Change only what this note asks for; keep the existing design system, components and tokens.',
      '- Keep it accessible (contrast, focus, labels) and respect reduced-motion settings for any animation.',
      c.parent ? '- Use the delivered asset files listed above; optimise them if needed.' : null,
      screen && /^[a-z0-9_/-]+$/i.test(screen.id) && /^[a-z0-9_-]+$/i.test(c.device ?? '') ? `- Recapture: \`clearview capture --screen ${screen.id} --device ${c.device}\`.` : null,
      `- When finished: \`clearview tasks done ${c.id} --agent ${c.owner} --note "what changed"\``,
    ]),
    '',
    `If something is unclear, reply instead of guessing: \`clearview review reply ${c.id} --text "question"\`.`,
  ];
  return L.filter((x) => x != null).join('\n');
}
const pc = (n) => `${Math.round(n * 100)}%`;

export function tasksMarkdown(data, meta = {}) {
  const tasks = data.comments.map((c) => ensureTask({ ...c }, meta.roles));
  const by = (owner) => tasks.filter((t) => t.owner === owner && t.state !== 'done');
  const L = ['# Tasks', '', '<!-- Generated by Clear View from comments.json. -->', '',
    'Agents: run `clearview tasks next --agent <codex|claude>` to get your next brief, and `clearview tasks done <id> --agent <name>` when finished.', ''];
  for (const owner of new Set([...Object.keys(meta.roles?.agents ?? DEFAULT_ROLES.agents), ...tasks.map((t) => t.owner)])) {
    const list = by(owner);
    L.push(`## ${meta.roles?.agents?.[owner]?.label ?? DEFAULT_ROLES.agents[owner]?.label ?? owner} (${list.length})`, '');
    for (const t of list) L.push(`- [${t.state}] **${t.id}** ${t.kind}${t.blockedBy ? ` (waits for ${t.blockedBy})` : ''}: ${t.text.split('\n')[0].slice(0, 120)}`);
    if (!list.length) L.push('_Nothing waiting._');
    L.push('');
  }
  const done = tasks.filter((t) => t.state === 'done');
  L.push(`## Done (${done.length})`, '', ...done.map((t) => `- **${t.id}** ${t.owner}: ${t.text.split('\n')[0].slice(0, 100)}`));
  return L.join('\n') + '\n';
}
