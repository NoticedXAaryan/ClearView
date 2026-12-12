// One policy for everything a run writes down: which regions are covered, and what may stay in addresses and labels.
// Images, thumbnails, comparisons, exports and agent attachments all come from files saved under this policy.

const SECRET_NAME = /^(.*[_-])?(token|code|key|secret|session|sid|auth|sig|signature|password|pass|email|phone|state|nonce|ticket|jwt|otp|pin)([_-].*)?$/i;
const PLAIN = /^[a-z0-9][a-z0-9_.-]{0,31}$/i;
/** Long mixed runs and number-like identifiers are replaced, whatever they mean. */
const looksPrivate = (v) => v.includes('@') || (v.length >= 20 && /\d/.test(v) && /[a-z]/i.test(v)) || /^\+?\d{7,}$/.test(v) || /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(v);

/** Keep the shape of an address: path and short plain values. Drop anything that could identify a person or session. */
export function safeUrl(value, { base } = {}) {
  let url;
  try { url = new URL(value, base); } catch { return null; }
  url.username = ''; url.password = '';
  const decode = (p) => { try { return decodeURIComponent(p); } catch { return p; } };
  url.pathname = url.pathname.split('/').map((p) => (looksPrivate(decode(p)) ? ':value' : p)).join('/');
  const kept = [];
  for (const [k, v] of url.searchParams) if (PLAIN.test(k)) kept.push(`${k}=${!v ? '' : SECRET_NAME.test(k) || !PLAIN.test(v) || looksPrivate(v) ? ':value' : v}`);
  const hash = url.hash.slice(1);
  const safeHash = !hash ? '' : /^[a-z0-9/_.:-]{1,80}$/i.test(hash) && !hash.split(/[/:]/).some(looksPrivate) ? '#' + hash : '#:value';
  return (value.startsWith('/') ? '' : url.origin) + url.pathname + (kept.length ? '?' + kept.join('&') : '') + safeHash;
}

/** Labels, headings and messages: remove addresses, long tokens and long digit runs. */
export function safeText(value, limit = 120) {
  return String(value ?? '').replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]').replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{24,}\b/gi, '[value]').replace(/(?<![\w.])\+?\d(?:[ -]?\d){8,}(?![\w.])/g, '[number]').replace(/\s+/g, ' ').trim().slice(0, limit);
}

/** Selectors to cover for one capture. Every source adds; nothing removes. */
export function maskSelectors(config, ...sources) {
  return [...new Set([config.capture?.mask, ...sources.map((s) => s?.mask)].flat().filter((s) => typeof s === 'string' && s.trim()))];
}

/**
 * Video cannot be covered reliably while a page moves, so a protected journey is not recorded unless the project
 * says the video is safe. `required` with protected regions is a contradiction and stops before anything runs.
 */
export function recordingPolicy(flow, masks, config = {}) {
  const wanted = flow.video ?? true;
  if (wanted === false) return { record: false, reason: null };
  if (masks.length && !(flow.allowUnmaskedVideo ?? config.capture?.allowUnmaskedVideo)) {
    if (wanted === 'required') throw new Error('This journey requires video but covers private regions, which video cannot do. Set allowUnmaskedVideo if the recording is safe, or make video optional.');
    return { record: false, reason: 'Video is off because this journey covers private regions. Step images are covered.' };
  }
  return { record: true, required: wanted === 'required', reason: null };
}
