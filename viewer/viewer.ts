import { join } from 'node:path';
import { readSessionFile, formatEvent } from './sessionReader';
import { formatAggregateSummary } from './aggregateViewer';
import { listSessionFiles } from './sessionFiles';
import { buildCachedAggregateSummary } from './aggregateCache';

const filePath = process.argv[2];

if (!filePath) {
  const dir = join(process.cwd(), 'sessions');
  const files = listSessionFiles(dir);
  if (files.length === 0) {
    console.log(`No session files found in ${dir}`);
    process.exit(0);
  }
  console.log(formatAggregateSummary(buildCachedAggregateSummary(dir)));
  process.exit(0);
}

const { events } = readSessionFile(filePath);
console.log(`${events.length} events`);
for (const event of events) {
  console.log(formatEvent(event));
}
