// One address, many states. Everything runs from the responses below; no server is started.
//   clearview flows -c examples/service-desk/clearview.config.mjs
import { readFileSync } from 'node:fs';

const file = (name) => readFileSync(new URL(`./app/${name}`, import.meta.url), 'utf8');
const STYLE = `*{box-sizing:border-box}body{margin:0;font:18px/1.5 system-ui,sans-serif;background:#eef1f4;color:#1b2430}main{max-width:720px;margin:auto;padding:40px 24px}h1{font-size:34px;line-height:1.15}
section{display:grid;gap:14px;justify-items:start}ul{list-style:none;padding:0;width:100%}li{border-top:1px solid #c3ccd5;padding:10px 0}button{font:inherit;padding:10px 18px;min-height:44px;display:inline-flex;gap:8px;align-items:center;border:1px solid #385067;background:#fff;border-radius:6px}
button:disabled{opacity:.5}textarea{width:100%;min-height:90px;font:inherit}#hint{color:#4a5866;min-height:1.5em}dialog{border:1px solid #385067;padding:24px;border-radius:8px}`;
const html = (eligible) => `<!doctype html><html lang="en" data-eligible="${eligible}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Service desk</title><style>${STYLE}</style></head><body><main id="desk"></main><p id="hint" style="text-align:center"></p><script type="module" src="/app/main.js"></script></body></html>`;
const js = (name) => ({ path: `/app/${name}`, contentType: 'text/javascript', body: file(name) });

const observe = { declared: ['start', 'loading', 'choices', 'details', 'confirm', 'sending', 'failed', 'countdown', 'done', 'supervisor'] };
const trace = { routes: ['/api/requests/first', '/api/requests/retry'] };
const press = (page, key) => page.locator(`[data-cv-key="${key}"]`).first().click();

export default {
  name: 'Service desk',
  outDir: '.clearview',
  review: { dir: 'clearview-review' },
  map: false,
  apps: [{
    name: 'Desk', id: 'desk', baseUrl: 'http://localhost:49371', discover: { dir: '.', capture: false },
    screens: [{ name: 'Service desk', path: '/desk', idleTimeoutMs: 300 }],
    fixtures: [
      { path: '/desk', contentType: 'text/html', body: html('yes') }, js('main.js'), js('api.js'), js('actions.js'),
      { path: '/api/requests/first', status: 503, json: { error: 'busy' }, delayMs: 120 }, { path: '/api/requests/retry', json: { ticket: 'demo' }, delayMs: 120 },
    ],
    scenarios: { busy: { label: 'Desk stays busy', fixtures: [{ path: '/api/requests/retry', status: 503, json: { error: 'busy' }, delayMs: 120 }] }, ineligible: { label: 'No desk account', visible: 'h1', fixtures: [{ path: '/desk', contentType: 'text/html', body: html('no') }] } },
  }],
  flows: [
    {
      name: 'Choose and cancel', app: 'desk', startPath: '/desk', observe, trace, video: false, description: 'Open a topic, reach the confirmation and go back.',
      run: async ({ step, page }) => {
        await step('Start', { expect: [{ state: 'start' }] });
        await press(page, 'begin');
        await step('Topics', { expect: [{ state: 'choices' }] });
        await page.locator('[data-cv-item="account"] button').click();
        await step('Details', { expect: [{ state: 'details' }] });
        await page.locator('#agree').check();
        await press(page, 'continue');
        await step('Confirm', { expect: [{ state: 'confirm' }] });
        await press(page, 'cancel');
        await step('Back to details', { expect: [{ state: 'details' }] });
      },
    },
    {
      name: 'Fail and retry', app: 'desk', startPath: '/desk', observe, trace, video: false, description: 'The first attempt fails. The second one works without leaving the page.',
      run: async ({ step, page }) => {
        await step('Start', { expect: [{ state: 'start' }] });
        await press(page, 'begin');
        await step('Topics', { expect: [{ state: 'choices' }] });
        await page.locator('[data-cv-item="printer"] button').click();
        await page.locator('#agree').check();
        await press(page, 'continue');
        await press(page, 'send');
        await step('Not sent', { expect: [{ state: 'failed' }] });
        await press(page, 'send');
        await step('Finished', { expect: [{ state: 'done', withinMs: 6000 }, { label: 'The retry was answered', request: { route: '/api/requests/retry' } }] });
      },
    },
  ],
};
