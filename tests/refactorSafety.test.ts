// Safety net for the backend refactors (fixes B2-B9, P10-P12, M14-M16; B1 is
// still open, see below).
//
// Two kinds of test live here, and the difference matters:
//
//   INVARIANT       — must stay true before and after every fix. If one of
//                     these goes red during a refactor, the refactor broke
//                     something.
//   CHARACTERIZATION — pins today's *buggy* behaviour so the suite stays green
//                     until the bug is actually fixed. Each one names the issue
//                     ID from the doc and states the assertion to flip. If one
//                     goes red, you probably just fixed the bug — update it.
//
// Everything here is behaviour the existing suites do not already cover.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, existsSync, writeFileSync, statSync, utimesSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { encodeVarint, decodeVarint } from '../src/varint';
import { encodeHeader, encodeEvent, encodeContextRecord, type KeyEventRecord } from '../src/binaryFormat';
import { ProgramPathStore } from '../src/programPaths';
import { SessionWriter } from '../src/sessionWriter';
import { readSessionFile, type DecodedEvent } from '../viewer/sessionReader';
import { extractWordInstances } from '../viewer/wordStats';
import { computeStruggleWords } from '../viewer/struggleWords';
import { buildHubGraph } from '../viewer/wordGraph';
import {
  buildAggregateSummary,
  computeFileContribution,
  mergeContributions,
  type FileContribution,
} from '../viewer/aggregateViewer';
import { buildCachedAggregateSummary, defaultCachePath, loadCacheFile } from '../viewer/aggregateCache';
import { resolveProgramIcons, iconCacheDir } from '../viewer/programIcon';
import { computeHubLayout } from '../web/graphLayout';
import { chartZoomScript } from '../web/pageScript';
import { buildDashboardHtml, resetDashboardMemo } from '../web/server';
import { parseDateRange } from '../viewer/dateRange';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const C = 0x2e;
const A = 0x1e;
const T = 0x14;
const LEFT_ALT = 0x38;
const TAB = 0x0f;
const D = 0x20;
const O = 0x18;
const G = 0x22;
const H = 0x23;
const I = 0x17;
const SPACE = 0x0039;
const BACKSPACE = 0x000e;

const CONTEXT = { process: 'Unknown', title: '' };

function keyDown(keycode: number, absoluteMs: number, overrides: Partial<DecodedEvent> = {}): DecodedEvent {
  return {
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs: 0,
    absoluteMs,
    context: CONTEXT,
    ...overrides,
  };
}

const down = (keycode: number, deltaMs: number): KeyEventRecord => ({
  eventType: 'down',
  isRepeat: false,
  shift: false,
  ctrl: false,
  alt: false,
  meta: false,
  keycode,
  deltaMs,
});

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'klog-safety-'));
}

// A 1x1 PNG — small, and real enough to prove the bytes survive a round trip.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function writeSessionFile(dir: string, name: string, startEpochMs: number, parts: Buffer[]): string {
  const filePath = join(dir, name);
  writeFileSync(filePath, Buffer.concat([encodeHeader(startEpochMs), ...parts]));
  return filePath;
}

// Two sessions in two programs, with enough repetition that struggle words,
// a word graph and a per-program breakdown all have real data to work from.
function writeRealisticSessions(dir: string): void {
  writeSessionFile(dir, '20260101T000000.klog', 1_000, [
    encodeContextRecord({ deltaMs: 0, process: 'chrome.exe', title: 'Inbox' }),
    ...[
      down(C, 0),
      down(A, 120),
      down(T, 140),
      down(SPACE, 90),
      down(D, 100),
      down(O, 260),
      down(G, 130),
      down(SPACE, 80),
      down(C, 100),
      down(A, 300),
      down(T, 150),
      down(SPACE, 90),
    ].map(encodeEvent),
  ]);
  writeSessionFile(dir, '20260102T000000.klog', 2_000, [
    encodeContextRecord({ deltaMs: 0, process: 'Code.exe', title: 'main.ts' }),
    ...[
      down(H, 0),
      down(I, 110),
      down(SPACE, 95),
      down(D, 100),
      down(O, 105),
      down(G, 115),
      down(SPACE, 85),
      down(H, 100),
      down(I, 400),
      down(SPACE, 90),
    ].map(encodeEvent),
  ]);
}

// ---------------------------------------------------------------------------
// B1 / B2 — word extraction accounting (viewer/wordStats.ts)
// ---------------------------------------------------------------------------

// INVARIANT. The design deliberately keeps the gap that spans a mid-word
// backspace: a pause to fix a typo *is* struggle (wordStats.ts:13-17). The B1
// fix must not throw this away along with the leaked state.
test('INVARIANT: a mid-word backspace still contributes its gap to the surviving word', () => {
  // c-a-<bs>-t : the buffer never empties, so this stays one word "ct" whose
  // deltas span the correction.
  const instances = extractWordInstances([
    keyDown(C, 0),
    keyDown(A, 100),
    keyDown(BACKSPACE, 200),
    keyDown(T, 400),
    keyDown(SPACE, 500),
  ]);

  assert.equal(instances.length, 1);
  assert.equal(instances[0].word, 'ct');
  assert.deepEqual(instances[0].deltas, [100, 300]);
  assert.equal(instances[0].backspaceCount, 1);
});

// INVARIANT. Backspace with nothing buffered must stay a no-op, not a negative
// or phantom correction.
test('INVARIANT: backspace on an empty buffer records nothing', () => {
  const instances = extractWordInstances([
    keyDown(BACKSPACE, 0),
    keyDown(BACKSPACE, 50),
    keyDown(H, 100),
    keyDown(I, 200),
    keyDown(SPACE, 300),
  ]);

  assert.deepEqual(
    instances.map((i) => ({ word: i.word, deltas: i.deltas, backspaceCount: i.backspaceCount })),
    [{ word: 'hi', deltas: [100], backspaceCount: 0 }],
  );
});

// CHARACTERIZATION (bug B1). Backspacing a word away to empty leaves deltas,
// backspaceCount and lastLetterMs set, so the abandoned word's stats are
// attributed to the next word typed.
//
// !! READ BEFORE FIXING. The obvious fix — `if (buffer.length === 0) reset();`
// after the slice — makes this test pass but BREAKS the deliberate existing
// test at tests/wordStats.test.ts:90 ("gives each word instance its own deltas
// and backspace count"), which types b-<bs>-b-e and asserts the deleted
// keystroke still counts as real typing effort. That case empties the buffer
// too: mechanically it is the same shape as cat-<bs><bs><bs>-dog.
//
// So this needs a decision about what deltas MEAN once the buffer empties, not
// a one-liner. The three options:
//   1. Reset only when the deleted run is substantial (>= 2 backspaces to
//      empty): keeps the b-<bs>-b-e test, severs cat -> dog. A heuristic with
//      a magic number.
//   2. Always reset on empty: cleanest rule, but retires that test and loses
//      single-letter typo corrections.
//   3. Keep today's behaviour and redefine deltas as "all effort since the
//      last word boundary": cheapest, but Struggle still blames dog for cat.
// Note that
// `deltas.length === word.length - 1` is an invariant the analysis proposed,
// not one the codebase ever promised.
//
// Whichever option is taken, update the expectations below to match, and say so
// in the commit message.
test('CHARACTERIZATION (bug B1): backspacing to empty leaks the dead word stats into the next word', () => {
  const instances = extractWordInstances([
    keyDown(C, 0),
    keyDown(A, 100),
    keyDown(T, 200),
    keyDown(BACKSPACE, 300),
    keyDown(BACKSPACE, 400),
    keyDown(BACKSPACE, 500),
    keyDown(D, 600),
    keyDown(O, 700),
    keyDown(G, 800),
    keyDown(SPACE, 900),
  ]);

  assert.equal(instances.length, 1);
  assert.equal(instances[0].word, 'dog');
  // Buggy: 5 gaps for a 3-letter word, and cat's 3 backspaces.
  assert.deepEqual(instances[0].deltas, [100, 100, 400, 100, 100]);
  assert.equal(instances[0].backspaceCount, 3);

  // The property the analysis proposed, stated explicitly so a fix has a
  // target. It does NOT hold today, and options 1 and 3 in the doc would not
  // restore it either — only "always reset on empty" would.
  const holds = instances[0].deltas.length === instances[0].word.length - 1;
  assert.equal(holds, false, 'deltas.length === word.length - 1 does not hold today');
});

// INVARIANT (the constraint B1's fix must not silently violate). This is the
// existing wordStats.test.ts:90 case restated here, so that anyone editing the
// Backspace branch sees both sides of the tension in one file. A single-letter
// typo correction keeps its effort: 2 deltas for a 2-letter word.
//
// If a B1 fix intentionally changes this, change it HERE and in
// tests/wordStats.test.ts:90 together — never in only one.
test('INVARIANT: a single-letter typo correction keeps its typing effort (constrains any B1 fix)', () => {
  const instances = extractWordInstances([
    keyDown(H, 0),
    keyDown(I, 100),
    keyDown(SPACE, 200),
    keyDown(0x30 /* b */, 500),
    keyDown(BACKSPACE, 600),
    keyDown(0x30 /* b */, 700),
    keyDown(0x12 /* e */, 900),
    keyDown(SPACE, 1000),
  ]);

  assert.deepEqual(
    instances.map((i) => ({ word: i.word, deltas: i.deltas, backspaceCount: i.backspaceCount })),
    [
      { word: 'hi', deltas: [100], backspaceCount: 0 },
      // Buffer emptied here too — the same shape as the B1 case above.
      { word: 'be', deltas: [200, 200], backspaceCount: 1 },
    ],
  );
});

// FIXED (was bug B2). Backspace now carries the same isRepeat guard as the
// Space and letter branches, so OS auto-repeat no longer inflates corrections.
test('held-backspace auto-repeat is ignored, so only real corrections are counted', () => {
  const instances = extractWordInstances([
    keyDown(C, 0),
    keyDown(A, 100),
    keyDown(T, 200),
    keyDown(BACKSPACE, 300),
    keyDown(BACKSPACE, 350, { isRepeat: true }),
    keyDown(BACKSPACE, 400, { isRepeat: true }),
    keyDown(C, 500),
    keyDown(A, 600),
    keyDown(T, 700),
    keyDown(SPACE, 800),
  ]);

  assert.equal(instances.length, 1);
  assert.equal(instances[0].backspaceCount, 1, 'one real Backspace, two repeats ignored');

  // A repeat must not pop a letter either: only the one real Backspace deleted
  // a character ("cat" -> "ca"), then "cat" is typed on top of it.
  assert.equal(instances[0].word, 'cacat');
});

// INVARIANT. Backspace repeats are the only unguarded branch; letters and
// space must stay guarded, whatever the B2 fix does.
test('INVARIANT: auto-repeat letters and held space stay ignored', () => {
  const instances = extractWordInstances([
    keyDown(H, 0),
    keyDown(H, 40, { isRepeat: true }),
    keyDown(H, 80, { isRepeat: true }),
    keyDown(I, 120),
    keyDown(SPACE, 200),
    keyDown(SPACE, 240, { isRepeat: true }),
  ]);

  assert.deepEqual(instances.map((i) => i.word), ['hi']);
});

// ---------------------------------------------------------------------------
// B6 — varint bounds (src/varint.ts)
// ---------------------------------------------------------------------------

// INVARIANT. A 5-byte cap must not reject any value the encoder can produce
// for a deltaMs. This is the constraint the fix has to respect.
test('INVARIANT: every 32-bit deltaMs round-trips through the varint in at most 5 bytes', () => {
  const values = [0, 1, 127, 128, 16_383, 16_384, 300_000, 2 ** 24, 2 ** 31, 2 ** 32 - 1];

  for (const value of values) {
    const encoded = encodeVarint(value);
    assert.ok(encoded.length <= 5, `${value} encoded to ${encoded.length} bytes, expected <= 5`);
    assert.equal(decodeVarint(encoded, 0).value, value);
    assert.equal(decodeVarint(encoded, 0).bytesRead, encoded.length);
  }
});

// INVARIANT. readSessionFile already treats RangeError as a truncated trailing
// record, which is why the B6 fix should throw RangeError specifically.
test('INVARIANT: a truncated varint raises RangeError, which the reader treats as truncation', () => {
  // Continuation bit set on the final byte -> runs off the end of the buffer.
  assert.throws(() => decodeVarint(Buffer.from([0x80, 0x80]), 0), RangeError);

  const dir = tempDir();
  const full = Buffer.concat([encodeHeader(1_000), encodeEvent(down(H, 0)), encodeEvent(down(I, 100))]);
  const filePath = join(dir, '20260101T000000.klog');
  writeFileSync(filePath, full.subarray(0, full.length - 1));

  // The truncated tail record is dropped; everything before it survives.
  const { events } = readSessionFile(filePath);
  assert.equal(events.length, 1);
  assert.equal(events[0].keycode, H);
});

// FIXED (was bug B6). decodeVarint now caps at MAX_VARINT_BYTES (5) and throws
// RangeError, which sessionReader already handles as a truncated record.
test('an over-long varint raises RangeError instead of decoding past MAX_SAFE_INTEGER', () => {
  const corrupt = Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f]);

  assert.throws(() => decodeVarint(corrupt, 0), RangeError);

  // A corrupt continuation bit mid-file now stops the read at that record
  // rather than poisoning cumulativeMs for every event after it.
  const dir = tempDir();
  const filePath = join(dir, '20260101T000000.klog');
  writeFileSync(
    filePath,
    Buffer.concat([encodeHeader(1_000), encodeEvent(down(H, 0)), Buffer.from([0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])]),
  );

  const { events } = readSessionFile(filePath);
  assert.equal(events.length, 1, 'the good leading event survives');
  assert.equal(events[0].absoluteMs, 1_000, 'and its timestamp is untouched');
});

// ---------------------------------------------------------------------------
// B7 — unbounded push(...spread) (viewer/aggregateViewer.ts)
// ---------------------------------------------------------------------------

// FIXED (was bug B7). Both merge sites now append element-by-element instead of
// via push(...spread), so neither is bounded by V8's ~125k argument limit.
test('mergeContributions handles more word instances than V8 allows in a spread', () => {
  const INSTANCES = 150_000; // push(...arr) throws at ~125_000
  const contribution: FileContribution = {
    startEpochMs: 1_000,
    totalEvents: INSTANCES,
    totalKeyPresses: INSTANCES,
    totalRepeats: 0,
    keycodeCounts: new Map([[H, INSTANCES]]),
    wordCounts: new Map([['hi', INSTANCES]]),
    edgeCounts: new Map(),
    wordCountsNoStopWords: new Map([['hi', INSTANCES]]),
    edgeCountsNoStopWords: new Map(),
    wordInstances: Array.from({ length: INSTANCES }, () => ({
      word: 'hi',
      deltas: [100],
      backspaceCount: 0,
      process: 'chrome.exe',
    })),
    programKeyPresses: new Map([['chrome.exe', INSTANCES]]),
    programLastUsedMs: new Map([['chrome.exe', 5_000]]),
  };

  const summary = mergeContributions([contribution]);

  assert.equal(summary.byProgram.length, 1);
  assert.equal(summary.byProgram[0].words, INSTANCES);
  assert.equal(summary.totalWords, INSTANCES);
});

// ---------------------------------------------------------------------------
// B9 — per-file error isolation (viewer/aggregateCache.ts)
// ---------------------------------------------------------------------------

// FIXED (was bug B9). buildCachedAggregateSummary now isolates per-file
// failures, so one corrupt session file no longer 500s the dashboard.
test('a corrupt session file is skipped, and the readable ones still aggregate', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const good = buildCachedAggregateSummary(dir);

  writeFileSync(join(dir, '20260103T000000.klog'), Buffer.from('not a klog file at all'));
  const withCorrupt = buildCachedAggregateSummary(dir);

  assert.equal(withCorrupt.sessionCount, 2, 'sessionCount counts readable sessions');
  assert.equal(withCorrupt.totalKeyPresses, good.totalKeyPresses);
  assert.deepEqual(withCorrupt.topWords, good.topWords);
});

test('a zero-length session file is skipped rather than taking the dashboard down', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  writeFileSync(join(dir, '20260103T000000.klog'), Buffer.alloc(0));

  const summary = buildCachedAggregateSummary(dir);
  assert.equal(summary.sessionCount, 2);
  assert.ok(summary.totalKeyPresses > 0);

  // And the page renders rather than throwing.
  assert.ok(buildDashboardHtml(dir).includes('<div class="tab-panel"'));
});

// INVARIANT. buildAggregateSummary takes an explicit, caller-chosen file list,
// so a bad path there is a caller error and must still surface loudly. Only the
// directory-scanning cached path skips.
test('INVARIANT: buildAggregateSummary still throws on an explicitly named corrupt file', () => {
  const dir = tempDir();
  writeFileSync(join(dir, '20260103T000000.klog'), Buffer.from('not a klog file at all'));

  assert.throws(() => buildAggregateSummary([join(dir, '20260103T000000.klog')]), /Invalid session file/);
});

// ---------------------------------------------------------------------------
// B5 — icon extraction failure handling (viewer/programIcon.ts)
// ---------------------------------------------------------------------------

// FIXED (was bug B5). A batch-level extraction failure now throws instead of
// reporting an empty result, so no permanent .none markers are written for
// programs that were never actually tested.
test('a failed extraction batch writes no permanent icon-less markers', () => {
  const dir = tempDir();
  const store = new ProgramPathStore(dir);
  store.record('opera.exe', 'C:\\opera\\opera.exe');
  store.record('code.exe', 'C:\\code\\code.exe');

  // Stands in for a 30s PowerShell timeout inside extractIconsWithPowerShell.
  const icons = resolveProgramIcons(dir, ['opera', 'code'], () => {
    throw new Error('Icon extraction batch failed');
  });

  assert.equal(icons.size, 0);
  const cached = existsSync(iconCacheDir(dir)) ? readdirSync(iconCacheDir(dir)) : [];
  assert.deepEqual(cached, [], 'a later render must be able to retry');
});

// INVARIANT. The genuine "this exe has no icon" case must still be marked, or
// every render re-spawns PowerShell for an uninstalled program forever. An
// extractor that succeeds but omits a name is exactly that case.
test('INVARIANT: an exe the extractor succeeds on but omits is still marked icon-less', () => {
  const dir = tempDir();
  const store = new ProgramPathStore(dir);
  store.record('opera.exe', 'C:\\opera\\opera.exe');
  store.record('gone.exe', 'C:\\gone\\gone.exe');

  // Batch succeeded; "gone" simply has no extractable icon.
  const icons = resolveProgramIcons(dir, ['opera', 'gone'], () => new Map([['opera', PNG]]));

  assert.ok(icons.has('opera'));
  assert.equal(icons.has('gone'), false);
  assert.deepEqual(readdirSync(iconCacheDir(dir)).sort(), ['gone.none', 'opera.png']);
});

// INVARIANT. The throwing path must keep degrading to "no markers" — this is
// the behaviour the B5 fix routes the batch failure into.
test('INVARIANT: an extractor that throws writes no markers, so a later render retries', () => {
  const dir = tempDir();
  new ProgramPathStore(dir).record('opera.exe', 'C:\\opera\\opera.exe');

  const icons = resolveProgramIcons(dir, ['opera'], () => {
    throw new Error('powershell timed out');
  });

  assert.equal(icons.size, 0);
  const cached = existsSync(iconCacheDir(dir)) ? readdirSync(iconCacheDir(dir)) : [];
  assert.deepEqual(cached, []);
});

// ---------------------------------------------------------------------------
// P10 / P12 — dashboard build memoization and cache invalidation
// ---------------------------------------------------------------------------

// INVARIANT. The whole point of the P10 memo is that repeat renders are free.
// It is only safe if the render is already a pure function of the session
// files — this asserts exactly that.
test('INVARIANT: buildDashboardHtml is deterministic for unchanged session files', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);

  const first = buildDashboardHtml(dir);
  const second = buildDashboardHtml(dir);
  const third = buildDashboardHtml(dir);

  assert.equal(first, second);
  assert.equal(second, third);
  assert.ok(first.includes('<!DOCTYPE html>') || first.includes('<!doctype html>'));
});

// P10. Proves the memo is genuinely consulted, deterministically rather than by
// timing. The probe: rewrite a session file with DIFFERENT content at exactly
// the same byte length, then restore its mtime. Keycodes are a fixed-width
// 2-byte field, so the file's stat signature is unchanged — which is precisely
// what the memo key is built from. A memoized call must therefore still return
// the old page, and a forced rebuild must see the new content.
//
// This deliberately steps outside what the key can detect; real capture only
// ever appends, which always changes the size.
test('buildDashboardHtml serves a memoized page when the input signature is unchanged', () => {
  const dir = tempDir();
  const name = '20260101T000000.klog';
  const events = [down(C, 0), down(A, 120), down(T, 140), down(SPACE, 90)];
  writeSessionFile(dir, name, 1_000, [
    encodeContextRecord({ deltaMs: 0, process: 'chrome.exe', title: 'Inbox' }),
    ...events.map(encodeEvent),
  ]);

  // Pin the mtime to a whole second both times: statSync reports mtimeMs as a
  // float with sub-millisecond precision that utimesSync cannot reproduce, so
  // restoring a captured mtime afterwards would not round-trip exactly.
  const PINNED = new Date(1_700_000_000_000);
  utimesSync(join(dir, name), PINNED, PINNED);
  const original = statSync(join(dir, name));

  resetDashboardMemo();
  const before = buildDashboardHtml(dir);
  assert.ok(before.includes('cat'), 'fixture should render the word "cat"');

  // Same shape, same deltas, same byte length — only the letters differ.
  writeSessionFile(dir, name, 1_000, [
    encodeContextRecord({ deltaMs: 0, process: 'chrome.exe', title: 'Inbox' }),
    ...[down(D, 0), down(O, 120), down(G, 140), down(SPACE, 90)].map(encodeEvent),
  ]);
  utimesSync(join(dir, name), PINNED, PINNED);
  const rewritten = statSync(join(dir, name));
  assert.equal(rewritten.size, original.size, 'probe must preserve the file size');
  assert.equal(rewritten.mtimeMs, original.mtimeMs, 'probe must preserve the mtime');
  rmSync(defaultCachePath(dir), { force: true });

  assert.equal(buildDashboardHtml(dir), before, 'unchanged signature must serve the memoized page');

  resetDashboardMemo();
  const after = buildDashboardHtml(dir);
  assert.ok(after.includes('dog'), 'a forced rebuild must see the new content');
  assert.notEqual(after, before);
});

// INVARIANT. Two different sessions directories must not share a memo entry.
test('INVARIANT: the memo is keyed per sessions directory', () => {
  const a = tempDir();
  const b = tempDir();
  writeRealisticSessions(a);
  writeSessionFile(b, '20260101T000000.klog', 1_000, [
    encodeContextRecord({ deltaMs: 0, process: 'slack.exe', title: 'General' }),
    ...[down(H, 0), down(I, 100), down(SPACE, 100)].map(encodeEvent),
  ]);

  const htmlA = buildDashboardHtml(a);
  const htmlB = buildDashboardHtml(b);

  assert.notEqual(htmlA, htmlB);
  assert.ok(htmlB.includes('slack'));
  assert.equal(htmlB.includes('chrome'), false);
  // And going back to the first directory still yields its own page.
  assert.equal(buildDashboardHtml(a), htmlA);
});

// INVARIANT. The memo must invalidate when a file grows. Appending changes both
// size and mtime, which is the key the memo (and P12's simplified cache rule)
// keys on.
test('INVARIANT: buildDashboardHtml reflects newly appended keystrokes', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const before = buildDashboardHtml(dir);

  writeSessionFile(dir, '20260103T000000.klog', 3_000, [
    encodeContextRecord({ deltaMs: 0, process: 'slack.exe', title: 'General' }),
    ...[down(H, 0), down(I, 100), down(SPACE, 100)].map(encodeEvent),
  ]);
  const after = buildDashboardHtml(dir);

  assert.notEqual(before, after);
  assert.equal(before.includes('slack'), false);
  assert.ok(after.includes('slack'));
});

// INVARIANT. This is the core P12 claim: size+mtime alone already detects a
// changed file, so the hot-file special case can be deleted without loss.
test('INVARIANT: a changed non-hot file is recomputed, detected by size and mtime alone', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);

  buildCachedAggregateSummary(dir); // seed the cache
  const cachedNames = Object.keys(loadCacheFile(defaultCachePath(dir)).files);
  assert.ok(cachedNames.includes('20260101T000000.klog'));

  // Rewrite the older (non-hot) file with different content.
  writeSessionFile(dir, '20260101T000000.klog', 1_000, [
    encodeContextRecord({ deltaMs: 0, process: 'chrome.exe', title: 'Inbox' }),
    ...[down(C, 0), down(A, 100), down(T, 100), down(SPACE, 100)].map(encodeEvent),
  ]);

  const after = buildCachedAggregateSummary(dir);
  const direct = buildAggregateSummary([
    join(dir, '20260101T000000.klog'),
    join(dir, '20260102T000000.klog'),
  ]);

  assert.equal(after.totalKeyPresses, direct.totalKeyPresses);
  assert.deepEqual(after.topWords, direct.topWords);
});

// INVARIANT. The strongest guard on both P12 and M14: whatever the cache does
// internally, a cached build must equal an uncached one field for field —
// including on a second run, when the cache is actually being read back.
test('INVARIANT: a cached build equals an uncached build across every summary field', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const files = [join(dir, '20260101T000000.klog'), join(dir, '20260102T000000.klog')];

  const uncached = buildAggregateSummary(files, { topLimit: 50 });
  const coldCache = buildCachedAggregateSummary(dir, { topLimit: 50 });
  const warmCache = buildCachedAggregateSummary(dir, { topLimit: 50 });

  assert.deepEqual(coldCache, uncached);
  assert.deepEqual(warmCache, uncached);
});

// INVARIANT. The date-range filter is applied once, inside mergeContributions
// — it must never reach loadCachedContributions or the per-file cache it
// persists, or switching ranges would need a CACHE_VERSION bump and every
// user would pay a full recompute on upgrade. This also underpins the
// dashboard server's two-merge pattern (one all-time, one range-scoped for
// Insights, both over the same loadCachedContributions() call) — neither
// merge can taint what's on disk for the other. The probe: build under a
// narrow range that excludes one of the two realistic sessions, then confirm
// the cache file on disk still holds an entry for BOTH files regardless.
test('INVARIANT: a date range filters the merged summary but never the per-file cache', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);

  // Both fixture sessions carry a startEpochMs of 1_000/2_000 (1970-01-01,
  // near-UTC midnight), so a range naming a day decades later excludes both
  // — unambiguous proof the filter reached the merged summary.
  const range = parseDateRange(new URLSearchParams('from=2030-01-01&to=2030-01-01'));
  const filtered = buildCachedAggregateSummary(dir, { range });
  assert.equal(filtered.sessionCount, 0);

  const cache = loadCacheFile(defaultCachePath(dir));
  assert.deepEqual(Object.keys(cache.files).sort(), ['20260101T000000.klog', '20260102T000000.klog']);
});

// INVARIANT. Same determinism guarantee as buildDashboardHtml is
// deterministic for unchanged session files above, but exercised with an
// explicit range — the LRU memo keying on range must not introduce any
// wall-clock dependence of its own.
test('INVARIANT: buildDashboardHtml is deterministic for an explicit range, and the memo distinguishes ranges', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const range = parseDateRange(new URLSearchParams('from=2026-01-01&to=2026-01-01'));

  const first = buildDashboardHtml(dir, range);
  const second = buildDashboardHtml(dir, range);
  assert.equal(first, second);

  const allTime = buildDashboardHtml(dir);
  assert.notEqual(first, allTime);
  // And the range-scoped entry must still be the one served on a third call,
  // proving the LRU didn't confuse the two keys.
  assert.equal(buildDashboardHtml(dir, range), first);
});

// ---------------------------------------------------------------------------
// M14 — the metric-plumbing tax (viewer/aggregate*.ts)
// ---------------------------------------------------------------------------

// INVARIANT. serialize/deserialize are two hand-maintained mirrors; the M14
// fix replaces them with one generic walk. This asserts every field of a
// non-trivial contribution survives the round trip, so a field dropped from
// one side is caught.
test('INVARIANT: every FileContribution field survives a cache serialize/deserialize round trip', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const filePath = join(dir, '20260101T000000.klog');

  const direct = computeFileContribution(filePath);

  // Force the file through the cache: it is non-hot, so it gets serialized...
  buildCachedAggregateSummary(dir);
  // ...and this second build deserializes it back.
  const cache = loadCacheFile(defaultCachePath(dir));
  const entry = cache.files['20260101T000000.klog'];
  assert.ok(entry, 'the non-hot file should be cached');

  // No field of the live shape may be missing from the serialized shape.
  const liveKeys = Object.keys(direct).sort();
  const storedKeys = Object.keys(entry.contribution).sort();
  assert.deepEqual(storedKeys, liveKeys, 'serialized shape drifted from FileContribution');

  // And the values must be equivalent, Maps compared as entry lists.
  for (const key of liveKeys) {
    const live = (direct as unknown as Record<string, unknown>)[key];
    const stored = (entry.contribution as unknown as Record<string, unknown>)[key];
    if (live instanceof Map) {
      assert.deepEqual(stored, [...live], `Map field ${key} did not round-trip`);
    } else {
      assert.deepEqual(stored, live, `field ${key} did not round-trip`);
    }
  }
});

// INVARIANT. The cache version literal is repeated at six sites; the M14 fix
// hoists it to one constant. Any bump must still cause a stale cache to be
// discarded rather than trusted.
test('INVARIANT: a cache written under a different version is discarded, not trusted', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const cachePath = defaultCachePath(dir);

  buildCachedAggregateSummary(dir);
  const good = loadCacheFile(cachePath);
  assert.ok(Object.keys(good.files).length > 0);

  // Same shape, wrong version — must not be honoured.
  const current = JSON.parse(readFileSync(cachePath, 'utf8'));
  writeFileSync(cachePath, JSON.stringify({ ...current, version: current.version + 1 }));
  assert.deepEqual(loadCacheFile(cachePath).files, {});

  // And the build still produces correct results from scratch.
  const rebuilt = buildCachedAggregateSummary(dir);
  const direct = buildAggregateSummary([
    join(dir, '20260101T000000.klog'),
    join(dir, '20260102T000000.klog'),
  ]);
  assert.deepEqual(rebuilt, direct);
});

// INVARIANT. Per-program folding reads instance.context.process. P11 proposes
// dropping .title from the cached instance; this pins what must still work
// afterwards.
test('INVARIANT: per-program word attribution survives regardless of window title', () => {
  const contribution: FileContribution = {
    startEpochMs: 1_000,
    totalEvents: 4,
    totalKeyPresses: 4,
    totalRepeats: 0,
    keycodeCounts: new Map([[H, 4]]),
    wordCounts: new Map([['hi', 2], ['dog', 2]]),
    edgeCounts: new Map(),
    wordCountsNoStopWords: new Map([['hi', 2], ['dog', 2]]),
    edgeCountsNoStopWords: new Map(),
    // Same program, two different titles — the fold must ignore the title.
    wordInstances: [
      { word: 'hi', deltas: [100], backspaceCount: 0, process: 'chrome.exe' },
      { word: 'hi', deltas: [100], backspaceCount: 0, process: 'chrome.exe' },
      { word: 'dog', deltas: [100, 100], backspaceCount: 0, process: 'Chrome.exe' },
      { word: 'dog', deltas: [100, 100], backspaceCount: 0, process: 'chrome.exe' },
    ],
    programKeyPresses: new Map([['chrome.exe', 3], ['Chrome.exe', 1]]),
    programLastUsedMs: new Map([['chrome.exe', 5_000], ['Chrome.exe', 6_000]]),
  };

  const summary = mergeContributions([contribution], { topLimit: 10 });

  assert.equal(summary.byProgram.length, 1, 'case variants fold into one program');
  assert.equal(summary.byProgram[0].process, 'chrome');
  assert.equal(summary.byProgram[0].words, 4);
  assert.equal(summary.byProgram[0].lastUsedMs, 6_000);
  assert.deepEqual(
    summary.byProgram[0].topWords.map((w) => w.word).sort(),
    ['dog', 'hi'],
  );
});

// ---------------------------------------------------------------------------
// M18 — topLimit's three meanings (viewer/aggregateViewer.ts)
// ---------------------------------------------------------------------------

// CHARACTERIZATION (issue M18). topLimit reaches topWords/topKeycodes but not
// computeStruggleWords, which silently falls back to its own default of 10.
//
// TO FIX: pass the limit through (or split the option), then change the
// struggle expectation below to match the requested limit. This is a visible
// behaviour change, not a pure refactor — that is why it is pinned.
test('CHARACTERIZATION (issue M18): topLimit widens the word charts but never reaches struggle words', () => {
  // 14 distinct words, each typed often enough and with a distinct rhythm, so
  // all 14 are struggle-eligible (MIN_OCCURRENCES is 10).
  const wordCounts = new Map<string, number>();
  const wordInstances = [];
  for (let i = 0; i < 14; i++) {
    const word = `w${i}`;
    wordCounts.set(word, 2);
    for (let rep = 0; rep < 10; rep++) {
      wordInstances.push({
        word,
        deltas: [100 + i * 10],
        backspaceCount: i,
        process: 'chrome.exe',
      });
    }
  }

  const contribution: FileContribution = {
    startEpochMs: 1_000,
    totalEvents: 28,
    totalKeyPresses: 28,
    totalRepeats: 0,
    keycodeCounts: new Map(Array.from({ length: 14 }, (_, i) => [i + 2, 2] as [number, number])),
    wordCounts,
    edgeCounts: new Map(),
    wordCountsNoStopWords: wordCounts,
    edgeCountsNoStopWords: new Map(),
    wordInstances,
    programKeyPresses: new Map([['chrome.exe', 28]]),
    programLastUsedMs: new Map([['chrome.exe', 5_000]]),
  };

  const summary = mergeContributions([contribution], { topLimit: 14 });

  assert.equal(summary.topWords.length, 14, 'topWords honours topLimit');
  assert.equal(summary.topKeycodes.length, 14, 'topKeycodes honours topLimit');
  assert.equal(summary.struggleWords.length, 10, 'struggleWords is stuck at its own default');

  // computeStruggleWords does accept a limit — it is simply never passed one.
  assert.equal(computeStruggleWords(wordInstances, 14).length, 14);
});

// ---------------------------------------------------------------------------
// M15 — chart geometry duplicated between server and client
// ---------------------------------------------------------------------------

// INVARIANT. The client re-lays out every bar on the first scroll or pan, so
// its geometry must equal the geometry the server drew with. M15 removed the
// duplicated literals; this asserts the values the client actually receives
// still agree with the ones the server rendered into the SVG — the property the
// old literal-comparison test was really protecting.
test('INVARIANT: the client chart script receives the geometry the server rendered with', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const html = buildDashboardHtml(dir);

  const clientVar = (name: string): number => {
    const match = html.match(new RegExp(`var ${name} = ([0-9.]+);`));
    assert.ok(match, `client chart script should declare ${name}`);
    return Number(match[1]);
  };

  // renderGridlines draws each gridline from MARGIN_LEFT to MARGIN_LEFT +
  // CHART_WIDTH, so the server's own output pins both values.
  const gridline = html.match(/<line class="gridline" x1="([0-9.]+)" y1="[0-9.]+" x2="([0-9.]+)"/);
  assert.ok(gridline, 'expected at least one server-rendered gridline');

  assert.equal(clientVar('MARGIN_LEFT'), Number(gridline[1]), 'left margin disagrees');
  assert.equal(
    clientVar('MARGIN_LEFT') + clientVar('CHART_WIDTH'),
    Number(gridline[2]),
    'plot right edge disagrees',
  );

  // The bar-label offset is used server-side at MARGIN_TOP + CHART_HEIGHT +
  // LABEL_Y_OFFSET, which the rotated label's y attribute records verbatim.
  const label = html.match(/<text class="word-label" x="[0-9.]+" y="([0-9.]+)"/);
  assert.ok(label, 'expected at least one server-rendered bar label');
  assert.equal(
    clientVar('MARGIN_TOP') + clientVar('CHART_HEIGHT') + clientVar('LABEL_Y_OFFSET'),
    Number(label[1]),
    'label baseline disagrees',
  );
});

// INVARIANT. chartZoomScript must emit exactly what it is handed — the
// mechanism M15 relies on.
test('INVARIANT: chartZoomScript emits the geometry it is given', () => {
  const script = chartZoomScript({
    MARGIN_LEFT: 11,
    MARGIN_TOP: 22,
    MARGIN_RIGHT: 33,
    SVG_HEIGHT: 600,
    CHART_WIDTH: 333,
    CHART_HEIGHT: 444,
    BAR_GAP_RATIO: 0.55,
    LABEL_Y_OFFSET: 6,
    LABEL_MIN_SLOT_WIDTH: 77,
    TICK_COUNT: 8,
  });

  for (const [name, value] of Object.entries({
    MARGIN_LEFT: 11,
    MARGIN_TOP: 22,
    MARGIN_RIGHT: 33,
    SVG_HEIGHT: 600,
    CHART_WIDTH: 333,
    CHART_HEIGHT: 444,
    BAR_GAP_RATIO: 0.55,
    LABEL_Y_OFFSET: 6,
    LABEL_MIN_SLOT_WIDTH: 77,
    TICK_COUNT: 8,
  })) {
    assert.ok(script.includes(`var ${name} = ${value};`), `${name} was not emitted`);
  }
});

// INVARIANT. No stray copy of the geometry may creep back into the client
// script as a literal.
test('INVARIANT: the client chart script declares no hardcoded geometry literals', () => {
  const scriptSrc = readFileSync(new URL('../web/pageScript.ts', import.meta.url), 'utf8');

  for (const name of [
    'MARGIN_LEFT',
    'MARGIN_TOP',
    'CHART_WIDTH',
    'CHART_HEIGHT',
    'BAR_GAP_RATIO',
    'LABEL_Y_OFFSET',
    'LABEL_MIN_SLOT_WIDTH',
    'TICK_COUNT',
  ]) {
    assert.equal(
      new RegExp(`var ${name} = [0-9.]+;`).test(scriptSrc),
      false,
      `${name} is hardcoded again in pageScript.ts — it must come from ChartGeometry`,
    );
  }
});

// INVARIANT. The two computeYAxisTicks implementations must agree. The server
// one is tested directly in chart.test.ts; this pins that the client twin is
// still present and textually parallel, so M15 can collapse them safely.
test('INVARIANT: the client keeps a computeYAxisTicks/tickToY twin of the server math', () => {
  const scriptSrc = readFileSync(new URL('../web/pageScript.ts', import.meta.url), 'utf8');

  assert.ok(scriptSrc.includes('function computeYAxisTicks(maxCount)'), 'client tick twin missing');
  assert.ok(scriptSrc.includes('function tickToY(tick, topTick)'), 'client tickToY twin missing');
  // The nice-number ladder is the part most likely to drift silently.
  for (const branch of ['normalized <= 1', 'normalized <= 2', 'normalized <= 5']) {
    assert.ok(scriptSrc.includes(branch), `client tick math lost the "${branch}" branch`);
  }
});

// ---------------------------------------------------------------------------
// M16 — wheel tabs vs tab panels
// ---------------------------------------------------------------------------

// INVARIANT. Two hand-synced lists today, one derived list after M16. Either
// way, every spoke must have a panel and every panel a spoke, in the same
// order — a mismatch renders a blank screen with no error.
test('INVARIANT: every wheel spoke has a matching tab panel, in the same order', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const html = buildDashboardHtml(dir);

  const spokes = [...html.matchAll(/<textPath href="#spoke-arc-\d+" startOffset="50%">([^<]*)<\/textPath>/g)].map(
    (m) => m[1],
  );
  const panels = [...html.matchAll(/<div class="tab-panel" data-tab="([^"]*)"/g)].map((m) => m[1]);

  assert.ok(spokes.length > 0, 'no wheel spokes rendered');
  assert.deepEqual(panels, spokes, 'wheel spokes and tab panels are out of sync');

  // Exactly one panel is visible on load; the rest are display:none.
  const visible = [...html.matchAll(/<div class="tab-panel" data-tab="([^"]*)"([^>]*)>/g)].filter(
    (m) => !m[2].includes('display: none'),
  );
  assert.equal(visible.length, 1, 'exactly one tab panel should be visible on load');
  assert.equal(visible[0][1], spokes[0], 'the visible panel should be the first spoke');
});

// ---------------------------------------------------------------------------
// P13 — chart scene multiplication
// ---------------------------------------------------------------------------

// INVARIANT. P13 collapses 12 scenes into fewer. Whatever the scene count
// becomes, the visible data must not change: the Top-N control must still be
// able to show the same first-N entries of each dataset.
test('INVARIANT: each Top-N view shows the correct prefix of its dataset', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const html = buildDashboardHtml(dir);

  const summaryWords = buildCachedAggregateSummary(dir, { topLimit: 50 }).topWords;
  assert.ok(summaryWords.length > 0, 'fixture should produce words');

  // The default (words-10) scene must carry exactly the top-10 prefix, in order.
  const sceneHtml = html.match(/data-scene="words-10"[\s\S]*?(?=data-scene=|<\/svg>)/)?.[0] ?? '';
  assert.notEqual(sceneHtml, '', 'the words-10 scene should exist');

  const rendered = [...sceneHtml.matchAll(/data-word="([^"]*)"/g)].map((m) => m[1]);
  const expected = summaryWords.slice(0, 10).map((w) => w.word);
  assert.deepEqual(rendered, expected);
});

// INVARIANT. The redundancy P13 exploits: the 10-scene is a strict prefix of
// the 25-scene, which is a strict prefix of the 50-scene. If that ever stopped
// being true, collapsing the scenes would change what users see.
test('INVARIANT: each Top-N scene is a strict prefix of the next larger one', () => {
  const dir = tempDir();
  writeRealisticSessions(dir);
  const html = buildDashboardHtml(dir);

  const wordsIn = (sceneId: string): string[] => {
    const sceneHtml = html.match(new RegExp(`data-scene="${sceneId}"[\\s\\S]*?(?=data-scene=|</svg>)`))?.[0] ?? '';
    return [...sceneHtml.matchAll(/data-word="([^"]*)"/g)].map((m) => m[1]);
  };

  const datasets = [
    'words',
    'words-no-stopwords',
    'words-no-singles',
    'words-no-stopwords-no-singles',
    'characters',
    'characters-no-space',
  ];
  for (const dataset of datasets) {
    const ten = wordsIn(`${dataset}-10`);
    const twentyFive = wordsIn(`${dataset}-25`);
    const fifty = wordsIn(`${dataset}-50`);

    assert.deepEqual(twentyFive.slice(0, ten.length), ten, `${dataset}-10 is not a prefix of ${dataset}-25`);
    assert.deepEqual(fifty.slice(0, twentyFive.length), twentyFive, `${dataset}-25 is not a prefix of ${dataset}-50`);
  }
});

// ---------------------------------------------------------------------------
// P10 — graph layout determinism
// ---------------------------------------------------------------------------

// INVARIANT. Memoizing the dashboard (P10) is only correct if the layout is a
// pure function of its input. The module comment claims deterministic
// placement; this proves it.
test('INVARIANT: computeHubLayout is deterministic for identical input', () => {
  const wordCounts = new Map<string, number>();
  for (let i = 0; i < 40; i++) wordCounts.set(`w${i}`, 40 - i);
  const edgeCounts = new Map<string, number>();
  const words = [...wordCounts.keys()];
  for (let i = 0; i < words.length - 1; i++) edgeCounts.set(`${words[i]}|${words[i + 1]}`, 5);

  const graph = buildHubGraph(wordCounts, edgeCounts, { hubCount: 5 });
  assert.ok(graph.hubs.some((h) => h.satellites.length > 0), 'fixture should produce hubs with satellites');

  const a = computeHubLayout(graph);
  const b = computeHubLayout(graph);

  assert.deepEqual(a, b);
});

// ---------------------------------------------------------------------------
// M17 — duplicated helpers
// ---------------------------------------------------------------------------

// INVARIANT. A window record never ends a word. The poller writes one up to 3 s
// after the switch, so where it lands among the letters means nothing. Words
// used to be cut there, which reported "al" + "gorithm" as the word "gorithm".
// The key press that switched windows (Alt+Tab) is what ends a word.
test('INVARIANT: a window record leaves a word whole, and Alt+Tab ends it', () => {
  const code = { process: 'Code.exe', title: 'a.ts' };
  const chrome = { process: 'chrome.exe', title: 'Inbox' };

  const instances = extractWordInstances([
    keyDown(H, 0, { context: code }),
    keyDown(LEFT_ALT, 100, { context: code, alt: true }),
    keyDown(TAB, 150, { context: code, alt: true }),
    // Typed in the new window before the poller noticed it.
    keyDown(D, 400, { context: code }),
    keyDown(O, 500, { context: chrome }),
    keyDown(G, 600, { context: chrome }),
    keyDown(SPACE, 700, { context: chrome }),
  ]);

  assert.deepEqual(instances.map((i) => i.word), ['dog']);
  assert.equal(instances[0].process, chrome.process, 'credited to the window the record names');
  assert.equal('title' in instances[0], false, 'window titles must not be retained on word instances');
});

// INVARIANT. UNKNOWN_CONTEXT is declared twice; M17 exports one. The two must
// stay identical, which is observable through a context-less session file.
test('INVARIANT: a session file with no context records reads back as the Unknown context', () => {
  const dir = tempDir();
  const filePath = writeSessionFile(dir, '20260101T000000.klog', 1_000, [
    encodeEvent(down(H, 0)),
    encodeEvent(down(I, 100)),
  ]);

  const { events } = readSessionFile(filePath);

  assert.equal(events.length, 2);
  for (const event of events) {
    assert.deepEqual(event.context, { process: 'Unknown', title: '' });
  }

  const summary = buildAggregateSummary([filePath]);
  assert.deepEqual(summary.byProgram.map((p) => p.process), ['Unknown']);
});

// ---------------------------------------------------------------------------
// B4 — the shutdown flush the signal handlers exist to reach
// ---------------------------------------------------------------------------

// INVARIANT. This is the data B4 was losing on every stop: events sitting in
// the writer's buffer below the 50-event auto-flush threshold are only written
// by stop(). main.ts now reaches stop() from SIGINT/SIGTERM/SIGBREAK/SIGHUP and
// from 'exit', and stop-capture.ps1 asks politely before forcing — but all of
// that is only worth anything if stop() actually flushes.
test('INVARIANT: SessionWriter.stop flushes a partial buffer that never hit the auto-flush threshold', () => {
  const dir = tempDir();
  const writer = new SessionWriter(dir);
  writer.start();

  // Well under FLUSH_EVENT_COUNT (50), so nothing has been written yet.
  for (let i = 0; i < 7; i++) {
    writer.recordEvent({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode: H,
    });
  }

  const filePath = writer.getFilePath();
  assert.equal(readSessionFile(filePath).events.length, 0, 'buffered events should not be on disk yet');

  writer.stop();

  assert.equal(
    readSessionFile(filePath).events.length,
    7,
    'stop() must flush the tail — this is what every session used to lose',
  );
});

// INVARIANT. shutdown() runs from several signals plus 'exit', so it must be
// safe to call more than once. SessionWriter.stop is the part that would throw
// (closeSync on an already-closed fd), so it is pinned here.
test('INVARIANT: stopping twice is safe, since several shutdown paths can both fire', () => {
  const dir = tempDir();
  const writer = new SessionWriter(dir);
  writer.start();
  writer.recordEvent({
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode: H,
  });

  writer.stop();
  assert.doesNotThrow(() => writer.stop());
  assert.equal(readSessionFile(writer.getFilePath()).events.length, 1);
});
