// `clearview scan` and `clearview project …`. Plain text for people, --json for tools. Both come from the same answer.
import path from 'node:path';
import { openProject, OPERATIONS } from './index.mjs';
import { workflowMarkdown } from './history.mjs';
import { importTrace } from './traces.mjs';
import { importReport, readReports, testStatus } from './reports.mjs';
import { changedPaths } from './git.mjs';
import { BASIS_WORDS } from './query.mjs';
import { ensureTask } from '../agents/tasks.mjs';
import { loadReview } from '../review/store.mjs';

const HELP = `clearview project <question>

  summary                      what is in this project
  find "<words>"               screens, routes, endpoints, files, symbols, packages, tables and tasks
                               --kind <kind> --scope <app|package> --limit <n> --cursor <c>
  explain <file|name|id>       where it is, what it uses and what uses it
  impact <file|symbol> [...]   direct and possible users, and the quickest relevant tests  (--depth <n>)
  impact --changed             the same for your uncommitted changes  (--since <branch or commit>)
  path --from <a> --to <b>     how two things connect
  changes --since <snapshot>   what changed between scans
  why <dependency>             why it is installed and which versions  (--scope <package>)
  context --task <id>          source, tests and overlap for one task
  step "<journey>" [--step n]  evidence for one recorded step, from screen to data
  diagnose "<journey>"         what went wrong, which control led there and what to check  (--query <words>)
  states ["<journey>"]         states seen at one address, or one with --state <name or number>
  elements "<journey>"         controls in a state  (--state, --query <words>, --element <id>)
  transitions "<journey>"      how it moved between states
  compare "<journey>"          this recording against the one before  (--from <run#n> --to <run#n>)
  workflow "<journey>"         the journey as numbered steps  (--markdown)
  investigate [<id>]           grouped failures and where to start
  working "<journey>"          last working run against the first failing one
  runbook [<app>] [--check]    what an app needs to run; --check connects to local addresses
  docs [<page>]                project guides and stale instructions  (--patch suggests an edit)
  tests                        imported test results
  correct <target> --kind <kind> | --url <address> | --remove    fix a wrong detection
  import-tests <file>          JUnit XML, coverage summary or contract comparison
  import-trace <file>          local trace spans for background work
  report                       a summary of your changes to copy  (--markdown or --json)

impact reads changed files first. --saved answers at once from the last scan; --snapshot <id> asks an older one.

Options: --root <dir> · --budget <tokens> · --json · --refresh
`;

const words = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const tasksOf = (config, root) => () => loadReview(config?.review.dir ?? path.join(root, 'clearview-review')).comments.map((c) => ensureTask(c));

export async function scanCommand(config, o) {
  const project = openProject(config, { root: o.root });
  const abort = new AbortController();
  const stop = () => abort.abort();
  process.once('SIGINT', stop);
  const tty = process.stderr.isTTY && !o.json;
  try {
    const { index, stats } = await project.scan({ signal: abort.signal, fresh: o.fresh, onProgress: tty ? (p) => process.stderr.write(`\r${p.stage === 'discovery' ? 'Finding files' : p.stage === 'parse' ? 'Reading source' : 'Connecting'} · ${p.files}   `) : undefined });
    if (tty) process.stderr.write('\r' + ' '.repeat(50) + '\r');
    const q = project.queries();
    if (o.json) { console.log(JSON.stringify({ ...q.summary({ budget: Number(o.budget) || 0 }), workspaces: index.workspaces, packages: index.packages.map(({ id, name, dir, ecosystem, membership, targets }) => ({ id, name, dir, ecosystem, membership, targets })), targetDetails: index.targets, conflictDetails: index.conflicts, diagnostics: index.diagnostics, coverage: index.counts, stats }, null, 2)); return index.complete ? 0 : 3; }
    print(q.summary({ budget: 0 }));
    const c = index.counts;
    console.log(`\n${words(c.files, 'file')}: ${c.parsed} read for structure, ${c.metadata} listed, ${c.skipped} skipped, ${c.failed} failed. ${words(c.prunedFolders, 'folder')} left out.`);
    console.log(`Scanned in ${stats.ms.total} ms. ${stats.parsed} files were new or changed.${index.complete ? '' : ` The scan is partial (${index.stopped}).`}`);
    console.log('\nNext: clearview project find "<name>"  or  clearview serve');
    return index.complete ? 0 : 3;
  } catch (error) {
    if (error.code !== 'CANCELLED') throw error;
    console.error('\n' + error.message);
    return 130;
  } finally { process.off('SIGINT', stop); }
}

export async function projectCommand(config, op, rest, o) {
  if (!op || op === 'help') { console.log(HELP); return 0; }
  const project = openProject(config, { root: o.root, tasks: tasksOf(config, path.resolve(o.root ?? process.cwd())) });
  const show = (value, text) => { console.log(o.json || !text ? JSON.stringify(value, null, o.json ? 2 : 2) : text); return value.error ? 1 : 0; };
  // The first question scans once, so people do not have to learn a setup step.
  const needs = !['investigate', 'working', 'diagnose', 'states', 'elements', 'transitions', 'compare'].includes(op);
  if (needs && !project.snapshot()) { if (!o.json) console.error('Scanning this project for the first time…'); await project.scan(); }
  const name = rest.join(' ');
  const budget = o.budget ? Number(o.budget) : op === 'summary' ? 600 : op === 'context' ? 1800 : undefined;
  const common = { budget, scope: o.scope ?? o.app, limit: o.limit, cursor: o.cursor, snapshot: o.snapshot, fresh: o.saved ? 'saved' : o.refresh ? 'current' : undefined };
  switch (op) {
    case 'correct': {
      const saved = project.correct(name, { kind: o.kind, url: o.url, note: o.note, remove: o.remove });
      await project.scan();
      return show({ target: name, saved }, saved ? `Saved. ${name} keeps this correction when you scan again.` : `Removed the correction for ${name}.`);
    }
    case 'import-trace': { const t = importTrace(project.ctx.outDir, name); return show({ traces: t.map(({ key, services, elapsedMs, spans }) => ({ key, services, elapsedMs, spans: spans.length })) }, `Imported ${words(t.length, 'trace')} with ${words(t.reduce((n, x) => n + x.spans.length, 0), 'operation')}. Attributes and payloads were left out.`); }
    case 'import-tests': {
      const git = changedPaths(project.ctx.root);
      const r = importReport(project.ctx, project.snapshot(), name, { revision: git.revision ?? null, branch: git.branch ?? null });
      return show({ id: r.id, kind: r.kind, ranAt: r.ranAt }, r.cases ? `Imported ${words(r.cases.length, 'test')}: ${r.cases.filter((c) => c.outcome === 'failed').length} failed, ${r.cases.filter((c) => c.outcome === 'skipped').length} skipped. These are saved results, not a new run.` : `Imported a ${r.kind} report.`);
    }
    case 'workflow': {
      const outline = project.outline(name);
      if (!outline) return show({ error: { code: 'not-found', message: 'No recorded journey has that name.' } });
      if (o.after && o.text) { project.noteJourney(name, { after: o.after, text: o.text }); return show({ saved: true }, 'Note added. It is marked as added by a person.'); }
      return show(outline, workflowMarkdown(outline));
    }
    case 'report': { const r = await changeReport(project, o); return show(r, reportMarkdown(r)); }
    default:
  }
  const args = { ...common };
  if (op === 'find') Object.assign(args, { query: name, kind: o.kind?.split(',') });
  else if (op === 'explain') Object.assign(args, { target: name, depth: o.depth });
  else if (op === 'impact') Object.assign(args, { targets: rest, depth: o.depth, changed: o.changed, since: o.since });
  else if (op === 'path') Object.assign(args, { from: o.from ?? rest[0], to: o.to ?? rest[1] });
  else if (op === 'changes') args.since = o.since ?? rest[0];
  else if (op === 'why') args.dependency = name;
  else if (op === 'context') args.task = o.task ?? name;
  else if (op === 'step') Object.assign(args, { journey: name, step: o.step });
  else if (['diagnose', 'states', 'elements', 'transitions', 'compare'].includes(op)) Object.assign(args, { journey: name || undefined, screen: o.screen, run: o.run, state: o.state, observation: o.observation, query: o.query, element: o.element, role: o.role, all: o.all, from: o.from, to: o.to });
  else if (op === 'working') args.journey = name;
  else if (op === 'investigate') args.id = name || undefined;
  else if (op === 'runbook') Object.assign(args, { target: name || undefined, check: o.check });
  else if (op === 'docs') Object.assign(args, { path: name || undefined, patch: o.patch });
  else if (!Object.hasOwn(OPERATIONS, op)) { console.error(`Unknown question "${op}".\n\n${HELP}`); return 2; }
  const value = await project.run(op, args);
  // With a budget the output is compact, so its size is the size that was promised.
  if (o.json) { console.log(args.budget ? JSON.stringify(value) : JSON.stringify(value, null, 2)); return value.error ? 1 : 0; }
  if (op === 'docs' && value.patch) { console.log(value.patch); return 0; }
  print(value);
  return value.error ? 1 : 0;
}

const LABELS = { targets: 'Apps and packages', results: 'Matches', direct: 'Directly affected', possible: 'Possibly affected', checks: 'Checks to run', coverageMissing: 'Coverage missing', usedBy: 'Used by', uses: 'Uses', path: 'Path', related: 'Reached from', reachedFrom: 'Reached from', tests: 'Tests', routes: 'Routes', endpoints: 'Endpoints', exports: 'Exports', dependencies: 'Dependencies', definitions: 'Defined in', access: 'Possible access', conflicts: 'Check these', changed: 'Changed', added: 'Added', removed: 'Removed', contracts: 'Contracts', guides: 'Guides', items: 'What it needs', groups: 'Failures', docs: 'Guides', broad: 'Broad effect', screens: 'Screens', candidates: 'Did you mean', requests: 'Requests', tables: 'Tables', defines: 'Defines', apps: 'Apps', unknown: 'Not known', recordings: 'Recordings', observations: 'States in order', elements: 'Elements', transitions: 'Transitions', differences: 'Differences', candidates2: '', used: 'When used', history: 'Changes', leads: 'Leads to', source: 'Possible source' };

const VIA = { renders: 'rendered here', wrappedBy: 'layout', references: 'used here', imports: 'imported here', uses: 'imported here', reexports: 're-exported here', sends: 'request sent', mayReach: 'may answer', reached: 'answered', handledBy: 'handler', guardedBy: 'runs first', mayRead: 'may be read', mayWrite: 'may be written', shows: 'shown', declaresDependency: 'declared' };
const changes = (c) => [...c.added.map((e) => `+ ${e.role} "${e.name}"`), ...c.removed.map((e) => `- ${e.role} "${e.name}"`), ...c.changed.map((e) => `~ ${e.role} "${e.name}": ${e.what.join(', ')}`)];
function row(x) {
  if (x?.visit != null) return `${String(x.n).padStart(2)}  ${x.name}${x.visit > 1 ? ` (visit ${x.visit})` : ''}  +${x.at} ms${x.window ? `  ${x.window}` : ''}${x.imageNote ? `  ${x.imageNote}` : ''}`;
  if (x?.result) return `${x.from} → ${x.to}  ${x.result}${x.basis === 'order' ? ' (order only)' : ''}`;
  if (x?.fromState) return `${x.from} → ${x.to}  ${x.fromState} → ${x.toState}  ${x.because}${x.basis === 'order' ? ' (order only)' : ''}${x.unchanged ? ', no visible change' : ''}${x.requests.length ? `  [${x.requests.join(', ')}]` : ''}`;
  if (x?.added && x?.removed) return `${x.state}${changes(x).map((c) => '\n      ' + c).join('')}`;
  if (x?.role && x?.box) return `${x.role.padEnd(10)} ${x.name}${x.flags?.length ? `  [${x.flags.join(', ')}]` : ''}  ${x.region}${x.item ? ` / ${x.item}` : ''}  ${x.id}${x.twins ? `  one of ${x.twins} alike` : ''}`;
  if (x?.observations != null || x?.note) return `${x.name}  ${x.id}  ${x.note ?? `${x.states} states, ${x.observations} observations`}`;
  if (x?.observation != null && x?.state) return `${x.observation}  ${x.state}  ${x.name}${x.flags?.length ? `  [${x.flags.join(', ')}]` : ''}`;
  if (typeof x !== 'object' || x === null) return String(x);
  if (x.command && x.tests) return `${x.command}  (${x.tests.slice(0, 3).join(', ')})`;
  if (x.command && x.screen) return `${x.command}  (${x.screen})`;
  if (x.warnings) return `${x.title}  ${x.path}${x.warnings.map((w) => `\n      line ${w.line}: ${w.message}${w.replacement ? ` Try ${w.replacement}.` : ''}`).join('')}`;
  if (x.versions) return `${x.package}  ${x.declared.map((d) => `${d.range} (${d.scope})`).join(', ') || 'not declared'}  installed ${x.versions.map((v) => `${v.version}${v.via.length ? ` via ${v.via.join(' → ')}` : ''}`).join(', ') || 'unknown'}${x.imported ? `  imported in ${x.imported.files} files` : ''}`;
  if (x.status && x.detail) return `[${x.status}] ${x.name}: ${x.detail}`;
  if (x.outcome && x.suite !== undefined) return `[${x.outcome}${x.outcome === 'passed' && !x.current ? ', out of date' : ''}] ${x.name}${x.file ? `  ${x.file}` : ''}${x.message ? `: ${x.message}` : ''}`;
  if (x.affected != null) return `${x.message}  (${x.app}, ${x.affected} places) ${x.id}\n      ${x.next}`;
  if (x.because) return `${x.path}  ${x.because}  ${x.at}${x.basis === 'inferred' ? '  (likely)' : ''}`;
  if (x.addresses || x.address || (x.confidence && x.kind)) { const a = x.address ?? x.addresses?.[0]; return `${x.name ?? x.id}  ${[x.kind, x.framework, a && `${a.url}${a.conflict ? ' (shared port)' : a.basis === 'default' ? ' (framework default)' : ''}`, x.dir].filter(Boolean).join(' · ')}`; }
  return [x.name ?? x.route ?? x.path ?? x.id, VIA[x.via], x.package && x.package !== x.name ? x.package : null, x.at && x.at !== (x.name ?? x.path) ? x.at : null, x.range, x.installed && `installed ${x.installed}`, x.why, x.change, x.basis && ['inferred', 'trace-observed', 'fixture-observed'].includes(x.basis) ? `(${BASIS_WORDS[x.basis].toLowerCase()})` : null].filter(Boolean).join('  ');
}
export function print(value) {
  const v = value.error ?? value;
  if (value.error) { console.log(value.error.message); if (value.error.candidates?.length) { console.log('\nDid you mean'); for (const x of value.error.candidates) console.log('  ' + row(x)); } if (value.error.choices) console.log('Choices: ' + value.error.choices.join(', ')); if (value.next?.command) console.log(`\nNext: ${value.next.command}`); return; }
  if (v.answer) console.log(v.answer);
  if (v.definition) console.log(`Defined at ${v.definition.at} (${v.definition.how}).`);
  if (v.control) console.log(`Control: ${v.control.role} "${v.control.name}"  ${v.control.source ?? (v.control.sourceCandidates?.length ? `maybe ${v.control.sourceCandidates.map((c) => c.at).join(' or ')}` : 'source unknown')}`);
  if (v.observation != null && v.state) console.log(`Observation ${v.observation} of ${v.run}${v.image ? `  ${v.image}` : ''}`);
  if (v.changed && !Array.isArray(v.changed) && changes(v.changed).length) console.log(`\nWhat changed\n  ${changes(v.changed).slice(0, 12).join('\n  ')}`);
  if (v.coverage?.observations) console.log(`Declared ${v.coverage.declared ?? '—'}, declared and seen ${v.coverage.declaredSeen ?? '—'}. Possible in source ${v.coverage.candidates}. Seen ${v.coverage.namedStates}.`);
  if (v.reproduce) { console.log('\nTo repeat it'); if (v.reproduce.earlier) console.log(`  ${v.reproduce.earlier} earlier steps are in the recording.`); v.reproduce.steps.forEach((s, i) => console.log(`  ${i + 1}. ${s.do}`)); console.log(`  ${v.reproduce.command}`); }
  if (v.explanation) console.log(`${v.name}: ${v.explanation.text}${v.explanation.next ? `\nNext check: ${v.explanation.next}` : ''}`);
  for (const [key, list] of Object.entries(v)) {
    if (!Array.isArray(list) || !list.length || !LABELS[key] || key === 'unknown' || (key === 'targets' && typeof list[0] === 'string')) continue;
    console.log(`\n${LABELS[key]}`);
    if (key === 'requests') for (const r of list) { console.log(`  ${r.name}  ${r.status ?? r.outcome}`); for (const s of r.chain) console.log(`    ${{ ran: '→', source: '·', likely: '⋯', unknown: '⋯' }[s.seen]} ${s.name}${s.at ? `  ${s.at}` : ''}${s.seen === 'source' ? '  (in source)' : ''}${s.reason ? `  ${s.reason}` : ''}`); if (r.background) for (const s of r.background.spans) console.log(`    ${s.missingParent ? '⋯' : '→'} ${s.service} · ${s.name}${s.attempts > 1 ? ` (try ${s.attempt} of ${s.attempts})` : ''}  ${s.outcome}`); else if (r.backgroundGap) console.log(`    ⋯ ${r.backgroundGap}`); }
    else for (const x of list) console.log('  ' + row(x));
  }
  if (v.unknown?.length) { console.log('\nNot known'); for (const u of v.unknown) console.log('  ' + u); }
  if (v.truncated) console.log(`\nMore results were left out.${v.nextCursor ? ` Continue with --cursor ${v.nextCursor}` : ''}`);
  if (v.freshness && v.freshness.state !== 'current') console.log(`\nFrom the ${v.freshness.state === 'historical' ? 'stored snapshot ' + v.snapshot : `index saved ${v.freshness.scannedAt?.slice(0, 16).replace('T', ' ')}`}.${v.refresh ? ' Run clearview scan to update it.' : ''}`);
  if (v.next?.command) console.log(`\nNext: ${v.next.command}${v.next.writes ? '  (writes files)' : ''}`);
  else if (v.reproduce && v.next?.action) console.log(`\nNext: ${v.next.action}${v.next.find ? `  clearview project find "${v.next.find}"` : ''}`);
  else if (v.next?.target && v.next.action !== 'run') console.log(`\nNext: clearview project ${v.next.action} "${v.next.target}"`);
}

/** A change summary a developer can paste anywhere. Nothing is posted. */
export async function changeReport(project, o = {}) {
  await project.scan();
  const impact = await project.run('impact', { changed: !o.since, since: o.since, limit: 20 });
  const q = project.queries();
  const tests = testStatus(q.index, readReports(project.ctx.outDir));
  const failures = await project.run('investigate', {});
  const changed = new Set((impact.changes ?? []).map((c) => c.path));
  return {
    schemaVersion: 1, snapshot: q.index.snapshot, revision: impact.revision ?? null, createdAt: new Date().toISOString(), error: impact.error,
    changed: (impact.changes ?? []).map(({ path: p, state, group, from }) => ({ path: p, state, group, ...(from ? { from } : {}) })),
    apps: impact.apps ?? [], direct: (impact.direct ?? []).map(({ path: p, at }) => ({ path: p, at })), endpoints: impact.endpoints ?? [], routes: impact.routes ?? [],
    checks: impact.checks ?? [], failed: tests.tests.filter((t) => t.outcome === 'failed').slice(0, 20).map(({ name, file, ranAt, current }) => ({ name, file, ranAt, current })), skipped: tests.totals.skipped, outdatedPasses: tests.totals.outdatedPasses,
    screenFailures: (failures.groups ?? []).slice(0, 10).map(({ message, app, next }) => ({ message, app, next })), untested: [...changed].filter((p) => q.index.files.find((f) => f.path === p)?.category === 'source' && ![...q.directUsers(`file:${p}`).keys()].some((u) => q.index.files.find((f) => f.path === u)?.category === 'test')).slice(0, 20), unknown: impact.unknown ?? [],
  };
}
export function reportMarkdown(r) {
  if (r.error) return r.error.message;
  const list = (title, items, empty) => [`## ${title}`, '', ...(items.length ? items.map((x) => `- ${x}`) : [empty]), ''];
  return [`# Change summary`, '', `Revision ${r.revision ?? 'unknown'} with local edits. Index ${r.snapshot}.`, '',
    ...list('Changed files', r.changed.map((c) => `\`${c.path}\` (${c.state}, ${c.group})`), 'No local changes.'),
    ...list('Affected apps', r.apps.map((a) => `${a.name} (${a.kind})`), 'None found.'),
    ...list('Direct users', r.direct.map((d) => `\`${d.at}\``), 'None found.'),
    ...list('Checks to run', r.checks.map((c) => (c.command ? `\`${c.command}\`` : `${c.app}: ${c.note}`)), 'No linked test was found.'),
    ...list('Failed in the last imported or saved results', [...r.failed.map((t) => `${t.name}${t.file ? ` (\`${t.file}\`)` : ''}${t.current ? '' : ', from an older index'}`), ...r.screenFailures.map((f) => `${f.app}: ${f.message}`)], 'None recorded.'),
    ...list('Not covered', [...r.untested.map((p) => `\`${p}\` has no test that imports it`), ...(r.skipped ? [`${words(r.skipped, 'test')} skipped`] : []), ...(r.outdatedPasses ? [`${words(r.outdatedPasses, 'pass')} from an older index`] : []), ...r.unknown], 'Nothing to report.')].join('\n');
}
