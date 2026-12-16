import type { WordInstance } from './wordStats';

export interface GraphEdge {
  a: string;
  b: string;
  weight: number;
}

// Counts each pair of adjacent, distinct words within one contiguous
// sequence (one session file's worth of instances) as an undirected edge.
// Must be called per-session — like word extraction itself, an edge can't
// span a session boundary, since a new file means a fresh app launch that
// already interrupted whatever came before it.
export function countAdjacentWordPairs(instances: WordInstance[]): Map<string, number> {
  const edgeCounts = new Map<string, number>();
  for (let i = 1; i < instances.length; i++) {
    const prev = instances[i - 1].word;
    const word = instances[i].word;
    if (prev === word) continue;
    const key = prev < word ? `${prev}|${word}` : `${word}|${prev}`;
    edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1);
  }
  return edgeCounts;
}

// --- Hub graph ---------------------------------------------------------------
//
// The Graph tab's model: the most frequent words are hubs, and every other
// reasonably frequent word orbits exactly ONE hub — the one it was typed beside
// most often. One home per word is a deliberate trade-off: a word that sits
// near several hubs only shows under its strongest, but the picture becomes
// separate, readable clusters instead of the hairball you get when every
// frequent word links to every other (common words sit next to almost
// everything). How strongly two hubs relate is kept as a separate, short list
// of hub-to-hub links.

export interface Satellite {
  word: string;
  count: number;
  // Times typed directly beside its hub — the link that put it in this orbit.
  weight: number;
}

export interface Hub {
  word: string;
  count: number;
  // Strongest link first.
  satellites: Satellite[];
}

export interface HubGraph {
  // Most frequent first.
  hubs: Hub[];
  // Hub-to-hub adjacency, strongest first.
  links: GraphEdge[];
}

export interface HubGraphOptions {
  hubCount?: number;
  minCount?: number;
  minLinkWeight?: number;
  maxSatellitesPerHub?: number;
  maxHubLinks?: number;
}

const DEFAULT_HUB_COUNT = 12;
// A word typed fewer times than this says nothing about habits yet.
const DEFAULT_MIN_COUNT = 5;
// One shared adjacency is a coincidence; two is the floor for "typed together".
const DEFAULT_MIN_LINK_WEIGHT = 2;
// Bounds the layout, whose per-cluster relaxation is O(satellites²): a real
// corpus can hand one hub thousands of candidates, and past a couple of
// hundred extra dots add no reading — only cost.
const DEFAULT_MAX_SATELLITES_PER_HUB = 200;
const DEFAULT_MAX_HUB_LINKS = 16;

function pairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function buildHubGraph(
  wordCounts: Map<string, number>,
  edgeCounts: Map<string, number>,
  options: HubGraphOptions = {},
): HubGraph {
  const hubCount = options.hubCount ?? DEFAULT_HUB_COUNT;
  const minCount = options.minCount ?? DEFAULT_MIN_COUNT;
  const minLinkWeight = options.minLinkWeight ?? DEFAULT_MIN_LINK_WEIGHT;
  const maxSatellites = options.maxSatellitesPerHub ?? DEFAULT_MAX_SATELLITES_PER_HUB;
  const maxHubLinks = options.maxHubLinks ?? DEFAULT_MAX_HUB_LINKS;
  if (hubCount <= 0) return { hubs: [], links: [] };

  // Ties on count fall back to the word itself so the result never depends on
  // Map insertion order (which differs between a cold and a warm cache merge).
  const ranked = [...wordCounts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const hubs: Hub[] = ranked.slice(0, hubCount).map(([word, count]) => ({ word, count, satellites: [] }));
  const link = (a: string, b: string) => edgeCounts.get(pairKey(a, b)) ?? 0;

  for (const [word, count] of ranked.slice(hubCount)) {
    if (count < minCount) break; // ranked is count-descending
    let best: Hub | null = null;
    let bestWeight = 0;
    // Hubs are in frequency order, so a strict > keeps the more frequent hub on a tie.
    for (const hub of hubs) {
      const weight = link(word, hub.word);
      if (weight > bestWeight) {
        best = hub;
        bestWeight = weight;
      }
    }
    if (best && bestWeight >= minLinkWeight) best.satellites.push({ word, count, weight: bestWeight });
  }
  for (const hub of hubs) {
    hub.satellites.sort((x, y) => y.weight - x.weight || y.count - x.count);
    hub.satellites.length = Math.min(hub.satellites.length, maxSatellites);
  }

  const links: GraphEdge[] = [];
  for (let i = 0; i < hubs.length; i++) {
    for (let j = i + 1; j < hubs.length; j++) {
      const weight = link(hubs[i].word, hubs[j].word);
      // Same floor as satellites: one shared adjacency is a coincidence.
      if (weight >= minLinkWeight) {
        const [a, b] = hubs[i].word < hubs[j].word ? [hubs[i].word, hubs[j].word] : [hubs[j].word, hubs[i].word];
        links.push({ a, b, weight });
      }
    }
  }
  links.sort((x, y) => y.weight - x.weight);

  return { hubs, links: links.slice(0, maxHubLinks) };
}
