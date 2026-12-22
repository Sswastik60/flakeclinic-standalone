import { appendFileSync } from 'node:fs';
import { mkdir, readFile, writeFile, rename, unlink, stat } from 'node:fs/promises';
import path from 'node:path';
import { runCycle } from './workflow.mjs';

async function ensureRunDir(runDir) {
  await mkdir(runDir, { recursive: true });
}

async function acquireLock(lockPath) {
  try {
    await writeFile(lockPath, `${process.pid}\n`, { flag: 'wx' });
    return;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const txt = await readFile(lockPath, 'utf8');
    const pid = txt.trim();
    if (!/^\d+$/.test(pid)) {
      throw new Error('Lock file is indeterminate');
    }
    const targetPid = Number(pid);
    try {
      process.kill(targetPid, 0);
      // Still alive
      throw new Error(`Lock held by live process ${targetPid}`);
    } catch (checkErr) {
      if (checkErr.code === 'ESRCH') {
        // Process does not exist – reclaim lock
        await unlink(lockPath);
        await writeFile(lockPath, `${process.pid}\n`, { flag: 'wx' });
        return;
      }
      // Any other error (including EPERM) re‑throw
      throw checkErr;
    }
  }
}

async function releaseLock(lockPath) {
  try {
    const txt = await readFile(lockPath, 'utf8');
    if (txt.trim() === String(process.pid)) {
      await unlink(lockPath);
    }
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    // ignore missing lock file
  }
}

async function saveState(statePath, state) {
  const tmp = `${statePath}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
  await rename(tmp, statePath);
}

async function loadState(statePath) {
  const txt = await readFile(statePath, 'utf8');
  return JSON.parse(txt);
}

async function fileExists(p) {
  try {
    await stat(p);
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}

// deterministic delays between 0 and 120 ms, inclusive, covering both ends
function buildDelays(cycle, proofRuns) {
  if (proofRuns <= 1) return [0];
  const delays = [];
  for (let i = 0; i < proofRuns; i++) {
    const val = Math.round((i * 120) / (proofRuns - 1));
    delays.push(val);
  }
  return delays;
}

export async function runShift({
  runDir,
  sampleDir,
  hours = 0,
  intervalMs = 120000,
  resume = false,
  pauseBeforeVerify = false,
  proofRuns = 20,
  onEvent = () => {}
}) {
  const lockPath = path.join(runDir, 'shift.lock');
  const statePath = path.join(runDir, 'state.json');
  const eventsPath = path.join(runDir, 'events.jsonl');

  const emit = (eventName, data = {}) => {
    const record = {
      at: new Date().toISOString(),
      event: eventName,
      shift: path.basename(runDir),
      pid: process.pid,
      ...data
    };
    appendFileSync(eventsPath, JSON.stringify(record) + '\n', 'utf8');
    onEvent(record);
  };

  await ensureRunDir(runDir);
  await acquireLock(lockPath);
  try {
    let state;

    if (resume) {
      state = await loadState(statePath);
      if (state.status === 'complete') {
        return state;
      }
      state.recoveries = (state.recoveries ?? 0) + 1;
      await saveState(statePath, state);
      emit('shift_resume', { pid: process.pid });
    } else {
      if (await fileExists(statePath)) {
        throw new Error('Run directory already contains a saved shift');
      }
      const startedAt = new Date().toISOString();
      const startedAtMs = Date.now();
      const deadline =
        hours > 0
          ? new Date(startedAtMs + hours * 3600000).toISOString()
          : null;

      state = {
        id: path.basename(runDir),
        startedAt,
        deadline,
        status: 'running',
        hours,
        intervalMs,
        proofRuns,
        recoveries: 0,
        results: [],
        latest: null,
        completedAt: null
      };
      await saveState(statePath, state);
      emit('shift_start', {});
    }

    while (true) {
      // Completion check before new cycle
      if (
        state.results.length > 0 &&
        (state.hours === 0 ||
          (state.deadline &&
            Date.parse(state.results[state.results.length - 1].at) >=
              Date.parse(state.deadline)))
      ) {
        state.status = 'complete';
        state.completedAt = new Date().toISOString();
        await saveState(statePath, state);
        emit('shift_complete', { completedAt: state.completedAt });
        return state;
      }

      // Initialise next cycle if none active
      if (!state.activeCycle) {
        const cycleNumber = state.results.length + 1;
        const delays = buildDelays(cycleNumber, state.proofRuns);
        state.activeCycle = { cycle: cycleNumber, delays };
        await saveState(statePath, state);
        emit('cycle_start', { cycle: cycleNumber });
      }

      const { cycle, delays } = state.activeCycle;

      const cycleResult = await runCycle({
        runDir,
        sampleDir,
        cycle,
        delays,
        emit,
        pauseBeforeVerify: resume ? false : pauseBeforeVerify
      });

      const row = {
        cycle,
        at: new Date().toISOString(),
        passed: cycleResult.verification.passed,
        total: cycleResult.verification.total,
        decision: cycleResult.verification.decision,
        invoiceDecision: cycleResult.diagnosis.invoiceDecision
      };

      state.results.push(row);
      state.latest = cycleResult;
      delete state.activeCycle;
      await saveState(statePath, state);
      emit('cycle_done', row);

      // Completion after this cycle
      if (state.hours === 0 || (state.deadline && Date.parse(row.at) >= Date.parse(state.deadline))) {
        state.status = 'complete';
        state.completedAt = new Date().toISOString();
        await saveState(statePath, state);
        emit('shift_complete', { completedAt: state.completedAt });
        return state;
      }

      // Compute wait time
      let waitMs = 0;
      const now = Date.now();
      const rowTime = Date.parse(row.at);
      const nextTarget = rowTime + state.intervalMs;
      if (state.deadline) {
        const deadlineMs = Date.parse(state.deadline);
        waitMs = Math.max(0, Math.min(nextTarget, deadlineMs) - now);
      } else {
        waitMs = Math.max(0, nextTarget - now);
      }

      if (waitMs > 0) {
        emit('wait', { waitMs });
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  } finally {
    await releaseLock(lockPath);
  }
}