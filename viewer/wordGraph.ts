import type { WordInstance } from './wordStats';

export interface GraphNode {
  word: string;
  count: number;
}

export interface GraphEdge {
  a: string;
  b: string;
  weight: number;
}

export interface WordGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface WordGraphOptions {
  maxNodes?: number;
  minEdgeWeight?: number;
}

const DEFAULT_MAX_NODES = 30;
const DEFAULT_MIN_EDGE_WEIGHT = 2;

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

// Selects the top-N most frequent words as nodes, then keeps only the
// edges between two kept nodes whose weight clears minEdgeWeight — the
// two levers that bound how many SVG elements the graph ever renders.
export function buildWordGraph(
  wordCounts: Map<string, number>,
  edgeCounts: Map<string, number>,
  options: WordGraphOptions = {},
): WordGraph {
  const maxNodes = options.maxNodes ?? DEFAULT_MAX_NODES;
  const minEdgeWeight = options.minEdgeWeight ?? DEFAULT_MIN_EDGE_WEIGHT;

  const candidateNodes: GraphNode[] = [...wordCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxNodes)
    .map(([word, count]) => ({ word, count }));
  const candidateWords = new Set(candidateNodes.map((n) => n.word));

  const edges: GraphEdge[] = [];
  for (const [key, weight] of edgeCounts.entries()) {
    if (weight < minEdgeWeight) continue;
    const [a, b] = key.split('|');
    if (candidateWords.has(a) && candidateWords.has(b)) {
      edges.push({ a, b, weight });
    }
  }
  edges.sort((x, y) => y.weight - x.weight);

  // A node with no surviving edge doesn't tell you anything about word
  // relationships — the graph's whole premise — so it's dropped even if
  // it otherwise clears the frequency cut above.
  const connectedWords = new Set(edges.flatMap((e) => [e.a, e.b]));
  const nodes = candidateNodes.filter((n) => connectedWords.has(n.word));

  return { nodes, edges };
}

// Convenience wrapper over the two building blocks above, for a single
// contiguous sequence (e.g. one session, or a test).
export function computeWordGraph(instances: WordInstance[], options: WordGraphOptions = {}): WordGraph {
  const wordCounts = new Map<string, number>();
  for (const instance of instances) {
    wordCounts.set(instance.word, (wordCounts.get(instance.word) ?? 0) + 1);
  }
  return buildWordGraph(wordCounts, countAdjacentWordPairs(instances), options);
}
