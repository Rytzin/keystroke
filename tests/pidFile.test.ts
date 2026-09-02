import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimPidFile, releasePidFile, isProcessRunning } from '../src/pidFile';

function pidPath(): string {
  return join(mkdtempSync(join(tmpdir(), 'klog-pid-')), 'keystroke.pid');
}

test('claimPidFile writes our pid when no pid file exists', () => {
  const path = pidPath();

  const claim = claimPidFile(path, 4242, () => false);

  assert.deepEqual(claim, { claimed: true });
  assert.equal(readFileSync(path, 'utf8'), '4242');
});

test('claimPidFile refuses when a live process already holds the file', () => {
  const path = pidPath();
  writeFileSync(path, '1234');

  const claim = claimPidFile(path, 4242, (pid) => pid === 1234);

  assert.deepEqual(claim, { claimed: false, runningPid: 1234 });
  // The incumbent's pid must survive, or stop-capture.ps1 would lose track of
  // the process that is actually capturing.
  assert.equal(readFileSync(path, 'utf8'), '1234');
});

test('claimPidFile reclaims a pid file left behind by a crashed process', () => {
  const path = pidPath();
  writeFileSync(path, '1234');

  const claim = claimPidFile(path, 4242, () => false);

  assert.deepEqual(claim, { claimed: true });
  assert.equal(readFileSync(path, 'utf8'), '4242');
});

test('claimPidFile reclaims an unreadable or garbage pid file', () => {
  const path = pidPath();
  writeFileSync(path, 'not a pid');

  const claim = claimPidFile(path, 4242, (pid) => Number.isInteger(pid));

  assert.deepEqual(claim, { claimed: true });
  assert.equal(readFileSync(path, 'utf8'), '4242');
});

test('claimPidFile is idempotent for the process that already owns the file', () => {
  const path = pidPath();
  writeFileSync(path, '4242');

  const claim = claimPidFile(path, 4242, () => true);

  assert.deepEqual(claim, { claimed: true }, 'a process must not be blocked by its own pid file');
});

test('releasePidFile removes the file when it still names this process', () => {
  const path = pidPath();
  writeFileSync(path, '4242');

  releasePidFile(path, 4242);

  assert.equal(existsSync(path), false);
});

test('releasePidFile leaves a newer instance\'s claim alone', () => {
  const path = pidPath();
  writeFileSync(path, '9999');

  // A slow shutdown racing a process that has already claimed the file.
  releasePidFile(path, 4242);

  assert.equal(existsSync(path), true);
  assert.equal(readFileSync(path, 'utf8'), '9999');
});

test('releasePidFile is a no-op when the file is already gone', () => {
  assert.doesNotThrow(() => releasePidFile(pidPath(), 4242));
});

test('isProcessRunning reports true for this process and false for a free pid', () => {
  assert.equal(isProcessRunning(process.pid), true);

  // A pid that cannot exist.
  assert.equal(isProcessRunning(-1), false);
  assert.equal(isProcessRunning(0), false);
  assert.equal(isProcessRunning(Number.NaN), false);
});

test('isProcessRunning treats EPERM as running, since the process exists', () => {
  const eperm = () => {
    const err: NodeJS.ErrnoException = new Error('operation not permitted');
    err.code = 'EPERM';
    throw err;
  };
  const esrch = () => {
    const err: NodeJS.ErrnoException = new Error('no such process');
    err.code = 'ESRCH';
    throw err;
  };

  assert.equal(isProcessRunning(1234, eperm), true);
  assert.equal(isProcessRunning(1234, esrch), false);
});

test('a second launch is refused while the first is alive, then succeeds after it exits', () => {
  const path = pidPath();
  const live = new Set([100]);
  const isRunning = (pid: number) => live.has(pid);

  assert.deepEqual(claimPidFile(path, 100, isRunning), { claimed: true });
  // Second launch while the first is still capturing.
  assert.deepEqual(claimPidFile(path, 200, isRunning), { claimed: false, runningPid: 100 });

  // First exits and cleans up.
  releasePidFile(path, 100);
  live.delete(100);

  assert.deepEqual(claimPidFile(path, 200, isRunning), { claimed: true });
  assert.equal(readFileSync(path, 'utf8'), '200');
});
