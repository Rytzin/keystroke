import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeGraphLayout } from '../web/graphLayout';
import type { GraphNode, GraphEdge } from '../viewer/wordGraph';

test('computeGraphLayout returns one positioned node per input node, within bounds', () => {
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
    assert.ok(n.x >= 0 && n.x <= 800);
    assert.ok(n.y >= 0 && n.y <= 600);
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

test('computeGraphLayout clamps nodes to a circular boundary around the canvas center, not a rectangular one', () => {
  // More nodes than a 400x400 canvas can comfortably fit without
  // crowding, so several get pushed all the way out to the boundary.
  // Varying counts (rather than all-equal) keeps most radii small and
  // realistic — all-equal counts would give every node the max radius,
  // an unrealistically crowded edge case for this particular check.
  const nodes: GraphNode[] = Array.from({ length: 40 }, (_, i) => ({ word: `w${i}`, count: 40 - i }));
  const layout = computeGraphLayout(nodes, [], { width: 400, height: 400 });
  const centerX = 200;
  const centerY = 200;
  // min(width,height)/2 - MARGIN, with generous slack for collision
  // resolution (which runs after the boundary clamp, so it can nudge a
  // clamped node back out a little — favoring "never overlapping" over
  // an exact boundary, since overlap is the more visible problem of the
  // two). The real assertion here is "not a rectangle": a rectangular
  // clamp would let corner nodes sit tens of pixels farther from center
  // than this.
  const maxAllowed = 400 / 2 - 40 + 10;
  for (const n of layout.nodes) {
    const dist = Math.hypot(n.x - centerX, n.y - centerY);
    assert.ok(dist <= maxAllowed, `node ${n.word} at distance ${dist} exceeds circular boundary ${maxAllowed}`);
  }
});
