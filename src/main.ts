import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SessionWriter } from './sessionWriter';
import { startCapture } from './hook';
import { ProgramPathStore, backfillRunningPrograms } from './programPaths';
import { readForegroundWindow } from './activeWindow';
import { claimPidFile, releasePidFile } from './pidFile';

const outDir = join(process.cwd(), 'sessions');
mkdirSync(outDir, { recursive: true });

const pidFilePath = join(process.cwd(), 'keystroke.pid');
const claim = claimPidFile(pidFilePath);
if (!claim.claimed) {
  console.error(
    `Already capturing (PID ${claim.runningPid}) — not starting a second logger. ` +
      'Run scripts/stop-capture.ps1 first if you want to restart it.',
  );
  process.exit(1);
}

const pathStore = new ProgramPathStore(outDir);

// Capture is installed FIRST. Everything below it is decoration, and
// backfillRunningPrograms in particular blocks for up to 15 seconds on a
// synchronous PowerShell call — which used to run before the keyboard hook
// existed, so every keystroke typed in that window was lost. That window is
// worst exactly where it matters most: the shipped launch path is
// scripts/run-hidden.vbs from the Startup folder, i.e. at login.
const writer = new SessionWriter(outDir);
writer.start();
const stopContextPolling = startCapture(writer, readForegroundWindow, pathStore);

console.log(`Recording keystrokes to ${writer.getFilePath()}`);
console.log('Stop with scripts/stop-capture.ps1 (or Ctrl+C if running in a visible terminal).');

// Seeds icon paths for apps already running. Best-effort, and no longer on the
// critical path.
backfillRunningPrograms(pathStore);

// The final flush matters: up to FLUSH_EVENT_COUNT (50) events, or a second of
// typing, sit in the writer's buffer at any moment. This used to be reachable
// only via SIGINT, which neither shipped stop path delivers — run-hidden.vbs
// starts the process with no console to Ctrl+C, and stop-capture.ps1 used
// Stop-Process -Force (TerminateProcess), which sends no signal at all. So the
// tail of every single session was discarded.
let stopped = false;
function shutdown(): void {
  if (stopped) {
    return;
  }
  stopped = true;
  stopContextPolling();
  writer.stop();
  releasePidFile(pidFilePath);
}

// SIGBREAK is Windows-only and SIGHUP is not, so each registration is guarded
// rather than assuming the platform supports it.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) {
  try {
    process.on(signal, () => {
      console.log(`\nStopping capture (${signal})...`);
      shutdown();
      process.exit(0);
    });
  } catch {
    // Signal unsupported on this platform — the others still cover it.
  }
}

// Last resort for any exit path that bypasses the handlers above (an uncaught
// throw, process.exit elsewhere). Must stay synchronous: writer.stop() is
// writeSync + closeSync, which is exactly what an 'exit' listener may do.
process.on('exit', shutdown);
