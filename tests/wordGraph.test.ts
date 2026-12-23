import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildHubGraph, countAdjacentWordPairs } from '../viewer/wordGraph';
import type { WordInstance } from '../viewer/wordStats';

function instance(word: string): WordInstance {
  return { word, deltas: [], backspaceCount: 0, process: 'Unknown' };
}

function pairs(words: string[]): Map<string, number> {
  return countAdjacentWordPairs(words.map(instance));
}

test('countAdjacentWordPairs counts one undirected edge per adjacent pair of distinct words', () => {
  assert.deepEqual(
    pairs(['quick', 'brown', 'fox']),
    new Map([
      ['brown|quick', 1],
      ['brown|fox', 1],
    ]),
  );
});

test('countAdjacentWordPairs accumulates weight across repeated adjacencies, regardless of order', () => {
  // quick-brown, (brown-brown skipped, same word), brown-quick
  assert.deepEqual(pairs(['quick', 'brown', 'brown', 'quick']), new Map([['brown|quick', 2]]));
});

test('countAdjacentWordPairs never creates a self-loop for the same word typed consecutively', () => {
  assert.deepEqual(pairs(['very', 'very', 'good']), new Map([['good|very', 1]]));
});

test('countAdjacentWordPairs handles an empty or single-word sequence', () => {
  assert.deepEqual(pairs([]), new Map());
  assert.deepEqual(pairs(['alone']), new Map());
});

test('countAdjacentWordPairs must be called per-session: merging two sessions separately never links their edge words', () => {
  // session 1 ends with "fox", session 2 starts with "dog" — if these were
  // concatenated into one sequence before counting, "dog|fox" would wrongly
  // appear as an edge.
  const merged = new Map<string, number>();
  for (const session of [
    ['quick', 'fox'],
    ['dog', 'sleeps'],
  ]) {
    for (const [key, weight] of pairs(session)) merged.set(key, (merged.get(key) ?? 0) + weight);
  }
  assert.deepEqual(
    merged,
    new Map([
      ['fox|quick', 1],
      ['dog|sleeps', 1],
    ]),
  );
});

// --- Hub graph -------------------------------------------------------------

function counts(entries: Array<[string, number]>): Map<string, number> {
  return new Map(entries);
}

function edges(entries: Array<[string, string, number]>): Map<string, number> {
  const map = new Map<string, number>();
  for (const [a, b, weight] of entries) map.set(a < b ? `${a}|${b}` : `${b}|${a}`, weight);
  return map;
}

test('buildHubGraph makes the hubCount most frequent words the hubs, most frequent first', () => {
  const graph = buildHubGraph(
    counts([
      ['const', 50],
      ['int', 40],
      ['graph', 30],
      ['width', 6],
    ]),
    edges([['const', 'width', 3]]),
    { hubCount: 2 },
  );
  assert.deepEqual(
    graph.hubs.map((h) => h.word),
    ['const', 'int'],
  );
  assert.deepEqual(
    graph.hubs.map((h) => h.count),
    [50, 40],
  );
});

test('buildHubGraph puts each satellite under the single hub it is typed beside most often', () => {
  const graph = buildHubGraph(
    counts([
      ['const', 50],
      ['int', 40],
      ['width', 9],
    ]),
    edges([
      ['const', 'width', 3],
      ['int', 'width', 7],
    ]),
    { hubCount: 2 },
  );
  const byHub = Object.fromEntries(graph.hubs.map((h) => [h.word, h.satellites.map((s) => s.word)]));
  assert.deepEqual(byHub, { const: [], int: ['width'] });
  assert.deepEqual(graph.hubs[1].satellites[0], { word: 'width', count: 9, weight: 7 });
});

test('buildHubGraph drops a candidate typed fewer than minCount times, or never beside a hub at least minLinkWeight times', () => {
  const graph = buildHubGraph(
    counts([
      ['const', 50],
      ['rare', 4],
      ['loose', 9],
      ['tight', 9],
    ]),
    edges([
      ['const', 'rare', 4],
      ['const', 'loose', 1],
      ['const', 'tight', 2],
    ]),
    { hubCount: 1, minCount: 5, minLinkWeight: 2 },
  );
  assert.deepEqual(
    graph.hubs[0].satellites.map((s) => s.word),
    ['tight'],
  );
});

test("buildHubGraph orders each hub's satellites strongest link first and caps them at maxSatellitesPerHub", () => {
  const graph = buildHubGraph(
    counts([
      ['const', 50],
      ['a1', 9],
      ['a2', 9],
      ['a3', 9],
    ]),
    edges([
      ['const', 'a1', 2],
      ['const', 'a2', 8],
      ['const', 'a3', 5],
    ]),
    { hubCount: 1, maxSatellitesPerHub: 2 },
  );
  assert.deepEqual(
    graph.hubs[0].satellites.map((s) => s.word),
    ['a2', 'a3'],
  );
});

test('buildHubGraph links hubs typed beside each other, strongest first, capped at maxHubLinks', () => {
  const graph = buildHubGraph(
    counts([
      ['a', 50],
      ['b', 40],
      ['c', 30],
    ]),
    edges([
      ['a', 'b', 2],
      ['b', 'c', 9],
      ['a', 'c', 5],
    ]),
    { hubCount: 3, maxHubLinks: 2 },
  );
  assert.deepEqual(graph.links, [
    { a: 'b', b: 'c', weight: 9 },
    { a: 'a', b: 'c', weight: 5 },
  ]);
});

test('buildHubGraph with hubCount 0 (or no words) returns an empty graph', () => {
  assert.deepEqual(buildHubGraph(counts([['a', 50]]), new Map(), { hubCount: 0 }), { hubs: [], links: [] });
  assert.deepEqual(buildHubGraph(new Map(), new Map()), { hubs: [], links: [] });
});

test('buildHubGraph breaks a tie between two equally strong hubs in favour of the more frequent hub', () => {
  const graph = buildHubGraph(
    counts([
      ['const', 50],
      ['int', 40],
      ['width', 9],
    ]),
    edges([
      ['const', 'width', 4],
      ['int', 'width', 4],
    ]),
    { hubCount: 2 },
  );
  assert.deepEqual(
    graph.hubs[0].satellites.map((s) => s.word),
    ['width'],
  );
});

test('buildHubGraph applies minLinkWeight to hub-to-hub links too', () => {
  const graph = buildHubGraph(
    counts([
      ['a', 50],
      ['b', 40],
      ['c', 30],
    ]),
    edges([
      ['a', 'b', 1],
      ['b', 'c', 2],
    ]),
    { hubCount: 3, minLinkWeight: 2 },
  );
  assert.deepEqual(graph.links, [{ a: 'b', b: 'c', weight: 2 }]);
});
