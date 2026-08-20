import { readFileSync } from 'node:fs';
import { decodeHeader, decodeEvent, type KeyEventRecord, HEADER_LENGTH } from '../src/binaryFormat';

export interface DecodedEvent extends KeyEventRecord {
  absoluteMs: number;
}

export function readSessionFile(filePath: string): { startEpochMs: number; events: DecodedEvent[] } {
  const buf = readFileSync(filePath);
  const header = decodeHeader(buf.subarray(0, HEADER_LENGTH));
  const events: DecodedEvent[] = [];
  let offset = HEADER_LENGTH;
  let cumulativeMs = 0;
  while (offset < buf.length) {
    // Every record is at least 3 bytes (1 flags + 2 keycode) before the
    // variable-length delta. If fewer bytes remain, the trailing record
    // was cut short (e.g. by a crash or power-cut mid-write) and cannot
    // be decoded — stop and return what was fully read so far.
    if (offset + 3 > buf.length) {
      break;
    }
    let decoded: { record: KeyEventRecord; bytesRead: number };
    try {
      decoded = decodeEvent(buf, offset);
    } catch (err) {
      // The varint delta itself may also be truncated even when the
      // fixed-size header of the record is present. Treat any decode
      // failure at the tail of the file as a truncated trailing record
      // rather than letting it discard every event decoded so far.
      if (err instanceof RangeError) {
        break;
      }
      throw err;
    }
    const { record, bytesRead } = decoded;
    cumulativeMs += record.deltaMs;
    events.push({ ...record, absoluteMs: header.startEpochMs + cumulativeMs });
    offset += bytesRead;
  }
  return { startEpochMs: header.startEpochMs, events };
}

export function formatEvent(event: DecodedEvent): string {
  const time = new Date(event.absoluteMs).toISOString();
  const mods = (['shift', 'ctrl', 'alt', 'meta'] as const).filter((name) => event[name]).join('+');
  const repeatTag = event.isRepeat ? ' [repeat]' : '';
  const keycodeHex = event.keycode.toString(16).padStart(4, '0');
  return `${time}  ${event.eventType.padEnd(4)}  keycode=0x${keycodeHex}${mods ? '  mods=' + mods : ''}${repeatTag}`;
}
