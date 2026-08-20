import { readSessionFile, formatEvent } from './sessionReader';

const filePath = process.argv[2];
if (!filePath) {
  console.error('Usage: npm run viewer -- <path-to-.klog-file>');
  process.exit(1);
}

const { events } = readSessionFile(filePath);
console.log(`${events.length} events`);
for (const event of events) {
  console.log(formatEvent(event));
}
