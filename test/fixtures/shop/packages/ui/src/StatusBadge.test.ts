import { test } from 'node:test';
import { StatusBadge } from './StatusBadge';
test('badge shows its status', () => { StatusBadge('paid'); });
