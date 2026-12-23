import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionWriter } from '../src/sessionWriter';
import { decodeHeader, decodeEvent } from '../src/binaryFormat';
import { readSessionTimeline, type ReadableSessionFile } from '../viewer/sessionTimeline';

function makeFakeClock(startNs: bigint, stepNs: bigint) {
  let current = startNs;
  return () => {
    const value = current;
    current += stepNs;
    return value;
  };
}

test('writes a header and event bytes that round-trip through decode', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-test-'));
  try {
    const clock = makeFakeClock(0n, 250_000_000n); // 250ms per call
    const writer = new SessionWriter(dir, clock);
    writer.start();
    writer.recordEvent({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode: 0x001e,
    });
    writer.recordEvent({
      eventType: 'up',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode: 0x001e,
    });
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
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('auto-flushes after 50 buffered events without an explicit flush call', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-test-'));
  try {
    const clock = makeFakeClock(0n, 10_000_000n); // 10ms per call
    const writer = new SessionWriter(dir, clock);
    writer.start();
    for (let i = 0; i < 50; i++) {
      writer.recordEvent({
        eventType: 'down',
        isRepeat: false,
        shift: false,
        ctrl: false,
        alt: false,
        meta: false,
        keycode: 0x001e,
      });
    }
    const buf = readFileSync(writer.getFilePath());
    assert.ok(buf.length > 12, 'expected event bytes to be written to disk after 50 events');
    writer.stop();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('throws when recordEvent is called before start', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-test-'));
  try {
    const writer = new SessionWriter(dir);
    assert.throws(
      () => writer.recordEvent({
        eventType: 'down',
        isRepeat: false,
        shift: false,
        ctrl: false,
        alt: false,
        meta: false,
        keycode: 0x001e,
      }),
      /SessionWriter has not been started or has been stopped/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('throws when recordEvent is called after stop', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-test-'));
  try {
    const clock = makeFakeClock(0n, 10_000_000n);
    const writer = new SessionWriter(dir, clock);
    writer.start();
    writer.stop();
    assert.throws(
      () => writer.recordEvent({
        eventType: 'down',
        isRepeat: false,
        shift: false,
        ctrl: false,
        alt: false,
        meta: false,
        keycode: 0x001e,
      }),
      /SessionWriter has not been started or has been stopped/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fractions of a millisecond carry over, so a long session does not lose time', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-test-'));
  try {
    const writer = new SessionWriter(dir, makeFakeClock(0n, 1_500_000n)); // 1.5 ms per call
    writer.start();
    for (let i = 0; i < 4; i++) {
      writer.recordContext({ process: 'Code.exe', title: '' });
    }
    writer.stop();
    const { startEpochMs, endEpochMs } = readSessionTimeline(writer.getFilePath()) as ReadableSessionFile;
    assert.equal(endEpochMs - startEpochMs, 6);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
