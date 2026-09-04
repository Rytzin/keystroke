import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { encodeHeader, encodeEvent, encodeContextRecord, type KeyEventRecord } from '../src/binaryFormat';
import {
  listSessionFiles,
  buildAggregateSummary,
  formatAggregateSummary,
  type AggregateSummary,
} from '../viewer/aggregateViewer';
import { STOP_WORDS } from '../viewer/stopWords';
import { parseDateRange } from '../viewer/dateRange';

function writeSessionFile(dir: string, name: string, startEpochMs: number, events: KeyEventRecord[]): string {
  const filePath = join(dir, name);
  const buffers = [encodeHeader(startEpochMs), ...events.map(encodeEvent)];
  writeFileSync(filePath, Buffer.concat(buffers));
  return filePath;
}

// Absorbs every AggregateSummary field a formatAggregateSummary test doesn't
// care about, so adding one to the summary doesn't break these fixtures —
// same idea as dashboardData() in page.test.ts.
function summaryFixture(overrides: Partial<AggregateSummary>): AggregateSummary {
  return {
    sessionCount: 0,
    earliestStartMs: null,
    latestStartMs: null,
    totalEvents: 0,
    totalKeyPresses: 0,
    totalRepeats: 0,
    totalWords: 0,
    totalWordsNoStopWords: 0,
    totalWordsNoSingleLetters: 0,
    totalWordsNoStopWordsNoSingleLetters: 0,
    totalKeyPressesNoSpace: 0,
    distinctWords: 0,
    distinctWordsNoStopWords: 0,
    distinctWordsNoSingleLetters: 0,
    distinctWordsNoStopWordsNoSingleLetters: 0,
    distinctKeys: 0,
    distinctKeysNoSpace: 0,
    topKeycodes: [],
    topKeycodesNoSpace: [],
    topWords: [],
    topWordsNoStopWords: [],
    topWordsNoSingleLetters: [],
    topWordsNoStopWordsNoSingleLetters: [],
    struggleWords: [],
    struggleWordsNoSingleLetters: [],
    wordGraph: { nodes: [], edges: [] },
    wordGraphNoStopWords: { nodes: [], edges: [] },
    wordGraphNoSingleLetters: { nodes: [], edges: [] },
    wordGraphNoStopWordsNoSingleLetters: { nodes: [], edges: [] },
    byProgram: [],
    ...overrides,
  };
}

test('listSessionFiles returns only .klog files sorted by name, and empty for a missing directory', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    writeFileSync(join(dir, 'notes.txt'), 'ignore me');
    writeSessionFile(dir, 'b.klog', 1000, []);
    writeSessionFile(dir, 'a.klog', 1000, []);

    const files = listSessionFiles(dir);
    assert.deepEqual(
      files.map((f) => basename(f)),
      ['a.klog', 'b.klog'],
    );
    assert.deepEqual(listSessionFiles(join(dir, 'does-not-exist')), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary combines counts, date range, and top keys across sessions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const aDown: KeyEventRecord = {
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode: 0x001e,
      deltaMs: 100,
    };
    const aUp: KeyEventRecord = { ...aDown, eventType: 'up' };
    const aRepeat: KeyEventRecord = { ...aDown, isRepeat: true };
    const bDown: KeyEventRecord = { ...aDown, keycode: 0x0030 };

    const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, [aDown, aUp, aRepeat]);
    const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, [aDown, bDown, bDown]);

    const summary = buildAggregateSummary([file1, file2]);
    assert.equal(summary.sessionCount, 2);
    assert.equal(summary.earliestStartMs, 1000);
    assert.equal(summary.latestStartMs, 2000);
    assert.equal(summary.totalEvents, 6);
    assert.equal(summary.totalKeyPresses, 4);
    assert.equal(summary.totalRepeats, 1);
    assert.deepEqual(summary.topKeycodes[0], { keycode: 0x001e, count: 2 });
    assert.deepEqual(summary.topKeycodes[1], { keycode: 0x0030, count: 2 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary excludes the space key from topKeycodesNoSpace but not topKeycodes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 0,
    });
    const SPACE = 0x0039;
    const A = 0x001e;

    const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      down(SPACE),
      down(SPACE),
      down(SPACE),
      down(A),
    ]);

    const summary = buildAggregateSummary([file]);
    assert.deepEqual(summary.topKeycodes[0], { keycode: SPACE, count: 3 });
    assert.equal(
      summary.topKeycodesNoSpace.some((entry) => entry.keycode === SPACE),
      false,
    );
    assert.deepEqual(summary.topKeycodesNoSpace[0], { keycode: A, count: 1 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary tallies words across sessions, ignoring the session boundary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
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
    const H = 0x23;
    const I = 0x17;
    const B = 0x30;
    const Y = 0x15;
    const E = 0x12;
    const SPACE = 0x0039;

    // file1: "hi hi "
    const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      down(H, 0),
      down(I, 100),
      down(SPACE, 100),
      down(H, 500),
      down(I, 100),
      down(SPACE, 100),
    ]);
    // file2: "bye "
    const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, [
      down(B, 0),
      down(Y, 100),
      down(E, 100),
      down(SPACE, 100),
    ]);

    const summary = buildAggregateSummary([file1, file2]);
    assert.deepEqual(summary.topWords, [
      { word: 'hi', count: 2 },
      { word: 'bye', count: 1 },
    ]);
    // "bye" only appears once, so it's below the occurrence threshold and
    // shouldn't show up as a struggle-word candidate at all.
    assert.deepEqual(
      summary.struggleWords.map((w) => w.word),
      ['hi'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary computes a wordGraph, never linking words across a session boundary', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 0,
    });
    const Q = 0x10;
    const U = 0x16;
    const I = 0x17;
    const C = 0x2e;
    const K = 0x25;
    const F = 0x21;
    const O = 0x18;
    const X = 0x2d;
    const A = 0x1e;
    const T = 0x14;
    const J = 0x24;
    const M = 0x32;
    const P = 0x19;
    const SPACE = 0x0039;
    const word = (codes: number[]) => [...codes.map(down), down(SPACE)];

    // file1: "quick cat" — file2: "fox jump" — each file gives its first
    // word a real within-file edge (so it survives buildWordGraph's
    // edgeless-node filter) while still testing the thing this test is
    // actually about: if the two files' word instances were concatenated
    // before counting edges, "quick|fox" would wrongly appear as an edge,
    // since they'd look adjacent.
    const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      ...word([Q, U, I, C, K]),
      ...word([C, A, T]),
    ]);
    const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, [
      ...word([F, O, X]),
      ...word([J, U, M, P]),
    ]);

    const summary = buildAggregateSummary([file1, file2], { wordGraph: { minEdgeWeight: 1 } });
    assert.ok(summary.wordGraph.nodes.some((n) => n.word === 'quick'));
    assert.ok(summary.wordGraph.nodes.some((n) => n.word === 'fox'));
    assert.equal(
      summary.wordGraph.edges.some(
        (e) => (e.a === 'quick' && e.b === 'fox') || (e.a === 'fox' && e.b === 'quick'),
      ),
      false,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary computes struggleWords from per-word timing and backspace data across sessions', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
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
    const H = 0x23;
    const I = 0x17;
    const SPACE = 0x0039;
    const BACKSPACE = 0x000e;

    // "h" "i" <backspace> "i" <space>, twice, split across two session
    // files — one backspace correction per occurrence.
    const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      down(H, 0),
      down(I, 300),
      down(BACKSPACE, 50),
      down(I, 50),
      down(SPACE, 50),
    ]);
    const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, [
      down(H, 0),
      down(I, 300),
      down(BACKSPACE, 50),
      down(I, 50),
      down(SPACE, 50),
    ]);

    const summary = buildAggregateSummary([file1, file2]);
    assert.equal(summary.struggleWords.length, 1);
    assert.equal(summary.struggleWords[0].word, 'hi');
    assert.equal(summary.struggleWords[0].occurrences, 2);
    assert.equal(summary.struggleWords[0].avgBackspaces, 1);
    // Deltas per occurrence: h->i is 300ms, then i(after backspace)->i is
    // 100ms (the 50ms backspace plus the 50ms retype, since the gap is
    // measured from the last *accepted* letter, not the backspace). Median
    // of [300, 100, 300, 100] across both occurrences is 200.
    assert.equal(summary.struggleWords[0].medianDeltaMs, 200);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary excludes stop words from topWordsNoStopWords but not topWords', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 0,
    });
    const T = 0x14;
    const H = 0x23;
    const E = 0x12;
    const I = 0x17;
    const SPACE = 0x0039;

    // "the the hi hi"
    const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      down(T),
      down(H),
      down(E),
      down(SPACE),
      down(T),
      down(H),
      down(E),
      down(SPACE),
      down(H),
      down(I),
      down(SPACE),
      down(H),
      down(I),
      down(SPACE),
    ]);

    const summary = buildAggregateSummary([file]);
    assert.deepEqual(summary.topWords[0], { word: 'the', count: 2 });
    assert.equal(
      summary.topWordsNoStopWords.some((entry) => entry.word === 'the'),
      false,
    );
    assert.deepEqual(summary.topWordsNoStopWords[0], { word: 'hi', count: 2 });
    assert.equal(STOP_WORDS.has('the'), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary computes true totals/distinct counts, not just the visible top-N', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 0,
    });
    const T = 0x14;
    const H = 0x23;
    const E = 0x12;
    const I = 0x17;
    const SPACE = 0x0039;

    // "the the hi hi" — 14 key presses across 5 distinct keycodes (T, H, E,
    // SPACE, I), 4 words across 2 distinct words ("the" x2, "hi" x2), and
    // "the" is a stop word while "hi" is not.
    const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      down(T),
      down(H),
      down(E),
      down(SPACE),
      down(T),
      down(H),
      down(E),
      down(SPACE),
      down(H),
      down(I),
      down(SPACE),
      down(H),
      down(I),
      down(SPACE),
    ]);

    const summary = buildAggregateSummary([file]);
    assert.equal(summary.totalKeyPresses, 14);
    assert.equal(summary.totalKeyPressesNoSpace, 10);
    assert.equal(summary.distinctKeys, 5);
    assert.equal(summary.distinctKeysNoSpace, 4);
    assert.equal(summary.totalWords, 4);
    assert.equal(summary.totalWordsNoStopWords, 2);
    assert.equal(summary.distinctWords, 2);
    assert.equal(summary.distinctWordsNoStopWords, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary accepts a topLimit option to widen topWords/topKeycodes beyond the default 10', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 0,
    });

    // 12 distinct single-letter "words" (each its own keycode + a
    // trailing space), so both the word list and the keycode list have
    // more than 10 distinct entries to slice from.
    const letters = [0x1e, 0x30, 0x2e, 0x20, 0x12, 0x21, 0x22, 0x23, 0x17, 0x24, 0x25, 0x26];
    const SPACE = 0x0039;
    const events: KeyEventRecord[] = [];
    for (const letter of letters) {
      events.push(down(letter), down(SPACE));
    }
    const file = writeSessionFile(dir, '20260101T000000.klog', 1000, events);

    const defaultSummary = buildAggregateSummary([file]);
    assert.equal(defaultSummary.topWords.length, 10);
    assert.equal(defaultSummary.topKeycodes.length, 10);

    const widened = buildAggregateSummary([file], { topLimit: 50 });
    assert.equal(widened.topWords.length, 12);
    assert.equal(widened.topKeycodes.length, 13); // 12 letters + the space key
    assert.equal(widened.topKeycodesNoSpace.length, 12);
    // "a" and "i" are single-letter stop words among the 12; the rest (b,
    // c, d, e, f, g, h, j, k, l) are not.
    assert.equal(widened.topWordsNoStopWords.length, 10);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary computes a wordGraphNoStopWords that drops stop-word nodes and bridges the content words either side of one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 0,
    });
    const F = 0x21;
    const O = 0x18;
    const X = 0x2d;
    const T = 0x14;
    const H = 0x23;
    const E = 0x12;
    const D = 0x20;
    const G = 0x22;
    const SPACE = 0x0039;
    const word = (codes: number[]) => [...codes.map(down), down(SPACE)];

    // "fox the dog" — "the" is a stop word, so wordGraphNoStopWords should
    // drop it as a node entirely and link fox<->dog directly, even though
    // they're not adjacent in the raw typed sequence.
    const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      ...word([F, O, X]),
      ...word([T, H, E]),
      ...word([D, O, G]),
    ]);

    const summary = buildAggregateSummary([file], { wordGraph: { minEdgeWeight: 1 } });
    assert.equal(
      summary.wordGraphNoStopWords.nodes.some((n) => n.word === 'the'),
      false,
      'expected "the" to be dropped as a stop-word node',
    );
    assert.ok(summary.wordGraphNoStopWords.nodes.some((n) => n.word === 'fox'));
    assert.ok(summary.wordGraphNoStopWords.nodes.some((n) => n.word === 'dog'));
    assert.ok(
      summary.wordGraphNoStopWords.edges.some(
        (e) => (e.a === 'fox' && e.b === 'dog') || (e.a === 'dog' && e.b === 'fox'),
      ),
      'expected fox and dog to be linked directly once "the" is removed from the sequence',
    );
    // The regular wordGraph is unaffected — "the" still appears there since
    // it's real typed data, and fox/dog are still only linked to "the".
    assert.ok(summary.wordGraph.nodes.some((n) => n.word === 'the'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary computes a byProgram breakdown of key presses and top words per active process', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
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
    const H = 0x23;
    const I = 0x17;
    const B = 0x30;
    const Y = 0x15;
    const E = 0x12;
    const SPACE = 0x0039;

    const filePath = join(dir, '20260101T000000.klog');
    writeFileSync(
      filePath,
      Buffer.concat([
        encodeHeader(1000),
        encodeContextRecord({ process: 'chrome.exe', title: 'Tab', deltaMs: 0 }),
        encodeEvent(down(H, 0)),
        encodeEvent(down(I, 100)),
        encodeEvent(down(SPACE, 100)), // "hi" typed in chrome.exe
        encodeContextRecord({ process: 'code.exe', title: 'main.ts', deltaMs: 0 }),
        encodeEvent(down(B, 0)),
        encodeEvent(down(Y, 100)),
        encodeEvent(down(E, 100)),
        encodeEvent(down(SPACE, 100)), // "bye" typed in code.exe
      ]),
    );

    const summary = buildAggregateSummary([filePath]);
    assert.equal(summary.byProgram.length, 2);
    const chrome = summary.byProgram.find((p) => p.process === 'chrome');
    const code = summary.byProgram.find((p) => p.process === 'code');
    assert.equal(chrome?.keyPresses, 3);
    assert.deepEqual(chrome?.topWords, [{ word: 'hi', count: 1 }]);
    assert.equal(code?.keyPresses, 4);
    assert.deepEqual(code?.topWords, [{ word: 'bye', count: 1 }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary strips a trailing .exe from displayed program names', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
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
    const filePath = join(dir, '20260101T000000.klog');
    writeFileSync(
      filePath,
      Buffer.concat([
        encodeHeader(1000),
        encodeContextRecord({ process: 'chrome.exe', title: 'Tab', deltaMs: 0 }),
        encodeEvent(down(0x23, 0)),
      ]),
    );

    const summary = buildAggregateSummary([filePath]);
    assert.deepEqual(
      summary.byProgram.map((p) => p.process),
      ['chrome'],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary folds case-variant program names into a single entry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const H = 0x23;
    const I = 0x17;
    const B = 0x30;
    const Y = 0x15;
    const E = 0x12;
    const SPACE = 0x0039;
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

    // Words can't span a session boundary (mergeContributions runs word
    // extraction per file), so each file types its own complete word — the
    // point here is that the two files' *process names* differ only by
    // case, not that a word spans them.
    const file1 = join(dir, '20260101T000000.klog');
    writeFileSync(
      file1,
      Buffer.concat([
        encodeHeader(1000),
        encodeContextRecord({ process: 'Chrome.exe', title: 'Tab', deltaMs: 0 }),
        encodeEvent(down(H, 0)), // absoluteMs 1000
        encodeEvent(down(I, 100)), // absoluteMs 1100
        encodeEvent(down(SPACE, 100)), // completes "hi" — absoluteMs 1200
      ]),
    );
    const file2 = join(dir, '20260102T000000.klog');
    writeFileSync(
      file2,
      Buffer.concat([
        encodeHeader(2000),
        encodeContextRecord({ process: 'chrome.exe', title: 'Tab', deltaMs: 0 }),
        encodeEvent(down(B, 0)), // absoluteMs 2000
        encodeEvent(down(Y, 100)), // absoluteMs 2100
        encodeEvent(down(E, 100)), // absoluteMs 2200
        encodeEvent(down(SPACE, 100)), // completes "bye" — absoluteMs 2300
      ]),
    );

    const summary = buildAggregateSummary([file1, file2]);
    assert.equal(summary.byProgram.length, 1);
    const chrome = summary.byProgram[0];
    assert.equal(chrome.process, 'chrome');
    assert.equal(chrome.keyPresses, 7);
    assert.deepEqual(chrome.topWords, [
      { word: 'hi', count: 1 },
      { word: 'bye', count: 1 },
    ]);
    // The later file's last key press (absoluteMs 2300) sets the last-used
    // timestamp, even though it's the lower-case variant of the name.
    assert.equal(chrome.lastUsedMs, 2300);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary buckets key presses under "Unknown" for files with no context records', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 0,
    });
    const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [down(0x001e), down(0x0039)]);

    const summary = buildAggregateSummary([file]);
    assert.deepEqual(
      summary.byProgram.map((p) => p.process),
      ['Unknown'],
    );
    assert.equal(summary.byProgram[0].keyPresses, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('formatAggregateSummary renders a readable summary with date range, top keys, and top words', () => {
  const summary = summaryFixture({
    sessionCount: 2,
    earliestStartMs: 1755700000000,
    latestStartMs: 1755800000000,
    totalEvents: 10,
    totalKeyPresses: 4,
    totalRepeats: 1,
    totalWords: 3,
    totalWordsNoStopWords: 3,
    totalKeyPressesNoSpace: 4,
    distinctWords: 1,
    distinctWordsNoStopWords: 1,
    distinctKeys: 1,
    distinctKeysNoSpace: 1,
    topKeycodes: [{ keycode: 0x001e, count: 2 }],
    topKeycodesNoSpace: [{ keycode: 0x001e, count: 2 }],
    topWords: [{ word: 'hi', count: 3 }],
    topWordsNoStopWords: [{ word: 'hi', count: 3 }],
  });
  const text = formatAggregateSummary(summary);
  assert.match(text, /Sessions: 2/);
  assert.match(text, /Date range:/);
  assert.match(text, /Total events: 10/);
  assert.match(text, /Key presses: 4 \(\+ 1 OS repeats\)/);
  assert.match(text, /A {13}2/);
  assert.match(text, /Most used words:/);
  assert.match(text, /hi {12}3/);
});

test('formatAggregateSummary omits date range and word section when there are no sessions', () => {
  const summary = summaryFixture({});
  const text = formatAggregateSummary(summary);
  assert.doesNotMatch(text, /Date range:/);
  assert.doesNotMatch(text, /Most used words:/);
});

test('buildAggregateSummary drops single-letter words from the word, graph and total projections', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 10,
    });
    const SPACE = 0x0039;
    const D = 0x20;
    const F = 0x21;
    const O = 0x18;
    const X = 0x2d;
    const G = 0x22;
    const word = (...keycodes: number[]) => [...keycodes.map(down), down(SPACE)];

    // d d d fox d dog fox d dog — "d" is both the most frequent "word" and the
    // thing sitting between every pair of real ones, exactly like the WASD
    // keys in a real capture.
    const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      ...word(D),
      ...word(D),
      ...word(D),
      ...word(F, O, X),
      ...word(D),
      ...word(D, O, G),
      ...word(F, O, X),
      ...word(D),
      ...word(D, O, G),
    ]);

    const summary = buildAggregateSummary([file]);

    assert.equal(summary.topWords[0].word, 'd');
    assert.deepEqual(
      summary.topWordsNoSingleLetters.map((w) => w.word),
      ['fox', 'dog'],
    );

    assert.equal(summary.totalWords, 9);
    assert.equal(summary.distinctWords, 3);
    assert.equal(summary.totalWordsNoSingleLetters, 4);
    assert.equal(summary.distinctWordsNoSingleLetters, 2);

    // Unfiltered, "d" is the hub: fox and dog only reach each other through it.
    assert.ok(
      summary.wordGraph.edges.some((e) => e.a === 'd' || e.b === 'd'),
      'the unfiltered graph should link the single letter to its neighbours',
    );
    assert.equal(
      summary.wordGraph.edges.some((e) => (e.a === 'dog' && e.b === 'fox') || (e.a === 'fox' && e.b === 'dog')),
      false,
      'fox and dog are never adjacent in the raw sequence',
    );

    // Filtered, the single letter is removed from the sequence *before*
    // adjacency is counted, so its neighbours link directly — same treatment
    // stop words already get. This is the behaviour, not an accident of
    // hiding nodes after the fact.
    assert.equal(
      summary.wordGraphNoSingleLetters.nodes.some((n) => n.word.length === 1),
      false,
    );
    assert.deepEqual(summary.wordGraphNoSingleLetters.edges, [{ a: 'dog', b: 'fox', weight: 3 }]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('struggleWordsNoSingleLetters drops single-letter words without rescoring the rest', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-test-'));
  try {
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
    const SPACE = 0x0039;
    const BACKSPACE = 0x000e;
    const D = 0x20;
    const G = 0x22;
    const H = 0x23;
    const I = 0x17;

    // "d" only earns a struggle score because it was corrected: typed as "dg",
    // backspaced to "d", after a long pause. "hi" is typed cleanly and fast.
    const struggledD = [down(D, 10), down(G, 400), down(BACKSPACE, 10), down(SPACE, 10)];
    const easyHi = [down(H, 10), down(I, 50), down(SPACE, 10)];
    const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      ...struggledD,
      ...easyHi,
      ...struggledD,
      ...easyHi,
    ]);

    const summary = buildAggregateSummary([file]);

    assert.deepEqual(
      summary.struggleWords.map((w) => w.word),
      ['d', 'hi'],
    );
    assert.equal(summary.struggleWords[0].score, 100);
    const hiScore = summary.struggleWords[1].score;

    assert.deepEqual(
      summary.struggleWordsNoSingleLetters.map((w) => w.word),
      ['hi'],
    );
    // Absolute scale: "hi" keeps the number it had when "d" was still in the
    // list, rather than being renormalized to 100 as the new worst word.
    assert.equal(summary.struggleWordsNoSingleLetters[0].score, hiScore);
    assert.notEqual(hiScore, 100);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary with a range option counts a whole session toward its startEpochMs, dropping sessions outside it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-range-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 100,
    });

    const jan1 = new Date(2026, 0, 1).getTime();
    const jan2 = new Date(2026, 0, 2).getTime();
    const jan3 = new Date(2026, 0, 3, 23, 50).getTime();

    const file1 = writeSessionFile(dir, '20260101T000000.klog', jan1, [down(0x001e)]);
    const file2 = writeSessionFile(dir, '20260102T000000.klog', jan2, [down(0x0030)]);
    // Starts late on the 3rd — still counts entirely toward the 3rd, even
    // though most of any real typing here would land after midnight.
    const file3 = writeSessionFile(dir, '20260103T235000.klog', jan3, [down(0x001e)]);

    const range = parseDateRange(new URLSearchParams('from=2026-01-02&to=2026-01-02'));
    const summary = buildAggregateSummary([file1, file2, file3], { range });

    assert.equal(summary.sessionCount, 1);
    assert.equal(summary.earliestStartMs, jan2);
    assert.equal(summary.latestStartMs, jan2);
    assert.equal(summary.totalKeyPresses, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('buildAggregateSummary defaults to All time when no range option is given', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-agg-alltime-test-'));
  try {
    const down = (keycode: number): KeyEventRecord => ({
      eventType: 'down',
      isRepeat: false,
      shift: false,
      ctrl: false,
      alt: false,
      meta: false,
      keycode,
      deltaMs: 100,
    });
    const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, [down(0x001e)]);
    const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, [down(0x0030)]);

    const summary = buildAggregateSummary([file1, file2]);
    assert.equal(summary.sessionCount, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
