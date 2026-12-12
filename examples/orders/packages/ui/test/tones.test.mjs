import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toneFor } from '../src/tones.js';

test('each status has a tone', () => {
  assert.equal(toneFor('failed'), 'bad');
  assert.equal(toneFor('something new'), 'calm');
});
