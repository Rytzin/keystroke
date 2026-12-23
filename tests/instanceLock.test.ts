import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimInstance, stopInstance } from '../src/instanceLock';

function tempLockPath(): string {
  const name = `klog-${randomUUID()}`;
  return process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(tmpdir(), `${name}.sock`);
}

// A logger in a process of its own, holding the lock and running `onStop` when
// asked to stop.
async function startInstance(lockPath: string, onStop: string) {
  const module = JSON.stringify(new URL('../src/instanceLock.ts', import.meta.url).href);
  const code = `import(${module}).then(async (m) => {
    await m.claimInstance(${JSON.stringify(lockPath)}, () => { ${onStop} });
    console.log('ready');
  });`;
  const child = spawn(process.execPath, ['--import', 'tsx', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(child.stdout, 'data');
  return child;
}

test('a second claim is refused and told who holds the lock', async () => {
  const lockPath = tempLockPath();
  const first = await claimInstance(lockPath, () => {});
  assert.ok(first.claimed);
  try {
    assert.deepEqual(await claimInstance(lockPath, () => {}), { claimed: false, runningPid: process.pid });
  } finally {
    first.release();
  }
});

test('the lock of a killed process is free to claim', async () => {
  const lockPath = tempLockPath();
  const child = await startInstance(lockPath, '');
  child.kill('SIGKILL');
  await once(child, 'exit');

  const claim = await claimInstance(lockPath, () => {});
  assert.ok(claim.claimed);
  claim.release();
});

test('stopInstance lets the logger shut itself down', async () => {
  const lockPath = tempLockPath();
  const child = await startInstance(lockPath, 'process.exit(7)');
  const exited = once(child, 'exit');

  assert.equal(await stopInstance(lockPath), 'stopped');
  assert.equal((await exited)[0], 7, 'it left through its own handler, not a kill');
});

test('stopInstance kills a logger that does not respond', async () => {
  const lockPath = tempLockPath();
  const child = await startInstance(lockPath, '');
  const exited = once(child, 'exit');

  assert.equal(await stopInstance(lockPath, 100), 'killed');
  await exited;
});

test('stopInstance reports when nothing is running', async () => {
  assert.equal(await stopInstance(tempLockPath()), 'not-running');
});
