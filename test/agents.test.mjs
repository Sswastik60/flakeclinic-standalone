import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { scout, diagnose, prepare, verify } from '../src/agents.mjs';

test('Agent Workflow Integration', async (t) => {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'fc-agents-test-'));
  const sampleDir = path.join(tmpBase, 'sample');
  const runDir = path.join(tmpBase, 'run');

  await fs.mkdir(sampleDir);
  await fs.mkdir(runDir);

  // Copy actual sample for tests via fs.cp
  await fs.cp('sample', sampleDir, { recursive: true });

  await t.test('diagnose() correctly identifies eligible scenarios', () => {
    const resultEligible = {
      payments: {
        classification: 'flaky',
        observations: [
          { delay: 10, ok: true },
          { delay: 90, ok: false }
        ]
      },
      invoice: { classification: 'deterministic' }
    };
    const diag1 = diagnose(resultEligible);
    assert.strictEqual(diag1.eligible, true);
    assert.strictEqual(diag1.invoiceDecision, 'QUARANTINE');

    const resultIneligible = {
      payments: {
        classification: 'clean',
        observations: [{ delay: 10, ok: true }]
      },
      invoice: { classification: 'clean' }
    };
    const diag2 = diagnose(resultIneligible);
    assert.strictEqual(diag2.eligible, false);
    assert.strictEqual(diag2.invoiceDecision, 'PASS');

    const nonLatencyFlaky = {
      payments: {
        classification: 'flaky',
        observations: [
          { delay: 10, ok: true },
          { delay: 10, ok: false }
        ]
      },
      invoice: { classification: 'clean' }
    };
    const diag3 = diagnose(nonLatencyFlaky);
    assert.strictEqual(diag3.eligible, false);
  });

  await t.test('prepare() applies patch and creates candidate', async () => {
    const diagnosis = { eligible: true };
    const patch = await prepare(sampleDir, runDir, diagnosis);

    assert.strictEqual(patch.proposed, true);
    assert.ok(patch.diff.includes('await payment.done;'));

    const candidateTestPath = path.join(runDir, 'candidate', 'payments.test.mjs');
    const content = await fs.readFile(candidateTestPath, 'utf8');

    assert.ok(!content.includes("node:timers/promises"), 'Import should be removed');
    assert.ok(content.includes('await payment.done;'), 'Delay should be replaced with done promise');
  });

  await t.test('prepare() refuses mismatched samples', async () => {
    const badSampleDir = path.join(tmpBase, 'bad-sample');
    await fs.mkdir(badSampleDir);
    await fs.writeFile(path.join(badSampleDir, 'payments.mjs'), '');
    await fs.writeFile(path.join(badSampleDir, 'payments.test.mjs'), 'no delay here');

    const diagnosis = { eligible: true };
    const patch = await prepare(badSampleDir, runDir, diagnosis);
    assert.strictEqual(patch.proposed, false);
  });

  await t.test('verify() returns HOLD with no runs if unproposed or empty delays', async () => {
    const v1 = await verify(runDir, null, [10]);
    assert.strictEqual(v1.decision, 'HOLD');
    const v2 = await verify(runDir, { proposed: true }, []);
    assert.strictEqual(v2.decision, 'HOLD');
  });

  // Clean up
  await fs.rm(tmpBase, { recursive: true, force: true });
});
