import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderForReader } from '../src/service.js';

test('reads one order and ignores an unknown one', async () => {
  assert.equal((await orderForReader('24')).status, 'shipped');
  assert.equal(await orderForReader('999'), null);
});
