import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issuesFor } from '../src/capture/checks.mjs';

const notFound = { status: 404, requestedUrl: 'http://localhost:3000/nope', finalUrl: 'http://localhost:3000/nope', inspection: { errorHit: 'page not found' },
  events: { console: ['Failed to load resource: the server responded with a status of 404 (Not Found)', 'TypeError: x is undefined'], requests: [] } };

test('a not-found page without expectStatus is reported as an error', () => {
  const kinds = issuesFor(notFound).map((i) => i.kind);
  assert.ok(kinds.includes('http') && kinds.includes('error-screen'));
});

test('expectStatus 404 accepts the status, its wording and its own failed-load message, but keeps other problems', () => {
  const issues = issuesFor({ ...notFound, expectStatus: 404 });
  assert.deepEqual(issues.map((i) => i.kind), ['console']);
  assert.match(issues[0].message, /TypeError/);
});

test('expectStatus reports a different status, including a 200', () => {
  const issues = issuesFor({ ...notFound, status: 200, inspection: {}, events: {}, expectStatus: 404 });
  assert.equal(issues[0].kind, 'http');
  assert.match(issues[0].message, /HTTP 200, expected 404/);
});

test('request failures keep timing and replace generic browser errors for the same status', () => {
  const message = '503 GET /api/queue';
  const timing = { firstMs: 20, lastMs: 90, count: 2 };
  const issues = issuesFor({ status: 200, events: {
    console: ['Failed to load resource: the server responded with a status of 503 (Unavailable)'],
    requests: [message], timing: new Map([['requests/' + message, timing]]),
  } });
  assert.deepEqual(issues, [{ kind: 'request', severity: 'warn', message, ...timing }]);
});
