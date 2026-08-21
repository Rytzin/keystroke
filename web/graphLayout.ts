import type { GraphNode, GraphEdge } from '../viewer/wordGraph';

export interface GraphLayoutNode {
  word: string;
  count: number;
  x: number;
  y: number;
  radius: number;
}

export interface GraphLayoutEdge {
  a: string;
  b: string;
  weight: number;
}

export interface GraphLayout {
  nodes: GraphLayoutNode[];
  edges: GraphLayoutEdge[];
  width: number;
  height: number;
}

export interface GraphLayoutOptions {
  width?: number;
  height?: number;
  iterations?: number;
}

const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 600;
const DEFAULT_ITERATIONS = 400;
// Repulsion is scaled per-pair by (radius_a + radius_b) rather than being a
// flat constant — a big, frequent hub word then genuinely pushes harder
// than two small leaf words do, carving out enough of its own space that
// distinct word-clusters read as separate shapes instead of one crowd.
const REPULSION = 500;
const SPRING_LENGTH = 90;
const SPRING_STRENGTH = 0.02;
// Deliberately weak: this only exists to stop a fully-disconnected node
// (no edges at all) drifting off to infinity under pure repulsion. Real
// clusters are held together by their own spring edges, and are meant to
// drift apart from unrelated clusters — a strong centering force here
// would drag every cluster back toward one point and erase exactly the
// visual separation the layout is trying to produce.
const CENTERING = 0.0015;
const DAMPING_START = 0.9;
const DAMPING_END = 0.25;
const MARGIN = 40;
const MIN_RADIUS = 5;
const MAX_RADIUS = 32;
const COLLISION_PADDING = 4;

// Area-proportional (not radius-proportional) sizing: word frequency is
// typically Zipfian, so a plain count/maxCount ratio crushes almost every
// node toward the minimum. sqrt spreads the low end out much more.
function computeRadius(count: number, maxCount: number): number {
  const ratio = maxCount > 0 ? Math.sqrt(count / maxCount) : 0;
  return MIN_RADIUS + (MAX_RADIUS - MIN_RADIUS) * ratio;
}

export function computeGraphLayout(
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: GraphLayoutOptions = {},
): GraphLayout {
  const width = options.width ?? DEFAULT_WIDTH;
  const height = options.height ?? DEFAULT_HEIGHT;
  const iterations = options.iterations ?? DEFAULT_ITERATIONS;
  const centerX = width / 2;
  const centerY = height / 2;
  const spreadRadius = Math.min(width, height) / 2.5;

  const maxCount = nodes.reduce((max, n) => Math.max(max, n.count), 1);
  const radii = nodes.map((node) => computeRadius(node.count, maxCount));

  // Deterministic initial placement (evenly spaced on a circle by input
  // order) so re-rendering the same data always produces the same picture,
  // and tests don't need to seed an RNG.
  const positions = nodes.map((node, i) => {
    const angle = nodes.length > 0 ? (i / nodes.length) * 2 * Math.PI : 0;
    return {
      x: centerX + spreadRadius * Math.cos(angle),
      y: centerY + spreadRadius * Math.sin(angle),
      vx: 0,
      vy: 0,
    };
  });
  const indexByWord = new Map(nodes.map((node, i) => [node.word, i]));

  const edgePairs = edges
    .map((e) => ({ ai: indexByWord.get(e.a), bi: indexByWord.get(e.b), weight: e.weight }))
    .filter((e): e is { ai: number; bi: number; weight: number } => e.ai !== undefined && e.bi !== undefined);

  for (let iter = 0; iter < iterations; iter++) {
    // Cools linearly from DAMPING_START to DAMPING_END across the run —
    // early iterations move fast to pull clusters apart and untangle the
    // initial circle, later ones move in smaller steps so the layout
    // settles into a stable picture instead of jittering forever.
    const damping = iterations > 1 ? DAMPING_START - (DAMPING_START - DAMPING_END) * (iter / (iterations - 1)) : DAMPING_START;

    for (const p of positions) {
      p.vx = 0;
      p.vy = 0;
    }
    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        const a = positions[i];
        const b = positions[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const distSq = Math.max(dx * dx + dy * dy, 1);
        const dist = Math.sqrt(distSq);
        const force = (REPULSION * (radii[i] + radii[j])) / distSq;
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx += fx;
        a.vy += fy;
        b.vx -= fx;
        b.vy -= fy;
      }
    }
    for (const { ai, bi, weight } of edgePairs) {
      const a = positions[ai];
      const b = positions[bi];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.sqrt(dx * dx + dy * dy) || 1;
      const targetLen = SPRING_LENGTH / Math.sqrt(weight);
      const force = SPRING_STRENGTH * (dist - targetLen);
      const fx = (dx / dist) * force;
      const fy = (dy / dist) * force;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }
    for (const p of positions) {
      p.vx += (centerX - p.x) * CENTERING;
      p.vy += (centerY - p.y) * CENTERING;
      p.x += p.vx * damping;
      p.y += p.vy * damping;
    }

    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        const a = positions[i];
        const b = positions[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const minDist = radii[i] + radii[j] + COLLISION_PADDING;
        if (dist < minDist) {
          const overlap = (minDist - dist) / 2;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * overlap;
          a.y -= uy * overlap;
          b.x += ux * overlap;
          b.y += uy * overlap;
        }
      }
    }
  }

  // No boundary clamp: the canvas grows to fit whatever shape the physics
  // actually settled into — a wide, branching spread of distinct clusters
  // — instead of forcing it into a fixed circle or box. Only a translation
  // happens here (never a rescale), so node radii and inter-node distances
  // stay exactly what the simulation produced.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < positions.length; i++) {
    minX = Math.min(minX, positions[i].x - radii[i]);
    minY = Math.min(minY, positions[i].y - radii[i]);
    maxX = Math.max(maxX, positions[i].x + radii[i]);
    maxY = Math.max(maxY, positions[i].y + radii[i]);
  }
  const hasNodes = positions.length > 0;
  const offsetX = hasNodes ? MARGIN - minX : 0;
  const offsetY = hasNodes ? MARGIN - minY : 0;
  const finalWidth = hasNodes ? maxX - minX + 2 * MARGIN : width;
  const finalHeight = hasNodes ? maxY - minY + 2 * MARGIN : height;

  return {
    nodes: nodes.map((node, i) => ({
      word: node.word,
      count: node.count,
      x: Math.round((positions[i].x + offsetX) * 1e6) / 1e6,
      y: Math.round((positions[i].y + offsetY) * 1e6) / 1e6,
      radius: Math.round(radii[i] * 1e6) / 1e6,
    })),
    edges: edges.map((e) => ({ ...e })),
    width: Math.round(finalWidth * 1e6) / 1e6,
    height: Math.round(finalHeight * 1e6) / 1e6,
  };
}
