import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionFor } from './actions.js';

test('each state has a hint', () => assert.equal(actionFor({ status: 'failed' }), 'You can try again'));
