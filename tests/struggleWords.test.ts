import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStruggleWords, MIN_OCCURRENCES } from '../viewer/struggleWords';
import type { WordInstance } from '../viewer/wordStats';

const CONTEXT = { process: 'Unknown', title: '' };

function instance(word: string, deltas: number[], backspaceCount = 0): WordInstance {
  return { word, deltas, backspaceCount, process: CONTEXT.process };
}

// The same occurrences over and over, enough times to be ranked. Repeating
// them all equally changes neither a median nor an average.
function enough(...occurrences: WordInstance[]): WordInstance[] {
  return Array.from({ length: MIN_OCCURRENCES }, () => occurrences).flat();
}

test('computeStruggleWords leaves out a word until it has been typed often enough', () => {
  const rare = Array.from({ length: MIN_OCCURRENCES - 1 }, () => instance('rare', [5000]));
  assert.deepEqual(computeStruggleWords([...enough(instance('the', [50])), ...rare]).map((r) => r.word), ['the']);
  assert.deepEqual(
    computeStruggleWords([...enough(instance('the', [50])), ...rare, instance('rare', [5000])]).map((r) => r.word),
    ['rare', 'the'],
  );
});

// Holding W to walk in a game and then pressing R reads as the word "wr" with
// a gap of a second or more, slower than anything really typed.
test('computeStruggleWords ignores occurrences where a letter was held down', () => {
  const walking = enough({ ...instance('wr', [1500]), held: true });
  assert.deepEqual(computeStruggleWords([...walking, ...enough(instance('the', [50]))]).map((r) => r.word), ['the']);
});

// "m" retyped after a pause has a gap to its first attempt, but most of the
// time it has none. Those few must not stand for all of them.
test('computeStruggleWords counts an occurrence with no letter gap as no delay', () => {
  const mostlyInstant = [...enough(instance('m', [])), instance('m', [1500])];
  const [m] = computeStruggleWords(mostlyInstant);
  assert.equal(m.medianDeltaMs, 0);
});

test('computeStruggleWords uses the median delta across all occurrences, not the mean', () => {
  // Medians of [10, 20, 9000] and [10, 20, 30] are both 20, so with no
  // backspaces these two words should score identically: a single huge
  // outlier delta must not dominate.
  const results = computeStruggleWords([
    ...enough(instance('spike', [10]), instance('spike', [20]), instance('spike', [9000])),
    ...enough(instance('steady', [10]), instance('steady', [20]), instance('steady', [30])),
  ]);
  const spike = results.find((r) => r.word === 'spike')!;
  const steady = results.find((r) => r.word === 'steady')!;
  assert.equal(spike.medianDeltaMs, 20);
  assert.equal(steady.medianDeltaMs, 20);
  assert.equal(spike.score, steady.score);
});

test('computeStruggleWords averages backspace count across occurrences', () => {
  const results = computeStruggleWords([
    ...enough(instance('typo', [100], 2), instance('typo', [100], 4)),
    ...enough(instance('clean', [100], 0)),
  ]);
  const typo = results.find((r) => r.word === 'typo')!;
  const clean = results.find((r) => r.word === 'clean')!;
  assert.equal(typo.avgBackspaces, 3);
  assert.equal(clean.avgBackspaces, 0);
  assert.ok(typo.score > clean.score);
});

test('computeStruggleWords combines timing and backspaces into one normalized score, ranked descending', () => {
  const results = computeStruggleWords([
    // Slowest timing, no backspaces.
    ...enough(instance('slow', [1000], 0)),
    // Fastest timing, most backspaces.
    ...enough(instance('messy', [10], 10)),
    // Middling on both.
    ...enough(instance('mid', [500], 5)),
  ]);
  // messy's normalized backspace rate (10/10=1) slightly outweighs slow's
  // normalized timing (1000/1000=1) after rounding, since messy's own tiny
  // normalized timing (10/1000=0.01) still nudges its average up.
  assert.deepEqual(
    results.map((r) => r.word),
    ['messy', 'slow', 'mid'],
  );
  assert.equal(results[0].score, 51);
  assert.equal(results[1].score, 50);
  assert.equal(results[2].score, 50);
});

test('computeStruggleWords returns an empty array when nothing meets the occurrence threshold', () => {
  assert.deepEqual(computeStruggleWords([instance('once', [10])]), []);
  assert.deepEqual(computeStruggleWords([]), []);
});

test('computeStruggleWords respects the limit parameter', () => {
  const instances = ['a', 'b', 'c'].flatMap((word) => enough(instance(word, [10])));
  assert.equal(computeStruggleWords(instances, 2).length, 2);
});
