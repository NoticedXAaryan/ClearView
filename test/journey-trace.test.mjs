import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { recordJourney, serverPhases } from '../src/capture/journey-trace.mjs';

test('journey traces keep route labels, allowed phases and timing without carrying request values', async () => {
  const trace = recordJourney('http://localhost:4455', { routes: ['/api/orders/:id'], phases: ['lookup'] });
  const page = new EventEmitter();
  trace.attach(page);
  const other = { url: () => 'http://localhost:4495/api/orders/value', resourceType: () => 'fetch' };
  const req = {
    url: () => 'http://localhost:4455/api/orders/sample-private-id?token=fake-test-only',
    resourceType: () => 'fetch',
    method: () => 'GET',
  };
  page.emit('request', other);
  page.emit('request', req);
  page.emit('response', {
    request: () => req,
    status: () => 200,
    headerValue: async (name) => {
      assert.equal(name, 'server-timing');
      return 'lookup;dur=4.5;desc="sample-private-value, ignored", cache;dur=1';
    },
  });
  const first = trace.checkpoint();
  page.emit('requestfinished', req);
  const steps = await trace.finish([first, trace.checkpoint()]);
  assert.equal(steps[1].requests.length, 0);
  const [request] = steps[0].requests;
  assert.equal(request.route, '/api/orders/:id');
  assert.equal(request.outcome, 'finished');
  assert.equal(request.status, 200);
  assert.deepEqual(request.phases, [{ name: 'lookup', durationMs: 4.5 }]);
  assert.doesNotMatch(JSON.stringify(steps), /fake-test-only|sample-private/);
});

test('server timing accepts names without a duration and ignores quoted descriptions', () => {
  const phases = serverPhases('cache;desc="ignore, lookup;dur=999", lookup;dur=1.2', new Set(['cache', 'lookup']));
  assert.deepEqual(phases, [{ name: 'cache', durationMs: null }, { name: 'lookup', durationMs: 1.2 }]);
});
