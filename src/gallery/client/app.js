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
    panel: 'M3 4h18v16H3z M9 4v16', panelHide: 'M3 4h18v16H3z M9 4v16 M13 10l4 4 M17 10l-4 4',
    overview: 'M4 4h7v7H4z M14 4h6v7h-6z M4 14h7v6H4z M14 14h6v6h-6z', library: 'M4 7h16v13H4z M6 4h12', integrations: 'M8 4v5 M16 4v5 M6 9h12v3a6 6 0 0 1-12 0z M12 18v3',
    references: 'M4 4h6v16H4z M10 4h5v16h-5z M15 6l4-1 3 14-4 1z', compare: 'M3 5h7v14H3z M14 5h7v14h-7z', arrow: 'M4 12h15 M13 6l6 6-6 6', camera: 'M3 7h5l2-3h4l2 3h5v13H3z M12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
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
  const S = { rail: store.get('rail', 'expanded'), settings: false, view: 'overview', index: 0, device: devices[0], compareDevice: null, screenTab: 'capture', capture: null, captureError: null, flow: 0, step: 0, flowTab: 'recording', q: '', filter: 'all', taskOwner: 'all', taskView: 'board', query: '', researchScreen: null, active: null, simple: store.get('simple', true), theme: store.get('theme', 'system'), mapTab: 'ui', menu: false, explain: null, db: {} };
  const R = { comments: [], online: false, author: store.get('author', D.author || '') };
  const LS = `review:${D.project}`;
  const mobile = matchMedia('(max-width: 820px)');

  async function loadReview() {
    try {
      const r = await fetch('api/review', { cache: 'no-store' });
      if (!r.ok) throw new Error();
      R.comments = (await r.json()).comments; R.online = true;
      try { D.mobileReports = await api('GET', 'api/mobile-reports'); } catch { /* use the built gallery snapshot */ }
      try { applyAgentSettings(await api('GET', 'api/agents')); } catch { /* use the built-in roster */ }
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
  const KIND_RE = (D.noteRules ?? []).map(([kind, pattern]) => [kind, new RegExp(pattern, 'i')]);
  const guessKind = (t) => (t.match(/#(fix|design|asset|motion|copy|idea)\b/i)?.[1]?.toLowerCase()) ?? KIND_RE.find(([, re]) => re.test(t))?.[0] ?? 'fix';
  const agentList = () => [...new Set([...Object.keys(D.agents ?? {}), ...Object.values(D.roleMap ?? {})])];
  const ownerFor = (kind, t = '') => {
    const roster = agentList();
    const mention = [...t.matchAll(/(?:^|\s)@([a-z][a-z0-9-]*)\b/gi)].map((m) => m[1].toLowerCase()).find((id) => id === 'me' || roster.includes(id));
    return (mention === 'me' ? 'human' : mention) ?? D.roleMap?.[kind] ?? 'claude';
  };
  const AGENT = (o) => {
    const label = D.agents?.[o]?.label ?? o ?? '?';
    return [label, label.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')];
  };
  function applyAgentSettings(settings) {
    D.agents = settings.agents;
    D.roleMap = settings.roles;
    if (settings.connectors) D.connectors = settings.connectors;
  }
  function ownerPicker(owner, label, onChange, attrs = {}) {
    const owners = [...new Set([...agentList(), owner].filter(Boolean))];
    return h('select', { class: 'btn sm owner-select', 'aria-label': label, onchange: (e) => onChange(e.target.value), ...attrs },
      owners.map((id) => h('option', { value: id, selected: id === owner }, AGENT(id)[0])));
  }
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
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const devName = (d) => D.deviceInfo?.[d]?.label ?? cap(d ?? 'Device');
  const devSize = (d, shot) => {
    const v = shot?.viewport ?? D.deviceInfo?.[d]?.viewport;
    return v ? `${v.width} × ${v.height}` : '';
  };
  const devIcon = (d) => ({ Phone: 'phone', Tablet: 'kiosk', Foldable: 'kiosk' }[D.deviceInfo?.[d]?.category] ?? (/phone|mobile/.test(d) ? 'phone' : 'desktop'));
  const VIEWS = { overview: viewOverview, library: viewLibrary, pages: viewPages, flows: viewFlows, health: viewHealth, map: viewMap, tasks: viewTasks, integrations: viewIntegrations, references: viewReferences };

  // ---------- theme ----------
  let mermaidReady = null, mermaidTheme = null, seq = 0;
  function applyTheme() { if (S.theme === 'system') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = S.theme; }
  const isDark = () => S.theme === 'dark' || (S.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const setTheme = (t) => { S.theme = t; store.set('theme', t); applyTheme(); render(); toastTheme(t); };
  const toastTheme = (t) => { if (document.querySelector('.settings')) return; toast(`Theme: ${{ light: 'Light', dark: 'Dark', system: 'Auto (follows your computer)' }[t]}`); };

  // ---------- shell ----------
  function render(pushHistory = false) {
    const app = document.getElementById('app');
    const focus = document.activeElement?.dataset.focus;
    const listOffset = app.querySelector('.pages')?.scrollTop ?? 0;
    app.className = 'app' + (S.menu ? ' menu-open' : '');
    app.dataset.rail = S.rail;
    app.replaceChildren(sidebar(), ...(S.menu && mobile.matches ? [h('div', { class: 'scrim', 'aria-hidden': 'true', onclick: closeNavigation })] : []),
      h('main', { class: 'main', inert: S.menu && mobile.matches }, ...VIEWS[S.view]()));
    app.querySelector('.main h1').tabIndex = -1;
    app.querySelector('.pages')?.scrollTo(0, listOffset);
    if (focus) app.querySelector(`[data-focus="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    writeHash(pushHistory);
  }
  function sidebar() {
    const groups = [
      ['Workspace', [['overview', 'Overview'], ['library', 'Screens'], ['flows', 'Journeys'], ['health', 'Health'], ['map', 'Project map']]],
      ['Collaborate', [['tasks', 'Agent board', openNotes()], ['references', 'Reference lab'], ['integrations', 'Integrations']]],
    ];
    const side = h('aside', { id: 'navigation', class: 'side', 'aria-label': 'Navigation' },
      h('div', { class: 'brand' }, h('img', { src: 'assets/icon.svg', alt: '' }), h('div', { class: 'brand-name' }, h('b', {}, 'Clear View'), h('span', { title: D.project }, D.project)),
        h('button', { class: 'btn icon ghost mobile-menu', 'aria-label': 'Close navigation', onclick: closeNavigation }, icon('close'))),
      h('nav', { class: 'nav', 'aria-label': 'Workspace' }, groups.map(([label, items]) => h('div', { class: 'nav-group' },
        h('div', { class: 'nav-label' }, label), items.map(([id, name, n]) => h('button', {
          'aria-label': name, title: name, 'data-focus': 'nav-' + id, 'aria-current': (S.view === id || (id === 'library' && S.view === 'pages')) ? 'page' : null,
          onclick: () => navigate(id),
        }, icon(id), h('span', { class: 'nav-name' }, name), n ? h('span', { class: 'n', 'aria-label': plural(n, 'open task') }, n) : null))))));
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
  function navigate(view, options = {}) {
    go({ view, menu: false, ...options });
    document.querySelector('.main h1')?.focus({ preventScroll: !mobile.matches });
  }
  function openScreen(screen, options = {}) {
    navigate('pages', { index: screens.indexOf(screen), device: screen.shots[S.device] ? S.device : Object.keys(screen.shots)[0] ?? S.device, screenTab: 'capture', ...options });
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
        pages.append(h('button', { 'data-focus': 'page-' + i, 'aria-current': String(i === S.index), title: s.path ?? '', onclick: () => openScreen(s) },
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

  function railMode(mode) {
    S.rail = mode; S.settings = false; store.set('rail', mode);
    render();
    document.querySelector('[data-focus="rail-size"]')?.focus();
  }
  function railControls() {
    const hidden = S.rail === 'hidden', expanded = S.rail === 'expanded';
    const label = hidden ? 'Show sidebar' : expanded ? 'Collapse sidebar' : 'Expand sidebar';
    return h('div', { class: 'rail-controls' },
      h('button', { class: 'btn icon', 'data-focus': 'rail-size', 'aria-controls': 'navigation', 'aria-label': label, title: label,
        onclick: () => railMode(expanded ? 'compact' : 'expanded') }, icon('panel')),
      hidden ? null : h('button', { class: 'btn icon', 'aria-label': 'Hide sidebar', title: 'Hide sidebar', onclick: () => railMode('hidden') }, icon('panelHide')));
  }
  function header(title, context = D.project, actions) {
    return h('header', { class: 'bar' }, menuBtn(), railControls(), h('div', { class: 'page-title' },
      context ? h('div', { class: 'context' }, context) : null, h('h1', {}, title)),
      actions ? h('div', { class: 'bar-actions' }, actions) : null);
  }
  function workspacePage(...children) {
    return h('div', { class: 'page' }, h('div', { class: 'page-inner' }, children));
  }
  function navAction(label, view, primary = false, options) {
    return h('button', { class: primary ? 'btn primary' : 'btn', onclick: () => navigate(view, options) }, label, icon('arrow'));
  }
  function tabs(label, items, active, panel, onSelect) {
    return h('div', { class: 'tabs', role: 'tablist', 'aria-label': label }, items.map(([id, text], index) => h('button', {
      id: `${panel}-${id}`, role: 'tab', 'aria-controls': panel, 'aria-selected': String(id === active),
      tabindex: id === active ? '0' : '-1', 'data-focus': `${panel}-${id}`, onclick: () => onSelect(id),
      onkeydown: (e) => {
        const targets = { ArrowLeft: (index + items.length - 1) % items.length, ArrowRight: (index + 1) % items.length, Home: 0, End: items.length - 1 };
        if (!Object.hasOwn(targets, e.key)) return;
        e.preventDefault(); e.stopPropagation();
        const next = items[targets[e.key]][0];
        onSelect(next); document.getElementById(`${panel}-${next}`)?.focus();
      },
    }, text)));
  }

  // ---------- Project overview and screenshot library ----------
  function screenTile(screen) {
    const entries = Object.entries(screen.shots);
    const flagged = entries.find(([, shot]) => tone(shot.issues) !== 'ok');
    const device = flagged?.[0] ?? (screen.shots.desktop?.file ? 'desktop' : entries.find(([, shot]) => shot.file)?.[0]);
    const shot = screen.shots[device];
    const finding = shot?.issues?.find((issue) => issue.severity === 'error') ?? shot?.issues?.find((issue) => issue.severity === 'warn');
    return h('button', { class: 'screen-tile', onclick: () => openScreen(screen, device ? { device } : {}) },
      h('span', { class: 'screen-art' }, shot?.file ? h('img', { src: shot.file, alt: '', loading: 'lazy' }) : icon('pages')),
      h('span', { class: 'screen-meta' }, h('span', {}, h('strong', {}, screen.name), h('small', {}, screen.path ?? screen.app)),
        h('span', { class: `screen-status ${finding ? 'attention' : ''}` }, finding ? title(finding.kind) : shot?.file ? 'Captured' : 'No image')));
  }
  function viewOverview() {
    const issues = screens.filter((s) => Object.values(s.shots).some((shot) => tone(shot.issues) !== 'ok'));
    const reviewed = R.comments.filter((c) => stateOf(c) === 'review');
    const traced = (M.flows ?? []).reduce((total, flow) => total + flow.steps.reduce((count, step) => count + (step.trace?.requests?.length ?? 0), 0), 0);
    const captured = screens.filter((s) => Object.values(s.shots).some((shot) => shot.file));
    const affected = new Set(issues);
    const featured = captured.slice()
      .sort((a, b) => Number(affected.has(b)) - Number(affected.has(a)) || Number(b.path === '/') - Number(a.path === '/')).slice(0, 3);
    const latestShot = screens.reduce((latest, screen) => Object.values(screen.shots)
      .reduce((max, shot) => Math.max(max, Date.parse(shot.capturedAt) || 0), latest), 0);
    const latest = latestShot ? new Date(latestShot) : null;
    const metric = (label, value, detail, target, options) => h('button', { class: 'project-metric', onclick: () => navigate(target, options) },
      h('span', { class: 'metric-label' }, label, icon('arrow')), h('strong', {}, value), h('span', { class: 'metric-detail' }, detail));
    const content = h('section', { class: 'overview-intro', 'aria-label': 'Project status' },
      h('div', {}, h('p', { class: 'overview-caption' }, icon('camera'), latest ? ['Last captured ', h('time', { datetime: latest.toISOString() }, latest.toLocaleDateString(undefined, { dateStyle: 'medium' }))] : 'Waiting for first capture'),
        h('h2', {}, issues.length ? `${plural(issues.length, 'screen')} need${issues.length === 1 ? 's' : ''} a look.` : captured.length ? 'Latest captures' : 'Run clearview up to capture screens.')));
    const cards = featured.map((screen) => {
      const tile = screenTile(screen);
      const entries = Object.entries(screen.shots);
      const entry = entries.find(([, shot]) => tone(shot.issues) !== 'ok');
      if (entry) {
        const [device, shot] = entry;
        const issue = shot.issues.find((i) => i.severity === 'error') ?? shot.issues.find((i) => i.severity === 'warn');
        tile.append(h('span', { class: 'evidence-line' }, h('strong', {}, devName(device)), ' · ', issue.message));
      }
      return tile;
    });
    const reviewArea = h('select', { 'aria-label': 'Project review area' },
      [['architecture', 'System design'], ['runtime', 'Process lifecycle'], ['security', 'Security controls']].map(([value, label]) => h('option', { value }, label)));
    return [header('Overview', D.project, navAction('Browse screens', 'library', true, { filter: 'all' })),
      workspacePage(content, h('div', { class: 'overview-columns' },
        h('section', { class: 'overview-captures' }, h('div', { class: 'section-head' }, h('h2', {}, 'Captured screens'),
          issues.length ? navAction('All affected screens', 'library', false, { filter: 'problems' }) : null),
          cards.length ? h('div', { class: 'evidence-list' }, cards) : h('p', {}, 'Screens will appear after the first capture.')),
        h('aside', { class: 'overview-ledger', 'aria-label': 'Project status and review queue' },
          h('h2', {}, 'Project status'),
          metric('Screen library', captured.length, plural(new Set(captured.flatMap((s) => Object.entries(s.shots).filter(([, sh]) => sh.file).map(([device]) => device))).size, 'device'), 'library', { filter: 'all' }),
          metric('Project health', D.health?.overall ?? '—', D.health?.overall != null ? 'Out of 100 in the last audit' : 'Awaiting measurements', 'health'),
          metric('Open tasks', openNotes(), `${reviewed.length} ready to check`, 'tasks'),
          traced ? metric('Journey requests', traced, 'Recorded during journeys', 'flows', { flowTab: 'requests' }) : null,
          h('div', { class: 'project-request' }, h('label', {}, 'Project review', reviewArea),
            h('button', { class: 'btn sm', onclick: () => openComposer({ screen: 'project/' + reviewArea.value }, null, { initialKind: 'fix' }) }, 'Request review')),
          reviewed.length ? h('section', {}, h('h2', {}, 'Ready to check'),
            h('ul', { class: 'list' }, reviewed.slice(0, 4).map((c) => h('li', {}, h('button', { class: 'text-action', onclick: () => navigate('tasks', { taskOwner: c.owner }) }, c.text.split('\n')[0]))))) : null)))];
  }
  function viewLibrary() {
    const results = h('div', { class: 'screen-grid' });
    const count = h('span', { class: 'muted', role: 'status' });
    const update = () => {
      const list = visible();
      count.textContent = plural(list.length, 'screen');
      results.replaceChildren(...(list.length ? list.map(screenTile) : [h('p', { class: 'empty' }, screens.length ? 'No screens match these filters.' : 'Run clearview up to add your first capture.')]));
    };
    update();
    const toolbar = h('div', { class: 'library-toolbar' },
      h('label', { class: 'field-search' }, icon('search'), h('span', { class: 'sr-only' }, 'Find a screen'),
        h('input', { type: 'search', value: S.q, placeholder: 'Find a screen', oninput: (e) => { S.q = e.target.value; update(); } })),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Filter screens' }, [['all', 'All'], ['problems', 'Needs review'], ['notes', 'With notes']].map(([id, label]) =>
        h('button', { 'data-focus': 'library-filter-' + id, 'aria-pressed': String(S.filter === id), onclick: () => go({ filter: id }) }, label))), count);
    return [header('Screens'), workspacePage(toolbar, results)];
  }

  // ---------- Pages ----------
  function devicePicker(screen, selected, label, onChange, excluded) {
    const options = [...new Set([...Object.keys(screen.shots), ...devices, ...Object.keys(D.deviceInfo ?? {})])]
      .filter((id) => id !== excluded);
    const captured = options.filter((id) => screen.shots[id]?.file);
    const available = options.filter((id) => !captured.includes(id));
    const option = (id) => h('option', { value: id, selected: id === selected },
      devName(id), devSize(id, screen.shots[id]) ? ` · ${devSize(id, screen.shots[id])}` : '');
    const categories = [...new Set(available.map((id) => D.deviceInfo?.[id]?.category ?? 'Other'))];
    return h('label', { class: 'device-field' }, h('span', {}, label), h('select', {
      class: 'btn', 'aria-label': label, 'data-focus': label === 'Device' ? 'device' : 'compare-device', onchange: (e) => onChange(e.target.value),
    }, captured.length ? h('optgroup', { label: 'Captured' }, captured.map(option)) : null,
    categories.map((category) => h('optgroup', { label: `${category} presets` }, available.filter((id) => (D.deviceInfo?.[id]?.category ?? 'Other') === category).map(option)))));
  }
  async function captureDevice(screen, device) {
    if (S.capture) return;
    S.capture = { screen: screen.id, device };
    const pending = S.capture;
    S.captureError = null;
    render();
    try {
      const result = await api('POST', 'api/capture', { screen: screen.id, device });
      Object.assign(screen, result.screen);
      M.generatedAt = result.generatedAt;
      if (!devices.includes(device)) devices.push(device);
      if (!screen.shots[device]?.file) S.captureError = { ...pending, message: 'No screenshot was saved. Check that your app is reachable.' };
      else toast(`Saved ${devName(device)} capture`);
    } catch (err) {
      S.captureError = { ...pending, message: err.message };
    } finally {
      S.capture = null;
      render();
    }
  }
  function capturePlaceholder(screen, device) {
    const running = S.capture?.screen === screen.id && S.capture.device === device;
    const error = S.captureError?.screen === screen.id && S.captureError.device === device ? S.captureError.message : null;
    return h('div', { class: 'capture-empty' }, h('div', { class: 'empty' }, h('div', { class: 'big' }, icon(devIcon(device))),
      h('h3', {}, running ? 'Capturing…' : `Capture on ${devName(device)}`),
      h('p', { role: 'status' }, running ? 'Opening the page at this size and running checks.' : error ? error : R.online ? 'Save a screenshot and run checks at this viewport.' : 'Run Clear View locally with clearview serve to capture a new device.'),
      R.online && !running ? h('button', { class: 'btn primary', disabled: Boolean(S.capture), onclick: () => captureDevice(screen, device) }, icon('camera'), error ? 'Try again' : 'Capture screen') : null));
  }
  function previewImage(screen, device, annotate = true) {
    const shot = screen.shots[device];
    if (!shot?.file) return capturePlaceholder(screen, device);
    const alt = `${screen.name} on ${devName(device)}`;
    if (annotate) return shotView(shot.file, alt, { screen: screen.id, device }, (shot.viewport?.width ?? 1000) < 700);
    return h('img', { class: 'compare-image', src: shot.file, alt, style: { maxWidth: `min(100%, ${shot.viewport?.width ?? 1920}px)` } });
  }
  function viewPages() {
    const screen = cur();
    if (!screen) return [header('Screens'), workspacePage(h('div', { class: 'empty' }, h('div', { class: 'big' }, icon('library')), h('b', {}, 'No captures yet'), h('p', {}, 'Start your app and run ', h('code', {}, 'clearview up'), '.')))];
    const shot = screen.shots[S.device];
    const target = { screen: screen.id, device: S.device };
    const count = notesFor(target).length;
    const other = S.compareDevice !== S.device && S.compareDevice
      || Object.keys(screen.shots).find((id) => id !== S.device)
      || (S.device !== 'iphone-16' ? 'iphone-16' : 'macbook-air');
    const tab = S.screenTab;
    const bar = header(screen.name, h('button', { class: 'text-action', onclick: () => navigate('library') }, 'Screens', h('span', {}, ' / '), screen.app),
      [h('a', { class: 'btn live-link', href: screen.url, target: '_blank', rel: 'noreferrer' }, icon('ext'), 'Open live page'),
        h('button', { class: 'btn primary', 'data-focus': 'add-note', onclick: () => openComposer(target, shot?.file) }, icon('plus'), 'Add note')]);
    const toolbar = h('div', { class: 'preview-toolbar' },
      tabs('Screen view', [['capture', 'Capture'], ['compare', 'Compare'], ['checks', 'Checks']], tab, 'screen-content', (screenTab) => go({ screenTab })),
      h('span', { class: 'grow' }),
      count ? h('a', { class: 'btn preview-notes', href: '#page-notes', onclick: (e) => { e.preventDefault(); document.getElementById('page-notes').focus(); } }, plural(count, 'note')) : null,
      screens.length > 1 ? h('div', { class: 'pager', role: 'group', 'aria-label': 'Browse pages' },
        h('button', { class: 'btn icon', 'data-focus': 'prev', 'aria-label': 'Previous page', title: 'Previous (←)', onclick: () => move(-1) }, icon('left')),
        h('button', { class: 'btn icon', 'data-focus': 'next', 'aria-label': 'Next page', title: 'Next (→)', onclick: () => move(1) }, icon('right'))) : null);
    const deviceControls = h('div', { class: 'device-controls' }, devicePicker(screen, S.device, 'Device', (device) => go({ device, explain: null })),
      h('span', { class: 'muted' }, devSize(S.device, shot) ? `${devSize(S.device, shot)} CSS px` : ''),
      tab === 'compare' ? devicePicker(screen, other, 'Compare with', (compareDevice) => go({ compareDevice }), S.device) : null,
      h('span', { class: 'grow' }),
      tab === 'capture' && shot?.file ? h('a', { class: 'btn sm', href: shot.file, download: '' }, 'Download') : null);
    const inner = h('div', { class: `canvas-inner screen-${tab}` });
    if (tab === 'compare') {
      inner.append(h('div', { class: 'compare-grid' }, [S.device, other].map((device) => h('section', { class: 'compare-pane', 'aria-label': devName(device) },
        h('div', { class: 'compare-head' }, icon(devIcon(device)), h('strong', {}, devName(device)), h('span', { class: 'muted' }, devSize(device, screen.shots[device]))),
        previewImage(screen, device, false)))));
    } else if (tab === 'checks') {
      inner.append(h('section', { class: 'card check-report' }, h('h2', {}, `Checks on ${devName(S.device)}`),
        shot ? [findingsStrip(shot), S.explain ? explainBox(S.explain, shot, target) : null,
          !S.simple ? h('p', { class: 'muted' }, `Captured ${new Date(shot.capturedAt).toLocaleString()}`) : null]
          : h('p', { class: 'muted' }, 'Capture this device to see its checks.')),
        !shot ? capturePlaceholder(screen, S.device) : h('section', { class: 'card check-report' },
          !screen.auth ? searchEvidence(shot, screen) : null,
          h('h2', {}, 'Inspect this page'),
          h('p', { class: 'muted' }, 'Use the capture to pin feedback or compare layouts across devices.'),
          navAction('Find design references', 'references', false, { researchScreen: screen.id }),
          !S.simple && screen.source ? h('p', {}, h('code', {}, screen.source)) : null));
    } else {
      if (shot) inner.append(h('div', { class: 'capture-checks' }, findingsStrip(shot), S.explain ? explainBox(S.explain, shot, target) : null));
      inner.append(previewImage(screen, S.device));
    }
    const panel = h('div', { class: 'canvas', id: 'screen-content', role: 'tabpanel', 'aria-labelledby': `screen-content-${tab}`, tabindex: '0' }, inner);
    return [bar, h('div', { class: 'work' }, h('section', { class: 'preview', 'aria-label': 'Screen inspection' }, toolbar, deviceControls, panel),
      notesPanel(target, Boolean(shot?.file) && tab === 'capture'))];
  }
  function searchEvidence(shot, screen) {
    const search = shot.meta?.search;
    const report = D.searchPerformance?.[screen.appId];
    const metrics = report?.screens?.[screen.id];
    const rows = search ? [
      ['Response', shot.status ? 'HTTP ' + shot.status : 'Unavailable'],
      ['Page title', shot.meta.title || 'Missing'],
      ['Rendered text', search.hasText ? 'Present' : 'Missing'],
      ['Canonical link', search.canonicalDeclared ? 'Declared' : 'None declared'],
      ['Indexing directives', search.robotsRestricted ? 'Page requests exclusion' : search.headerDirective ? 'Response includes an exclusion directive; verify the target crawler' : 'No exclusion observed in page or response'],
    ] : [];
    const policy = D.crawlerPolicy?.[screen.appId];
    for (const [bot, rule] of Object.entries(policy?.screens?.[screen.id] ?? {})) {
      rows.push([bot + ' · supplied robots.txt', (rule.allowed == null ? 'Unknown' : rule.allowed ? 'Allowed' : 'Blocked') + (rule.line ? ' · line ' + rule.line : '')]);
    }
    return h('section', { class: 'visibility-check' }, h('h2', {}, 'Search visibility'),
      !search ? h('p', {}, 'Recapture this page to check its indexing signals.') : null,
      metrics ? h('p', {}, `Google Search · ${report.from} to ${report.to} · ${metrics.clicks} clicks · ${metrics.impressions} impressions · average position ${metrics.position}`) : null,
      h('dl', {}, rows.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value)))),
      search?.robotsRestricted || search?.headerDirective ? h('p', {}, 'If this page should appear in search, verify the production directives before changing them. Staging often excludes crawlers intentionally.') : null,
      h('p', { class: 'muted' }, 'These signals come from this capture. Check the public URL in Search Console for indexing and search performance. Google uses the same foundations for AI features.'));
  }
  function findingsStrip(shot) {
    const box = h('div', { class: 'findings' });
    const shown = (shot.issues ?? []).filter((i) => i.severity !== 'info' || (!S.simple && i.kind !== 'heavy'));
    if (!shown.filter((i) => i.severity !== 'info').length) box.append(h('span', { class: 'tag' }, icon('check'), 'No findings recorded'));
    const kinds = new Map();
    for (const i of shown) kinds.set(i.kind, [...(kinds.get(i.kind) ?? []), i]);
    for (const [k, list] of kinds) {
      const sev = list.some((i) => i.severity === 'error') ? 'bad' : list.some((i) => i.severity === 'warn') ? 'warn' : 'info';
      box.append(h('button', { class: `tag ${sev}`, 'data-focus': 'finding-' + (box.children.length), 'aria-expanded': String(S.explain === k), title: 'What does this mean?', onclick: () => go({ explain: S.explain === k ? null : k }) }, title(k), list.length > 1 ? ` · ${list.length}` : ''));
    }
    if (shot.perf?.lcp && !S.simple) box.append(h('span', { class: 'tag info' }, `${(shot.perf.lcp / 1000).toFixed(1)}s · ${shot.perf.kb} KB`));
    return box;
  }
  function explainBox(kind, shot, target) {
    const e = X[kind] ?? { title: kind, plain: '', why: '' };
    const items = (shot.issues ?? []).filter((i) => i.kind === kind);
    return h('div', { class: 'explain-box' }, h('h3', {}, e.title), h('p', {}, e.plain), e.why ? h('p', {}, h('b', {}, 'Why it matters: '), e.why) : null,
      h('ul', {}, items.map((issue) => h('li', {}, h('p', {}, issue.message),
        !S.simple && issue.detail?.length ? h('code', {}, issue.detail.join(' · ')) : null,
        h('button', { class: 'btn sm', onclick: () => openComposer(target, shot.file, {
          initialKind: 'fix', evidence: { message: issue.message, capturedAt: shot.capturedAt },
        }) }, 'Request a fix')))));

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

  function openComposer(target, file, { x = null, y = null, box = null, ghost, initialText = '', initialKind = null, evidence = null, initialLinks = [], assetRequest = false } = {}) {
    if (document.querySelector('.composer')) return;
    const files = [];
    let kind = initialKind, owner = null;
    const text = h('textarea', { id: 'note-text', required: true, placeholder: 'Describe what should change' });
    text.value = initialText;
    const acceptance = h('input', { type: 'text', maxlength: 2000, placeholder: 'How will you check the result?' });
    const model = h('select', { 'aria-label': 'Generation model' });
    const format = h('select', { 'aria-label': 'Asset format' }, h('option', { value: 'png' }, 'Image · PNG'), h('option', { value: 'glb' }, '3D model · GLB'));
    function modelOptions() {
      model.replaceChildren(h('option', { value: '' }, 'Assigned agent'), ...(D.assetModels ?? []).filter((m) => m.format === format.value)
        .map((m) => h('option', { value: m.id }, m.label)));
    }
    if (assetRequest) { modelOptions(); format.addEventListener('change', modelOptions); }
    const types = h('div', { class: 'types', role: 'group', 'aria-label': 'Type of change' });
    const goes = h('div', { class: 'goes' });
    const links = h('input', { type: 'text', placeholder: 'Inspiration links (Pinterest, Dribbble…), optional', 'aria-label': 'Inspiration links' });
    links.value = initialLinks.join(' ');
    const fileNote = h('span', { class: 'files' });
    const picker = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', multiple: true, hidden: true, onchange: (e) => addFiles([...e.target.files]) });
    const addFiles = (list) => { for (const f of list) if (/^image\//.test(f.type)) files.push(f); fileNote.textContent = files.length ? plural(files.length, 'image') : ''; };
    const paint = () => {
      const k = kind ?? guessKind(text.value);
      const o = owner ?? ownerFor(k, text.value);
      const active = document.activeElement?.dataset.composerFocus;
      types.replaceChildren(...KINDS.map(([id, label, tip]) => h('button', { type: 'button', 'data-composer-focus': id, title: tip, 'aria-pressed': String(k === id), onclick: () => { kind = id; owner = null; paint(); } }, label)));
      goes.replaceChildren('Assigned to ', ownerPicker(o, 'Assign note to', (id) => { owner = id; }, { 'data-composer-focus': 'owner' }));
      if (active) form.querySelector(`[data-composer-focus="${active}"]`)?.focus();
    };
    text.addEventListener('input', paint);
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
      const s = screens.find(({ id }) => id === target.screen), f = M.flows?.find(({ id }) => id === target.flow);
      const ctx = target.flow ? { url: f.steps[target.step - 1]?.url, shot: file, app: f.app, name: `${f.name} · step ${target.step}` } : s ? { url: s.url, shot: file, app: s.app, name: s.name } : { app: D.project, name: target.screen === 'project/settings' ? 'Clear View settings' : target.screen };
      const linkList = [...links.value.split(/\s+/), ...(text.value.match(/https?:\/\/\S+/g) ?? [])].filter((l) => /^https?:\/\//.test(l));
      const o = owner ?? ownerFor(k, text.value);
      try {
        const c = await createNote({ ...target, x: box ? null : x, y: box ? null : y, box, text: text.value.trim(), author: R.author || null, links: [...new Set(linkList)], kind: k, owner: o, context: ctx, evidence, acceptance: acceptance.value, asset: assetRequest ? { model: model.value, format: format.value } : null }, files);
        S.active = c.id; dialog.close();
        if (S.view === 'references' || (target.screen?.startsWith('project/') || target.screen?.startsWith('mobile/'))) navigate('tasks', { taskOwner: 'all' });
        else { render(); document.getElementById('n-' + c.id)?.focus(); }
        toast(`Note saved · Assigned to ${AGENT(c.owner ?? o)[0]}`);
      } catch (err) { error.textContent = 'Could not save: ' + err.message; }
      finally { save.disabled = false; }
    };
    const error = h('p', { class: 'form-error', role: 'alert' });
    const form = h('form', { onsubmit: submit },
      h('h2', { id: 'note-title' }, assetRequest ? 'Create an asset' : evidence ? 'Request a fix' : target.screen === 'project/settings' ? 'Request a settings change' : box ? 'Note on an area' : x != null ? 'Note on a point' : target.screen?.startsWith('project/') ? 'Request a project review' : 'Add a note'),
      assetRequest ? h('div', { class: 'asset-fields' }, h('label', {}, 'Format', format), h('label', {}, 'Generator', model)) : null,
      assetRequest && initialLinks.length ? h('ul', { class: 'asset-references' }, initialLinks.map((url) => h('li', {}, h('a', { href: url, target: '_blank', rel: 'noreferrer' }, url)))) : null,
      evidence ? h('blockquote', {}, evidence.message) : null,
      h('label', { for: 'note-text' }, evidence ? 'What should happen instead?' : 'What should change?'), text,
      h('label', {}, 'Acceptance check (optional)', acceptance),
      h('details', { class: 'composer-options' }, h('summary', {}, 'Type, references and attachments'), assetRequest ? null : types, links,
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
    else {
      const screen = screens.find((s) => s.id === c.screen);
      if (screen) openScreen(screen, { ...(c.device ? { device: c.device } : {}), active: c.id });
    }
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
  function mobileTestPanel() {
    const platform = h('select', { 'aria-label': 'Report platform' }, ['Android', 'iOS'].map((name) => h('option', { value: name.toLowerCase() }, name)));
    const status = h('p', { role: 'status' });
    const file = h('input', { type: 'file', accept: '.xml', 'aria-label': 'JUnit report', disabled: !R.online, onchange: async () => {
      const selected = file.files[0];
      if (!selected) return;
      const selectedPlatform = platform.value;
      try {
        if (selected.size > 4 * 1024 * 1024) throw new Error('Choose an XML report smaller than 4 MB.');
        const xml = await selected.text();
        if (/<!DOCTYPE/i.test(xml)) throw new Error('Choose a JUnit report without a document type declaration.');
        const doc = new DOMParser().parseFromString(xml, 'application/xml');
        if (doc.querySelector('parsererror') || !['testsuite', 'testsuites'].includes(doc.documentElement.localName)) throw new Error('Expected a JUnit test report.');
        const cases = [...doc.querySelectorAll('testcase')].map((el) => ({
          name: el.getAttribute('name'), outcome: el.querySelector('error') ? 'error' : el.querySelector('failure') ? 'failed' : el.querySelector('skipped') ? 'skipped' : 'passed',
        }));
        D.mobileReports = await api('POST', 'api/mobile-reports', { platform: selectedPlatform, cases });
        render(); toast('Mobile test report imported');
      } catch (err) { status.textContent = err.message; file.value = ''; }
    } });
    return h('section', { class: 'card mobile-tests' }, h('h2', {}, 'Mobile test runs'),
      h('p', { class: 'muted' }, 'Import a JUnit report from Maestro or your test runner. Each platform shows its latest imported run.'),
      h('div', { class: 'actions' }, platform, file), status,
      !R.online ? h('p', {}, 'Open the local review server to import a run.') : null,
      ...Object.entries(D.mobileReports ?? {}).map(([id, report]) => h('details', { open: true },
        h('summary', {}, `${id === 'ios' ? 'iOS' : 'Android'} · ${report.tests.length} tests · imported ${new Date(report.importedAt).toLocaleString()}`),
        h('ul', { class: 'list' }, report.tests.map((t) => h('li', {}, h('strong', {}, t.name), h('span', {}, t.outcome),
          ['failed', 'error'].includes(t.outcome) ? h('button', { class: 'btn sm', onclick: () => openComposer({ screen: 'mobile/' + id }, null, {
            initialKind: 'fix', evidence: { message: t.name + ' — ' + t.outcome, capturedAt: report.importedAt },
          }) }, 'Request a fix') : null))))));
  }

  function viewFlows() {
    const f = curFlow();
    if (!f) return [header('Journeys'), workspacePage(mobileTestPanel(), h('div', { class: 'empty' }, h('div', { class: 'big' }, icon('flows')), 'No journeys recorded. Add a journey to your project config, then run ', h('code', {}, 'clearview flows'), '.'))];
    const st = f.steps[S.step];
    const bar = header(f.name, 'Journeys', [
      M.flows.length > 1 ? h('select', { class: 'btn', 'aria-label': 'Journey', onchange: (e) => go({ flow: Number(e.target.value), step: 0 }) }, M.flows.map((x, i) => h('option', { value: i, selected: i === S.flow }, x.name))) : null,
      h('button', { class: 'btn icon', 'data-focus': 'flow-prev', 'aria-label': 'Previous step', onclick: () => move(-1) }, icon('left')),
      h('button', { class: 'btn icon', 'data-focus': 'flow-next', 'aria-label': 'Next step', onclick: () => move(1) }, icon('right'))]);
    const page = h('div', { class: 'page' }); const inner = h('div', { class: 'page-inner' });
    if (f.description) inner.append(h('p', { class: 'muted', style: { margin: 0 } }, f.description));
    if (f.error) inner.append(h('div', { class: 'explain-box' }, h('h2', {}, 'This journey stopped early'), h('p', {}, f.error)));
    const left = h('div', {});
    if (f.video && S.flowTab === 'recording') { const v = h('video', { src: f.video, controls: true, preload: 'metadata', 'aria-label': `Recording of ${f.name}` }); v.addEventListener('loadedmetadata', () => { if (st?.t != null) v.currentTime = Math.max(0, st.t - 0.4); }); left.append(v); }
    const right = h('div', {});
    if (st) {
      right.append(h('h2', { style: { margin: '0 0 8px', fontSize: '15px' } }, `Step ${st.n} · ${st.name}`), findingsStrip(st));
      if (S.explain) right.append(explainBox(S.explain, st, { flow: f.id, step: st.n }));
      right.append(h('div', { style: { marginTop: '10px' } }, shotView(st.file, `${f.name} step ${st.n}`, { flow: f.id, step: st.n }, st.device === 'phone')));
    }
    inner.append(tabs('Journey view', [['recording', 'Recording'], ['requests', 'Requests']], S.flowTab, 'journey-content', (flowTab) => go({ flowTab })));
    inner.append(h('div', { class: 'film', role: 'group', 'aria-label': 'Journey steps' }, f.steps.map((s, i) => h('button', {
      'aria-current': String(i === S.step), 'data-focus': 'step-' + i, onclick: () => go({ step: i }),
    }, h('img', { src: s.file, alt: '', loading: 'lazy' }), h('span', {}, `${s.n}. ${s.name}`)))));
    inner.append(h('div', { id: 'journey-content', role: 'tabpanel', 'aria-labelledby': `journey-content-${S.flowTab}` },
      S.flowTab === 'requests' ? h('div', { class: 'flow trace-flow' }, journeyRequests(st), right)
        : h('div', { class: f.video ? 'flow' : '' }, f.video ? left : null, right)));
    const list = R.comments.filter((c) => c.flow === f.id);
    if (list.length) inner.append(h('div', { class: 'card' }, h('h2', {}, 'Notes on this journey'), h('div', { style: { display: 'grid', gap: '8px', marginTop: '8px' } }, list.map((c) => noteCard(c, { where: true })))));
    page.append(inner);
    inner.append(mobileTestPanel());
    return [bar, page];
  }
  function journeyRequests(step) {
    const trace = step?.trace;
    const section = h('section', { class: 'card trace-card' },
      h('h2', {}, step ? `Step ${step.n} requests` : 'Requests'),
      h('p', { class: 'sub' }, !step ? 'No step was recorded.' : !trace ? 'Record this journey again to collect request timing.'
        : trace.requests.length ? `${plural(trace.requests.length, 'request')} started during this step.` : 'No page or API requests started during this step.'));
    if (!trace) return section;
    if (trace.actions.length) section.append(h('ul', { class: 'trace-actions' }, trace.actions.map(({ label, matched, atMs }) => h('li', {}, icon('flows'),
      h('span', {}, matched ? (label ? `Clicked ${label}` : 'Clicked a control') : (label ? `Couldn’t click ${label}` : 'Click did not match a control')),
      h('span', { class: 'muted mono' }, `+${atMs} ms`)))));
    section.append(h('div', { class: 'trace-rows' }, trace.requests.map((request) => {
      const status = request.status ?? (request.outcome === 'failed' ? 'Failed' : 'Pending');
      const payload = h('div', { class: 'trace-row' },
        h('span', { class: 'kind mono' }, request.method),
        h('span', { class: 'trace-route' }, h('strong', {}, request.route), h('small', { class: 'mono' }, `+${request.atMs} ms`)),
        h('span', { class: `state ${request.outcome === 'failed' || request.status >= 400 ? 'trace-failed' : request.outcome === 'pending' ? 'doing' : 'done'}` }, status),
        h('span', { class: 'muted mono' }, request.durationMs == null ? '—' : `${request.durationMs} ms`));
      return h('div', { class: 'trace-entry' }, payload, request.phases.length
        ? h('details', {}, h('summary', {}, 'Backend timings'), h('ul', { class: 'list' },
          request.phases.map(({ name, durationMs }) => h('li', {}, h('code', {}, name), h('span', { class: 'm' }, durationMs == null ? '—' : `${durationMs} ms`)))))
        : null);
    })));
    if (trace.dropped) section.append(h('p', { class: 'muted' }, `${plural(trace.dropped, 'request')} omitted after the journey limit.`));
    return section;
  }

  // ---------- Health ----------
  function viewHealth() {
    const H = D.health;
    const bar = header('Health');
    const page = h('div', { class: 'page' }); const inner = h('div', { class: 'page-inner' }); page.append(inner);
    if (!H) { inner.append(h('div', { class: 'card empty' }, 'No health check yet. Run ', h('code', {}, 'clearview audit'), '.')); return [bar, page]; }
    const col = (v) => (v >= 90 ? 'var(--ok)' : v >= 70 ? 'var(--warn)' : 'var(--bad)');
    inner.append(h('div', { class: 'card hero' },
      h('div', { class: 'ring', style: { '--v': H.overall, '--c': col(H.overall) } }, h('div', {}, h('b', {}, H.overall ?? '—'), h('span', {}, H.overall == null ? 'Unmeasured' : 'of 100'))),
      h('div', { class: 'summary' }, summaryLines(H).map((l) => h('p', {}, l)))));
    const names = { works: 'Pages work', phone: 'Fits phones', speed: 'Speed', access: 'Accessibility', security: 'Security', coverage: 'Checked' };
    inner.append(h('div', { class: 'card' }, h('h2', {}, 'Scores'), h('p', { class: 'sub' }, 'Each out of 100. Higher is better.'),
      h('div', { class: 'scores' }, Object.entries(H.scores).map(([k, v]) => h('div', { class: 'score' }, h('div', { class: 'l' }, names[k] ?? k), h('div', { class: 'v', style: { color: v == null ? 'var(--muted)' : col(v) } }, v ?? 'Unmeasured'), h('div', { class: 'bar2' }, h('i', { style: { width: (v ?? 0) + '%', background: col(v) } })), h('div', { class: 'h' }, D.scoreHelp?.[k] ?? ''))))));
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
    const out = [H.overall == null ? 'Capture screens to get an overall score.' : `Measured areas averaged ${H.overall}/100.`];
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
    const mapOptions = [['ui', 'Pages'], ...(map?.infra ? [['infra', 'Infrastructure'], ['settings', 'Settings']] : []), ...(map?.databases ?? []).map((d, i) => [`db${i}`, d.name])];
    if (!mapOptions.some(([id]) => id === S.mapTab)) S.mapTab = 'ui';
    const bar = header('Project map');
    const inner = h('div', { class: 'page-inner diagram-panel', id: 'map-content', role: 'tabpanel', 'aria-labelledby': `map-content-${S.mapTab}` });
    const page = workspacePage(tabs('Map view', mapOptions, S.mapTab, 'map-content', (mapTab) => go({ mapTab })), inner);
    if (S.mapTab === 'ui') {
      if (!ui.length) inner.append(h('p', { class: 'empty' }, 'Capture your screens to see how they link.'));
      for (const a of ui) inner.append(h('div', { class: 'card' }, h('h2', {}, a.app), h('p', { class: 'sub' }, `${plural(a.screens.length, 'page')}. Links that most pages share are drawn once, as the navigation menu. Drag to move; Ctrl + scroll to zoom.`), diagram(a.mermaid, `ui-${a.appId}`)));
    } else if (S.mapTab === 'infra') {
      const I = map.infra;
      inner.append(h('div', { class: 'card' }, h('h2', {}, 'Infrastructure'), h('p', { class: 'sub' }, 'Apps, servers, proxies, schedules and databases, read from the project files. Only setting names are read, never their values.'), diagram(I.mermaid, 'infrastructure')));
      inner.append(h('div', { class: 'card' }, h('h2', {}, 'Services and ports'), h('table', { class: 't' }, h('thead', {}, h('tr', {}, ['Name', 'Kind', 'Ports', S.simple ? null : 'Detail', 'File'].filter(Boolean).map((x) => h('th', {}, x)))),
        h('tbody', {}, I.nodes.map((n) => h('tr', {}, h('td', {}, h('b', {}, n.label)), h('td', {}, n.kind), h('td', {}, (n.ports ?? []).join(', ')), S.simple ? null : h('td', { class: 'muted' }, n.detail ?? ''), h('td', {}, h('code', {}, n.source ?? ''))))))));
      inner.append(h('div', { class: 'card' }, h('h2', {}, 'Settings (environment variable names)'), h('p', { class: 'sub' }, 'Names only. Highlighted ones look like secrets and must stay out of the code.'),
        h('div', { class: 'chips' }, I.env.map((v) => h('span', { class: 'chip' + (v.secret ? ' secret' : ''), title: `Used by: ${v.usedBy.join(', ') || '–'}\nDeclared in: ${v.declaredIn.join(', ') || '–'}` }, v.name)))));
    } else if (S.mapTab === 'settings') {
      inner.append(settingsInventory(map.infra.env ?? []));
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
  function settingsInventory(settings) {
    const rows = h('div', { class: 'settings-rows' });
    const count = h('p', { class: 'muted', role: 'status' });
    const filter = (query) => {
      const filtered = settings.filter((item) => item.name.toLowerCase().includes(query.toLowerCase().trim()));
      count.textContent = plural(filtered.length, 'setting');
      rows.replaceChildren(...(filtered.length ? filtered.map(({ name, declaredIn, usedBy }) => h('details', { class: 'setting-row' },
        h('summary', {}, h('code', {}, name), h('span', { class: 'muted' }, plural(usedBy?.length ?? 0, 'use'))),
        h('dl', { class: 'setting-detail' },
          h('dt', {}, 'Declared in'), h('dd', {}, declaredIn?.length ? declaredIn.join(', ') : 'No declaration found'),
          h('dt', {}, 'Used by'), h('dd', {}, usedBy?.length ? usedBy.join(', ') : 'No use found'))))
        : [h('p', { class: 'empty' }, 'No settings match.')]));
    };
    filter('');
    return h('section', { class: 'card' }, h('h2', {}, 'Project settings'),
      h('p', { class: 'sub' }, 'Search environment variable names to see where each one is declared and used.'),
      h('label', { class: 'field-search settings-search' }, icon('search'), h('span', { class: 'sr-only' }, 'Find a setting'),
        h('input', { type: 'search', placeholder: 'Find a setting', oninput: (e) => filter(e.target.value) })), count, rows);
  }

  // ---------- Agent board ----------
  function exportNotes() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, comments: R.comments }, null, 2)], { type: 'application/json' }));
    const a = h('a', { href: url, download: 'clearview-notes.json' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function refreshTasks() {
    try {
      const review = await api('GET', 'api/review');
      R.comments = review.comments;
      render();
      toast('Tasks refreshed');
    } catch (err) { toast('Could not refresh tasks. ' + err.message); }
  }
  function viewTasks() {
    const states = Object.entries(STATE_LABEL);
    const shown = R.comments.filter((c) => S.taskOwner === 'all' || c.owner === S.taskOwner);
    const owners = [...new Set([...agentList(), ...R.comments.map((c) => c.owner).filter(Boolean)])];
    const toolbar = h('div', { class: 'library-toolbar' }, tabs('Task view', [['board', 'Board'], ['list', 'List']], S.taskView, 'task-content', (taskView) => go({ taskView })),
      h('label', { class: 'device-field' }, 'Owner', h('select', { class: 'btn', 'data-focus': 'owner-filter', onchange: (e) => go({ taskOwner: e.target.value }) },
        h('option', { value: 'all', selected: S.taskOwner === 'all' }, 'Everyone'),
        owners.map((id) => h('option', { value: id, selected: S.taskOwner === id }, AGENT(id)[0])))),
      h('span', { class: 'muted' }, plural(shown.length, 'task')));
    const board = h('div', { class: S.taskView === 'board' ? 'board' : 'task-list' }, states.map(([st, label]) => {
      const list = shown.filter((c) => stateOf(c) === st);
      if (S.taskView === 'list' && !list.length) return null;
      return h('section', { class: 'col ' + st, 'aria-label': label }, h('h2', {}, h('span', { class: 'dot', 'aria-hidden': 'true' }), label, h('span', { class: 'col-count' }, list.length)),
        list.map(taskCard), !list.length ? h('p', { class: 'col-empty' }, st === 'todo' && !R.comments.length ? 'Add a note on a screen to create a task.' : 'No tasks') : null);
    }), S.taskView === 'list' && !shown.length ? h('p', { class: 'empty' }, 'No tasks match this owner.') : null);
    return [header('Agent board', D.project, [
      R.online ? h('button', { class: 'btn', 'data-focus': 'refresh-tasks', onclick: refreshTasks }, 'Refresh tasks') : null,
      h('button', { class: 'btn', onclick: exportNotes }, 'Export notes'), navAction('Agent setup', 'integrations')]),
      workspacePage(!R.online ? h('div', { class: 'offline board-offline' }, 'Notes are kept in this browser. Run clearview serve to save them into your project.') : null, toolbar,
        h('div', { id: 'task-content', role: 'tabpanel', 'aria-labelledby': `task-content-${S.taskView}` }, board),
        h('details', { class: 'card agent-guide' }, h('summary', {}, 'How agents pick up tasks'),
          h('p', {}, 'Connect an agent through Integrations or run a task command in the project. Work returns here for approval.'),
          h('div', { class: 'howto' }, agentList().filter((id) => id !== 'human').map((id) => commandBlock(AGENT(id)[0], `clearview tasks next --agent "${id.replace(/["\\]/g, '')}"`)))))];
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copy unavailable. Select the text and copy it manually.'); }
  }
  function commandBlock(name, command) {
    return h('div', {}, h('b', {}, name), h('div', { class: 'cmd' }, h('code', {}, command),
      h('button', { class: 'btn icon sm ghost', 'aria-label': `Copy ${name}`, onclick: () => copyText(command) }, icon('copy'))));
  }
  function taskCard(c) {
    const s = screens.find((x) => x.id === c.screen);
    const file = s?.shots?.[c.device]?.file ?? c.context?.shot;
    const px = c.box ? c.box.x + c.box.w / 2 : c.x ?? 0.5, py = c.box ? c.box.y + c.box.h / 2 : c.y ?? 0.2;
    const st = stateOf(c);
    const [firstLine, ...followingLines] = c.text.split('\n');
    return h('article', { class: 'tcard' },
      file && (c.box || c.x != null) ? h('button', { class: 'thumb', 'aria-label': `Open note ${numOf(c)} on the capture`, title: 'Open on the page', style: { backgroundImage: `url("${file}")`, backgroundPosition: `${px * 100}% ${py * 100}%` }, onclick: () => jump(c) }) : null,
      h('div', { class: 'body' },
        h('div', { class: 'meta' }, ownerPicker(c.owner, 'Task owner', async (owner) => {
          try { await patchNote(c, { owner }); toast(`Assigned to ${AGENT(owner)[0]}`); }
          catch (err) { toast(err.message); }
          render();
        }, { 'data-focus': 'task-owner-' + c.id }), h('span', { class: 'kind' }, kindLabel(c.kind)), c.blockedBy ? h('span', {}, 'Waiting for an asset') : null),
        followingLines.length ? [h('h3', {}, firstLine), h('p', {}, followingLines.join('\n'))] : h('p', {}, firstLine),
        h('div', { class: 'meta' }, s || c.flow ? h('a', { href: '#', onclick: (e) => { e.preventDefault(); jump(c); } }, whereLabel(c)) : c.screen),
        c.attachments?.length ? h('div', { class: 'att' }, c.attachments.map((a, i) => h('a', { href: attUrl(a), target: '_blank' }, h('img', { src: attUrl(a), alt: `Open attachment ${i + 1} for ${firstLine}`, loading: 'lazy' })))) : null,
        c.asset ? h('div', { class: 'asset-result' },
          h('small', {}, c.asset.format.toUpperCase(), ' · ', (D.assetModels ?? []).find((m) => m.id === c.asset.model)?.label ?? 'Assigned agent'),
          c.generatedAsset ? h('a', { class: 'btn sm', href: attUrl(c.generatedAsset), download: '' }, 'Download ' + c.asset.format.toUpperCase()) : null,
          c.generatedAsset && c.asset.format === 'png' ? h('img', { src: attUrl(c.generatedAsset), alt: 'Generated asset for ' + firstLine, loading: 'lazy' }) : null,
          R.online && c.asset.model && !c.generatedAsset && st !== 'done' ? h('button', { class: 'btn sm', onclick: async (e) => {
            const btn = e.currentTarget; btn.disabled = true;
            try {
              const updated = await api('POST', 'api/assets/' + encodeURIComponent(c.id) + '/' + (c.generationJob ? 'collect' : 'generate'), {});
              Object.assign(c, updated); render(); toast(updated.generatedAsset ? 'Asset ready for review' : 'Job queued in ComfyUI');
            } catch (err) { toast(err.message); } finally { btn.disabled = false; }
          } }, c.generationJob ? 'Check generated result' : 'Generate asset') : null) : null,
        (c.baseline || c.preview) ? h('details', { class: 'task-comparison' }, h('summary', {}, 'Compare captures'),
          h('div', { class: 'compare-grid' }, [['At review', c.baseline?.file], c.preview ? ['Staged preview', c.preview.file] : ['Latest capture', s?.shots?.[c.device]?.file]].map(([label, src]) =>
            h('figure', {}, h('figcaption', {}, label), src ? h('a', { href: src, target: '_blank' }, h('img', { src, alt: label, loading: 'lazy' })) : h('span', {}, 'Unavailable'))))) : null,
        c.outputs?.length ? h('div', { class: 'meta' }, 'Delivered: ', c.outputs.map((o) => o.split('/').pop()).join(', ')) : null,
        h('details', { class: 'prototype-guide' }, h('summary', {}, 'Prototype separately'),
          commandBlock('Start preview from the current commit', 'clearview prototype start ' + c.id),
          c.device && s ? commandBlock('Compare staged capture', 'clearview prototype compare ' + c.id) : null,
          commandBlock('Review preview commits', 'clearview prototype inspect ' + c.id)),
        h('div', { class: 'actions' },
          st === 'review' ? h('button', { class: 'btn sm primary', onclick: async () => { await patchNote(c, { status: 'resolved' }); render(); } }, 'Looks good') : null,
          st === 'review' ? h('button', { class: 'btn sm', onclick: async () => { const t = prompt('What still needs to change?'); if (t) { await patchNote(c, { status: 'open', reply: t, author: R.author || null }); render(); } } }, 'Not yet') : null,
          st === 'done' ? h('button', { class: 'btn sm', onclick: async () => { await patchNote(c, { status: 'open' }); render(); } }, 'Reopen') : null,
          R.online ? h('button', { class: 'btn sm', onclick: async () => {
            try {
              const { text } = await api('GET', 'api/briefs/' + encodeURIComponent(c.id));
              const dialog = h('dialog', { class: 'composer brief-dialog', 'aria-label': 'Agent brief', onclose: () => dialog.remove() },
                h('h2', {}, 'Agent brief'), h('pre', {}, text), h('div', { class: 'actions' },
                  h('button', { class: 'btn', onclick: () => copyText(text) }, 'Copy brief'),
                  h('button', { class: 'btn', onclick: () => dialog.close() }, 'Close')));
              document.body.append(dialog); dialog.showModal();
            } catch (error) { toast(error.message); }
          } }, 'View brief') : null,
          !S.simple ? h('button', { class: 'btn sm ghost', title: 'Copy the command that prints this brief', onclick: () => navigator.clipboard?.writeText(`clearview tasks brief ${c.id}`).then(() => toast('Copied')) }, icon('copy'), c.id) : null)));
  }

  // ---------- References and integrations ----------
  const referenceKey = 'reference-picks:' + D.project;
  const chosenReferences = () => store.get(referenceKey, []).filter((item) => typeof item.url === 'string' && item.url.startsWith('https://'));
  function referenceLab() {
    let picks = chosenReferences();
    let remote = [], section = 'All sections', previews = store.get('reference-previews', false);
    const catalog = D.research.sections ?? [];
    const grid = h('div', { class: 'reference-grid' });
    const selected = h('div', { class: 'reference-picks' });
    const status = h('p', { role: 'status', class: 'muted' });
    const term = h('input', { type: 'search', maxlength: 120, required: true, placeholder: 'Pricing, onboarding, product hero…', 'aria-label': 'Section to search' });
    const pick = (item) => {
      picks = picks.some((p) => p.url === item.url) ? picks.filter((p) => p.url !== item.url) : [...picks, { name: item.name, provider: item.provider, url: item.url }];
      store.set(referenceKey, picks); paint();
    };
    const paint = () => {
      const focus = document.activeElement?.dataset.refUrl;
      const items = [...remote, ...catalog].filter((r) => section === 'All sections' || section === r.section);
      grid.replaceChildren(...items.map((r) => {
        const on = picks.some((item) => item.url === r.url);
        const preview = previews && (r.image || r.frame) ? h('div', { class: 'source-preview', inert: true },
          r.image ? h('img', { src: r.image, loading: 'lazy', alt: '', referrerpolicy: 'no-referrer' }) :
          h('iframe', { src: r.frame, loading: 'lazy', sandbox: 'allow-scripts', referrerpolicy: 'no-referrer', title: r.name, tabindex: '-1' })) : null;
        return h('article', { class: 'source-item' }, preview, h('small', {}, r.provider, ' · ', r.section),
          h('h3', {}, h('a', { href: r.url, target: '_blank', rel: 'noreferrer' }, r.name, icon('ext'))),
          h('button', { class: 'btn sm', 'data-ref-url': r.url, 'aria-pressed': String(on), 'aria-label': 'Select ' + r.name, onclick: () => pick(r) }, icon(on ? 'check' : 'plus'), on ? 'Selected' : 'Select'));
      }));
      selected.replaceChildren(h('h3', {}, 'Selected references (' + picks.length + ')'),
        ...picks.map((p) => h('button', { class: 'chip-btn ref-chip', 'aria-label': 'Remove ' + p.name, onclick: () => pick(p) }, p.name, icon('close'))),
        h('button', { class: 'btn primary', onclick: () => assetComposer(picks) }, 'Create an asset'),
        picks.length && screens.length ? h('select', { 'aria-label': 'Target screen for references', onchange: (e) => { S.researchScreen = e.target.value; paint(); } },
          screens.map((s) => h('option', { value: s.id, selected: s.id === (S.researchScreen ?? cur()?.id) }, s.name))) : null,
        picks.length && screens.length ? h('button', { class: 'btn', onclick: () => {
          const screen = screens.find((entry) => entry.id === S.researchScreen) ?? cur() ?? screens[0];
          const device = Object.keys(screen.shots)[0];
          openComposer({ screen: screen.id, device }, screen.shots[device]?.file, { initialKind: 'design', initialLinks: picks.map((p) => p.url) });
        } }, 'Use for ' + (screens.find((entry) => entry.id === S.researchScreen)?.name ?? cur()?.name ?? screens[0]?.name)) : null);
      if (focus) grid.querySelector('[data-ref-url="' + CSS.escape(focus) + '"]')?.focus();
    };
    const filter = h('select', { 'aria-label': 'Section type', onchange: (e) => { section = e.target.value; paint(); } },
      ['All sections', ...new Set(catalog.map((r) => r.section)), 'Pattern'].map((v) => h('option', {}, v)));
    const load = h('button', { class: 'btn', 'aria-pressed': String(previews), onclick: () => {
      previews = !previews; store.set('reference-previews', previews); load.setAttribute('aria-pressed', String(previews)); load.textContent = previews ? 'Hide online previews' : 'Load online previews'; paint();
    } }, previews ? 'Hide online previews' : 'Load online previews');
    const search = h('button', { type: 'submit', class: 'btn', disabled: !R.online }, 'Search WordPress.org');
    paint();
    return h('section', { class: 'card reference-lab' }, h('div', { class: 'section-head' }, h('h2', {}, 'Section library'), filter),
      h('form', { class: 'lab-search', onsubmit: async (e) => {
        e.preventDefault(); if (search.disabled) return;
        search.disabled = true; status.textContent = 'Searching the public pattern directory…';
        try { remote = await api('POST', 'api/reference-search', { query: term.value.trim() }); section = 'Pattern'; filter.value = section; paint(); status.textContent = plural(remote.length, 'matching pattern'); }
        catch (err) { status.textContent = err.message; }
        finally { search.disabled = !R.online; }
      } }, term, search, load),
      h('p', { class: 'muted' }, 'Previews load from the original publisher. WordPress patterns open on their source page.'),
      status, selected, grid);
  }

  function assetComposer(picks = []) {
    openComposer({ screen: 'project/assets' }, null, { initialKind: 'asset', assetRequest: true, initialLinks: picks.map((p) => p.url) });
  }

  function viewReferences() {
    const choices = h('select', { id: 'research-screen', required: true, onchange: (e) => { S.researchScreen = e.target.value; } },
      h('option', { value: '' }, 'Choose a screen'), screens.map((s) => h('option', { value: s.id, selected: s.id === S.researchScreen }, `${s.app} / ${s.name}`)));
    const result = h('section', { class: 'card reference-result' });
    const input = h('input', { type: 'search', id: 'reference-query', required: true, maxlength: 180, placeholder: 'Example: mobile checkout button states' });
    input.value = S.query;
    const update = (query) => {
      S.query = query;
      const brief = `Research references for ${query}.\n${D.research.guidance}`;
      result.replaceChildren(h('h2', {}, 'Where to look'),
        h('div', { class: 'reference-sources' }, D.research.sources.map(({ name, url, note }) => h('a', { class: 'source-card', href: url.replace('{query}', encodeURIComponent(query)), target: '_blank', rel: 'noopener noreferrer' },
          h('strong', {}, name, icon('ext')), h('span', {}, note ?? `Search for “${query}”`)))),
        h('div', { class: 'research-handoff' }, h('div', {}, h('h2', {}, 'Ask an agent'), h('p', { class: 'muted' }, 'Attach the research brief to a screen so your agent can see what to improve.')),
          h('label', { class: 'sr-only', for: 'research-screen' }, 'Screen for research'), choices,
          h('button', { class: 'btn', onclick: () => copyText(brief) }, icon('copy'), 'Copy brief'),
          h('button', { class: 'btn primary', disabled: !screens.length, onclick: () => {
            if (!choices.reportValidity()) return;
            const screen = screens.find(({ id }) => id === S.researchScreen);
            if (!screen) return;
            const device = Object.keys(screen.shots).find((id) => screen.shots[id].file) ?? Object.keys(screen.shots)[0];
            openComposer({ screen: screen.id, device }, screen.shots[device]?.file, { initialText: brief, initialKind: 'design', initialLinks: chosenReferences().map((r) => r.url) });
          } }, icon('plus'), 'Create research task')));
      result.hidden = false;
    };
    if (S.query) update(S.query); else result.hidden = true;
    return [header('Reference lab'), workspacePage(referenceLab(),h('section', { class: 'card research-start' },
      h('h2', {}, 'Find examples for a specific change'),
      h('form', { class: 'research-form', onsubmit: (e) => {
        e.preventDefault();
        const query = input.value.trim();
        if (query) { update(query); result.querySelector('a')?.focus(); }
      } }, h('label', { for: 'reference-query' }, 'What are you working on?'), input,
        h('button', { class: 'btn primary', type: 'submit' }, icon('search'), 'Find sources'))), result)];
  }
  function viewIntegrations() {
    const roster = agentList();
    const feedback = h('p', { class: 'muted', role: 'status' });
    const save = async (input, message) => {
      try { applyAgentSettings(await api('POST', 'api/agents', input)); render(); toast(message); }
      catch (err) { feedback.textContent = err.message; }
    };
    const registration = h('details', { class: 'card' }, h('summary', {}, 'Register a custom agent'),
      h('p', { class: 'muted' }, 'Give the agent an ID to use with the task CLI or MCP.'),
      h('form', { class: 'agent-form', onsubmit: (e) => {
        e.preventDefault();
        const data = new FormData(e.target);
        save({ agent: { id: data.get('id').trim(), label: data.get('label'), strengths: data.get('strengths') } }, 'Agent registered');
      } },
      h('label', {}, 'Agent name', h('input', { name: 'label', required: true, maxlength: 60, placeholder: 'Example: Design reviewer' })),
      h('label', {}, 'Agent ID', h('input', { name: 'id', required: true, maxlength: 30, pattern: '[a-z][a-z0-9\\-]{0,29}', placeholder: 'design-reviewer' })),
      h('label', {}, 'Strengths', h('input', { name: 'strengths', maxlength: 240, placeholder: 'Example: component audits' })),
      h('button', { class: 'btn primary', type: 'submit', disabled: !R.online }, icon('plus'), 'Register agent')));
    return [header('Integrations', D.project, h('button', { class: 'btn primary', onclick: () => openComposer({ screen: 'project/settings' }, null, { initialKind: 'fix' }) }, 'Request a settings change')), workspacePage(!R.online ? h('div', { class: 'offline board-offline' }, 'Run clearview serve to edit routing or copy a setup snippet with your project path.') : null,
      h('section', { class: 'card routing-card' }, h('h2', {}, 'Task routing'), h('p', { class: 'sub' }, 'Clear View uses the note type to recommend an owner. Change the default here or pick a different owner on an individual task.'),
        h('div', { class: 'routing-list' }, KINDS.map(([kind, label, help]) => h('div', { class: 'routing-row' }, h('div', {}, h('strong', {}, label), h('small', {}, help)),
          ownerPicker(D.roleMap[kind], `${label} owner`, (owner) => save({ kind, owner }, 'Routing saved'), { disabled: !R.online, 'data-focus': 'routing-' + kind })))), feedback),
      registration,
      h('details', { class: 'card' }, h('summary', {}, 'Tools used by this project'),
        h('dl', { class: 'tool-inventory' }, (D.tools ?? []).map(([name, usage]) => h('div', {}, h('dt', {}, name), h('dd', {}, usage))))),
      h('section', {}, h('div', { class: 'section-head' }, h('h2', {}, 'Connect an agent')),
        h('p', { class: 'muted' }, 'Install Clear View in the agent’s environment. Copy the snippet into its MCP settings, then use the agent’s ID to claim tasks.'),
        h('div', { class: 'connector-grid' }, (D.connectors ?? []).map(({ id, name, location, snippet }) => h('details', { class: 'card connector' },
          h('summary', {}, name), h('p', { class: 'muted' }, location), h('pre', {}, snippet),
          h('button', { class: 'btn', onclick: () => copyText(snippet) }, icon('copy'), `Copy ${name} setup`),
          roster.includes(id) ? h('p', {}, h('code', {}, `clearview tasks next --agent ${id}`)) : null)))),
      h('section', { class: 'card reference-tools' }, h('h2', {}, 'Design tools'),
        h('div', { class: 'tool-row' }, h('div', {}, h('strong', {}, 'Lazyweb'), h('p', { class: 'muted' }, 'Connect Lazyweb to your agent to search real product screens from a Clear View research brief.')),
          h('div', { class: 'tool-actions' }, h('button', { class: 'btn', onclick: () => copyText(D.research.lazywebMcp) }, icon('copy'), 'Copy MCP URL'),
            h('a', { class: 'btn', href: 'https://design.lazyweb.com/connect', target: '_blank', rel: 'noreferrer' }, icon('ext'), 'Lazyweb setup'))),
        h('div', { class: 'tool-row' }, h('div', {}, h('strong', {}, 'Open Design'), h('p', { class: 'muted' }, 'Export captures and review notes to your Open Design project.')),
          commandBlock('Open Design export command', 'clearview export open-design'))))];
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
  function go(p) {
    const newLocation = ('view' in p && p.view !== S.view) || ('index' in p && p.index !== S.index);
    if ('view' in p || 'index' in p || 'flow' in p || 'step' in p) {
      if (!('active' in p)) S.active = null;
      if (!('explain' in p)) S.explain = null;
    }
    Object.assign(S, p);
    render(newLocation);
  }
  function move(d) {
    if (S.view === 'flows') { const f = curFlow(); if (f?.steps.length) go({ step: (S.step + d + f.steps.length) % f.steps.length }); return; }
    const list = visible(); if (!list.length) return;
    const i = list.indexOf(cur()); const next = list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length];
    go({ index: screens.indexOf(next), device: next.shots[S.device] ? S.device : Object.keys(next.shots)[0] ?? S.device });
  }
  function writeHash(push) {
    const parts = S.view === 'pages' ? ['pages', cur()?.id ?? '', S.device ?? '', S.screenTab, S.compareDevice ?? '']
      : S.view === 'flows' ? ['flows', curFlow()?.id ?? '', S.step + 1, S.flowTab]
        : S.view === 'map' ? ['map', S.mapTab] : [S.view];
    const hash = '#' + parts.map(encodeURIComponent).join('|');
    if (hash !== location.hash) history[push ? 'pushState' : 'replaceState'](null, '', hash);
  }
  function readHash() {
    const hash = location.hash.slice(1);
    let parts = [];
    try { parts = (hash.includes('|') ? hash.split('|').map(decodeURIComponent) : decodeURIComponent(hash).split('|')); } catch { /* malformed old link */ }
    const [view, first, second, tab, compare] = parts;
    S.view = ({ screens: 'pages', review: 'tasks', coverage: 'health' })[view] ?? (Object.hasOwn(VIEWS, view) ? view : 'overview');
    if (S.view === 'pages') {
      const i = screens.findIndex((s) => s.id === first);
      if (i >= 0) S.index = i;
      if (devices.includes(second) || Object.hasOwn(D.deviceInfo ?? {}, second)) S.device = second;
      else S.device = Object.keys(cur()?.shots ?? {})[0] ?? devices[0];
      S.screenTab = ['capture', 'compare', 'checks'].includes(tab) ? tab : 'capture';
      S.compareDevice = devices.includes(compare) || Object.hasOwn(D.deviceInfo ?? {}, compare) ? compare : null;
    }
    if (S.view === 'flows') {
      const i = (M.flows ?? []).findIndex((f) => f.id === first);
      if (i >= 0) S.flow = i;
      S.step = Math.max(0, Math.min((curFlow()?.steps.length ?? 1) - 1, (Number(second) || 1) - 1));
      S.flowTab = tab === 'requests' ? 'requests' : 'recording';
    }
    if (S.view === 'map') S.mapTab = first || 'ui';
  }
  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, select, [contenteditable]') || document.querySelector('dialog[open]')) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowLeft' && !S.menu && ['pages', 'flows'].includes(S.view)) { e.preventDefault(); move(-1); }
    else if (e.key === 'ArrowRight' && !S.menu && ['pages', 'flows'].includes(S.view)) { e.preventDefault(); move(1); }
    else if (e.key === 'Escape') { if (S.settings) { go({ settings: false }); document.querySelector('[data-focus="settings"]')?.focus(); } else if (S.menu) closeNavigation(); else if (S.explain) go({ explain: null }); }
    else if (e.key === '/') { e.preventDefault(); navigate('library'); document.querySelector('.field-search input')?.focus(); }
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
  const idleOverview = () => R.online && !document.hidden && S.view === 'overview' && !S.settings && !S.menu &&
    !document.querySelector('dialog[open]') && document.activeElement === document.body;
  let checking = false;
  async function refreshOverview() {
    if (checking || !idleOverview()) return;
    checking = true;
    try {
      const response = await fetch('revision.json', { cache: 'no-store' });
      if (response.ok && (await response.json()).generatedAt !== D.generatedAt && idleOverview()) location.reload();
    } catch { /* Keep the current capture while the server is unavailable. */ }
    finally { checking = false; }
  }
  loadReview().then(() => {
    render();
    if (R.online) {
      setInterval(refreshOverview, 15000);
      document.addEventListener('visibilitychange', refreshOverview);
    }
  });
})();
