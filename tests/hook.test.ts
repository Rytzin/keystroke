import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionWriter } from '../src/sessionWriter';
import { startContextPolling, CONTEXT_POLL_INTERVAL_MS } from '../src/hook';
import { decodeRecord, HEADER_LENGTH, type ContextRecord } from '../src/binaryFormat';
import type { WindowContext } from '../src/activeWindow';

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
  const dir = mkdtempSync(join(tmpdir(), 'klog-hook-test-'));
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
    rmSync(dir, { recursive: true, force: true });
  }
});
