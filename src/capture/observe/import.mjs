// Screens recorded by other tools: native apps, emulators, Flutter, desktop toolkits. They use the same records as
// browser runs, are always marked as imported, and keep only roles, safe names, keys, positions and flags.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { loadManifest, saveManifest } from '../capture.mjs';
import { safeText } from '../privacy.mjs';
import { slug, writeText } from '../../util/common.mjs';
import { identify, NORMALIZER, STATE_SCHEMA, transitions } from './recorder.mjs';

const LIMIT = 20 * 1024 * 1024;
const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 12);
const FLAGS = ['disabled', 'checked', 'expanded', 'selected', 'pressed', 'invalid', 'busy', 'required', 'focused', 'offscreen', 'obscured'];
const ROLES = new Set(['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio', 'slider', 'spinbutton', 'switch', 'tab', 'menuitem', 'option', 'treeitem', 'heading', 'img', 'status', 'alert', 'dialog', 'alertdialog', 'main', 'navigation', 'region', 'table', 'item', 'progressbar', 'canvas', 'video', 'label', 'custom', 'graphic', 'text']);
const KEY = /^[\w@.:/-]{1,80}$/;

/** The portable format: one or more views, each a flat list of nodes in CSS-like units with a declared scale. */
export function readPortable(doc) {
  if (doc?.format !== 'clearview-view' || doc.version !== 1) throw new Error('This is not a Clear View screen file. It needs "format": "clearview-view" and "version": 1.');
  const views = Array.isArray(doc.views) ? doc.views : doc.nodes ? [doc] : [];
  if (!views.length || views.length > 200) throw new Error('A screen file holds 1 to 200 views.');
  const platform = { host: String(doc.platform?.host ?? 'unknown').slice(0, 30), runtime: String(doc.platform?.runtime ?? 'unknown').slice(0, 40), ...(doc.platform?.version ? { version: String(doc.platform.version).slice(0, 30) } : {}) };
  return { platform, name: String(doc.name ?? doc.screen ?? 'Imported screen').slice(0, 100), views: views.map((v, i) => portableView(v, i)) };
}
function portableView(v, i) {
  const at = `View ${i + 1}`;
  const width = Number(v.viewport?.width), height = Number(v.viewport?.height), scale = Number(v.scale ?? 1);
  if (!(width > 0 && width < 20000 && height > 0 && height < 20000 && scale > 0 && scale < 10)) throw new Error(`${at} needs a viewport width, height and scale.`);
  if (!Array.isArray(v.nodes) || v.nodes.length > 20000) throw new Error(`${at} needs a list of up to 20,000 nodes.`);
  const ids = new Set();
  const nodes = v.nodes.map((n, k) => {
    const id = String(n.id ?? `n${k}`);
    if (ids.has(id)) throw new Error(`${at} uses the node ID "${id.slice(0, 40)}" twice.`);
    ids.add(id);
    const box = (n.box ?? []).map(Number);
    if (box.length !== 4 || box.some((x) => !Number.isFinite(x)) || box[2] < 0 || box[3] < 0) throw new Error(`${at}, node "${id.slice(0, 40)}" needs box: [x, y, width, height].`);
    const role = ROLES.has(n.role) ? n.role : n.role === 'text' ? 'text' : 'custom';
    const hidden = n.private === true;
    return { uid: id, parent: n.parent == null ? null : String(n.parent), role, name: hidden ? '' : safeText(n.name, 100), from: hidden ? 'covered' : 'text', ...(hidden ? { covered: true } : {}), ...(KEY.test(n.key ?? '') && safeText(n.key) === n.key ? { key: n.key, keyFrom: 'key' } : {}), ...(!hidden && KEY.test(n.item ?? '') && safeText(n.item) === n.item ? { item: n.item } : {}), region: KEY.test(n.region ?? '') ? n.region : 'screen', box, flags: Object.fromEntries(FLAGS.filter((f) => typeof n.flags?.[f] === 'boolean' && (n.flags[f] || ['checked', 'expanded', 'selected', 'pressed'].includes(f))).map((f) => [f, n.flags[f]])) };
  });
  for (const n of nodes) if (n.parent != null && !ids.has(n.parent)) n.parent = null;
  return { state: KEY.test(v.state ?? '') ? v.state : null, at: Number.isFinite(Date.parse(v.capturedAt)) ? Date.parse(v.capturedAt) : null, orientation: v.orientation === 'landscape' ? 'landscape' : v.orientation === 'portrait' ? 'portrait' : width > height ? 'landscape' : 'portrait', viewport: { width, height }, scale, nodes, image: typeof v.image === 'string' ? v.image : null, boundaries: (Array.isArray(v.boundaries) ? v.boundaries : []).slice(0, 20).map((b) => ({ kind: slug(b.kind ?? 'unknown'), note: safeText(b.note, 160) })) };
}

const attributes = (text) => { const out = {}; for (const m of text.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = m[2].replace(/&(lt|gt|quot|apos|amp|#\d+);/g, (_, e) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[e] ?? String.fromCodePoint(Number(e.slice(1)) || 0xfffd))); return out; };
const ANDROID = [[/EditText|AutoComplete/, 'textbox'], [/CheckBox/, 'checkbox'], [/RadioButton/, 'radio'], [/Switch|ToggleButton/, 'switch'], [/SeekBar/, 'slider'], [/Spinner/, 'combobox'], [/Button/, 'button'], [/ImageView/, 'img'], [/ProgressBar/, 'progressbar'], [/WebView/, 'canvas'], [/Dialog/, 'dialog'], [/TextView/, 'text']];
const IOS = { Button: 'button', TextField: 'textbox', SecureTextField: 'textbox', SearchField: 'searchbox', Switch: 'switch', Slider: 'slider', Link: 'link', Tab: 'tab', Image: 'img', Alert: 'alertdialog', Sheet: 'dialog', NavigationBar: 'navigation', Cell: 'item', StaticText: 'text', Table: 'table', WebView: 'canvas', ActivityIndicator: 'progressbar', Picker: 'combobox' };

/** Android UI Automator and iOS page-source XML. Field contents are dropped; only hints and labels are read. */
export function readNativeXml(xml, { scale = 1, name = null } = {}) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('This file declares external entities. Export it without a DOCTYPE.');
  const android = /<hierarchy\b/.test(xml), ios = /<XCUIElementType/.test(xml);
  if (!android && !ios) throw new Error('This is not an Android UI Automator or iOS page-source file.');
  const nodes = [], stack = [], boundaries = [];
  let viewport = null;
  for (const m of xml.matchAll(/<(\/?)([\w.]+)\b((?:[^>"]|"[^"]*")*?)(\/?)>/g)) {
    const [, closing, tag, rest, self] = m;
    if (tag === 'hierarchy' || tag === 'AppiumAUT') continue;
    if (closing) { stack.pop(); continue; }
    if (nodes.length >= 20000) throw new Error('This file has more than 20,000 nodes.');
    const a = attributes(rest);
    let node;
    const type = android ? a.class ?? tag : tag.replace('XCUIElementType', '');
    if (android) {
      const b = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(a.bounds ?? '')?.slice(1).map(Number);
      if (b) {
        const role = ANDROID.find(([re]) => re.test(type))?.[1] ?? (a.clickable === 'true' ? 'custom' : null);
        node = { role, name: a.password === 'true' ? '' : a['content-desc'] || (role === 'textbox' ? a.hint ?? '' : a.text), private: a.password === 'true', key: a['resource-id']?.split('/').pop(), box: [b[0], b[1], b[2] - b[0], b[3] - b[1]].map((x) => x / scale), flags: { disabled: a.enabled === 'false', ...(a.checkable === 'true' ? { checked: a.checked === 'true' } : {}), ...(a.selected === 'true' ? { selected: true } : {}), focused: a.focused === 'true' } };
      }
    } else {
      const box = ['x', 'y', 'width', 'height'].map((k) => Number(a[k]));
      if (box.every(Number.isFinite)) { const role = IOS[type] ?? null; node = { role, name: type === 'SecureTextField' ? '' : a.label || (['textbox', 'searchbox'].includes(role) ? a.placeholderValue ?? '' : ''), private: type === 'SecureTextField', key: a.name && a.name !== a.label ? a.name : undefined, box, flags: { disabled: a.enabled === 'false', offscreen: a.visible === 'false', ...(a.selected === 'true' ? { selected: true } : {}) } }; }
    }
    viewport ??= node && node.box[2] > 0 ? { width: node.box[2], height: node.box[3] } : null;
    const id = `n${m.index}`;
    if (node?.role) {
      nodes.push({ id, parent: stack.findLast(Boolean) ?? null, ...node });
      if (/WebView/.test(type)) boundaries.push({ kind: 'webview', note: 'Web content inside this app was not read. Attach to its test renderer to inspect it.' });
    }
    if (!self) stack.push(node?.role ? id : stack.at(-1) ?? null);
  }
  if (!viewport) throw new Error('No screen size was found in this file.');
  return readPortable({ format: 'clearview-view', version: 1, name: name ?? (android ? 'Android screen' : 'iOS screen'), platform: { host: android ? 'android' : 'ios', runtime: 'native' }, viewport, scale, nodes, boundaries });
}

const png = (b) => b.length > 24 && b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : null;

/** Save an imported screen as a recording, beside the ones made in a browser. */
export function importView(config, source, { name = null, app = null, image = null, scale = 1 } = {}) {
  const stat = fs.statSync(source);
  if (!stat.isFile() || stat.size > LIMIT) throw new Error('Choose a file of up to 20 MB.');
  const text = fs.readFileSync(source, 'utf8').replace(/^\uFEFF/, '').trim();
  let doc;
  if (text.startsWith('<')) doc = readNativeXml(text, { scale, name });
  else { let value; try { value = JSON.parse(text); } catch { throw new Error('This file is not valid JSON or XML.'); } doc = readPortable(value); }
  if (name) doc.name = name;
  const target = app ? config.apps.find((a) => a.id === app || a.name === app) : null;
  if (app && !target) throw new Error(`No app called "${app}".`);
  const id = 'import-' + slug(doc.name);
  const run = `${id}-${randomUUID().slice(0, 8)}`;
  const start = doc.views.find((v) => v.at)?.at ?? stat.mtimeMs;
  const states = new Map(), observations = [], sets = {};
  const folder = path.dirname(path.resolve(source));
  doc.views.forEach((v, i) => {
    const shape = v.nodes.map((n) => [n.role, n.key ?? n.name.toLowerCase().replace(/\d+/g, '#'), n.region, ['disabled', 'checked', 'expanded', 'selected', 'pressed', 'invalid'].map((f) => n.flags[f])]);
    const stateId = 'st_' + hash([NORMALIZER, target?.id ?? id, v.state, [...new Set(shape.map((x) => JSON.stringify(x)))].sort()]);
    const heading = v.nodes.find((n) => n.role === 'heading' && n.name)?.name;
    if (!states.has(stateId)) states.set(stateId, { id: stateId, name: v.state ?? heading ?? doc.name, keys: v.state ? [v.state] : [], basis: v.state ? 'declared' : 'observed', logical: v.state ? 'lg_' + hash([target?.id ?? id, v.state]) : stateId, surface: doc.name, dialogs: v.nodes.filter((n) => /dialog/.test(n.role)).map((n) => n.name || n.role), visits: 0 });
    states.get(stateId).visits++;
    const list = identify(v.nodes.map((n) => ({ ...n })), target?.id ?? id, run);
    const set = 'se_' + hash(list);
    sets[set] = list;
    const obs = { n: i + 1, context: 'main', state: stateId, at: v.at ? Math.max(0, v.at - start) : i * 1000, reason: 'imported', url: null, view: { ...v.viewport, scrollX: 0, scrollY: 0, scale: v.scale, orientation: v.orientation }, changed: [], set, image: null, imageNote: 'No image was supplied.', cause: null, boundaries: v.boundaries, notes: [], counts: { visited: list.length, plain: 0, hidden: 0, covered: list.filter((n) => n.covered).length, ignored: 0, elements: list.length, kept: list.length } };
    const picture = i === 0 && image ? path.resolve(image) : v.image ? path.resolve(folder, v.image) : null;
    if (picture) {
      // Images named inside the file must sit beside it. Covered nodes mean the image may show private content.
      if (!image && !picture.startsWith(folder + path.sep)) throw new Error('An image named in the file must be in the same folder.');
      const bytes = fs.readFileSync(picture), size = png(bytes);
      if (!size) throw new Error('Screen images must be PNG files.');
      if (obs.counts.covered) obs.imageNote = 'The image was left out because this screen marks private content.';
      else if (Math.abs(size.width / size.height - v.viewport.width / v.viewport.height) > 0.02) throw new Error(`The image is ${size.width} × ${size.height}, which does not match the ${v.viewport.width} × ${v.viewport.height} view.`);
      else { obs.image = `states/${run}/${String(i + 1).padStart(3, '0')}.png`; obs.imageNote = null; obs.imageBox = { x: 0, y: 0, ...v.viewport, scale: size.width / v.viewport.width }; fs.mkdirSync(path.join(config.outDir, 'states', run), { recursive: true }); fs.writeFileSync(path.join(config.outDir, obs.image), bytes); }
    }
    observations.push(obs);
  });
  const value = { schema: STATE_SCHEMA, normalizer: NORMALIZER, run, subject: id, name: doc.name, appId: target?.id ?? null, mode: 'imported', device: `${doc.platform.host} ${doc.platform.runtime}`, scenario: null, role: null, platform: doc.platform, at: new Date(start).toISOString(), contexts: ['main'], states: [...states.values()], observations, actions: [], transitions: transitions(observations, [], []), requests: [], steps: [], sets, limits: { omitted: 0, images: observations.filter((o) => o.image).length, bytes: 0, complete: true }, declared: null };
  writeText(path.join(config.outDir, 'states', `${run}.js`), `(window.CLEARVIEW_STATES??={})[${JSON.stringify(run)}]=${JSON.stringify(value).replace(/</g, '\\u003c')};\n`);
  const manifest = loadManifest(config);
  const entry = { id, name: doc.name, app: target?.name ?? null, appId: target?.id ?? null, mode: 'imported', device: value.device, description: `Imported from ${doc.platform.host}. Clear View did not run this app.`, auth: null, steps: observations.map((o) => ({ n: o.n, name: states.get(o.state).name, file: o.image, url: null, device: value.device, heading: '', issues: [], checks: [], resources: null, elapsedMs: o.at, observation: o.n, state: o.state, t: null })), video: null, error: null, durationSec: null, capturedAt: value.at, viewport: doc.views[0].viewport, states: { run, file: `states/${run}.js`, states: states.size, observations: observations.length, transitions: value.transitions.length, omitted: 0, complete: true, normalizer: NORMALIZER } };
  manifest.flows = [...(manifest.flows ?? []).filter((f) => f.id !== id), entry];
  saveManifest(config, manifest);
  return { id, run, platform: doc.platform, states: states.size, observations: observations.length, elements: Object.values(sets).reduce((n, l) => n + l.length, 0) };
}
