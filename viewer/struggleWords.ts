import type { WordInstance } from './wordStats';

export interface StruggleWord {
  word: string;
  occurrences: number;
  medianDeltaMs: number;
  avgBackspaces: number;
  score: number;
}

// A single slow or corrected occurrence isn't evidence of anything — this
// is the minimum number of times a word must have been typed before it's
// eligible to be ranked.
const MIN_OCCURRENCES = 2;

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function computeStruggleWords(instances: WordInstance[], limit = 10): StruggleWord[] {
  const byWord = new Map<string, WordInstance[]>();
  for (const instance of instances) {
    const list = byWord.get(instance.word) ?? [];
    list.push(instance);
    byWord.set(instance.word, list);
  }

  const candidates = [...byWord.entries()]
    .filter(([, list]) => list.length >= MIN_OCCURRENCES)
    .map(([word, list]) => ({
      word,
      occurrences: list.length,
      // Median, not mean: one occurrence interrupted by a real-world
      // distraction shouldn't dominate a word's struggle rating.
      medianDeltaMs: median(list.flatMap((instance) => instance.deltas)),
      avgBackspaces: list.reduce((sum, instance) => sum + instance.backspaceCount, 0) / list.length,
    }));

  const maxDelta = Math.max(0, ...candidates.map((c) => c.medianDeltaMs));
  const maxBackspaces = Math.max(0, ...candidates.map((c) => c.avgBackspaces));

  return candidates
    .map((candidate) => {
      const normDelta = maxDelta > 0 ? candidate.medianDeltaMs / maxDelta : 0;
      const normBackspaces = maxBackspaces > 0 ? candidate.avgBackspaces / maxBackspaces : 0;
      return { ...candidate, score: Math.round(((normDelta + normBackspaces) / 2) * 100) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
