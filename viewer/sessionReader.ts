import { readFileSync } from 'node:fs';
import { UNKNOWN_CONTEXT, type WindowContext } from '../src/activeWindow';
import {
  type DecodedRecord,
  decodeHeader,
  decodeRecord,
  HEADER_LENGTH,
  type KeyEventRecord,
} from '../src/binaryFormat';
import { keycodeName } from './keycodeNames';

export interface DecodedEvent extends KeyEventRecord {
  absoluteMs: number;
  context: WindowContext;
}

// Calls `visit` with each record of a .klog, in order, and the time it was
// written. A callback, because a generator made decoding about 40% slower.
export function forEachRecord(
  buf: Buffer,
  startEpochMs: number,
  visit: (decoded: DecodedRecord, absoluteMs: number) => void,
): void {
  let offset = HEADER_LENGTH;
  let absoluteMs = startEpochMs;
  while (offset < buf.length) {
    let decoded: DecodedRecord;
    try {
      decoded = decodeRecord(buf, offset);
    } catch (err) {
      // A crash or power cut can leave half a record at the end of the file.
      // Everything before it is still good.
      if (err instanceof RangeError) {
        return;
      }
      throw err;
    }
    absoluteMs += decoded.record.deltaMs;
    offset += decoded.bytesRead;
    visit(decoded, absoluteMs);
  }
}

export function readSessionFile(filePath: string): { startEpochMs: number; events: DecodedEvent[] } {
  const buf = readFileSync(filePath);
  const { startEpochMs } = decodeHeader(buf);
  const events: DecodedEvent[] = [];
  // Files from before windows were recorded have no context records, so all
  // their events stay "Unknown".
  let context: WindowContext = UNKNOWN_CONTEXT;
  forEachRecord(buf, startEpochMs, ({ kind, record }, absoluteMs) => {
    if (kind === 'context') {
      context = { process: record.process, title: record.title };
    } else {
      events.push({ ...record, absoluteMs, context });
    }
  });
  return { startEpochMs, events };
}

export function formatEvent(event: DecodedEvent): string {
  const time = new Date(event.absoluteMs).toISOString();
  const mods = (['shift', 'ctrl', 'alt', 'meta'] as const).filter((name) => event[name]).join('+');
  const repeatTag = event.isRepeat ? ' [repeat]' : '';
  return `${time}  ${event.eventType.padEnd(4)}  key=${keycodeName(event.keycode)}${mods ? `  mods=${mods}` : ''}${repeatTag}  [${event.context.process}]`;
}
