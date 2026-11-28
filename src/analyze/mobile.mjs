import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readJson } from '../util/common.mjs';

export const mobileReports = (config) => readJson(path.join(config.outDir, 'mobile-reports.json'), {});

export function saveMobileReport(config, { platform, cases } = {}) {
  if (!['android', 'ios'].includes(platform) || !Array.isArray(cases) || cases.length < 1 || cases.length > 2000) {
    throw new Error('Choose a platform and a report with 1–2,000 test cases.');
  }
  const tests = cases.map(({ name, outcome }) => {
    if (typeof name !== 'string' || !name.trim() || name.length > 240 || !['passed', 'failed', 'error', 'skipped'].includes(outcome)) {
      throw new Error('Invalid test case name or outcome.');
    }
    return { name, outcome };
  });
  const reports = mobileReports(config);
  reports[platform] = { importedAt: new Date().toISOString(), tests };
  fs.mkdirSync(config.outDir, { recursive: true });
  const file = path.join(config.outDir, 'mobile-reports.json');
  const temp = file + '.' + randomUUID();
  try { fs.writeFileSync(temp, JSON.stringify(reports)); fs.renameSync(temp, file); }
  finally { fs.rmSync(temp, { force: true }); }
  return reports;
}
