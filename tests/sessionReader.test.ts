import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { test } from 'node:test';
import { formatEvent, readSessionFile } from '../viewer/sessionReader';
import { A, down, tempDir, writeSessionFile } from './helpers';

test('reads a session file back into events with reconstructed absolute timestamps', () => {
  const dir = tempDir();
  const startEpochMs = 1755700000000;
  const firstEvent = down(A, 500);
  const secondEvent = down(A, 80, { eventType: 'up' });
  const filePath = writeSessionFile(dir, 'test.klog', startEpochMs, [firstEvent, secondEvent]);

  const { startEpochMs: readStart, events } = readSessionFile(filePath);
  assert.equal(readStart, startEpochMs);
  assert.equal(events.length, 2);
  assert.equal(events[0].absoluteMs, startEpochMs + 500);
  assert.equal(events[1].absoluteMs, startEpochMs + 500 + 80);
  assert.deepEqual(events[0].context, { process: 'Unknown', title: '' });
});

test('stamps events with the most recent context record, and leaves later events under the newer context', () => {
  const dir = tempDir();
  const startEpochMs = 1755700000000;
  const filePath = writeSessionFile(dir, 'context.klog', startEpochMs, [
    down(A, 100), // before any context record: stays 'Unknown'
    { process: 'chrome.exe', title: 'GitHub', deltaMs: 50 },
    down(A, 50), // after the context record: stamped chrome.exe
    { process: 'code.exe', title: 'main.ts', deltaMs: 50 },
    down(A, 50), // after the second switch: stamped code.exe
  ]);

  const { events } = readSessionFile(filePath);
  assert.equal(events.length, 3);
  assert.deepEqual(events[0].context, { process: 'Unknown', title: '' });
  assert.deepEqual(events[1].context, { process: 'chrome.exe', title: 'GitHub' });
  assert.deepEqual(events[2].context, { process: 'code.exe', title: 'main.ts' });
});

test('reads all complete events and silently drops a truncated trailing record', () => {
  const dir = tempDir();
  const startEpochMs = 1755700000000;
  const firstEvent = down(A, 500);
  const secondEvent = down(A, 80, { eventType: 'up' });
  // Simulate a write that was cut off mid-record: only 2 bytes of a
  // third event survived (not even enough for the 3-byte fixed header).
  const truncatedTail = Buffer.from([0x01, 0x1e]);
  const filePath = writeSessionFile(dir, 'truncated.klog', startEpochMs, [firstEvent, secondEvent]);
  appendFileSync(filePath, truncatedTail);

  const { startEpochMs: readStart, events } = readSessionFile(filePath);
  assert.equal(readStart, startEpochMs);
  assert.equal(events.length, 2);
  assert.equal(events[0].absoluteMs, startEpochMs + 500);
  assert.equal(events[1].absoluteMs, startEpochMs + 500 + 80);
});

test('formatEvent produces a readable line with modifiers, repeat tag, and active process', () => {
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
    context: { process: 'chrome.exe', title: 'GitHub' },
  });
  assert.match(line, /down/);
  assert.match(line, /key=A/);
  assert.match(line, /mods=shift/);
  assert.match(line, /\[repeat\]/);
  assert.match(line, /\[chrome\.exe\]/);
});

test('stops at a corrupt record instead of shifting the time of every event after it', () => {
  const filePath = writeSessionFile(tempDir(), 'corrupt.klog', 1_000, [down(A)]);
  appendFileSync(filePath, Buffer.from([0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]));

  const { events } = readSessionFile(filePath);
  assert.deepEqual(
    events.map((event) => event.absoluteMs),
    [1_000],
  );
});
