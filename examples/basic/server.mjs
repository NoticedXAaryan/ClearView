// A tiny demo product for the basic example and the test suite. No dependencies.
// Pages: / (home), /pricing, /about (intentionally 404), /login, /account (signed in), /items/:id,
// and /wide (deliberately scrolls sideways and logs a console error) so the checks have something to find.
import http from 'node:http';

const PORT = Number(process.env.PORT ?? 4455);
const USER = 'demo@example.test';
const PASSWORD = process.env.DEMO_PASSWORD ?? 'demo-password';
const plans = [{ id: 'starter', price: 0 }, { id: 'team', price: 12 }];

const page = (title, body, extra = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · Fieldnote demo</title><style>
*{box-sizing:border-box}body{font:16px/1.55 system-ui,sans-serif;margin:0;background:#f5f2ed;color:#241b31}
header{border-bottom:1px solid #dfd7e5;background:#fffcfb}nav{max-width:1100px;margin:auto;display:flex;align-items:center;flex-wrap:wrap;gap:12px 21px;padding:18px 24px}
nav b{margin-right:auto;font-size:20px;letter-spacing:-.05em}a{color:#5a337d;font-weight:600}nav a{font-size:14px;text-decoration:none}
main{padding:32px 24px 64px;max-width:1100px;margin:auto}h1{font-size:clamp(38px,6vw,67px);line-height:1.05;letter-spacing:-.065em;margin:10px 0 26px}
h2{letter-spacing:-.035em;margin:0 0 8px}.card{background:#fffcfb;border:1px solid #dfd7e5;border-radius:14px;padding:24px;margin:12px 0}
.intro{display:grid;grid-template-columns:1.2fr 1fr;gap:24px;align-items:center;padding:clamp(23px,5vw,54px);border-radius:18px;background:#37254e;color:#fffaf6}
.intro h2{font-size:clamp(28px,4vw,53px);line-height:1.03}.intro p{color:#e5dbe9}.intro a{display:inline-block;background:#fddec8;color:#37254e;padding:9px 14px;border-radius:7px;text-decoration:none}
.sample-board{display:grid;gap:9px;padding:16px;border-radius:12px;background:#f1e8f5;color:#37254e;box-shadow:8px 10px 0 #543d70}
.sample-board span{display:flex;justify-content:space-between;gap:12px;padding:8px 10px;border-radius:6px;background:#fffcfb;font-size:13px}.sample-board small{color:#594475}.sample-board b{font-size:14px}
.plans{display:grid;grid-template-columns:1fr 1fr;gap:14px}.plans .card{padding:26px}.plans .card:nth-child(2){background:#eee5f4;border-color:#c8b3d7}
.plans strong{font-size:34px;letter-spacing:-.04em}.plans ul{padding-left:20px}.plans a{display:inline-block;margin-top:4px}
button,input{font:inherit;padding:9px 13px;border-radius:8px;border:1px solid #b3a4bd;max-width:100%}button{background:#5a337d;color:white;border-color:#5a337d}
@media(max-width:620px){main{padding:24px 17px 46px}nav{padding:13px 17px;gap:7px 12px}nav b{flex-basis:100%}.intro,.plans{grid-template-columns:1fr}.plans .card{margin:0}}
.step{display:none}.step.on{display:block}@media(prefers-reduced-motion:no-preference){.step.on{animation:in .4s ease-out}@keyframes in{from{opacity:0;transform:translateY(10px)}}}
</style>${extra}</head><body><header><nav aria-label="Main"><b>Fieldnote</b><a href="/">Home</a><a href="/pricing">Pricing</a><a href="/account">Account</a><a href="/items/1">Item</a></nav></header><main><h1>${title}</h1>${body}</main></body></html>`;

const signedIn = (req) => /(?:^|;\s*)demo_session=ok/.test(req.headers.cookie ?? '');

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const send = (status, html, headers = {}) => { res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...headers }); res.end(html); };
  if (url.pathname === '/') return send(200, page('Your work, in view.', '<section class="intro"><div><h2>Keep track of what your team is shipping.</h2><p>Plan work, share progress and give each decision a place to live.</p><a href="/signup">Start the sign-up flow</a></div><div class="sample-board"><b>Spring launch</b><span>Update account page <small>In review</small></span><span>Write release notes <small>In progress</small></span><span>Choose launch date <small>Done</small></span></div></section>'));
  if (url.pathname === '/pricing') return send(200, page('Pricing', '<p>Pick a workspace for the way you work.</p><div class="plans"><section class="card"><h2>Starter</h2><strong>Free</strong><ul><li>One workspace</li><li>Personal task lists</li><li>Share a project link</li></ul><a href="/signup">Choose Starter</a></section><section class="card"><h2>Team</h2><strong>$12</strong> per seat<ul><li>Shared project boards</li><li>Team task assignments</li><li>Weekly progress summaries</li></ul><a href="/signup">Choose Team</a></section></div>'));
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
<script>async function next(n){const response=await fetch(n===2?'/api/plans':'/api/plans/starter');if(!response.ok)return;await response.json();document.querySelectorAll('.step').forEach(s=>s.classList.toggle('on', s.dataset.step==n));}</script>`));
  if (req.method === 'GET' && (url.pathname === '/api/plans' || url.pathname.startsWith('/api/plans/'))) {
    const start = performance.now();
    const tier = url.pathname.split('/')[3];
    const result = tier ? plans.find((plan) => plan.id === tier) : plans;
    const found = performance.now();
    const json = JSON.stringify(result ?? { error: 'Unknown plan' });
    const timing = `lookup;dur=${(found - start).toFixed(2)}, encode;dur=${(performance.now() - found).toFixed(2)}`;
    return send(result ? 200 : 404, json, { 'content-type': 'application/json', 'server-timing': timing });
  }
  if (url.pathname === '/api/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true}'); }
  return send(404, page('This page could not be found', '<p>404</p>'));
});

server.listen(PORT, '127.0.0.1', () => console.log(`demo product on http://localhost:${PORT}`));
