import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { SessionWriter } from './sessionWriter';
import { startCapture } from './hook';
import { ProgramPathStore, backfillRunningPrograms } from './programPaths';
import { readForegroundWindow } from './activeWindow';

const outDir = join(process.cwd(), 'sessions');
mkdirSync(outDir, { recursive: true });

const pidFilePath = join(process.cwd(), 'keystroke.pid');
writeFileSync(pidFilePath, String(process.pid));

// Records where each program lives so the dashboard can extract its icon.
// Seeded once from the already-running processes, then kept up to date by the
// capture loop as the user switches apps.
const pathStore = new ProgramPathStore(outDir);
backfillRunningPrograms(pathStore);

const writer = new SessionWriter(outDir);
writer.start();
const stopContextPolling = startCapture(writer, readForegroundWindow, pathStore);

console.log(`Recording keystrokes to ${writer.getFilePath()}`);
console.log('Press Ctrl+C in this terminal to stop (or run scripts/stop-capture.ps1).');

process.on('SIGINT', () => {
  console.log('\nStopping capture...');
  stopContextPolling();
  writer.stop();
  try {
    unlinkSync(pidFilePath);
  } catch {
    // Already removed or never created — nothing to clean up.
  }
  process.exit(0);
});
