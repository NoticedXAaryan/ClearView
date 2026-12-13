// Home, search, Explore, Documents and the evidence views. Plain browser JavaScript, loaded before app.js.
// app.js passes its helpers in, so both files share one state, one router and one set of components.
window.ClearViewWorkspace = (cv) => {
  'use strict';
  const { h, icon, D, M, S, R, go, navigate, render, api, store, plural, header, workspacePage, tabs, toast, copyText, openComposer, openScreen, title, tone, devName, stateOf } = cv;

  // ---------- words ----------
  const BASIS = { declared: 'Declared', static: 'In source', convention: 'File convention', inferred: 'Likely', configured: 'Configured', corrected: 'Corrected by you', default: 'Framework default', 'fixture-observed': 'Sample data', 'live-observed': 'Live run', 'trace-observed': 'Seen in trace', 'imported-observed': 'Imported' };
  const VIA = { renders: 'renders it', wrappedBy: 'layout', references: 'uses it', imports: 'imports it', uses: 'imports it', reexports: 're-exports it', sends: 'sends it', mayReach: 'may answer', reached: 'answered', handledBy: 'handler', guardedBy: 'runs first', mayRead: 'may read', mayWrite: 'may write', shows: 'shows' };
  const KIND = { web: 'Web app', api: 'Service', library: 'Library', cli: 'Command-line tool', worker: 'Worker', mobile: 'Mobile app', desktop: 'Desktop app', program: 'Program', ignore: 'Ignored' };
  const ago = (at) => {
    const s = Math.round((Date.now() - Date.parse(at)) / 1000);
    if (!Number.isFinite(s)) return 'at an unknown time';
    return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(at).toLocaleDateString(undefined, { dateStyle: 'medium' });
  };
  const middle = (path, max = 46) => (path.length <= max ? path : `${path.slice(0, Math.ceil(max / 2) - 1)}…${path.slice(-Math.floor(max / 2))}`);
  const place = (at) => (at ? h('code', { class: 'at', title: at, 'aria-label': at }, at === '.' ? 'project root' : middle(String(at)).split(/(?<=[/:#])/).flatMap((part) => [part, h('wbr')])) : null);
  const basisTag = (basis) => (basis ? h('span', { class: `basis ${basis}` }, BASIS[basis] ?? basis) : null);

  // ---------- questions to the local index ----------
  const cache = new Map();
  let snapshot = D.code?.snapshot ?? null;
  async function ask(op, args = {}, { fresh = false } = {}) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(args)) for (const x of [v].flat()) if (x != null && x !== '') params.append(k, x);
    const key = `${snapshot}|${op}|${params}`;
    if (!fresh && cache.has(key)) return cache.get(key);
    const value = await api('GET', `api/project/${op}${params.size ? '?' + params : ''}`);
    if (cache.size > 200) cache.clear();
    cache.set(key, value);
    return value;
  }
  /** Show a panel now and fill it when the answer arrives. A newer request or view replaces an older one. */
  let turn = 0;
  function later(label, load, show) {
    const box = h('div', { class: 'later', 'aria-busy': 'true' }, h('p', { class: 'muted', role: 'status' }, label));
    const mine = ++turn;
    load().then((value) => { if (!box.isConnected && mine !== turn) return; box.replaceChildren(...[show(value)].flat(Infinity).filter(Boolean)); box.removeAttribute('aria-busy'); },
      (error) => { box.replaceChildren(h('p', { class: 'notice warn', role: 'alert' }, error.message)); box.removeAttribute('aria-busy'); });
    return box;
  }
  const offlineNote = (what) => h('p', { class: 'notice' }, `${what} needs the local service. Run `, h('code', {}, 'clearview serve'), ' in this project.');

  // ---------- scanning ----------
  const scan = { running: false, text: '', error: null };
  async function startScan() {
    if (scan.running) return;
    Object.assign(scan, { running: true, text: 'Finding files', error: null });
    render();
    try {
      await api('POST', 'api/project/scan', {});
      for (;;) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        const state = await api('GET', 'api/project/status');
        if (!state.scan?.running) { scan.error = state.scan?.error?.message ?? null; break; }
        scan.text = `${{ discovery: 'Finding files', parse: 'Reading source', link: 'Connecting' }[state.scan.stage] ?? 'Working'} · ${plural(state.scan.files, 'file')}`;
        document.querySelectorAll('[data-scan-text]').forEach((n) => { n.textContent = scan.text; });
      }
      if (!scan.error) {
        const next = await api('GET', 'api/project/overview');
        const changed = next?.snapshot !== snapshot;
        D.code = next; snapshot = next?.snapshot ?? null;
        toast(changed ? 'Project index updated' : 'Nothing changed since the last scan');
      }
    } catch (error) { scan.error = error.message; }
    scan.running = false;
    // Do not take the page away from someone who is writing.
    if (document.querySelector('dialog[open]') || document.activeElement?.closest('input, textarea, select')) toast(scan.error ?? 'The new index is ready');
    else render();
  }
  function scanStatus() {
    const code = D.code;
    const age = code ? `Index saved ${ago(code.scannedAt)}${code.complete ? '' : ' · partial'}` : 'Not scanned yet';
    if (scan.running) return h('p', { class: 'scan-line', role: 'status' }, h('span', { 'data-scan-text': '' }, scan.text), code ? ' · showing the last index' : '', h('button', { class: 'btn sm', 'data-focus': 'scan', onclick: () => api('POST', 'api/project/cancel', {}) }, 'Cancel'));
    return h('p', { class: 'scan-line' }, h('span', { role: 'status' }, scan.error ?? age), R.online && !code?.sample ? h('button', { class: 'btn sm', 'data-focus': 'scan', onclick: startScan }, code ? 'Scan again' : 'Scan project') : null);
  }

  // ---------- recent selections ----------
  const RECENT = `recent:${D.project}`;
  const recent = () => store.get(RECENT, []).filter((x) => x && typeof x.id === 'string').slice(0, 6);
  const remember = (item) => store.set(RECENT, [item, ...recent().filter((x) => x.id !== item.id)].slice(0, 6));

  /** Open whatever a result points at, in the view that knows most about it. */
  function openItem(item, { push = true } = {}) {
    const id = item.id;
    if (push) remember({ id, name: item.name ?? id, kind: item.kind ?? '', at: item.at ?? null, ...(item.recording ? { recording: item.recording, observation: item.observation } : {}) });
    if (id.startsWith('screen-source:')) return navigate('map', { mapTab: 'code', node: id.replace('screen-source:', 'screen:') });
    if (id.startsWith('screen:')) { const s = cv.screens.find((x) => x.id === id.slice(7)); if (s) return openScreen(s); }
    if (id.startsWith('journey:') || id.startsWith('step:')) {
      const [flow, n] = id.replace(/^\w+:/, '').split('#');
      const i = (M.flows ?? []).findIndex((f) => f.id === flow);
      if (i >= 0) return navigate('flows', { flow: i, step: Math.max(0, (Number(n) || 1) - 1), flowTab: 'evidence' });
    }
    if (/^(st|el)_/.test(id) && item.recording) {
      const view = { observation: item.observation ?? null, element: id.startsWith('el_') ? id : null, inspect: id.startsWith('el_') };
      const i = (M.flows ?? []).findIndex((f) => f.id === item.recording);
      if (i >= 0) return navigate('flows', { flow: i, flowTab: 'states', ...view });
      const [screenId, device] = item.recording.split('|'); const s = cv.screens.find((x) => x.id === screenId);
      if (s) return openScreen(s, { device, screenTab: 'states', ...view });
    }
    if (id.startsWith('task:')) { navigate('tasks', { taskOwner: 'all', taskScope: 'all' }); document.getElementById('task-' + id.slice(5))?.focus(); return undefined; }
    if (id.startsWith('doc:')) { const [path, slug] = id.slice(4).split('#'); return navigate('docs', { doc: path, docSection: slug ?? null }); }
    return navigate('map', { mapTab: 'code', node: id });
  }

  // ---------- search ----------
  const KIND_GROUP = { package: 'Apps and packages', target: 'Apps and packages', screen: 'Screens', state: 'States', element: 'Controls on screen', candidate: 'Possible states in source', journey: 'Journeys', step: 'Journeys', route: 'Routes', endpoint: 'Endpoints', request: 'Requests', table: 'Tables', symbol: 'Code', source: 'Files', test: 'Files', config: 'Files', docs: 'Files', migration: 'Files', asset: 'Files', generated: 'Files', unknown: 'Files', binary: 'Files', task: 'Tasks', guide: 'Guides' };
  function offlineSearch(query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const all = [
      ...cv.screens.map((s) => ({ id: 'screen:' + s.id, kind: 'screen', name: s.name, at: s.path, package: s.app })), ...(M.flows ?? []).map((f) => ({ id: 'journey:' + f.id, kind: 'journey', name: f.name })),
      ...(D.code?.packages ?? []).map((p) => ({ id: p.id, kind: 'package', name: p.name, at: p.dir })), ...(D.code?.endpoints ?? []).map((e) => ({ ...e, kind: 'endpoint' })), ...(D.code?.tables ?? []).map((t) => ({ ...t, kind: 'table' })),
      ...R.comments.map((c) => ({ id: 'task:' + c.id, kind: 'task', name: c.text.split('\n')[0].slice(0, 90) })),
    ];
    const results = all.filter((x) => words.every((w) => `${x.name} ${x.at ?? ''} ${x.package ?? ''}`.toLowerCase().includes(w)));
    return { results: results.slice(0, 20), total: results.length, unknown: ['Files and code need the local service. This saved copy searches screens, journeys, packages and tasks.'] };
  }
  function openSearch(initial = '') {
    if (document.querySelector('dialog[open]')) return;
    const opener = document.activeElement;
    let stamp = 0, timer;
    const results = h('div', { class: 'search-results', id: 'search-results' });
    const status = h('p', { class: 'muted', role: 'status' });
    const scopes = [['', 'All apps'], ...(D.code?.targets ?? []).filter((t) => ['web', 'api'].includes(t.kind)).map((t) => [t.package, t.name])];
    const scope = h('select', { class: 'btn', 'aria-label': 'Search in', onchange: () => { S.scope = scope.value; run(); } }, scopes.map(([id, name]) => h('option', { value: id, selected: id === (S.scope ?? '') }, name)));
    const field = h('input', { type: 'search', 'aria-label': 'Search screens, files and requests', 'aria-controls': 'search-results', placeholder: 'Screen, file, route, table or task', value: initial, autocomplete: 'off', spellcheck: 'false', oninput: () => { clearTimeout(timer); timer = setTimeout(run, 120); },
      onkeydown: (e) => {
        if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); if (results.dataset.query === field.value) results.querySelector('button')?.click(); else run().then(() => results.querySelector('button')?.focus()); }
        if (e.key === 'ArrowDown') { e.preventDefault(); results.querySelector('button')?.focus(); }
      } });
    const dialog = h('dialog', { class: 'sheet search-sheet', 'aria-label': 'Search', onclose: () => { clearTimeout(timer); stamp = -1; dialog.remove(); if (opener?.isConnected) opener.focus({ preventScroll: true }); } },
      h('div', { class: 'search-head' }, h('label', { class: 'field-search' }, icon('search'), field), scopes.length > 2 ? scope : null, h('button', { class: 'btn icon ghost', 'aria-label': 'Close search', onclick: () => dialog.close() }, icon('close'))), status, results);
    const row = (item) => h('button', { class: 'result', onclick: () => { dialog.close(); openItem(item); }, onkeydown: (e) => {
      if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
      e.preventDefault();
      const list = [...results.querySelectorAll('button')];
      const next = list[list.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)];
      (next ?? field).focus();
    } }, h('strong', {}, item.name), h('span', { class: 'result-detail' }, [item.package, item.matched && `matched ${item.matched}`].filter(Boolean).join(' · ')), place(item.at));
    const groups = (list) => { const map = new Map(); for (const x of list) { const g = KIND_GROUP[x.kind] ?? 'Other'; map.set(g, [...(map.get(g) ?? []), x]); } return [...map].map(([name, items]) => h('section', {}, h('h3', {}, name), items.map(row))); };
    async function run() {
      const query = field.value.trim();
      const mine = ++stamp;
      results.dataset.query = field.value;
      if (!query) { const list = recent(); status.textContent = list.length ? 'Recently opened' : 'Type a name, route or path.'; results.replaceChildren(...groups(list)); return; }
      status.textContent = 'Searching…';
      let value;
      try { value = R.online && D.code && !D.code.sample ? await ask('find', { query, scope: S.scope, limit: 20 }) : offlineSearch(query); } catch (error) { value = { error: { message: error.message } }; }
      if (mine !== stamp) return;
      if (value.error) { status.textContent = value.error.message; results.replaceChildren(); return; }
      const guides = (value.guides ?? []).map((g) => ({ id: `doc:${g.path}${g.slug ? '#' + g.slug : ''}`, kind: 'guide', name: g.section ?? g.title, at: g.path }));
      status.textContent = value.results.length ? `${plural(value.total, 'match').replace('matchs', 'matches')}${value.total > value.results.length ? `, showing ${value.results.length}` : ''}` : S.scope ? 'Nothing in this app.' : `Nothing matches “${query}”.`;
      results.replaceChildren(...groups([...value.results, ...guides]),
        ...(value.elsewhere ? [h('button', { class: 'btn', onclick: () => { scope.value = ''; S.scope = ''; run(); field.focus(); } }, `Search all apps (${value.elsewhere})`)] : []),
        ...(value.results.length ? [] : (value.unknown ?? []).map((u) => h('p', { class: 'muted' }, u))));
    }
    document.body.append(dialog); dialog.showModal(); field.focus(); field.select(); run();
  }
  const searchButton = () => h('button', { class: 'btn search-open', 'data-focus': 'search', 'aria-label': 'Search screens, files and requests', title: 'Search (/)', onclick: () => openSearch() }, icon('search'), h('span', {}, 'Search'), h('kbd', { 'aria-hidden': 'true' }, '/'));

  // ---------- Home ----------
  const SAMPLE = {
    sample: true, snapshot: 'sample', scannedAt: new Date().toISOString(), complete: true, name: 'Sample shop', counts: { files: 31, parsed: 18, metadata: 13, skipped: 0, failed: 0, categories: { source: 18, config: 9, docs: 2, test: 1, migration: 1 }, unparsedLanguages: [] },
    targets: [['apps/store', '@shop/web', 'web', 'Vue', 'vue-router', 5173], ['apps/admin', '@ops/web', 'web', 'Vue', null, 5173], ['services/orders', '@shop/orders', 'api', 'Express', null, null], ['packages/ui', '@shop/ui', 'library', 'Vue', null, null]].map(([dir, name, kind, framework, router, port]) => ({ id: `target:${dir}#${kind}`, package: 'pkg:' + dir, name, dir, kind, framework, router, confidence: 'strong', addresses: port ? [{ url: `http://localhost:${port}`, basis: 'declared', conflict: true }] : [], evidence: [{ basis: 'declared', at: dir + '/package.json' }], contradictions: [], routes: 0 })),
    packages: [{ id: 'pkg:packages/ui', name: '@shop/ui', dir: 'packages/ui', ecosystem: 'node', membership: 'member', files: 6, uses: [], usedBy: [{ id: 'pkg:apps/store', name: '@shop/web', imports: true, at: 'apps/store/src/OrderDetail.vue:3' }, { id: 'pkg:apps/admin', name: '@ops/web', imports: true, at: 'apps/admin/src/main.ts:1' }] }],
    conflicts: [{ port: 5173, targets: [{ name: '@shop/web' }, { name: '@ops/web' }] }], endpoints: [{ id: 'x', name: 'GET /api/orders/:id', package: '@shop/orders', at: 'services/orders/src/server.ts:8' }], tables: [{ id: 'y', name: 'orders', at: 'services/orders/migrations/001_orders.sql:1' }], totals: { targets: 4, packages: 5, endpoints: 1, routes: 2, tables: 1, gaps: 1 }, diagnostics: [], workspaces: [],
  };
  function firstRun() {
    return [header('Home', D.project), workspacePage(h('section', { class: 'first-run' },
      h('div', { class: 'start-path', 'aria-hidden': 'true' }, icon('map'), icon('arrow'), icon('search'), icon('arrow'), icon('tasks')),
      h('h2', {}, 'See what’s in this project'),
      h('p', {}, 'Find the apps, services and shared packages in ', h('strong', {}, D.project), '. Follow a dependency to see which files and tests an edit could affect.'),
      h('p', { class: 'muted' }, 'Scanning stays on this computer. It reads files without running your project.'),
      scan.running ? scanStatus() : h('div', { class: 'actions' },
        R.online ? h('button', { class: 'btn primary', 'data-focus': 'scan', onclick: startScan }, 'Scan project') : null,
        h('button', { class: R.online ? 'btn' : 'btn primary', onclick: () => { D.code = SAMPLE; snapshot = 'sample'; navigate('map', { mapTab: 'code', node: null }); } }, 'Explore a sample')),
      scan.error ? h('p', { class: 'notice warn', role: 'alert' }, scan.error) : null,
      R.online ? null : h('p', { class: 'notice' }, 'This page cannot read your folders. In a terminal, open your project and run ', h('code', {}, 'clearview serve'), '.')))];
  }
  /** Work that needs a person, most urgent first. Each row says why it is here and has one action. */
  function workList() {
    const rows = [];
    for (const [i, f] of (M.flows ?? []).entries()) {
      const bad = f.steps.findIndex((s) => (s.checks ?? []).some((c) => c.outcome === 'failed'));
      if (bad < 0 && !f.error) continue;
      const step = f.steps[Math.max(0, bad)];
      const check = step?.checks?.find((c) => c.outcome === 'failed');
      const openStep = (step) => navigate('flows', { flow: i, step, flowTab: 'evidence', observation: null, element: null, request: 0 });
      rows.push({ key: 'flow-' + f.id, rank: f.mode === 'fixture' ? 1 : 0, name: f.name,
        why: check?.kind === 'state' && check.expected?.state ? `Expected “${check.expected.state}”. ${check.detail}` : check ? `${step.name}: ${check.detail}` : f.error,
        meta: [f.app, { fixture: 'sample data', imported: 'imported' }[f.mode] ?? 'live run', ago(f.capturedAt)], image: step?.file, action: 'Inspect step',
        steps: f.steps, failedAt: bad, openStep, open: () => openStep(Math.max(0, bad)) });
    }
    const expected = D.expected?.findings ?? {};
    // One row per screen: several symptoms of one broken page are one thing to look at. Console noise never leads.
    const perScreen = new Map();
    const quiet = (g) => (g.kind === 'console' ? 1 : 0);
    for (const g of [...(D.investigations ?? [])].sort((a, b) => (a.severity === 'error' ? 0 : 1) - (b.severity === 'error' ? 0 : 1) || quiet(a) - quiet(b))) {
      if (expected[g.id] && expected[g.id].snapshot === (D.code?.snapshot ?? null)) continue;
      const e = g.events.find((x) => x.screen);
      if (!e) continue;
      const s = cv.screens.find((x) => x.id === e.screen);
      if (!s) continue;
      const first = perScreen.get(s.id);
      if (first) { first.others++; continue; }
      const row = { others: 0, key: g.id, rank: g.severity === 'error' ? 1 : 3, name: s.name, why: `${title(g.kind)}: ${g.message}`, meta: [s.app, devName(e.device), g.affected > 1 ? `${g.affected} screens` : null, ago(g.lastSeen)], image: s.shots[e.device]?.file, route: s.pattern || s.path, action: 'Inspect finding', open: () => openScreen(s, { device: e.device, screenTab: 'checks' }) };
      perScreen.set(s.id, row); rows.push(row);
    }
    for (const row of perScreen.values()) if (row.others) row.meta.push(`${plural(row.others, 'other finding')} here`);
    for (const c of R.comments) if (stateOf(c) === 'review') rows.push({ key: c.id, rank: 2, name: c.text.split('\n')[0], why: 'A fix is ready for you to check.', meta: [cv.AGENT(c.owner)[0], ago(c.updatedAt)], image: c.attempts?.at(-1)?.candidate?.file ?? c.baseline?.file, action: 'Review the fix', open: () => openItem({ id: 'task:' + c.id, name: c.text.split('\n')[0] }, { push: false }) });
    return rows.sort((a, b) => a.rank - b.rank);
  }
  function viewHome() {
    const captured = cv.screens.filter((s) => Object.values(s.shots).some((x) => x.file));
    if (!captured.length && !(M.flows ?? []).length && !D.code) return firstRun();
    const rows = workList();
    const shown = S.showAllWork ? rows : rows.slice(0, 6);
    const selected = shown.find((r) => r.key === S.homeRow) ?? shown[0];
    const code = D.code;
    const checked = [captured.length && plural(captured.length, 'screen'), M.flows?.length && plural(M.flows.length, 'journey'), code && plural(code.totals.packages, 'package')].filter(Boolean);
    const kind = (r) => r.rank === 2 ? 'Review' : r.key.startsWith('flow-') ? 'Journey' : 'Screen';
    const list = h('section', { class: 'home-work', 'aria-label': 'What needs attention' },
      h('div', { class: 'section-head' }, h('h2', {}, rows.length ? 'Needs attention' : 'No open findings',
        rows.length ? h('span', { class: 'queue-count' }, rows.length) : null),
      rows.length > 6 ? h('button', { class: 'text-action', 'data-focus': 'queue-size', 'aria-expanded': String(!!S.showAllWork),
        onclick: () => go({ showAllWork: !S.showAllWork }) }, S.showAllWork ? 'Show fewer' : `View all ${rows.length}`) : null),
      rows.length ? h('ul', { class: 'work-rows' }, shown.map((r) => h('li', { class: r === selected ? 'selected' : '' },
        h('button', { class: 'work-row', 'data-focus': 'row-' + r.key, 'aria-pressed': String(r === selected), 'aria-controls': 'work-preview',
          onclick: () => {
            go({ homeRow: r.key });
            if (matchMedia('(max-width: 900px)').matches) document.getElementById('work-preview')?.scrollIntoView({ block: 'nearest' });
          } },
        h('span', { class: 'work-icon rank-' + r.rank }, icon(r.rank === 2 ? 'tasks' : r.rank === 3 ? 'alert' : 'health')),
        h('span', { class: 'work-copy' }, h('strong', {}, r.name), h('span', {}, r.why), h('small', {}, r.meta.filter(Boolean).join(' · '))),
        icon('right'))))) : h('p', {}, checked.length ? `Saved evidence for ${checked.join(', ')}. ` : '', captured.length ? 'Uncaptured screens have not been checked.' : 'No screen has been captured yet.'));
    if (selected?.steps?.length && shown.length <= 2) {
      const start = Math.max(0, selected.failedAt - 3);
      list.append(h('div', { class: 'queue-path' }, h('h3', {}, selected.steps.length > 4 ? 'Steps near the failure' : 'Journey steps'),
        h('ol', {}, selected.steps.slice(start, start + 4).map((step, i) => {
          const checks = step.checks ?? [];
          const status = checks.some((c) => c.outcome === 'failed') ? 'Failed' : !checks.length ? 'Recorded' : checks.every((c) => c.outcome === 'passed') ? 'Passed' : 'Unavailable';
          return h('li', {}, h('button', { onclick: () => selected.openStep(start + i) },
            h('span', {}, String(start + i + 1)), h('strong', {}, step.name), h('small', { class: status.toLowerCase() }, status)));
        }))));
    }
    const evidence = selected ? h('section', { id: 'work-preview', class: 'home-evidence', 'aria-label': `Evidence for ${selected.name}` },
      h('div', { class: 'preview-heading' }, icon(selected.rank === 2 ? 'tasks' : selected.route ? 'desktop' : 'flows'),
        h('strong', {}, selected.name), h('span', {}, selected.route || kind(selected))),
      h('div', { class: 'preview-stage' }, selected.image ? h('img', { src: selected.image, alt: `Saved screen for ${selected.name}`,
        onerror: (e) => e.currentTarget.replaceWith(h('p', {}, 'Saved image unavailable. Open the details to check the result.')) }) : h('p', {}, 'No saved image for this item.')),
      h('div', { class: 'home-evidence-foot' }, h('p', { 'aria-live': 'polite' }, selected.why), h('button', { class: 'btn primary', 'data-focus': 'home-action', onclick: selected.open }, selected.action, icon('arrow')))) : null;
    const reviewed = R.comments.filter((c) => stateOf(c) === 'review').length;
    const link = (id, heading, detail, options = {}) => h('button', { class: 'workflow-link', onclick: () => navigate(id, options) }, h('span', { class: 'workflow-icon' }, icon(id)), h('span', {}, h('strong', {}, heading), h('small', {}, detail)), icon('right'));
    const workflow = h('nav', { class: 'workflow-links', 'aria-label': 'Testing workflow' },
      link('library', 'Inspect a screen', plural(captured.length, 'captured screen'), { filter: 'all', q: '' }), link('flows', 'Follow a journey', plural(M.flows?.length ?? 0, 'recorded journey')), link('tasks', 'Review changes', `${reviewed} ready to check`));
    const continueList = recent().slice(0, 3);
    const latest = (screen) => Math.max(0, ...Object.values(screen.shots).map((shot) => Date.parse(shot.capturedAt) || 0));
    captured.sort((a, b) => latest(b) - latest(a));
    return [header('Home', D.project, captured.length ? h('button', { class: 'btn', onclick: () => navigate('library', { filter: 'all', q: '' }) }, 'Browse screens') : null),
      workspacePage(D.publicDemo ? h('p', { class: 'notice' }, 'Sample project · Explore a failed request or inspect a screen. Notes stay in this browser. ',
        h('a', { href: 'https://github.com/NoticedXAaryan/ClearView/releases/latest', rel: 'noreferrer' }, 'Get Clear View')) : null,
        h('div', { class: 'home-scope' },
        h('span', {}, icon('map'), code ? `${plural(code.totals.packages, 'package')} · ${plural(code.counts.files, 'file')}` : D.project), scanStatus()),
        captured.length || rows.length ? h('div', { class: 'home-triage' + (evidence ? '' : ' single') }, list, evidence) : null,
        workflow,
        continueList.length ? h('section', {}, h('h2', {}, 'Continue where you left off'), h('div', { class: 'recent' }, continueList.map((x) => h('button', { class: 'result', onclick: () => openItem(x) }, h('strong', {}, x.name), h('span', { class: 'result-detail' }, KIND_GROUP[x.kind] ?? ''), place(x.at))))) : null,
        code ? h('section', {}, h('div', { class: 'section-head' }, h('h2', {}, 'In this project'), h('button', { class: 'text-action', onclick: () => navigate('map', { mapTab: 'code', node: null }) }, 'Explore')), targetList(code, 5)) : h('section', {}, h('h2', {}, 'In this project'), h('p', {}, 'Scan the source to connect screens with files, packages and tests.')),
        captured.length ? h('section', {}, h('h2', {}, 'Recent screens'), h('div', { class: 'screen-grid' }, captured.slice(0, 3).map(cv.screenTile))) : null)];
  }

  // ---------- Explore ----------
  function targetList(code, limit = 12) {
    const list = code.targets.filter((t) => t.kind !== 'ignore');
    if (!list.length) return h('p', {}, `${plural(code.counts.files, 'file')} found. No app or published package was detected. You can still search every file.`);
    const size = Math.max(limit, S.more?.targets ?? 0);
    const rows = list.slice(0, size).map((t) => {
      const address = t.addresses[0];
      return h('li', {}, h('button', { class: 'entity', 'data-focus': t.id, 'aria-current': S.node === t.package ? 'true' : null, onclick: () => openItem({ id: t.package, name: t.name, kind: 'package', at: t.dir }) },
        h('strong', {}, t.name), h('span', { class: 'entity-kind' }, [KIND[t.kind], t.framework].filter(Boolean).join(' · ')), place(t.dir),
        h('span', { class: 'entity-note' }, address ? `${address.url.replace('http://', '')}${address.conflict ? ' also claimed by another app' : address.basis === 'default' ? ', framework default' : ''}` : t.kind === 'web' ? 'Address unknown' : '', t.confidence === 'weak' ? ' · check this detection' : '')));
    });
    return h('div', {}, h('ul', { class: 'entities' }, rows), list.length > size ? h('button', { class: 'btn sm', 'data-focus': 'more-targets', onclick: () => { S.more = { ...S.more, targets: size + 12 }; render(); } }, `Show ${Math.min(12, list.length - size)} more`) : null);
  }
  function account(code) {
    const c = code.counts;
    const parts = [['Read for structure', c.parsed], ['Listed only', c.metadata], ['Skipped', c.skipped], ['Failed', c.failed]];
    return h('section', { class: 'account' }, h('h3', {}, `${c.files.toLocaleString()} files`), h('dl', {}, parts.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, (v ?? 0).toLocaleString())))),
      h('p', { class: 'muted' }, [c.prunedFolders ? `${plural(c.prunedFolders, 'folder')} left out, such as dependencies and build output.` : null, c.unparsedLanguages?.length ? `Symbols are not read from ${c.unparsedLanguages.slice(0, 5).join(', ')} files.` : null, code.complete ? null : `This index is partial (${code.stopped}). Choose a smaller folder or scan again.`].filter(Boolean).join(' ')));
  }
  const TITLES = { targets: 'What it is', usedBy: 'Used by', direct: 'Directly affected', possible: 'Possibly affected', path: 'Code path', related: 'Reached from', reachedFrom: 'Reached from', uses: 'Uses', defines: 'Defines', tables: 'Tables', exports: 'Exports', dependencies: 'Dependencies', routes: 'Routes', endpoints: 'Endpoints', tests: 'Tests', definitions: 'Defined in', access: 'Possible access', deploys: 'Deployment files', checks: 'Checks to run', coverageMissing: 'Coverage missing', broad: 'Wider effect', screens: 'Screens' };
  function relationRow(x, owner) {
    if (typeof x === 'string') return h('li', {}, /\//.test(x) && !/\s/.test(x) ? h('button', { class: 'relation', onclick: () => openItem({ id: 'file:' + x, name: x, kind: 'source' }) }, place(x)) : x);
    if (x.command || x.tests) return h('li', { class: 'check-row' }, h('span', {}, x.app), x.command ? [h('code', {}, x.command), h('button', { class: 'btn sm', 'aria-label': `Copy ${x.command}`, onclick: () => copyText(x.command) }, 'Copy command')] : x.note, x.tests ? h('small', {}, x.tests.join(', ')) : null);
    const id = x.id ?? (x.path ? 'file:' + x.path : null);
    const detail = [x.because, owner !== 'path' && x.via ? VIA[x.via] : null, x.operation, x.range && `asks for ${x.range}`, x.installed && `installed ${x.installed}`, x.imports === false ? 'declared, not imported' : null, x.imported === false && x.range ? 'no import found' : null, x.scope && x.scope !== 'runtime' ? x.scope : null, x.why, owner === 'targets' && x.router ? `router: ${x.router}` : null, x.status && `answered ${x.status}`].filter(Boolean).join(' · ');
    const body = [h('strong', {}, owner === 'targets' ? [KIND[x.kind], x.framework].filter(Boolean).join(' · ') : x.name ?? x.route ?? x.path ?? x.at ?? x.id), detail ? h('span', { class: 'result-detail' }, detail) : null, place(x.at ?? (x.line ? `line ${x.line}` : null)), x.basis && x.basis !== 'static' ? basisTag(x.basis) : null, x.ambiguous ? h('span', { class: 'basis inferred' }, 'One of several') : null];
    return h('li', {}, id && owner !== 'targets' && owner !== 'dependencies' ? h('button', { class: 'relation', onclick: () => openItem({ id, name: x.name ?? x.route ?? x.path ?? id, kind: x.kind ?? 'source', at: x.at }) }, body) : h('div', { class: 'relation' }, body));
  }
  function section(key, list, owner = key) {
    const size = S.more?.[key] ?? 12;
    return h('section', { class: 'relations' }, h('h3', {}, TITLES[key] ?? key, h('span', {}, list.length)), h('ul', {}, list.slice(0, size).map((x) => relationRow(x, owner))),
      list.length > size ? h('button', { class: 'btn sm', onclick: () => { S.more = { ...S.more, [key]: size + 12 }; render(); } }, `Show ${Math.min(12, list.length - size)} more`) : null);
  }
  const unknowns = (list) => (list?.length ? h('section', { class: 'unknowns' }, h('h3', {}, 'Not known'), h('ul', {}, list.map((u) => h('li', {}, u)))) : null);
  function answerPanel(value, keys) {
    if (value.error) return h('div', {}, h('p', { class: 'notice warn' }, value.error.message), value.error.candidates?.length ? h('ul', { class: 'entities' }, value.error.candidates.map((x) => relationRow(x, 'candidates'))) : null);
    return [h('p', { class: 'answer' }, value.answer), value.freshness && value.freshness.state === 'provisional' ? h('p', { class: 'notice' }, 'Still reading recent changes. ', h('button', { class: 'text-action', onclick: () => render() }, 'Check again')) : null, keys.filter((k) => value[k]?.length).map((k) => section(k, value[k])), value.truncated ? h('p', { class: 'muted' }, 'More results were left out. Narrow the search to see them.') : null, unknowns(value.unknown)];
  }
  function detail(id) {
    const name = id.replace(/^\w+:/, '');
    const back = h('button', { class: 'btn sm detail-back', 'data-focus': 'detail-back', onclick: () => { if (history.length > 1) history.back(); else go({ node: null }); } }, icon('left'), 'Back');
    const local = D.code?.packages.find((p) => p.id === id);
    const what = S.nodeTab === 'impact' ? 'impact' : S.nodeTab === 'run' ? 'runbook' : 'explain';
    const target = D.code?.targets.find((t) => t.package === id);
    const runnable = target && ['web', 'api', 'worker', 'program'].includes(target.kind);
    const head = h('div', { class: 'detail-head' }, back, h('h2', { tabindex: '-1', title: name }, local?.name ?? middle(name.split('#').pop(), 60)), h('div', { class: 'actions' },
      h('button', { class: 'btn sm', onclick: () => copyText(location.href) }, icon('copy'), 'Copy link'), h('button', { class: 'btn sm', onclick: () => copyText(name.split('#')[0]) }, 'Copy location'),
      h('button', { class: 'btn sm', onclick: () => openComposer({ target: id }, null, { initialKind: 'fix' }) }, 'Create task')));
    if (!R.online || D.code?.sample) return h('article', { class: 'detail' }, head, local ? [h('p', { class: 'answer' }, `${local.name} has ${plural(local.files, 'file')} in ${local.dir}.`), local.usedBy.length ? section('usedBy', local.usedBy) : h('p', {}, 'No other package uses it.')] : null, D.code?.sample ? null : offlineNote('Connections between files'));
    const tabList = [['about', 'Connections'], ['impact', 'If I change this'], ...(runnable ? [['run', 'Get it running']] : [])];
    const tab = tabList.some(([t]) => t === S.nodeTab) ? S.nodeTab : 'about';
    return h('article', { class: 'detail' }, head, tabs('Detail', tabList, tab, 'detail-content', (nodeTab) => go({ nodeTab })),
      h('div', { id: 'detail-content', role: 'tabpanel', 'aria-labelledby': `detail-content-${tab}` }, what === 'runbook' && tab === 'run' ? runbookPanel(target) : later('Looking this up…', () => ask(what === 'impact' ? 'impact' : 'explain', { target: id, ...(what === 'impact' ? { wait: 2500 } : {}) }, { fresh: what === 'impact' }), (v) => [
        ...[answerPanel(v, what === 'impact' ? ['direct', 'possible', 'checks', 'coverageMissing', 'broad', 'routes', 'endpoints', 'screens'] : ['targets', 'path', 'access', 'definitions', 'usedBy', 'related', 'reachedFrom', 'tests', 'uses', 'defines', 'tables', 'exports', 'routes', 'endpoints', 'dependencies', 'deploys'])].flat(),
        target && what !== 'impact' ? correction(target) : null])));
  }
  function correction(target) {
    const kind = h('select', { class: 'btn', 'aria-label': 'Kind' }, Object.entries(KIND).map(([id, name]) => h('option', { value: id, selected: id === target.kind }, name)));
    const url = h('input', { type: 'url', placeholder: 'http://localhost:5173', 'aria-label': 'Address', value: target.addresses[0]?.url ?? '' });
    const status = h('p', { class: 'muted', role: 'status' });
    const save = async (body) => { try { await api('POST', 'api/project/correct', { id: target.id, ...body }); await startScan(); } catch (error) { status.textContent = error.message; } };
    return h('details', { class: 'correction' }, h('summary', {}, target.corrected ? 'You corrected this' : 'Is this wrong?'), h('p', {}, 'Your correction is kept when you scan again.'),
      h('div', { class: 'actions' }, h('label', {}, 'Kind ', kind), h('label', {}, 'Address ', url), h('button', { class: 'btn sm', onclick: () => save({ kind: kind.value, ...(url.value ? { url: url.value } : {}) }) }, 'Save correction'), target.corrected ? h('button', { class: 'btn sm ghost', onclick: () => save({ remove: true }) }, 'Remove correction') : null), status);
  }
  function runbookPanel(target) {
    const load = (check) => ask('runbook', { target: target.id, check }, { fresh: check });
    const box = h('div', {});
    const show = (v) => v.error ? h('p', { class: 'notice warn' }, v.error.message) : [h('p', { class: 'answer' }, v.next.action === 'fix' ? v.next.text : v.answer),
      v.next.command ? h('div', { class: 'cmd' }, h('code', {}, v.next.command), h('button', { class: 'btn sm', onclick: () => copyText(v.next.command) }, 'Copy command'), v.next.writes ? h('small', {}, 'This installs files.') : null) : v.start ? h('div', { class: 'cmd' }, h('code', {}, v.start.command), h('button', { class: 'btn sm', onclick: () => copyText(v.start.command) }, 'Copy command')) : null,
      h('ul', { class: 'runbook' }, v.items.map((i) => h('li', { class: i.status }, h('span', { class: 'run-state' }, { checked: 'Checked', declared: 'Declared', unavailable: 'Not available', unknown: 'Not checked' }[i.status]), h('div', {}, h('strong', {}, i.name), h('p', {}, i.detail), i.at ? place(i.at) : null)))),
      v.sampleData.available ? h('p', {}, `${v.sampleData.detail} `, h('code', {}, v.sampleData.command)) : null, h('p', { class: 'muted' }, `Still available: ${v.stillWorks.join(', ').toLowerCase()}.`), unknowns(v.unknown),
      h('button', { class: 'btn sm', onclick: () => box.replaceChildren(later('Checking local addresses…', () => load(true), show)) }, 'Check local addresses')];
    box.append(later('Reading this app’s setup…', () => load(false), show));
    return box;
  }
  function exploreCode() {
    const code = D.code;
    if (!code) return h('div', {}, scanStatus(), h('p', {}, 'Scan this project to see its apps, packages and connections.'), R.online ? null : offlineNote('Scanning'));
    const field = h('input', { type: 'search', placeholder: 'Find a file, symbol or package', 'aria-label': 'Find in this project', value: S.find ?? '', 'data-focus': 'explore-find', onkeydown: (e) => { if (e.key === 'Enter') openSearch(field.value); } });
    const left = h('div', { class: 'explore-list' }, h('div', { class: 'explore-find' }, h('label', { class: 'field-search' }, icon('search'), field), h('button', { class: 'btn', onclick: () => openSearch(field.value) }, 'Find')),
      code.sample ? h('p', { class: 'notice' }, 'Sample project. None of this comes from your folder. ', h('button', { class: 'text-action', onclick: () => { D.code = null; snapshot = null; navigate('overview'); } }, 'Leave the sample')) : null,
      code.conflicts.map((c) => h('p', { class: 'notice warn' }, `Port ${c.port} is claimed by ${c.targets.map((t) => t.name).join(' and ')}. Check which one is running.`)),
      h('h2', {}, `${plural(code.totals.targets, 'app or package').replace('packages', 'packages').replace('app or packages', 'apps and packages')}`), targetList(code), code.limited ? h('p', { class: 'muted' }, 'This list is shortened. Search finds everything.') : null,
      code.diagnostics.length ? h('details', { class: 'diagnostics' }, h('summary', {}, `${plural(code.diagnostics.length, 'problem')} while reading`), h('ul', {}, code.diagnostics.map((d) => h('li', {}, place(d.path), ' ', d.message)))) : null, account(code));
    const right = S.node ? detail(S.node) : h('div', { class: 'detail empty-detail' }, h('h2', {}, 'Choose something to see how it connects'), h('p', {}, 'Each answer shows where it was found and what is still unknown.'), D.health ? h('button', { class: 'btn', onclick: () => navigate('health') }, 'Open health report') : null);
    return h('div', {}, scanStatus(), h('div', { class: 'explore' + (S.node ? ' has-detail' : '') }, left, right));
  }

  // ---------- evidence path ----------
  const SEEN = { seen: 'Seen in this recording', ran: 'Ran, confirmed by trace', source: 'Found in source', likely: 'Not confirmed', unknown: 'Unknown' };
  function pathItem(x, active, onclick) {
    const linkState = x.seen ?? (x.known ? 'seen' : 'unknown');
    return h('li', { class: `link-${linkState}${active ? ' active' : ''}` }, h('span', { class: 'link-word' }, x.reason ? x.reason : SEEN[linkState]),
      h(onclick ? 'button' : 'div', { class: 'path-node', ...(onclick ? { onclick, 'aria-pressed': String(active) } : {}) }, h('small', {}, { screen: 'Screen', route: 'Page', action: 'Action', request: 'Request', endpoint: 'Handler', code: 'Code', data: 'Table' }[x.kind]), h('strong', {}, x.name, x.status ? ` · ${x.status}` : ''), place(x.at)));
  }
  function evidenceView(flow, step) {
    if (!R.online) return h('section', { class: 'card' }, h('h2', {}, 'Evidence'), offlineNote('Linking this step to source'));
    return later('Linking this step to source…', () => ask('step', { journey: flow.id, step: step.n }, { fresh: true }), (v) => {
      if (v.error) return h('section', { class: 'card' }, h('h2', {}, 'Evidence'), h('p', {}, v.error.message), v.error.code === 'no-index' ? h('button', { class: 'btn primary', onclick: startScan }, 'Scan project') : null);
      const chosen = v.requests[Math.min(S.request ?? 0, v.requests.length - 1)];
      const nodes = [...v.path, ...(chosen ? [chosen, ...chosen.chain] : [])];
      const e = v.explanation;
      return h('section', { class: 'card evidence' }, h('div', { class: `verdict ${e.outcome}` }, h('strong', {}, { passed: 'As expected', failed: 'Not as expected', unavailable: 'Evidence missing', unchecked: 'No expectation' }[e.outcome]), h('p', {}, e.text), e.next ? h('p', { class: 'muted' }, `Next: ${e.next}`) : null),
        v.requests.length > 1 ? h('div', { class: 'seg', role: 'group', 'aria-label': 'Request' }, v.requests.map((r, i) => h('button', { 'aria-pressed': String(r === chosen), 'data-focus': 'request-' + i, onclick: () => go({ request: i }) }, `${r.name} · ${r.status ?? r.outcome}`))) : null,
        h('ol', { class: 'evidence-path', 'aria-label': 'Evidence path' }, nodes.map((x) => pathItem(x, x === chosen, x.id ? () => openItem({ id: x.id, name: x.name, kind: x.kind === 'data' ? 'table' : 'symbol', at: x.at }) : null))),
        chosen?.candidates.length > 1 ? h('details', { open: true }, h('summary', {}, `${chosen.candidates.length} possible handlers`), h('ul', {}, chosen.candidates.map((c) => relationRow({ ...c, name: `${c.package}: ${c.name}`, kind: 'endpoint' }, 'candidates')))) : null,
        chosen ? backgroundWork(chosen) : h('p', { class: 'muted' }, 'No data request was recorded in this step.'));
    });
  }
  function backgroundWork(request) {
    const b = request.background;
    if (!b) return request.backgroundGap ? h('p', { class: 'notice' }, request.backgroundGap) : null;
    const total = b.elapsedMs || 1;
    return h('section', { class: 'background' }, h('h3', {}, 'What ran afterwards'), h('p', { class: 'muted' }, `${b.elapsedMs ?? 'Unknown'} ms from first start to last finish. Bars overlap where work ran in parallel.`),
      h('table', { class: 't spans' }, h('thead', {}, h('tr', {}, ['Operation', 'Result', 'Time'].map((x) => h('th', {}, x)), h('th', {}, h('span', { class: 'sr-only' }, 'Timeline')))), h('tbody', {}, b.spans.map((s) => h('tr', { class: s.outcome },
        h('td', {}, h('strong', {}, s.name), h('small', {}, [s.service, s.attempts > 1 ? `try ${s.attempt} of ${s.attempts}` : null, s.missingParent ? 'what started it was not recorded' : null].filter(Boolean).join(' · '))),
        h('td', {}, { ok: 'Finished', error: 'Failed', timeout: 'Timed out', cancelled: 'Cancelled', unknown: 'Not recorded' }[s.outcome]), h('td', {}, s.durationMs == null ? '—' : `${s.durationMs} ms`),
        h('td', { class: 'span-track' }, h('i', { 'aria-hidden': 'true', style: { left: `${(s.startMs / total) * 100}%`, width: `${Math.max(1.5, ((s.durationMs ?? 0) / total) * 100)}%` } })))))),
      b.missingParents ? h('p', { class: 'muted' }, 'An operation is missing from this trace. Record it in that service to close the gap.') : null);
  }

  // ---------- runs, outline ----------
  function runsPanel(flow) {
    const runs = (D.runs ?? []).filter((r) => r.subject === flow.id);
    const OUT = { passed: 'Passed', failed: 'Failed', error: 'Stopped early', unchecked: 'Not checked' };
    const outline = R.online ? later('Preparing the outline…', () => ask('workflow', { journey: flow.id }, { fresh: true }), (o) => {
      const text = h('input', { type: 'text', maxlength: 500, 'aria-label': 'Missing step', placeholder: 'Describe a step the recording misses' });
      const after = h('select', { class: 'btn', 'aria-label': 'After step' }, o.steps.map((s) => h('option', { value: s.n }, `After ${s.n}. ${s.name}`)));
      return [h('dl', { class: 'facts' }, [['Person', o.actor], ['Starts at', o.start ?? 'Not declared'], ['Finished when', o.done.join(', ') || 'Not declared']].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))),
        h('ol', { class: 'outline' }, o.steps.map((s) => h('li', {}, h('strong', {}, s.name), h('span', {}, s.explanation.text), o.notes.filter((n) => n.after === s.n).map((n) => h('p', { class: 'person-note' }, `Added by a person, not recorded: ${n.text}`))))),
        o.branches.length ? h('details', {}, h('summary', {}, `${plural(o.branches.length, 'other link')} on these pages`), h('ul', {}, o.branches.map((b) => h('li', {}, h('code', {}, b.path), ` from ${b.from.join(', ')}. Possible, not recorded.`)))) : null, unknowns(o.unknown),
        h('form', { class: 'actions', onsubmit: async (e) => { e.preventDefault(); try { await api('POST', 'api/project/note', { journey: flow.id, after: after.value, text: text.value }); render(); } catch (error) { toast(error.message); } } }, after, text, h('button', { class: 'btn sm' }, 'Add missing step')),
        h('button', { class: 'btn sm', onclick: () => copyText(o.markdown) }, 'Copy as Markdown')];
    }) : offlineNote('The outline');
    const failing = runs[0] && ['failed', 'error'].includes(runs[0].outcome);
    return h('div', { class: 'runs' }, h('section', { class: 'card' }, h('h2', {}, 'Steps in words'), outline), h('section', { class: 'card' }, h('h2', {}, 'Earlier runs'),
      runs.length ? h('ul', { class: 'list' }, runs.slice(0, 10).map((r) => h('li', {}, h('span', {}, new Date(r.at).toLocaleString()), h('span', { class: 'm' }, `${OUT[r.outcome]} · ${r.mode === 'fixture' ? 'sample data' : 'live'}${r.revision ? ` · ${r.revision}${r.dirty ? ' with edits' : ''}` : ''}`)))) : h('p', {}, 'Run this journey again to start its history.'),
      failing && R.online ? later('Comparing with the last working run…', () => ask('working', { journey: flow.id }, { fresh: true }), (v) => v.error ? h('p', {}, v.error.message) : [h('h3', {}, 'Since it last worked'), h('p', {}, v.answer), v.comparison?.first ? h('p', {}, `First difference: ${v.comparison.first.name}.`) : null, v.changed?.length ? [h('p', {}, v.note), h('ul', {}, v.changed.slice(0, 12).map((p) => relationRow(p)))] : null, v.contracts?.length ? h('ul', {}, v.contracts.slice(0, 8).map((c) => h('li', {}, `${c.change} ${c.name.replace(/^\w+:/, '')}`))) : null, unknowns(v.unknown)]) : null));
  }

  // ---------- states ----------
  const CELL = { never: 'Not captured', failed: 'Capture failed', unexpected: 'Expected state missing', issues: 'Has findings', outdated: 'Out of date', verified: 'As expected', captured: 'Captured' };
  let capturingState = null;
  function statesPanel() {
    const apps = (D.states ?? []).filter((a) => a.screens.length);
    if (!apps.length) return null;
    const selected = S.stateCell;
    return h('section', { class: 'card states' }, h('h2', {}, 'States and devices'), h('p', { class: 'muted' }, 'Sample data only. Choose a cell to see the saved screen or capture a missing one.'), apps.map((a) => a.screens.map((s) => {
      const key = (sc, d) => `${s.id}|${sc ?? ''}|${d}`;
      const cell = a.scenarios.flatMap((sc) => a.devices.map((d) => [sc, d])).find(([sc, d]) => key(sc.id, d) === selected);
      const open = cell && s.cells[`${cell[0].id ?? ''}|${cell[1]}`];
      return h('div', {}, h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': `States of ${s.name}` }, h('table', { class: 't' }, h('caption', {}, `${a.app} · ${s.name}`), h('thead', {}, h('tr', {}, h('th', {}, 'State'), a.devices.map((d) => h('th', {}, devName(d))))),
        h('tbody', {}, a.scenarios.map((sc) => h('tr', {}, h('th', { scope: 'row' }, sc.label), a.devices.map((d) => { const c = s.cells[`${sc.id ?? ''}|${d}`]; return h('td', {}, h('button', { class: `state-cell ${c.status}`, 'data-focus': key(sc.id, d), 'aria-pressed': String(selected === key(sc.id, d)), onclick: () => go({ stateCell: key(sc.id, d) }) }, CELL[c.status])); })))))),
      open ? h('div', { class: 'state-detail' }, h('h3', {}, `${cell[0].label} on ${devName(cell[1])}`), open.file ? h('img', { src: `${open.file}?t=${encodeURIComponent(open.at)}`, alt: `${s.name}, ${cell[0].label}, ${devName(cell[1])}` }) : null,
        open.issues?.length ? h('p', {}, open.issues.map(title).join(', ')) : null, open.unmatched?.length ? h('p', { class: 'notice warn' }, `Blocked because no sample response matches: ${open.unmatched.join(', ')}`) : null,
        h('div', { class: 'cmd' }, h('code', {}, open.recipe), h('button', { class: 'btn sm', onclick: () => copyText(open.recipe) }, 'Copy recipe')),
        R.online ? h('button', { class: 'btn', disabled: !!capturingState, 'data-focus': 'capture-state', onclick: async () => {
          capturingState = selected; render();
          try { const r = await api('POST', 'api/capture', { screen: s.id, device: cell[1], scenario: cell[0].id ?? undefined }); const shot = cell[0].id ? r.screen.states[cell[0].id][cell[1]] : r.screen.shots[cell[1]]; const bad = shot.issues.filter((i) => i.severity !== 'info' && !['request', 'console', 'slow'].includes(i.kind)); Object.assign(open, { status: !shot.file ? 'failed' : shot.expected?.outcome === 'failed' ? 'unexpected' : bad.length ? 'issues' : shot.expected ? 'verified' : 'captured', file: shot.file, at: shot.capturedAt, issues: bad.map((i) => i.kind), unmatched: shot.unmatched ?? [] }); } catch (error) { toast(error.message); }
          capturingState = null; render();
        } }, capturingState === selected ? 'Capturing…' : open.file ? 'Capture again' : 'Capture this state') : null) : null);
    })));
  }

  // ---------- compare ----------
  /** Why two captures are not like for like. An empty list means every condition that matters is the same. */
  function differences(a, b) {
    const list = [];
    const test = (key, text) => { if (a?.[key] != null && b?.[key] != null && JSON.stringify(a[key]) !== JSON.stringify(b[key])) list.push(text); else if ((a?.[key] == null) !== (b?.[key] == null) && ['route', 'viewport'].includes(key)) list.push(`${text} (not recorded for one of them)`); };
    test('route', 'different page'); test('viewport', 'different screen size'); test('scale', 'different pixel density'); test('auth', 'different sign-in'); test('mode', 'sample data against live data'); test('browser', 'different browser version'); test('checks', 'different check version');
    if ((a?.scenario ?? null) !== (b?.scenario ?? null)) list.push('different sample state');
    return list;
  }
  function comparer(before, after, name) {
    if (!before?.file || !after?.file) return null;
    const gaps = differences(before, after);
    const top = h('img', { src: after.file, alt: `${name}, after` });
    const overlay = h('div', { class: 'reveal-top' }, top);
    const range = h('input', { type: 'range', min: 0, max: 100, value: 50, 'aria-label': 'Reveal the later capture', oninput: () => { overlay.style.clipPath = `inset(0 0 0 ${100 - range.value}%)`; } });
    overlay.style.clipPath = 'inset(0 0 0 50%)';
    const result = h('div', { class: 'pixel-result', role: 'status' });
    let ignored = [];
    const draw = async () => {
      result.replaceChildren('Comparing pixels…');
      try {
        const load = (src) => new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(new Error('One image is unavailable.')); i.src = src; });
        const [x, y] = await Promise.all([load(before.file), load(after.file)]);
        const width = Math.min(x.naturalWidth, y.naturalWidth), height = Math.min(x.naturalHeight, y.naturalHeight);
        const read = (img) => { const c = document.createElement('canvas'); c.width = width; c.height = height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); return g.getImageData(0, 0, width, height); };
        const p = read(x), q = read(y);
        const canvas = h('canvas', { width, height, role: 'img', tabindex: '0' });
        const g = canvas.getContext('2d'), out = g.createImageData(width, height);
        let changed = 0, box = [width, height, 0, 0];
        for (let i = 0; i < p.data.length; i += 4) {
          const at = i / 4, px = at % width, py = Math.floor(at / width);
          const skip = ignored.some((r) => px / width >= r.x && px / width <= r.x + r.w && py / height >= r.y && py / height <= r.y + r.h);
          const d = skip ? 0 : Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]);
          const grey = 225 + (q.data[i] + q.data[i + 1] + q.data[i + 2]) / 26;
          if (d > 48) { changed++; box = [Math.min(box[0], px), Math.min(box[1], py), Math.max(box[2], px), Math.max(box[3], py)]; out.data.set([186, 40, 48, 255], i); } else out.data.set(skip ? [180, 190, 215, 255] : [grey, grey, grey, 255], i);
        }
        g.putImageData(out, 0, 0);
        const share = (changed / (width * height)) * 100;
        const sizes = x.naturalHeight !== y.naturalHeight || x.naturalWidth !== y.naturalWidth;
        const text = changed ? `${share < 0.1 ? 'Less than 0.1' : share.toFixed(1)}% of pixels differ.` : 'No pixel differences outside ignored areas.';
        canvas.setAttribute('aria-label', text);
        let start = null;
        const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
        canvas.addEventListener('pointerdown', (e) => { start = pos(e); });
        canvas.addEventListener('pointerup', (e) => { if (!start) return; const n = pos(e); const r = { x: Math.min(start.x, n.x), y: Math.min(start.y, n.y), w: Math.abs(n.x - start.x), h: Math.abs(n.y - start.y) }; start = null; if (r.w > 0.01 && r.h > 0.005) { ignored.push(r); draw(); } });
        result.replaceChildren(h('p', {}, text, sizes ? ' The page height changed, so only the shared area was compared.' : '', ' A difference is not a fault by itself.'), changed ? h('button', { class: 'btn sm', onclick: () => { ignored.push({ x: box[0] / width, y: box[1] / height, w: (box[2] - box[0]) / width, h: (box[3] - box[1]) / height }); draw(); } }, 'Ignore the changed area') : '',
          ignored.length ? h('button', { class: 'btn sm', onclick: () => { ignored = []; draw(); } }, `Include ${plural(ignored.length, 'ignored area')} again`) : '', h('p', { class: 'muted' }, 'Drag over the image to ignore an area. Ignored areas are blue.'), canvas);
      } catch (error) { result.replaceChildren(h('p', { class: 'notice' }, location.protocol === 'file:' ? 'Pixel comparison needs clearview serve. The images are still shown above.' : error.message)); }
    };
    const scrollers = [before, after].map((shot, i) => h('div', { class: 'sync-pane', tabindex: '0', role: 'region', 'aria-label': i ? 'After' : 'Before' }, h('img', { src: shot.file, alt: `${name}, ${i ? 'after' : 'before'}` })));
    let syncing = false;
    scrollers.forEach((pane, i) => pane.addEventListener('scroll', () => { if (syncing) return; syncing = true; const other = scrollers[1 - i]; other.scrollTop = pane.scrollTop; other.scrollLeft = pane.scrollLeft; requestAnimationFrame(() => { syncing = false; }); }));
    return h('div', { class: 'comparer' }, gaps.length ? h('p', { class: 'notice warn' }, `Not like for like: ${gaps.join(', ')}. Use this to explore, not to confirm a fix.`) : h('p', { class: 'notice' }, 'Same page, size and data source.'),
      h('div', { class: 'sync' }, scrollers), h('details', {}, h('summary', {}, 'Slide between them'), range, h('div', { class: 'reveal' }, h('img', { src: before.file, alt: `${name}, before` }), overlay)), h('details', { ontoggle: (e) => { if (e.currentTarget.open && !result.childNodes.length) draw(); } }, h('summary', {}, 'Show changed pixels'), result));
  }
  const lostNotice = (lost) => (lost?.length ? h('div', { class: 'notice warn', role: 'note' }, h('strong', {}, 'No longer visible after the fix'), h('ul', {}, lost.map((x) => h('li', {}, `${x.type}: ${x.name}`))), 'Check that nobody needs these before you accept.') : null);

  // ---------- grouped findings ----------
  function findingsPanel() {
    const groups = D.investigations ?? [];
    if (!groups.length) return null;
    const marked = D.expected?.findings ?? {};
    const current = D.code?.snapshot ?? null;
    const [open, set] = [groups.filter((g) => !marked[g.id] || marked[g.id].snapshot !== current), groups.filter((g) => marked[g.id] && marked[g.id].snapshot === current)];
    const card = (g) => {
      const e = g.events[0];
      const s = cv.screens.find((x) => x.id === e.screen);
      const old = marked[g.id];
      const reason = h('input', { type: 'text', maxlength: 500, 'aria-label': 'Why is this expected?', placeholder: 'Why is this expected?' });
      const status = h('p', { class: 'muted', role: 'status' });
      const mark = async (body) => { try { D.expected = await api('POST', 'api/findings/expected', { id: g.id, by: R.author || null, ...body }); render(); } catch (error) { status.textContent = error.message; } };
      return h('li', { class: 'finding' }, h('div', { class: 'finding-head' }, h('span', { class: `tag ${g.severity === 'error' ? 'bad' : 'warn'}` }, title(g.kind)), h('strong', {}, g.message)), h('p', {}, D.explain?.[g.kind]?.plain ?? ''),
        h('p', { class: 'muted' }, [g.app, plural(g.affected, 'place'), e.device && devName(e.device), e.mode === 'fixture' ? 'sample data' : 'live', `last seen ${ago(g.lastSeen)}`].filter(Boolean).join(' · ')), old && old.snapshot !== current ? h('p', { class: 'notice' }, `Marked as expected before the code changed: ${old.reason}. Check it again.`) : null,
        h('div', { class: 'actions' }, s ? h('button', { class: 'btn sm', onclick: () => openScreen(s, { device: e.device, screenTab: 'checks' }) }, 'Open screen') : e.flow ? h('button', { class: 'btn sm', onclick: () => openItem({ id: `step:${e.flow}#${e.step}`, name: e.flowName }) }, 'Open step') : null, g.next.find && R.online ? h('button', { class: 'btn sm', onclick: () => openSearch(g.next.find) }, 'Find the handler') : null),
        h('details', {}, h('summary', {}, `${plural(g.occurrences, 'recorded event')}`), h('p', {}, g.next.text), h('ul', {}, g.events.slice(0, 12).map((x) => h('li', {}, `${title(x.kind)} on ${x.screenName ?? `${x.flowName}, ${x.stepName}`}${x.together ? ', seen together with the request' : ''}. ${x.message}`))), R.online ? h('div', { class: 'actions' }, reason, h('button', { class: 'btn sm', onclick: () => mark({ reason: reason.value }) }, 'Mark as expected')) : null, old ? h('button', { class: 'btn sm ghost', onclick: () => mark({ remove: true }) }, 'Clear this decision') : null, status));
    };
    return h('section', { class: 'card' }, h('h2', {}, 'What to look at'), h('p', { class: 'sub' }, 'Repeated findings are grouped within each app. Every event stays available.'), open.length ? h('ul', { class: 'finding-list' }, open.slice(0, S.more?.findings ?? 12).map(card)) : h('p', {}, 'Everything found was marked as expected.'),
      open.length > (S.more?.findings ?? 12) ? h('button', { class: 'btn sm', onclick: () => { S.more = { ...S.more, findings: (S.more?.findings ?? 12) + 12 }; render(); } }, 'Show 12 more') : null, set.length ? h('details', {}, h('summary', {}, `${plural(set.length, 'finding')} marked as expected`), h('ul', { class: 'finding-list' }, set.map(card))) : null,
      h('p', { class: 'muted' }, 'Automated checks cover part of accessibility. Keyboard use, reading order and meaning need a person.'));
  }

  // ---------- Documents ----------
  const TOPIC = { running: 'Get running', features: 'How this works', failures: 'Common failures', changes: 'What changed' };
  function inline(nodes) {
    return (nodes ?? []).map((n) => {
      if (n.t === 'text') return n.v;
      if (n.t === 'code') return h('code', {}, n.v);
      if (n.t === 'strong' || n.t === 'em') return h(n.t, {}, inline(n.c));
      if (n.t === 'image') return h('span', { class: 'muted' }, `Image: ${n.v}`);
      if (n.kind === 'external') return h('a', { href: n.href, target: '_blank', rel: 'noreferrer noopener' }, inline(n.c));
      if (n.kind === 'doc') return h('a', { href: '#docs|' + encodeURIComponent(n.doc) + (n.anchor ? '|' + encodeURIComponent(n.anchor) : ''), onclick: (e) => { e.preventDefault(); navigate('docs', { doc: n.doc, docSection: n.anchor ?? null }); } }, inline(n.c));
      if (n.kind === 'file') return h('button', { class: 'text-action', onclick: () => openItem({ id: 'file:' + n.path, name: n.path, kind: 'source' }) }, inline(n.c));
      return h('span', { title: n.kind === 'missing' ? 'This link no longer works' : 'This link is not available here' }, inline(n.c));
    });
  }
  function block(b) {
    const at = { id: b.slug ? 'doc-' + b.slug : null };
    if (b.t === 'heading') return h('h' + Math.min(6, b.level + 1), { ...at, tabindex: '-1' }, inline(b.c));
    if (b.t === 'code') return h('div', { class: 'doc-code' }, h('pre', { tabindex: '0' }, h('code', {}, b.v)), h('button', { class: 'btn sm', onclick: () => copyText(b.v) }, 'Copy'));
    if (b.t === 'list') return h(b.ordered ? 'ol' : 'ul', {}, b.items.map((i) => h('li', { style: i.depth ? { marginLeft: `${i.depth * 20}px` } : null }, inline(i.c))));
    if (b.t === 'table') return h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Table' }, h('table', { class: 't' }, h('thead', {}, h('tr', {}, b.head.map((c) => h('th', {}, inline(c))))), h('tbody', {}, b.rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, inline(c))))))));
    if (b.t === 'quote') return h('blockquote', {}, inline(b.c));
    return b.t === 'rule' ? h('hr') : h('p', {}, inline(b.c));
  }
  function viewDocs() {
    const bar = header('Documents', D.project);
    if (!R.online) return [bar, workspacePage(offlineNote('Reading guides'))];
    if (!D.code) return [bar, workspacePage(h('p', {}, 'Scan this project to list its guides.'), scanStatus())];
    const list = later('Listing guides…', () => ask('docs'), (v) => {
      if (v.error) return h('p', {}, v.error.message);
      if (!v.docs.length) return h('p', {}, 'No guides were found. Add a README or a docs folder, then scan again.');
      return [Object.entries(TOPIC).map(([id, name]) => { const docs = v.docs.filter((d) => d.topic === id); return docs.length ? h('section', {}, h('h2', {}, name), h('ul', { class: 'doc-list' }, docs.map((d) => h('li', {}, h('button', { class: 'entity', 'aria-current': d.path === S.doc ? 'true' : null, 'data-focus': 'doc-' + d.path, onclick: () => navigate('docs', { doc: d.path, docSection: null }) }, h('strong', {}, d.title), place(d.path), d.warnings.length ? h('span', { class: 'tag warn' }, plural(d.warnings.length, 'stale reference')) : null))))) : null; }), h('p', { class: 'muted' }, `Checked against the index from ${ago(v.scannedAt)}. Private, hidden and ignored files are not listed.`)];
    });
    const page = !S.doc ? h('div', { class: 'detail empty-detail' }, h('h2', {}, 'Choose a guide'), h('p', {}, 'Links and file names are checked against the current source.')) : later('Opening the guide…', async () => { const [doc, all] = await Promise.all([ask('docs', { path: S.doc, patch: true }), ask('docs')]); return { doc, info: all.docs?.find((d) => d.path === S.doc) }; }, ({ doc, info }) => {
      if (doc.error) return [h('h2', {}, 'This guide is not available'), h('p', {}, S.doc), doc.error.replacements?.length ? [h('p', {}, 'It may have moved:'), h('ul', {}, doc.error.replacements.map((p) => h('li', {}, h('button', { class: 'text-action', onclick: () => navigate('docs', { doc: p }) }, p))))] : null];
      const body = h('article', { class: 'doc' }, h('p', { class: 'muted' }, place(doc.path)), info?.warnings.length ? h('section', { class: 'notice warn' }, h('strong', {}, 'This page may be out of date'), h('ul', {}, info.warnings.map((w) => h('li', {}, `Line ${w.line}: ${w.message}${w.replacement ? ` It may now be ${w.replacement}.` : ''}`))), doc.patch ? h('button', { class: 'btn sm', onclick: () => copyText(doc.patch) }, 'Copy a suggested edit') : null) : null, doc.blocks.map(block));
      if (S.docSection) requestAnimationFrame(() => { const n = document.getElementById('doc-' + S.docSection); n?.scrollIntoView({ block: 'start' }); n?.focus({ preventScroll: true }); });
      return body;
    });
    return [bar, workspacePage(h('div', { class: 'explore' + (S.doc ? ' has-detail' : '') }, h('div', { class: 'explore-list' }, list), h('div', { class: 'detail doc-detail' }, S.doc ? h('button', { class: 'btn sm detail-back', onclick: () => go({ view: 'docs', doc: null }) }, icon('left'), 'All guides') : null, page)))];
  }

  function testsPanel() {
    if (!R.online || !D.code) return null;
    return later('Reading imported test results…', () => ask('tests', {}, { fresh: true }), (v) => v.error || (!v.tests.length && !v.contracts?.length) ? null : h('section', { class: 'card' }, h('h2', {}, 'Imported test results'), h('p', { class: 'sub' }, `${v.totals.failed} failed, ${v.totals.skipped} skipped, ${v.totals.passed} passed, ${v.totals.outdatedPasses} passed before the code changed. These were imported, not run now.`),
      h('ul', { class: 'list' }, v.tests.filter((t) => t.outcome !== 'passed').slice(0, 20).map((t) => h('li', {}, h('span', {}, h('strong', {}, t.name), ' ', place(t.file), t.message ? h('small', {}, ' ' + t.message) : null), h('span', { class: 'm' }, t.outcome === 'failed' ? 'Failed' : 'Skipped'), t.rerun ? h('button', { class: 'btn sm', onclick: () => copyText(t.rerun) }, 'Copy rerun command') : null))),
      v.contracts?.length ? h('ul', { class: 'list' }, v.contracts.slice(0, 10).map((c) => h('li', {}, `${c.operation}: ${c.field} expected ${c.expected}, observed ${c.observed}`))) : null));
  }
  return { viewHome, viewDocs, exploreCode, evidenceView, runsPanel, statesPanel, comparer, lostNotice, findingsPanel, testsPanel, searchButton, openSearch, openItem, scanStatus, differences };
};
