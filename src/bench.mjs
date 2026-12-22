import { spawn } from 'node:child_process';

export async function probe(directory, suite, delayMs) {
  const allowed = ['payments', 'invoice'];
  if (!allowed.includes(suite)) {
    throw new Error('Invalid suite');
  }

  const env = {
    FL_EVENT_DELAY_MS: delayMs.toString()
  };
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  if (process.env.TEMP) env.TEMP = process.env.TEMP;

  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--test', `${suite}.test.mjs`], {
      cwd: directory,
      env,
      windowsHide: true,
      shell: false,
      timeout: 10000
    });

    let output = '';
    const onData = (data) => {
      if (output.length < 10000) output += data.toString();
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);

    proc.on('error', (err) => {
      reject(new Error(`Infrastructure failure: ${err.message}`));
    });

    proc.on('close', (code, signal) => {
      if (signal) {
        return reject(new Error(`Infrastructure failure: timeout or kill by ${signal}`));
      }
      if (code === null) {
        return reject(new Error('Infrastructure failure: missing exit code'));
      }

      let message = 'Passed';
      if (code !== 0) {
        const match = output.match(/AssertionError \[ERR_ASSERTION\]: (.*)/);
        message = match ? match[1].split('\n')[0].trim() : `Failed with code ${code}`;
      }

      resolve({
        ok: code === 0,
        delayMs,
        message
      });
    });
  });
}

export function classify(results) {
  if (!results || results.length === 0) throw new Error('Empty input');
  const passes = results.filter(r => r.ok).length;
  if (passes === results.length) return 'clean';
  if (passes === 0) return 'deterministic';
  return 'flaky';
}
