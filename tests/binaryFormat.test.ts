import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  encodeHeader,
  decodeHeader,
  encodeEvent,
  decodeEvent,
  HEADER_LENGTH,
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
