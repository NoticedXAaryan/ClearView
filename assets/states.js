// States and element inspection. One address can hold many states; this view shows each visit, what changed, and
// what every control is. A saved copy still shows images, names and boxes. Links to source need the local service.
window.ClearViewStates = (cv, W) => {
  'use strict';
  const { h, icon, D, S, R, go, render, api, plural, toast, copyText, openComposer } = cv;
  const CONTROL = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'slider', 'spinbutton', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'file', 'color', 'custom']);
  const ROLE = { custom: 'clickable area', graphic: 'icon', img: 'image', textbox: 'text field', combobox: 'list box', main: 'main area', complementary: 'side area', navigation: 'navigation', columnheader: 'column', item: 'row', frame: 'embedded page' };
  const FLAG = { disabled: 'Disabled', checked: 'Checked', expanded: 'Open', selected: 'Selected', pressed: 'Pressed', invalid: 'Invalid', busy: 'Busy', focused: 'Focused', offscreen: 'Off screen', obscured: 'Covered', required: 'Required' };
  const roleName = (r) => ROLE[r] ?? r;
  const label = (e) => e.name || e.key || (e.covered ? `covered ${roleName(e.role)}` : `unnamed ${roleName(e.role)}`);
  const runs = (window.CLEARVIEW_STATES ??= {});
  const loading = new Map();
  /** Load one recording when it is opened. Large evidence never travels with the first page. */
  function load(summary) {
    if (runs[summary.run]) return Promise.resolve(runs[summary.run]);
    if (!loading.has(summary.run)) loading.set(summary.run, new Promise((resolve, reject) => {
      const s = h('script', { src: summary.file, onload: () => resolve(runs[summary.run]), onerror: () => { loading.delete(summary.run); s.remove(); reject(new Error('This recording is no longer saved. Record it again to see its states.')); } });
      document.head.append(s);
    }));
    return loading.get(summary.run);
  }
  const nameOf = (run, o) => run.states.find((s) => s.id === o.state)?.name ?? 'Unknown state';
  const at = (run, o) => run.sets[o.set] ?? [];
  const visit = (run, o) => run.observations.filter((x) => x.state === o.state && x.n <= o.n).length;
  const unavailable = (how) => h('section', { class: 'card' }, h('h2', {}, 'State detail unavailable for this run'), h('p', {}, 'Record it again with observation on to see each state, its controls and what changed.'), h('div', { class: 'cmd' }, h('code', {}, how), h('button', { class: 'btn sm', onclick: () => copyText(how) }, 'Copy command')));

  /** Where an element sits on the saved image, in percent. Null when it is outside the image or its place is unknown. */
  function placeOn(o, e) {
    const image = o.imageBox;
    if (!image) return null;
    const box = e.clip ?? e.box;
    let [x, y, w, hh] = box;
    if (e.frame) { const f = o.frames?.[e.frame - 1]; if (!f) return null; x += f.x - (f.scrollX ?? 0); y += f.y - (f.scrollY ?? 0); } else { x -= image.x; y -= image.y; }
    const left = Math.max(0, x), top = Math.max(0, y), right = Math.min(image.width, x + w), bottom = Math.min(image.height, y + hh);
    if (right - left < 1 || bottom - top < 1) return null;
    return { left: (left / image.width) * 100, top: (top / image.height) * 100, width: ((right - left) / image.width) * 100, height: ((bottom - top) / image.height) * 100, area: (right - left) * (bottom - top) };
  }

  /** The whole view for a journey or a captured screen. `subject` says how to ask questions and attach notes. */
  function view(summary, subject) {
    if (!summary) return unavailable(subject.command);
    const box = h('div', { class: 'later', 'aria-busy': 'true' }, h('p', { class: 'muted', role: 'status' }, 'Opening this recording…'));
    const fill = (run) => { box.replaceChildren(...panel(run, subject)); box.removeAttribute('aria-busy'); };
    if (runs[summary.run]) fill(runs[summary.run]); else load(summary).then(fill, (error) => { box.replaceChildren(h('p', { class: 'notice warn', role: 'alert' }, error.message)); box.removeAttribute('aria-busy'); });
    return box;
  }

  function panel(run, subject) {
    const wanted = Number(S.observation) || subject.observation?.(run) || 1;
    const o = run.observations[Math.min(run.observations.length, Math.max(1, wanted)) - 1];
    const pick = (n, extra = {}) => go({ observation: n, element: null, ...extra });
    const declared = run.declared;
    const keys = new Set(run.states.flatMap((s) => [...s.keys, s.name]));
    const never = declared?.filter((d) => !keys.has(d)) ?? [];
    const strip = h('div', { class: 'state-strip', role: 'group', 'aria-label': 'States in order' }, run.observations.map((x) => h('button', { 'data-focus': 'obs-' + x.n, 'aria-current': String(x === o), onclick: () => pick(x.n), onkeydown: (e) => {
      const n = { ArrowRight: x.n + 1, ArrowLeft: x.n - 1, Home: 1, End: run.observations.length }[e.key];
      if (!n || n < 1 || n > run.observations.length) return;
      e.preventDefault(); e.stopPropagation(); go({ observation: n, element: null }); document.querySelector(`[data-focus="obs-${n}"]`)?.focus();
    } }, x.image ? h('img', { src: x.image, alt: '', loading: 'lazy' }) : h('span', { class: 'no-image' }, 'No image'), h('strong', {}, nameOf(run, x)), h('small', {}, `${(x.at / 1000).toFixed(1)} s${visit(run, x) > 1 ? ` · visit ${visit(run, x)}` : ''}${x.context !== 'main' ? ` · ${x.context}` : ''}`))));
    const addresses = new Set(run.observations.map((x) => x.url)).size;
    const summary = h('p', { class: 'state-summary' }, `${plural(new Set(run.states.map((s) => s.logical)).size, 'state')} in ${plural(run.observations.length, 'observation')}${addresses === 1 ? ' at one address' : ''}. `, declared ? `${declared.length - never.length} of ${declared.length} declared states seen.` : '', never.length ? h('span', { class: 'gap' }, ` Never seen: ${never.join(', ')}.`) : null, run.limits.omitted ? h('span', { class: 'gap' }, ` ${run.limits.omitted} later changes were left out at the limit.`) : null);
    const problem = R.online && D.code && !D.code.sample ? h('div', { class: 'state-problem' }) : null;
    if (problem) api('GET', `api/project/diagnose?run=${encodeURIComponent(run.run)}`).then((d) => {
      if (!d.found) return;
      problem.replaceChildren(h('p', {}, h('strong', {}, 'Problem: '), d.answer), h('div', { class: 'actions' }, d.observation !== o.n ? h('button', { class: 'btn primary', 'data-focus': 'to-problem', onclick: () => pick(d.observation) }, 'Go to this state') : null, d.next?.find ? h('button', { class: 'btn', onclick: () => W.openSearch(d.next.find) }, 'Find the handler') : null, h('button', { class: 'btn', onclick: () => copyText([...d.reproduce.steps.map((s, i) => `${i + 1}. ${s.do}`), `Expect: ${d.reproduce.expect}`, d.reproduce.command].join('\n')) }, 'Copy steps to repeat')));
    }, () => { /* the recording is still fully usable without this */ });
    requestAnimationFrame(() => { const now = strip.querySelector('[aria-current="true"]'); if (now && (now.offsetLeft < strip.scrollLeft || now.offsetLeft + now.offsetWidth > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = now.offsetLeft - strip.clientWidth / 2; });
    const inspecting = !!S.inspect;
    const list = at(run, o);
    const chosen = S.element ? list.find((e) => e.id === S.element || e.uid === S.element) : null;
    return [summary, problem, strip, h('div', { class: 'state-view' + (inspecting ? ' inspecting' : '') }, stage(run, o, list, chosen, inspecting), h('div', { class: 'state-side' }, inspecting ? inspector(run, o, list, chosen, subject) : about(run, o, subject, pick)))].filter(Boolean);
  }

  function stage(run, o, list, chosen, inspecting) {
    const toggle = h('button', { class: 'btn' + (inspecting ? '' : ' primary'), 'data-focus': 'inspect', 'aria-pressed': String(inspecting), onclick: () => go({ inspect: !inspecting, element: null }) }, icon('search'), inspecting ? 'Stop inspecting' : 'Inspect element');
    const head = h('div', { class: 'state-head' }, h('h2', { tabindex: '-1' }, nameOf(run, o)), h('span', { class: 'kind' }, { fixture: 'Sample data', imported: 'Imported' }[run.mode] ?? 'Live run'), h('span', { class: 'grow' }), toggle);
    if (!o.image) return h('section', { class: 'state-stage', 'aria-label': 'Saved state' }, head, h('div', { class: 'no-image large' }, h('p', {}, o.imageNote ?? 'No image was saved.'), h('p', {}, `${plural(list.length, 'element')} were still recorded. Use Inspect element to read them.`)));
    const frame = h('div', { class: 'state-image' }, h('img', { src: o.image, alt: `${run.name}, ${nameOf(run, o)}`, onerror: (e) => e.currentTarget.replaceWith(h('p', { class: 'notice warn' }, 'This image is missing. The recorded elements are still available.')) }));
    if (inspecting) {
      const boxes = list.map((e) => ({ e, p: placeOn(o, e) })).filter((x) => x.p);
      for (const { e, p } of boxes) if (CONTROL.has(e.role) || e === chosen) frame.append(h('span', { class: 'hit' + (e === chosen ? ' chosen' : '') + (e.flags.disabled ? ' off' : ''), 'aria-hidden': 'true', style: { left: p.left + '%', top: p.top + '%', width: p.width + '%', height: p.height + '%' } }));
      frame.classList.add('picking');
      frame.addEventListener('click', (event) => {
        const r = frame.getBoundingClientRect();
        const x = ((event.clientX - r.left) / r.width) * 100, y = ((event.clientY - r.top) / r.height) * 100;
        const under = boxes.filter(({ p }) => x >= p.left && x <= p.left + p.width && y >= p.top && y <= p.top + p.height).sort((a, b) => a.p.area - b.p.area);
        if (!under.length) { S.under = []; toast('Nothing recorded at this point.'); return; }
        // Start at the control, because that is what someone means when they point at its icon.
        const control = under.find(({ e }) => CONTROL.has(e.role)) ?? under[0];
        go({ element: control.e.identity === 'instance' ? control.e.uid : control.e.id, under: under.slice(0, 8).map(({ e }) => e.uid) });
        document.querySelector('.element-card h3')?.focus({ preventScroll: true });
      });
    }
    return h('section', { class: 'state-stage', 'aria-label': 'Saved state' }, head, frame, inspecting ? h('p', { class: 'muted' }, 'Choose a point on the image, or use the list. Boxes mark controls.') : null);
  }

  const changeList = (c) => {
    const rows = [...c.added.map((e) => ['Added', e]), ...c.removed.map((e) => ['Removed', e]), ...c.changed.map((e) => ['Changed', e])];
    if (!rows.length) return h('p', { class: 'muted' }, c.moved ? `${plural(c.moved, 'element')} moved.` : 'No named element changed.');
    return h('ul', { class: 'changes' }, rows.slice(0, 14).map(([k, e]) => h('li', { class: k.toLowerCase() }, h('b', {}, k), ` ${roleName(e.role)} `, h('span', {}, e.name), e.what ? h('small', {}, e.what.join(', ')) : null)), rows.length > 14 ? h('li', { class: 'muted' }, `${rows.length - 14} more`) : null);
  };

  function about(run, o, subject, pick) {
    const into = run.transitions.find((t) => t.to === o.n && t.from !== t.to);
    const out = run.transitions.filter((t) => t.from === o.n && !t.unchanged);
    const step = (n) => run.observations[n - 1];
    const basic = h('div', {}, into ? h('p', {}, `Came from “${nameOf(run, step(into.from))}” after ${into.ms} ms.`) : h('p', {}, 'This was the first state seen.'));
    const more = R.online ? h('div', { 'aria-busy': 'true' }) : h('p', { class: 'notice' }, 'What changed and where it comes from need the local service.');
    if (R.online) api('GET', `api/project/states?run=${encodeURIComponent(run.run)}&state=${o.n}`).then((v) => {
      more.removeAttribute('aria-busy');
      if (v.error) { more.replaceChildren(h('p', { class: 'notice warn' }, v.error.message)); return; }
      const e = v.entry;
      more.replaceChildren(...[e?.because ? h('p', {}, h('strong', {}, e.because), e.basis === 'direct' ? ' changed the page in the same moment.' : ' came earlier. Nothing shows that it caused this change.') : into ? h('p', {}, 'No action came before this change. It followed a timer, a response or a background event.') : null,
        e ? h('p', { class: e.requests.phase === 'response' ? 'notice warn' : 'muted' }, e.requests.text) : null, v.changed ? [h('h3', {}, 'What changed'), changeList(v.changed)] : null,
        v.source.length ? [h('h3', {}, 'Possible source'), h('ul', { class: 'entities' }, v.source.map((s) => h('li', {}, h('button', { class: 'relation', onclick: () => W.openItem({ id: 'file:' + s.at.replace(/:\d+$/, ''), name: s.at, kind: 'source' }) }, h('strong', {}, s.shows ?? s.when), h('span', { class: 'result-detail' }, `shown when ${s.when}${s.guards.length ? `, also depends on ${s.guards.join(', ')}` : ''}`), h('code', { class: 'at' }, s.at)))))] : null,
        v.boundaries.length ? [h('h3', {}, 'Not readable here'), h('ul', {}, [...new Set(v.boundaries.map((b) => b.note))].map((n) => h('li', {}, n)))] : null, v.unknown.length ? h('section', { class: 'unknowns' }, h('h3', {}, 'Not known'), h('ul', {}, v.unknown.map((u) => h('li', {}, u)))) : null].flat(3).filter(Boolean));
    }, (error) => { more.removeAttribute('aria-busy'); more.replaceChildren(h('p', { class: 'notice warn' }, error.message)); });
    return h('article', {}, basic, more, out.length ? [h('h3', {}, 'Then'), h('div', { class: 'actions' }, out.map((t) => h('button', { class: 'btn sm', onclick: () => pick(t.to) }, nameOf(run, step(t.to)), icon('right'))))] : null,
      notes(run, o, subject), h('div', { class: 'actions state-actions' }, h('button', { class: 'btn', 'data-focus': 'note-state', onclick: () => note(run, o, null, subject) }, icon('note'), 'Add note'), h('button', { class: 'btn', onclick: () => copyText(location.href) }, 'Copy link')), earlier(run, subject));
  }

  // ---------- inspector ----------
  function inspector(run, o, list, chosen, subject) {
    const results = h('div', { class: 'element-list' });
    const count = h('p', { class: 'muted', role: 'status' });
    const field = h('input', { type: 'search', value: S.elementQuery ?? '', placeholder: 'Find a control or heading', 'aria-label': 'Find an element in this state', oninput: () => { S.elementQuery = field.value; fill(); } });
    const everything = h('button', { class: 'btn sm', 'data-focus': 'all-elements', 'aria-pressed': String(!!S.allElements), onclick: () => go({ allElements: !S.allElements }) }, S.allElements ? 'Show controls only' : 'Show everything');
    const choose = (e, under = []) => { go({ element: e.identity === 'instance' ? e.uid : e.id, under }); document.querySelector('.element-card h3')?.focus({ preventScroll: true }); };
    const fill = () => {
      const words = (S.elementQuery ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      const rows = list.filter((e) => (S.allElements || words.length || CONTROL.has(e.role) || ['heading', 'alert', 'status', 'dialog'].includes(e.role)) && words.every((w) => `${label(e)} ${roleName(e.role)} ${e.key ?? ''} ${e.region}`.toLowerCase().includes(w)));
      count.textContent = `${rows.length} of ${plural(list.length, 'element')}. ${o.counts.hidden ? `${plural(o.counts.hidden, 'control')} hidden. ` : ''}${o.counts.covered ? `${o.counts.covered} covered for privacy. ` : ''}${o.counts.elements > o.counts.kept ? `${o.counts.elements - o.counts.kept} not kept.` : ''}`;
      const groups = new Map(); for (const e of rows.slice(0, 300)) groups.set(e.region, [...(groups.get(e.region) ?? []), e]);
      results.replaceChildren(...[...groups].map(([region, items]) => h('section', {}, h('h4', {}, region.replace(/^dialog:/, 'Dialog: ')), h('ul', {}, items.map((e) => h('li', {}, h('button', { class: 'element-row', 'aria-current': e === chosen ? 'true' : null, onclick: () => choose(e), onkeydown: (event) => {
        if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        const all = [...results.querySelectorAll('button')]; (all[all.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1)] ?? field).focus();
      } }, h('strong', {}, label(e)), h('span', {}, roleName(e.role), e.item ? ` in ${e.item}` : ''), Object.keys(FLAG).filter((f) => e.flags[f] && f !== 'required').map((f) => h('em', {}, FLAG[f])))))))), rows.length > 300 ? h('p', { class: 'muted' }, 'Only the first 300 are listed. Search to find others.') : '', rows.length ? '' : h('p', {}, 'Nothing matches.'));
    };
    fill();
    return h('div', { class: 'inspector' }, chosen ? card(run, o, list, chosen, subject, choose) : h('p', {}, 'Select a control to see what it does, where it comes from and how it changed.'), h('div', { class: 'element-search' }, h('label', { class: 'field-search' }, icon('search'), field), everything), count, results);
  }
  function card(run, o, list, e, subject, choose) {
    const by = new Map(list.map((x) => [x.uid, x]));
    const parents = []; for (let p = by.get(e.parent); p && parents.length < 8; p = by.get(p.parent)) parents.push(p);
    const inner = list.filter((x) => x.parent === e.uid);
    const under = (S.under ?? []).map((u) => by.get(u)).filter(Boolean);
    const level = (title, items) => (items.length ? h('div', { class: 'levels' }, h('span', {}, title), items.slice(0, 8).map((x) => h('button', { class: 'btn sm', 'aria-pressed': String(x === e), onclick: () => choose(x, S.under) }, `${roleName(x.role)}${x.name || x.key ? ` · ${label(x).slice(0, 30)}` : ''}`))) : null);
    const more = R.online ? h('div', { 'aria-busy': 'true' }, h('p', { class: 'muted' }, 'Looking for its source…')) : h('p', { class: 'notice' }, 'Source, tests and history need the local service.');
    if (R.online) api('GET', `api/project/elements?run=${encodeURIComponent(run.run)}&observation=${o.n}&element=${encodeURIComponent(e.identity === 'instance' ? e.uid : e.id)}`).then((v) => {
      more.removeAttribute('aria-busy');
      if (v.error) { more.replaceChildren(h('p', { class: 'notice warn' }, v.error.message)); return; }
      const open = (where) => W.openItem({ id: 'file:' + where.replace(/:\d+$/, ''), name: where, kind: 'source' });
      more.replaceChildren(...[h('p', { class: 'answer' }, v.answer), v.definition ? h('p', {}, 'Defined in ', h('button', { class: 'text-action', onclick: () => open(v.definition.at) }, v.definition.at), ` (${v.definition.how}).`) : null,
        v.candidates.length ? [h('h4', {}, v.definition ? 'Also matches' : 'Possible source'), h('ul', { class: 'entities' }, v.candidates.map((c) => h('li', {}, h('button', { class: 'relation', onclick: () => open(c.at) }, h('strong', {}, c.at), h('span', { class: 'result-detail' }, c.why.join(', '))))))] : null,
        v.used.length ? [h('h4', {}, 'When it was used'), h('ul', {}, v.used.map((u) => h('li', {}, h('button', { class: 'text-action', onclick: () => go({ observation: u.to, element: null }) }, u.result), u.basis === 'order' ? ' came later' : '')))] : null,
        v.history.length > 1 ? [h('h4', {}, 'How it changed'), h('ul', {}, v.history.map((x) => h('li', {}, h('button', { class: 'text-action', onclick: () => go({ observation: x.observation }) }, x.state), `: ${x.name}${x.flags.length ? `, ${x.flags.map((f) => (FLAG[f] ?? f).toLowerCase()).join(', ')}` : ''}`)))] : null,
        v.twins ? h('p', { class: 'notice' }, `${v.twins.length + 1} elements here look the same. Notes stay on the one you chose in this recording.`) : null, h('section', { class: 'unknowns' }, h('h4', {}, 'Not known'), h('ul', {}, v.unknown.map((u) => h('li', {}, u))))].flat(2).filter(Boolean));
    }, (error) => { more.removeAttribute('aria-busy'); more.replaceChildren(h('p', { class: 'notice warn' }, error.message)); });
    const flags = Object.keys(FLAG).filter((f) => e.flags[f]);
    return h('article', { class: 'element-card' }, h('h3', { tabindex: '-1' }, label(e)), h('p', { class: 'muted' }, [roleName(e.role), e.item && `in ${e.item}`, ...flags.map((f) => FLAG[f]), `${Math.round(e.box[2])} × ${Math.round(e.box[3])} px`].filter(Boolean).join(' · ')),
      under.length > 1 ? level('At this point', under) : null, level('Inside', parents), level('Contains', inner), more,
      h('div', { class: 'actions' }, h('button', { class: 'btn', 'data-focus': 'note-element', onclick: () => note(run, o, e, subject) }, icon('note'), 'Note on this element'), h('button', { class: 'btn', onclick: () => copyText(location.href) }, 'Copy link')));
  }

  // ---------- notes ----------
  function note(run, o, e, subject) {
    const p = e && placeOn(o, e);
    const anchor = { run: run.run, observation: o.n, state: o.state, stateName: nameOf(run, o), ...(e ? { element: e.identity === 'instance' ? e.uid : e.id, identity: e.identity, role: e.role, name: label(e) } : {}), ...(p ? { box: { x: p.left / 100, y: p.top / 100, w: p.width / 100, h: p.height / 100 } } : {}) };
    openComposer({ ...subject.target(run, o), anchor }, o.image, { initialKind: null });
  }
  function notes(run, o, subject) {
    const all = R.comments.filter((c) => c.anchor && subject.owns(c));
    const here = [], gone = [];
    for (const c of all) {
      const a = c.anchor;
      if (a.run === run.run) { if (a.observation === o.n) here.push([c, 'this recording']); continue; }
      // A newer recording: follow only an element with a lasting identity, and only to the same state.
      if (a.state !== o.state) continue;
      if (!a.element) here.push([c, 'an earlier recording']);
      else if (a.identity !== 'instance' && at(run, o).some((e) => e.id === a.element)) here.push([c, 'an earlier recording, same control']);
      else gone.push(c);
    }
    return here.length || gone.length ? h('section', {}, h('h3', {}, 'Notes'), h('ul', { class: 'list' }, here.map(([c, from]) => h('li', {}, h('button', { class: 'text-action', onclick: () => W.openItem({ id: 'task:' + c.id, name: c.text }) }, c.text.split('\n')[0]), h('small', {}, [c.anchor.name, from].filter(Boolean).join(' · ')))), gone.map((c) => h('li', {}, h('button', { class: 'text-action', onclick: () => W.openItem({ id: 'task:' + c.id, name: c.text }) }, c.text.split('\n')[0]), h('small', {}, `About “${c.anchor.name}”, which was not identified in this recording.`))))) : null;
  }

  // ---------- earlier recording ----------
  function earlier(run, subject) {
    if (!R.online) return null;
    const out = h('div', {});
    const details = h('details', { class: 'compare-runs', ontoggle: () => {
      if (!details.open || out.childNodes.length) return;
      out.append(h('p', { class: 'muted' }, 'Comparing…'));
      api('GET', `api/project/compare?journey=${encodeURIComponent(subject.id)}`).then((v) => {
        if (v.error) { out.replaceChildren(h('p', {}, v.error.message)); return; }
        const reason = h('input', { type: 'text', maxlength: 500, 'aria-label': 'Reason', placeholder: 'Add a reason (optional)' });
        const decide = async (decision, words) => { try { await api('POST', 'api/states/review', { from: v.from.run, to: v.to.run, decision, reason: reason.value, by: R.author || null }); toast(words); } catch (error) { toast(error.message); } };
        out.replaceChildren(...[v.gaps ? h('p', { class: 'notice warn' }, `Not like for like: ${v.gaps.join(', ')}.`) : null, h('p', {}, v.answer), v.statesMissing ? h('p', {}, `No longer seen: ${v.statesMissing.join(', ')}.`) : null, v.statesNew ? h('p', {}, `New: ${v.statesNew.join(', ')}.`) : null, ...v.differences.map((d) => h('section', {}, h('h4', {}, h('button', { class: 'text-action', onclick: () => go({ observation: d.to, element: null }) }, d.state)), changeList(d))), v.unknown.length ? h('ul', { class: 'muted' }, v.unknown.map((u) => h('li', {}, u))) : null,
          h('div', { class: 'actions' }, reason, h('button', { class: 'btn sm', onclick: () => decide('accepted', 'Marked as intended') }, 'Intended'), h('button', { class: 'btn sm', onclick: () => decide('rejected', 'Marked as needing work') }, 'Needs work'), h('button', { class: 'btn sm', onclick: () => decide('deferred', 'Left for later') }, 'Decide later'))].filter(Boolean));
      }, (error) => out.replaceChildren(h('p', { class: 'notice warn' }, error.message)));
    } }, h('summary', {}, 'Compare with the recording before'), out);
    return details;
  }
  return { view, unavailable, load };
};
