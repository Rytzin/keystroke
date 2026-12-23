import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mock, test } from 'node:test';
import type { WindowContext } from '../src/activeWindow';
import { type ContextRecord, decodeRecord, HEADER_LENGTH } from '../src/binaryFormat';
import { CONTEXT_POLL_INTERVAL_MS, startContextPolling } from '../src/hook';
import { ProgramPathStore } from '../src/programPaths';
import { SessionWriter } from '../src/sessionWriter';
import { tempDir } from './helpers';

// startContextPolling is tested in isolation, with an injected reader and
// mocked timers, rather than through startCapture — startCapture also wires
// up the real native uiohook keyboard hook, which isn't safe to exercise in
// a headless test environment.

function readContextRecords(filePath: string): ContextRecord[] {
  const buf = readFileSync(filePath);
  const records: ContextRecord[] = [];
  let offset = HEADER_LENGTH;
  while (offset < buf.length) {
    const decoded = decodeRecord(buf, offset);
    if (decoded.kind === 'context') {
      records.push(decoded.record);
    }
    offset += decoded.bytesRead;
  }
  return records;
}

test('startContextPolling samples immediately, writes only on change, and stops cleanly', () => {
  const dir = tempDir();
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    const writer = new SessionWriter(dir);
    writer.start();

    let current: WindowContext = { process: 'chrome.exe', title: 'Tab 1' };
    const stop = startContextPolling(writer, () => current);

    // Same context on the next poll — must not add a second record.
    mock.timers.tick(CONTEXT_POLL_INTERVAL_MS);

    // A real change writes exactly one new record.
    current = { process: 'code.exe', title: 'main.ts' };
    mock.timers.tick(CONTEXT_POLL_INTERVAL_MS);

    stop();
    // After stop(), no further polling should happen even if the context
    // keeps changing and time keeps advancing.
    current = { process: 'notepad.exe', title: 'Untitled' };
    mock.timers.tick(CONTEXT_POLL_INTERVAL_MS);

    writer.stop();
    const records = readContextRecords(writer.getFilePath());
    assert.deepEqual(
      records.map((r) => r.process),
      ['chrome.exe', 'code.exe'],
    );
  } finally {
    mock.timers.reset();
  }
});

test('startContextPolling records each program path so icons can be resolved later', () => {
  const dir = tempDir();
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    const writer = new SessionWriter(dir);
    writer.start();
    const store = new ProgramPathStore(dir);

    let current: WindowContext = { process: 'opera.exe', title: 'Tab 1', path: 'C:\\opera\\opera.exe' };
    const stop = startContextPolling(writer, () => current, store);

    // A title-only change is still a context change, but the program is
    // already known, so the path map must not gain a duplicate.
    current = { process: 'opera.exe', title: 'Tab 2', path: 'C:\\opera\\opera.exe' };
    mock.timers.tick(CONTEXT_POLL_INTERVAL_MS);

    current = { process: 'Discord.exe', title: 'general', path: 'C:\\d\\Discord.exe' };
    mock.timers.tick(CONTEXT_POLL_INTERVAL_MS);

    // A context with no path (the Unknown fallback) must not be recorded.
    current = { process: 'Unknown', title: '' };
    mock.timers.tick(CONTEXT_POLL_INTERVAL_MS);

    stop();
    writer.stop();
    assert.deepEqual(store.entries(), {
      'opera.exe': 'C:\\opera\\opera.exe',
      'Discord.exe': 'C:\\d\\Discord.exe',
    });
  } finally {
    mock.timers.reset();
  }
});

test('startContextPolling works without a path store, keeping it optional', () => {
  const dir = tempDir();
  mock.timers.enable({ apis: ['setInterval'] });
  try {
    const writer = new SessionWriter(dir);
    writer.start();
    const stop = startContextPolling(writer, () => ({ process: 'opera.exe', title: 'x', path: 'C:\\opera.exe' }));
    mock.timers.tick(CONTEXT_POLL_INTERVAL_MS);
    stop();
    writer.stop();
    assert.deepEqual(
      readContextRecords(writer.getFilePath()).map((r) => r.process),
      ['opera.exe'],
    );
  } finally {
    mock.timers.reset();
  }
});
