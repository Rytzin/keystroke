import { encodeVarint, decodeVarint } from './varint';

const MAGIC_BYTES = Buffer.from('KLG', 'ascii');
const FORMAT_VERSION = 1;
export const HEADER_LENGTH = 12;

export interface KeyEventRecord {
  eventType: 'down' | 'up';
  isRepeat: boolean;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  meta: boolean;
  keycode: number;
  deltaMs: number;
}

export function encodeHeader(startEpochMs: number): Buffer {
  const buf = Buffer.alloc(HEADER_LENGTH);
  MAGIC_BYTES.copy(buf, 0);
  buf.writeUInt8(FORMAT_VERSION, 3);
  buf.writeBigUInt64LE(BigInt(startEpochMs), 4);
  return buf;
}

export function decodeHeader(buf: Buffer): { version: number; startEpochMs: number } {
  if (!buf.subarray(0, 3).equals(MAGIC_BYTES)) {
    throw new Error('Invalid session file: bad magic bytes');
  }
  const version = buf.readUInt8(3);
  const startEpochMs = Number(buf.readBigUInt64LE(4));
  return { version, startEpochMs };
}

type FlagFields = Pick<KeyEventRecord, 'eventType' | 'isRepeat' | 'shift' | 'ctrl' | 'alt' | 'meta'>;

function buildFlags(record: FlagFields): number {
  let flags = 0;
  if (record.eventType === 'up') flags += 1;
  if (record.isRepeat) flags += 2;
  if (record.shift) flags += 4;
  if (record.ctrl) flags += 8;
  if (record.alt) flags += 16;
  if (record.meta) flags += 32;
  return flags;
}

function parseFlags(flags: number): FlagFields {
  return {
    eventType: (flags & 1) !== 0 ? 'up' : 'down',
    isRepeat: (flags & 2) !== 0,
    shift: (flags & 4) !== 0,
    ctrl: (flags & 8) !== 0,
    alt: (flags & 16) !== 0,
    meta: (flags & 32) !== 0,
  };
}

export function encodeEvent(record: KeyEventRecord): Buffer {
  const flags = buildFlags(record);
  const deltaBuf = encodeVarint(record.deltaMs);
  const buf = Buffer.alloc(3 + deltaBuf.length);
  buf.writeUInt8(flags, 0);
  buf.writeUInt16LE(record.keycode, 1);
  deltaBuf.copy(buf, 3);
  return buf;
}

export function decodeEvent(buf: Buffer, offset: number): { record: KeyEventRecord; bytesRead: number } {
  const flags = buf.readUInt8(offset);
  const keycode = buf.readUInt16LE(offset + 1);
  const { value: deltaMs, bytesRead: varintBytes } = decodeVarint(buf, offset + 3);
  const record: KeyEventRecord = { ...parseFlags(flags), keycode, deltaMs };
  return { record, bytesRead: 3 + varintBytes };
}
