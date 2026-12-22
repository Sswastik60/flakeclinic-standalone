import fs from 'node:fs/promises';
import path from 'node:path';
import { probe, classify } from './bench.mjs';

/**
 * scout(sampleDir) runs probe with a mix of payment latencies and invoice three times.
 */
export async function scout(sampleDir) {
  const paymentDelays = [0, 85, 8, 95, 20, 75];
  const paymentResults = [];
  // Bound concurrency to 2
  for (let i = 0; i < paymentDelays.length; i += 2) {
    const chunk = paymentDelays.slice(i, i + 2);
    const results = await Promise.all(chunk.map(async (d) => {
      const res = await probe(sampleDir, 'payments', d);
      return { ...res, delay: d };
    }));
    paymentResults.push(...results);
  }

  const invoiceResults = [];
  const invoiceRuns = [0, 0, 0];
  for (let i = 0; i < invoiceRuns.length; i += 2) {
    const chunk = invoiceRuns.slice(i, i + 2);
    const results = await Promise.all(chunk.map(() => probe(sampleDir, 'invoice', 0)));
    invoiceResults.push(...results);
  }

  return {
    payments: {
      classification: classify(paymentResults),
      passed: paymentResults.filter(r => r.ok).length,
      total: paymentResults.length,
      observations: paymentResults
    },
    invoice: {
      classification: classify(invoiceResults),
      passed: invoiceResults.filter(r => r.ok).length,
      total: invoiceResults.length,
      observations: invoiceResults
    }
  };
}

/**
 * diagnose(scoutResult) returns {eligible, cause, invoiceDecision}.
 */
export function diagnose(scoutResult) {
  const { payments, invoice } = scoutResult;

  const obs = payments.observations || [];
  const fast = obs.filter(o => o.delay <= 50);
  const slow = obs.filter(o => o.delay > 50);

  const matchesLatencyPattern = fast.length > 0 && slow.length > 0 &&
    fast.every(o => o.ok) && slow.every(o => !o.ok);

  const eligible = payments.classification === 'flaky' && matchesLatencyPattern;

  let invoiceDecision = 'HOLD';
  if (invoice.classification === 'deterministic') {
    invoiceDecision = 'QUARANTINE';
  } else if (invoice.classification === 'clean') {
    invoiceDecision = 'PASS';
  }

  return {
    eligible,
    cause: eligible
      ? 'Latency-dependent flake in payments detected.'
      : `Ineligible: payments is ${payments.classification}, pattern match: ${matchesLatencyPattern}`,
    invoiceDecision
  };
}

/**
 * prepare(sampleDir, runDir, diagnosis) proposes a minimal edit in runDir/candidate.
 */
export async function prepare(sampleDir, runDir, diagnosis) {
  if (!diagnosis || !diagnosis.eligible) {
    return { proposed: false, reason: 'Diagnosis not eligible for automated fix.' };
  }

  const testPath = path.join(sampleDir, 'payments.test.mjs');
  const codePath = path.join(sampleDir, 'payments.mjs');

  const testContent = (await fs.readFile(testPath, 'utf8')).replace(/\r\n/g, '\n');
  const codeContent = await fs.readFile(codePath, 'utf8');

  const timerImport = "import { setTimeout as delay } from 'node:timers/promises';";
  const waitLine = "await delay(50);";
  const assert1 = "assert.strictEqual(payment.status, 'success');";
  const assert2 = "assert.strictEqual(payment.amount, 100);";

  const lines = testContent.split('\n').map(l => l.trim());
  const count = (s) => lines.filter(l => l === s).length;

  const hasDisabled = testContent.includes('.skip') || testContent.includes('.todo') ||
                      testContent.includes('//') || testContent.includes('/*');

  const isValid = count(timerImport) === 1 &&
                  count(waitLine) === 1 &&
                  count(assert1) === 1 &&
                  count(assert2) === 1 &&
                  !hasDisabled &&
                  testContent.includes('processPayment(100)');

  if (!isValid) {
    return { proposed: false, reason: 'Sample source does not match expected flaky pattern.' };
  }

  const candidateDir = path.join(runDir, 'candidate');
  await fs.mkdir(candidateDir, { recursive: true });

  await fs.writeFile(path.join(candidateDir, 'payments.mjs'), codeContent);

  const patchedTest = testContent.split('\n')
    .filter(l => l.trim() !== timerImport)
    .join('\n')
    .replace(waitLine, 'await payment.done;');

  await fs.writeFile(path.join(candidateDir, 'payments.test.mjs'), patchedTest);

  return {
    proposed: true,
    reason: 'Replaced arbitrary 50ms delay with deterministic await on payment.done.',
    diff: `- ${timerImport}\n- ${waitLine}\n+ await payment.done;`
  };
}

/**
 * verify(runDir, patch, delays) runs probe on the candidate.
 */
export async function verify(runDir, patch, delays) {
  if (!patch || !patch.proposed || !delays || delays.length === 0) {
    return { passed: 0, total: 0, observations: [], decision: 'HOLD' };
  }

  const candidateDir = path.join(runDir, 'candidate');
  const observations = [];

  for (let i = 0; i < delays.length; i += 2) {
    const chunk = delays.slice(i, i + 2);
    const results = await Promise.all(chunk.map(d => probe(candidateDir, 'payments', d)));
    observations.push(...results);
  }

  const passed = observations.filter(o => o.ok).length;
  const total = observations.length;
  const allPassed = total > 0 && passed === total;

  return {
    passed,
    total,
    observations,
    decision: allPassed ? 'REVIEW' : 'HOLD'
  };
}
