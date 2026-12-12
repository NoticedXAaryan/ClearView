# Test a journey without the backend

Try the dispatch console from the repository root. Its two-step journey opens a fixed-size console, loads a sample dispatch and checks both the API response and the visible result. The example runs entirely from public fixtures.

```sh
node bin/clearview.mjs up -c examples/basic/fixture.config.mjs --no-deps
```

Open **Journeys**, select **Check dispatch queue**, then choose **Dispatch ready**. Inspect the checks, recording and request timing. To repeat the experiment with a failed response, set the queue fixture's status to 503 in a copy of the config, change the flow's wait to a bounded wait for the error screen your UI displays, and rerun. For a quick test of an unmet expectation, change the expected visible selector to a selector absent from the page and rerun.

## Use your own frontend

On a served workspace, **Run journey** reruns the selected project-defined scenario. A run produces new recording and screenshot files under the generated gallery directory. Open tabs can finish playing the prior recording. Remove old run folders under `.clearview/flows/<journey>/` when you finish reviewing them. The dispatch demo uses `.clearview/fixture/flows/`.

Set `apps[].fixtures` to a list of public test responses. Include the entry HTML, the scripts and styles it references, and API responses. A JavaScript config can read the built frontend's known public text assets using `readFileSync(new URL('./dist/app.js', import.meta.url), 'utf8')` as a fixture body. Use test data and synthetic signed-in views. Live auth profiles are rejected on fixture apps.

```js
fixtures: [
  { path: '/', contentType: 'text/html', body: html },
  { path: '/app.js', contentType: 'text/javascript', body: javascript },
  { path: '/logo.png', contentType: 'image/png', body: readFileSync(new URL('./dist/logo.png', import.meta.url)) },
  { path: '/api/orders', method: 'GET', json: [{ id: 1 }] },
  { path: '/api/orders', method: 'POST', status: 201, json: { id: 2 } },
]
```

Clear View matches the exact HTTP method, app origin and pathname. Query strings do not select different fixtures. Unmatched browser requests are blocked, service workers are disabled, and browser WebSockets are closed. A fixture-only config skips managed web servers. Keep mixed live and fixture projects explicit by specifying `app` on every journey. Use separate output directories for distinct live and fixture projects. The route handler covers the browser's page traffic. Trusted config scripts, plugins, shell commands and Playwright API clients run with their normal permissions.

## Capture loading, empty and failed states

Name the states your page should handle. Each one replaces some responses.

```js
scenarios: {
  loading: { label: 'Loading', visible: '[data-state=loading]', fixtures: [{ path: '/api/orders', hang: true }] },
  empty: { label: 'Empty', visible: '[data-state=empty]', fixtures: [{ path: '/api/orders', json: [] }] },
  slow: { label: 'Slow', delayMs: 2500 },
  offline: { label: 'Offline', visible: '[role=alert]', offline: true },
},
```

```sh
clearview capture --scenario all -c examples/orders/fixture.config.mjs
```

**Screens → States and devices** shows every state on every device, including the ones never captured. `visible` is what a person should see in that state. Delays and lost connections apply to data, not to the page itself. A request with no matching response is blocked and listed. It never falls back to live traffic.

## Record what must happen at a checkpoint

For a repeatable CI check, run `clearview flows --check --flow "Check dispatch queue" -c examples/basic/fixture.config.mjs`. This returns a nonzero status for a missing journey, script error, or failed or unavailable expectation. The gallery still records the result.

```js
await step('Order available', { expect: [
  { label: 'Order is displayed', visible: '[data-testid="order-card"]' },
  { label: 'Background order check completed', request: { method: 'GET', route: '/api/orders/:id', status: 200 } },
] });
```

Requests are checked on the step's page, within the app origin, since the previous checkpoint. Wait for the relevant UI state or response before calling `step` if your app works asynchronously. A missing call, a started but unfinished call, a failed request and an unexpected response have different evidence. Trace limits and disabled recording can leave a check unavailable. A page displaying the wrong data can still pass a visibility check. Select a meaningful element or use your existing Playwright assertions in the journey script.

For an OpenAPI document with inline operations, provide `app.openapi` as its parsed object. Reference an operation with `{ label: 'Queue returned', operationId: 'readQueue', status: 200 }`. Paths with whole-segment `{id}` parameters map to route patterns. Use the actual app-relative path, including any API prefix. By default the check accepts declared statuses, status classes or a declared default. Supply an explicit success status when the operation also declares error responses. Checks cover method, route, completion and response status. Add `contract: true` to compare the response with the JSON schema declared for that status. Only field names and types are kept. One response without a field does not prove that the field was removed. External references and server variables require your project's own contract tests.

To check which state is showing, use `{ state: 'choices' }` with `observe` on. See [One address, many states](states.md).

## Read the measurements

For a live backend that reports `Server-Timing`, add a phase name to `flow.trace.phases` and use `{ label: 'Queue lookup completed', request: { route: '/api/queue' }, phase: 'lookup', maxMs: 250 }`. Omit the budget to check observation alone. The check uses the server's own reported phase duration. A missing header or unavailable duration stays unverified. The live sign-up example checks its backend lookup this way.

Each step records elapsed time, browser-reported JavaScript heap usage and estimated storage used by the page origin where available. Storage can include browser-managed data for earlier steps in the same context. A missing reading is unavailable. View request duration and allow-listed Server-Timing phases in the request timeline. Fixture timing measures the browser and test response. Only a live run can supply evidence about an actual backend, and internal background work requires an observable result or an instrumented phase.

For a kiosk or fixed-screen app, define a named device with the native viewport and set `apps[].nativeDevice` to that name. Clear View uses that device for screen capture and journeys, keeps the viewport-height screenshot, and skips the mobile viewport meta-tag warning. See the [complete dispatch example](../examples/basic/fixture.config.mjs) for a 1280 × 720 display.
