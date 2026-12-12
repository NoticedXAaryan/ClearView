#!/usr/bin/env node
// Run every test/*.test.mjs with node:test. A script (not a glob) so it works the same on Node 20 and 22.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';

const files = fs.readdirSync('test').filter((f) => f.endsWith('.test.mjs')).map((f) => `test/${f}`);
const r = spawnSync(process.execPath, ['--test', '--test-reporter=spec', '--test-timeout=330000', ...files], { stdio: 'inherit' });
process.exit(r.status ?? 1);
