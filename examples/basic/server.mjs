// A tiny demo product for the basic example and the test suite. No dependencies.
// Pages: / (home), /pricing, /about (intentionally 404), /login, /account (signed in), /items/:id,
// and /wide (deliberately scrolls sideways and logs a console error) so the checks have something to find.
import http from 'node:http';

const PORT = Number(process.env.PORT ?? 4455);
const USER = 'demo@example.test';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'demo-password';

const page = (title, body, extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Demo</title><style>
body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#fafafa;color:#222}header{display:flex;gap:16px;padding:16px 24px;background:#111;color:#fff}
header a{color:#fff}main{padding:32px 24px;max-width:960px}.card{background:#fff;border-radius:14px;padding:20px;box-shadow:0 1px 3px rgba(0,0,0,.1);margin:12px 0}
button,input{font:inherit;padding:10px 14px;border-radius:10px;border:1px solid #ccc}button{background:#4f46e5;color:#fff;border:0}
.step{display:none}.step.on{display:block}@media(prefers-reduced-motion:no-preference){.step.on{animation:in .4s ease-out}@keyframes in{from{opacity:0;transform:translateY(10px)}}}
</style>${extra}</head><body><header><b>Demo</b><a href="/">Home</a><a href="/pricing">Pricing</a><a href="/account">Account</a><a href="/items/1">Item</a></header><main><h1>${title}</h1>${body}</main></body></html>`;

const signedIn = (req) => /(?:^|;\s*)demo_session=ok/.test(req.headers.cookie ?? '');

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const send = (status, html, headers = {}) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers }); res.end(html); };
  if (url.pathname === '/') return send(200, page('Welcome', '<div class="card"><p>A small product to try Clear View on.</p><a href="/signup">Start the sign-up flow</a></div>'));
  if (url.pathname === '/pricing') return send(200, page('Pricing', '<div class="card"><h2>Starter</h2><p>Free</p></div><div class="card"><h2>Team</h2><p>$12 per seat</p></div>'));
  if (url.pathname === '/wide') return send(200, page('Wide table', '<div style="width:1800px" class="card">This card is wider than any phone.</div><script>console.error("demo: failed to load widget")</script>'));
  if (url.pathname === '/login' && req.method === 'GET') return send(200, page('Sign in', `<form method="post" class="card"><p><label>Email <input type="email" name="email" autocomplete="username"></label></p><p><label>Password <input type="password" name="password"></label></p><button>Sign in</button></form>`));
  if (url.pathname === '/login' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const form = new URLSearchParams(body);
      if (form.get('email') === USER && form.get('password') === PASSWORD) return send(303, '', { location: '/account', 'set-cookie': 'demo_session=ok; Path=/; HttpOnly; SameSite=Lax' });
      return send(401, page('Sign in', '<p class="card">Wrong email or password.</p>'));
    });
    return;
  }
  if (url.pathname === '/account') {
    if (!signedIn(req)) return send(303, '', { location: '/login' });
    return send(200, page('Your account', `<div class="card"><p>Signed in as ${USER}.</p></div>`));
  }
  const item = url.pathname.match(/^\/items\/(\d+)$/);
  if (item) return send(200, page(`Item ${item[1]}`, '<div class="card">Item details.</div>'));
  if (url.pathname === '/signup') return send(200, page('Sign up', `
<div class="card step on" data-step="1"><h2>Your name</h2><input aria-label="Name" value="Sam"><p><button onclick="next(2)">Continue</button></p></div>
<div class="card step" data-step="2"><h2>Pick a plan</h2><p><button onclick="next(3)">Starter</button></p></div>
<div class="card step" data-step="3"><h2>All set</h2><p>Welcome aboard.</p></div>
<script>function next(n){document.querySelectorAll('.step').forEach(s=>s.classList.toggle('on', s.dataset.step==n));}</script>`));
  if (url.pathname === '/api/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
  return send(404, page('This page could not be found', '<p>404</p>'));
});

server.listen(PORT, '127.0.0.1', () => console.log(`demo product on http://localhost:${PORT}`));
