import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  AgentWorkflowRunner,
  OmegaRuntime,
  ToolRegistry,
  ProviderRegistry,
  echoModel,
  tool,
  defineWorkflow,
  inputStep,
  toolStep,
  outputStep,
} from '@future-agi/omega-core';
import { scout, diagnose, prepare, verify } from './agents.mjs';

/**
 * Run a single FlakeClinic Omega 1.5.0 workflow cycle with durable atomic checkpoints.
 *
 * @param {Object} params
 * @param {string} params.sampleDir - Absolute path to the sample repository.
 * @param {string} params.runDir - Absolute path to the owned run directory.
 * @param {number} params.cycle - Positive integer (1-based) identifying the cycle.
 * @param {number[]} params.delays - Verification delay values (ms).
 * @param {function(string,object):void} params.emit - Synchronous event emitter.
 * @param {boolean} [params.pauseBeforeVerify=false] - Stall inside verify before finishing (never on resume).
 * @returns {Promise<{scout:object,diagnosis:object,patch:object,verification:object}>}
 */
export async function runCycle({
  sampleDir,
  runDir,
  cycle,
  delays,
  emit = () => {},
  pauseBeforeVerify = false,
}) {
  if (!Number.isInteger(cycle) || cycle <= 0) {
    throw new Error(`Invalid cycle value "${cycle}": must be a positive integer`);
  }

  await mkdir(runDir, { recursive: true });
  const checkpointPath = path.join(runDir, `omega-${cycle}.json`);

  async function loadCheckpoint() {
    try {
      const data = await readFile(checkpointPath, 'utf8');
      return JSON.parse(data);
    } catch (err) {
      if (err?.code === 'ENOENT') return null;
      throw err;
    }
  }

  const existingCp = await loadCheckpoint();

  if (existingCp && existingCp.state?.nodes?.verify?.content !== undefined) {
    const nodes = existingCp.state.nodes;
    return {
      scout: nodes.scout?.content,
      diagnosis: nodes.diagnose?.content,
      patch: nodes.prepare?.content,
      verification: nodes.verify?.content,
    };
  }

  const isResuming =
    Boolean(existingCp) &&
    Array.isArray(existingCp.nextNodeIds) &&
    existingCp.nextNodeIds.length > 0;

  let writeChain = Promise.resolve();
  let latestCp = existingCp;

  const persistCheckpoint = (cp) => {
    latestCp = cp;
    writeChain = writeChain.then(async () => {
      const tempPath = `${checkpointPath}.tmp`;
      await writeFile(tempPath, JSON.stringify(cp), 'utf8');
      await rename(tempPath, checkpointPath);
      emit('checkpoint', {
        cycle,
        superstep: cp.superstep,
        completed: cp.completedNodeIds,
        next: cp.nextNodeIds,
      });
    });
    return writeChain;
  };

  const scoutTool = tool({
    name: 'scout',
    description: 'Probe sample suites in isolated child processes.',
    inputSchema: { item: { type: 'object' } },
    execute: async () => {
      emit('agent_start', { cycle, agent: 'scout' });
      return await scout(sampleDir);
    },
  });

  const diagnoseTool = tool({
    name: 'diagnose',
    description: 'Classify flaky latency races vs deterministic failures.',
    inputSchema: { item: { type: 'object' } },
    execute: async ({ item }) => {
      emit('agent_start', { cycle, agent: 'diagnose' });
      return diagnose(item);
    },
  });

  const prepareTool = tool({
    name: 'prepare',
    description: 'Write minimal candidate patch in isolated runDir/candidate.',
    inputSchema: { item: { type: 'object' } },
    execute: async ({ item }) => {
      emit('agent_start', { cycle, agent: 'prepare' });
      return await prepare(sampleDir, runDir, item);
    },
  });

  const verifyTool = tool({
    name: 'verify',
    description: 'Run bounded multi-latency verification on candidate patch.',
    inputSchema: { item: { type: 'object' } },
    execute: async ({ item }) => {
      emit('agent_start', { cycle, agent: 'verify' });
      if (pauseBeforeVerify && !isResuming) {
        // Ensure prior prepare checkpoint is durably on disk before signaling stall.
        await writeChain;
        emit('stall', { cycle, agent: 'verify' });
        await new Promise(() => {
          setInterval(() => {}, 60000);
        });
      }
      return await verify(runDir, item, delays);
    },
  });

  const registry = new ToolRegistry();
  registry.register(scoutTool);
  registry.register(diagnoseTool);
  registry.register(prepareTool);
  registry.register(verifyTool);

  const workflow = defineWorkflow({
    id: 'flakeclinic-cycle',
    name: 'FlakeClinic Cycle',
    steps: [
      inputStep(),
      toolStep('scout', scoutTool, { arguments: { item: '{{input}}' } }),
      toolStep('diagnose', diagnoseTool, { arguments: { item: '{{nodes.scout.content}}' } }),
      toolStep('prepare', prepareTool, { arguments: { item: '{{nodes.diagnose.content}}' } }),
      toolStep('verify', verifyTool, { arguments: { item: '{{nodes.prepare.content}}' } }),
      outputStep('final', { inputFrom: 'nodes.verify.content' }),
    ],
  }).workflow;

  const runtime = new OmegaRuntime({
    tools: registry,
    providers: new ProviderRegistry().register(echoModel()),
  });

  const runner = new AgentWorkflowRunner({
    runtime,
    journal: false,
    durability: 'sync',
    onCheckpoint: persistCheckpoint,
  });

  let outcome;
  if (isResuming) {
    emit('resume', {
      cycle,
      completed: existingCp.completedNodeIds,
      next: existingCp.nextNodeIds,
    });
    outcome = await runner.resume(workflow, { input: existingCp.state.input }, { checkpoint: existingCp });
  } else {
    outcome = await runner.run(workflow, { input: { cycle } });
  }

  await writeChain;

  if (outcome && outcome.status && outcome.status !== 'succeeded') {
    throw new Error(`Omega workflow ended with status "${outcome.status}" for cycle ${cycle}`);
  }

  const finalCp = (await loadCheckpoint()) || latestCp;
  if (!finalCp) {
    throw new Error(`Checkpoint not created for cycle ${cycle}`);
  }

  const nodes = finalCp.state?.nodes ?? {};
  for (const key of ['scout', 'diagnose', 'prepare', 'verify']) {
    if (!nodes[key] || nodes[key].content === undefined) {
      throw new Error(`Missing output for "${key}" after cycle ${cycle}`);
    }
  }

  return {
    scout: nodes.scout.content,
    diagnosis: nodes.diagnose.content,
    patch: nodes.prepare.content,
    verification: nodes.verify.content,
  };
}
