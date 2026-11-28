// Issue detection for a captured page. Every issue is { kind, severity: 'error'|'warn', message }.

/** Attach listeners that collect console errors, page errors and failing requests while a screen loads. */
export function watchPage(page, config, origin) {
  const events = { console: [], pageErrors: [], requests: [] };
  const ignoredConsole = (text) => config.checks.ignoreConsole.some((p) => (p instanceof RegExp ? p.test(text) : text.includes(p)));
  const ignoredRequest = (url) => config.checks.ignoreRequests.some((p) => (p instanceof RegExp ? p.test(url) : url.includes(p)));
  const ownPath = (url) => {
    const target = new URL(url);
    return target.origin === origin ? target.pathname : null;
  };
  const onConsole = (msg) => { if (msg.type() === 'error' && !ignoredConsole(msg.text())) events.console.push(msg.text().slice(0, 300)); };
  const onPageError = (err) => { const t = String(err?.message ?? err).slice(0, 300); if (!ignoredConsole(t)) events.pageErrors.push(t); };
  const onResponse = (res) => {
    const url = res.url();
    const route = ownPath(url);
    if (res.status() >= 400 && route && !ignoredRequest(url) && res.request().resourceType() !== 'document') {
      events.requests.push(`${res.status()} ${res.request().method()} ${route}`);
    }
  };
  const onFailed = (req) => {
    const url = req.url();
    const failure = req.failure()?.errorText ?? '';
    const route = ownPath(url);
    if (route && !ignoredRequest(url) && !/ERR_ABORTED/.test(failure)) events.requests.push(`failed ${req.method()} ${route} ${failure}`);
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
  return page.evaluate(({ errorText, checkOverflow }) => {
    const text = (document.body?.innerText ?? '').slice(0, 20000);
    const errorHit = errorText.find((t) => text.includes(t)) ?? null;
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
      overflowPx: checkOverflow ? overflowPx : 0,
      offenders,
      height: document.documentElement.scrollHeight,
    };
  }, { errorText: config.checks.errorText, checkOverflow: config.checks.overflow }).catch(() => ({ title: '', heading: '', errorHit: null, overflowPx: 0, offenders: [], height: 0 }));
}

/** Combine status, inspection and collected events into a list of issues. */
export function issuesFor({ status, requestedUrl, finalUrl, inspection, events, authOk, loginPath, navError }) {
  const issues = [];
  if (navError) issues.push({ kind: 'navigation', severity: 'error', message: navError });
  if (status >= 400) issues.push({ kind: 'http', severity: 'error', message: `HTTP ${status}` });
  if (inspection?.errorHit) issues.push({ kind: 'error-screen', severity: 'error', message: `shows "${inspection.errorHit}"` });
  if (authOk === false) issues.push({ kind: 'auth', severity: 'error', message: 'sign-in failed' });
  if (loginPath && finalUrl && new URL(finalUrl).pathname.startsWith(loginPath) && !new URL(requestedUrl).pathname.startsWith(loginPath)) {
    issues.push({ kind: 'auth', severity: 'error', message: `redirected to sign-in (${new URL(finalUrl).pathname})` });
  } else if (finalUrl && requestedUrl && stripHash(finalUrl) !== stripHash(requestedUrl)) {
    issues.push({ kind: 'redirect', severity: 'info', message: `redirects to ${shortUrl(finalUrl)}` });
  }
  if (inspection?.overflowPx > 1) issues.push({ kind: 'overflow', severity: 'warn', message: `scrolls sideways by ${inspection.overflowPx}px`, detail: inspection.offenders });
  for (const e of events?.pageErrors ?? []) issues.push({ kind: 'script', severity: 'warn', message: e });
  for (const e of dedupe(events?.console ?? [])) issues.push({ kind: 'console', severity: 'warn', message: e });
  for (const e of dedupe(events?.requests ?? [])) issues.push({ kind: 'request', severity: 'warn', message: e });
  return issues;
}

const dedupe = (list) => [...new Set(list)].slice(0, 10);
const stripHash = (u) => u.replace(/#.*$/, '').replace(/\/$/, '');
const shortUrl = (u) => { try { const x = new URL(u); return x.pathname + x.search + x.hash; } catch { return u; } };

export function tone(issues = []) {
  if (issues.some((i) => i.severity === 'error')) return 'bad';
  if (issues.some((i) => i.severity === 'warn')) return 'warn';
  return 'ok';
}
