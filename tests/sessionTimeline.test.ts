import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeHeader, encodeEvent, encodeContextRecord } from '../src/binaryFormat';
import {
  readSessionTimeline,
  readSessionTimelines,
  ACTIVITY_BUCKETS,
  type SessionFile,
  type ReadableSessionFile,
} from '../viewer/sessionTimeline';

const START = 1755700000000;

function keyDown(keycode: number, deltaMs: number): Buffer {
  return encodeEvent({ eventType: 'down', isRepeat: false, shift: false, ctrl: false, alt: false, meta: false, keycode, deltaMs });
}

function keyUp(keycode: number, deltaMs: number): Buffer {
  return encodeEvent({ eventType: 'up', isRepeat: false, shift: false, ctrl: false, alt: false, meta: false, keycode, deltaMs });
}

function keyRepeat(keycode: number, deltaMs: number): Buffer {
  return encodeEvent({ eventType: 'down', isRepeat: true, shift: false, ctrl: false, alt: false, meta: false, keycode, deltaMs });
}

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'klog-timeline-test-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeKlog(dir: string, name: string, parts: Buffer[], startEpochMs = START): string {
  const filePath = join(dir, name);
  writeFileSync(filePath, Buffer.concat([encodeHeader(startEpochMs), ...parts]));
  return filePath;
}

function readOk(filePath: string): ReadableSessionFile {
  const result = readSessionTimeline(filePath);
  assert.equal(result.kind, 'ok', `expected a readable file, got ${result.kind}`);
  return result as ReadableSessionFile;
}

test('builds one span per context record, carrying process, title and key presses', () => {
  withTempDir((dir) => {
    const filePath = writeKlog(dir, 'a.klog', [
      encodeContextRecord({ process: 'Code.exe', title: 'page.ts', deltaMs: 100 }),
      keyDown(0x001e, 50),
      keyDown(0x001f, 50),
      encodeContextRecord({ process: 'opera.exe', title: 'Dashboard', deltaMs: 200 }),
      keyDown(0x0020, 25),
    ]);

    const file = readOk(filePath);
    assert.equal(file.spans.length, 2);
    assert.equal(file.spans[0].process, 'Code');
    assert.equal(file.spans[0].title, 'page.ts');
    assert.equal(file.spans[0].keyPresses, 2);
    assert.equal(file.spans[0].startMs, START + 100);
    assert.equal(file.spans[1].process, 'opera');
    assert.equal(file.spans[1].title, 'Dashboard');
    assert.equal(file.spans[1].keyPresses, 1);
    // A span ends at its own last record, not at the next span's start —
    // the difference between the two is what makes an idle gap detectable.
    assert.equal(file.spans[0].endMs, START + 200);
    assert.equal(file.spans[1].startMs, START + 400);
  });
});

test("a span's end is its last record, leaving the idle stretch before the next span visible", () => {
  withTempDir((dir) => {
    const filePath = writeKlog(dir, 'a.klog', [
      encodeContextRecord({ process: 'Code.exe', title: 'page.ts', deltaMs: 0 }),
      keyDown(0x001e, 1000),
      // Three hours where the .klog recorded nothing at all, then the user
      // came back and switched window. The gap lives on the next record's
      // deltaMs, so it is only visible as the space between spans.
      encodeContextRecord({ process: 'opera.exe', title: 'Dashboard', deltaMs: 3 * 60 * 60 * 1000 }),
      keyDown(0x001f, 500),
    ]);

    const file = readOk(filePath);
    assert.equal(file.spans[0].endMs, START + 1000);
    assert.equal(file.spans[1].startMs - file.spans[0].endMs, 3 * 60 * 60 * 1000);
  });
});

test('emits a span with no keystrokes rather than dropping it', () => {
  withTempDir((dir) => {
    const filePath = writeKlog(dir, 'a.klog', [
      encodeContextRecord({ process: 'Code.exe', title: 'page.ts', deltaMs: 10 }),
      keyDown(0x001e, 10),
      // Alt-tab flicker: focused, typed nothing, moved on. 78% of real records.
      encodeContextRecord({ process: 'SearchHost.exe', title: '', deltaMs: 10 }),
      encodeContextRecord({ process: 'explorer.exe', title: 'Downloads', deltaMs: 10 }),
      keyDown(0x001f, 10),
    ]);

    const file = readOk(filePath);
    assert.equal(file.spans.length, 3);
    assert.equal(file.spans[1].process, 'SearchHost');
    assert.equal(file.spans[1].keyPresses, 0);
    assert.equal(file.emptySpans, 1);
  });
});

test('counts repeats and key ups separately, excluding both from keyPresses', () => {
  withTempDir((dir) => {
    const filePath = writeKlog(dir, 'a.klog', [
      encodeContextRecord({ process: 'Code.exe', title: 't', deltaMs: 10 }),
      keyDown(0x001e, 10),
      keyRepeat(0x001e, 10),
      keyRepeat(0x001e, 10),
      keyUp(0x001e, 10),
    ]);

    const file = readOk(filePath);
    assert.equal(file.keyPresses, 1);
    assert.equal(file.repeats, 2);
    assert.equal(file.keyUps, 1);
    assert.equal(file.spans[0].keyPresses, 1);
    assert.equal(file.spans[0].repeats, 2);
    assert.equal(file.totalRecords, 5);
  });
});

test('keeps every span decoded before a truncated trailing record', () => {
  withTempDir((dir) => {
    const complete = Buffer.concat([
      encodeHeader(START),
      encodeContextRecord({ process: 'Code.exe', title: 'page.ts', deltaMs: 10 }),
      keyDown(0x001e, 10),
    ]);
    // A context record cut off mid-title, as a power-cut mid-write would leave it.
    const truncated = encodeContextRecord({ process: 'opera.exe', title: 'half written', deltaMs: 10 });
    const filePath = join(dir, 'a.klog');
    writeFileSync(filePath, Buffer.concat([complete, truncated.subarray(0, truncated.length - 6)]));

    const file = readOk(filePath);
    assert.equal(file.spans.length, 1);
    assert.equal(file.spans[0].keyPresses, 1);
  });
});

test('reports an unreadable file instead of throwing', () => {
  withTempDir((dir) => {
    const filePath = join(dir, 'bad.klog');
    writeFileSync(filePath, Buffer.from('not a klog file at all', 'utf8'));

    const result = readSessionTimeline(filePath);
    assert.equal(result.kind, 'unreadable');
    if (result.kind !== 'unreadable') return;
    assert.equal(result.fileName, 'bad.klog');
    assert.match(result.reason, /magic bytes/i);
  });
});

test('reports an empty file as unreadable rather than as a zero-key capture', () => {
  withTempDir((dir) => {
    const filePath = join(dir, 'empty.klog');
    writeFileSync(filePath, Buffer.alloc(0));

    assert.equal(readSessionTimeline(filePath).kind, 'unreadable');
  });
});

test('a header-only file has no spans and a zero-length span', () => {
  withTempDir((dir) => {
    const filePath = writeKlog(dir, 'a.klog', []);

    const file = readOk(filePath);
    assert.equal(file.spans.length, 0);
    assert.equal(file.keyPresses, 0);
    assert.equal(file.totalRecords, 0);
    assert.equal(file.endEpochMs, file.startEpochMs);
    assert.equal(file.activity.length, ACTIVITY_BUCKETS);
    assert.ok(file.activity.every((n) => n === 0));
  });
});

test('activity buckets span the file and sum to its key presses', () => {
  withTempDir((dir) => {
    const parts = [encodeContextRecord({ process: 'Code.exe', title: 't', deltaMs: 0 })];
    // Two bursts an hour apart, so the buckets between them must be empty.
    for (let i = 0; i < 5; i += 1) parts.push(keyDown(0x001e, 100));
    parts.push(keyDown(0x001f, 60 * 60 * 1000));
    for (let i = 0; i < 3; i += 1) parts.push(keyDown(0x001e, 100));

    const file = readOk(writeKlog(dir, 'a.klog', parts));
    assert.equal(file.activity.length, ACTIVITY_BUCKETS);
    assert.equal(
      file.activity.reduce((a, b) => a + b, 0),
      file.keyPresses,
    );
    assert.ok(file.activity[0] > 0, 'first burst lands in the first bucket');
    assert.ok(file.activity[ACTIVITY_BUCKETS - 1] > 0, 'last key lands in the last bucket');
    assert.ok(
      file.activity.some((n) => n === 0),
      'the idle hour between bursts leaves empty buckets',
    );
  });
});

test('a v1 file with no context records reports one Unknown span', () => {
  withTempDir((dir) => {
    const filePath = writeKlog(dir, 'a.klog', [keyDown(0x001e, 10), keyDown(0x001f, 10)]);

    const file = readOk(filePath);
    assert.equal(file.spans.length, 1);
    assert.equal(file.spans[0].process, 'Unknown');
    assert.equal(file.spans[0].keyPresses, 2);
    assert.equal(file.contextSwitches, 0);
  });
});

test('counts distinct programs by fold key, not by raw process name', () => {
  withTempDir((dir) => {
    const filePath = writeKlog(dir, 'a.klog', [
      encodeContextRecord({ process: 'Chrome.exe', title: 'a', deltaMs: 10 }),
      keyDown(0x001e, 10),
      encodeContextRecord({ process: 'chrome.exe', title: 'b', deltaMs: 10 }),
      keyDown(0x001e, 10),
      encodeContextRecord({ process: 'Code.exe', title: 'c', deltaMs: 10 }),
      keyDown(0x001e, 10),
    ]);

    const file = readOk(filePath);
    assert.equal(file.spans.length, 3);
    assert.equal(file.distinctPrograms, 2);
    assert.deepEqual(file.foldKeys.sort(), ['chrome', 'code']);
  });
});

test('lists session files newest first and skips non-klog files', () => {
  withTempDir((dir) => {
    writeKlog(dir, '2026-08-29T112150947.klog', [keyDown(0x001e, 5)], START);
    writeKlog(dir, '2026-09-01T125107729.klog', [keyDown(0x001e, 5)], START + 1000);
    writeFileSync(join(dir, '.aggregate-cache.json'), '{}');

    const files = readSessionTimelines(dir);
    assert.deepEqual(
      files.map((f: SessionFile) => f.fileName),
      ['2026-09-01T125107729.klog', '2026-08-29T112150947.klog'],
    );
  });
});

test('returns an empty list for a sessions directory that does not exist', () => {
  assert.deepEqual(readSessionTimelines(join(tmpdir(), 'klog-timeline-missing-dir')), []);
});
