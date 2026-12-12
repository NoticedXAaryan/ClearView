// `clearview stress`: a short, polite load test of captured public pages. GET requests only, local and staging
// hosts by default (anything else needs --allow-remote and should be a system you own).
import path from 'node:path';
import { loadManifest } from '../capture/capture.mjs';
import { writeJson, log } from '../util/common.mjs';

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost|.+\.test)$/;

function percentile(sorted, p) { return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0; }

export async function stress(config, { concurrency = 8, seconds = 10, allowRemote = false, app, limit = 12 } = {}) {
  const manifest = loadManifest(config);
  const fixtures = new Set([...(config.apps ?? []).filter((a) => a.fixtures), ...(manifest.apps ?? []).filter((a) => a.mode === 'fixture')].map((a) => a.id));
  const urls = [...new Set(manifest.screens.filter((s) => !s.auth && !fixtures.has(s.appId) && (!app || s.appId === app)).map((s) => s.url))].slice(0, limit);
  for (const u of urls) {
    const host = new URL(u).hostname;
    if (!LOCAL.test(host) && !allowRemote) throw new Error(`Refusing to load-test ${host}: only local hosts by default. Pass --allow-remote for a staging system you own.`);
  }
  const results = [];
  for (const url of urls) {
    const times = []; let errors = 0, total = 0;
    const until = Date.now() + seconds * 1000;
    const worker = async () => {
      while (Date.now() < until) {
        const t = performance.now();
        try { const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000) }); await r.arrayBuffer(); if (r.status >= 500) errors++; }
        catch { errors++; }
        times.push(Math.round(performance.now() - t)); total++;
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    times.sort((a, b) => a - b);
    const r = { url, total, errors, rps: Math.round(total / seconds), p50: percentile(times, 50), p95: percentile(times, 95), max: times[times.length - 1] ?? 0 };
    results.push(r);
    log(`  ${url}  ${r.rps} req/s  p50 ${r.p50}ms  p95 ${r.p95}ms  errors ${errors}/${total}`);
  }
  const report = { generatedAt: new Date().toISOString(), concurrency, seconds, results };
  writeJson(path.join(config.outDir, 'stress.json'), report);
  return report;
}
