import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeHeader, encodeEvent } from '../src/binaryFormat';
import { readSessionFile, formatEvent } from '../viewer/sessionReader';

test('reads a session file back into events with reconstructed absolute timestamps', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-viewer-test-'));
  try {
    const startEpochMs = 1755700000000;
    const header = encodeHeader(startEpochMs);
    const firstEvent = encodeEvent({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode: 0x001e,
      deltaMs: 500,
    });
    const secondEvent = encodeEvent({
      eventType: 'up',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode: 0x001e,
      deltaMs: 80,
    });
    const filePath = join(dir, 'test.klog');
    writeFileSync(filePath, Buffer.concat([header, firstEvent, secondEvent]));

    const { startEpochMs: readStart, events } = readSessionFile(filePath);
    assert.equal(readStart, startEpochMs);
    assert.equal(events.length, 2);
    assert.equal(events[0].absoluteMs, startEpochMs + 500);
    assert.equal(events[1].absoluteMs, startEpochMs + 500 + 80);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('reads all complete events and silently drops a truncated trailing record', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-viewer-test-'));
  try {
    const startEpochMs = 1755700000000;
    const header = encodeHeader(startEpochMs);
    const firstEvent = encodeEvent({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode: 0x001e,
      deltaMs: 500,
    });
    const secondEvent = encodeEvent({
      eventType: 'up',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode: 0x001e,
      deltaMs: 80,
    });
    // Simulate a write that was cut off mid-record: only 2 bytes of a
    // third event survived (not even enough for the 3-byte fixed header).
    const truncatedTail = Buffer.from([0x01, 0x1e]);
    const filePath = join(dir, 'truncated.klog');
    writeFileSync(filePath, Buffer.concat([header, firstEvent, secondEvent, truncatedTail]));

    const { startEpochMs: readStart, events } = readSessionFile(filePath);
    assert.equal(readStart, startEpochMs);
    assert.equal(events.length, 2);
    assert.equal(events[0].absoluteMs, startEpochMs + 500);
    assert.equal(events[1].absoluteMs, startEpochMs + 500 + 80);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('formatEvent produces a readable line with modifiers and repeat tag', () => {
  const line = formatEvent({
    eventType: 'down',
    isRepeat: true,
    shift: true,
    ctrl: false,
    alt: false,
    meta: false,
    keycode: 0x001e,
    deltaMs: 10,
    absoluteMs: 1755700000500,
  });
  assert.match(line, /down/);
  assert.match(line, /keycode=0x001e/);
  assert.match(line, /mods=shift/);
  assert.match(line, /\[repeat\]/);
});
