import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { runShift } from './shift.mjs';

function printUsage() {
  console.log(`Usage:
  node src/cli.mjs run [--dir <runDir>] [--sample <sampleDir>] [--hours <n>] [--interval <ms>] [--proof <n>] [--stall]
  node src/cli.mjs resume <runDir> [--sample <sampleDir>]
  node src/cli.mjs status <runDir>`);
}

function parseRunArgs(args) {
  const options = {
    dir: null,
    sample: null,
    hours: 0,
    intervalMs: 120000,
    proofRuns: 20,
    stall: false,
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    switch (a) {
      case '--dir':
        options.dir = args[++i];
        break;
      case '--sample':
        options.sample = args[++i];
        break;
      case '--hours':
        options.hours = Number(args[++i]);
        break;
      case '--interval':
        options.intervalMs = Number(args[++i]);
        break;
      case '--proof':
        options.proofRuns = Number(args[++i]);
        break;
      case '--stall':
        options.stall = true;
        break;
      default:
        throw new Error(`Unknown option: ${a}`);
    }
  }
  return options;
}

async function statusCommand(runDirArg) {
  const runDir = path.resolve(runDirArg);
  const statePath = path.join(runDir, 'state.json');
  const raw = await readFile(statePath, 'utf8');
  const state = JSON.parse(raw);
  const results = Array.isArray(state.results) ? state.results : [];
  const last = results[results.length - 1] ?? null;
  const summary = {
    id: state.id,
    status: state.status,
    hours: state.hours,
    recoveries: state.recoveries,
    cycles: results.length,
    lastDecision: last?.decision ?? null,
    invoiceDecision: last?.invoiceDecision ?? null,
    completedAt: state.completedAt ?? null,
  };
  console.log(JSON.stringify(summary));
}

async function main() {
  const [, , command, ...rest] = process.argv;

  if (!command) {
    printUsage();
    process.exitCode = 1;
    return;
  }

  const defaultSample = path.resolve(process.cwd(), 'sample');

  if (command === 'run') {
    const opts = parseRunArgs(rest);
    const runDir = opts.dir ? path.resolve(opts.dir) : path.resolve(process.cwd(), 'runs', `shift-${Date.now()}`);
    const sampleDir = opts.sample ? path.resolve(opts.sample) : defaultSample;

    await runShift({
      runDir,
      sampleDir,
      hours: opts.hours,
      intervalMs: opts.intervalMs,
      proofRuns: opts.proofRuns,
      pauseBeforeVerify: opts.stall,
      onEvent: (rec) => console.log(JSON.stringify(rec)),
    });
  } else if (command === 'resume') {
    if (rest.length < 1) {
      console.error('Missing <runDir> for resume');
      printUsage();
      process.exitCode = 1;
      return;
    }
    const runDir = path.resolve(rest[0]);
    let sampleDir = defaultSample;
    if (rest[1] === '--sample' && rest[2]) {
      sampleDir = path.resolve(rest[2]);
    }
    await runShift({
      runDir,
      sampleDir,
      resume: true,
      onEvent: (rec) => console.log(JSON.stringify(rec)),
    });
  } else if (command === 'status') {
    if (rest.length < 1) {
      console.error('Missing <runDir> for status');
      printUsage();
      process.exitCode = 1;
      return;
    }
    await statusCommand(rest[0]);
  } else {
    console.error(`Unknown command: ${command}`);
    printUsage();
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
