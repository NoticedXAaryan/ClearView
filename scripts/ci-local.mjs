#!/usr/bin/env node
// Run the same checks as .github/workflows/ci.yml on your own machine: lint, unit tests, end-to-end test,
// licence check and a dry pack. Usage: pnpm ci
import { spawnSync } from 'node:child_process';

const steps = [
  ['lint', ['node', 'scripts/lint.mjs']],
  ['unit + e2e tests', ['node', 'scripts/test.mjs'], { CLEARVIEW_E2E: '1' }],
  ['licences', ['node', 'scripts/licenses.mjs', '--check']],
  ['package contents', ['npm', 'pack', '--dry-run', '--json']],
];
let failed = 0;
for (const [name, [cmd, ...args], env] of steps) {
  const t = Date.now();
  process.stdout.write(`▶ ${name} … `);
  // Tests print as they run, so a waiting suite is visible. Every step has a time limit.
  const live = name.includes('tests');
  if (live) console.log('');
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 15 * 60 * 1000, stdio: live ? 'inherit' : 'pipe', shell: process.platform === 'win32' && cmd === 'npm', env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? 'ok' : 'FAILED'} (${((Date.now() - t) / 1000).toFixed(1)}s)`);
  if (r.error?.code === 'ETIMEDOUT') console.log('Stopped after 15 minutes. The last test printed above was still running.');
  if (!ok) console.log((r.stdout || '').split('\n').slice(-40).join('\n'), r.stderr || '');
}
console.log(failed ? `\n${failed} step(s) failed` : '\nAll checks passed.');
process.exit(failed ? 1 : 0);
