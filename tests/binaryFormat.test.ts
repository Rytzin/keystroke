import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decodeEvent,
  decodeHeader,
  encodeEvent,
  encodeHeader,
  FORMAT_VERSION,
  HEADER_LENGTH,
  InvalidSessionFileError,
  type KeyEventRecord,
} from '../src/binaryFormat';

test('header round-trips the start epoch and version', () => {
  const startEpochMs = 1755700000000;
  const buf = encodeHeader(startEpochMs);
  assert.equal(buf.length, HEADER_LENGTH);
  const decoded = decodeHeader(buf);
  assert.equal(decoded.version, 2);
  assert.equal(decoded.startEpochMs, startEpochMs);
});

test('header decode rejects bad magic bytes', () => {
  const bogus = Buffer.alloc(HEADER_LENGTH);
  assert.throws(() => decodeHeader(bogus), /bad magic bytes/);
});

test('event round-trips a keydown with modifiers held', () => {
  const record: KeyEventRecord = {
    eventType: 'down',
    isRepeat: false,
    shift: true,
    ctrl: true,
    alt: false,
    meta: false,
    keycode: 0x0e1d, // CtrlRight
    deltaMs: 42,
  };
  const buf = encodeEvent(record);
  const { record: decoded, bytesRead } = decodeEvent(buf, 0);
  assert.deepEqual(decoded, record);
  assert.equal(bytesRead, buf.length);
});

test('event round-trips a repeated keyup with no modifiers', () => {
  const record: KeyEventRecord = {
    eventType: 'up',
    isRepeat: true,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode: 0x001e, // A
    deltaMs: 0,
  };
  const buf = encodeEvent(record);
  const { record: decoded, bytesRead } = decodeEvent(buf, 0);
  assert.deepEqual(decoded, record);
  assert.equal(bytesRead, buf.length);
});

test('decodes an event starting at a non-zero offset', () => {
  const header = encodeHeader(Date.now());
  const record: KeyEventRecord = {
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: true,
    meta: false,
    keycode: 0x0038, // Alt
    deltaMs: 12345,
  };
  const eventBuf = encodeEvent(record);
  const combined = Buffer.concat([header, eventBuf]);
  const { record: decoded, bytesRead } = decodeEvent(combined, HEADER_LENGTH);
  assert.deepEqual(decoded, record);
  assert.equal(bytesRead, eventBuf.length);
});

test('header decode rejects a header shorter than HEADER_LENGTH as an invalid session file', () => {
  // An empty or few-byte file is what a crash between creating the file and
  // writing its header leaves behind.
  assert.throws(() => decodeHeader(Buffer.alloc(0)), InvalidSessionFileError);
  assert.throws(() => decodeHeader(encodeHeader(1755700000000).subarray(0, HEADER_LENGTH - 1)), /truncated header/);
});

test('header decode rejects bad magic bytes as an invalid session file', () => {
  assert.throws(() => decodeHeader(Buffer.alloc(HEADER_LENGTH)), InvalidSessionFileError);
});

test('header decode rejects a format version it does not know how to read', () => {
  const future = encodeHeader(1755700000000);
  future.writeUInt8(FORMAT_VERSION + 1, 3);
  assert.throws(() => decodeHeader(future), InvalidSessionFileError);
  assert.throws(() => decodeHeader(future), new RegExp(`unsupported format version ${FORMAT_VERSION + 1}`));
});

test('header decode still accepts every older format version', () => {
  // v1 files (from before context capture) exist on disk and must keep
  // decoding — rejecting them would silently drop those sessions.
  for (let version = 1; version <= FORMAT_VERSION; version++) {
    const header = encodeHeader(1755700000000);
    header.writeUInt8(version, 3);
    assert.deepEqual(decodeHeader(header), { version, startEpochMs: 1755700000000 });
  }
  const zero = encodeHeader(1755700000000);
  zero.writeUInt8(0, 3);
  assert.throws(() => decodeHeader(zero), InvalidSessionFileError);
});
