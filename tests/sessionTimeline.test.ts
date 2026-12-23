import assert from 'node:assert/strict';
import { statSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ContextRecord, KeyEventRecord } from '../src/binaryFormat';
import {
  ACTIVITY_BUCKETS,
  type ReadableSessionFile,
  readSessionTimeline,
  readSessionTimelines,
  type SessionFile,
} from '../viewer/sessionTimeline';
import { down, tempDir, writeSessionFile } from './helpers';

const START = 1755700000000;

function readOk(filePath: string): ReadableSessionFile {
  const result = readSessionTimeline(filePath);
  assert.equal(result.kind, 'ok', `expected a readable file, got ${result.kind}`);
  return result as ReadableSessionFile;
}

test('builds one span per context record, carrying process, title and key presses', () => {
  const dir = tempDir();
  const filePath = writeSessionFile(dir, 'a.klog', START, [
    { process: 'Code.exe', title: 'page.ts', deltaMs: 100 },
    down(0x001e, 50),
    down(0x001f, 50),
    { process: 'opera.exe', title: 'Dashboard', deltaMs: 200 },
    down(0x0020, 25),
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

test("a span's end is its last record, leaving the idle stretch before the next span visible", () => {
  const dir = tempDir();
  const filePath = writeSessionFile(dir, 'a.klog', START, [
    { process: 'Code.exe', title: 'page.ts', deltaMs: 0 },
    down(0x001e, 1000),
    // Three hours where the .klog recorded nothing at all, then the user
    // came back and switched window. The gap lives on the next record's
    // deltaMs, so it is only visible as the space between spans.
    { process: 'opera.exe', title: 'Dashboard', deltaMs: 3 * 60 * 60 * 1000 },
    down(0x001f, 500),
  ]);

  const file = readOk(filePath);
  assert.equal(file.spans[0].endMs, START + 1000);
  assert.equal(file.spans[1].startMs - file.spans[0].endMs, 3 * 60 * 60 * 1000);
});

test('emits a span with no keystrokes rather than dropping it', () => {
  const dir = tempDir();
  const filePath = writeSessionFile(dir, 'a.klog', START, [
    { process: 'Code.exe', title: 'page.ts', deltaMs: 10 },
    down(0x001e, 10),
    // Alt-tab flicker: focused, typed nothing, moved on. 78% of real records.
    { process: 'SearchHost.exe', title: '', deltaMs: 10 },
    { process: 'explorer.exe', title: 'Downloads', deltaMs: 10 },
    down(0x001f, 10),
  ]);

  const file = readOk(filePath);
  assert.equal(file.spans.length, 3);
  assert.equal(file.spans[1].process, 'SearchHost');
  assert.equal(file.spans[1].keyPresses, 0);
  assert.equal(file.emptySpans, 1);
});

test('counts repeats and key ups separately, excluding both from keyPresses', () => {
  const dir = tempDir();
  const filePath = writeSessionFile(dir, 'a.klog', START, [
    { process: 'Code.exe', title: 't', deltaMs: 10 },
    down(0x001e, 10),
    down(0x001e, 10, { isRepeat: true }),
    down(0x001e, 10, { isRepeat: true }),
    down(0x001e, 10, { eventType: 'up' }),
  ]);

  const file = readOk(filePath);
  assert.equal(file.keyPresses, 1);
  assert.equal(file.repeats, 2);
  assert.equal(file.keyUps, 1);
  assert.equal(file.spans[0].keyPresses, 1);
  assert.equal(file.spans[0].repeats, 2);
  assert.equal(file.totalRecords, 5);
});

test('keeps every span decoded before a truncated trailing record', () => {
  const dir = tempDir();
  const filePath = writeSessionFile(dir, 'a.klog', START, [
    { process: 'Code.exe', title: 'page.ts', deltaMs: 10 },
    down(0x001e, 10),
    { process: 'opera.exe', title: 'half written', deltaMs: 10 },
  ]);
  // Cut off mid-title, as a power cut would leave it.
  truncateSync(filePath, statSync(filePath).size - 6);

  const file = readOk(filePath);
  assert.equal(file.spans.length, 1);
  assert.equal(file.spans[0].keyPresses, 1);
});

test('reports an unreadable file instead of throwing', () => {
  const dir = tempDir();
  const filePath = join(dir, 'bad.klog');
  writeFileSync(filePath, Buffer.from('not a klog file at all', 'utf8'));

  const result = readSessionTimeline(filePath);
  assert.equal(result.kind, 'unreadable');
  if (result.kind !== 'unreadable') return;
  assert.equal(result.fileName, 'bad.klog');
  assert.match(result.reason, /magic bytes/i);
});

test('reports an empty file as unreadable rather than as a zero-key capture', () => {
  const dir = tempDir();
  const filePath = join(dir, 'empty.klog');
  writeFileSync(filePath, Buffer.alloc(0));

  assert.equal(readSessionTimeline(filePath).kind, 'unreadable');
});

test('a header-only file has no spans and a zero-length span', () => {
  const dir = tempDir();
  const filePath = writeSessionFile(dir, 'a.klog', START, []);

  const file = readOk(filePath);
  assert.equal(file.spans.length, 0);
  assert.equal(file.keyPresses, 0);
  assert.equal(file.totalRecords, 0);
  assert.equal(file.endEpochMs, file.startEpochMs);
  assert.equal(file.activity.length, ACTIVITY_BUCKETS);
  assert.ok(file.activity.every((n) => n === 0));
});

test('activity buckets span the file and sum to its key presses', () => {
  const dir = tempDir();
  const parts: Array<KeyEventRecord | ContextRecord> = [{ process: 'Code.exe', title: 't', deltaMs: 0 }];
  // Two bursts an hour apart, so the buckets between them must be empty.
  for (let i = 0; i < 5; i += 1) parts.push(down(0x001e, 100));
  parts.push(down(0x001f, 60 * 60 * 1000));
  for (let i = 0; i < 3; i += 1) parts.push(down(0x001e, 100));

  const file = readOk(writeSessionFile(dir, 'a.klog', START, parts));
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

test('a v1 file with no context records reports one Unknown span', () => {
  const dir = tempDir();
  const filePath = writeSessionFile(dir, 'a.klog', START, [down(0x001e, 10), down(0x001f, 10)]);

  const file = readOk(filePath);
  assert.equal(file.spans.length, 1);
  assert.equal(file.spans[0].process, 'Unknown');
  assert.equal(file.spans[0].keyPresses, 2);
  assert.equal(file.contextSwitches, 0);
});

test('counts distinct programs by fold key, not by raw process name', () => {
  const dir = tempDir();
  const filePath = writeSessionFile(dir, 'a.klog', START, [
    { process: 'Chrome.exe', title: 'a', deltaMs: 10 },
    down(0x001e, 10),
    { process: 'chrome.exe', title: 'b', deltaMs: 10 },
    down(0x001e, 10),
    { process: 'Code.exe', title: 'c', deltaMs: 10 },
    down(0x001e, 10),
  ]);

  const file = readOk(filePath);
  assert.equal(file.spans.length, 3);
  assert.equal(file.distinctPrograms, 2);
  assert.deepEqual(file.foldKeys.sort(), ['chrome', 'code']);
});

test('lists session files newest first and skips non-klog files', () => {
  const dir = tempDir();
  writeSessionFile(dir, '2026-08-29T112150947.klog', START, [down(0x001e, 5)]);
  writeSessionFile(dir, '2026-09-01T125107729.klog', START + 1000, [down(0x001e, 5)]);
  writeFileSync(join(dir, '.aggregate-cache.json'), '{}');

  const files = readSessionTimelines(dir);
  assert.deepEqual(
    files.map((f: SessionFile) => f.fileName),
    ['2026-09-01T125107729.klog', '2026-08-29T112150947.klog'],
  );
});

test('returns an empty list for a sessions directory that does not exist', () => {
  assert.deepEqual(readSessionTimelines(join(tmpdir(), 'klog-timeline-missing-dir')), []);
});
