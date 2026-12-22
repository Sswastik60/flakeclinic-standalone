import test from 'node:test';
import assert from 'node:assert/strict';
import { probe, classify } from '../src/bench.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sampleDir = path.resolve(__dirname, '../sample');

test('probe results', async () => {
  const p0 = await probe(sampleDir, 'payments', 0);
  assert.strictEqual(p0.ok, true, 'Payments at 0ms should pass');

  const p80 = await probe(sampleDir, 'payments', 80);
  assert.strictEqual(p80.ok, false, 'Payments at 80ms should fail');

  const inv = await probe(sampleDir, 'invoice', 0);
  assert.strictEqual(inv.ok, false, 'Invoice should fail due to bug');
});

test('invalid suite rejected', async () => {
  await assert.rejects(probe(sampleDir, 'invalid', 0), /Invalid suite/);
});

test('classify results', () => {
  assert.strictEqual(classify([{ ok: true }, { ok: true }]), 'clean');
  assert.strictEqual(classify([{ ok: false }, { ok: false }]), 'deterministic');
  assert.strictEqual(classify([{ ok: true }, { ok: false }]), 'flaky');
});

test('empty classification rejected', () => {
  assert.throws(() => classify([]), /Empty input/);
  assert.throws(() => classify(null), /Empty input/);
});
