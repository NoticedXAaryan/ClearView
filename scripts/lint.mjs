#!/usr/bin/env node
// Dependency-free lint: syntax-check every JavaScript file and catch a few mistakes that have bitten us
// (control characters from scripted edits, leftover debug statements, the old project name).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const roots = ['bin', 'src', 'test', 'scripts', 'examples'];
const files = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.clearview', '.screenatlas', 'fixtures'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(mjs|js|cjs)$/.test(e.name)) files.push(p);
  }
};
for (const r of roots) if (fs.existsSync(r)) walk(r);
let failed = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { failed++; console.error(`✗ syntax: ${f}\n${r.stderr}`); }
  const text = fs.readFileSync(f, 'utf8');
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) { failed++; console.error(`✗ control character in ${f}`); }
  if (/^\s*debugger;?\s*$/m.test(text)) { failed++; console.error(`✗ debugger statement in ${f}`); }
  if (/screen ?atlas/i.test(text) && !f.endsWith('lint.mjs')) { failed++; console.error(`✗ old project name in ${f}`); }
}
console.log(failed ? `${failed} problem(s) in ${files.length} files` : `lint ok (${files.length} files)`);
process.exit(failed ? 1 : 0);
