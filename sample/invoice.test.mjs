import test from 'node:test';
import assert from 'node:assert';
import { calculateTotal } from './invoice.mjs';

test('invoice calculation', () => {
  const price = 10;
  const quantity = 2;
  const expected = 20;
  const actual = calculateTotal(price, quantity);

  assert.strictEqual(actual, expected, `Expected ${expected}, got ${actual}`);
});
