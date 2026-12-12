// `clearview serve`: serve the gallery and save review comments into the repo. Binds to 127.0.0.1 only.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { capture, loadManifest } from '../capture/capture.mjs';
import { runFlows } from '../capture/flows.mjs';
import { forCaptureDevice } from '../capture/presets.mjs';
import { mobileReports, saveMobileReport } from '../analyze/mobile.mjs';
import { buildGallery } from '../gallery/build.mjs';
import { startWebServers } from '../util/webserver.mjs';
import { addAttachment, addComment, deleteComment, loadReview, recordAttempt, saveSnapshot, updateComment, MAX_ATTACHMENT_BYTES } from './store.mjs';
import { toPosix, readJson, slug } from '../util/common.mjs';
import { taskBrief, ensureTask, rolesFor, updateAgentRouting } from '../agents/tasks.mjs';
import { runAsset } from '../agents/assets.mjs';
import { findPublicPatterns } from '../agents/section-references.mjs';
import { CONNECTORS, connectionSnippet } from '../agents/integrations.mjs';
import { galleryProjection, openProject, OPERATIONS } from '../project/index.mjs';
import { markExpected, readExpected, reviewStates } from './expected.mjs';
import { workflowMarkdown } from '../project/history.mjs';

const TYPES = { '.webmanifest': 'application/manifest+json', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.mp4': 'video/mp4', '.md': 'text/markdown; charset=utf-8', '.pdf': 'application/pdf' };

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('Request body too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Working data that holds source structure or history. It is only available through the allow-listed API below.
const PRIVATE = /^\/?(project|traces)(\/|$)|^\/?(history|review-backup|test-reports)\.json$|(^|\/)\./i;

/** Serve a file from `root` only if the resolved path stays inside it. */
function sendFile(res, root, rel, req) {
  const file = path.resolve(root, '.' + path.posix.normalize('/' + rel));
  // A link inside the folder must not lead out of it.
  try { const real = fs.realpathSync(file), base = fs.realpathSync(root); if (real !== base && !real.startsWith(base + path.sep)) { res.writeHead(403).end(); return; } } catch { res.writeHead(404).end('Not found'); return; }
  if (!file.startsWith(path.resolve(root) + path.sep) && file !== path.resolve(root)) { res.writeHead(403).end(); return; }
  let stat;
  try { stat = fs.statSync(file); } catch { res.writeHead(404).end('Not found'); return; }
  if (stat.isDirectory()) return sendFile(res, root, rel.replace(/\/?$/, '/index.html'), req);
  const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range && type.startsWith('video/')) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Number(range[2]) : stat.size - 1;
    res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${stat.size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { 'content-type': type, 'content-length': stat.size, 'cache-control': 'no-cache', 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}

export function createServer(config, { meta: metaFn } = {}) {
  const meta = metaFn ?? (() => ({ manifest: loadManifest(config), roles: rolesFor(config), galleryRel: toPosix(path.relative(config.review.dir, config.outDir)) || '.' }));
  let capturing = false;
  const project = openProject(config, { background: true, tasks: () => { const roles = rolesFor(config); return loadReview(config.review.dir).comments.map((c) => ensureTask(c, roles)); } });
  // One scan at a time, in the background. Reading the saved index stays available while it runs.
  let scan = null;
  function startScan() {
    if (scan?.running) return scan;
    const abort = new AbortController();
    const job = { running: true, stage: 'discovery', files: 0, error: null, abort };
    scan = job;
    project.scan({ signal: abort.signal, onProgress: (p) => Object.assign(job, p) })
      .then(({ stats }) => { job.stats = stats; try { buildGallery(config); } catch { /* the index is saved; the static copy can be rebuilt later */ } }, (error) => { job.error = { code: error.code ?? 'FAILED', message: error.message }; })
      .finally(() => { job.running = false; });
    return job;
  }
  const scanState = () => (scan ? { running: scan.running, stage: scan.stage, files: scan.files, error: scan.error, stats: scan.stats ?? null } : null);
  const LIST_ARGS = new Set(['targets', 'kind']);
  const NAMES = new Set(['query', 'kind', 'scope', 'limit', 'cursor', 'budget', 'target', 'targets', 'depth', 'from', 'to', 'since', 'dependency', 'task', 'journey', 'step', 'id', 'path', 'changed', 'check', 'patch', 'fresh', 'wait', 'snapshot', 'screen', 'run', 'state', 'observation', 'element', 'role', 'all']);
  function queryArgs(params) {
    const args = {};
    for (const key of new Set(params.keys())) {
      if (!NAMES.has(key)) continue;
      const values = params.getAll(key).map((v) => v.slice(0, 1000));
      args[key] = LIST_ARGS.has(key) ? values.slice(0, 200) : ['changed', 'check', 'patch', 'all'].includes(key) ? values[0] === 'true' : ['limit', 'budget', 'depth'].includes(key) ? Number(values[0]) || undefined : values[0];
    }
    return args;
  }
  const agentSettings = ({ agents, roles }) => ({ agents, roles });
  const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const p = decodeURIComponent(url.pathname);
    try {
      // Only answer to local host names (blocks DNS-rebinding pages from reaching the API).
      const host = String(req.headers.host ?? '').replace(/:\d+$/, '');
      if (!['localhost', '127.0.0.1', '[::1]'].includes(host) && !host.endsWith('.localhost')) return json(res, 403, { error: 'host not allowed' });
      if (p.startsWith('/api/')) {
        // Same-origin only: reject cross-site writes from other pages open in the browser.
        const origin = req.headers.origin;
        if (req.method !== 'GET' && origin && new URL(origin).host !== req.headers.host) return json(res, 403, { error: 'cross-origin request refused' });
        if (p.startsWith('/api/project/')) {
          const op = p.slice('/api/project/'.length);
          if (req.method === 'GET') {
            if (op === 'status') { const s = project.snapshot(); return json(res, 200, { available: !!s, snapshot: s?.snapshot ?? null, scannedAt: s?.scannedAt ?? null, scan: scanState(), operations: OPERATIONS }); }
            if (op === 'overview') return json(res, 200, galleryProjection(project));
            if (op === 'runs') return json(res, 200, { runs: project.runs(url.searchParams.get('subject')) });
            if (op === 'compare-runs') return json(res, 200, project.compareRuns(url.searchParams.get('a'), url.searchParams.get('b')));
            if (op === 'workflow') { const o = project.outline(url.searchParams.get('journey')); return o ? json(res, 200, { ...o, markdown: workflowMarkdown(o) }) : json(res, 404, { error: 'No recorded journey has that name.' }); }
            if (!Object.hasOwn(OPERATIONS, op)) return json(res, 404, { error: 'unknown question' });
            return json(res, 200, await project.run(op, queryArgs(url.searchParams)));
          }
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
          if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
          const body = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8') || '{}');
          if (op === 'scan') { startScan(); return json(res, 202, { scan: scanState() }); }
          if (op === 'cancel') { scan?.abort.abort(); return json(res, 200, { scan: scanState() }); }
          if (op === 'correct') { const saved = project.correct(String(body.id), { kind: body.kind, url: body.url, note: body.note, remove: !!body.remove }); startScan(); return json(res, 200, { saved }); }
          if (op === 'note') return json(res, 200, { notes: project.noteJourney(String(body.journey), { after: body.after, text: body.text }) });
          return json(res, 404, { error: 'unknown action' });
        }
        if (p === '/api/states/review' && req.method === 'POST') {
          if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
          return json(res, 200, reviewStates(config, JSON.parse(await readBody(req, 4096))));
        }
        if (p === '/api/findings/expected') {
          if (req.method === 'GET') return json(res, 200, readExpected(config));
          if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
          if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
          return json(res, 200, markExpected(config, { ...JSON.parse(await readBody(req, 8 * 1024)), snapshot: project.snapshot()?.snapshot ?? null }));
        }
        const assetAction = p.match(/^\/api\/assets\/([a-zA-Z0-9_-]+)\/(generate|collect)$/);
        if (assetAction && req.method === 'POST') {
          if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
          return json(res, 200, await runAsset(config, assetAction[1], assetAction[2], meta()));
        }
        if (p === '/api/reference-search' && req.method === 'POST') {
          if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
          const { query } = JSON.parse(await readBody(req, 2048));
          return json(res, 200, await findPublicPatterns(query));
        }
        if (p === '/api/mobile-reports' && req.method === 'GET') return json(res, 200, mobileReports(config));
        if (p === '/api/mobile-reports' && req.method === 'POST') {
          if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
          const body = JSON.parse(await readBody(req, 1024 * 1024));
          return json(res, 200, saveMobileReport(config, body));
        }
        if (p === '/api/health') return json(res, 200, { ok: true, project: config.name });
        if (p === '/api/review' && req.method === 'GET') { const r = loadReview(config.review.dir); const roles = rolesFor(config); r.comments.forEach((c) => ensureTask(c, roles)); return json(res, 200, r); }
        const brief = p.match(/^\/api\/briefs\/([a-zA-Z0-9_-]+)$/);
        if (brief && req.method === 'GET') {
          const note = loadReview(config.review.dir).comments.find((item) => item.id === brief[1]);
          if (!note) return json(res, 404, { error: 'Task not found.' });
          ensureTask(note, rolesFor(config));
          return json(res, 200, { text: taskBrief(note, { config, manifest: loadManifest(config), index: readJson(path.join(config.outDir, 'index.json'), null) }) });
        }
        if (p === '/api/agents' && req.method === 'GET') return json(res, 200, {
          ...agentSettings(rolesFor(config)),
          connectors: CONNECTORS.map((client) => ({ ...client, snippet: connectionSnippet(client.id, config.file ?? undefined) })),
        });
        if (p === '/api/journeys/run' && req.method === 'POST') {
          if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
          const body = JSON.parse(await readBody(req, 4096));
          const scenario = config.flows.find((flow) => slug(flow.name) === body?.flow);
          if (!scenario) return json(res, 404, { error: 'Choose a journey defined in this project.' });
          if (capturing) return json(res, 409, { error: 'A capture or journey is already running.' });
          capturing = true;
          try {
            const app = config.apps.find((item) => item.id === scenario.app || item.name === scenario.app);
            const stop = app?.fixtures ? async () => {} : await startWebServers(config);
            const { manifest } = await runFlows(config, { only: scenario.name, scenario: typeof body.scenario === 'string' ? body.scenario : null }).finally(stop);
            buildGallery(config);
            return json(res, 200, { flow: manifest.flows.find((flow) => flow.id === (body.scenario ? `${body.flow}--${body.scenario}` : body.flow)), generatedAt: manifest.generatedAt });
          } finally { capturing = false; }
        }
        if (['/api/agents', '/api/capture'].includes(p) && req.method === 'POST') {
          if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
          const body = JSON.parse((await readBody(req, 32 * 1024)).toString('utf8'));
          if (p === '/api/agents') return json(res, 200, agentSettings(updateAgentRouting(config, body)));
          const task = body.task ? loadReview(config.review.dir).comments.find((c) => c.id === body.task) : null;
          if (body.task && task?.state !== 'review') return json(res, 409, { error: 'This task is no longer ready for checking.' });
          if (task && (task.attempts?.at(-1)?.id ?? null) !== body.previous) return json(res, 409, { error: 'Refresh to see the current check.' });
          if (task && body.source === 'preview') {
            if (!task.preview?.file || !fs.existsSync(path.join(config.outDir, task.preview.file))) return json(res, 422, { error: 'Import a staged preview for this task first.' });
            return json(res, 200, { task: recordAttempt(config.review.dir, task.id, task.preview, 'preview', body.previous, meta()) });
          }
          const target = loadManifest(config).screens.find((s) => s.id === (task?.screen ?? body.screen));
          const device = task?.device ?? body.device;
          if (!target || typeof device !== 'string' || !device) return json(res, 400, { error: 'Choose a captured page and a device preset.' });
          forCaptureDevice(config, device);
          if (capturing) return json(res, 409, { error: 'A capture is already running.' });
          capturing = true;
          try {
            const stop = config.apps.find((app) => app.id === target.appId)?.fixtures ? async () => {} : await startWebServers(config);
            const { count, manifest } = await capture(config, { app: target.appId, screen: target.id, device, scenario: !task && typeof body.scenario === 'string' ? body.scenario : undefined }).finally(stop);
            if (!count) return json(res, 422, { error: 'This page is unavailable on the selected device. Check your project configuration.' });
            const screen = manifest.screens.find((s) => s.id === target.id);
            let updated;
            if (task) {
              const snapshot = saveSnapshot(config.outDir, config.outDir, screen?.shots?.[device], screen);
              updated = recordAttempt(config.review.dir, task.id, snapshot, 'recapture', body.previous, meta());
            }
            buildGallery(config);
            return json(res, 200, { screen, generatedAt: manifest.generatedAt, task: updated });
          } finally { capturing = false; }
        }
        if (p === '/api/comments' && req.method === 'POST') {
          const body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}');
          return json(res, 201, addComment(config.review.dir, { ...body, author: body.author ?? config.review.author }, meta()));
        }
        const m = p.match(/^\/api\/comments\/([A-Za-z0-9_-]+)(\/attachments)?$/);
        if (m && m[2] && req.method === 'POST') {
          const bytes = await readBody(req, MAX_ATTACHMENT_BYTES + 1);
          return json(res, 201, addAttachment(config.review.dir, m[1], bytes, req.headers['content-type'] ?? '', meta()));
        }
        if (m && req.method === 'PATCH') {
          const body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}');
          return json(res, 200, updateComment(config.review.dir, m[1], body, meta()));
        }
        if (m && req.method === 'DELETE') return json(res, 200, deleteComment(config.review.dir, m[1], meta()));
        return json(res, 404, { error: 'unknown endpoint' });
      }
      if (p.startsWith('/review/')) return sendFile(res, config.review.dir, p.slice('/review/'.length), req);
      if (PRIVATE.test(p)) return res.writeHead(404).end('Not found');
      return sendFile(res, config.outDir, p === '/' ? 'index.html' : p.slice(1), req);
    } catch (error) {
      return json(res, error.status ?? 400, { error: error.message, ...(error.code && /^[A-Z_]+$/.test(error.code) && !/^E[A-Z]+$/.test(error.code) ? { code: error.code } : {}) });
    }
  });
}

export function serve(config, { port = 6450, host = '127.0.0.1', meta } = {}) {
  const server = createServer(config, { meta });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({ server, url: `http://${host === '127.0.0.1' ? 'localhost' : host}:${server.address().port}/` }));
  });
}
