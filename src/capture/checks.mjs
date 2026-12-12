// Issue detection for a captured page. Every issue is { kind, severity: 'error'|'warn', message }.

import { safeText, safeUrl } from './privacy.mjs';

/** Attach listeners that collect console errors, page errors and failing requests while a screen loads. */
export function watchPage(page, config, origin) {
  const events = { console: [], pageErrors: [], requests: [], timing: new Map() };
  const started = performance.now();
  function record(group, message) {
    const key = group + '/' + message;
    const at = Math.round(performance.now() - started);
    const seen = events.timing.get(key);
    if (seen) { seen.count++; seen.lastMs = at; return; }
    if (events[group].length >= 40) return;
    events[group].push(message);
    events.timing.set(key, { firstMs: at, lastMs: at, count: 1 });
  }
  const ignoredConsole = (text) => config.checks.ignoreConsole.some((p) => (p instanceof RegExp ? p.test(text) : text.includes(p)));
  const ignoredRequest = (url) => config.checks.ignoreRequests.some((p) => (p instanceof RegExp ? p.test(url) : url.includes(p)));
  const ownPath = (url) => {
    const target = new URL(url);
    return target.origin === origin ? safeUrl(url).replace(target.origin, '').replace(/[?#].*$/, '') : null;
  };
  const onConsole = (msg) => { if (msg.type() === 'error' && !ignoredConsole(msg.text())) record('console', msg.text().slice(0, 300)); };
  const onPageError = (err) => { const t = String(err?.message ?? err).slice(0, 300); if (!ignoredConsole(t)) record('pageErrors', t); };
  const onResponse = (res) => {
    const url = res.url();
    const route = ownPath(url);
    if (res.status() >= 400 && route && !ignoredRequest(url) && res.request().resourceType() !== 'document') {
      record('requests', `${res.status()} ${res.request().method()} ${route}`);
    }
  };
  const onFailed = (req) => {
    const url = req.url();
    const failure = req.failure()?.errorText ?? '';
    const route = ownPath(url);
    if (route && !ignoredRequest(url) && !/ERR_ABORTED/.test(failure)) record('requests', `failed ${req.method()} ${route} ${failure}`);
  };
  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('response', onResponse);
  page.on('requestfailed', onFailed);
  return {
    events,
    stop() {
      page.off('console', onConsole); page.off('pageerror', onPageError); page.off('response', onResponse); page.off('requestfailed', onFailed);
    },
  };
}

/** Inspect the rendered page: error text, sideways overflow (with the widest offenders) and the heading. */
export async function inspectPage(page, config) {
  return page.evaluate(({ errorText, errorTextScope, checkOverflow }) => {
    const text = (document.body?.innerText ?? '').slice(0, 20000);
    const surfaces = [text.split('\n')[0], ...[...document.querySelectorAll('h1,h2,[role="alert"]')]
      .filter((el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden').map((el) => el.innerText.trim())];
    const errorHit = errorText.find((phrase) => errorTextScope === 'body' ? text.includes(phrase) :
      surfaces.some((value) => value === phrase || value.startsWith(phrase + ':') || value.startsWith(phrase + ' /'))) ?? null;
    const vw = document.documentElement.clientWidth;
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - vw);
    const offenders = [];
    if (checkOverflow && overflowPx > 1) {
      for (const el of document.body.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.right > vw + 1 && r.width > 0 && getComputedStyle(el).position !== 'fixed') {
          const id = el.id ? `#${el.id}` : '';
          const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
          offenders.push(`${el.tagName.toLowerCase()}${id}${cls} (+${Math.round(r.right - vw)}px)`);
          if (offenders.length >= 5) break;
        }
      }
    }
    const h = [...document.querySelectorAll('h1, h2, [role=heading]')].find((el) => el.offsetParent && el.textContent.trim());
    return {
      title: document.title,
      heading: (h?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 80),
      errorHit,
      overflowChecked: Boolean(checkOverflow),
      overflowPx: checkOverflow ? overflowPx : 0,
      offenders,
      height: document.documentElement.scrollHeight,
    };
  }, { errorText: config.checks.errorText, errorTextScope: config.checks.errorTextScope, checkOverflow: config.checks.overflow }).catch(() => ({ title: '', heading: '', errorHit: null, overflowPx: 0, offenders: [], height: 0 }));
}

/**
 * Combine status, inspection and collected events into a list of issues. `expectStatus` (a screen option) marks a
 * deliberate error page, such as a not-found screen: that status, its error wording and the browser's own
 * "failed to load" message for it are then expected, and any other status is reported.
 */
export function issuesFor({ status, requestedUrl, finalUrl, inspection, events, authOk, loginPath, navError, expectStatus }) {
  const issues = [];
  const expected = expectStatus != null && status === expectStatus;
  if (navError) issues.push({ kind: 'navigation', severity: 'error', message: navError });
  if (expectStatus != null && status !== expectStatus) issues.push({ kind: 'http', severity: 'error', message: `HTTP ${status}, expected ${expectStatus}` });
  else if (status >= 400 && !expected) issues.push({ kind: 'http', severity: 'error', message: `HTTP ${status}` });
  if (inspection?.errorHit && !expected) issues.push({ kind: 'error-screen', severity: 'error', message: `shows "${inspection.errorHit}"` });
  if (authOk === false) issues.push({ kind: 'auth', severity: 'error', message: 'sign-in failed' });
  if (loginPath && finalUrl && new URL(finalUrl).pathname.startsWith(loginPath) && !new URL(requestedUrl).pathname.startsWith(loginPath)) {
    issues.push({ kind: 'auth', severity: 'error', message: `redirected to sign-in (${new URL(finalUrl).pathname})` });
  } else if (finalUrl && requestedUrl && stripHash(finalUrl) !== stripHash(requestedUrl)) {
    issues.push({ kind: 'redirect', severity: 'info', message: `redirects to ${shortUrl(finalUrl)}` });
  }
  if (inspection?.overflowPx > 1) issues.push({ kind: 'overflow', severity: 'warn', message: `scrolls sideways by ${inspection.overflowPx}px`, detail: inspection.offenders });
  for (const e of events?.pageErrors ?? []) issues.push({ kind: 'script', severity: 'warn', message: e });
  const own = (e) => expected && (e.includes(`status of ${expectStatus}`) || (e.includes(String(expectStatus)) && requestedUrl && e.includes(stripHash(requestedUrl))));
  const requestStatuses = new Set((events?.requests ?? []).map((entry) => entry.match(/^([45]\d\d) /)?.[1]).filter(Boolean));
  const duplicateNetworkError = (message) => /^Failed to load resource: the server responded with a status of ([45]\d\d)\b/.test(message)
    && requestStatuses.has(message.match(/status of (\d+)/)[1]);
  for (const e of dedupe(events?.console ?? []).filter((e) => !own(e) && !duplicateNetworkError(e))) issues.push({ kind: 'console', severity: 'warn', message: e });
  for (const e of dedupe(events?.requests ?? []).filter((e) => !own(e))) issues.push({ kind: 'request', severity: 'warn', message: e });
  for (const issue of issues) {
    const group = { request: 'requests', script: 'pageErrors', console: 'console' }[issue.kind];
    const timing = events?.timing?.get(group + '/' + issue.message);
    if (timing) Object.assign(issue, timing);
  }
  return issues;
}

/** Messages can repeat what the page said. Remove addresses, tokens and long numbers before they are saved. */
export const cleanIssues = (issues) => issues.map((i) => ({ ...i, message: safeText(i.message, 300) }));

const dedupe = (list) => [...new Set(list)].slice(0, 10);
const stripHash = (u) => u.replace(/#.*$/, '').replace(/\/$/, '');
const shortUrl = (u) => (safeUrl(u) ?? '').replace(/^https?:\/\/[^/]+/, '');

export function tone(issues = []) {
  if (issues.some((i) => i.severity === 'error')) return 'bad';
  if (issues.some((i) => i.severity === 'warn')) return 'warn';
  return 'ok';
}
