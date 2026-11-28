// Exports: a folder of images, a PDF review book, and Open Design artifacts (one self-contained HTML per screen).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { loadManifest } from '../capture/capture.mjs';
import { launch } from '../capture/browser.mjs';
import { loadReview } from '../review/store.mjs';
import { escapeHtml, slug, writeText, writeJson, log } from '../util/common.mjs';

const issueText = (issues = []) => issues.filter((i) => i.severity !== 'info').map((i) => `${i.kind}: ${i.message}`);

/** Copy every screenshot to export/images/<app>/<screen>-<device>.png with an index.json. */
export function exportImages(config, { dest } = {}) {
  const manifest = loadManifest(config);
  const out = dest ?? path.join(config.outDir, 'export', 'images');
  fs.rmSync(out, { recursive: true, force: true });
  const index = [];
  for (const s of manifest.screens) {
    for (const [device, shot] of Object.entries(s.shots)) {
      if (!shot.file) continue;
      const rel = `${s.appId}/${slug(s.name)}-${device}.png`;
      fs.mkdirSync(path.join(out, s.appId), { recursive: true });
      fs.copyFileSync(path.join(config.outDir, shot.file), path.join(out, rel));
      index.push({ app: s.app, name: s.name, device, url: s.url, file: rel, issues: issueText(shot.issues) });
    }
  }
  for (const f of manifest.flows ?? []) {
    for (const st of f.steps) {
      const rel = `flows/${f.id}/${path.basename(st.file)}`;
      fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
      if (fs.existsSync(path.join(config.outDir, st.file))) fs.copyFileSync(path.join(config.outDir, st.file), path.join(out, rel));
      index.push({ flow: f.name, step: st.n, name: st.name, device: st.device, url: st.url, file: rel });
    }
    if (f.video) fs.copyFileSync(path.join(config.outDir, f.video), path.join(out, 'flows', f.id, path.basename(f.video)));
  }
  writeJson(path.join(out, 'index.json'), index);
  return { dir: out, count: index.length };
}

/** One page per screen and device, with findings and open comments, printed to PDF by Chromium. */
export async function exportPdf(config, { dest, devices } = {}) {
  const manifest = loadManifest(config);
  const review = loadReview(config.review.dir);
  const file = dest ?? path.join(config.outDir, 'export', `${slug(config.name)}-screens.pdf`);
  const pages = [];
  for (const s of manifest.screens) {
    for (const [device, shot] of Object.entries(s.shots)) {
      if (!shot.file || (devices && !devices.includes(device))) continue;
      const comments = review.comments.filter((c) => c.screen === s.id && c.device === device && c.status !== 'resolved');
      const findings = issueText(shot.issues);
      pages.push(`<section><h1>${escapeHtml(s.app)} · ${escapeHtml(s.name)} <small>${escapeHtml(device)}</small></h1>
<p class="url">${escapeHtml(s.url)}</p>
${findings.length ? `<ul class="f">${findings.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
<div class="img"><img src="${pathToFile(path.join(config.outDir, shot.file))}">${comments.map((c, i) => c.x != null ? `<b class="pin" style="left:${c.x * 100}%;top:${c.y * 100}%">${i + 1}</b>` : '').join('')}</div>
${comments.length ? `<ol class="c">${comments.map((c) => `<li>${escapeHtml(c.text)}${c.author ? ` <i>— ${escapeHtml(c.author)}</i>` : ''}</li>`).join('')}</ol>` : ''}</section>`);
    }
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
body{font:11pt system-ui,sans-serif;margin:0;color:#1d1a24}section{page-break-after:always;padding:0}h1{font-size:15pt;margin:0 0 2pt}h1 small{color:#676274;font-weight:500}
.url{color:#676274;margin:0 0 6pt;font-size:9pt}.f{color:#a15c00;font-size:9pt;margin:0 0 6pt}.img{position:relative;display:inline-block;max-width:100%}
img{max-width:100%;max-height:220mm;border:1px solid #ddd}.pin{position:absolute;transform:translate(-50%,-50%);background:#e11d48;color:#fff;border-radius:50%;width:16pt;height:16pt;text-align:center;line-height:16pt;font-size:9pt}
.c{font-size:10pt}.cover{display:flex;flex-direction:column;justify-content:center;height:250mm}
</style></head><body><section class="cover"><h1 style="font-size:28pt">${escapeHtml(config.name)}</h1><p>Every screen, captured ${new Date(manifest.generatedAt ?? Date.now()).toLocaleString()}. ${pages.length} pages.</p></section>${pages.join('\n')}</body></html>`;
  const htmlFile = file.replace(/\.pdf$/, '.html');
  writeText(htmlFile, html);
  const browser = await launch(config);
  try {
    const page = await browser.newPage();
    await page.goto(pathToFile(htmlFile), { waitUntil: 'load', timeout: 120000 });
    await page.pdf({ path: file, format: 'A4', margin: { top: '12mm', bottom: '12mm', left: '12mm', right: '12mm' }, printBackground: true });
  } finally { await browser.close(); }
  return { file, pages: pages.length };
}
const pathToFile = (p) => 'file:///' + path.resolve(p).split(path.sep).join('/').replace(/^\/+/, '');

/** Resolve how to call the Open Design CLI: `od` on PATH, or the desktop app's bundled daemon-cli.mjs via ELECTRON_RUN_AS_NODE. */
export function openDesignCommand(od = {}) {
  const env = { ...process.env };
  if (od.daemonUrl) env.OD_DAEMON_URL = od.daemonUrl;
  const cli = od.cli ?? process.env.OD_BIN;
  const runtime = od.electron ?? process.env.OD_ELECTRON;
  if (cli && runtime) return { cmd: runtime, pre: [cli], env: { ...env, ELECTRON_RUN_AS_NODE: '1' } };
  if (cli) return { cmd: process.execPath, pre: [cli], env };
  return { cmd: 'od', pre: [], env };
}

/** Re-encode a PNG as a scaled JPEG data URL using the browser we already have (no image library needed). */
async function jpegDataUrl(page, file, width) {
  const b64 = fs.readFileSync(file).toString('base64');
  await page.setContent(`<html><body style="margin:0;background:#fff"><img id="i" style="display:block;width:${width}px" src="data:image/png;base64,${b64}"></body></html>`);
  await page.waitForFunction(() => document.getElementById('i').complete);
  const box = await page.locator('#i').boundingBox();
  await page.setViewportSize({ width: Math.ceil(box.width), height: Math.min(16000, Math.ceil(box.height)) });
  const jpeg = await page.locator('#i').screenshot({ type: 'jpeg', quality: 78 });
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

export function openDesignHtml(config, s, desktop, phone, comments) {
  const notes = Object.entries(s.shots).flatMap(([device, sh]) => issueText(sh.issues).map((x) => `${device}: ${x}`));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(s.app)} · ${escapeHtml(s.name)} — ${escapeHtml(config.name)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;background:#f4f3f7;color:#1d1a24}
header{padding:24px 28px 8px}h1{margin:0;font-size:24px;letter-spacing:-.02em}p{margin:6px 0 0;color:#676274}
.notes{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.note{font-size:12px;font-weight:650;padding:3px 10px;border-radius:999px;background:rgba(161,92,0,.14);color:#8a4f00}.ok{background:rgba(23,114,69,.12);color:#177245}
main{display:grid;grid-template-columns:minmax(0,3fr) minmax(220px,1fr);gap:20px;padding:16px 28px 32px;align-items:start}
figure{margin:0;background:#fff;border-radius:20px;padding:14px;box-shadow:0 1px 2px rgba(0,0,0,.05),0 10px 28px -18px rgba(29,26,36,.35)}
figcaption{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#676274;margin:2px 4px 10px}img{display:block;width:100%;height:auto;border-radius:10px}
ol{margin:0 28px 28px;padding:16px 16px 16px 36px;background:#fff;border-radius:16px}@media(max-width:900px){main{grid-template-columns:1fr}}
</style></head><body>
<header><h1>${escapeHtml(s.app)} · ${escapeHtml(s.name)}</h1><p>Captured ${escapeHtml(new Date().toDateString())} · live: <a href="${escapeHtml(s.url)}">${escapeHtml(s.url)}</a></p>
<div class="notes">${notes.length ? notes.map((n) => `<span class="note">${escapeHtml(n)}</span>`).join('') : '<span class="note ok">no findings</span>'}</div></header>
<main>${desktop ? `<figure><figcaption>Desktop</figcaption><img src="${desktop}" alt="${escapeHtml(s.name)} on desktop"></figure>` : ''}${phone ? `<figure><figcaption>Phone</figcaption><img src="${phone}" alt="${escapeHtml(s.name)} on a phone"></figure>` : ''}</main>
${comments.length ? `<ol>${comments.map((c) => `<li>${escapeHtml(c.text)}${c.device ? ` <small>(${escapeHtml(c.device)})</small>` : ''}</li>`).join('')}</ol>` : ''}
</body></html>`;
}

/**
 * Write one artifact per screen to export/open-design/ and, unless dryRun, add each to an Open Design project with
 * `od artifacts create --name <app>/<screen>.html --input <file> --project <id>`.
 */
export async function exportOpenDesign(config, { project, dryRun = false, prefix = '' } = {}) {
  const od = config.openDesign ?? {};
  project ??= od.project;
  if (!project && !dryRun) throw new Error('Pass --project <id> or set openDesign.project in the config.');
  const manifest = loadManifest(config);
  const review = loadReview(config.review.dir);
  const outDir = path.join(config.outDir, 'export', 'open-design');
  fs.mkdirSync(outDir, { recursive: true });
  const { cmd, pre, env } = openDesignCommand(od);
  const browser = await launch(config);
  const page = await browser.newPage();
  let created = 0, failed = 0, written = 0;
  try {
    for (const s of manifest.screens) {
      const pick = (d) => (s.shots[d]?.file ? path.join(config.outDir, s.shots[d].file) : null);
      const desktopFile = pick('desktop') ?? pick(Object.keys(s.shots).find((d) => d !== 'phone'));
      const desktop = desktopFile ? await jpegDataUrl(page, desktopFile, 1440) : null;
      const phone = pick('phone') ? await jpegDataUrl(page, pick('phone'), 780) : null;
      const comments = review.comments.filter((c) => c.screen === s.id && c.status !== 'resolved');
      const name = `${prefix}${s.appId}/${slug(s.name)}.html`;
      const file = path.join(outDir, name.replace(/\//g, '__'));
      writeText(file, openDesignHtml(config, s, desktop, phone, comments));
      written++;
      if (dryRun) continue;
      const r = spawnSync(cmd, [...pre, 'artifacts', 'create', '--name', name, '--input', file, '--project', project], { env, encoding: 'utf8', timeout: 120000 });
      if (r.status === 0) created++;
      else { failed++; log(`✗ ${name}: ${(r.stderr || r.stdout || r.error?.message || '').trim().split('\n')[0].slice(0, 200)}`); continue; }
      log(`✓ ${name}`);
    }
  } finally { await browser.close(); }
  return { dir: outDir, written, created, failed, project };
}
