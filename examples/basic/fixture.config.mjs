// Run the whole scenario with no application server or device emulator.
export default {
  name: 'Dispatch console',
  outDir: '.clearview/fixture',
  review: { dir: 'clearview-review/fixture' },
  map: false,
  devices: { console: { viewport: { width: 1280, height: 720 }, label: 'Dispatch display' } },
  apps: [{
    id: 'console', name: 'Dispatch console', baseUrl: 'http://localhost:49191', nativeDevice: 'console',
    screens: [{ name: 'Dispatch queue', path: '/' }],
    openapi: { openapi: '3.1.0', paths: { '/api/queue': { get: { operationId: 'readQueue', responses: { '200': { description: 'Queue ready' } } } } } },
    fixtures: [
      { path: '/', contentType: 'text/html', body: `<!doctype html><html lang="en"><title>Dispatch queue</title>
        <style>body{font:24px system-ui;margin:8%;background:#eff2ea;color:#17231d}button{font:inherit;padding:.4em .8em}section{padding:2rem;background:white;border:1px solid #8b9c8c}</style>
        <main><h1>Dispatch queue</h1><section><button>Load next dispatch</button><p role="status">Ready to check the queue</p></section></main>
        <script>document.querySelector('button').onclick=async()=>{const response=await fetch('/api/queue');if(response.ok){document.querySelector('[role=status]').textContent=(await response.json()).message;document.querySelector('[role=status]').id='loaded'}}</script></html>` },
      { path: '/api/queue', json: { message: 'Dispatch 24 is ready for collection' } },
    ],
  }],
  flows: [{
    name: 'Check dispatch queue', app: 'console', startPath: '/',
    description: 'Load a sample dispatch at the native console size and check the visible result and API response.',
    run: async ({ step, click, page }) => {
      await step('Open queue', { expect: [{ label: 'Load action is available', visible: 'main button' }] });
      await click('Load next dispatch', 'Load next dispatch');
      await page.locator('#loaded').waitFor();
      await step('Dispatch ready', { expect: [
        { label: 'Queue returned its declared HTTP status', operationId: 'readQueue' },
        { label: 'Dispatch is displayed', visible: '#loaded' },
      ] });
    },
  }],
};
