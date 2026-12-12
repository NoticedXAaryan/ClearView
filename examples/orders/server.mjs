// Runs the demo: the store on one port, admin on the next, and the order service under the store's /api.
import http from 'node:http';
import { html, MODULES, readModule } from './pages.mjs';
import { router } from './services/orders/src/routes.js';

const at = process.argv.indexOf('--port');
const PORT = Number(process.env.PORT ?? (at > 0 ? process.argv[at + 1] : 4571));
const ADMIN_PORT = Number(process.env.ADMIN_PORT ?? PORT + 1);

const serve = (app) => http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const name = decodeURIComponent(pathname.slice(1));
  if (pathname === '/health') return res.writeHead(200).end('ok');
  if (pathname === '/favicon.ico') return res.writeHead(204).end();
  if (app === 'store' && pathname.startsWith('/api/')) return router.handle(req, res);
  if (MODULES.includes(name)) return res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }).end(readModule(name));
  const order = /^\/orders\/(\d+)$/.exec(pathname);
  const page = pathname === '/' ? html(app, 'page.js') : app === 'store' && order ? html(app, 'orders/[id]/page.js', { id: order[1] }) : null;
  return res.writeHead(page ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(page ?? 'Not found');
});

serve('store').listen(PORT, '127.0.0.1');
serve('admin').listen(ADMIN_PORT, '127.0.0.1', () => console.log(`Orders demo: http://localhost:${PORT} and http://localhost:${ADMIN_PORT}`));
