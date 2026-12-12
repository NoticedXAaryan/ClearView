// The orders demo against its running service. Two journeys fail on purpose so there is something to investigate.
// Record:  clearview flows -c examples/orders/clearview.config.mjs
import { readFileSync } from 'node:fs';

const PORT = Number(process.env.ORDERS_PORT ?? 4571);
const ADMIN = Number(process.env.ORDERS_ADMIN_PORT ?? PORT + 1);
const openapi = JSON.parse(readFileSync(new URL('./openapi.json', import.meta.url), 'utf8'));
const trace = { routes: ['/', '/orders/:id', '/api/orders/:id'], phases: ['read'], correlation: 'x-trace-id' };

const openOrder = (id, ready) => async ({ step, click, page }) => {
  await step('Open the list', { expect: [{ label: 'Orders are listed', visible: '.list a' }] });
  if (['24', '25', '26'].includes(id)) await click(`Order ${id}`, `Open order ${id}`);
  else await page.goto(`http://localhost:${PORT}/orders/${id}`);
  await page.locator('section:not([data-state=loading])[data-state]').waitFor();
  await step('Read the order', { expect: [
    { label: 'The order service answered', operationId: 'readOrder' },
    { label: 'The response matches its contract', operationId: 'readOrder', contract: true },
    { label: 'The status is shown', visible: ready },
  ] });
};

export default {
  name: 'Orders demo',
  outDir: '.clearview',
  webServer: { command: 'node server.mjs', url: `http://localhost:${PORT}/health`, env: { PORT: String(PORT), ADMIN_PORT: String(ADMIN) } },
  apps: [
    { name: 'Store', id: 'store', baseUrl: `http://localhost:${PORT}`, discover: { dir: 'apps/store', framework: 'next' }, params: { id: '24' }, openapi },
    { name: 'Admin', id: 'admin', baseUrl: `http://localhost:${ADMIN}`, discover: { dir: 'apps/admin', framework: 'next' } },
  ],
  flows: [
    { name: 'Read an order', app: 'store', startPath: '/', trace, description: 'Open an order from the list and check the service, the contract and the visible status.', run: openOrder('24', '.badge') },
    { name: 'Read an unavailable order', app: 'store', startPath: '/', trace, description: 'Fails on purpose: the service answers 503.', run: openOrder('26', '.badge') },
    { name: 'Read a mismatched order', app: 'store', startPath: '/', trace, description: 'Fails on purpose: the status arrives as a number.', run: openOrder('28', '.badge') },
  ],
  map: { databases: [{ type: 'sql', dir: 'services/orders/migrations', name: 'orders' }], infra: {} },
  review: { dir: 'clearview-review' },
};
