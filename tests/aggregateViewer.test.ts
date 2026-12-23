import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';
import { type KeyEventRecord } from '../src/binaryFormat';
import type { FileContribution } from '../viewer/fileContribution';
import { listSessionFiles } from '../viewer/sessionFiles';
import { buildAggregateSummary, formatAggregateSummary, mergeContributions, type AggregateSummary } from '../viewer/aggregateViewer';
import { MIN_OCCURRENCES } from '../viewer/struggleWords';
import { mapWordViews } from '../viewer/wordFilters';
import { STOP_WORDS } from '../viewer/stopWords';
import { parseDateRange } from '../viewer/dateRange';
import { A, B, BACKSPACE, C, D, E, F, G, H, I, J, K, M, O, P, Q, SPACE, T, U, X, Y, down, tempDir, writeSessionFile } from './helpers';

const EMPTY = { total: 0, distinct: 0, top: [] };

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
    keys: { all: EMPTY, 'no-space': EMPTY },
    words: mapWordViews(() => EMPTY),
    wordGraphs: mapWordViews(() => ({ hubs: [], links: [] })),
    struggleWords: { all: [], 'no-singles': [] },
    byProgram: [],
    ...overrides,
  };
}

test('listSessionFiles returns only .klog files sorted by name, and empty for a missing directory', () => {
  const dir = tempDir();
  writeFileSync(join(dir, 'notes.txt'), 'ignore me');
  writeSessionFile(dir, 'b.klog', 1000, []);
  writeSessionFile(dir, 'a.klog', 1000, []);

  const files = listSessionFiles(dir);
  assert.deepEqual(
    files.map((f) => basename(f)),
    ['a.klog', 'b.klog'],
  );
  assert.deepEqual(listSessionFiles(join(dir, 'does-not-exist')), []);
});

test('buildAggregateSummary combines counts, date range, and top keys across sessions', () => {
  const dir = tempDir();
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
  assert.deepEqual(summary.keys.all.top[0], { keycode: 0x001e, count: 2 });
  assert.deepEqual(summary.keys.all.top[1], { keycode: 0x0030, count: 2 });
});

test('buildAggregateSummary excludes the space key from topKeycodesNoSpace but not topKeycodes', () => {
  const dir = tempDir();

  const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [
    down(SPACE),
    down(SPACE),
    down(SPACE),
    down(A),
  ]);

  const summary = buildAggregateSummary([file]);
  assert.deepEqual(summary.keys.all.top[0], { keycode: SPACE, count: 3 });
  assert.equal(
    summary.keys['no-space'].top.some((entry) => entry.keycode === SPACE),
    false,
  );
  assert.deepEqual(summary.keys['no-space'].top[0], { keycode: A, count: 1 });
});

test('buildAggregateSummary tallies words across sessions, ignoring the session boundary', () => {
  const dir = tempDir();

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
  assert.deepEqual(summary.words.all.top, [
    { word: 'hi', count: 2 },
    { word: 'bye', count: 1 },
  ]);
  // Neither has been typed often enough to be ranked.
  assert.deepEqual(summary.struggleWords.all, []);
});

test('buildAggregateSummary computes a wordGraph, never linking words across a session boundary', () => {
  const dir = tempDir();
  const word = (codes: number[]) => [...codes.map((keycode) => down(keycode)), down(SPACE)];

  // file1: "quick cat" — file2: "fox jump". All four words are hubs here,
  // so any adjacency between them shows up as a hub link. If the two
  // files' word instances were concatenated before counting edges,
  // "fox|quick" would wrongly appear, since they'd look adjacent.
  const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, [
    ...word([Q, U, I, C, K]),
    ...word([C, A, T]),
  ]);
  const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, [
    ...word([F, O, X]),
    ...word([J, U, M, P]),
  ]);

  const summary = buildAggregateSummary([file1, file2], { wordGraph: { hubCount: 4, minLinkWeight: 1 } });
  assert.deepEqual(summary.wordGraphs.all.hubs.map((h) => h.word).sort(), ['cat', 'fox', 'jump', 'quick']);
  assert.deepEqual(
    summary.wordGraphs.all.links.map((l) => `${l.a}|${l.b}`).sort(),
    ['cat|quick', 'fox|jump'],
  );
});

test('buildAggregateSummary computes struggleWords from per-word timing and backspace data across sessions', () => {
  const dir = tempDir();

  // "h" "i" <backspace> "i" <space>, one correction each time. Each of the
  // two files has one attempt too few on its own.
  const attempt = [down(H, 0), down(I, 300), down(BACKSPACE, 50), down(I, 50), down(SPACE, 50)];
  const attempts = Array.from({ length: MIN_OCCURRENCES - 1 }, () => attempt).flat();
  const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, attempts);
  const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, attempts);

  const summary = buildAggregateSummary([file1, file2]);
  assert.equal(summary.struggleWords.all.length, 1);
  assert.equal(summary.struggleWords.all[0].word, 'hi');
  assert.equal(summary.struggleWords.all[0].occurrences, 2 * (MIN_OCCURRENCES - 1));
  assert.equal(summary.struggleWords.all[0].avgBackspaces, 1);
  // Deltas per occurrence: h->i is 300ms, then i(after backspace)->i is
  // 100ms (the 50ms backspace plus the 50ms retype, since the gap is
  // measured from the last *accepted* letter, not the backspace). Median
  // of equally many 300s and 100s is 200.
  assert.equal(summary.struggleWords.all[0].medianDeltaMs, 200);
});

test('buildAggregateSummary excludes stop words from topWordsNoStopWords but not topWords', () => {
  const dir = tempDir();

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
  assert.deepEqual(summary.words.all.top[0], { word: 'the', count: 2 });
  assert.equal(
    summary.words['no-stopwords'].top.some((entry) => entry.word === 'the'),
    false,
  );
  assert.deepEqual(summary.words['no-stopwords'].top[0], { word: 'hi', count: 2 });
  assert.equal(STOP_WORDS.has('the'), true);
});

test('buildAggregateSummary computes true totals/distinct counts, not just the visible top-N', () => {
  const dir = tempDir();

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
  assert.equal(summary.keys['no-space'].total, 10);
  assert.equal(summary.keys.all.distinct, 5);
  assert.equal(summary.keys['no-space'].distinct, 4);
  assert.equal(summary.words.all.total, 4);
  assert.equal(summary.words['no-stopwords'].total, 2);
  assert.equal(summary.words.all.distinct, 2);
  assert.equal(summary.words['no-stopwords'].distinct, 1);
});

test('buildAggregateSummary accepts a topLimit option to widen topWords/topKeycodes beyond the default 10', () => {
  const dir = tempDir();

  // 12 distinct single-letter "words" (each its own keycode + a
  // trailing space), so both the word list and the keycode list have
  // more than 10 distinct entries to slice from.
  const letters = [0x1e, 0x30, 0x2e, 0x20, 0x12, 0x21, 0x22, 0x23, 0x17, 0x24, 0x25, 0x26];
  const events: KeyEventRecord[] = [];
  for (const letter of letters) {
    events.push(down(letter), down(SPACE));
  }
  const file = writeSessionFile(dir, '20260101T000000.klog', 1000, events);

  const defaultSummary = buildAggregateSummary([file]);
  assert.equal(defaultSummary.words.all.top.length, 10);
  assert.equal(defaultSummary.keys.all.top.length, 10);

  const widened = buildAggregateSummary([file], { topLimit: 50 });
  assert.equal(widened.words.all.top.length, 12);
  assert.equal(widened.keys.all.top.length, 13); // 12 letters + the space key
  assert.equal(widened.keys['no-space'].top.length, 12);
  // "a" and "i" are single-letter stop words among the 12; the rest (b,
  // c, d, e, f, g, h, j, k, l) are not.
  assert.equal(widened.words['no-stopwords'].top.length, 10);
});

test('buildAggregateSummary computes a wordGraphNoStopWords that drops stop-word nodes and bridges the content words either side of one', () => {
  const dir = tempDir();
  const word = (codes: number[]) => [...codes.map((keycode) => down(keycode)), down(SPACE)];

  // "fox the dog" — "the" is a stop word, so wordGraphNoStopWords should
  // drop it entirely and link fox<->dog directly, even though they're not
  // adjacent in the raw typed sequence.
  const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [
    ...word([F, O, X]),
    ...word([T, H, E]),
    ...word([D, O, G]),
  ]);

  const summary = buildAggregateSummary([file], { wordGraph: { hubCount: 3, minLinkWeight: 1 } });
  assert.deepEqual(
    summary.wordGraphs['no-stopwords'].hubs.map((h) => h.word).sort(),
    ['dog', 'fox'],
    'expected "the" to be dropped as a stop word',
  );
  assert.deepEqual(
    summary.wordGraphs['no-stopwords'].links,
    [{ a: 'dog', b: 'fox', weight: 1 }],
    'expected fox and dog to be linked directly once "the" is removed from the sequence',
  );
  // The regular wordGraph is unaffected — "the" still appears there since
  // it's real typed data, and fox/dog are still only linked to "the".
  assert.ok(summary.wordGraphs.all.hubs.some((h) => h.word === 'the'));
  assert.equal(summary.wordGraphs.all.links.some((l) => l.a === 'dog' && l.b === 'fox'), false);
});

test('buildAggregateSummary computes a byProgram breakdown of key presses and top words per active process', () => {
  const dir = tempDir();

    const filePath = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      { process: 'chrome.exe', title: 'Tab', deltaMs: 0 },
      down(H, 0),
      down(I, 100),
      down(SPACE, 100), // "hi" typed in chrome.exe
      { process: 'code.exe', title: 'main.ts', deltaMs: 0 },
      down(B, 0),
      down(Y, 100),
      down(E, 100),
      down(SPACE, 100), // "bye" typed in code.exe
    ]);

  const summary = buildAggregateSummary([filePath]);
  assert.equal(summary.byProgram.length, 2);
  const chrome = summary.byProgram.find((p) => p.process === 'chrome');
  const code = summary.byProgram.find((p) => p.process === 'code');
  assert.equal(chrome?.keyPresses, 3);
  assert.deepEqual(chrome?.topWords, [{ word: 'hi', count: 1 }]);
  assert.equal(code?.keyPresses, 4);
  assert.deepEqual(code?.topWords, [{ word: 'bye', count: 1 }]);
});

test('buildAggregateSummary strips a trailing .exe from displayed program names', () => {
  const dir = tempDir();
    const filePath = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      { process: 'chrome.exe', title: 'Tab', deltaMs: 0 },
      down(0x23, 0),
    ]);

  const summary = buildAggregateSummary([filePath]);
  assert.deepEqual(
    summary.byProgram.map((p) => p.process),
    ['chrome'],
  );
});

test('buildAggregateSummary folds case-variant program names into a single entry', () => {
  const dir = tempDir();

  // Words can't span a session boundary (mergeContributions runs word
  // extraction per file), so each file types its own complete word — the
  // point here is that the two files' *process names* differ only by
  // case, not that a word spans them.
    const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      { process: 'Chrome.exe', title: 'Tab', deltaMs: 0 },
      down(H, 0), // absoluteMs 1000
      down(I, 100), // absoluteMs 1100
      down(SPACE, 100), // completes "hi" — absoluteMs 1200
    ]);
    const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, [
      { process: 'chrome.exe', title: 'Tab', deltaMs: 0 },
      down(B, 0), // absoluteMs 2000
      down(Y, 100), // absoluteMs 2100
      down(E, 100), // absoluteMs 2200
      down(SPACE, 100), // completes "bye" — absoluteMs 2300
    ]);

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
});

test('buildAggregateSummary buckets key presses under "Unknown" for files with no context records', () => {
  const dir = tempDir();
  const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [down(0x001e), down(0x0039)]);

  const summary = buildAggregateSummary([file]);
  assert.deepEqual(
    summary.byProgram.map((p) => p.process),
    ['Unknown'],
  );
  assert.equal(summary.byProgram[0].keyPresses, 2);
});

test('formatAggregateSummary renders a readable summary with date range, top keys, and top words', () => {
  const summary = summaryFixture({
    sessionCount: 2,
    earliestStartMs: 1755700000000,
    latestStartMs: 1755800000000,
    totalEvents: 10,
    totalKeyPresses: 4,
    totalRepeats: 1,
    keys: { all: { total: 4, distinct: 1, top: [{ keycode: 0x001e, count: 2 }] }, 'no-space': EMPTY },
    words: { ...mapWordViews(() => EMPTY), all: { total: 3, distinct: 1, top: [{ word: 'hi', count: 3 }] } },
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
  const dir = tempDir();
  const word = (...keycodes: number[]) => [...keycodes.map((keycode) => down(keycode)), down(SPACE, 10)];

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

  assert.equal(summary.words.all.top[0].word, 'd');
  assert.deepEqual(
    summary.words['no-singles'].top.map((w) => w.word),
    ['fox', 'dog'],
  );

  assert.equal(summary.words.all.total, 9);
  assert.equal(summary.words.all.distinct, 3);
  assert.equal(summary.words['no-singles'].total, 4);
  assert.equal(summary.words['no-singles'].distinct, 2);

  // Unfiltered, "d" is the hub: fox and dog only reach each other through it.
  assert.ok(
    summary.wordGraphs.all.links.some((l) => l.a === 'd' || l.b === 'd'),
    'the unfiltered graph should link the single letter to its neighbours',
  );
  assert.equal(
    summary.wordGraphs.all.links.some((l) => l.a === 'dog' && l.b === 'fox'),
    false,
    'fox and dog sit side by side only once in the raw sequence, below the link floor',
  );

  // Filtered, the single letter is removed from the sequence *before*
  // adjacency is counted, so its neighbours link directly — same treatment
  // stop words already get. This is the behaviour, not an accident of
  // hiding nodes after the fact.
  assert.equal(
    summary.wordGraphs['no-singles'].hubs.some((h) => h.word.length === 1),
    false,
  );
  assert.deepEqual(summary.wordGraphs['no-singles'].links, [{ a: 'dog', b: 'fox', weight: 3 }]);
});

test('struggleWordsNoSingleLetters drops single-letter words without rescoring the rest', () => {
  const dir = tempDir();

  // "d" only earns a struggle score because it was corrected: typed as "dg",
  // backspaced to "d", after a long pause. "hi" is typed cleanly and fast.
  const struggledD = [down(D, 10), down(G, 400), down(BACKSPACE, 10), down(SPACE, 10)];
  const easyHi = [down(H, 10), down(I, 50), down(SPACE, 10)];
  const file = writeSessionFile(dir, '20260101T000000.klog', 1000, [
    ...Array.from({ length: MIN_OCCURRENCES }, () => [...struggledD, ...easyHi]).flat(),
  ]);

  const summary = buildAggregateSummary([file]);

  assert.deepEqual(
    summary.struggleWords.all.map((w) => w.word),
    ['d', 'hi'],
  );
  assert.equal(summary.struggleWords.all[0].score, 100);
  const hiScore = summary.struggleWords.all[1].score;

  assert.deepEqual(
    summary.struggleWords['no-singles'].map((w) => w.word),
    ['hi'],
  );
  // Absolute scale: "hi" keeps the number it had when "d" was still in the
  // list, rather than being renormalized to 100 as the new worst word.
  assert.equal(summary.struggleWords['no-singles'][0].score, hiScore);
  assert.notEqual(hiScore, 100);
});

test('buildAggregateSummary with a range option counts a whole session toward its startEpochMs, dropping sessions outside it', () => {
  const dir = tempDir();

  const jan1 = new Date(2026, 0, 1).getTime();
  const jan2 = new Date(2026, 0, 2).getTime();
  const jan3 = new Date(2026, 0, 3, 23, 50).getTime();

  const file1 = writeSessionFile(dir, '20260101T000000.klog', jan1, [down(0x001e, 100)]);
  const file2 = writeSessionFile(dir, '20260102T000000.klog', jan2, [down(0x0030, 100)]);
  // Starts late on the 3rd — still counts entirely toward the 3rd, even
  // though most of any real typing here would land after midnight.
  const file3 = writeSessionFile(dir, '20260103T235000.klog', jan3, [down(0x001e, 100)]);

  const range = parseDateRange(new URLSearchParams('from=2026-01-02&to=2026-01-02'));
  const summary = buildAggregateSummary([file1, file2, file3], { range });

  assert.equal(summary.sessionCount, 1);
  assert.equal(summary.earliestStartMs, jan2);
  assert.equal(summary.latestStartMs, jan2);
  assert.equal(summary.totalKeyPresses, 1);
});

test('buildAggregateSummary defaults to All time when no range option is given', () => {
  const dir = tempDir();
  const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, [down(0x001e, 100)]);
  const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, [down(0x0030, 100)]);

  const summary = buildAggregateSummary([file1, file2]);
  assert.equal(summary.sessionCount, 2);
});

test('mergeContributions handles more words than a spread can pass as arguments', () => {
  const INSTANCES = 150_000; // A spread of more than about 125,000 throws.
  const contribution: FileContribution = {
    startEpochMs: 1_000,
    totalEvents: INSTANCES,
    totalKeyPresses: INSTANCES,
    totalRepeats: 0,
    keycodeCounts: new Map([[H, INSTANCES]]),
    wordCounts: new Map([['hi', INSTANCES]]),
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
  assert.equal(summary.words.all.total, INSTANCES);
});

test('buildAggregateSummary throws for a corrupt file it was asked for by name', () => {
  const filePath = join(tempDir(), 'bad.klog');
  writeFileSync(filePath, 'not a klog file at all');
  assert.throws(() => buildAggregateSummary([filePath]), /Invalid session file/);
});

test('topLimit does not apply to struggle words, which always list ten', () => {
  const words = Array.from({ length: 14 }, (_, i) => [A + (i % 7), Q + Math.floor(i / 7), SPACE]);
  const events = Array.from({ length: MIN_OCCURRENCES }, () => words.flat().map((keycode) => down(keycode, 100))).flat();
  const summary = buildAggregateSummary([writeSessionFile(tempDir(), 'a.klog', 1000, events)], { topLimit: 14 });
  assert.equal(summary.words.all.top.length, 14);
  assert.equal(summary.struggleWords.all.length, 10);
});
