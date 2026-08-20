import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SessionWriter } from './sessionWriter';
import { startCapture } from './hook';

const outDir = join(process.cwd(), 'sessions');
mkdirSync(outDir, { recursive: true });

const writer = new SessionWriter(outDir);
writer.start();
startCapture(writer);

console.log(`Recording keystrokes to ${writer.getFilePath()}`);
console.log('Press Ctrl+C in this terminal to stop.');

process.on('SIGINT', () => {
  console.log('\nStopping capture...');
  writer.stop();
  process.exit(0);
});
