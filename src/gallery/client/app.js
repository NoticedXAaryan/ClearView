// Clear View gallery. Plain browser JavaScript, no build step. Data comes from data.js (window.CLEARVIEW).
// Notes are saved through the local `clearview serve` API; opened as a file, they stay in this browser until exported.
(() => {
  'use strict';
  const D = window.CLEARVIEW;
  const M = D.manifest;
  const X = D.explain || {};

  // ---------- tiny DOM helpers ----------
  const h = (tag, attrs = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sk.startsWith('--')) n.style.setProperty(sk, sv); else n.style[sk] = sv; } }
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return n;
  };
  // Simple line icons drawn for Clear View (24px grid, stroke-based).
  const ICONS = {
    plus: 'M12 5v14 M5 12h14', close: 'M6 6l12 12 M18 6L6 18', note: 'M5 4h14v12h-9l-5 4z M8 8h8 M8 12h5',
    pages: 'M4 5h16v14H4z M4 9h16', flows: 'M5 12h10 M11 6l6 6-6 6 M19 5v14', health: 'M3 12h4l3-7 4 14 3-7h4', map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z M9 4v14 M15 6v14',
    tasks: 'M4 6h16 M4 12h10 M4 18h7 M17 15l2 2 3-4', search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4', sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 1v2 M12 21v2 M4.2 4.2l1.4 1.4 M18.4 18.4l1.4 1.4 M1 12h2 M21 12h2 M4.2 19.8l1.4-1.4 M18.4 5.6l1.4-1.4',
    moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z', auto: 'M12 3a9 9 0 1 0 0 18V3z M12 3a9 9 0 0 1 0 18', left: 'M15 18l-6-6 6-6', right: 'M9 18l6-6-6-6', ext: 'M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6',
    menu: 'M4 6h16 M4 12h16 M4 18h16', gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z', image: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4', check: 'M5 12l5 5 9-10', reply: 'M9 17l-5-5 5-5 M4 12h11a5 5 0 0 1 5 5v2', trash: 'M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3',
    copy: 'M9 9h11v11H9z M5 15H4V4h11v1', help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7 M12 17h.01', alert: 'M12 3l10 18H2L12 3z M12 10v4 M12 17h.01',
    phone: 'M7 2h10v20H7z M11 18h2', desktop: 'M3 4h18v12H3z M8 20h8 M12 16v4', kiosk: 'M4 3h16v13H4z M9 21h6 M12 16v5', zoomin: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4 M8 11h6 M11 8v6', zoomout: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4 M8 11h6', fit: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  };
  const icon = (name) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = (ICONS[name] || '').split(' M').map((d, i) => `<path d="${i ? 'M' + d : d}"/>`).join(''); return s; };
  const tone = (issues = []) => issues.some((i) => i.severity === 'error') ? 'bad' : issues.some((i) => i.severity === 'warn') ? 'warn' : 'ok';
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const store = { get: (k, d) => { try { const v = localStorage.getItem('clearview:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('clearview:' + k, JSON.stringify(v)); } catch { /* storage full */ } } };

  // ---------- state ----------
  const order = (id) => { const i = D.appOrder.indexOf(id); return i < 0 ? 999 : i; };
  const screens = M.screens.slice().sort((a, b) => order(a.appId) - order(b.appId));
  const devices = D.devices;
  const S = { settings: false, view: 'pages', index: 0, device: devices[0], flow: 0, step: 0, q: '', filter: 'all', active: null, simple: store.get('simple', true), theme: store.get('theme', 'system'), mapTab: 'ui', menu: false, explain: null, db: {} };
  const R = { comments: [], online: false, author: store.get('author', D.author || '') };
  const LS = `review:${D.project}`;
  const mobile = matchMedia('(max-width: 820px)');

  async function loadReview() {
    try {
      const r = await fetch('api/review', { cache: 'no-store' });
      if (!r.ok) throw new Error();
      R.comments = (await r.json()).comments; R.online = true;
    } catch {
      const local = store.get(LS, null); const seen = new Set();
      R.comments = [...(local?.comments ?? []), ...(D.review?.comments ?? [])].filter((c) => !seen.has(c.id) && seen.add(c.id));
      R.online = false;
    }
  }
  const saveLocal = () => store.set(LS, { version: 1, comments: R.comments });
  async function api(method, url, body, headers = { 'content-type': 'application/json' }) {
    const r = await fetch(url, { method, headers, body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    return j;
  }
  async function createNote(input, files) {
    if (R.online) {
      let c = await api('POST', 'api/comments', input);
      for (const f of files) c = await api('POST', `api/comments/${c.id}/attachments`, f, { 'content-type': f.type });
      R.comments.push(c); return c;
    }
    const now = new Date().toISOString();
    const c = { id: 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ...input, status: 'open', state: 'todo', createdAt: now, updatedAt: now, attachments: [], replies: [], log: [], outputs: [] };
    R.comments.push(c); saveLocal();
    if (files.length) toast('Images can be attached when Clear View runs with "clearview serve".');
    return c;
  }
  async function patchNote(c, patch) {
    if (R.online) Object.assign(c, await api('PATCH', `api/comments/${c.id}`, patch));
    else {
      if (patch.status) { c.status = patch.status; c.state = patch.status === 'resolved' ? 'done' : 'todo'; }
      if (patch.owner) c.owner = patch.owner;
      if (patch.kind) c.kind = patch.kind;
      if (patch.reply) c.replies.push({ author: patch.author, text: patch.reply, at: new Date().toISOString() });
      saveLocal();
    }
  }
  async function deleteNote(c) { if (R.online) await api('DELETE', `api/comments/${c.id}`); R.comments = R.comments.filter((x) => x !== c); if (!R.online) saveLocal(); }
  const attUrl = (a) => (R.online ? 'review/' : D.reviewRel + '/') + a;

  // ---------- note routing (mirrors src/agents/tasks.mjs so the UI shows where a note will go) ----------
  const KINDS = [
    ['fix', 'Fix', 'Something is wrong or broken'], ['design', 'Design', 'Layout, colour, spacing, style'], ['asset', 'Image / icon', 'A new or better image, icon or illustration'],
    ['motion', 'Animation', 'Movement, transitions, hover effects'], ['copy', 'Words', 'Text, labels, spelling'], ['idea', 'Idea', 'Something to consider later'],
  ];
  const KIND_RE = [['asset', /\b(image|images|photo|picture|illustration|icon|icons|logo|banner|artwork|graphic|asset|assets|mockup|thumbnail|avatar|svg|png|lottie)\b/i], ['motion', /\b(animat\w*|transition|motion|hover effect|micro-?interaction|easing|bounce|fade|slide in|parallax)\b/i], ['copy', /\b(wording|copy|typo|spelling|rename|label|headline|translate)\b/i], ['design', /\b(colou?r|spacing|padding|margin|font|typography|layout|align\w*|contrast|look|style|pinterest|dribbble|behance|modern|clean|premium|polish\w*|brand)\b/i], ['idea', /\b(idea|maybe|what if|consider|could we|nice to have)\b/i]];
  const guessKind = (t) => (t.match(/#(fix|design|asset|motion|copy|idea)\b/i)?.[1]?.toLowerCase()) ?? KIND_RE.find(([, re]) => re.test(t))?.[0] ?? 'fix';
  const ownerFor = (kind, t = '') => (t.match(/@(codex|claude)\b/i)?.[1]?.toLowerCase()) ?? D.roleMap?.[kind] ?? 'claude';
  const AGENT = (o) => ({ codex: ['Codex', 'C'], claude: ['Claude Code', 'CC'], human: ['You', 'Y'] }[o] ?? [o, (o ?? '?')[0].toUpperCase()]);
  const who = (o, attrs = {}) => h(attrs.onclick ? 'button' : 'span', { class: `who ${o}`, title: D.agents?.[o]?.strengths ?? '', ...attrs }, h('i', { 'aria-hidden': 'true' }, AGENT(o)[1]), AGENT(o)[0]);
  const refKind = (u) => { try { const host = new URL(u).hostname.replace(/^www\./, ''); return /pinterest\.|^pin\.it$/.test(host) ? 'Pinterest' : /dribbble/.test(host) ? 'Dribbble' : /behance/.test(host) ? 'Behance' : /figma/.test(host) ? 'Figma' : /mobbin/.test(host) ? 'Mobbin' : host; } catch { return 'link'; } };
  const kindLabel = (k) => (KINDS.find(([id]) => id === k) ?? [k, k])[1];
  const stateOf = (c) => c.state ?? (c.status === 'resolved' ? 'done' : 'todo');
  const STATE_LABEL = { todo: 'To do', doing: 'In progress', review: 'Ready to check', done: 'Done' };

  // ---------- helpers ----------
  const cur = () => screens[S.index];
  const curFlow = () => M.flows?.[S.flow];
  const notesFor = (t) => R.comments.filter((c) => t.flow ? c.flow === t.flow && c.step === t.step : c.screen === t.screen);
  const openNotes = (pred = () => true) => R.comments.filter((c) => c.status !== 'resolved' && pred(c)).length;
  const numOf = (c) => R.comments.indexOf(c) + 1;
  function toast(msg) { const t = h('div', { class: 'toast', role: 'status' }, msg); document.body.append(t); setTimeout(() => t.remove(), 3800); }
  function visible() {
    const q = S.q.toLowerCase();
    return screens.filter((s) => (!q || `${s.app} ${s.name} ${s.path ?? ''}`.toLowerCase().includes(q))
      && (S.filter !== 'problems' || Object.values(s.shots).some((x) => tone(x.issues) !== 'ok'))
      && (S.filter !== 'notes' || openNotes((c) => c.screen === s.id) > 0));
  }
  const title = (k) => (X[k]?.title ?? k);
  const devIcon = (d) => (/phone|mobile/.test(d) ? 'phone' : /kiosk|tablet/.test(d) ? 'kiosk' : 'desktop');
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- theme ----------
  let mermaidReady = null, mermaidTheme = null, seq = 0;
  function applyTheme() { if (S.theme === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = S.theme; }
  const isDark = () => S.theme === 'dark' || (S.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const setTheme = (t) => { S.theme = t; store.set('theme', t); applyTheme(); render(); toastTheme(t); };
  const toastTheme = (t) => { if (document.querySelector('.settings')) return; toast(`Theme: ${{ light: 'Light', dark: 'Dark', system: 'Auto (follows your computer)' }[t]}`); };

  // ---------- shell ----------
  function render() {
    const app = document.getElementById('app');
    const focus = document.activeElement?.dataset.focus;
    app.className = 'app' + (S.menu ? ' menu-open' : '');
    app.replaceChildren(sidebar(), ...(S.menu && mobile.matches ? [h('div', { class: 'scrim', 'aria-hidden': 'true', onclick: closeNavigation })] : []),
      h('main', { class: 'main', inert: S.menu && mobile.matches }, ...({ pages: viewPages, flows: viewFlows, health: viewHealth, map: viewMap, tasks: viewTasks }[S.view])()));
    app.querySelector('.main h1').tabIndex = -1;
    if (focus) app.querySelector(`[data-focus="${focus}"]`)?.focus({ preventScroll: true });
    writeHash();
  }
  function sidebar() {
    const nav = [['pages', 'Pages'], ['flows', 'Journeys'], ['health', 'Health'], ['map', 'Map'], ['tasks', 'Agent board', openNotes()]];
    const side = h('aside', { id: 'navigation', class: 'side', 'aria-label': 'Navigation' },
      h('div', { class: 'brand' }, h('img', { src: 'assets/icon.svg', alt: '' }), h('div', { class: 'brand-name' }, h('b', {}, 'Clear View'), h('span', { title: D.project }, D.project)),
        h('button', { class: 'btn icon ghost mobile-menu', 'aria-label': 'Close navigation', onclick: closeNavigation }, icon('close'))),
      h('nav', { class: 'nav', 'aria-label': 'Workspace' }, nav.filter(([id]) => id !== 'flows' || M.flows?.length).map(([id, label, n]) => h('button', { 'data-focus': 'nav-' + id, 'aria-current': S.view === id ? 'page' : null, onclick: () => { go({ view: id, menu: false }); if (mobile.matches) document.querySelector('.main h1')?.focus(); } }, icon(id), label, n ? h('span', { class: 'n', 'aria-label': plural(n, 'open task') }, n) : null))));
    if (S.view === 'pages') {
      const section = h('div', { class: 'side-section' },
        h('div', { class: 'side-label' }, 'Captured pages', h('span', {}, screens.length)),
        h('label', { class: 'search' }, icon('search'), h('span', { class: 'sr-only' }, 'Find a page'),
          h('input', { type: 'search', placeholder: 'Find a page', value: S.q, oninput: (e) => {
            S.q = e.target.value;
            populatePages(pages);
          } })),
        h('div', { class: 'filters', role: 'group', 'aria-label': 'Show' }, [['all', 'All'], ['problems', 'Issues'], ['notes', 'With notes']].map(([v, l]) => h('button', { class: 'chip-btn', 'data-focus': 'filter-' + v, 'aria-pressed': String(S.filter === v), onclick: () => go({ filter: v }) }, l))));
      const pages = h('div', { class: 'pages' });
      populatePages(pages);
      section.append(pages);
      side.append(section);
    } else side.append(h('div', { class: 'grow' }));
    side.append(h('div', { class: 'side-foot' },
      h('button', { class: 'btn icon ghost', 'aria-label': 'Help and shortcuts', title: 'Help (?)', onclick: showHelp }, icon('help')),
      h('span', { class: 'who-am' }, S.simple ? 'Simple mode' : 'Detailed mode'),
      h('div', { class: 'settings-wrap' },
        h('button', { class: 'btn icon ghost', 'data-focus': 'settings', 'aria-label': 'Settings', 'aria-expanded': String(!!S.settings), title: 'Settings', onclick: (e) => { e.stopPropagation(); go({ settings: !S.settings }); } }, icon('gear')),
        S.settings ? h('div', { class: 'settings', role: 'dialog', 'aria-label': 'Settings', onclick: (e) => e.stopPropagation() },
          h('div', {}, h('b', { class: 'settings-label' }, 'Theme'), h('div', { class: 'seg', role: 'group', 'aria-label': 'Theme' }, [['light', 'sun', 'Light'], ['dark', 'moon', 'Dark'], ['system', 'auto', 'Auto']].map(([v, ic, l]) => h('button', { 'data-focus': 'theme-' + v, 'aria-pressed': String(S.theme === v), title: v === 'system' ? 'Match system appearance' : null, onclick: () => setTheme(v) }, icon(ic), l)))),
          h('div', {}, h('button', { class: 'switch', 'data-focus': 'simple', role: 'switch', 'aria-checked': String(S.simple), onclick: () => { S.simple = !S.simple; store.set('simple', S.simple); render(); } }, 'Simple mode', h('span', { class: 'track' })), h('p', {}, S.simple ? 'Hides paths, timings and rule names.' : 'Shows paths, timings and rule names.'))) : null)));
    return side;
  }
  function populatePages(pages) {
    const list = visible();
    pages.replaceChildren();
    for (const app of new Set(list.map((s) => s.app))) {
      const items = list.filter((s) => s.app === app);
      pages.append(h('h3', {}, app));
      for (const s of items) {
        const i = screens.indexOf(s);
        const shot = s.shots[S.device] ?? Object.values(s.shots)[0];
        const n = openNotes((c) => c.screen === s.id);
        const status = shot ? tone(shot.issues) : 'none';
        pages.append(h('button', { 'data-focus': 'page-' + i, 'aria-current': String(i === S.index), title: s.path ?? '', onclick: () => {
          go({ index: i, menu: false, device: s.shots[S.device] ? S.device : Object.keys(s.shots)[0] ?? S.device });
          if (mobile.matches) document.querySelector('.main h1')?.focus();
        } },
        h('span', { class: 'label' }, s.name), h('span', { class: 'sr-only' }, { ok: 'No issues', warn: 'Warnings', bad: 'Errors', none: 'No capture' }[status]),
        n ? h('span', { class: 'count-pill' }, n) : null, h('span', { class: 'dot ' + status, 'aria-hidden': 'true' })));
      }
    }
    if (!list.length) pages.append(h('p', { class: 'empty' }, 'No pages match.'));
  }
  function closeNavigation() {
    go({ menu: false, settings: false });
    document.querySelector('.bar .mobile-menu')?.focus();
  }
  const menuBtn = () => h('button', { class: 'btn icon mobile-menu', 'aria-label': 'Open navigation', 'aria-controls': 'navigation', 'aria-expanded': String(S.menu), onclick: () => {
    go({ menu: true });
    document.querySelector('.brand .mobile-menu')?.focus();
  } }, icon('menu'));

  // ---------- Pages ----------
  function viewPages() {
    const s = cur();
    if (!s) return [h('div', { class: 'bar' }, menuBtn(), h('h1', {}, 'Pages')), h('div', { class: 'page' }, h('div', { class: 'empty' }, h('div', { class: 'big' }, icon('pages')), h('b', {}, 'No captures yet'), h('p', {}, 'Start your app and run ', h('code', {}, 'clearview up'), '.')))];
    const shot = s.shots[S.device];
    const devs = devices.filter((d) => s.shots[d]);
    const target = { screen: s.id, device: S.device };
    const count = notesFor(target).length;
    const pageActions = screens.length > 1;
    const bar = h('div', { class: 'bar' }, menuBtn(),
      h('div', { class: 'page-title' }, h('div', { class: 'context' }, s.app, !S.simple && s.path ? h('code', {}, s.path) : null), h('h1', {}, s.name)),
      h('div', { class: 'bar-actions' },
        h('a', { class: 'btn live-link', href: s.url, target: '_blank', rel: 'noreferrer' }, icon('ext'), 'Open live page'),
        h('button', { class: 'btn primary', 'data-focus': 'add-note', onclick: () => openComposer(target, shot?.file) }, icon('plus'), 'Add note')));
    const toolbar = h('div', { class: 'preview-toolbar' },
      h('h2', {}, 'Capture'),
      devs.length > 1 ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Device' }, devs.map((d, i) => h('button', {
        'data-focus': 'device-' + i, 'aria-pressed': String(S.device === d), title: `${cap(d)} (${devices.indexOf(d) + 1})`, onclick: () => go({ device: d }),
      }, icon(devIcon(d)), cap(d)))) : devs.length ? h('span', { class: 'capture-device' }, icon(devIcon(S.device)), cap(S.device)) : null,
      h('span', { class: 'grow' }),
      count ? h('a', { class: 'btn preview-notes', href: '#page-notes', onclick: (e) => { e.preventDefault(); document.getElementById('page-notes').focus(); } }, plural(count, 'note')) : null,
      pageActions ? h('div', { class: 'pager', role: 'group', 'aria-label': 'Browse pages' },
        h('button', { class: 'btn icon', 'data-focus': 'prev', 'aria-label': 'Previous page', title: 'Previous (←)', onclick: () => move(-1) }, icon('left')),
        h('button', { class: 'btn icon', 'data-focus': 'next', 'aria-label': 'Next page', title: 'Next (→)', onclick: () => move(1) }, icon('right'))) : null);
    const inner = h('div', { class: 'canvas-inner' });
    if (shot) {
      inner.append(h('div', { class: 'capture-checks' }, findingsStrip(shot),
        S.explain ? explainBox(S.explain, shot) : null));
      if (shot.file) {
        if (!S.simple && shot.viewport) inner.append(h('p', { class: 'hint capture-meta' }, `${shot.viewport.width} × ${shot.viewport.height} · ${new Date(shot.capturedAt).toLocaleString()}`));
        inner.append(shotView(shot.file, `${s.app} ${s.name} on ${S.device}`, target, (shot.viewport?.width ?? 1000) < 700));
      } else inner.append(h('div', { class: 'empty' }, 'The page didn’t load, so there’s no screenshot.'));
    } else inner.append(h('div', { class: 'empty' }, `No ${S.device} screenshot for this page.`));
    return [bar, h('div', { class: 'work' }, h('section', { class: 'preview', 'aria-label': 'Capture' }, toolbar, h('div', { class: 'canvas' }, inner)), notesPanel(target, Boolean(shot?.file)))];
  }
  function findingsStrip(shot) {
    const box = h('div', { class: 'findings' });
    const shown = (shot.issues ?? []).filter((i) => i.severity !== 'info' || (!S.simple && i.kind !== 'heavy'));
    if (!shown.filter((i) => i.severity !== 'info').length) box.append(h('span', { class: 'tag' }, icon('check'), 'No problems found'));
    const kinds = new Map();
    for (const i of shown) kinds.set(i.kind, [...(kinds.get(i.kind) ?? []), i]);
    for (const [k, list] of kinds) {
      const sev = list.some((i) => i.severity === 'error') ? 'bad' : list.some((i) => i.severity === 'warn') ? 'warn' : 'info';
      box.append(h('button', { class: `tag ${sev}`, 'data-focus': 'finding-' + (box.children.length), 'aria-expanded': String(S.explain === k), title: 'What does this mean?', onclick: () => go({ explain: S.explain === k ? null : k }) }, title(k), list.length > 1 ? ` · ${list.length}` : ''));
    }
    if (shot.perf?.lcp && !S.simple) box.append(h('span', { class: 'tag info' }, `${(shot.perf.lcp / 1000).toFixed(1)}s · ${shot.perf.kb} KB`));
    return box;
  }
  function explainBox(kind, shot) {
    const e = X[kind] ?? { title: kind, plain: '', why: '' };
    const items = (shot.issues ?? []).filter((i) => i.kind === kind);
    return h('div', { class: 'explain-box' }, h('h3', {}, e.title), h('p', {}, e.plain), e.why ? h('p', {}, h('b', {}, 'Why it matters: '), e.why) : null,
      h('ul', {}, items.slice(0, 8).map((i) => h('li', {}, S.simple ? i.message : h('code', {}, i.message), !S.simple && i.detail?.length ? h('div', {}, h('code', {}, i.detail.join(' · '))) : null))));
  }

  /** Screenshot with pins and areas. Click = pin, drag = area. */
  function shotView(file, alt, target, narrow) {
    const wrap = h('div', { class: 'shot' + (narrow ? ' narrow' : '') });
    const img = h('img', { src: file, alt, draggable: 'false' });
    wrap.append(img);
    for (const c of notesFor(target).filter((c) => (target.flow || c.device === target.device) && (c.x != null || c.box))) {
      const n = numOf(c); const done = c.status === 'resolved';
      if (c.box) wrap.append(h('div', { class: 'area' + (done ? ' resolved' : ''), style: { left: c.box.x * 100 + '%', top: c.box.y * 100 + '%', width: c.box.w * 100 + '%', height: c.box.h * 100 + '%' } }));
      const px = c.box ? c.box.x : c.x, py = c.box ? c.box.y : c.y;
      wrap.append(h('button', { class: 'pin' + (done ? ' resolved' : '') + (S.active === c.id ? ' active' : ''), style: { left: px * 100 + '%', top: py * 100 + '%' }, 'aria-label': `Note ${n}: ${c.text.slice(0, 80)}`, title: c.text.slice(0, 140),
        onpointerdown: (e) => e.stopPropagation(), onpointerup: (e) => e.stopPropagation(),
        onclick: (e) => { e.stopPropagation(); S.active = c.id; render(); document.getElementById('n-' + c.id)?.focus(); } }, h('span'), h('b', {}, n)));
    }
    let start = null, ghost = null;
    const pos = (e) => { const r = img.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
    wrap.addEventListener('pointerdown', (e) => { if (e.button !== 0 || !e.isPrimary) return; start = pos(e); });
    wrap.addEventListener('pointermove', (e) => {
      if (!start || !e.isPrimary) return;
      const p = pos(e);
      if (!ghost && Math.hypot(p.x - start.x, p.y - start.y) > 0.015) { ghost = h('div', { class: 'area drawing' }); wrap.append(ghost); }
      if (ghost) Object.assign(ghost.style, { left: Math.min(p.x, start.x) * 100 + '%', top: Math.min(p.y, start.y) * 100 + '%', width: Math.abs(p.x - start.x) * 100 + '%', height: Math.abs(p.y - start.y) * 100 + '%' });
    });
    wrap.addEventListener('pointerup', (e) => {
      if (!start || !e.isPrimary) return;
      const p = pos(e); const s0 = start; start = null;
      const box = ghost ? { x: Math.min(p.x, s0.x), y: Math.min(p.y, s0.y), w: Math.abs(p.x - s0.x), h: Math.abs(p.y - s0.y) } : null;
      openComposer(target, file, { ...p, box, ghost });
      ghost = null;
    });
    const resetArea = () => { start = null; ghost?.remove(); ghost = null; };
    wrap.addEventListener('pointercancel', resetArea);
    wrap.addEventListener('pointerleave', resetArea);
    return wrap;
  }

  function openComposer(target, file, { x = null, y = null, box = null, ghost } = {}) {
    if (document.querySelector('.composer')) return;
    const files = [];
    let kind = null, owner = null;
    const text = h('textarea', { id: 'note-text', required: true, placeholder: 'Describe what should change' });
    const types = h('div', { class: 'types', role: 'group', 'aria-label': 'Type of change' });
    const goes = h('div', { class: 'goes' });
    const links = h('input', { type: 'text', placeholder: 'Inspiration links (Pinterest, Dribbble…), optional', 'aria-label': 'Inspiration links' });
    const fileNote = h('span', { class: 'files' });
    const picker = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, hidden: true, onchange: (e) => addFiles([...e.target.files]) });
    const addFiles = (list) => { for (const f of list) if (/^image\//.test(f.type)) files.push(f); fileNote.textContent = files.length ? plural(files.length, 'image') : ''; };
    const paint = () => {
      const k = kind ?? guessKind(text.value);
      const o = owner ?? ownerFor(k, text.value);
      const active = document.activeElement?.dataset.composerFocus;
      types.replaceChildren(...KINDS.map(([id, label, tip]) => h('button', { type: 'button', 'data-composer-focus': id, title: tip, 'aria-pressed': String(k === id), onclick: () => { kind = id; owner = null; paint(); } }, label)));
      goes.replaceChildren('Assigned to ', who(o, { type: 'button', 'data-composer-focus': 'owner', onclick: () => { const seq2 = ['claude', 'codex', 'human']; owner = seq2[(seq2.indexOf(o) + 1) % seq2.length]; paint(); }, title: 'Change owner' }));
      if (active) form.querySelector(`[data-composer-focus="${active}"]`)?.focus();
    };
    text.addEventListener('input', () => { if (!kind) paint(); });
    text.addEventListener('paste', (e) => { const imgs = [...(e.clipboardData?.files ?? [])]; if (imgs.length) { e.preventDefault(); addFiles(imgs); } });
    const save = h('button', { type: 'submit', class: 'btn primary' }, 'Save note');
    text.addEventListener('input', () => text.setCustomValidity(''));
    const submit = async (e) => {
      e.preventDefault();
      if (save.disabled) return;
      if (!text.value.trim()) {
        text.setCustomValidity('Write a note before saving.');
        text.reportValidity();
        return;
      }
      save.disabled = true;
      const k = kind ?? guessKind(text.value);
      const s = cur(), f = curFlow();
      const ctx = target.flow ? { url: f.steps[target.step - 1]?.url, shot: file, app: f.app, name: `${f.name} · step ${target.step}` } : { url: s.url, shot: file, app: s.app, name: s.name };
      const linkList = [...links.value.split(/\s+/), ...(text.value.match(/https?:\/\/\S+/g) ?? [])].filter((l) => /^https?:\/\//.test(l));
      const o = owner ?? ownerFor(k, text.value);
      try {
        const c = await createNote({ ...target, x: box ? null : x, y: box ? null : y, box, text: text.value.trim(), author: R.author || null, links: [...new Set(linkList)], kind: k, owner: o, context: ctx }, files);
        S.active = c.id; dialog.close(); render();
        document.getElementById('n-' + c.id)?.focus();
        toast(`Note saved · Assigned to ${AGENT(c.owner ?? o)[0]}`);
      } catch (err) { error.textContent = 'Could not save: ' + err.message; }
      finally { save.disabled = false; }
    };
    const error = h('p', { class: 'form-error', role: 'alert' });
    const form = h('form', { onsubmit: submit },
      h('h2', { id: 'note-title' }, box ? 'Note on an area' : x != null ? 'Note on a point' : 'Add a note'),
      h('label', { for: 'note-text' }, 'What should change?'), text,
      h('details', { class: 'composer-options' }, h('summary', {}, 'Type, references and attachments'), types, links,
        h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn sm', onclick: () => picker.click() }, icon('image'), 'Attach image'), fileNote, picker)),
      error,
      h('div', { class: 'row composer-footer' }, goes, h('span', { class: 'grow' }),
        h('button', { type: 'button', class: 'btn', onclick: () => { if (!save.disabled) dialog.close(); } }, 'Cancel'), save));
    const dialog = h('dialog', { class: 'composer', 'aria-labelledby': 'note-title', onclose: () => { dialog.remove(); ghost?.remove(); }, oncancel: (e) => { if (save.disabled) e.preventDefault(); } }, form);
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(save); }
    });
    document.body.append(dialog);
    paint(); dialog.showModal(); text.focus();
  }

  function noteCard(c, { where = false } = {}) {
    const done = c.status === 'resolved'; const st = stateOf(c);
    const card = h('article', { class: 'note' + (done ? ' done' : '') + (S.active === c.id ? ' active' : ''), id: 'n-' + c.id, tabindex: '-1' });
    card.append(h('div', { class: 'top' }, h('span', { class: 'num' }, numOf(c)), who(c.owner ?? 'claude'), h('span', { class: 'kind' }, kindLabel(c.kind)),
      h('span', { class: 'state ' + st }, STATE_LABEL[st]), h('span', { class: 'grow' }), h('span', {}, c.author ? `${c.author} · ` : '', new Date(c.createdAt).toLocaleDateString())));
    if (where) card.append(h('div', { class: 'top' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); e.stopPropagation(); jump(c); } }, whereLabel(c))));
    card.append(h('p', {}, c.text));
    if (c.links?.length) card.append(h('div', { class: 'refs' }, c.links.map((l) => h('a', { class: 'ref', href: l, target: '_blank', rel: 'noreferrer', title: l }, h('b', {}, refKind(l))))));
    if (c.attachments?.length) card.append(h('div', { class: 'att' }, c.attachments.map((a) => h('a', { href: attUrl(a), target: '_blank' }, h('img', { src: attUrl(a), alt: 'Attached image' })))));
    if (c.outputs?.length) card.append(h('div', { class: 'refs' }, c.outputs.map((o) => h('span', { class: 'ref' }, 'Delivered: ', o.split('/').pop()))));
    if (c.replies?.length) card.append(h('div', { class: 'replies' }, c.replies.map((r) => h('div', { class: 'reply' }, h('b', {}, r.author || 'someone'), ': ', r.text))));
    card.append(h('div', { class: 'actions' },
      st === 'review' ? h('button', { class: 'btn sm primary', onclick: async (e) => { e.stopPropagation(); await patchNote(c, { status: 'resolved' }); render(); } }, icon('check'), 'Looks good') : null,
      h('button', { class: 'btn sm', onclick: async (e) => { e.stopPropagation(); if (st === 'review') { const t = prompt('What still needs to change?'); if (!t) return; await patchNote(c, { status: 'open', reply: t, author: R.author || null }); } else await patchNote(c, { status: done ? 'open' : 'resolved' }); render(); } }, done ? 'Reopen' : st === 'review' ? 'Not yet' : 'Mark done'),
      h('button', { class: 'btn sm ghost', onclick: async (e) => { e.stopPropagation(); const t = prompt('Reply'); if (t) { await patchNote(c, { reply: t, author: R.author || null }); render(); } } }, icon('reply'), 'Reply'),
      h('button', { class: 'btn sm ghost icon', 'aria-label': 'Delete note', title: 'Delete', onclick: async (e) => { e.stopPropagation(); if (confirm('Delete this note?')) { await deleteNote(c); render(); } } }, icon('trash'))));
    return card;
  }
  function whereLabel(c) {
    if (c.flow) { const f = M.flows?.find((x) => x.id === c.flow); return `${f?.name ?? c.flow} · step ${c.step}`; }
    const s = screens.find((x) => x.id === c.screen);
    return `${s?.app ?? c.context?.app ?? ''} / ${s?.name ?? c.context?.name ?? c.screen}${c.device ? ` · ${c.device}` : ''}`;
  }
  function jump(c) {
    if (c.flow) go({ view: 'flows', flow: Math.max(0, (M.flows ?? []).findIndex((f) => f.id === c.flow)), step: Math.max(0, (c.step ?? 1) - 1), active: c.id });
    else go({ view: 'pages', index: Math.max(0, screens.findIndex((s) => s.id === c.screen)), device: devices.includes(c.device) ? c.device : S.device, active: c.id });
    document.getElementById('n-' + c.id)?.focus();
  }
  function notesPanel(target, hasScreenshot) {
    const list = notesFor(target).sort((a, b) => (a.status === 'resolved') - (b.status === 'resolved') || (b.device === S.device) - (a.device === S.device));
    const panel = h('aside', { class: 'notes', id: 'page-notes', tabindex: '-1', 'aria-labelledby': 'notes-heading' },
      h('div', { class: 'notes-head' }, icon('note'), h('h2', { id: 'notes-heading' }, 'Page notes'), h('span', { class: 'grow' }),
        list.length ? h('span', { class: 'muted' }, `${openNotes((c) => list.includes(c))} open`) : null));
    if (!R.online) panel.append(h('div', { class: 'offline' }, 'Notes are kept in this browser. Run ', h('code', {}, 'clearview serve'), ' to save them into your project.'));
    const body = h('div', { class: 'notes-list' });
    if (!list.length) body.append(h('div', { class: 'empty notes-empty' }, h('div', { class: 'big' }, icon('note')), h('b', {}, 'No notes yet'),
      h('p', {}, hasScreenshot ? 'Click the screenshot to pin a note, or drag to mark an area.' : 'Use Add note to leave feedback on this page.')));
    list.forEach((c) => body.append(noteCard(c)));
    panel.append(body);
    return panel;
  }

  // ---------- Journeys ----------
  function viewFlows() {
    const f = curFlow();
    if (!f) return [h('div', { class: 'bar' }, menuBtn(), h('h1', {}, 'Journeys')), h('div', { class: 'page' }, h('div', { class: 'empty' }, 'No journeys recorded. Add flows to the config and run ', h('code', {}, 'clearview flows'), '.'))];
    const st = f.steps[S.step];
    const bar = h('div', { class: 'bar' }, menuBtn(), h('h1', {}, f.name), h('span', { class: 'grow' }),
      M.flows.length > 1 ? h('select', { class: 'btn', 'aria-label': 'Journey', onchange: (e) => go({ flow: Number(e.target.value), step: 0 }) }, M.flows.map((x, i) => h('option', { value: i, selected: i === S.flow }, x.name))) : null,
      h('button', { class: 'btn icon', 'aria-label': 'Previous step', onclick: () => move(-1) }, icon('left')), h('button', { class: 'btn icon', 'aria-label': 'Next step', onclick: () => move(1) }, icon('right')));
    const page = h('div', { class: 'page' }); const inner = h('div', { class: 'page-inner' });
    if (f.description) inner.append(h('p', { class: 'muted', style: { margin: 0 } }, f.description));
    if (f.error) inner.append(h('div', { class: 'explain-box' }, h('h2', {}, 'This journey stopped early'), h('p', {}, f.error)));
    const left = h('div', {});
    if (f.video) { const v = h('video', { src: f.video, controls: true, preload: 'metadata', 'aria-label': `Recording of ${f.name}` }); v.addEventListener('loadedmetadata', () => { if (st?.t != null) v.currentTime = Math.max(0, st.t - 0.4); }); left.append(v, h('p', { class: 'hint' }, 'The video jumps to the step you pick below.')); }
    const right = h('div', {});
    if (st) right.append(h('h2', { style: { margin: '0 0 8px', fontSize: '15px' } }, `Step ${st.n} · ${st.name}`), findingsStrip(st), h('div', { style: { marginTop: '10px' } }, shotView(st.file, `${f.name} step ${st.n}`, { flow: f.id, step: st.n }, st.device === 'phone')));
    inner.append(h('div', { class: 'flow' }, left, right));
    inner.append(h('div', { class: 'film', role: 'group', 'aria-label': 'Journey steps' }, f.steps.map((s, i) => h('button', { 'aria-current': String(i === S.step), onclick: () => go({ step: i }) }, h('img', { src: s.file, alt: '', loading: 'lazy' }), h('span', {}, `${s.n}. ${s.name}`)))));
    const list = R.comments.filter((c) => c.flow === f.id);
    if (list.length) inner.append(h('div', { class: 'card' }, h('h2', {}, 'Notes on this journey'), h('div', { style: { display: 'grid', gap: '8px', marginTop: '8px' } }, list.map((c) => noteCard(c, { where: true })))));
    page.append(inner);
    return [bar, page];
  }

  // ---------- Health ----------
  function viewHealth() {
    const H = D.health;
    const bar = h('div', { class: 'bar' }, menuBtn(), h('h1', {}, 'Health'), h('span', { class: 'grow' }));
    const page = h('div', { class: 'page' }); const inner = h('div', { class: 'page-inner' }); page.append(inner);
    if (!H) { inner.append(h('div', { class: 'card empty' }, 'No health check yet. Run ', h('code', {}, 'clearview audit'), '.')); return [bar, page]; }
    const col = (v) => (v >= 90 ? 'var(--ok)' : v >= 70 ? 'var(--warn)' : 'var(--bad)');
    inner.append(h('div', { class: 'card hero' },
      h('div', { class: 'ring', style: { '--v': H.overall, '--c': col(H.overall) } }, h('div', {}, h('b', {}, H.overall), h('span', {}, 'of 100'))),
      h('div', { class: 'summary' }, summaryLines(H).map((l) => h('p', {}, l)))));
    const names = { works: 'Pages work', phone: 'Fits phones', speed: 'Speed', access: 'Accessibility', security: 'Security', coverage: 'Checked' };
    inner.append(h('div', { class: 'card' }, h('h2', {}, 'Scores'), h('p', { class: 'sub' }, 'Each out of 100. Higher is better.'),
      h('div', { class: 'scores' }, Object.entries(H.scores).map(([k, v]) => h('div', { class: 'score' }, h('div', { class: 'l' }, names[k] ?? k), h('div', { class: 'v', style: { color: col(v) } }, v), h('div', { class: 'bar2' }, h('i', { style: { width: v + '%', background: col(v) } })), h('div', { class: 'h' }, D.scoreHelp?.[k] ?? ''))))));
    const counts = Object.entries(H.counts).sort((a, b) => b[1] - a[1]);
    if (counts.length) {
      const card = h('div', { class: 'card' }, h('h2', {}, 'What to fix'), h('p', { class: 'sub' }, 'Most common first. Use the Issues filter in Pages to find affected pages.'));
      for (const [k, n] of counts) {
        const e = X[k] ?? { title: k, plain: '', why: '' };
        card.append(h('div', { class: 'problem' }, h('div', { class: 'ico' + (['http', 'error-screen', 'navigation', 'auth'].includes(k) ? ' bad' : '') }, icon('alert')), h('div', {}, h('h3', {}, e.title), h('p', {}, e.plain), S.simple && e.why ? h('p', { class: 'muted' }, e.why) : null), h('div', { class: 'n' }, n)));
      }
      inner.append(card);
    }
    const toScreen = (id, device) => { const i = screens.findIndex((s) => s.id === id); return h('a', { href: '#', onclick: (e) => { e.preventDefault(); go({ view: 'pages', index: Math.max(0, i), device: devices.includes(device) ? device : S.device }); } }, screens[i] ? `${screens[i].app} / ${screens[i].name}` : id); };
    const grid = h('div', { class: 'grid2' });
    grid.append(h('div', { class: 'card' }, h('h2', {}, 'Slowest pages'), h('p', { class: 'sub' }, 'Time until the main content shows. Under 2.5 seconds is good.'),
      h('ul', { class: 'list' }, H.slowest.map((x) => h('li', {}, toScreen(x.screen, x.device), h('span', { class: 'muted' }, x.device), h('span', { class: 'm' }, x.lcp ? `${(x.lcp / 1000).toFixed(1)}s` : x.load ? `${(x.load / 1000).toFixed(1)}s` : '–'))))));
    const sec = h('div', { class: 'card' }, h('h2', {}, 'Security'), h('p', { class: 'sub' }, 'Protective settings, secrets in the code and package safety.'));
    for (const s of H.site) sec.append(h('h3', {}, s.app), s.note ? h('p', { class: 'muted', style: { margin: 0, fontSize: '12px' } }, s.note) : null, h('ul', { class: 'list' }, (s.problems.length ? s.problems : ['Nothing missing.']).map((p) => h('li', {}, p))));
    if (H.secrets) sec.append(h('h3', {}, `Possible secrets in the code: ${H.secrets.findings.length}`), h('ul', { class: 'list' }, H.secrets.findings.slice(0, 12).map((f) => h('li', {}, h('code', {}, `${f.file}:${f.line}`), h('span', { class: 'm' }, f.rule)))));
    if (H.dependencies) sec.append(h('h3', {}, 'Packages with known problems'), h('p', { style: { margin: 0 } }, H.dependencies.counts ? `${H.dependencies.counts.critical} critical, ${H.dependencies.counts.high} high, ${H.dependencies.counts.moderate} moderate, ${H.dependencies.counts.low} low` : H.dependencies.note));
    grid.append(sec);
    grid.append(h('div', { class: 'card' }, h('h2', {}, 'Broken links'), h('p', { class: 'sub' }, `${H.links.checked} links checked.`),
      H.links.broken.length ? h('ul', { class: 'list' }, H.links.broken.map((b) => h('li', {}, h('code', {}, b.url.replace(/^https?:\/\/[^/]+/, '')), h('span', { class: 'm' }, b.status || 'no answer')))) : h('p', {}, 'None found.')));
    grid.append(h('div', { class: 'card' }, h('h2', {}, 'Not checked yet'), h('p', { class: 'sub' }, 'Pages that exist in the code but were not captured.'),
      H.missing.routes.length ? h('ul', { class: 'list' }, H.missing.routes.slice(0, 30).map((r) => h('li', {}, h('code', {}, r.pattern), h('span', { class: 'm' }, S.simple ? r.app : r.reason)))) : h('p', {}, 'Everything found in the code was checked.')));
    inner.append(grid);
    if (H.stress) inner.append(h('div', { class: 'card' }, h('h2', {}, 'Load test'), h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Page', 'Requests/s', 'Typical', 'Slowest 5%', 'Errors'].map((x) => h('th', {}, x)))), h('tbody', {}, H.stress.results.map((r) => h('tr', {}, h('td', {}, h('code', {}, r.url)), h('td', {}, r.rps), h('td', {}, r.p50 + 'ms'), h('td', {}, r.p95 + 'ms'), h('td', {}, `${r.errors}/${r.total}`)))))));
    return [bar, page];
  }
  function summaryLines(H) {
    const g = H.scores.works < 100 && H.overall >= 75 ? 'mostly working, but some pages are broken' : H.overall >= 90 ? 'in great shape' : H.overall >= 75 ? 'in good shape, with a few things to fix' : H.overall >= 50 ? 'working, with several things worth fixing' : 'in need of attention';
    const out = [`${D.project} is ${g}.`];
    const top = Object.entries(H.counts).sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (top.length) out.push(`Most common: ${top.map(([k, n]) => `${title(k).toLowerCase()} (${n})`).join(', ')}.`);
    if (H.secrets?.findings.length) out.push(`${plural(H.secrets.findings.length, 'possible secret')} in the code. Check these first.`);
    if (H.links.broken.length) out.push(`${plural(H.links.broken.length, 'broken link')}.`);
    return out;
  }

  // ---------- Map ----------
  function loadMermaid() {
    const theme = isDark() ? 'dark' : 'default';
    if (mermaidTheme !== theme) { mermaidReady = null; mermaidTheme = theme; }
    mermaidReady ??= new Promise((resolve, reject) => {
      const init = () => { window.mermaid.initialize({ startOnLoad: false, theme, maxTextSize: 2000000, maxEdges: 5000, securityLevel: 'strict', er: { useMaxWidth: false }, flowchart: { useMaxWidth: false, htmlLabels: false } }); resolve(window.mermaid); };
      if (window.mermaid) return init();
      const s = h('script', { src: 'assets/mermaid.min.js' }); s.onload = init; s.onerror = () => reject(new Error('Could not load the diagram library.')); document.head.append(s);
    });
    return mermaidReady;
  }
  function diagram(source, name) {
    const box = h('div', { class: 'diagram', role: 'group', 'aria-label': name });
    const canvas = h('div', { class: 'canvas2' }, h('p', { class: 'muted' }, 'Drawing…'));
    let k = 1, tx = 0, ty = 0;
    const apply = () => { canvas.style.transform = `translate(${tx}px, ${ty}px) scale(${k})`; };
    const zoom = (f, cx = box.clientWidth / 2, cy = box.clientHeight / 2) => { const n = Math.min(8, Math.max(0.05, k * f)); tx = cx - (cx - tx) * (n / k); ty = cy - (cy - ty) * (n / k); k = n; apply(); };
    const fit = () => { const svg = canvas.querySelector('svg'); if (!svg || !box.clientWidth) return; const vb = svg.viewBox?.baseVal; const w = vb?.width || 1000, hh = vb?.height || 600; svg.setAttribute('width', w); svg.setAttribute('height', hh); svg.style.maxWidth = 'none'; k = Math.min(1.4, (box.clientWidth - 30) / (w + 40), (box.clientHeight - 30) / (hh + 40)); tx = 10; ty = 10; apply(); };
    const dl = (ext, blob) => { const a = h('a', { href: URL.createObjectURL(blob), download: `${name.replace(/\W+/g, '-')}.${ext}` }); document.body.append(a); a.click(); setTimeout(() => a.remove(), 300); };
    box.append(h('div', { class: 'zoom' },
      h('button', { class: 'btn icon sm', 'aria-label': 'Zoom in', onclick: () => zoom(1.25) }, icon('zoomin')), h('button', { class: 'btn icon sm', 'aria-label': 'Zoom out', onclick: () => zoom(0.8) }, icon('zoomout')),
      h('button', { class: 'btn icon sm', 'aria-label': 'Fit to view', onclick: fit }, icon('fit')),
      S.simple ? null : h('button', { class: 'btn sm', onclick: () => { const svg = canvas.querySelector('svg'); if (svg) dl('svg', new Blob([svg.outerHTML], { type: 'image/svg+xml' })); } }, 'SVG'),
      S.simple ? null : h('button', { class: 'btn sm', onclick: () => dl('mmd', new Blob([source], { type: 'text/plain' })) }, '.mmd')), canvas);
    box.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r = box.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.12 : 0.89, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
    let drag = null;
    box.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; drag = { x: e.clientX - tx, y: e.clientY - ty }; box.setPointerCapture(e.pointerId); });
    box.addEventListener('pointermove', (e) => { if (drag) { tx = e.clientX - drag.x; ty = e.clientY - drag.y; apply(); } });
    box.addEventListener('pointerup', () => { drag = null; });
    loadMermaid().then(async (m) => { const { svg } = await m.render('d' + (++seq), source); canvas.innerHTML = svg; requestAnimationFrame(fit); })
      .catch((err) => canvas.replaceChildren(h('div', { class: 'diagram-error' }, 'This diagram could not be drawn: ' + (err.message || err))));
    return box;
  }
  const ident = (s) => String(s).replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1');
  const typeId = (s) => String(s || 'unknown').replace(/\s+/g, '_').replace(/[^A-Za-z0-9_]/g, '').slice(0, 30) || 'unknown';
  function erd(schema, tables, cols) {
    const names = new Set(tables.map((t) => t.name)); const L = ['erDiagram'];
    for (const t of tables) { const c = t.columns.filter((x) => cols === 'all' || x.pk || x.fk || x.unique); L.push(`  ${ident(t.name)} {`); for (const x of c.slice(0, 60)) L.push(`    ${typeId(x.type)} ${ident(x.name)}${x.pk ? ' PK' : x.fk ? ' FK' : x.unique ? ' UK' : ''}`); if (!c.length) L.push('    _ _'); L.push('  }'); }
    for (const r of schema.relations) if (names.has(r.from) && names.has(r.to)) L.push(`  ${ident(r.from)} ${r.unique ? '|o--||' : r.nullable === false ? '}o--||' : '}o--o|'} ${ident(r.to)} : "${r.columns.join(', ').replace(/"/g, '')}"`);
    return L.join('\n');
  }
  function viewMap() {
    const map = D.map; const ui = D.ui ?? [];
    const tabs = [['ui', 'How pages connect'], map?.infra ? ['infra', 'Infrastructure'] : null, ...(map?.databases ?? []).map((d, i) => [`db${i}`, d.name])].filter(Boolean);
    if (!tabs.find(([id]) => id === S.mapTab)) S.mapTab = tabs[0][0];
    const bar = h('div', { class: 'bar' }, menuBtn(), h('h1', {}, 'Map'), h('span', { class: 'grow' }), h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([id, l]) => h('button', { role: 'tab', 'aria-selected': String(S.mapTab === id), onclick: () => go({ mapTab: id }) }, l))));
    const page = h('div', { class: 'page' }); const inner = h('div', { class: 'page-inner' }); page.append(inner);
    if (S.mapTab === 'ui') {
      for (const a of ui) inner.append(h('div', { class: 'card' }, h('h2', {}, a.app), h('p', { class: 'sub' }, `${plural(a.screens.length, 'page')}. Links that most pages share are drawn once, as the navigation menu. Drag to move; Ctrl + scroll to zoom.`), diagram(a.mermaid, `ui-${a.appId}`)));
      if (!ui.length) inner.append(h('div', { class: 'card empty' }, 'Capture some pages first.'));
    } else if (S.mapTab === 'infra') {
      const I = map.infra;
      inner.append(h('div', { class: 'card' }, h('h2', {}, 'Infrastructure'), h('p', { class: 'sub' }, 'Apps, servers, proxies, schedules and databases, read from the project files. Only setting names are read, never their values.'), diagram(I.mermaid, 'infrastructure')));
      inner.append(h('div', { class: 'card' }, h('h2', {}, 'Services and ports'), h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Name', 'Kind', 'Ports', S.simple ? null : 'Detail', 'File'].filter(Boolean).map((x) => h('th', {}, x)))),
        h('tbody', {}, I.nodes.map((n) => h('tr', {}, h('td', {}, h('b', {}, n.label)), h('td', {}, n.kind), h('td', {}, (n.ports ?? []).join(', ')), S.simple ? null : h('td', { class: 'muted' }, n.detail ?? ''), h('td', {}, h('code', {}, n.source ?? ''))))))));
      inner.append(h('div', { class: 'card' }, h('h2', {}, 'Settings (environment variable names)'), h('p', { class: 'sub' }, 'Names only. Highlighted ones look like secrets and must stay out of the code.'),
        h('div', { class: 'chips' }, I.env.map((v) => h('span', { class: 'chip' + (v.secret ? ' secret' : ''), title: `Used by: ${v.usedBy.join(', ') || '–'}\nDeclared in: ${v.declaredIn.join(', ') || '–'}` }, v.name)))));
    } else {
      const schema = map.databases[Number(S.mapTab.slice(2))];
      const groups = [...new Set(schema.tables.map((t) => t.group))].sort();
      const st = S.db[schema.name] ??= { mode: schema.tables.length > 40 ? 'group' : 'all', group: groups[0], focus: schema.tables[0]?.name, cols: 'keys' };
      let tables = schema.tables;
      if (st.mode === 'group') tables = tables.filter((t) => t.group === st.group);
      if (st.mode === 'focus') { const near = new Set([st.focus]); for (const r of schema.relations) { if (r.from === st.focus) near.add(r.to); if (r.to === st.focus) near.add(r.from); } tables = schema.tables.filter((t) => near.has(t.name)); }
      const sel = (label, value, options, fn) => h('select', { class: 'btn', 'aria-label': label, onchange: (e) => { fn(e.target.value); render(); } }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l)));
      inner.append(h('div', { class: 'card' }, h('h2', {}, schema.name), h('p', { class: 'sub' }, `${plural(schema.tables.length, 'table')} and ${plural(schema.relations.length, 'link')} between them${S.simple ? '' : ` · ${schema.dialect} · from ${schema.source}`}.`),
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' } },
          sel('Show', st.mode, [['all', `All tables (${schema.tables.length})`], ['group', 'One area'], ['focus', 'One table and its links']], (v) => { st.mode = v; }),
          st.mode === 'group' && groups.length > 1 ? sel('Area', st.group, groups.map((g) => [g, `${g} (${schema.tables.filter((t) => t.group === g).length})`]), (v) => { st.group = v; }) : null,
          st.mode === 'focus' ? sel('Table', st.focus, schema.tables.map((t) => [t.name, t.name]), (v) => { st.focus = v; }) : null,
          sel('Columns', st.cols, [['keys', 'Key columns'], ['all', 'All columns']], (v) => { st.cols = v; })),
        diagram(erd(schema, tables, st.cols), `${schema.name}-${st.mode}`)));
      inner.append(h('div', { class: 'card' }, h('h2', {}, 'Tables'), h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Table', 'Columns', 'Links to'].map((x) => h('th', {}, x)))),
        h('tbody', {}, schema.tables.map((t) => h('tr', {}, h('td', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); st.mode = 'focus'; st.focus = t.name; render(); } }, h('b', {}, t.name))), h('td', {}, h('div', { class: 'chips' }, t.columns.map((c) => h('span', { class: 'chip', title: `${c.type}${c.nullable === false ? ', required' : ''}${c.fk ? ' → ' + c.fk : ''}` }, (c.pk ? '🔑 ' : c.fk ? '↗ ' : '') + c.name)))), h('td', { class: 'mono' }, schema.relations.filter((r) => r.from === t.name).map((r) => r.to).join(', '))))))));
    }
    return [bar, page];
  }

  // ---------- Tasks ----------
  function viewTasks() {
    const bar = h('div', { class: 'bar' }, menuBtn(), h('div', { class: 'page-title' }, h('div', { class: 'context' }, D.project), h('h1', {}, 'Agent board')),
      h('div', { class: 'bar-actions' }, h('button', { class: 'btn', onclick: () => {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, comments: R.comments }, null, 2)], { type: 'application/json' }));
        const a = h('a', { href: url, download: 'clearview-notes.json' });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } }, 'Export notes')));
    const page = h('div', { class: 'page' }); const inner = h('div', { class: 'page-inner', style: { maxWidth: '1400px' } }); page.append(inner);
    if (!R.online) inner.append(h('div', { class: 'offline board-offline' }, 'Notes are kept in this browser. Run ', h('code', {}, 'clearview serve'), ' to save them into your project.'));
    const cols = [['todo', 'To do'], ['doing', 'In progress'], ['review', 'Ready to check'], ['done', 'Done']];
    inner.append(h('div', { class: 'board', 'aria-label': 'Tasks by status' }, cols.map(([st, label]) => {
      const list = R.comments.filter((c) => stateOf(c) === st);
      return h('section', { class: 'col ' + st, 'aria-label': label }, h('h2', {}, h('span', { class: 'dot', 'aria-hidden': 'true' }), label, h('span', { class: 'col-count' }, list.length)),
        list.map(taskCard), !list.length ? h('p', { class: 'col-empty' }, st === 'todo' ? 'Add a note on a page to create a task.' : 'No tasks') : null);
    })));
    inner.append(h('details', { class: 'card agent-guide' }, h('summary', {}, 'How agents pick up tasks'),
      h('p', {}, 'By default, Codex handles assets and Claude Code handles code. Tasks ready for your approval appear in Ready to check.'),
      h('div', { class: 'howto' }, agentCommand('Codex', 'clearview tasks next --agent codex'), agentCommand('Claude Code', 'clearview tasks next --agent claude'))));
    return [bar, page];
  }
  function agentCommand(name, cmd) {
    return h('div', {}, h('b', {}, name), h('div', { class: 'cmd' }, h('code', {}, cmd),
      h('button', { class: 'btn icon sm ghost', 'aria-label': `Copy ${name} command`, onclick: () => navigator.clipboard?.writeText(cmd).then(() => toast('Copied')) }, icon('copy'))));
  }
  function taskCard(c) {
    const s = screens.find((x) => x.id === c.screen);
    const file = s?.shots?.[c.device]?.file ?? c.context?.shot;
    const px = c.box ? c.box.x + c.box.w / 2 : c.x ?? 0.5, py = c.box ? c.box.y + c.box.h / 2 : c.y ?? 0.2;
    const cycle = ['claude', 'codex', 'human']; const st = stateOf(c);
    const [firstLine, ...followingLines] = c.text.split('\n');
    return h('article', { class: 'tcard' },
      file && (c.box || c.x != null) ? h('button', { class: 'thumb', 'aria-label': `Open note ${numOf(c)} on the capture`, title: 'Open on the page', style: { backgroundImage: `url("${file}")`, backgroundPosition: `${px * 100}% ${py * 100}%` }, onclick: () => jump(c) }) : null,
      h('div', { class: 'body' },
        h('div', { class: 'meta' }, who(c.owner ?? 'claude', { 'data-focus': 'task-owner-' + encodeURIComponent(c.id), onclick: async () => { await patchNote(c, { owner: cycle[(cycle.indexOf(c.owner) + 1) % cycle.length] }); render(); }, title: 'Change owner' }), h('span', { class: 'kind' }, kindLabel(c.kind)), c.blockedBy ? h('span', {}, 'Waiting for an asset') : null),
        followingLines.length ? [h('h3', {}, firstLine), h('p', {}, followingLines.join('\n'))] : h('p', {}, firstLine),
        h('div', { class: 'meta' }, h('a', { href: '#', onclick: (e) => { e.preventDefault(); jump(c); } }, whereLabel(c))),
        c.outputs?.length ? h('div', { class: 'meta' }, 'Delivered: ', c.outputs.map((o) => o.split('/').pop()).join(', ')) : null,
        h('div', { class: 'actions' },
          st === 'review' ? h('button', { class: 'btn sm primary', onclick: async () => { await patchNote(c, { status: 'resolved' }); render(); } }, 'Looks good') : null,
          st === 'review' ? h('button', { class: 'btn sm', onclick: async () => { const t = prompt('What still needs to change?'); if (t) { await patchNote(c, { status: 'open', reply: t, author: R.author || null }); render(); } } }, 'Not yet') : null,
          st === 'done' ? h('button', { class: 'btn sm', onclick: async () => { await patchNote(c, { status: 'open' }); render(); } }, 'Reopen') : null,
          !S.simple ? h('button', { class: 'btn sm ghost', title: 'Copy the command that prints this brief', onclick: () => navigator.clipboard?.writeText(`clearview tasks brief ${c.id}`).then(() => toast('Copied')) }, icon('copy'), c.id) : null)));
  }

  // ---------- help ----------
  function showHelp() {
    if (document.querySelector('dialog[open]')) return;
    const dialog = h('dialog', { class: 'sheet', 'aria-labelledby': 'help-title', onclose: () => dialog.remove() },
        h('h2', { id: 'help-title' }, 'Help and shortcuts'),
        h('p', {}, 'Use Add note for page feedback. Click or drag on a capture to attach feedback to a spot. Find all your notes in Agent board.'),
        h('div', { class: 'keys' }, ...[['← →', 'Previous / next'], ['1–9', 'Switch device'], ['/', 'Find a page'], ['T', 'Change theme'], ['S', 'Simple mode on or off'], ['?', 'This help']].flatMap(([k, t]) => [h('span', { class: 'kbd' }, k), h('span', {}, t)])),
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn primary', onclick: () => dialog.close() }, 'Close')));
    document.body.append(dialog); dialog.showModal();
  }

  // ---------- routing ----------
  function go(p) { if ('view' in p || 'index' in p || 'flow' in p) { if (!('active' in p)) S.active = null; if (!('explain' in p)) S.explain = null; } Object.assign(S, p); render(); }
  function move(d) {
    if (S.view === 'flows') { const f = curFlow(); if (f) go({ step: (S.step + d + f.steps.length) % f.steps.length }); return; }
    const list = visible(); if (!list.length) return;
    const i = list.indexOf(cur()); const next = list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length];
    go({ index: screens.indexOf(next), device: next.shots[S.device] ? S.device : Object.keys(next.shots)[0] ?? S.device });
  }
  function writeHash() {
    const parts = S.view === 'pages' ? ['pages', cur()?.id ?? '', S.device] : S.view === 'flows' ? ['flows', curFlow()?.id ?? '', S.step + 1] : [S.view];
    history.replaceState(null, '', '#' + parts.map((x) => encodeURIComponent(x)).join('|'));
  }
  function readHash() {
    const [v, a, b] = decodeURIComponent(location.hash.slice(1)).split('|');
    if (!v) return;
    S.view = ({ screens: 'pages', review: 'tasks', coverage: 'health' })[v] ?? (['pages', 'flows', 'health', 'map', 'tasks'].includes(v) ? v : 'pages');
    if (S.view === 'pages') { const i = screens.findIndex((s) => s.id === a); if (i >= 0) S.index = i; if (devices.includes(b)) S.device = b; }
    if (S.view === 'flows') { const i = (M.flows ?? []).findIndex((f) => f.id === a); if (i >= 0) S.flow = i; S.step = Math.max(0, Number(b || 1) - 1); }
  }
  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowLeft' && !S.menu && ['pages', 'flows'].includes(S.view)) { e.preventDefault(); move(-1); }
    else if (e.key === 'ArrowRight' && !S.menu && ['pages', 'flows'].includes(S.view)) { e.preventDefault(); move(1); }
    else if (e.key === 'Escape') { if (S.settings) { go({ settings: false }); document.querySelector('[data-focus="settings"]')?.focus(); } else if (S.menu) closeNavigation(); else if (S.explain) go({ explain: null }); }
    else if (e.key === '/') { e.preventDefault(); go({ view: 'pages', menu: mobile.matches }); document.querySelector('.search input')?.focus(); }
    else if (/^[1-9]$/.test(e.key) && S.view === 'pages' && devices[Number(e.key) - 1] && cur()?.shots[devices[Number(e.key) - 1]]) go({ device: devices[Number(e.key) - 1] });
    else if (e.key === 't') setTheme({ system: 'light', light: 'dark', dark: 'system' }[S.theme]);
    else if (e.key === 's') { S.simple = !S.simple; store.set('simple', S.simple); render(); }
    else if (e.key === '?') showHelp();
  });
  addEventListener('hashchange', () => { readHash(); render(); });
  addEventListener('click', () => { if (S.settings) go({ settings: false }); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (S.theme === 'system') render(); });
  mobile.addEventListener('change', (e) => { if (!e.matches && S.menu) go({ menu: false, settings: false }); });
  applyTheme();
  readHash();
  if (!devices.includes(S.device)) S.device = devices[0];
  if (cur() && !cur().shots[S.device]) S.device = Object.keys(cur().shots)[0] ?? S.device;
  loadReview().then(render);
})();
