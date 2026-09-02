import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeWordGraph, countAdjacentWordPairs, buildWordGraph } from '../viewer/wordGraph';
import type { WordInstance } from '../viewer/wordStats';

const CONTEXT = { process: 'Unknown', title: '' };

function instance(word: string): WordInstance {
  return { word, deltas: [], backspaceCount: 0, process: CONTEXT.process };
}

test('computeWordGraph counts word frequency as nodes', () => {
  const instances = [instance('the'), instance('fox'), instance('the')];
  const graph = computeWordGraph(instances);
  assert.deepEqual(
    graph.nodes.find((n) => n.word === 'the'),
    { word: 'the', count: 2 },
  );
  assert.deepEqual(
    graph.nodes.find((n) => n.word === 'fox'),
    { word: 'fox', count: 1 },
  );
});

test('computeWordGraph builds an undirected edge between every pair of adjacent distinct words', () => {
  const instances = [instance('quick'), instance('brown'), instance('fox')];
  const graph = computeWordGraph(instances, { minEdgeWeight: 1 });
  assert.equal(graph.edges.length, 2);
  const hasEdge = (a: string, b: string) =>
    graph.edges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  assert.ok(hasEdge('quick', 'brown'));
  assert.ok(hasEdge('brown', 'fox'));
});

test('computeWordGraph accumulates edge weight across repeated adjacencies, regardless of order', () => {
  const instances = [
    instance('quick'),
    instance('brown'),
    instance('brown'),
    instance('quick'),
  ];
  // adjacent pairs: quick-brown, (brown-brown skipped, same word), brown-quick
  const graph = computeWordGraph(instances, { minEdgeWeight: 1 });
  const edge = graph.edges.find((e) => (e.a === 'quick' && e.b === 'brown') || (e.a === 'brown' && e.b === 'quick'));
  assert.equal(edge?.weight, 2);
});

test('computeWordGraph never creates a self-loop for the same word typed consecutively', () => {
  const instances = [instance('very'), instance('very'), instance('good')];
  const graph = computeWordGraph(instances, { minEdgeWeight: 1 });
  assert.equal(
    graph.edges.some((e) => e.a === e.b),
    false,
  );
});

test('computeWordGraph drops edges below minEdgeWeight (the clutter/perf control)', () => {
  const instances = [instance('a'), instance('b'), instance('c'), instance('d')];
  // each adjacent pair (a-b, b-c, c-d) occurs exactly once
  const graph = computeWordGraph(instances, { minEdgeWeight: 2 });
  assert.equal(graph.edges.length, 0);
});

test('computeWordGraph caps nodes to maxNodes by frequency, and drops edges touching a cut node', () => {
  const instances = [
    ...Array(5).fill(instance('the')),
    ...Array(4).fill(instance('a')),
    instance('rare'),
  ];
  const graph = computeWordGraph(instances, { maxNodes: 2, minEdgeWeight: 1 });
  assert.equal(graph.nodes.length, 2);
  assert.deepEqual(
    graph.nodes.map((n) => n.word),
    ['the', 'a'],
  );
  assert.equal(
    graph.edges.some((e) => e.a === 'rare' || e.b === 'rare'),
    false,
  );
});

test('computeWordGraph excludes a node that has no surviving edge, even if it beats other nodes on frequency', () => {
  const instances = [
    ...Array(5).fill(instance('the')),
    instance('lonely'),
    instance('a'),
    instance('b'),
    instance('a'),
    instance('b'),
  ];
  // 'the' (count 5, the most frequent word here) and 'lonely' each only
  // ever sit next to a word they're adjacent to exactly once, so their
  // edges don't clear minEdgeWeight. 'a' and 'b' alternate twice, so
  // their edge survives — only they should remain as nodes.
  const graph = computeWordGraph(instances, { minEdgeWeight: 2 });
  assert.deepEqual(
    graph.nodes.map((n) => n.word).sort(),
    ['a', 'b'],
  );
});

test('computeWordGraph handles an empty instance list without throwing', () => {
  const graph = computeWordGraph([]);
  assert.deepEqual(graph, { nodes: [], edges: [] });
});

test('countAdjacentWordPairs must be called per-session, not across a session boundary: merging two sessions separately never links their edge words', () => {
  // session 1 ends with "fox", session 2 starts with "dog" — if these were
  // concatenated into one sequence before counting, "fox|dog" would wrongly
  // appear as an edge.
  const session1 = [instance('quick'), instance('fox')];
  const session2 = [instance('dog'), instance('sleeps')];

  const edgeCounts = new Map<string, number>();
  for (const [key, weight] of countAdjacentWordPairs(session1)) {
    edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + weight);
  }
  for (const [key, weight] of countAdjacentWordPairs(session2)) {
    edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + weight);
  }

  const wordCounts = new Map([
    ['quick', 1],
    ['fox', 1],
    ['dog', 1],
    ['sleeps', 1],
  ]);
  const graph = buildWordGraph(wordCounts, edgeCounts, { minEdgeWeight: 1 });
  assert.equal(
    graph.edges.some((e) => (e.a === 'fox' && e.b === 'dog') || (e.a === 'dog' && e.b === 'fox')),
    false,
  );
});

test('countAdjacentWordPairs weight for the same pair merges correctly across two sessions', () => {
  const session1 = [instance('quick'), instance('fox')];
  const session2 = [instance('quick'), instance('fox')];

  const edgeCounts = new Map<string, number>();
  for (const session of [session1, session2]) {
    for (const [key, weight] of countAdjacentWordPairs(session)) {
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + weight);
    }
  }
  const wordCounts = new Map([
    ['quick', 2],
    ['fox', 2],
  ]);
  const graph = buildWordGraph(wordCounts, edgeCounts, { minEdgeWeight: 1 });
  const edge = graph.edges.find((e) => (e.a === 'quick' && e.b === 'fox') || (e.a === 'fox' && e.b === 'quick'));
  assert.equal(edge?.weight, 2);
});
