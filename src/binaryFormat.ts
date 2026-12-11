import { encodeVarint, decodeVarint } from './varint';

const MAGIC_BYTES = Buffer.from('KLG', 'ascii');
export const FORMAT_VERSION = 2;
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

// Marks a record as a context-change (active window) record rather than a
// key event. Bits 1/2/4/8/16/32 are all spoken for by KeyEventRecord's flags
// (see buildFlags below), so 0x40 is free and a v1 reader/file can never
// produce it by accident.
export const CONTEXT_FLAG = 0x40;

export interface ContextRecord {
  process: string;
  title: string;
  deltaMs: number;
}

export function encodeHeader(startEpochMs: number): Buffer {
  const buf = Buffer.alloc(HEADER_LENGTH);
  MAGIC_BYTES.copy(buf, 0);
  buf.writeUInt8(FORMAT_VERSION, 3);
  buf.writeBigUInt64LE(BigInt(startEpochMs), 4);
  return buf;
}

// Thrown when a file's header shows it isn't a session this code can read
// (too short, wrong magic, or a format version from the future). A distinct
// type so readers aggregating many files can set such a file aside and keep
// going, without also swallowing unrelated failures like I/O errors or bugs.
export class InvalidSessionFileError extends Error {
  constructor(message: string) {
    super(`Invalid session file: ${message}`);
    this.name = 'InvalidSessionFileError';
  }
}

export function decodeHeader(buf: Buffer): { version: number; startEpochMs: number } {
  // A crash between creating the file and writing its header leaves an
  // empty (or, in principle, partial) file behind.
  if (buf.length < HEADER_LENGTH) {
    throw new InvalidSessionFileError(`truncated header (${buf.length} of ${HEADER_LENGTH} bytes)`);
  }
  if (!buf.subarray(0, 3).equals(MAGIC_BYTES)) {
    throw new InvalidSessionFileError('bad magic bytes');
  }
  const version = buf.readUInt8(3);
  // Every version up to FORMAT_VERSION stays readable (v2 only added context
  // records, which a v1 file simply never contains). Records from a newer
  // format can't be safely parsed with this layout, so refuse them outright
  // rather than decode them into silently wrong events.
  if (version < 1 || version > FORMAT_VERSION) {
    throw new InvalidSessionFileError(`unsupported format version ${version}`);
  }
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

function encodeString(value: string): Buffer {
  const bytes = Buffer.from(value, 'utf8');
  return Buffer.concat([encodeVarint(bytes.length), bytes]);
}

function decodeString(buf: Buffer, offset: number): { value: string; bytesRead: number } {
  const { value: length, bytesRead: lengthBytes } = decodeVarint(buf, offset);
  const start = offset + lengthBytes;
  const end = start + length;
  if (end > buf.length) {
    throw new RangeError('Truncated string field');
  }
  return { value: buf.toString('utf8', start, end), bytesRead: lengthBytes + length };
}

export function encodeContextRecord(record: ContextRecord): Buffer {
  const deltaBuf = encodeVarint(record.deltaMs);
  const processBuf = encodeString(record.process);
  const titleBuf = encodeString(record.title);
  const buf = Buffer.alloc(1 + deltaBuf.length + processBuf.length + titleBuf.length);
  buf.writeUInt8(CONTEXT_FLAG, 0);
  let offset = 1;
  deltaBuf.copy(buf, offset);
  offset += deltaBuf.length;
  processBuf.copy(buf, offset);
  offset += processBuf.length;
  titleBuf.copy(buf, offset);
  return buf;
}

export function decodeContextRecord(buf: Buffer, offset: number): { record: ContextRecord; bytesRead: number } {
  let cursor = offset + 1; // skip the flags byte — caller has already checked it's a context record
  const { value: deltaMs, bytesRead: deltaBytes } = decodeVarint(buf, cursor);
  cursor += deltaBytes;
  const { value: process, bytesRead: processBytes } = decodeString(buf, cursor);
  cursor += processBytes;
  const { value: title, bytesRead: titleBytes } = decodeString(buf, cursor);
  cursor += titleBytes;
  return { record: { process, title, deltaMs }, bytesRead: cursor - offset };
}

export type DecodedRecord =
  | { kind: 'key'; record: KeyEventRecord; bytesRead: number }
  | { kind: 'context'; record: ContextRecord; bytesRead: number };

// Single entry point for the session reader's decode loop: peeks the flags
// byte to tell a context record from a key event, then delegates.
export function decodeRecord(buf: Buffer, offset: number): DecodedRecord {
  const flags = buf.readUInt8(offset);
  if ((flags & CONTEXT_FLAG) !== 0) {
    const { record, bytesRead } = decodeContextRecord(buf, offset);
    return { kind: 'context', record, bytesRead };
  }
  const { record, bytesRead } = decodeEvent(buf, offset);
  return { kind: 'key', record, bytesRead };
}
