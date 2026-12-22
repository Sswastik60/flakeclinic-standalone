import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { runShift } from '../src/shift.mjs';

let tempRoot;

beforeEach(async () => {
  tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'flakeclinic-test-'));
});

afterEach(async () => {
  await fs.rm(tempRoot, { recursive: true, force: true });
});

async function copySample() {
  const src = path.resolve('sample');
  const dest = path.join(tempRoot, 'sample');
  await fs.cp(src, dest, { recursive: true });
  return dest;
}

function makeRunDir() {
  return path.join(tempRoot, 'run');
}

async function readJson(filePath) {
  const data = await fs.readFile(filePath, 'utf8');
  return JSON.parse(data);
}

/* ---------- Test 1: Single-cycle real Omega workflow ---------- */
test('single-cycle Omega workflow completes with expected results', async () => {
  const sampleDir = await copySample();
  const runDir = makeRunDir();
  const paymentsTest = path.join(sampleDir, 'payments.test.mjs');
  const originalSource = await fs.readFile(paymentsTest, 'utf8');

  const result = await runShift({
    runDir,
    sampleDir,
    hours: 0,
    proofRuns: 6,
  });

  assert.equal(result.status, 'complete');
  assert.equal(result.results.length, 1);
  const res = result.results[0];
  assert.equal(res.passed, 6);
  assert.equal(res.total, 6);
  assert.equal(res.decision, 'REVIEW');
  assert.equal(res.invoiceDecision, 'QUARANTINE');

  const omegaPath = path.join(runDir, 'omega-1.json');
  const omega = await readJson(omegaPath);
  const nodes = omega.state?.nodes;
  assert.ok(nodes?.scout?.content);
  assert.ok(nodes?.diagnose?.content);
  assert.ok(nodes?.prepare?.content);
  assert.ok(nodes?.verify?.content);

  const afterSource = await fs.readFile(paymentsTest, 'utf8');
  assert.equal(afterSource, originalSource);
});

/* ---------- Test 2: SIGKILL mid-verify & Omega checkpoint resume ---------- */
test('SIGKILL during verify checkpoint and resume works', async () => {
  const sampleDir = await copySample();
  const runDir = makeRunDir();

  const child = spawn(
    process.execPath,
    [
      path.resolve('src/cli.mjs'),
      'run',
      '--dir',
      runDir,
      '--sample',
      sampleDir,
      '--hours',
      '0',
      '--proof',
      '4',
      '--stall',
    ],
    {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  try {
    let buffer = '';
    const stallPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for stall event')), 15000);
      child.stdout.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          const rec = JSON.parse(line);
          if (rec.event === 'stall') {
            clearTimeout(timer);
            resolve();
            return;
          }
        }
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Child exited early with code ${code}`));
      });
    });

    await stallPromise;
    child.kill('SIGKILL');
    await new Promise((r) => child.once('close', r));
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
    }
  }

  const omegaPath = path.join(runDir, 'omega-1.json');
  const omega = await readJson(omegaPath);
  assert.ok(Array.isArray(omega.nextNodeIds));
  assert.ok(omega.nextNodeIds.includes('verify'));

  const events = [];
  const resumeResult = await runShift({
    runDir,
    sampleDir,
    resume: true,
    onEvent: (e) => events.push(e),
  });

  assert.ok(events.some((e) => e.event === 'resume'), 'expected a resume event');
  const agentStarts = events.filter((e) => e.event === 'agent_start').map((e) => e.agent);
  assert.ok(agentStarts.includes('verify'), 'verify should start on resume');
  assert.ok(!agentStarts.includes('scout'), 'scout should not restart');
  assert.ok(!agentStarts.includes('diagnose'), 'diagnose should not restart');
  assert.ok(!agentStarts.includes('prepare'), 'prepare should not restart');

  assert.equal(resumeResult.status, 'complete');
  assert.equal(resumeResult.recoveries, 1);
  assert.equal(resumeResult.latest?.verification?.decision, 'REVIEW');
  assert.equal(resumeResult.latest?.verification?.passed, 4);
});

/* ---------- Test 3: Resume of already completed shift ---------- */
test('resuming a completed shift returns unchanged state with no events', async () => {
  const sampleDir = await copySample();
  const runDir = makeRunDir();

  const first = await runShift({
    runDir,
    sampleDir,
    hours: 0,
    proofRuns: 2,
  });

  const events = [];
  const second = await runShift({
    runDir,
    sampleDir,
    resume: true,
    onEvent: (e) => events.push(e),
  });

  assert.equal(events.length, 0);
  assert.equal(second.recoveries, 0);
  assert.equal(second.completedAt, first.completedAt);
});

/* ---------- Test 4: Refuse reuse of initialized runDir without resume ---------- */
test('runShift rejects reuse of existing runDir when resume is false', async () => {
  const sampleDir = await copySample();
  const runDir = makeRunDir();

  await runShift({
    runDir,
    sampleDir,
    hours: 0,
    proofRuns: 1,
  });

  await assert.rejects(
    () =>
      runShift({
        runDir,
        sampleDir,
        resume: false,
      }),
    /already contains a saved shift/i
  );
});

/* ---------- Test 5: Dead lock reclaim ---------- */
test('runShift removes stale shift.lock and proceeds', async () => {
  const sampleDir = await copySample();
  const runDir = makeRunDir();

  await fs.mkdir(runDir, { recursive: true });
  const lockPath = path.join(runDir, 'shift.lock');
  await fs.writeFile(lockPath, '99999999\n', 'utf8');

  const result = await runShift({
    runDir,
    sampleDir,
    hours: 0,
    proofRuns: 1,
  });

  assert.equal(result.status, 'complete');
  await assert.rejects(() => fs.access(lockPath), { code: 'ENOENT' });
});
