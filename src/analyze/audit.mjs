// `clearview audit`: one health report across everything captured — scores, what is missing, security
// (response headers, cookies, secrets committed to the repo, vulnerable packages), broken links and slow pages.
// Writes .clearview/health.json and HEALTH.md (plain language first, details after).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadManifest } from '../capture/capture.mjs';
import { computeCoverage } from '../coverage.mjs';
import { tone } from '../capture/checks.mjs';
import { explain, SCORE_HELP } from '../explain.mjs';
import { readJson, writeJson, writeText, log } from '../util/common.mjs';

// Secret patterns adapted from the public rule ideas in gitleaks (MIT) and GitHub secret scanning docs.
const SECRET_RULES = [
  ['AWS access key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['Private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ['GitHub token', /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{50,}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ['Stripe live key', /\b(sk|rk)_live_[A-Za-z0-9]{20,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['OpenAI/Anthropic key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}\b/],
  ['Database URL with password', /\b(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s:'"@/]+:[^\s'"@/]{6,}@[^\s'"]+/],
  ['Hard-coded secret', /\b(?:secret|password|passwd|api[_-]?key|auth[_-]?token|access[_-]?token|private[_-]?key)\b["']?\s*[:=]\s*["'`]([^"'`\s]{12,})["'`]/i],
];
const PLACEHOLDER = /example|changeme|change-me|placeholder|your[_-]|xxxx|\*\*\*|<[^>]+>|\$\{|process\.env|dummy|sample|test[_-]?only|local[_-]?only|fake|redacted|not[_-]?a[_-]?secret/i;

const LOW_CONFIDENCE = new Set(['Hard-coded secret', 'Database URL with password']);
const NON_RUNTIME = /(^|\/)(tests?|__tests__|e2e|fixtures?|examples?|evidence|docs)\/|\.(test|spec)\.[cm]?[jt]sx?$|\.(example|sample|template)$|\.example\./i;
/** Secret-looking: not just lowercase words and dashes, and mixes at least two of upper, lower, digits, symbols. */
export const looksSecret = (v) => !/^[a-z]+(?:[-_][a-z]+)*$/.test(v) && [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(v)).length >= 2;
const mask = (s) => (s.length <= 8 ? '••••' : `${s.slice(0, 4)}••••${s.slice(-2)}`);

export function scanSecrets(root, { maxFiles = 20000 } = {}) {
  const git = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (git.status !== 0) return { scanned: 0, findings: [], note: 'not a git repository; secret scan skipped' };
  const files = git.stdout.split('\0').filter(Boolean).slice(0, maxFiles);
  const findings = [];
  for (const rel of files) {
    if (/\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|mp4|webm|lock|svg)$|(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/i.test(rel)) continue;
    const name = path.posix.basename(rel);
    if (/^\.env(\..+)?$/.test(name) && !/example|sample|template/.test(name)) findings.push({ file: rel, line: 0, rule: 'Environment file committed', preview: name });
    let text;
    try { const st = fs.statSync(path.join(root, rel)); if (st.size > 1024 * 1024) continue; text = fs.readFileSync(path.join(root, rel), 'utf8'); } catch { continue; }
    if (text.includes('\0')) continue;
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (line.length > 2000) return;
      for (const [rule, re] of SECRET_RULES) {
        const m = line.match(re);
        if (!m) continue;
        const value = m[1] && rule === 'Hard-coded secret' ? m[1] : m[0];
        if (PLACEHOLDER.test(line) || PLACEHOLDER.test(value)) continue;
        // Low-confidence rules: skip tests, examples and archived evidence, and values that read like words or ids.
        if (LOW_CONFIDENCE.has(rule) && NON_RUNTIME.test(rel)) continue;
        if (rule === 'Hard-coded secret' && !looksSecret(value)) continue;
        findings.push({ file: rel, line: i + 1, rule, preview: mask(value) });
        break;
      }
    });
  }
  return { scanned: files.length, findings: findings.slice(0, 200) };
}

export function auditDependencies(root) {
  const lock = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock'].find((f) => fs.existsSync(path.join(root, f)));
  if (!lock) return { tool: null, note: 'no lockfile found' };
  const tool = lock === 'pnpm-lock.yaml' ? 'pnpm' : lock === 'yarn.lock' ? 'yarn' : 'npm';
  const args = tool === 'yarn' ? ['npm', 'audit', '--json'] : ['audit', '--json'];
  const r = spawnSync(tool, args, { cwd: root, encoding: 'utf8', shell: process.platform === 'win32', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  try {
    const j = JSON.parse(r.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop() ?? r.stdout);
    const counts = j.metadata?.vulnerabilities ?? j.data?.vulnerabilities;
    if (!counts || !['critical', 'high', 'moderate', 'low'].every((k) => Number.isInteger(counts[k]))) return { tool, note: 'Package audit returned no vulnerability counts.' };
    const advisories = Object.values(j.advisories ?? {}).map((a) => ({ module: a.module_name, severity: a.severity, title: a.title, url: a.url }))
      .concat(Object.values(j.vulnerabilities ?? {}).map((v) => ({ module: v.name, severity: v.severity, title: (v.via ?? []).map((x) => x.title ?? x).filter((x) => typeof x === 'string').join('; ').slice(0, 160), url: (v.via ?? []).find((x) => x.url)?.url })));
    return { tool, counts: { critical: counts.critical ?? 0, high: counts.high ?? 0, moderate: counts.moderate ?? 0, low: counts.low ?? 0 }, advisories: advisories.slice(0, 50) };
  } catch {
    return { tool, note: `${tool} audit did not return results (offline or unsupported): ${(r.stderr || '').split('\n')[0].slice(0, 160)}` };
  }
}

function siteSecurity(manifest) {
  const byApp = new Map();
  for (const s of manifest.screens) {
    for (const shot of Object.values(s.shots)) {
      if (shot.mode === 'fixture' || !shot.headers || byApp.has(s.appId)) continue;
      byApp.set(s.appId, { app: s.app, url: s.url, headers: shot.headers });
    }
  }
  const out = [];
  for (const { app, url, headers } of byApp.values()) {
    const https = url.startsWith('https:');
    const local = /\/\/(localhost|127\.0\.0\.1|\[::1\])/.test(url);
    const problems = [];
    const csp = headers['content-security-policy'] ?? '';
    if (!csp) problems.push('No Content-Security-Policy: the browser cannot limit which scripts run.');
    if (!headers['x-content-type-options']) problems.push('No X-Content-Type-Options: nosniff.');
    if (!headers['x-frame-options'] && !/frame-ancestors/.test(csp)) problems.push('Can be embedded in other sites (no frame protection): clickjacking risk.');
    if (!headers['referrer-policy']) problems.push('No Referrer-Policy: full URLs may leak to other sites.');
    if (https && !headers['strict-transport-security']) problems.push('No Strict-Transport-Security on HTTPS.');
    if (headers['x-powered-by']) problems.push(`Announces its technology (X-Powered-By: ${headers['x-powered-by']}).`);
    if (/\d/.test(headers.server ?? '')) problems.push(`Announces its server version (Server: ${headers.server}).`);
    for (const c of headers['set-cookie'] ?? []) {
      const flags = [!c.httpOnly && 'HttpOnly', https && !c.secure && 'Secure', !c.sameSite && 'SameSite'].filter(Boolean);
      if (flags.length) problems.push(`Cookie "${c.name}" lacks ${flags.join(', ')}.`);
    }
    out.push({ app, url, local, problems, note: local ? 'Checked on a local server; production may add headers through its proxy or host. Re-check against staging or production.' : null });
  }
  return out;
}

async function brokenLinks(manifest, { limit = 300 } = {}) {
  const known = new Map();
  for (const s of manifest.screens) for (const shot of Object.values(s.shots)) if (shot.status && shot.mode !== 'fixture') known.set(new URL(s.url).origin + (s.path ?? ''), shot.status);
  const targets = new Map();
  for (const s of manifest.screens) {
    const origin = new URL(s.url).origin;
    const self = new URL(s.url).pathname.replace(/\/$/, '');
    for (const shot of Object.values(s.shots)) for (const l of shot.links ?? []) {
      if (shot.mode === 'fixture') continue;
      // A page's link to its own address (e.g. a not-found page's logo or canonical link) says nothing new.
      if (l.split(/[?#]/)[0].replace(/\/$/, '') === self) continue;
      const u = origin + l;
      if (!targets.has(u)) targets.set(u, new Set());
      targets.get(u).add(s.id);
    }
  }
  const broken = [];
  let checked = 0, requested = 0;
  for (const [u, from] of targets) {
    if (/\/(logout|sign-?out)\b/i.test(u)) continue; // never follow sign-out links
    let status = known.get(u);
    if (status == null) {
      if (requested >= limit) continue;
      requested++;
      try { status = (await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(8000) })).status; } catch { status = 0; }
    }
    checked++;
    if (status === 404 || status === 410 || status >= 500 || status === 0) broken.push({ url: u, status, from: [...from].slice(0, 10) });
  }
  return { checked, broken };
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);

export async function audit(config, { deps = true, secrets = true, links = true } = {}) {
  const manifest = loadManifest(config);
  const shots = manifest.screens.flatMap((s) => Object.entries(s.shots).map(([device, shot]) => ({ s, device, shot })));
  const coverage = computeCoverage(manifest);
  log('  checking security headers, links and gaps…');
  const site = siteSecurity(manifest);
  const linkReport = links ? await brokenLinks(manifest) : { checked: 0, broken: [] };
  if (secrets) log('  scanning committed files for secrets…');
  const secretReport = secrets ? scanSecrets(config.root) : null;
  if (deps) log('  auditing dependencies…');
  const depReport = deps ? auditDependencies(config.root) : null;
  const stress = readJson(path.join(config.outDir, 'stress.json'), null);

  const has = (shot, kinds) => shot.issues?.some((i) => kinds.includes(i.kind) && i.severity !== 'info');
  const phoneShots = shots.filter(({ shot, device }) => (shot.viewport?.width ?? config.devices[device]?.viewport?.width) < 700 && shot.overflowChecked === true);
  const timed = shots.filter(({ shot }) => shot.perf?.load > 0 || shot.perf?.lcp > 0);
  const accessible = shots.filter(({ shot }) => Array.isArray(shot.a11y));
  const vulnerable = depReport?.counts ? depReport.counts.critical * 10 + depReport.counts.high * 4 + depReport.counts.moderate : 0;
  const siteProblems = site.reduce((n, x) => n + x.problems.length, 0);
  const scores = {
    works: pct(shots.filter((x) => !has(x.shot, ['http', 'error-screen', 'navigation', 'auth'])).length, shots.length),
    phone: pct(phoneShots.filter((x) => !has(x.shot, ['overflow'])).length, phoneShots.length),
    speed: pct(timed.filter((x) => !has(x.shot, ['slow'])).length, timed.length),
    access: pct(accessible.filter((x) => !has(x.shot, ['a11y'])).length, accessible.length),
    security: (site.length || secretReport?.scanned || depReport?.counts) ? Math.max(0, 100 - (secretReport?.findings.length ?? 0) * 15 - vulnerable * 2 - siteProblems * 3) : null,
    coverage: coverage.totals.routes ? coverage.totals.percent : null,
  };
  const measuredScores = Object.values(scores).filter(Number.isFinite);
  const overall = shots.length && measuredScores.length ? Math.round(measuredScores.reduce((a, b) => a + b, 0) / measuredScores.length) : null;

  const counts = {};
  for (const x of shots) for (const i of x.shot.issues ?? []) if (i.severity !== 'info') counts[i.kind] = (counts[i.kind] ?? 0) + 1;
  const slowest = shots.filter((x) => x.shot.perf?.lcp || x.shot.perf?.load).sort((a, b) => (b.shot.perf.lcp ?? b.shot.perf.load) - (a.shot.perf.lcp ?? a.shot.perf.load)).slice(0, 10)
    .map((x) => ({ screen: x.s.id, name: `${x.s.app} · ${x.s.name}`, device: x.device, lcp: x.shot.perf.lcp, load: x.shot.perf.load, kb: x.shot.perf.kb }));
  const fastest = shots.filter((x) => x.shot.perf?.lcp).sort((a, b) => a.shot.perf.lcp - b.shot.perf.lcp).slice(0, 5).map((x) => ({ screen: x.s.id, name: `${x.s.app} · ${x.s.name}`, device: x.device, lcp: x.shot.perf.lcp }));
  const missing = {
    routes: coverage.apps.flatMap((a) => a.routes.filter((r) => r.status === 'missing' || r.status === 'skipped').map((r) => ({ app: a.name, pattern: r.pattern, reason: r.reason ?? 'not captured' }))),
    noTitle: shots.filter((x) => x.shot.meta && !x.shot.meta.title).map((x) => x.s.id),
    noH1: [...new Set(shots.filter((x) => x.shot.meta && x.shot.meta.h1 === 0).map((x) => x.s.id))],
    noDescription: [...new Set(shots.filter((x) => x.shot.meta && !x.shot.meta.description && !x.s.auth).map((x) => x.s.id))],
    imagesWithoutAlt: shots.filter((x) => x.shot.meta?.imagesWithoutAlt).reduce((n, x) => n + x.shot.meta.imagesWithoutAlt, 0),
  };
  const health = { generatedAt: new Date().toISOString(), project: config.name, overall, scores, counts, slowest, fastest, missing, site, links: linkReport, secrets: secretReport, dependencies: depReport, stress, coverage: coverage.totals };
  writeJson(path.join(config.outDir, 'health.json'), health);
  writeText(path.join(config.outDir, 'HEALTH.md'), healthMarkdown(health));
  return health;
}

export function plainSummary(h) {
  const lines = [];
  lines.push(h.overall == null ? 'Capture screens to get an overall score.' : `Measured areas averaged ${h.overall}/100 for ${h.project}.`);
  const top = Object.entries(h.counts).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (top.length) lines.push(`The most common problems: ${top.map(([k, n]) => `${explain(k).title.toLowerCase()} (${n})`).join(', ')}.`);
  if (h.secrets?.findings.length) lines.push(`${h.secrets.findings.length} possible secret${h.secrets.findings.length === 1 ? '' : 's'} found in the code: check these first.`);
  if (h.dependencies?.counts && (h.dependencies.counts.critical || h.dependencies.counts.high)) lines.push(`${h.dependencies.counts.critical} critical and ${h.dependencies.counts.high} high-risk package problems: updating packages usually fixes them.`);
  if (h.links.broken.length) lines.push(`${h.links.broken.length} broken link${h.links.broken.length === 1 ? '' : 's'}.`);
  if (h.missing.routes.length) lines.push(`${h.missing.routes.length} page${h.missing.routes.length === 1 ? ' was' : 's were'} not checked yet (see "Not checked").`);
  return lines;
}

export function healthMarkdown(h) {
  const L = [`# ${h.project}: health report`, '', ...plainSummary(h), '', '## Scores', '', '| Area | Score | What it means |', '|---|---|---|'];
  for (const [k, v] of Object.entries(h.scores)) L.push(`| ${k} | ${v == null ? 'Unmeasured' : v + '/100'} | ${SCORE_HELP[k]} |`);
  L.push('', '## Problems by type', '');
  for (const [k, n] of Object.entries(h.counts).sort((a, b) => b[1] - a[1])) L.push(`- **${explain(k).title}** (${n}): ${explain(k).plain} ${explain(k).why}`);
  L.push('', '## Slowest pages', '', '| Page | Device | Main content | Fully loaded | Size |', '|---|---|---|---|---|');
  for (const x of h.slowest) L.push(`| ${x.name} | ${x.device} | ${x.lcp ? (x.lcp / 1000).toFixed(1) + 's' : '–'} | ${x.load ? (x.load / 1000).toFixed(1) + 's' : '–'} | ${x.kb ?? '–'} KB |`);
  L.push('', '## Security', '');
  for (const s of h.site) { L.push(`**${s.app}** (${s.url})${s.note ? ` — ${s.note}` : ''}`, ''); for (const p of s.problems) L.push(`- ${p}`); if (!s.problems.length) L.push('- No missing protective headers.'); L.push(''); }
  if (h.secrets) { L.push(`Secret scan: ${h.secrets.scanned} committed files checked, ${h.secrets.findings.length} possible secrets.${h.secrets.note ? ' ' + h.secrets.note : ''}`, ''); for (const f of h.secrets.findings) L.push(`- \`${f.file}:${f.line}\` ${f.rule} (${f.preview})`); L.push(''); }
  if (h.dependencies) L.push(h.dependencies.counts ? `Package audit (${h.dependencies.tool}): ${h.dependencies.counts.critical} critical, ${h.dependencies.counts.high} high, ${h.dependencies.counts.moderate} moderate, ${h.dependencies.counts.low} low.` : `Package audit: ${h.dependencies.note}`, '');
  L.push('## Broken links', '', h.links.broken.length ? '' : `None among ${h.links.checked} internal links.`);
  for (const b of h.links.broken) L.push(`- ${b.url} → ${b.status || 'no answer'} (linked from ${b.from.join(', ')})`);
  L.push('', '## Not checked yet', '');
  for (const r of h.missing.routes) L.push(`- ${r.app} \`${r.pattern}\`: ${r.reason}`);
  if (h.missing.noH1.length) L.push('', `Pages without a main heading (h1): ${h.missing.noH1.join(', ')}`);
  if (h.missing.noDescription.length) L.push('', `Public pages without a search description: ${h.missing.noDescription.join(', ')}`);
  if (h.stress) { L.push('', '## Load test', ''); for (const r of h.stress.results) L.push(`- ${r.url}: p50 ${r.p50}ms, p95 ${r.p95}ms, ${r.errors}/${r.total} errors`); }
  return L.join('\n') + '\n';
}

export { tone };
