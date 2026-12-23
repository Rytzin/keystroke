import { unlinkSync } from 'node:fs';
import { connect, createServer, type Socket } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

// Keeps a second logger from starting, and lets another process ask the
// running one to stop.
//
// Both go through a named pipe the logger listens on. Windows closes the pipe
// when its owner dies, however it dies, so unlike a file holding a process id
// it can't be left behind by a crash and later point at an unrelated program.
// It is also the only polite way to stop the logger: started at login it has
// no window or console, so Windows has nothing to deliver a Ctrl+C or a close
// request to, and killing it would lose the events still in memory.

const STOP_COMMAND = 'stop';

export function defaultLockPath(): string {
  const name = `keystroke-capture-${userInfo().username}`;
  return process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(tmpdir(), `${name}.sock`);
}

export type InstanceClaim = { claimed: true; release(): void } | { claimed: false; runningPid: number };

interface Instance {
  pid: number;
  socket: Socket;
}

// Finds the logger holding the lock, or null if there isn't one. It introduces
// itself with its process id.
function findInstance(lockPath: string): Promise<Instance | null> {
  return new Promise((resolve) => {
    const socket = connect(lockPath);
    socket.once('data', (data) => resolve({ pid: Number(data.toString()), socket }));
    socket.once('error', () => resolve(null));
    socket.once('close', () => resolve(null));
  });
}

function listen(lockPath: string, onStop: () => void): Promise<InstanceClaim> {
  return new Promise((resolve, reject) => {
    const server = createServer((socket) => {
      // The other side going away mid-conversation is its own business.
      socket.on('error', () => {});
      socket.on('data', (data) => {
        if (data.toString().trim() === STOP_COMMAND) {
          onStop();
        }
      });
      socket.write(String(process.pid));
    });
    server.once('error', reject);
    server.listen(lockPath, () => resolve({ claimed: true, release: () => server.close() }));
  });
}

export async function claimInstance(lockPath: string, onStop: () => void): Promise<InstanceClaim> {
  try {
    return await listen(lockPath, onStop);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EADDRINUSE') {
      throw err;
    }
  }
  const running = await findInstance(lockPath);
  if (running !== null) {
    running.socket.destroy();
    return { claimed: false, runningPid: running.pid };
  }
  // Only outside Windows, where the socket is a file and does outlive a crash.
  unlinkSync(lockPath);
  return listen(lockPath, onStop);
}

export type StopResult = 'not-running' | 'stopped' | 'killed';

// Asks the running logger to stop and waits for it to go. If it doesn't, it is
// killed, which loses at most the last second of typing.
export async function stopInstance(
  lockPath: string,
  timeoutMs = 5000,
  kill: (pid: number) => void = (pid) => process.kill(pid, 'SIGKILL'),
): Promise<StopResult> {
  const running = await findInstance(lockPath);
  if (running === null) {
    return 'not-running';
  }
  const { pid, socket } = running;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      kill(pid);
      socket.destroy();
      resolve('killed');
    }, timeoutMs);
    // The connection closes when the logger's process ends.
    socket.on('error', () => {});
    socket.once('close', () => {
      clearTimeout(timer);
      resolve('stopped');
    });
    socket.write(STOP_COMMAND);
  });
}
