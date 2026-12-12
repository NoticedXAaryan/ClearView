// The same order page with sample responses. No server is started and unmatched requests are blocked.
//   clearview capture --scenario all -c examples/orders/fixture.config.mjs
import { readFileSync } from 'node:fs';
import { html, MODULES, readModule } from './pages.mjs';

const order = { id: '24', title: 'Order 24', status: 'shipped', items: [{ name: 'Paper lantern', quantity: 2 }] };
const answer = (fixture) => [{ path: '/api/orders/24', ...fixture }];

export default {
  name: 'Orders demo · sample data',
  outDir: '.clearview/fixture',
  review: { dir: 'clearview-review/fixture' },
  map: false,
  apps: [{
    name: 'Store', id: 'store', baseUrl: 'http://localhost:49271', discover: { dir: 'apps/store', framework: 'next', capture: false },
    openapi: JSON.parse(readFileSync(new URL('./openapi.json', import.meta.url), 'utf8')),
    screens: [{ name: 'Order detail', path: '/orders/24', settleMs: 300, idleTimeoutMs: 400 }],
    fixtures: [
      { path: '/', contentType: 'text/html', body: html('store', 'page.js') },
      { path: '/orders/24', contentType: 'text/html', body: html('store', 'orders/[id]/page.js', { id: '24' }) },
      ...MODULES.map((name) => ({ path: new URL('/' + name, 'http://localhost').pathname, contentType: 'text/javascript', body: readModule(name) })),
      ...answer({ json: order }),
    ],
    scenarios: {
      loading: { label: 'Loading', visible: '[data-state=loading]', fixtures: answer({ hang: true }) },
      empty: { label: 'Empty', visible: '[data-state=empty]', fixtures: answer({ status: 204, body: '' }) },
      partial: { label: 'Missing items', visible: '[data-state=ready]', fixtures: answer({ json: { ...order, items: undefined } }) },
      'long-content': { label: 'Long title', visible: '[data-state=ready]', fixtures: answer({ json: { ...order, title: 'Order 24 for the evening exhibition' } }) },
      slow: { label: 'Slow success', visible: '[data-state=loading]', delayMs: 2500 },
      denied: { label: 'Denied', visible: '[data-state=denied]', fixtures: answer({ status: 403, json: { error: 'denied' } }) },
      failed: { label: 'Failed', visible: '[data-state=failed]', fixtures: answer({ status: 503, json: { error: 'unavailable' } }) },
      offline: { label: 'Offline', visible: '[data-state=failed]', fixtures: answer({ json: order }), offline: true },
    },
  }],
  flows: [{
    name: 'Read an order', app: 'store', startPath: '/orders/24', description: 'The order page with sample data.', trace: { routes: ['/api/orders/:id'] },
    run: async ({ step, page, scenario }) => {
      if (!scenario) await page.locator('[data-state=ready]').waitFor();
      await step('Read the order', { expect: [{ label: 'The order request was sent', request: { route: '/api/orders/:id' } }, { label: 'The status is shown', visible: '.badge' }] });
    },
  }],
};
