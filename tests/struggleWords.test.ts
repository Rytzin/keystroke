import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeStruggleWords } from '../viewer/struggleWords';
import type { WordInstance } from '../viewer/wordStats';

const CONTEXT = { process: 'Unknown', title: '' };

function instance(word: string, deltas: number[], backspaceCount = 0): WordInstance {
  return { word, deltas, backspaceCount, process: CONTEXT.process };
}

test('computeStruggleWords excludes words seen only once', () => {
  const instances = [instance('the', [50]), instance('the', [60]), instance('once', [5000])];
  const results = computeStruggleWords(instances);
  assert.deepEqual(
    results.map((r) => r.word),
    ['the'],
  );
});

test('computeStruggleWords uses the median delta across all occurrences, not the mean', () => {
  // Medians of [10, 20, 9000] and [10, 20, 30] are both 20, so with no
  // backspaces these two words should score identically — a single huge
  // outlier delta must not dominate.
  const instances = [
    instance('spike', [10]),
    instance('spike', [20]),
    instance('spike', [9000]),
    instance('steady', [10]),
    instance('steady', [20]),
    instance('steady', [30]),
  ];
  const results = computeStruggleWords(instances);
  const spike = results.find((r) => r.word === 'spike')!;
  const steady = results.find((r) => r.word === 'steady')!;
  assert.equal(spike.medianDeltaMs, 20);
  assert.equal(steady.medianDeltaMs, 20);
  assert.equal(spike.score, steady.score);
});

test('computeStruggleWords averages backspace count across occurrences', () => {
  const instances = [
    instance('typo', [100], 2),
    instance('typo', [100], 4),
    instance('clean', [100], 0),
    instance('clean', [100], 0),
  ];
  const results = computeStruggleWords(instances);
  const typo = results.find((r) => r.word === 'typo')!;
  const clean = results.find((r) => r.word === 'clean')!;
  assert.equal(typo.avgBackspaces, 3);
  assert.equal(clean.avgBackspaces, 0);
  assert.ok(typo.score > clean.score);
});

test('computeStruggleWords combines timing and backspaces into one normalized score, ranked descending', () => {
  const instances = [
    // Slowest timing, no backspaces.
    instance('slow', [1000], 0),
    instance('slow', [1000], 0),
    // Fastest timing, most backspaces.
    instance('messy', [10], 10),
    instance('messy', [10], 10),
    // Middling on both.
    instance('mid', [500], 5),
    instance('mid', [500], 5),
  ];
  const results = computeStruggleWords(instances);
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
  const instances = ['a', 'b', 'c'].flatMap((word) => [instance(word, [10]), instance(word, [20])]);
  assert.equal(computeStruggleWords(instances, 2).length, 2);
});
