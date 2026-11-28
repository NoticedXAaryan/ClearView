// `clearview serve`: serve the gallery and save review comments into the repo. Binds to 127.0.0.1 only.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { capture, loadManifest } from '../capture/capture.mjs';
import { forCaptureDevice } from '../capture/presets.mjs';
import { mobileReports, saveMobileReport } from '../analyze/mobile.mjs';
import { buildGallery } from '../gallery/build.mjs';
import { startWebServers } from '../util/webserver.mjs';
import { addAttachment, addComment, deleteComment, loadReview, updateComment, MAX_ATTACHMENT_BYTES } from './store.mjs';
import { toPosix, readJson } from '../util/common.mjs';
import { taskBrief, ensureTask, rolesFor, updateAgentRouting } from '../agents/tasks.mjs';
import { runAsset } from '../agents/assets.mjs';
import { findPublicPatterns } from '../agents/section-references.mjs';
import { CONNECTORS, connectionSnippet } from '../agents/integrations.mjs';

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

/** Serve a file from `root` only if the resolved path stays inside it. */
function sendFile(res, root, rel, req) {
  const file = path.resolve(root, '.' + path.posix.normalize('/' + rel));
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
        if (['/api/agents', '/api/capture'].includes(p) && req.method === 'POST') {
          if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return json(res, 415, { error: 'Send JSON.' });
          const body = JSON.parse((await readBody(req, 32 * 1024)).toString('utf8'));
          if (p === '/api/agents') return json(res, 200, agentSettings(updateAgentRouting(config, body)));
          const target = loadManifest(config).screens.find((s) => s.id === body.screen);
          if (!target || typeof body.device !== 'string' || !body.device) return json(res, 400, { error: 'Choose a captured page and a device preset.' });
          forCaptureDevice(config, body.device);
          if (capturing) return json(res, 409, { error: 'A capture is already running.' });
          capturing = true;
          try {
            const stop = await startWebServers(config);
            const { count, manifest } = await capture(config, { app: target.appId, screen: target.id, device: body.device }).finally(stop);
            if (!count) return json(res, 422, { error: 'This page is unavailable on the selected device. Check your project configuration.' });
            buildGallery(config);
            return json(res, 200, { screen: manifest.screens.find((s) => s.id === target.id), generatedAt: manifest.generatedAt });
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
      return sendFile(res, config.outDir, p === '/' ? 'index.html' : p.slice(1), req);
    } catch (error) {
      return json(res, error.status ?? 400, { error: error.message });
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
