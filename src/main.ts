import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SessionWriter } from './sessionWriter';
import { startCapture } from './hook';
import { ProgramPathStore, backfillRunningPrograms } from './programPaths';
import { readForegroundWindow } from './activeWindow';
import { claimInstance, defaultLockPath } from './instanceLock';

function exitCleanly(reason: string): void {
  console.log(`Stopping capture (${reason})...`);
  process.exit(0);
}

const claim = await claimInstance(defaultLockPath(), () => exitCleanly('asked to stop'));
if (!claim.claimed) {
  console.error(
    `Already capturing (PID ${claim.runningPid}), so not starting a second logger. ` +
      'Run "npm run stop" first if you want to restart it.',
  );
  process.exit(1);
}

const outDir = join(process.cwd(), 'sessions');
mkdirSync(outDir, { recursive: true });

const pathStore = new ProgramPathStore(outDir);
const writer = new SessionWriter(outDir);
writer.start();
const stopContextPolling = startCapture(writer, readForegroundWindow, pathStore);

console.log(`Recording keystrokes to ${writer.getFilePath()}`);
console.log('Stop with "npm run stop" (or Ctrl+C if running in a visible terminal).');

void backfillRunningPrograms(pathStore);

// Every way out ends here, because up to a second of typing is still in the
// writer's buffer. Must stay synchronous, as 'exit' listeners have to be.
process.on('exit', () => {
  stopContextPolling();
  writer.stop();
});

for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) {
  try {
    process.on(signal, () => exitCleanly(signal));
  } catch {
    // SIGBREAK only exists on Windows.
  }
}
