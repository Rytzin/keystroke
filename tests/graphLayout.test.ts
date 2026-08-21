import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeGraphLayout } from '../web/graphLayout';
import type { GraphNode, GraphEdge } from '../viewer/wordGraph';

test('computeGraphLayout returns one positioned node per input node, within its returned canvas size', () => {
  const nodes: GraphNode[] = [
    { word: 'the', count: 10 },
    { word: 'fox', count: 5 },
  ];
  const edges: GraphEdge[] = [{ a: 'the', b: 'fox', weight: 3 }];
  const layout = computeGraphLayout(nodes, edges, { width: 800, height: 600 });

  assert.equal(layout.nodes.length, 2);
  for (const n of layout.nodes) {
    assert.ok(Number.isFinite(n.x));
    assert.ok(Number.isFinite(n.y));
    // The canvas is sized to fit the settled layout (not the requested
    // seed size), so bounds are checked against what's actually returned.
    assert.ok(n.x >= 0 && n.x <= layout.width);
    assert.ok(n.y >= 0 && n.y <= layout.height);
  }
  assert.equal(layout.edges.length, 1);
});

test('computeGraphLayout is deterministic — same input always produces the same output', () => {
  const nodes: GraphNode[] = [
    { word: 'a', count: 5 },
    { word: 'b', count: 4 },
    { word: 'c', count: 3 },
  ];
  const edges: GraphEdge[] = [
    { a: 'a', b: 'b', weight: 2 },
    { a: 'b', b: 'c', weight: 2 },
  ];
  const layout1 = computeGraphLayout(nodes, edges, { width: 800, height: 600 });
  const layout2 = computeGraphLayout(nodes, edges, { width: 800, height: 600 });
  assert.deepEqual(layout1, layout2);
});

test('computeGraphLayout handles a single node with no edges without throwing', () => {
  const nodes: GraphNode[] = [{ word: 'solo', count: 1 }];
  const layout = computeGraphLayout(nodes, [], { width: 800, height: 600 });
  assert.equal(layout.nodes.length, 1);
  assert.ok(Number.isFinite(layout.nodes[0].x));
  assert.ok(Number.isFinite(layout.nodes[0].y));
});

test('computeGraphLayout handles an empty node list without throwing', () => {
  const layout = computeGraphLayout([], [], { width: 800, height: 600 });
  assert.deepEqual(layout.nodes, []);
  assert.deepEqual(layout.edges, []);
});

test('computeGraphLayout carries word/count through onto each positioned node', () => {
  const nodes: GraphNode[] = [{ word: 'the', count: 42 }];
  const layout = computeGraphLayout(nodes, [], { width: 800, height: 600 });
  assert.equal(layout.nodes[0].word, 'the');
  assert.equal(layout.nodes[0].count, 42);
});

test('computeGraphLayout scales node radius by sqrt(count) relative to the largest node, between a 5px floor and 32px ceiling', () => {
  const nodes: GraphNode[] = [
    { word: 'the', count: 100 },
    { word: 'a', count: 25 },
  ];
  const edges: GraphEdge[] = [{ a: 'the', b: 'a', weight: 5 }];
  const layout = computeGraphLayout(nodes, edges, { width: 800, height: 600 });
  const byWord = new Map(layout.nodes.map((n) => [n.word, n.radius]));
  assert.ok(Math.abs(byWord.get('the')! - 32) < 0.01);
  // 'a' has 1/4 the count of 'the' — sqrt(1/4) = 0.5 — so on a sqrt scale
  // its radius sits exactly halfway between the 5px floor and 32px
  // ceiling (18.5), which a plain count/maxCount ratio (giving 12.75)
  // would not.
  assert.ok(Math.abs(byWord.get('a')! - 18.5) < 0.01);
});

test('computeGraphLayout never lets two node circles overlap', () => {
  const nodes: GraphNode[] = Array.from({ length: 25 }, (_, i) => ({ word: `w${i}`, count: 25 - i }));
  const edges: GraphEdge[] = nodes.slice(0, -1).map((n, i) => ({ a: n.word, b: nodes[i + 1].word, weight: 3 }));
  const layout = computeGraphLayout(nodes, edges, { width: 500, height: 500 });
  for (let i = 0; i < layout.nodes.length; i++) {
    for (let j = i + 1; j < layout.nodes.length; j++) {
      const a = layout.nodes[i];
      const b = layout.nodes[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(
        dist >= a.radius + b.radius - 0.5,
        `nodes ${a.word} and ${b.word} overlap: dist=${dist}, radii=${a.radius}+${b.radius}`,
      );
    }
  }
});

test('computeGraphLayout grows the canvas to fit a wide layout instead of clamping it into the requested seed size', () => {
  // 40 fully-disconnected nodes have nothing pulling them together, so
  // mutual repulsion alone pushes them into a spread far wider than a
  // 400x400 seed could hold without artificially cramming them — there's
  // no boundary clamp anymore, so the returned canvas should reflect that.
  const nodes: GraphNode[] = Array.from({ length: 40 }, (_, i) => ({ word: `w${i}`, count: 40 - i }));
  const layout = computeGraphLayout(nodes, [], { width: 400, height: 400 });

  assert.ok(
    layout.width > 400 || layout.height > 400,
    `expected the canvas to grow past the 400x400 seed, got ${layout.width}x${layout.height}`,
  );
  for (const n of layout.nodes) {
    assert.ok(n.x >= 0 && n.x <= layout.width);
    assert.ok(n.y >= 0 && n.y <= layout.height);
  }
});

test('computeGraphLayout keeps two unconnected word clusters visibly separated from each other', () => {
  // Two "star" clusters — a hub plus satellites only edged to that hub —
  // with zero edges between them. This is the actual complaint the new
  // physics is meant to fix: distinct word groups should read as
  // distinct shapes, not blur into one uniform crowd.
  const clusterA: GraphNode[] = [
    { word: 'hubA', count: 50 },
    ...Array.from({ length: 6 }, (_, i) => ({ word: `a${i}`, count: 10 })),
  ];
  const clusterB: GraphNode[] = [
    { word: 'hubB', count: 50 },
    ...Array.from({ length: 6 }, (_, i) => ({ word: `b${i}`, count: 10 })),
  ];
  const edges: GraphEdge[] = [
    ...clusterA.slice(1).map((n) => ({ a: 'hubA', b: n.word, weight: 3 })),
    ...clusterB.slice(1).map((n) => ({ a: 'hubB', b: n.word, weight: 3 })),
  ];
  const layout = computeGraphLayout([...clusterA, ...clusterB], edges, { width: 800, height: 600 });
  const byWord = new Map(layout.nodes.map((n) => [n.word, n]));

  const centroid = (words: string[]) => {
    const pts = words.map((w) => byWord.get(w)!);
    return {
      x: pts.reduce((sum, p) => sum + p.x, 0) / pts.length,
      y: pts.reduce((sum, p) => sum + p.y, 0) / pts.length,
    };
  };
  const maxSpreadFromCentroid = (words: string[], c: { x: number; y: number }) =>
    Math.max(...words.map((w) => Math.hypot(byWord.get(w)!.x - c.x, byWord.get(w)!.y - c.y)));

  const wordsA = clusterA.map((n) => n.word);
  const wordsB = clusterB.map((n) => n.word);
  const centroidA = centroid(wordsA);
  const centroidB = centroid(wordsB);
  const spreadA = maxSpreadFromCentroid(wordsA, centroidA);
  const spreadB = maxSpreadFromCentroid(wordsB, centroidB);
  const clusterDistance = Math.hypot(centroidA.x - centroidB.x, centroidA.y - centroidB.y);

  assert.ok(
    clusterDistance > (spreadA + spreadB),
    `expected clusters farther apart (${clusterDistance.toFixed(1)}) than their own internal spread ` +
      `(${spreadA.toFixed(1)} + ${spreadB.toFixed(1)})`,
  );
});
