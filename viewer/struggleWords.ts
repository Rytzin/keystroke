import type { WordInstance } from './wordStats';

export interface StruggleWord {
  word: string;
  occurrences: number;
  medianDeltaMs: number;
  avgBackspaces: number;
  score: number;
}

// How often a word must have been typed before it is ranked. With only a few
// attempts a single slip decides the score, so a low bar fills the chart with
// words that were barely typed.
export const MIN_OCCURRENCES = 10;

// How many words a struggle chart shows.
export const DEFAULT_STRUGGLE_LIMIT = 10;

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

// Every eligible word, hardest first. Scores are relative to the hardest word
// in the list, so filter the result rather than the input.
export function rankStruggleWords(instances: WordInstance[]): StruggleWord[] {
  const byWord = new Map<string, WordInstance[]>();
  for (const instance of instances) {
    // Gaps around a held key measure how long it was held, not hesitation.
    if (instance.held) {
      continue;
    }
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
      // An occurrence with no gap counts as none, or the few "m"s that were
      // retyped after a pause would set the figure for hundreds that weren't.
      medianDeltaMs: median(list.flatMap((instance) => (instance.deltas.length > 0 ? instance.deltas : [0]))),
      avgBackspaces: list.reduce((sum, instance) => sum + instance.backspaceCount, 0) / list.length,
    }));

  const maxDelta = candidates.reduce((max, c) => Math.max(max, c.medianDeltaMs), 0);
  const maxBackspaces = candidates.reduce((max, c) => Math.max(max, c.avgBackspaces), 0);

  return candidates
    .map((candidate) => {
      const normDelta = maxDelta > 0 ? candidate.medianDeltaMs / maxDelta : 0;
      const normBackspaces = maxBackspaces > 0 ? candidate.avgBackspaces / maxBackspaces : 0;
      return { ...candidate, score: Math.round(((normDelta + normBackspaces) / 2) * 100) };
    })
    .sort((a, b) => b.score - a.score);
}
