import { readSessionFile } from './sessionReader';
import { countWords, extractWordInstances, type WordInstance } from './wordStats';

// Everything one session file adds to the totals, before it is combined with
// any other file. Separate from the merge so it can be cached per file instead
// of decoding every recording again (see aggregateCache.ts).
//
// Only what needs the raw events belongs here. Anything that can be worked out
// from these fields is, in mergeContributions, so the cache stays small and
// changing it needs no new cache version.
export interface FileContribution {
  startEpochMs: number;
  totalEvents: number;
  totalKeyPresses: number;
  totalRepeats: number;
  keycodeCounts: Map<number, number>;
  wordCounts: Map<string, number>;
  // In the order they were typed.
  wordInstances: WordInstance[];
  // Both keyed by the raw process name, and counting every key press rather
  // than only those that ended up in a word.
  programKeyPresses: Map<string, number>;
  programLastUsedMs: Map<string, number>;
}

// Every Map in FileContribution, with how two files' values for the same key
// combine. The merge and the cache are both driven by this table, so a new
// metric needs a field, a line here and the code that fills it in.
type MapMergeStrategy = 'add' | 'max';

export const MAP_METRICS = {
  keycodeCounts: 'add',
  wordCounts: 'add',
  programKeyPresses: 'add',
  programLastUsedMs: 'max',
} as const satisfies Record<string, MapMergeStrategy>;

export type MapFieldName = keyof typeof MAP_METRICS;

export const MAP_FIELD_NAMES = Object.keys(MAP_METRICS) as MapFieldName[];

// Fails to compile, naming the field, if FileContribution gains a Map that is
// missing from MAP_METRICS and would otherwise be silently dropped.
type ContributionMapFields = {
  [K in keyof FileContribution]-?: FileContribution[K] extends Map<unknown, unknown> ? K : never;
}[keyof FileContribution];
type UnregisteredMapField = Exclude<ContributionMapFields, MapFieldName>;
const _everyMapFieldRegistered: [UnregisteredMapField] extends [never] ? true : UnregisteredMapField = true;
void _everyMapFieldRegistered;

export type ContributionMaps = Pick<FileContribution, MapFieldName>;

export function emptyMaps(): ContributionMaps {
  return {
    keycodeCounts: new Map(),
    wordCounts: new Map(),
    programKeyPresses: new Map(),
    programLastUsedMs: new Map(),
  };
}

export function mergeMaps(target: ContributionMaps, source: ContributionMaps): void {
  for (const field of MAP_FIELD_NAMES) {
    const isMax = MAP_METRICS[field] === 'max';
    const destination = target[field] as Map<unknown, number>;
    for (const [key, value] of source[field]) {
      const existing = destination.get(key) ?? 0;
      destination.set(key, isMax ? Math.max(existing, value) : existing + value);
    }
  }
}

export function bump<K>(map: Map<K, number>, key: K, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

export function computeFileContribution(filePath: string): FileContribution {
  const { startEpochMs, events } = readSessionFile(filePath);
  let totalKeyPresses = 0;
  let totalRepeats = 0;
  const { keycodeCounts, programKeyPresses, programLastUsedMs } = emptyMaps();

  for (const event of events) {
    if (event.eventType !== 'down') {
      continue;
    }
    if (event.isRepeat) {
      totalRepeats += 1;
      continue;
    }
    totalKeyPresses += 1;
    bump(keycodeCounts, event.keycode);
    bump(programKeyPresses, event.context.process);
    // Events are in time order, so the last one seen is the latest.
    programLastUsedMs.set(event.context.process, event.absoluteMs);
  }

  const wordInstances = extractWordInstances(events);
  return {
    startEpochMs,
    totalEvents: events.length,
    totalKeyPresses,
    totalRepeats,
    keycodeCounts,
    wordCounts: countWords(wordInstances.map((instance) => instance.word)),
    wordInstances,
    programKeyPresses,
    programLastUsedMs,
  };
}
