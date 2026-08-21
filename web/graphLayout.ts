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
}

export interface GraphLayoutOptions {
  width?: number;
  height?: number;
  iterations?: number;
}

const DEFAULT_WIDTH = 800;
const DEFAULT_HEIGHT = 600;
const DEFAULT_ITERATIONS = 300;
const REPULSION = 6000;
const SPRING_LENGTH = 90;
const SPRING_STRENGTH = 0.02;
const CENTERING = 0.01;
const DAMPING = 0.85;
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
  const maxBoundaryDist = Math.min(width, height) / 2 - MARGIN;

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
        const force = REPULSION / distSq;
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
      p.x += p.vx * DAMPING;
      p.y += p.vy * DAMPING;
    }

    // Clamp to a circular boundary (not an independent x/y rectangle) so
    // nodes pushed to the edge form a circular silhouette instead of
    // piling up along a rectangle's four sides. Collision resolution runs
    // last so it always gets the final say on overlap, even if that means
    // a boundary-clamped node pokes slightly past the circle.
    for (const p of positions) {
      const dx = p.x - centerX;
      const dy = p.y - centerY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > maxBoundaryDist) {
        const scale = maxBoundaryDist / dist;
        p.x = centerX + dx * scale;
        p.y = centerY + dy * scale;
      }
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

  return {
    nodes: nodes.map((node, i) => ({
      word: node.word,
      count: node.count,
      x: Math.round(positions[i].x * 1e6) / 1e6,
      y: Math.round(positions[i].y * 1e6) / 1e6,
      radius: Math.round(radii[i] * 1e6) / 1e6,
    })),
    edges: edges.map((e) => ({ ...e })),
  };
}
