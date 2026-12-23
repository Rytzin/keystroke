import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SessionWriter } from '../src/sessionWriter';
import { decodeHeader, decodeEvent } from '../src/binaryFormat';
import { readSessionTimeline, type ReadableSessionFile } from '../viewer/sessionTimeline';
import { A, down, tempDir } from './helpers';

function makeFakeClock(startNs: bigint, stepNs: bigint) {
  let current = startNs;
  return () => {
    const value = current;
    current += stepNs;
    return value;
  };
}

test('writes a header and event bytes that round-trip through decode', () => {
  const dir = tempDir();
  const clock = makeFakeClock(0n, 250_000_000n); // 250ms per call
  const writer = new SessionWriter(dir, clock);
  writer.start();
  writer.recordEvent(down(A));
  writer.recordEvent(down(A, 0, { eventType: 'up' }));
  writer.stop();

  const buf = readFileSync(writer.getFilePath());
  const header = decodeHeader(buf.subarray(0, 12));
  assert.equal(header.version, 2);

  let offset = 12;
  const { record: first, bytesRead: firstLen } = decodeEvent(buf, offset);
  assert.equal(first.eventType, 'down');
  assert.equal(first.keycode, 0x001e);
  assert.equal(first.deltaMs, 250);
  offset += firstLen;

  const { record: second } = decodeEvent(buf, offset);
  assert.equal(second.eventType, 'up');
  assert.equal(second.deltaMs, 250);
});

test('auto-flushes after 50 buffered events without an explicit flush call', () => {
  const dir = tempDir();
  const clock = makeFakeClock(0n, 10_000_000n); // 10ms per call
  const writer = new SessionWriter(dir, clock);
  writer.start();
  for (let i = 0; i < 50; i++) {
    writer.recordEvent(down(A));
  }
  const buf = readFileSync(writer.getFilePath());
  assert.ok(buf.length > 12, 'expected event bytes to be written to disk after 50 events');
  writer.stop();
});

test('throws when recordEvent is called before start', () => {
  const dir = tempDir();
  const writer = new SessionWriter(dir);
  assert.throws(
    () => writer.recordEvent(down(A)),
    /SessionWriter has not been started or has been stopped/,
  );
});

test('throws when recordEvent is called after stop', () => {
  const dir = tempDir();
  const clock = makeFakeClock(0n, 10_000_000n);
  const writer = new SessionWriter(dir, clock);
  writer.start();
  writer.stop();
  assert.throws(
    () => writer.recordEvent(down(A)),
    /SessionWriter has not been started or has been stopped/,
  );
});

test('fractions of a millisecond carry over, so a long session does not lose time', () => {
  const dir = tempDir();
  const writer = new SessionWriter(dir, makeFakeClock(0n, 1_500_000n)); // 1.5 ms per call
  writer.start();
  for (let i = 0; i < 4; i++) {
    writer.recordContext({ process: 'Code.exe', title: '' });
  }
  writer.stop();
  const { startEpochMs, endEpochMs } = readSessionTimeline(writer.getFilePath()) as ReadableSessionFile;
  assert.equal(endEpochMs - startEpochMs, 6);
});

test('stop writes out events that were still buffered, and may be called twice', () => {
  const writer = new SessionWriter(tempDir());
  writer.start();
  for (let i = 0; i < 7; i++) {
    writer.recordEvent(down(A));
  }
  const keyPresses = () => (readSessionTimeline(writer.getFilePath()) as ReadableSessionFile).keyPresses;
  assert.equal(keyPresses(), 0, 'nothing is written before the buffer fills');

  writer.stop();
  assert.equal(keyPresses(), 7);
  // Several ways of shutting down can each call it.
  assert.doesNotThrow(() => writer.stop());
});
