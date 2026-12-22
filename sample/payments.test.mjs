import test from 'node:test';
import assert from 'node:assert';
import { setTimeout as delay } from 'node:timers/promises';
import { processPayment } from './payments.mjs';

test('payment completion', async () => {
  const payment = processPayment(100);

  await delay(50);

  assert.strictEqual(payment.status, 'success');
  assert.strictEqual(payment.amount, 100);
});
