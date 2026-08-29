import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { SessionWriter } from './sessionWriter';
import { startCapture } from './hook';

const outDir = join(process.cwd(), 'sessions');
mkdirSync(outDir, { recursive: true });

const pidFilePath = join(process.cwd(), 'keystroke.pid');
writeFileSync(pidFilePath, String(process.pid));

const writer = new SessionWriter(outDir);
writer.start();
const stopContextPolling = startCapture(writer);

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
