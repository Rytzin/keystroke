import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeVarint, decodeVarint } from '../src/varint';

test('encodes and decodes single-byte values', () => {
  for (const value of [0, 1, 127]) {
    const encoded = encodeVarint(value);
    assert.equal(encoded.length, 1);
    const { value: decoded, bytesRead } = decodeVarint(encoded, 0);
    assert.equal(decoded, value);
    assert.equal(bytesRead, 1);
  }
});

test('encodes and decodes two-byte boundary values', () => {
  for (const value of [128, 300, 16383]) {
    const encoded = encodeVarint(value);
    assert.equal(encoded.length, 2);
    const { value: decoded, bytesRead } = decodeVarint(encoded, 0);
    assert.equal(decoded, value);
    assert.equal(bytesRead, 2);
  }
});

test('encodes and decodes a large idle-gap delta (5 minutes in ms)', () => {
  const value = 5 * 60 * 1000;
  const encoded = encodeVarint(value);
  const { value: decoded, bytesRead } = decodeVarint(encoded, 0);
  assert.equal(decoded, value);
  assert.equal(bytesRead, encoded.length);
});

test('decodes starting at a non-zero offset within a larger buffer', () => {
  const prefix = Buffer.from([0xaa, 0xbb]);
  const encoded = encodeVarint(999);
  const combined = Buffer.concat([prefix, encoded]);
  const { value: decoded, bytesRead } = decodeVarint(combined, prefix.length);
  assert.equal(decoded, 999);
  assert.equal(bytesRead, encoded.length);
});

test('rejects negative values', () => {
  assert.throws(() => encodeVarint(-1), RangeError);
});

test('every gap up to 32 bits round-trips in at most 5 bytes', () => {
  const values = [0, 1, 127, 128, 16_383, 16_384, 300_000, 2 ** 24, 2 ** 31, 2 ** 32 - 1];

  for (const value of values) {
    const encoded = encodeVarint(value);
    assert.ok(encoded.length <= 5, `${value} encoded to ${encoded.length} bytes, expected <= 5`);
    assert.equal(decodeVarint(encoded, 0).value, value);
    assert.equal(decodeVarint(encoded, 0).bytesRead, encoded.length);
  }
});

test('an unfinished or over-long varint raises RangeError, which readers treat as the end of the file', () => {
  assert.throws(() => decodeVarint(Buffer.from([0x80, 0x80]), 0), RangeError);
  assert.throws(() => decodeVarint(Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f]), 0), RangeError);
});
