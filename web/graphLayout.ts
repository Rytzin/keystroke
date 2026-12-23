import type { GraphEdge, HubGraph } from '../viewer/wordGraph';

// Lays out a HubGraph (viewer/wordGraph.ts) as loose clouds: each hub sits in
// the middle of its satellites, and clusters are packed so they never touch.
// The numbers below were tuned by eye against six months of realistic data
// with the user; they are taste, not physics.

export interface HubLayoutSatellite {
  word: string;
  count: number;
  weight: number;
  x: number;
  y: number;
  radius: number;
  // Only each hub's strongest few carry a permanent label; the rest are named
  // on hover, so hundreds of dots don't turn into a wall of text.
  labelled: boolean;
}

export interface HubLayoutCluster {
  word: string;
  count: number;
  x: number;
  y: number;
  radius: number;
  satellites: HubLayoutSatellite[];
}

export interface HubLayout {
  clusters: HubLayoutCluster[];
  links: GraphEdge[];
  width: number;
  height: number;
}

const HUB_MIN_RADIUS = 14;
const HUB_RADIUS_RANGE = 26;
// Both hubs and satellites are sized by sqrt(count) — i.e. area-proportional —
// relative to the busiest one of their kind: word frequency is Zipfian, so a
// plain count ratio would crush almost every dot to the minimum.
const SAT_MIN_RADIUS = 2.34;
const SAT_RADIUS_RANGE = 7.15;
const LABELLED_PER_HUB = 8;
// A cloud's reach grows with sqrt(satellites) so a hub with 150 words gets
// room without a 5-word hub floating in empty space.
const CLOUD_BASE_SPREAD = 48;
const CLOUD_SPREAD_PER_SQRT_SATELLITE = 9;
// The strongest link sits almost on its hub; the curve exponent > 1 pulls the
// middle of the range inward while the weakest links stay at the cloud's edge.
const INNER_GAP = 6;
const DISTANCE_CURVE = 1.6;
const JITTER_MIN = 0.6;
const JITTER_MAX = 1.3;
const RELAX_ITERATIONS = 220;
const SPRING = 0.08;
// Labelled satellites keep a wider berth so their text has somewhere to go.
const LABEL_PADDING = 16;
const DOT_PADDING = 3;
const LABEL_ROOM = 30;
const PACK_ITERATIONS = 800;
// Pulling harder vertically than sideways settles the clouds into a wide shape
// that suits a browser window; an even pull made a round one with empty sides.
const PACK_PULL_X = 0.997;
const PACK_PULL_Y = 0.985;
const PACK_GAP = 6;
const PACK_SPACING = 140;
const GOLDEN_ANGLE = 2.39996;
const HUB_MARGIN = 30;

// Deterministic per-hub randomness (mulberry32, seeded from the hub word): the
// page memo and the tests both rely on identical output for identical input,
// and seeding per hub keeps a cluster's shape stable when other hubs change.
function seededRandom(word: string): () => number {
  let seed = 2166136261;
  for (let i = 0; i < word.length; i++) seed = Math.imul(seed ^ word.charCodeAt(i), 16777619);
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function computeHubLayout(graph: HubGraph): HubLayout {
  const maxHubCount = graph.hubs.reduce((m, h) => Math.max(m, h.count), 1);
  const maxSatCount = graph.hubs.reduce((m, h) => h.satellites.reduce((n, s) => Math.max(n, s.count), m), 1);

  // 1. Each cloud in its own frame, hub at the origin.
  const clouds = graph.hubs.map((hub) => {
    const random = seededRandom(hub.word);
    const range = (min: number, max: number) => min + random() * (max - min);
    const hubRadius = HUB_MIN_RADIUS + HUB_RADIUS_RANGE * Math.sqrt(hub.count / maxHubCount);
    const maxWeight = hub.satellites.reduce((m, s) => Math.max(m, s.weight), 1);
    const spread = CLOUD_BASE_SPREAD + CLOUD_SPREAD_PER_SQRT_SATELLITE * Math.sqrt(hub.satellites.length);

    const nodes = hub.satellites.map((s, i) => {
      const radius = SAT_MIN_RADIUS + SAT_RADIUS_RANGE * Math.sqrt(s.count / maxSatCount);
      const reach = spread * (1 - Math.sqrt(s.weight / maxWeight)) ** DISTANCE_CURVE * range(JITTER_MIN, JITTER_MAX);
      const target = Math.max(hubRadius + INNER_GAP + reach, hubRadius + radius + INNER_GAP);
      const angle = range(0, 2 * Math.PI);
      return {
        ...s,
        radius,
        target,
        labelled: i < LABELLED_PER_HUB,
        dx: target * Math.cos(angle),
        dy: target * Math.sin(angle),
      };
    });

    for (let iter = 0; iter < RELAX_ITERATIONS; iter++) {
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];
          const min = a.radius + b.radius + (a.labelled || b.labelled ? LABEL_PADDING : DOT_PADDING);
          const dx = b.dx - a.dx;
          const dy = b.dy - a.dy;
          if (Math.abs(dx) > min || Math.abs(dy) > min) continue;
          const dist = Math.hypot(dx, dy) || 0.01;
          if (dist < min) {
            const push = (min - dist) / 2;
            a.dx -= (dx / dist) * push;
            a.dy -= (dy / dist) * push;
            b.dx += (dx / dist) * push;
            b.dy += (dy / dist) * push;
          }
        }
      }
      // Spring each satellite back toward its own distance from the hub.
      for (const n of nodes) {
        const dist = Math.hypot(n.dx, n.dy) || 0.01;
        const scale = 1 + ((n.target - dist) / dist) * SPRING;
        n.dx *= scale;
        n.dy *= scale;
      }
    }
    // Collisions between satellites can shove one inward; never let it sit on the hub.
    for (const n of nodes) {
      const dist = Math.hypot(n.dx, n.dy) || 0.01;
      const floor = hubRadius + n.radius + 2;
      if (dist < floor) {
        n.dx *= floor / dist;
        n.dy *= floor / dist;
      }
    }
    const extent = nodes.reduce(
      (m, n) => Math.max(m, Math.hypot(n.dx, n.dy) + n.radius + (n.labelled ? LABEL_ROOM : 4)),
      hubRadius + 10,
    );
    return { hub, hubRadius, nodes, extent, x: 0, y: 0 };
  });

  // 2. Pack the clouds: golden-angle spiral start, then push apart on their
  // full extent (labels included) with a gentle pull toward the centre.
  clouds.forEach((c, i) => {
    const angle = i * GOLDEN_ANGLE;
    const dist = PACK_SPACING * Math.sqrt(i);
    c.x = dist * Math.cos(angle);
    c.y = dist * Math.sin(angle);
  });
  for (let iter = 0; iter < PACK_ITERATIONS; iter++) {
    for (const c of clouds) {
      c.x *= PACK_PULL_X;
      c.y *= PACK_PULL_Y;
    }
    for (let i = 0; i < clouds.length; i++) {
      for (let j = i + 1; j < clouds.length; j++) {
        const a = clouds[i];
        const b = clouds[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.01;
        const min = a.extent + b.extent + PACK_GAP;
        if (dist < min) {
          const push = (min - dist) / 2;
          a.x -= (dx / dist) * push;
          a.y -= (dy / dist) * push;
          b.x += (dx / dist) * push;
          b.y += (dy / dist) * push;
        }
      }
    }
  }

  // 3. Translate onto a canvas that fits everything (never rescale).
  if (clouds.length === 0)
    return { clusters: [], links: [...graph.links], width: 2 * HUB_MARGIN, height: 2 * HUB_MARGIN };
  const minX = Math.min(...clouds.map((c) => c.x - c.extent));
  const minY = Math.min(...clouds.map((c) => c.y - c.extent));
  const maxX = Math.max(...clouds.map((c) => c.x + c.extent));
  const maxY = Math.max(...clouds.map((c) => c.y + c.extent));
  const ox = HUB_MARGIN - minX;
  const oy = HUB_MARGIN - minY;

  return {
    clusters: clouds.map((c) => ({
      word: c.hub.word,
      count: c.hub.count,
      x: round6(c.x + ox),
      y: round6(c.y + oy),
      radius: round6(c.hubRadius),
      satellites: c.nodes.map((n) => ({
        word: n.word,
        count: n.count,
        weight: n.weight,
        x: round6(c.x + ox + n.dx),
        y: round6(c.y + oy + n.dy),
        radius: round6(n.radius),
        labelled: n.labelled,
      })),
    })),
    links: graph.links.map((l) => ({ ...l })),
    width: round6(maxX - minX + 2 * HUB_MARGIN),
    height: round6(maxY - minY + 2 * HUB_MARGIN),
  };
}
