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
import { loadReview, saveReview } from '../review/store.mjs';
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

/** Style directives people write in plain words ("make it Pinterest worthy") turned into concrete guidance. */
export function styleDirectives(text) {
  const out = [];
  if (/pinterest[- ]?worthy|@pinterest|\bpinterest\b/i.test(text)) out.push('Aim for a "Pinterest-worthy" result: a polished, editorial look with strong imagery, generous whitespace, a restrained palette and one clear focal point. Gather 5–10 references by searching Pinterest for the screen type plus the product’s mood, and note what you took from each.');
  if (/dribbble[- ]?(worthy|style)|@dribbble/i.test(text)) out.push('Aim for Dribbble-level craft: crisp details, consistent radii and shadows, considered micro-interactions. Look at top Dribbble shots for this screen type for references.');
  if (/\b(premium|luxury|high[- ]end)\b/i.test(text)) out.push('Premium feel: fewer elements, larger type scale contrast, refined spacing, subtle motion, no visual noise.');
  if (/\b(playful|fun)\b/i.test(text)) out.push('Playful feel: friendly shapes, lively colour accents and light, springy motion (respect reduced-motion settings).');
  if (/\b(minimal|clean|simple)\b/i.test(text)) out.push('Minimal: remove anything that does not help the task; keep one primary action.');
  return out;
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

function mutate(dir, id, meta, fn) {
  const data = loadReview(dir);
  const c = data.comments.find((x) => x.id === id);
  if (!c) throw new Error(`No task ${id}`);
  ensureTask(c, meta.roles);
  const result = fn(c, data);
  c.updatedAt = new Date().toISOString();
  saveReview(dir, data, meta);
  return result ?? c;
}

export function nextTask(dir, agent, meta = {}) {
  const data = loadReview(dir);
  data.comments.forEach((c) => ensureTask(c, meta.roles));
  const done = new Set(data.comments.filter((c) => c.state === 'done' || c.state === 'review').map((c) => c.id));
  return data.comments.find((c) => c.owner === agent && c.state === 'todo' && (!c.blockedBy || done.has(c.blockedBy))) ?? null;
}

export function startTask(dir, id, agent, meta = {}) {
  return mutate(dir, id, meta, (c) => { c.state = 'doing'; c.claimedBy = agent; c.log.push({ at: new Date().toISOString(), by: agent, text: 'started' }); });
}

/**
 * Finish a task. Asset tasks with outputs open a linked "integrate" task for the developer agent.
 * Code tasks move to "review" so a person checks the recapture; pass { final: true } to close outright.
 */
export function completeTask(dir, id, { agent, note, outputs = [], final = false } = {}, meta = {}) {
  const roles = meta.roles ?? DEFAULT_ROLES;
  return mutate(dir, id, meta, (c, data) => {
    c.outputs = [...new Set([...(c.outputs ?? []), ...outputs.map((p) => p.replace(/\\/g, '/'))])];
    c.log.push({ at: new Date().toISOString(), by: agent ?? c.owner, text: note ? `done: ${note}` : 'done' });
    if (note) c.replies = [...(c.replies ?? []), { author: agent ?? c.owner, text: note, at: new Date().toISOString() }];
    const isAsset = c.kind === 'asset' || (c.kind === 'motion' && c.owner === 'codex');
    if (isAsset && roles.integrateAssetsWith && !data.comments.some((x) => x.parent === c.id)) {
      const now = new Date().toISOString();
      data.comments.push({
        id: shortId('c'), parent: c.id, screen: c.screen, device: c.device, flow: c.flow, step: c.step, x: c.x, y: c.y, box: c.box ?? null,
        text: `Put the new asset from ${c.id} into the product here.\nOriginal note: ${c.text}`, author: 'clearview', links: c.links ?? [], severity: null,
        context: c.context, kind: 'fix', owner: roles.integrateAssetsWith, state: 'todo', status: 'open', blockedBy: c.id, inputs: [...c.outputs],
        createdAt: now, updatedAt: now, attachments: [], replies: [], outputs: [], log: [{ at: now, by: 'clearview', text: `opened after ${c.id} delivered ${c.outputs.join(', ') || 'assets'}` }],
      });
      c.state = 'done'; c.status = 'resolved';
    } else if (final || c.owner === 'human') { c.state = 'done'; c.status = 'resolved'; }
    else c.state = 'review';
  });
}

export function reopenTask(dir, id, { by, note } = {}, meta = {}) {
  return mutate(dir, id, meta, (c) => { c.state = 'todo'; c.status = 'open'; c.log.push({ at: new Date().toISOString(), by: by ?? 'human', text: `reopened${note ? ': ' + note : ''}` }); if (note) c.replies.push({ author: by ?? 'human', text: note, at: new Date().toISOString() }); });
}

export function approveTask(dir, id, { by } = {}, meta = {}) {
  return mutate(dir, id, meta, (c) => { c.state = 'done'; c.status = 'resolved'; c.log.push({ at: new Date().toISOString(), by: by ?? 'human', text: 'approved' }); });
}

export function assignTask(dir, id, owner, meta = {}) {
  return mutate(dir, id, meta, (c) => { c.owner = owner; c.log.push({ at: new Date().toISOString(), by: 'human', text: `assigned to ${owner}` }); });
}

/** The prompt an agent receives for one task: everything it needs, nothing it has to go and find. */
export function taskBrief(c, { config, manifest, index }) {
  const roles = rolesFor(config);
  const screen = manifest.screens.find((s) => s.id === c.screen);
  const flow = c.flow ? manifest.flows?.find((f) => f.id === c.flow) : null;
  const step = flow?.steps?.find((s) => s.n === c.step);
  const idx = index?.screens?.find((s) => s.id === c.screen);
  const shotRel = screen?.shots?.[c.device]?.file ?? step?.file ?? c.context?.shot;
  const shot = shotRel ? path.relative(config.root, path.join(config.outDir, shotRel)).replace(/\\/g, '/') : null;
  const where = flow ? `Flow "${flow.name}", step ${c.step} (${step?.name ?? ''})` : `${screen?.app ?? c.context?.app} · ${screen?.name ?? c.context?.name ?? c.screen} on ${c.device ?? 'any device'}`;
  const refs = (c.links ?? []).map((l) => `- ${referenceKind(l) ? `[${referenceKind(l)} reference] ` : ''}${l}`);
  const style = styleDirectives(c.text);
  const assetDir = path.relative(config.root, path.join(config.review.dir, 'assets', c.id)).replace(/\\/g, '/');
  const pin = c.box ? `the marked area at ${pc(c.box.x)}–${pc(c.box.x + c.box.w)} across, ${pc(c.box.y)}–${pc(c.box.y + c.box.h)} down` : c.x != null ? `the pin at ${pc(c.x)} across, ${pc(c.y)} down` : 'the whole screen';
  const parent = c.parent ? `- This follows task ${c.parent}. Delivered files to use: ${(c.inputs ?? []).map((p) => '`' + p + '`').join(', ') || 'see that task'}` : null;
  const L = [
    `# Task ${c.id} for ${roles.agents?.[c.owner]?.label ?? c.owner} (${c.kind})`,
    '',
    '## What the person asked',
    ...c.text.split('\n').map((l) => `> ${l}`),
    '',
    '## Where',
    `- ${where}`,
    `- Look at ${pin} of the screenshot.`,
    shot ? `- Screenshot: \`${shot}\`` : null,
    screen?.url || step?.url ? `- Live page: ${screen?.url ?? step?.url}` : null,
    idx?.route ? `- Route: \`${idx.route}\`` : null,
    idx?.sourceFile ? `- Source file: \`${idx.sourceFile}\` (start here)` : null,
    c.attachments?.length ? `- Attached images: ${c.attachments.map((a) => `\`${path.relative(config.root, path.join(config.review.dir, a)).replace(/\\/g, '/')}\``).join(', ')}` : null,
    parent,
    refs.length ? '\n## References\n' + refs.join('\n') : null,
    style.length ? '\n## Style direction\n' + style.map((s) => `- ${s}`).join('\n') : null,
    '',
    '## How to do it',
    ...(c.owner === 'codex' && (c.kind === 'asset' || c.kind === 'motion') ? [
      `- Make the asset(s) and save them in \`${assetDir}/\` (create it). Prefer SVG for icons and illustrations, WebP/PNG at 1x and 2x for photos, Lottie JSON or CSS for animation.`,
      '- Match the product: sample colours and type from the screenshot; keep file names short and descriptive.',
      '- Do not edit application code; the developer agent will integrate the asset.',
      `- When finished: \`clearview tasks done ${c.id} --agent codex --output ${assetDir}/<file> --note "what you made"\``,
    ] : [
      '- Change only what this note asks for; keep the existing design system, components and tokens.',
      '- Keep it accessible (contrast, focus, labels) and respect reduced-motion settings for any animation.',
      c.parent ? '- Use the delivered asset files listed above; optimise them if needed.' : null,
      `- Check it: \`clearview capture --only "${screen?.name ?? ''}"\` and compare with the screenshot above.`,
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
  for (const owner of ['codex', 'claude', 'human']) {
    const list = by(owner);
    L.push(`## ${DEFAULT_ROLES.agents[owner]?.label ?? owner} (${list.length})`, '');
    for (const t of list) L.push(`- [${t.state}] **${t.id}** ${t.kind}${t.blockedBy ? ` (waits for ${t.blockedBy})` : ''}: ${t.text.split('\n')[0].slice(0, 120)}`);
    if (!list.length) L.push('_Nothing waiting._');
    L.push('');
  }
  const done = tasks.filter((t) => t.state === 'done');
  L.push(`## Done (${done.length})`, '', ...done.map((t) => `- **${t.id}** ${t.owner}: ${t.text.split('\n')[0].slice(0, 100)}`));
  return L.join('\n') + '\n';
}
