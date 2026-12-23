import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { HubGraph } from '../viewer/wordGraph';
import { computeHubLayout } from '../web/graphLayout';

function hubGraph(spec: Array<[string, number, number]>, links: HubGraph['links'] = []): HubGraph {
  // spec: [hub word, hub count, satellite count]; satellites get descending weights.
  return {
    hubs: spec.map(([word, count, n]) => ({
      word,
      count,
      satellites: Array.from({ length: n }, (_, i) => ({
        word: `${word}-s${i}`,
        count: 5 + (i % 7),
        weight: n - i + 1,
      })),
    })),
    links,
  };
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

test('computeHubLayout returns one cluster per hub, carrying every satellite with its word, count and weight', () => {
  const graph = hubGraph([
    ['the', 100, 12],
    ['const', 60, 5],
  ]);
  const layout = computeHubLayout(graph);
  assert.deepEqual(
    layout.clusters.map((c) => [c.word, c.count, c.satellites.length]),
    [
      ['the', 100, 12],
      ['const', 60, 5],
    ],
  );
  assert.deepEqual(
    layout.clusters[1].satellites.map((s) => [s.word, s.count, s.weight]),
    graph.hubs[1].satellites.map((s) => [s.word, s.count, s.weight]),
  );
});

test('computeHubLayout is deterministic — same input always produces the same output', () => {
  const graph = hubGraph(
    [
      ['the', 100, 40],
      ['const', 60, 25],
      ['int', 50, 10],
    ],
    [{ a: 'const', b: 'the', weight: 4 }],
  );
  assert.deepEqual(computeHubLayout(graph), computeHubLayout(graph));
});

test('computeHubLayout gives a more frequent hub a bigger circle', () => {
  const layout = computeHubLayout(
    hubGraph([
      ['the', 100, 0],
      ['const', 10, 0],
    ]),
  );
  assert.ok(layout.clusters[0].radius > layout.clusters[1].radius);
});

test('computeHubLayout never lets a satellite overlap its own hub', () => {
  const layout = computeHubLayout(hubGraph([['the', 100, 80]]));
  const hub = layout.clusters[0];
  for (const s of hub.satellites) {
    assert.ok(distance(s, hub) >= hub.radius + s.radius, `${s.word} overlaps its hub`);
  }
});

test("computeHubLayout keeps clusters apart: no satellite or hub touches another cluster's nodes", () => {
  const layout = computeHubLayout(
    hubGraph([
      ['a', 100, 60],
      ['b', 90, 60],
      ['c', 80, 30],
      ['d', 70, 5],
    ]),
  );
  const nodesOf = (c: (typeof layout.clusters)[number]) => [c, ...c.satellites];
  for (let i = 0; i < layout.clusters.length; i++) {
    for (let j = i + 1; j < layout.clusters.length; j++) {
      for (const p of nodesOf(layout.clusters[i])) {
        for (const q of nodesOf(layout.clusters[j])) {
          assert.ok(distance(p, q) >= p.radius + q.radius, `${p.word} touches ${q.word}`);
        }
      }
    }
  }
});

test('computeHubLayout places stronger-linked satellites closer to their hub on average', () => {
  const graph: HubGraph = {
    hubs: [
      {
        word: 'the',
        count: 100,
        satellites: [
          ...Array.from({ length: 20 }, (_, i) => ({ word: `strong${i}`, count: 8, weight: 50 })),
          ...Array.from({ length: 20 }, (_, i) => ({ word: `weak${i}`, count: 8, weight: 2 })),
        ],
      },
    ],
    links: [],
  };
  const hub = computeHubLayout(graph).clusters[0];
  const mean = (prefix: string) => {
    const ds = hub.satellites.filter((s) => s.word.startsWith(prefix)).map((s) => distance(s, hub));
    return ds.reduce((a, b) => a + b, 0) / ds.length;
  };
  assert.ok(mean('strong') < mean('weak'), `strong ${mean('strong')} should be closer than weak ${mean('weak')}`);
});

test("computeHubLayout labels only each hub's strongest satellites (the first 8)", () => {
  const layout = computeHubLayout(hubGraph([['the', 100, 20]]));
  assert.deepEqual(
    layout.clusters[0].satellites.map((s) => s.labelled),
    Array.from({ length: 20 }, (_, i) => i < 8),
  );
});

test('computeHubLayout fits every node inside the returned canvas', () => {
  const layout = computeHubLayout(
    hubGraph([
      ['a', 100, 50],
      ['b', 90, 40],
      ['c', 20, 3],
    ]),
  );
  for (const c of layout.clusters) {
    for (const p of [c, ...c.satellites]) {
      assert.ok(p.x - p.radius >= 0 && p.y - p.radius >= 0, `${p.word} spills off the top/left`);
      assert.ok(
        p.x + p.radius <= layout.width && p.y + p.radius <= layout.height,
        `${p.word} spills off the bottom/right`,
      );
    }
  }
});

test('computeHubLayout passes hub links through and handles an empty graph', () => {
  const links = [{ a: 'a', b: 'b', weight: 3 }];
  assert.deepEqual(
    computeHubLayout(
      hubGraph(
        [
          ['a', 10, 1],
          ['b', 9, 1],
        ],
        links,
      ),
    ).links,
    links,
  );
  const empty = computeHubLayout({ hubs: [], links: [] });
  assert.deepEqual(empty.clusters, []);
  assert.ok(Number.isFinite(empty.width) && Number.isFinite(empty.height));
});

test('computeHubLayout packs clusters into a wide canvas, to suit a browser window', () => {
  const layout = computeHubLayout(
    hubGraph(
      Array.from({ length: 12 }, (_, i): [string, number, number] => [`hub${i}`, 100 - i * 5, 20 + (i % 4) * 15]),
    ),
  );
  assert.ok(layout.width / layout.height > 1.25, `got ${(layout.width / layout.height).toFixed(2)}`);
});
