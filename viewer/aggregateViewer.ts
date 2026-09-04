import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readSessionFile } from './sessionReader';
import { keycodeName, SPACE_KEYCODE } from './keycodeNames';
import { extractWordInstances, countWords, topWords, type WordCount, type WordInstance } from './wordStats';
import { rankStruggleWords, DEFAULT_STRUGGLE_LIMIT, type StruggleWord } from './struggleWords';
import { countAdjacentWordPairs, buildWordGraph, type WordGraph, type WordGraphOptions } from './wordGraph';
import { STOP_WORDS } from './stopWords';
import { isSingleLetterWord, SINGLE_LETTER_WORDS, STOP_OR_SINGLE_LETTER_WORDS } from './wordFilters';
import { topNEntries } from './topN';
import { programDisplayName, programFoldKey } from './programName';
import { ALL_TIME, isInRange, type DateRange } from './dateRange';

export function listSessionFiles(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw err;
  }
  return names
    .filter((name) => name.endsWith('.klog'))
    .sort()
    .map((name) => join(dir, name));
}

export interface AggregateSummary {
  sessionCount: number;
  earliestStartMs: number | null;
  latestStartMs: number | null;
  totalEvents: number;
  totalKeyPresses: number;
  totalRepeats: number;
  // Derived from the same merged maps the bars themselves are built from, so
  // percentages shown next to a bar can never drift from the bar's own data.
  // Free to compute on every build (cached or not) — see the comment on
  // buildCachedAggregateSummary in aggregateCache.ts for why no cache bump
  // is needed for fields derived this way.
  totalWords: number;
  totalWordsNoStopWords: number;
  totalWordsNoSingleLetters: number;
  totalWordsNoStopWordsNoSingleLetters: number;
  totalKeyPressesNoSpace: number;
  distinctWords: number;
  distinctWordsNoStopWords: number;
  distinctWordsNoSingleLetters: number;
  distinctWordsNoStopWordsNoSingleLetters: number;
  distinctKeys: number;
  distinctKeysNoSpace: number;
  topKeycodes: Array<{ keycode: number; count: number }>;
  topKeycodesNoSpace: Array<{ keycode: number; count: number }>;
  // The two word filters — stop words and single-letter words — are
  // independent toggles on the dashboard, so every combination of them needs
  // its own projection here.
  topWords: WordCount[];
  topWordsNoStopWords: WordCount[];
  topWordsNoSingleLetters: WordCount[];
  topWordsNoStopWordsNoSingleLetters: WordCount[];
  struggleWords: StruggleWord[];
  struggleWordsNoSingleLetters: StruggleWord[];
  wordGraph: WordGraph;
  wordGraphNoStopWords: WordGraph;
  wordGraphNoSingleLetters: WordGraph;
  wordGraphNoStopWordsNoSingleLetters: WordGraph;
  byProgram: ProgramBreakdown[];
}

export interface ProgramBreakdown {
  process: string;
  keyPresses: number;
  words: number;
  topWords: WordCount[];
  // Ordering only (Recently used vs Most used on the dashboard) — never
  // rendered.
  lastUsedMs: number;
}

function topNKeycodes(
  counts: Map<number, number>,
  limit: number,
  exclude: ReadonlySet<number> = new Set(),
): Array<{ keycode: number; count: number }> {
  return topNEntries(counts, limit, exclude).map(([keycode, count]) => ({ keycode, count }));
}

export interface BuildAggregateSummaryOptions {
  topLimit?: number;
  wordGraph?: WordGraphOptions;
  // A session counts entirely toward its startEpochMs — there is no
  // per-keystroke timestamp cheap enough to slice a session mid-file (see
  // WordInstance's comment on why titles/timestamps aren't persisted per
  // word). Defaults to All time.
  range?: DateRange;
}

// Everything one session file contributes to the aggregate, before it's
// combined with any other file's contribution. Kept as a separate step (and
// type) so a cache can store/reuse this per file instead of re-decoding a
// file's raw events every time — see aggregateCache.ts.
export interface FileContribution {
  startEpochMs: number;
  totalEvents: number;
  totalKeyPresses: number;
  totalRepeats: number;
  keycodeCounts: Map<number, number>;
  wordCounts: Map<string, number>;
  edgeCounts: Map<string, number>;
  wordCountsNoStopWords: Map<string, number>;
  edgeCountsNoStopWords: Map<string, number>;
  wordInstances: WordInstance[];
  // Not derivable from wordInstances (which only cover completed words) —
  // this counts every key press, per foreground process.
  programKeyPresses: Map<string, number>;
  // The latest absoluteMs a key was pressed while each raw process name was
  // in the foreground — folded (case-insensitive, .exe stripped) at merge
  // time, same as programKeyPresses.
  programLastUsedMs: Map<string, number>;
}

// Every Map-valued field of FileContribution, with how two files' values for
// the same key are combined. This table is the single source of truth for the
// mechanical half of adding a per-file metric: mergeContributions builds its
// accumulators and runs its merge from it, and aggregateCache serializes from
// it. Adding a metric is then three things — the field on FileContribution, one
// line here, and the code that actually populates it — instead of a dozen
// parallel edits across two files.
export type MapMergeStrategy = 'add' | 'max';

export const MAP_METRICS = {
  keycodeCounts: 'add',
  wordCounts: 'add',
  edgeCounts: 'add',
  wordCountsNoStopWords: 'add',
  edgeCountsNoStopWords: 'add',
  programKeyPresses: 'add',
  // Latest wins, not a sum — this is a timestamp, not a count.
  programLastUsedMs: 'max',
} as const satisfies Record<string, MapMergeStrategy>;

export type MapFieldName = keyof typeof MAP_METRICS;

// Exhaustiveness guard: if FileContribution gains a Map field that is missing
// from MAP_METRICS, this fails to compile naming the offending field, rather
// than silently dropping the metric at merge and cache time.
type ContributionMapFields = {
  [K in keyof FileContribution]-?: FileContribution[K] extends Map<unknown, unknown> ? K : never;
}[keyof FileContribution];
type UnregisteredMapField = Exclude<ContributionMapFields, MapFieldName>;
const _everyMapFieldRegistered: [UnregisteredMapField] extends [never] ? true : UnregisteredMapField = true;
void _everyMapFieldRegistered;

type ContributionMaps = Pick<FileContribution, MapFieldName>;
type AnyCountMap = Map<unknown, number>;

const MAP_FIELD_NAMES = Object.keys(MAP_METRICS) as MapFieldName[];

function emptyMaps(): ContributionMaps {
  const maps: Record<string, AnyCountMap> = {};
  for (const field of MAP_FIELD_NAMES) {
    maps[field] = new Map();
  }
  return maps as unknown as ContributionMaps;
}

// Folds one file's maps into an accumulator, honouring each metric's strategy.
function mergeMaps(target: ContributionMaps, source: ContributionMaps): void {
  for (const field of MAP_FIELD_NAMES) {
    const strategy = MAP_METRICS[field];
    const destination = (target as unknown as Record<string, AnyCountMap>)[field];
    const incoming = (source as unknown as Record<string, AnyCountMap>)[field];
    for (const [key, value] of incoming) {
      const existing = destination.get(key);
      if (existing === undefined) {
        destination.set(key, value);
      } else {
        destination.set(key, strategy === 'max' ? Math.max(existing, value) : existing + value);
      }
    }
  }
}

// The `map.set(k, (map.get(k) ?? 0) + n)` idiom, which was open-coded at ten
// call sites across this file.
function bump<K>(map: Map<K, number>, key: K, by = 1): void {
  map.set(key, (map.get(key) ?? 0) + by);
}

export function computeFileContribution(filePath: string): FileContribution {
  const { startEpochMs, events } = readSessionFile(filePath);
  let totalEvents = 0;
  let totalKeyPresses = 0;
  let totalRepeats = 0;
  const maps = emptyMaps();
  const {
    keycodeCounts,
    wordCounts,
    edgeCounts,
    wordCountsNoStopWords,
    edgeCountsNoStopWords,
    programKeyPresses,
    programLastUsedMs,
  } = maps;

  totalEvents += events.length;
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
    programLastUsedMs.set(
      event.context.process,
      Math.max(programLastUsedMs.get(event.context.process) ?? 0, event.absoluteMs),
    );
  }

  // A word (and a struggle-timing instance) can't span a session
  // boundary — a new file means a fresh app launch, which already
  // interrupts whatever was mid-word.
  const instances = extractWordInstances(events);
  for (const [word, count] of countWords(instances.map((instance) => instance.word))) {
    bump(wordCounts, word, count);
  }
  // Co-occurrence edges are counted per-file too — same reasoning as the
  // comment above: adjacency across a session boundary isn't real.
  for (const [key, weight] of countAdjacentWordPairs(instances)) {
    bump(edgeCounts, key, weight);
  }

  // Stop words are dropped from the sequence *before* adjacency is
  // computed here (not just filtered out of the result afterward, the
  // way topWordsNoStopWords does it) — so "fox the dog" links fox and
  // dog directly. That's the whole point of hiding stop words on the
  // graph: two content words either side of a filler word are exactly
  // the kind of real relationship the raw sequence otherwise buries
  // under "the"/"to"/"it" connecting to almost everything.
  const contentInstances = instances.filter((instance) => !STOP_WORDS.has(instance.word));
  for (const [word, count] of countWords(contentInstances.map((instance) => instance.word))) {
    bump(wordCountsNoStopWords, word, count);
  }
  for (const [key, weight] of countAdjacentWordPairs(contentInstances)) {
    bump(edgeCountsNoStopWords, key, weight);
  }

  return {
    startEpochMs,
    totalEvents,
    totalKeyPresses,
    totalRepeats,
    wordInstances: instances,
    ...maps,
  };
}

export function mergeContributions(
  allContributions: FileContribution[],
  options: BuildAggregateSummaryOptions = {},
): AggregateSummary {
  const topLimit = options.topLimit ?? 10;
  // A session counts entirely toward the date it started (see the range
  // field's comment on BuildAggregateSummaryOptions), so filtering happens
  // once here, before any of the merge below sees a contribution outside
  // the range.
  const range = options.range ?? ALL_TIME;
  const contributions = allContributions.filter((contribution) => isInRange(contribution.startEpochMs, range));
  let earliestStartMs: number | null = null;
  let latestStartMs: number | null = null;
  let totalEvents = 0;
  let totalKeyPresses = 0;
  let totalRepeats = 0;
  const merged = emptyMaps();
  const {
    keycodeCounts,
    wordCounts,
    edgeCounts,
    wordCountsNoStopWords,
    edgeCountsNoStopWords,
    programKeyPresses,
    programLastUsedMs,
  } = merged;
  const wordInstances: WordInstance[] = [];
  // Deliberately plain locals rather than FileContribution fields: adjacency
  // for the single-letter-filtered sequences is derived below from each
  // contribution's already-cached wordInstances, so no new field has to be
  // serialized and CACHE_VERSION does not move. See the note on
  // buildCachedAggregateSummary in aggregateCache.ts.
  const edgeCountsNoSingleLetters = new Map<string, number>();
  const edgeCountsNoStopWordsNoSingleLetters = new Map<string, number>();

  for (const contribution of contributions) {
    if (earliestStartMs === null || contribution.startEpochMs < earliestStartMs) {
      earliestStartMs = contribution.startEpochMs;
    }
    if (latestStartMs === null || contribution.startEpochMs > latestStartMs) {
      latestStartMs = contribution.startEpochMs;
    }
    totalEvents += contribution.totalEvents;
    totalKeyPresses += contribution.totalKeyPresses;
    totalRepeats += contribution.totalRepeats;
    // Every Map metric folds in one call, each using its registered strategy
    // (sum for counts, latest-wins for the last-used timestamp).
    mergeMaps(merged, contribution);
    // Counted per contribution, for the same reason edgeCounts is built
    // per file in computeFileContribution: adjacency across a session
    // boundary isn't real. Single-letter words are dropped from the sequence
    // *before* adjacency, matching how stop words are handled there — the
    // filtered-out word's neighbours link directly to each other.
    const noSingleLetters = contribution.wordInstances.filter((instance) => !isSingleLetterWord(instance.word));
    for (const [key, weight] of countAdjacentWordPairs(noSingleLetters)) {
      bump(edgeCountsNoSingleLetters, key, weight);
    }
    const contentNoSingleLetters = noSingleLetters.filter((instance) => !STOP_WORDS.has(instance.word));
    for (const [key, weight] of countAdjacentWordPairs(contentNoSingleLetters)) {
      bump(edgeCountsNoStopWordsNoSingleLetters, key, weight);
    }
    // Appended one at a time, not via push(...spread): spreading passes every
    // element as a function argument, which throws RangeError once the array
    // passes V8's argument limit (~125k). Both this and the per-program list
    // below are unbounded in the number of words the user has ever typed.
    for (const instance of contribution.wordInstances) {
      wordInstances.push(instance);
    }
  }

  // Derived from wordCounts/keycodeCounts (not from wordCountsNoStopWords,
  // which is built from a separately-filtered instance sequence for the
  // graph) so these totals always agree with the bars computed from the
  // same maps below.
  let totalWords = 0;
  let totalWordsNoStopWords = 0;
  let distinctWordsNoStopWords = 0;
  let totalWordsNoSingleLetters = 0;
  let distinctWordsNoSingleLetters = 0;
  let totalWordsNoStopWordsNoSingleLetters = 0;
  let distinctWordsNoStopWordsNoSingleLetters = 0;
  // The node counts for the two single-letter-filtered graphs. Unlike the edge
  // maps above these need no ordered sequence — how often a word was typed
  // doesn't depend on what came next — so they're just wordCounts, filtered.
  const wordCountsNoSingleLetters = new Map<string, number>();
  const wordCountsNoStopWordsNoSingleLetters = new Map<string, number>();
  for (const [word, count] of wordCounts) {
    totalWords += count;
    const isStopWord = STOP_WORDS.has(word);
    const isSingleLetter = isSingleLetterWord(word);
    if (!isStopWord) {
      totalWordsNoStopWords += count;
      distinctWordsNoStopWords += 1;
    }
    if (!isSingleLetter) {
      totalWordsNoSingleLetters += count;
      distinctWordsNoSingleLetters += 1;
      wordCountsNoSingleLetters.set(word, count);
      if (!isStopWord) {
        totalWordsNoStopWordsNoSingleLetters += count;
        distinctWordsNoStopWordsNoSingleLetters += 1;
        wordCountsNoStopWordsNoSingleLetters.set(word, count);
      }
    }
  }
  const spaceCount = keycodeCounts.get(SPACE_KEYCODE) ?? 0;

  // Ranked once over every eligible word, then sliced per view: the grouping
  // and per-word median cost is paid a single time, and scores stay on one
  // absolute scale across both views.
  const struggleRanking = rankStruggleWords(wordInstances);

  const wordsByProgram = new Map<string, string[]>();
  for (const instance of wordInstances) {
    const list = wordsByProgram.get(instance.process) ?? [];
    list.push(instance.word);
    wordsByProgram.set(instance.process, list);
  }

  // programKeyPresses/wordsByProgram/programLastUsedMs are all keyed on the
  // raw process name (e.g. "Chrome.exe" and "chrome.exe" are distinct keys)
  // — fold them together here by display name, case-insensitively, so they
  // show up as one program. The display label is taken from whichever raw
  // variant contributed the most key presses, so an incidental casing quirk
  // in one session doesn't override the spelling used everywhere else.
  interface FoldedProgram {
    label: string;
    labelKeyPresses: number;
    keyPresses: number;
    lastUsedMs: number;
    words: string[];
  }
  const folded = new Map<string, FoldedProgram>();
  for (const [process, keyPresses] of programKeyPresses) {
    const foldKey = programFoldKey(process);
    const entry = folded.get(foldKey) ?? {
      label: programDisplayName(process),
      labelKeyPresses: 0,
      keyPresses: 0,
      lastUsedMs: 0,
      words: [],
    };
    entry.keyPresses += keyPresses;
    if (keyPresses > entry.labelKeyPresses) {
      entry.labelKeyPresses = keyPresses;
      entry.label = programDisplayName(process);
    }
    entry.lastUsedMs = Math.max(entry.lastUsedMs, programLastUsedMs.get(process) ?? 0);
    for (const word of wordsByProgram.get(process) ?? []) {
      entry.words.push(word);
    }
    folded.set(foldKey, entry);
  }

  const byProgram: ProgramBreakdown[] = [...folded.values()]
    .map((entry) => ({
      process: entry.label,
      keyPresses: entry.keyPresses,
      words: entry.words.length,
      topWords: topWords(countWords(entry.words), topLimit),
      lastUsedMs: entry.lastUsedMs,
    }))
    .sort((a, b) => b.keyPresses - a.keyPresses);

  return {
    sessionCount: contributions.length,
    earliestStartMs,
    latestStartMs,
    totalEvents,
    totalKeyPresses,
    totalRepeats,
    totalWords,
    totalWordsNoStopWords,
    totalWordsNoSingleLetters,
    totalWordsNoStopWordsNoSingleLetters,
    totalKeyPressesNoSpace: totalKeyPresses - spaceCount,
    distinctWords: wordCounts.size,
    distinctWordsNoStopWords,
    distinctWordsNoSingleLetters,
    distinctWordsNoStopWordsNoSingleLetters,
    distinctKeys: keycodeCounts.size,
    distinctKeysNoSpace: keycodeCounts.size - (keycodeCounts.has(SPACE_KEYCODE) ? 1 : 0),
    topKeycodes: topNKeycodes(keycodeCounts, topLimit),
    topKeycodesNoSpace: topNKeycodes(keycodeCounts, topLimit, new Set([SPACE_KEYCODE])),
    topWords: topWords(wordCounts, topLimit),
    topWordsNoStopWords: topWords(wordCounts, topLimit, STOP_WORDS),
    topWordsNoSingleLetters: topWords(wordCounts, topLimit, SINGLE_LETTER_WORDS),
    topWordsNoStopWordsNoSingleLetters: topWords(wordCounts, topLimit, STOP_OR_SINGLE_LETTER_WORDS),
    struggleWords: struggleRanking.slice(0, DEFAULT_STRUGGLE_LIMIT),
    struggleWordsNoSingleLetters: struggleRanking
      .filter((entry) => !isSingleLetterWord(entry.word))
      .slice(0, DEFAULT_STRUGGLE_LIMIT),
    wordGraph: buildWordGraph(wordCounts, edgeCounts, options.wordGraph),
    wordGraphNoStopWords: buildWordGraph(wordCountsNoStopWords, edgeCountsNoStopWords, options.wordGraph),
    wordGraphNoSingleLetters: buildWordGraph(
      wordCountsNoSingleLetters,
      edgeCountsNoSingleLetters,
      options.wordGraph,
    ),
    wordGraphNoStopWordsNoSingleLetters: buildWordGraph(
      wordCountsNoStopWordsNoSingleLetters,
      edgeCountsNoStopWordsNoSingleLetters,
      options.wordGraph,
    ),
    byProgram,
  };
}

export function buildAggregateSummary(
  filePaths: string[],
  options: BuildAggregateSummaryOptions = {},
): AggregateSummary {
  return mergeContributions(filePaths.map(computeFileContribution), options);
}

export function formatAggregateSummary(summary: AggregateSummary): string {
  const lines: string[] = [];
  lines.push(`Sessions: ${summary.sessionCount}`);
  if (summary.earliestStartMs !== null && summary.latestStartMs !== null) {
    lines.push(
      `Date range: ${new Date(summary.earliestStartMs).toISOString()} to ${new Date(summary.latestStartMs).toISOString()}`,
    );
  }
  lines.push(`Total events: ${summary.totalEvents}`);
  lines.push(`Key presses: ${summary.totalKeyPresses} (+ ${summary.totalRepeats} OS repeats)`);
  if (summary.topKeycodes.length > 0) {
    lines.push('Top keys:');
    for (const { keycode, count } of summary.topKeycodes) {
      lines.push(`  ${keycodeName(keycode).padEnd(14)}${count}`);
    }
  }
  if (summary.topWords.length > 0) {
    lines.push('Most used words:');
    for (const { word, count } of summary.topWords) {
      lines.push(`  ${word.padEnd(14)}${count}`);
    }
  }
  if (summary.byProgram.length > 0) {
    lines.push('By program:');
    for (const { process: programName, keyPresses } of summary.byProgram) {
      lines.push(`  ${programName.padEnd(20)}${keyPresses}`);
    }
  }
  return lines.join('\n');
}
