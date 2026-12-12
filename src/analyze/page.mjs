// Per-page measurements taken right after a screenshot: speed, accessibility (axe-core), security headers,
// page basics (title, heading, language) and the internal links used for the UI map and broken-link checks.
import { safeText, safeUrl } from '../capture/privacy.mjs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let axePath = null;
try { axePath = require.resolve('axe-core/axe.min.js'); } catch { /* optional */ }

const SECURITY_HEADERS = ['content-security-policy', 'strict-transport-security', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy', 'x-powered-by', 'server', 'set-cookie'];

export async function measurePage(page, response, config, masks = []) {
  const out = { perf: null, a11y: null, headers: null, meta: null, links: [] };
  // Only retain image dimensions, type and document order. Asset URLs can carry credentials.
  out.assets = await page.evaluate(() => {
    const suggestions = [];
    const images = [...document.images];
    let oversized = 0;
    for (const [index, image] of images.entries()) {
      const rect = image.getBoundingClientRect();
      if (!rect.width || !rect.height || !image.currentSrc) continue;
      const url = new URL(image.currentSrc, location.href);
      if (/\.svg$/i.test(url.pathname) || /^data:image\/svg/i.test(image.currentSrc)) continue;
      const display = Math.ceil(rect.width * devicePixelRatio);
      if (image.naturalWidth >= 800 && image.naturalWidth > display * 2) {
        oversized++;
        if (suggestions.length < 5) suggestions.push(`Image ${index + 1} has an intrinsic width of ${image.naturalWidth}px for a ${display}px display target. Check its responsive source sizes.`);
      }
    }
    const svg = [...document.querySelectorAll('svg')];
    const complex = svg.filter(el => el.getElementsByTagName('*').length > 500).length;
    if (complex) suggestions.push(`${complex} inline SVG graphics contain over 500 elements each. Inspect them for redundant paths.`);
    const resources = performance.getEntriesByType('resource');
    const large = resources.filter(r => r.encodedBodySize > 250 * 1024 && (r.initiatorType === 'img' || /\.(svg|woff2?|png|jpe?g|webp|avif)$/i.test(new URL(r.name, location.href).pathname)));
    for (const r of large.sort((a,b) => b.encodedBodySize - a.encodedBodySize).slice(0, 3)) {
      const ext = new URL(r.name, location.href).pathname.match(/\.(svg|woff2?|png|jpe?g|webp|avif)$/i)?.[1] ?? 'image';
      suggestions.push(`A ${ext.toUpperCase()} resource has a compressed body of ${Math.round(r.encodedBodySize / 1024)} KB. Review its encoding and usage.`);
    }
    return { images: images.length, inlineSvg: svg.length, oversized, suggestions };
  }).catch(() => null);
  out.perf = await page.evaluate(async () => {
    const nav = performance.getEntriesByType('navigation')[0];
    const lcp = await new Promise((resolve) => {
      let last = 0;
      try {
        new PerformanceObserver((list) => { for (const e of list.getEntries()) last = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch { /* unsupported */ }
      setTimeout(() => resolve(last), 50);
    });
    let cls = 0;
    try {
      await new Promise((resolve) => {
        new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
        setTimeout(resolve, 50);
      });
    } catch { /* unsupported */ }
    const resources = performance.getEntriesByType('resource');
    const bytes = resources.reduce((n, r) => n + (r.transferSize || 0), 0) + (nav?.transferSize || 0);
    return {
      ttfb: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
      domReady: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      load: nav ? Math.round(nav.loadEventEnd || nav.domComplete) : null,
      lcp: lcp ? Math.round(lcp) : null,
      cls: Math.round(cls * 1000) / 1000,
      requests: resources.length + 1,
      kb: Math.round(bytes / 1024),
    };
  }).catch(() => null);

  out.meta = await page.evaluate(() => ({
    title: document.title.slice(0, 200),
    lang: document.documentElement.lang || null,
    description: document.querySelector('meta[name=description]')?.content ?? null,
    viewport: !!document.querySelector('meta[name=viewport]'),
    h1: document.querySelectorAll('h1').length,
    search: {
      canonicalDeclared: Boolean(document.querySelector('link[rel~="canonical" i][href]')?.getAttribute('href')?.trim()),
      robotsRestricted: [...document.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]')]
        .some((tag) => /(?:^|[\s,])(noindex|none)(?:$|[\s,])/i.test(tag.content)),
      hasText: Boolean(document.body?.innerText.trim()),
    },
    ogImage: !!document.querySelector('meta[property="og:image"]'),
    imagesWithoutAlt: [...document.images].filter((i) => !i.hasAttribute('alt')).length,
  })).catch(() => null);

  out.links = await page.evaluate(() => {
    const here = location.origin;
    const seen = new Set();
    for (const a of document.querySelectorAll('a[href]')) {
      try {
        const u = new URL(a.getAttribute('href'), location.href);
        if (u.origin !== here || /^(mailto|tel|javascript):/.test(a.getAttribute('href'))) continue;
        seen.add(u.pathname + u.search);
      } catch { /* ignore */ }
      if (seen.size >= 200) break;
    }
    return [...seen];
  }).catch(() => []);

  // Names of what a person can use or read as a heading, so a fix that hides something is noticed later.
  out.visible = await page.evaluate((covered) => {
    const hidden = (el) => covered.some((sel) => { try { return !!el.closest(sel); } catch { return true; } });
    const shown = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) !== 0; };
    const name = (el) => (el.getAttribute('aria-label') || el.innerText || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const names = (selector, limit) => [...new Set([...document.querySelectorAll(selector)].filter((el) => shown(el) && !hidden(el)).map(name).filter(Boolean))].slice(0, limit);
    return { actions: names('button, a[href], [role=button], [role=tab], [role=menuitem], input[type=submit], summary', 80), columns: names('th, [role=columnheader]', 60), headings: names('h1, h2, h3', 40) };
  }, masks).catch(() => null);
  for (const key of Object.keys(out.visible ?? {})) out.visible[key] = out.visible[key].map((v) => safeText(v, 60));

  out.links = [...new Set(out.links.map((l) => safeUrl(l, { base: 'http://x' })).filter(Boolean))];

  if (response) {
    const h = await response.allHeaders().catch(() => ({}));
    if (out.meta?.search) {
      // Keep only the indexing signal, never the raw response header.
      out.meta.search.robotsHeader = Boolean(h['x-robots-tag']);
      out.meta.search.headerDirective = /(?:^|[\s,:])(noindex|none)(?:$|[\s,])/i.test(h['x-robots-tag'] ?? '');
    }
    out.headers = Object.fromEntries(SECURITY_HEADERS.filter((k) => h[k] != null).map((k) => [k, k === 'set-cookie' ? cookieFlags(h[k]) : String(h[k]).slice(0, 300)]));
  }

  if (config.checks.a11y !== false && axePath) {
    try {
      await page.addScriptTag({ path: axePath });
      const access = await page.evaluate(async () => {
        const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] }, resultTypes: ['violations'] });
        return {
          counts: { passed: r.passes.length, failed: r.violations.length, manual: r.incomplete.length },
          violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, target: v.nodes[0]?.target?.join(' ') ?? null })),
        };
      });
      out.a11y = access.violations;
      out.accessChecks = access.counts;
    } catch { out.a11y = null; }
  }
  return out;
}

/** Keep only cookie names and their security flags, never the values. */
function cookieFlags(raw) {
  return String(raw).split('\n').map((c) => {
    const name = c.split('=')[0].trim();
    return { name, secure: /;\s*secure/i.test(c), httpOnly: /;\s*httponly/i.test(c), sameSite: c.match(/;\s*samesite=(\w+)/i)?.[1] ?? null };
  });
}

/** Turn measurements into findings. Thresholds follow Google's Core Web Vitals "needs improvement" lines. */
export function measurementIssues(m, config, app = {}) {
  const issues = [];
  const slowMs = config.checks.slowMs ?? 3000;
  if (m.perf) {
    if (m.perf.lcp && m.perf.lcp > 2500) issues.push({ kind: 'slow', severity: 'warn', message: `main content appears after ${(m.perf.lcp / 1000).toFixed(1)}s (aim for under 2.5s)` });
    else if (m.perf.load && m.perf.load > slowMs) issues.push({ kind: 'slow', severity: 'warn', message: `page finished loading after ${(m.perf.load / 1000).toFixed(1)}s` });
    if (m.perf.cls > 0.1) issues.push({ kind: 'layout-shift', severity: 'warn', message: `content jumps while loading (layout shift ${m.perf.cls})` });
    if (m.perf.kb > (config.checks.heavyKb ?? 3000)) issues.push({ kind: 'heavy', severity: 'info', message: `downloads ${m.perf.kb} KB in ${m.perf.requests} requests` });
  }
  for (const v of (m.a11y ?? []).filter((x) => x.impact === 'critical' || x.impact === 'serious').slice(0, 6)) {
    issues.push({ kind: 'a11y', severity: 'warn', message: `${v.help} (${v.nodes} place${v.nodes === 1 ? '' : 's'})`, detail: v.target ? [v.target] : undefined, rule: v.id });
  }
  if (m.meta) {
    if (!m.meta.title) issues.push({ kind: 'content', severity: 'info', message: 'page has no title' });
    if (!app.nativeDevice && !m.meta.viewport) issues.push({ kind: 'content', severity: 'warn', message: 'no mobile viewport tag, so phones show a zoomed-out page' });
    if (!m.meta.lang) issues.push({ kind: 'content', severity: 'info', message: 'page language is not set' });
  }
  return issues;
}
