// Runs inside the observed page. It watches and reports; it never clicks, types, patches or changes anything.
// This whole function is serialised into the page, so it may not use anything from outside its own body.
// Values typed into fields, keystrokes, raw HTML and covered text are never read into a report.

export function pageObserver(o) {
  // A new window starts blank and may keep its window object, so wait for the real page.
  if (location.href === 'about:blank') {
    if (window.top !== window) return;
    let tries = 0;
    const wait = setInterval(() => { if (location.href !== 'about:blank') { clearInterval(wait); pageObserver(o); } else if (++tries > 1000) clearInterval(wait); }, 10);
    return;
  }
  if (window.__cv || !o.origins.includes(location.origin)) return;
  const emit = (message) => { try { window.__cvEmit(JSON.stringify({ ...message, document: doc })); } catch { /* the runner has gone */ } };
  // Local DOM counters restart on every navigation and inside each iframe.
  // This prefix is only for instances and actions, never for cross-run keys.
  const doc = crypto.getRandomValues(new Uint32Array(2)).join('_');
  const uids = new WeakMap();
  let nextUid = 1, sequence = 0, lastSignature = null, lastMarkers = null, timer = 0, cost = 1, pending = null;
  let clean = false; // nothing has changed since the page was last read
  let acting = null, lastAction = null, actionId = 0, sent = 0, omitted = 0;
  const uid = (el) => { if (!uids.has(el)) uids.set(el, `${doc}:${nextUid++}`); return uids.get(el); };
  const parentOf = (el) => el.parentElement ?? (el.getRootNode()?.host ?? null);
  const closest = (el, selector) => { for (let n = el; n; n = n.getRootNode()?.host ?? null) { const hit = n.closest?.(selector); if (hit) return hit; } return null; };
  const matches = (el, list) => list.some((s) => { try { return !!closest(el, s); } catch { return true; } });
  const shown = (el) => (el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
  const flag = (el, name) => { const v = el.getAttribute('aria-' + name); return v == null ? undefined : v === 'true' ? true : v === 'mixed' ? 'mixed' : false; };

  const TAG_ROLE = { BUTTON: 'button', SELECT: 'combobox', TEXTAREA: 'textbox', SUMMARY: 'button', H1: 'heading', H2: 'heading', H3: 'heading', H4: 'heading', H5: 'heading', H6: 'heading', IMG: 'img', VIDEO: 'video', AUDIO: 'audio', CANVAS: 'canvas', PROGRESS: 'progressbar', METER: 'meter', OUTPUT: 'status', DIALOG: 'dialog', MAIN: 'main', NAV: 'navigation', ASIDE: 'complementary', TH: 'columnheader', TABLE: 'table', OPTION: 'option', IFRAME: 'frame', EMBED: 'embedded', OBJECT: 'embedded', LABEL: 'label' };
  const INPUT_ROLE = { checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton', search: 'searchbox', button: 'button', submit: 'button', reset: 'button', image: 'button', file: 'file', color: 'color' };
  const INTERACTIVE = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'slider', 'spinbutton', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'file', 'color', 'custom']);
  const CONTENT = new Set(['heading', 'img', 'video', 'audio', 'canvas', 'progressbar', 'meter', 'status', 'alert', 'log', 'timer', 'dialog', 'alertdialog', 'main', 'navigation', 'complementary', 'region', 'form', 'tabpanel', 'columnheader', 'table', 'frame', 'embedded', 'item', 'graphic', 'label']);
  const REGION = new Set(['main', 'navigation', 'complementary', 'region', 'form', 'dialog', 'alertdialog', 'tabpanel']);
  function roleOf(el) {
    // Most of a page is plain text wrappers with no attributes. Answer those without asking the browser more.
    if (!el.hasAttributes()) { const t = el.tagName.toUpperCase(); if (!/^(INPUT|A|FORM|SVG|SECTION)$/.test(t)) return TAG_ROLE[t] ?? null; }
    const given = el.getAttribute('role')?.trim().split(/\s+/)[0];
    if (given && given !== 'presentation' && given !== 'none') return given;
    const tag = el.tagName.toUpperCase();
    if (tag === 'INPUT') return el.type === 'hidden' ? null : INPUT_ROLE[el.type] ?? 'textbox';
    if (tag === 'A') return el.hasAttribute('href') ? 'link' : null;
    if (tag === 'SVG') return 'graphic';
    if (tag === 'FORM') return el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') || el.hasAttribute('name') ? 'form' : null;
    if (TAG_ROLE[tag]) return TAG_ROLE[tag];
    if (el.hasAttribute('data-cv-region') || (tag === 'SECTION' && (el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby')))) return 'region';
    if (el.hasAttribute('contenteditable') && el.isContentEditable && !el.parentElement?.isContentEditable) return 'textbox';
    if (o.itemKeys.some((k) => el.hasAttribute(k))) return 'item';
    if (el.hasAttribute('aria-live')) return el.getAttribute('aria-live') === 'assertive' ? 'alert' : 'status';
    if (el.hasAttribute('onclick') || ((el.hasAttribute('tabindex') || tag === 'AREA') && el.tabIndex >= 0)) return 'custom';
    return null;
  }
  const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  /** Visible text without field values or covered regions. */
  function textOf(el) {
    if (!el || matches(el, o.masks)) return '';
    if (el.childElementCount === 0) return squash(el.textContent);
    let out = '';
    const walk = (n, depth) => { for (const c of n.childNodes) { if (out.length > 200 || depth > 12) return; if (c.nodeType === 3) out += c.data; else if (c.nodeType === 1 && !/^(SCRIPT|STYLE|TEXTAREA|SELECT|INPUT|TEMPLATE)$/.test(c.tagName) && !matches(c, o.masks) && c.getAttribute('aria-hidden') !== 'true') { out += ' '; walk(c, depth + 1); } } };
    walk(el, 0);
    return squash(out);
  }
  function nameOf(el, role) {
    const ids = el.getAttribute('aria-labelledby');
    if (ids) { const t = squash(ids.split(/\s+/).map((id) => { const n = el.getRootNode().getElementById?.(id); return n && !matches(n, o.masks) ? textOf(n) : ''; }).join(' ')); if (t) return [t, 'label']; }
    const aria = squash(el.getAttribute('aria-label'));
    if (aria) return [aria, 'label'];
    if (el.labels?.length) { const t = squash([...el.labels].filter((l) => !matches(l, o.masks)).map(textOf).join(' ')); if (t) return [t, 'label']; }
    if (el.tagName === 'INPUT' && ['submit', 'button', 'reset'].includes(el.type)) return [squash(el.value) || el.type, 'text'];
    if (el.tagName === 'IMG') return [squash(el.getAttribute('alt')), 'alt'];
    if (el.tagName.toUpperCase() === 'SVG') return [textOf(el.querySelector('title')), 'title'];
    if (['textbox', 'searchbox', 'combobox', 'spinbutton', 'slider', 'file', 'color'].includes(role)) return [squash(el.getAttribute('placeholder') || el.getAttribute('title')), 'hint'];
    if (REGION.has(role) || ['table', 'item', 'canvas', 'video', 'audio', 'frame', 'embedded'].includes(role)) return [squash(el.getAttribute('title')) || (role === 'dialog' || role === 'alertdialog' ? textOf(el.querySelector('h1,h2,h3,h4,[role=heading]') ?? document.createElement('i')) : ''), 'title'];
    return [textOf(el) || squash(el.getAttribute('title')), 'text'];
  }
  const generated = (id) => !/^[a-z][a-z_-]{2,48}$/i.test(id);
  function keyOf(el) { for (const a of o.keys) { const v = el.getAttribute(a); if (v) return [v.slice(0, 80), a]; } return el.id && !generated(el.id) ? [el.id, 'id'] : null; }
  /** A development build can say which file an element came from. Absent in production builds. */
  function sourceOf(el) {
    const given = el.getAttribute('data-cv-source');
    if (given) return { at: given.slice(0, 200), by: 'attribute' };
    // Vue keeps its link to the component out of enumeration.
    const vue = el.__vueParentComponent?.type;
    if (vue) return { at: vue.__file, by: 'vue', component: String(vue.__name || vue.name || '').slice(0, 80) || undefined };
    for (const k in el) {
      if (k.startsWith('__reactFiber$')) { for (let f = el[k], n = 0; f && n < 12; f = f.return, n++) { const s = f._debugSource; const type = typeof f.type === 'function' ? f.type.displayName || f.type.name : null; if (s?.fileName) return { at: `${s.fileName}:${s.lineNumber}`, by: 'react', component: type }; if (type) return { by: 'react', component: String(type).slice(0, 80) }; } return null; }
      if (k === '__svelte_meta') { const l = el[k]?.loc; return l?.file ? { at: `${l.file}:${l.line}`, by: 'svelte' } : null; }
    }
    return null;
  }
  const digits = (s) => s.toLowerCase().replace(/\d+([.,:]\d+)*/g, '#').slice(0, 60);
  const address = () => {
    const kept = [...new URLSearchParams(location.search)].filter(([k]) => !/^(utm_|gclid|fbclid|msclkid|_ga|_$|t$|ts$|cb$|cache)/i.test(k)).sort().map(([k, v]) => `${k}=${/(token|code|key|secret|session|sid|auth|sig|pass|email|phone|state|nonce|ticket|jwt|otp|pin)/i.test(k) || v.length > 40 ? ':value' : v}`).join('&');
    return location.pathname + (kept ? '?' + kept : '') + (/^#[a-z0-9/_.:-]{1,60}$/i.test(location.hash) ? location.hash : '');
  };

  /** Walk the page once. `full` adds geometry; the light form is used to notice changes. */
  function read(full) {
    const began = performance.now();
    const elements = [], boundaries = [], regions = {}, markers = [], notes = [], dialogs = [];
    const counts = { visited: 0, plain: 0, hidden: 0, covered: 0, ignored: 0, capped: false };
    const token = (region, value) => { (regions[region] ??= new Set()).add(value); };
    const stack = [];
    const masked = (el) => o.masks.some((s) => { try { return el.matches(s); } catch { return true; } });
    const enter = (root, ctx) => { const list = [...root.children], many = list.length > 2; for (let i = list.length - 1; i >= 0; i--) stack.push([list[i], ctx, many]); };
    enter(document.documentElement.ownerDocument.body ?? document.documentElement, { parent: null, region: 'page', item: null, row: false, control: null, shadow: 0, covered: o.masks.length > 0 && matches(document.body ?? document.documentElement, o.masks) });
    while (stack.length) {
      const [el, ctx, many] = stack.pop();
      if (++counts.visited > o.maxNodes) { counts.capped = true; break; }
      const tag = el.tagName.toUpperCase();
      if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|LINK|META|X-PW-GLASS|X-PW-HIGHLIGHT)$/.test(tag)) continue;
      if (o.ignore.length && matches(el, o.ignore) && !(o.include.length && el.querySelector(o.include.join(',')))) { counts.ignored++; continue; }
      const marker = el.getAttribute('data-cv-state'), note = el.getAttribute('data-cv-note');
      const visible = shown(el);
      if (!visible && !el.matches('[role=dialog],dialog')) {
        // A hidden control can matter (a disabled step, a closed menu), so count it without reading its text.
        if (INTERACTIVE.has(roleOf(el))) counts.hidden++;
        if (getComputedStyle(el).display === 'none') continue;
      }
      let role = roleOf(el);
      if (role === 'graphic' && !ctx.control && !el.hasAttribute('aria-label') && !el.querySelector('title')) role = null;
      if ((role === 'dialog' || role === 'alertdialog') && !visible) continue;
      const covered = ctx.covered || (o.masks.length > 0 && masked(el));
      const next = covered === ctx.covered ? { ...ctx } : { ...ctx, covered };
      const itemAttr = o.itemKeys.find((k) => el.hasAttribute(k));
      if (itemAttr && !covered) next.item = el.getAttribute(itemAttr).slice(0, 80);
      if (!ctx.row && many && /^(LI|TR|ARTICLE|OPTION)$/.test(tag)) next.row = true;
      if (itemAttr) next.row = true;
      let index = ctx.parent;
      if (role && (INTERACTIVE.has(role) || CONTENT.has(role)) && visible) {
        const [name, from] = covered ? ['', 'covered'] : nameOf(el, role);
        const key = covered ? null : keyOf(el); // a key can hold a name too, so a covered one stays in the page
        if (covered) counts.covered++;
        const f = {
          disabled: el.matches?.(':disabled') || flag(el, 'disabled') || undefined, checked: typeof el.checked === 'boolean' && /^(checkbox|radio)$/.test(el.type) ? el.checked : flag(el, 'checked'),
          expanded: tag === 'DETAILS' ? el.open : tag === 'SUMMARY' ? el.parentElement?.open : flag(el, 'expanded'), selected: flag(el, 'selected') ?? (el.getAttribute('aria-current') && el.getAttribute('aria-current') !== 'false' ? true : undefined), pressed: flag(el, 'pressed'),
          invalid: flag(el, 'invalid') || undefined, busy: flag(el, 'busy') || undefined, required: el.required || flag(el, 'required') || undefined, readonly: el.readOnly || undefined,
        };
        for (const k in f) if (f[k] === undefined) delete f[k];
        if (REGION.has(role)) {
          const own = (covered ? 'covered' : el.getAttribute('data-cv-region')) || key?.[0] || (role === 'region' || role === 'form' || role.includes('dialog') ? digits(name) : '') || role;
          next.region = role.includes('dialog') ? `dialog:${own}` : own;
          if (role.includes('dialog')) dialogs.push({ region: next.region, name });
        }
        const trackName = INTERACTIVE.has(role) || ['heading', 'status', 'alert', 'dialog', 'alertdialog', 'img'].includes(role);
        const progress = role === 'progressbar' || role === 'meter' ? (Number(el.getAttribute('aria-valuenow') ?? el.value) >= Number(el.getAttribute('aria-valuemax') ?? el.max ?? 100) ? 'complete' : 'running') : '';
        if (role !== 'graphic' && role !== 'item' && role !== 'label' && role !== 'timer') token(next.region, [role, key ? '@' + key[0] : ctx.row || next.row ? 'row' : digits(name), progress, ...['disabled', 'checked', 'expanded', 'selected', 'pressed', 'invalid'].map((k) => (f[k] === undefined || (k === 'disabled' && !f[k]) ? '' : `${k}:${f[k]}`)), trackName && key ? digits(name) : ''].join('|'));
        if (full) {
          const r = el.getBoundingClientRect();
          const inside = r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
          if (document.activeElement === el || el.getRootNode().activeElement === el) f.focused = true;
          let layer = null, clip = null;
          for (let a = el, n = 0; a && a !== document.body && n < 40; a = parentOf(a), n++) {
            const s = getComputedStyle(a);
            if (!layer && (s.position === 'fixed' || s.position === 'sticky')) layer = s.position;
            if (a !== el && /(hidden|auto|scroll|clip)/.test(s.overflow + s.overflowX + s.overflowY)) { const c = a.getBoundingClientRect(); clip = clip ? [Math.max(clip[0], c.left), Math.max(clip[1], c.top), Math.min(clip[2], c.right), Math.min(clip[3], c.bottom)] : [c.left, c.top, c.right, c.bottom]; }
          }
          const cut = clip ? [Math.max(r.left, clip[0]), Math.max(r.top, clip[1]), Math.min(r.right, clip[2]), Math.min(r.bottom, clip[3])] : [r.left, r.top, r.right, r.bottom];
          const gone = cut[2] - cut[0] < 1 || cut[3] - cut[1] < 1;
          if (!inside || gone) f.offscreen = true;
          else if (INTERACTIVE.has(role)) {
            const x = Math.min(innerWidth - 1, Math.max(0, (cut[0] + cut[2]) / 2)), y = Math.min(innerHeight - 1, Math.max(0, (cut[1] + cut[3]) / 2));
            let hit = document.elementFromPoint(x, y);
            while (hit?.shadowRoot) { const deeper = hit.shadowRoot.elementFromPoint(x, y); if (!deeper || deeper === hit) break; hit = deeper; }
            let same = false;
            for (let a = hit; a && !same; a = parentOf(a)) same = a === el;
            if (hit && !same && !el.contains(hit) && !hit.closest?.('x-pw-glass')) f.obscured = true;
          }
          const src = covered ? null : sourceOf(el);
          const round = (n) => Math.round(n * 10) / 10;
          elements.push({ uid: uid(el), role, name, from, ...(covered ? { covered: true } : {}), ...(key ? { key: key[0], keyFrom: key[1] } : {}), region: next.region, ...(next.item != null ? { item: next.item } : {}), parent: ctx.parent, box: [r.left + scrollX, r.top + scrollY, r.width, r.height].map(round), ...(clip && !gone && (cut[0] > r.left + 1 || cut[1] > r.top + 1 || cut[2] < r.right - 1 || cut[3] < r.bottom - 1) ? { clip: [cut[0] + scrollX, cut[1] + scrollY, cut[2] - cut[0], cut[3] - cut[1]].map(round) } : {}), ...(layer ? { layer } : {}), ...(ctx.shadow ? { shadow: ctx.shadow } : {}), flags: f, ...(ctx.control != null && role === 'graphic' ? { part: ctx.control } : {}), ...(src ? { src } : {}) });
          index = uid(el);
        }
        if (INTERACTIVE.has(role)) next.control = uid(el);
        next.parent = index;
      } else if (!role) counts.plain++;
      if (marker != null && visible) { const value = covered ? 'covered' : marker.slice(0, 80); markers.push(`${next.region}=${value}`); token(next.region, `state:${value}`); }
      if (note != null && !covered) notes.push(note.slice(0, 80));
      if (full && !covered) {
        if (tag === 'CANVAS') boundaries.push({ uid: uid(el), kind: 'canvas', note: 'Shapes drawn on a canvas have no elements.' });
        else if (tag === 'VIDEO' || tag === 'EMBED' || tag === 'OBJECT') boundaries.push({ uid: uid(el), kind: tag.toLowerCase(), note: 'Content inside this media cannot be inspected.' });
        else if (tag === 'IFRAME') { let open = false; try { open = !!el.contentDocument && (!el.src || o.origins.includes(new URL(el.src, location.href).origin)); } catch { /* another origin */ } if (!open) boundaries.push({ uid: uid(el), kind: 'frame', note: 'This frame belongs to another site and was not read.' }); } else if (tag.includes('-') && !el.shadowRoot && !el.childElementCount && visible) boundaries.push({ uid: uid(el), kind: 'closed-component', note: 'This component does not expose its contents.' });
        const total = el.hasAttributes() ? Number(el.getAttribute('aria-rowcount') ?? el.getAttribute('aria-setsize')) : 0;
        if (total > 0 && total > el.querySelectorAll('[role=row],tr,[role=option],[role=listitem],li').length) boundaries.push({ uid: uid(el), kind: 'virtual-list', note: `${total} rows are declared. Rows that are not rendered are unknown.` });
      }
      if (el.shadowRoot) enter(el.shadowRoot, { ...next, shadow: next.shadow + 1 });
      enter(el, next);
    }
    for (const s of o.include) try { document.querySelectorAll(s).forEach((el) => { if (!matches(el, o.masks)) token('included', `${s}:${textOf(el).toLowerCase()}`); }); } catch { /* invalid selector */ }
    const sets = Object.fromEntries(Object.entries(regions).map(([k, v]) => [k, [...v].sort()]));
    const signature = JSON.stringify([address(), markers, dialogs.map((d) => d.region), sets]);
    cost = performance.now() - began;
    return { signature, markers, notes, dialogs, regions: sets, elements, boundaries, counts };
  }
  const markersNow = () => { let out = ''; document.querySelectorAll('[data-cv-state]').forEach((el) => { out += el.getAttribute('data-cv-state') + (shown(el) ? '|' : '-'); }); return out; };

  function look(reason, force) {
    timer = 0;
    const cause = pending; pending = null;
    if (!document.body) return;
    // A large page is read once, not twice: the light pass only saves work when nothing relevant changed.
    const before = markersNow();
    const r = force || before !== lastMarkers ? read(true) : null;
    const light = r ?? read(false);
    clean = true;
    if (light.signature === lastSignature && !force) return;
    if (sent >= o.maxObservations) { omitted++; emit({ kind: 'omitted', omitted }); lastSignature = light.signature; return; }
    report(r ?? read(true), reason, cause, before);
  }
  function report(r, reason, cause, seen) {
    lastSignature = r.signature; lastMarkers = seen; sent++;
    const heading = r.elements.find((e) => e.role === 'heading' && !e.covered);
    const status = r.elements.find((e) => (e.role === 'alert' || e.role === 'status') && e.name && !e.covered);
    emit({ kind: 'observation', n: ++sequence, reason, wall: performance.timeOrigin + performance.now(), cause, url: location.href, heading: heading?.name ?? '', status: status?.name ?? '', view: { width: innerWidth, height: innerHeight, scrollX, scrollY, scale: devicePixelRatio, pageWidth: document.documentElement.scrollWidth, pageHeight: document.documentElement.scrollHeight, zoom: window.visualViewport?.scale ?? 1 }, ...r });
  }
  /** Wait a little for a burst to finish, but never longer than the limit, and never take more than a small share of the page's time. */
  let burst = 0;
  /** What the person did just before this change. An action still being handled wins over an older one. */
  const noteCause = () => {
    if (acting) pending = { action: acting, link: 'same-task' };
    else if (!pending?.action && lastAction && performance.now() - lastAction.t < 2000) pending = { action: lastAction, link: 'followed' };
  };
  function soon(reason) {
    clean = false;
    noteCause();
    const now = performance.now();
    if (!timer) burst = now;
    else if (now - burst > o.maxWait) return; // the pending look is already due
    clearTimeout(timer);
    timer = setTimeout(() => look(reason), Math.max(o.quiet, Math.min(1000, cost * 8)));
  }
  let budget = 40, refill = performance.now();
  const start = () => {
    const observer = new MutationObserver((records) => {
      if (records.every((r) => r.target.nodeType === 1 && r.target.closest?.('x-pw-glass') || [...r.addedNodes, ...r.removedNodes].some((n) => /^X-PW-/.test(n.tagName ?? '')))) return;
      clean = false;
      for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 1) watchShadow(n);
      // A declared state is recorded at once, so a state that lasts one frame is not lost.
      if (o.markers && records.some((r) => r.attributeName === 'data-cv-state' || r.type === 'childList')) {
        const now = performance.now(); budget = Math.min(40, budget + (now - refill) / 25); refill = now;
        const m = markersNow();
        if (m !== lastMarkers && budget >= 1) { budget--; clearTimeout(timer); timer = 0; noteCause(); look('declared state'); return; }
      }
      soon('page changed');
    });
    const options = { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [
      'class', 'style', 'hidden', 'disabled', 'open', 'checked', 'role', 'data-cv-state',
      'aria-expanded', 'aria-selected', 'aria-pressed', 'aria-checked', 'aria-disabled', 'aria-hidden',
      'aria-current', 'aria-invalid', 'aria-busy', 'aria-valuenow', 'inert', 'aria-label', 'aria-labelledby',
      'title', 'alt', 'placeholder', 'id', 'for', 'data-cv-region', ...o.keys, ...o.itemKeys,
    ] };
    observer.observe(document, options);
    const watchShadow = (root) => { const nodes = [root, ...(root.querySelectorAll?.('*') ?? [])]; if (nodes.length > 5000) nodes.length = 5000; for (const n of nodes) if (n.shadowRoot && !uids.has(n.shadowRoot)) { uids.set(n.shadowRoot, 0); observer.observe(n.shadowRoot, options); watchShadow(n.shadowRoot); } };
    watchShadow(document.documentElement);
    look('first view', true);
    addEventListener('load', () => soon('loaded'));
    for (const type of ['popstate', 'hashchange']) addEventListener(type, () => soon('address changed'));
    for (const type of ['change', 'toggle', 'focusin', 'transitionend', 'animationend']) addEventListener(type, () => soon(type === 'focusin' ? 'focus moved' : 'page changed'), true);
  };
  const act = (type, target, extra = {}) => {
    // Finish describing the page as it was before this action changes it.
    // Within one action (click, then change) the page is half-way and nobody has seen it yet.
    const toggled = type === 'click' && target?.tagName === 'INPUT' && /^(checkbox|radio)$/.test(target.type); // already switched when the event arrives
    if (timer && !acting && !toggled) { clearTimeout(timer); look('page changed'); }
    const path = []; for (let n = target; n && path.length < 8; n = parentOf(n)) if (n.nodeType === 1) path.push(uid(n));
    const action = { id: `${doc}:${++actionId}`, type, path, t: performance.now(), wall: performance.timeOrigin + performance.now(), ...extra };
    acting = lastAction = action;
    emit({ kind: 'action', ...action });
    setTimeout(() => { if (acting === action) acting = null; }, 0);
  };
  const origin = (e) => e.composedPath?.()[0] ?? e.target;
  addEventListener('pointerdown', () => { if (timer) { clearTimeout(timer); look('page changed'); } }, true);
  addEventListener('click', (e) => act('click', origin(e)), true);
  addEventListener('submit', (e) => act('submit', origin(e)), true);
  addEventListener('change', (e) => act('change', origin(e)), true);
  // Only keys that operate controls. Typed characters are never noted.
  addEventListener('keydown', (e) => { if (['Enter', 'Escape', ' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) act('key', origin(e), { key: e.key === ' ' ? 'Space' : e.key }); }, true);
  window.__cv = { 
    // Assertions must still inspect the live page after recording stops.
    live: () => {
      const r = read(true);
      const heading = r.elements.find((e) => e.role === 'heading' && !e.covered);
      const status = r.elements.find((e) => ['status', 'alert'].includes(e.role) && !e.covered && e.name);
      return { markers: r.markers, title: r.dialogs.at(-1)?.name || heading?.name || status?.name, capped: r.counts.capped };
    },
    // A page that is slow to read is not read again when nothing has been reported as changed.
    signature: () => (clean && cost > 10 ? lastSignature : read(false).signature),
    look: (reason) => { clearTimeout(timer); look(reason ?? 'checkpoint', true); return lastSignature; }, flush: () => { if (timer) { clearTimeout(timer); look('page changed'); } return lastSignature; }, cost: () => cost };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
}
