# Configuration

Clear View reads `clearview.config.mjs` (or `.js` / `.json`) from the current folder, or the file given with `-c`. The file is JavaScript, so it can compute values, read files and define journeys. It may also export an async function that returns the config.

```js
export default {
  name: 'My product',                  // shown in the gallery
  root: '.',                           // project root for discovery and maps
  outDir: '.clearview',                // generated output (git-ignored)
  devices: {                           // default: desktop 1440×900 and phone 390×844
    desktop: { viewport: { width: 1440, height: 900 } },
    phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
  },
  webServer: { command: 'npm run dev', url: 'http://localhost:3000', timeoutMs: 120000 },  // optional
  apps: [ /* see below */ ],
  auth: { /* sign-in profiles */ },
  flows: [ /* journeys */ ],
  capture: { settleMs: 1200, timeoutMs: 60000, fullPage: true, mask: ['.live-clock'] },
  checks: { a11y: true, slowMs: 3000, heavyKb: 3000, overflow: true, errorText: [/* extra error phrases */], ignoreConsole: [/ResizeObserver/], ignoreRequests: ['/analytics'] },
  review: { dir: 'clearview-review', author: 'Sam' },
  agents: { roles: { asset: 'codex' } },
  map: { databases: [], infra: {} },
  openDesign: { project: 'my-project' },
  plugins: ['./my-plugin.mjs'],
};
```

## Apps

For isolated frontend testing, per-step expectations, OpenAPI response checks and fixed displays, see [Test a journey without the backend](simulation.md).

```js
{
  name: 'Admin',
  id: 'admin',                          // optional; used in screen ids and CLI --app
  baseUrl: 'http://localhost:3001',
  devices: ['desktop', 'phone'],        // default: all devices
  discover: { dir: 'apps/admin', framework: 'next', exclude: ['/logout', /^\/api/] },  // 'next' | 'react-router' | 'auto'
  params: { id: '42', '/teams/[id]': { id: 'acme' } },    // fill dynamic segments, globally or per route
  public: ['/login'],                   // captured signed out
  auth: 'staff',                        // auth profile name
  screens: [                            // extra or state-driven screens
    { name: 'Settings · Billing tab', path: '/settings?tab=billing', waitFor: '[data-tab=billing]' },
    { name: 'Menu open', path: '/', prepare: async ({ page }) => page.click('button[aria-label=Menu]') },
  ],
}
```

Screen options: `name`, `path` (or full `url`), `auth` (`null` to force signed out), `devices`, `waitFor`, `prepare`, `settleMs`, `idleTimeoutMs`, `fullPage`, `mask`, `notes`, `expectStatus` (a deliberate error page, e.g. `404` for a not-found screen: that status and its error wording are expected, and any other status is reported).

## Sign-in

```js
auth: {
  staff: { type: 'form', loginUrl: 'http://localhost:3001/login', username: { env: 'STAFF_EMAIL' }, password: { env: 'STAFF_PASSWORD' },
           usernameSelector: '#email', passwordSelector: '#password', submitSelector: 'button[type=submit]', twoStep: false },
  saved: { type: 'storageState', path: 'auth-state.json' },           // a Playwright storage state you saved
  pin:   { type: 'script', run: async ({ page, secret }) => { await page.goto('…'); /* … */ return true; } },
}
```

Secrets can be a plain string (only for public demo values), `{ env: 'NAME' }`, `{ file: 'clearview.secrets.json', key: 'a.b' }` or a function. They are resolved when Clear View runs and never written to output.

## Journeys

```js
flows: [{
  name: 'Checkout', app: 'shop', device: 'phone', auth: 'customer', startPath: '/cart', video: true,
  description: 'Pay with a test card.',
  trace: { routes: ['/cart', '/api/orders/:id'], phases: ['database', 'render'] },
  run: async ({ page, step, click, openPage, sleep, secret, log }) => {
    await step('Cart');
    await click([/checkout/i], 'Checkout');
    await step('Payment form');
    const phone = await openPage({ device: 'phone' });   // another device, e.g. a QR link
    await phone.goto('http://localhost:3000/receipt');
    await step('Receipt', { page: phone });
  },
}]
```

Clear View records document and API requests to the app while a scripted journey runs. Set `trace.routes` to label requests with route patterns such as `/api/orders/:id`. Unknown paths appear as **Unlabelled route**. Pass a public label as the second argument to `click` to identify the action in the recording.

Backend phases are optional. Allow-list phase names with `trace.phases` and have the app emit timings such as `Server-Timing: database;dur=12.5, render;dur=4.2`. Clear View saves the selected names and durations. Set `trace: false` to turn off collection for a journey. [Server-Timing syntax and options](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Server-Timing)

Set `observe: true` on a journey or an app to record every state behind its address. `observe` also takes options, and a step can expect a state with `{ state: 'done', withinMs: 5000 }`. See [One address, many states](states.md).

`step` also takes `ready` (a selector that must be visible first), `readyMs` and `mask`. A page that keeps changing until the limit is marked as unsettled.

`video: true` records when a video tool is available and says so when it is not. Use `video: 'required'` to stop before the journey starts instead. Video is turned off when private regions are configured, because a region can move between frames. Set `allowUnmaskedVideo: true` on the journey only if the recording is safe to keep.

`browser: { engine: 'firefox' }` chooses another installed browser. See [Compatibility](compatibility.md).

## Source index

```js
project: {
  exclude: ['generated/', '*.snap'],          // .gitignore syntax, added to your own ignore rules
  maxFiles: 200000,
  docs: { include: ['docs/**'], exclude: [] }, // which guides Documents may show
},
```

All of it is optional. See [Understand a project](explore.md).

## Maps

```js
map: {
  databases: [
    { type: 'postgres', name: 'Main', url: { env: 'DATABASE_URL' }, schemas: ['public'] },
    { type: 'sql', dir: 'db/migrations', dialect: 'postgres' },   // or drizzle output, sqlite, mysql
    { type: 'prisma', file: 'prisma/schema.prisma' },
    { type: 'drizzle', dir: 'src/db' },
  ],                                                               // omit to auto-detect
  infra: {
    ignore: ['archive'],                                           // folder names to skip
    exclude: ['legacy/**'],
    hideLibraries: false,
    nodes: [{ id: 'ext:stripe', label: 'Stripe', kind: 'external' }],
    edges: [{ from: 'app:@acme/web', to: 'ext:stripe', label: 'payments' }],
  },
}
```

Set `map: false` to skip mapping.
