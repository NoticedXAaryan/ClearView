import { requestHelp } from './api.js';
import { actionFor } from './actions.js';

const root = document.querySelector('#desk');
const desk = { status: 'start', topic: null, eligible: document.documentElement.dataset.eligible !== 'no', attempts: 0 };
const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null && v !== false) n.setAttribute(k, v === true ? '' : v); } n.append(...kids); return n; };
const icon = (d) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 20 20'); s.setAttribute('width', '20'); s.innerHTML = `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2"/>`; return s; };
const TOPICS = [['printer', 'Printer'], ['account', 'Account'], ['desk', 'Desk move']];

function go(status, change = {}) { Object.assign(desk, change, { status }); render(); }

/** Which screen to show. The address is the same for all of them. */
function screenFor({ status, topic, eligible }) {
  if (status === 'choices' && !eligible) return Ineligible();
  switch (status) {
    case 'start': return Start();
    case 'loading': return Progress('Getting topics');
    case 'sending': return Progress('Sending your request');
    case 'choices': return Choices();
    case 'details': return Details(topic);
    case 'failed': return Failed();
    case 'countdown': return Countdown();
    case 'done': return Done();
    case 'supervisor': return Supervisor();
    default: return Unknown();
  }
}
const Start = () => el('section', {}, el('h1', {}, 'Service desk'), el('button', { 'data-cv-key': 'begin', onclick: () => { go('loading'); setTimeout(() => go('choices'), 180); } }, 'Begin'));
const Progress = (label) => el('section', { 'aria-busy': 'true' }, el('h1', {}, label), el('p', { role: 'status' }, 'One moment'));
const Ineligible = () => el('section', {}, el('h1', {}, 'Choose a topic'), el('p', { role: 'status' }, 'Ask a colleague with a desk account'), el('button', { 'data-cv-key': 'call' }, 'Call reception'));
const Choices = () => el('section', {}, el('h1', {}, 'Choose a topic'), el('ul', {}, ...TOPICS.map(([id, name]) => el('li', { 'data-cv-item': id }, el('button', { 'data-cv-key': 'open', 'data-cv-source': 'app/main.js:31', 'aria-label': `Open ${name}`, onclick: () => go('details', { topic: id }) }, icon('M4 10h12M11 5l5 5-5 5'), ` ${name}`)))));
function Details(topic) {
  const send = el('button', { 'data-cv-key': 'continue', disabled: true, onclick: () => confirm(topic) }, 'Continue');
  const agree = el('input', { type: 'checkbox', id: 'agree', onchange: (e) => { send.disabled = !e.target.checked; } });
  return el('section', {}, el('h1', {}, 'Describe the problem'), el('label', { for: 'note' }, 'What happened?'), el('textarea', { id: 'note' }), el('p', {}, agree, el('label', { for: 'agree' }, 'Share this with the desk team')), send, el('button', { 'data-cv-key': 'back', onclick: () => go('choices') }, 'Back'));
}
function confirm(topic) {
  const dialog = el('dialog', { 'aria-label': 'Send this request?', 'data-cv-state': 'confirm' }, el('h2', {}, 'Send this request?'), el('button', { 'data-cv-key': 'send', onclick: () => { dialog.remove(); send(); } }, 'Continue'), el('button', { 'data-cv-key': 'cancel', onclick: () => dialog.remove() }, 'Cancel'));
  root.append(dialog);
  dialog.showModal();
}
async function send() {
  go('sending', { attempts: desk.attempts + 1 });
  try { await requestHelp(desk.attempts); go('countdown'); } catch { go('failed'); }
}
const Failed = () => el('section', {}, el('h1', {}, 'That did not work'), el('p', { role: 'alert' }, 'The desk did not answer. Nothing was sent.'), el('button', { 'data-cv-key': 'send', onclick: send }, 'Continue'));
function Countdown() {
  const left = el('span', {}, '3.0');
  const began = performance.now();
  // Deliberately noisy: the number changes on every frame and must not create new states.
  const tick = () => { const n = Math.max(0, 0.9 - (performance.now() - began) / 1000); left.textContent = (n * 3.33).toFixed(1); if (n > 0 && left.isConnected) requestAnimationFrame(tick); else if (left.isConnected) go('done'); };
  requestAnimationFrame(tick);
  return el('section', {}, el('h1', {}, 'Request received'), el('p', {}, 'Starting again in ', left, ' seconds'));
}
const Done = () => el('section', {}, el('h1', {}, 'Thank you'), el('button', { 'data-cv-key': 'begin', onclick: () => go('start') }, 'Start again'));
const Supervisor = () => el('section', {}, el('h1', {}, 'Supervisor'));
const Unknown = () => el('section', {}, el('h1', {}, 'Please ask for help'));

function render() {
  const view = screenFor(desk);
  view.setAttribute('data-cv-state', desk.status);
  root.replaceChildren(view);
  document.querySelector('#hint').textContent = actionFor(desk);
}
render();
