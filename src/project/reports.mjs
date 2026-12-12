// Bring existing test results back to the code: JUnit XML, coverage summaries and contract comparisons.
// Readers are bounded, external entities are refused, logs and absolute paths are dropped. An imported pass is
// history: it never counts as a current rerun and never clears a newer failure.
import fs from 'node:fs';
import path from 'node:path';
import { hashText } from './inventory.mjs';
import { readJson, writeJson } from '../util/common.mjs';

const LIMIT = 10 * 1024 * 1024;
const MAX_CASES = 20000;
const file = (outDir) => path.join(outDir, 'test-reports.json');
const unescape = (s) => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e.toLowerCase()] ?? String.fromCodePoint(Math.min(0x10ffff, /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) || 0xfffd)));
/** One short line with local folders, addresses' query values and long tokens removed. */
export const cleanMessage = (text) => String(text ?? '').split(/\r?\n/)[0].replace(/(?:[A-Za-z]:)?(?:[\\/][\w .@()-]+){2,}[\\/]([\w.@-]+)/g, '$1').replace(/\?[^\s"')]*/g, '').replace(/[A-Za-z0-9_+/=-]{32,}/g, '[removed]').slice(0, 160).trim();

function attributes(text) {
  const out = {};
  for (const m of text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = unescape(m[2] ?? m[3]);
  return out;
}

export function parseJUnit(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('This report declares external entities. Export it without a DOCTYPE.');
  if (!/<testsuites?\b/.test(xml)) throw new Error('This is not a JUnit report.');
  const clean = xml.replace(/<!--[\s\S]*?-->/g, '').replace(/<(system-out|system-err)\b[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const cases = [];
  const suites = [];
  let ranAt = null, open = null;
  for (const m of clean.matchAll(/<(\/?)(testsuite|testcase|failure|error|skipped)\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
    const [, closing, tag, rest, selfClosing] = m;
    if (closing) { if (tag === 'testsuite') suites.pop(); if (tag === 'testcase') open = null; continue; }
    const a = attributes(rest);
    if (tag === 'testsuite') { if (a.timestamp && !Number.isNaN(Date.parse(a.timestamp))) ranAt ??= new Date(a.timestamp).toISOString(); if (!selfClosing) suites.push(a); } else if (tag === 'testcase') {
      if (cases.length >= MAX_CASES) throw new Error(`A report can hold up to ${MAX_CASES} tests.`);
      const item = { name: String(a.name ?? 'unnamed test').slice(0, 200), suite: (a.classname ?? suites.at(-1)?.name ?? '').slice(0, 200), file: a.file ?? suites.at(-1)?.file ?? null, durationMs: Number(a.time) >= 0 ? Math.round(Number(a.time) * 1000) : null, outcome: 'passed', message: null };
      cases.push(item);
      open = selfClosing ? null : item;
    } else if (open) { open.outcome = tag === 'skipped' ? 'skipped' : 'failed'; if (a.message) open.message = cleanMessage(a.message); }
  }
  const opened = (clean.match(/<testcase\b/g) ?? []).length;
  if (!/<\/testsuites?>\s*$/.test(clean.trim()) && !/<testsuites?\b[^>]*\/>\s*$/.test(clean.trim())) throw new Error('This report ends early. Run the tests again and import the finished file.');
  if (opened !== cases.length) throw new Error('This report could not be read completely.');
  return { kind: 'tests', ranAt, cases };
}

function parseJson(doc) {
  if (doc?.total?.lines && typeof doc === 'object') {
    const pct = (x) => (Number.isFinite(x?.pct) ? x.pct : null);
    return { kind: 'coverage', ranAt: null, total: { lines: pct(doc.total.lines), branches: pct(doc.total.branches) }, files: Object.entries(doc).filter(([k]) => k !== 'total').slice(0, MAX_CASES).map(([name, v]) => ({ file: name, lines: pct(v.lines), branches: pct(v.branches) })) };
  }
  if (Array.isArray(doc?.contracts)) return { kind: 'contracts', ranAt: typeof doc.ranAt === 'string' && !Number.isNaN(Date.parse(doc.ranAt)) ? new Date(doc.ranAt).toISOString() : null, contracts: doc.contracts.slice(0, 2000).map((c) => ({ operation: cleanMessage(c.operation), field: String(c.field ?? '').slice(0, 80), expected: String(c.expected ?? '').slice(0, 30), observed: String(c.observed ?? '').slice(0, 30), consumer: typeof c.consumer === 'string' ? c.consumer.replaceAll('\\', '/').slice(0, 200) : null })) };
  throw new Error('This JSON file is not a coverage summary or a contract comparison.');
}

/** Verify that a reported path names a file in this project. Anything else is dropped. */
function verifiedPath(index, root, value) {
  if (!value) return null;
  const clean = String(value).replaceAll('\\', '/');
  const base = root.replaceAll('\\', '/').replace(/\/$/, '') + '/';
  const rel = clean.toLowerCase().startsWith(base.toLowerCase()) ? clean.slice(base.length) : clean.replace(/^\.\//, '');
  if (index.files.some((f) => f.path === rel)) return rel;
  const tail = index.files.filter((f) => f.path.endsWith('/' + rel));
  return tail.length === 1 ? tail[0].path : null;
}

export function importReport(ctx, index, source, { revision = null, branch = null, mode = 'local' } = {}) {
  const stat = fs.statSync(source);
  if (!stat.isFile() || stat.size > LIMIT) throw new Error('Choose a report file of up to 10 MB.');
  const text = fs.readFileSync(source, 'utf8').replace(/^﻿/, '').trim();
  let report;
  if (text.startsWith('<')) report = parseJUnit(text);
  else { let doc; try { doc = JSON.parse(text); } catch { throw new Error('This report is not valid JSON or XML.'); } report = parseJson(doc); }
  const place = (v) => verifiedPath(index, ctx.root, v);
  if (report.cases) report.cases = report.cases.map((c) => { const p = place(c.file) ?? place(c.suite); return { ...c, file: p, suite: p ? null : cleanMessage(c.suite), id: hashText(`${p ?? c.suite}|${c.name}`).slice(0, 12) }; });
  if (report.files) report.files = report.files.map((f) => ({ ...f, file: place(f.file) })).filter((f) => f.file);
  if (report.contracts) report.contracts = report.contracts.map((c) => ({ ...c, consumer: place(c.consumer) }));
  const saved = readReports(ctx.outDir);
  const entry = { id: 'r_' + hashText(text).slice(0, 10), importedAt: new Date().toISOString(), ...report, ranAt: report.ranAt ?? new Date(stat.mtimeMs).toISOString(), ranAtSource: report.ranAt ? 'report' : 'file date', snapshot: index.snapshot, revision, branch, mode: ['local', 'ci'].includes(mode) ? mode : 'local' };
  // Coverage can be re-imported; keep the latest 20 reports.
  writeJson(file(ctx.outDir), { version: 1, reports: [entry, ...saved.filter((r) => r.id !== entry.id)].slice(0, 20) });
  return entry;
}

export function readReports(outDir) {
  const saved = readJson(file(outDir), null);
  return saved?.version === 1 && Array.isArray(saved.reports) ? saved.reports : [];
}

/** Latest outcome per test, newest run first. A pass from an older snapshot is shown as out of date. */
export function testStatus(index, reports, commandFor = () => null) {
  const latest = new Map();
  for (const r of reports.filter((x) => x.cases).sort((a, b) => b.ranAt.localeCompare(a.ranAt))) for (const c of r.cases) if (!latest.has(c.id)) latest.set(c.id, { ...c, ranAt: r.ranAt, mode: r.mode, revision: r.revision, branch: r.branch, current: r.snapshot === index.snapshot });
  const owner = new Map(index.files.map((f) => [f.path, f.owner]));
  const tests = [...latest.values()].map((t) => ({ ...t, rerun: t.file ? commandFor(owner.get(t.file), t.file) : null }));
  const weight = { failed: 0, skipped: 1, passed: 2 };
  return {
    tests: tests.sort((a, b) => weight[a.outcome] - weight[b.outcome] || (a.file ?? '').localeCompare(b.file ?? '') || a.name.localeCompare(b.name)),
    totals: { failed: tests.filter((t) => t.outcome === 'failed').length, skipped: tests.filter((t) => t.outcome === 'skipped').length, passed: tests.filter((t) => t.outcome === 'passed' && t.current).length, outdatedPasses: tests.filter((t) => t.outcome === 'passed' && !t.current).length },
    coverage: reports.find((r) => r.kind === 'coverage') ?? null,
    contracts: reports.filter((r) => r.kind === 'contracts').flatMap((r) => r.contracts.map((c) => ({ ...c, ranAt: r.ranAt, current: r.snapshot === index.snapshot }))),
  };
}
