import { readFileSync } from 'node:fs';
import { decodeHeader, decodeRecord, type KeyEventRecord, HEADER_LENGTH } from '../src/binaryFormat';
import { keycodeName } from './keycodeNames';
import type { WindowContext } from '../src/activeWindow';

const UNKNOWN_CONTEXT: WindowContext = { process: 'Unknown', title: '' };

export interface DecodedEvent extends KeyEventRecord {
  absoluteMs: number;
  context: WindowContext;
}

export function readSessionFile(filePath: string): { startEpochMs: number; events: DecodedEvent[] } {
  const buf = readFileSync(filePath);
  const header = decodeHeader(buf.subarray(0, HEADER_LENGTH));
  const events: DecodedEvent[] = [];
  let offset = HEADER_LENGTH;
  let cumulativeMs = 0;
  // Files written before context capture existed (or a v2 file with no
  // window switches yet) never hit the 'context' branch below, so every
  // event in them naturally stays stamped 'Unknown'.
  let currentContext: WindowContext = UNKNOWN_CONTEXT;
  while (offset < buf.length) {
    let decoded: ReturnType<typeof decodeRecord>;
    try {
      decoded = decodeRecord(buf, offset);
    } catch (err) {
      // A record (fixed header or variable-length delta/string fields) can
      // be cut short at the tail of the file (e.g. a crash or power-cut
      // mid-write). Treat any decode failure there as a truncated trailing
      // record rather than letting it discard every event decoded so far.
      if (err instanceof RangeError) {
        break;
      }
      throw err;
    }
    cumulativeMs += decoded.record.deltaMs;
    if (decoded.kind === 'context') {
      currentContext = { process: decoded.record.process, title: decoded.record.title };
    } else {
      events.push({ ...decoded.record, absoluteMs: header.startEpochMs + cumulativeMs, context: currentContext });
    }
    offset += decoded.bytesRead;
  }
  return { startEpochMs: header.startEpochMs, events };
}

export function formatEvent(event: DecodedEvent): string {
  const time = new Date(event.absoluteMs).toISOString();
  const mods = (['shift', 'ctrl', 'alt', 'meta'] as const).filter((name) => event[name]).join('+');
  const repeatTag = event.isRepeat ? ' [repeat]' : '';
  return `${time}  ${event.eventType.padEnd(4)}  key=${keycodeName(event.keycode)}${mods ? '  mods=' + mods : ''}${repeatTag}  [${event.context.process}]`;
}
