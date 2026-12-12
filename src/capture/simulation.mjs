import { createHash } from 'node:crypto';
// Fixtures are explicit public test responses. Only method and pathname choose a fixture.
export function checkFixtures(fixtures) {
  if (!Array.isArray(fixtures) || !fixtures.length) throw new Error('Provide at least one fixture response.');
  const routes = new Set();
  for (const fixture of fixtures) {
    if (!fixture || !/^\/(?!\/)[^?#]*$/.test(fixture.path) || !/^[A-Z]+$/.test(fixture.method ?? 'GET')) throw new Error('A fixture needs a pathname and an uppercase HTTP method.');
    const key = (fixture.method ?? 'GET') + ' ' + fixture.path;
    if (routes.has(key)) throw new Error('Duplicate fixture route: ' + key);
    routes.add(key);
    if (fixture.status != null && (!Number.isInteger(fixture.status) || fixture.status < 200 || fixture.status > 599)) throw new Error('Invalid fixture response status.');
    if (fixture.body != null && typeof fixture.body !== 'string' && !(fixture.body instanceof Uint8Array)) throw new Error('A fixture body must be text or bytes. Use json for JSON responses.');
    if ('json' in fixture && 'body' in fixture) throw new Error('Choose body or json in a fixture response.');
    if (fixture.delayMs != null && !(fixture.delayMs >= 0 && fixture.delayMs <= 60000)) throw new Error('A fixture delay must be between 0 and 60,000 ms.');
  }
}

/** Named states for a fixture app: each replaces some responses, or adds a delay, a hang or a lost connection. */
export function checkScenarios(scenarios, app) {
  if (!app.fixtures) throw new Error(`Scenarios need fixture responses. Add fixtures to ${app.name}.`);
  for (const [id, s] of Object.entries(scenarios)) {
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) || !s || typeof s !== 'object') throw new Error('Name each scenario with lowercase letters, numbers and hyphens.');
    if (s.fixtures) checkFixtures(s.fixtures);
    if (s.visible != null && typeof s.visible !== 'string') throw new Error(`Scenario "${id}" needs a selector in visible.`);
    if (s.delayMs != null && !(s.delayMs >= 0 && s.delayMs <= 60000)) throw new Error('A scenario delay must be between 0 and 60,000 ms.');
  }
}

export function appInScenario(app, id) {
  if (!id) return app;
  const s = app?.scenarios && Object.hasOwn(app.scenarios, id) ? app.scenarios[id] : null;
  if (!s) throw new Error(`${app?.name ?? 'This app'} has no scenario called "${id}".${app?.scenarios ? ` Choose ${Object.keys(app.scenarios).join(', ')}.` : ''}`);
  const key = (f) => (f.method ?? 'GET') + ' ' + f.path;
  const replaced = new Map((s.fixtures ?? []).map((f) => [key(f), f]));
  // Delays and lost connections apply to data. The page itself still loads, as it would from a cache.
  const isPage = (f) => /html|javascript|css|image|font/.test(f.contentType ?? '');
  const base = [...app.fixtures.map((f) => replaced.get(key(f)) ?? f), ...(s.fixtures ?? []).filter((f) => !app.fixtures.some((b) => key(b) === key(f)))];
  return { ...app, scenario: id, expected: s.visible ? { visible: s.visible, label: s.label ?? id } : null, fixtures: base.map((f) => (isPage(f) || !(s.delayMs || s.offline) ? f : { ...f, ...(s.delayMs ? { delayMs: s.delayMs } : {}), ...(s.offline ? { fail: true } : {}) })) };
}
/** Identity of a scenario's inputs, so a saved result can be recognised as out of date. */
export const scenarioVersion = (app, id) => createHash('sha256').update(JSON.stringify((({ fixtures, expected }) => [fixtures, expected])(appInScenario(app, id)), (k, v) => (typeof v === 'function' ? undefined : v instanceof Uint8Array ? Buffer.from(v).toString('base64') : v))).digest('hex').slice(0, 12);

export async function attachFixtures(context, app) {
  const origin = new URL(app.baseUrl).origin;
  const responses = new Map(app.fixtures.map((f) => [(f.method ?? 'GET') + ' ' + f.path, f]));
  const unmatched = new Set();
  await context.routeWebSocket('**/*', (socket) => socket.close());
  await context.route('**/*', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const fixture = url.origin === origin && responses.get(req.method() + ' ' + url.pathname);
    if (!fixture) {
      if (url.pathname !== '/favicon.ico' && unmatched.size < 50) unmatched.add(`${req.method()} ${url.origin === origin ? url.pathname : 'another site'}`);
      return route.abort('blockedbyclient');
    }
    if (fixture.fail) return route.abort('internetdisconnected');
    if (fixture.hang) return undefined; // stays pending until the page closes
    if (fixture.delayMs) await new Promise((resolve) => setTimeout(resolve, fixture.delayMs));
    const json = Object.hasOwn(fixture, 'json');
    const body = fixture.body instanceof Uint8Array ? Buffer.from(fixture.body) : fixture.body;
    const sent = route.fulfill({
      status: fixture.status ?? 200, contentType: fixture.contentType ?? (json ? 'application/json' : 'text/plain'),
      body: json ? JSON.stringify(fixture.json) : body ?? '',
    });
    return fixture.delayMs ? sent.catch(() => {}) : sent; // the page may close during a delay
  });
  return unmatched;
}

// Match OpenAPI response status declarations; payloads never enter the trace.
export function apiOperations(schema) {
  const operations = new Map();
  for (const [path, pathItem] of Object.entries(schema?.paths ?? {})) {
    const route = path.replace(/\{([\w]+)\}/g, ':$1');
    for (const [method, operation] of Object.entries(pathItem)) {
      if (!/^(get|post|put|patch|delete|head|options|trace)$/i.test(method) || !operation?.operationId) continue;
      if (operations.has(operation.operationId)) throw new Error('Duplicate OpenAPI operationId: ' + operation.operationId);
      const schemas = Object.fromEntries(Object.entries(operation.responses ?? {}).flatMap(([status, r]) => { const body = r?.content?.['application/json']?.schema; return body ? [[status, body]] : []; }));
      operations.set(operation.operationId, { route, method: method.toUpperCase(), statuses: Object.keys(operation.responses ?? {}), ...(Object.keys(schemas).length ? { schemas, document: schema } : {}) });
    }
  }
  return operations;
}

async function checkPhase(trace, calls, name, maxMs) {
  if (!trace.phaseAllowed(name)) return ['unavailable', 'Server phase is outside the trace allow-list'];
  await trace.readPhases();
  const phases = calls.map((call) => call.phases.find((phase) => phase.name === name));
  if (phases.some((phase) => !phase)) return ['unavailable', 'The server did not report this phase for every call'];
  if (maxMs == null) return ['passed', 'Server reported ' + name];
  if (phases.some((phase) => phase.durationMs == null)) return ['unavailable', 'Server did not report phase duration'];
  const longest = Math.max(...phases.map((phase) => phase.durationMs));
  return [longest <= maxMs ? 'passed' : 'failed', name + ' took up to ' + longest + ' ms (limit ' + maxMs + ' ms)'];
}

export async function stepChecks(page, expectations, trace, operations, atMs) {
  const checks = [];
  for (const expected of expectations) {
    let verdict, calls = null, rule = null, wantedStatuses = null, contract = null;
    if (expected.visible) {
      const visible = await page.locator(expected.visible).first().isVisible().catch(() => null);
      verdict = visible == null ? ['unavailable', 'Element could not be inspected'] : visible ? ['passed', 'Element is visible'] : ['failed', 'Element is missing or hidden'];
    } else {
      const api = operations.get(expected.operationId);
      rule = api ?? expected.request;
      if (!rule) verdict = ['unavailable', 'API expectation is undefined'];
      else if (!trace) verdict = ['unavailable', 'Request recording is disabled'];
      else {
        calls = trace.matching(rule.route, rule.method ?? 'GET');
        if (!calls.length) verdict = trace.dropped ? ['unavailable', 'Request recording limit reached'] : ['failed', 'Expected call did not start in this step'];
        else {
          const statuses = api?.statuses ?? [String(rule.status ?? 200)];
          wantedStatuses = expected.status == null ? statuses : [String(expected.status)];
          const observed = calls.map((r) => r.outcome === 'finished' ? r.status : [r.status, r.outcome].filter(Boolean).join(' ')).join(', ');
          const matches = (r) => r.outcome === 'finished' && r.status != null && (expected.status == null || expected.status === r.status) && (statuses.includes(String(r.status)) || statuses.includes(Math.floor(r.status / 100) + 'XX') || statuses.includes('default'));
          const wanted = expected.status == null ? statuses.join(', ') : expected.status + ' within ' + statuses.join(', ');
          if (!calls.every(matches)) verdict = ['failed', 'Expected a completed call (' + wanted + '), observed ' + observed];
          else if (expected.contract) {
            await trace.readPhases();
            const results = calls.map((r) => trace.shapeOf?.(r) ?? null);
            if (results.some((r) => r == null)) verdict = ['unavailable', 'No response schema is declared for this status'];
            else {
              contract = results.flat().slice(0, 10);
              verdict = contract.length ? ['failed', contract[0].observed === 'missing' ? `"${contract[0].field}" is missing. The contract expects ${contract[0].expected}` : `"${contract[0].field}" is ${contract[0].observed}. The contract expects ${contract[0].expected}`] : ['passed', 'Declared fields have the expected types'];
            }
          } else if (expected.phase) verdict = await checkPhase(trace, calls, expected.phase, expected.maxMs);
          else verdict = ['passed', 'Observed HTTP ' + observed];
        }
      }
    }
    checks.push({
      label: expected.label, outcome: verdict[0], detail: verdict[1], atMs, kind: expected.visible ? 'visible' : 'request',
      ...(rule ? { expected: { method: rule.method ?? 'GET', route: rule.route, statuses: wantedStatuses ?? (expected.status != null ? [String(expected.status)] : rule.statuses ?? [String(rule.status ?? 200)]) }, observed: (calls ?? []).slice(0, 10).map((r) => ({ status: r.status ?? null, outcome: r.outcome, durationMs: r.durationMs ?? null })) } : {}),
      ...(contract?.length ? { contract } : {}),
    });
  }
  return checks;
}

export async function stepResources(page) {
  return page.evaluate(async () => {
    const usage = await navigator.storage?.estimate?.().catch(() => null);
    return { heapBytes: performance.memory?.usedJSHeapSize ?? null, storageBytes: usage?.usage ?? null };
  }).catch(() => ({ heapBytes: null, storageBytes: null }));
}
