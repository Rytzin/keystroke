import { ALL_TIME, type DateRange, isInRange } from './dateRange';
import { bump, computeFileContribution, emptyMaps, type FileContribution, mergeMaps } from './fileContribution';
import { keycodeName, SPACE_KEYCODE } from './keycodeNames';
import { programDisplayName, programFoldKey } from './programName';
import { DEFAULT_STRUGGLE_LIMIT, rankStruggleWords, type StruggleWord } from './struggleWords';
import { topNEntries } from './topN';
import { isInWordView, mapWordViews, type WordView } from './wordFilters';
import { buildHubGraph, countAdjacentWordPairs, type HubGraph, type HubGraphOptions } from './wordGraph';
import { topWords, type WordCount, type WordInstance } from './wordStats';

// `total` and `distinct` cover everything counted, `top` only the leaders. All
// three come from the same map, so a percentage shown beside a bar can never
// disagree with the bar.
export interface Ranking<Entry> {
  total: number;
  distinct: number;
  top: Entry[];
}

export interface KeycodeCount {
  keycode: number;
  count: number;
}

export type KeyView = 'all' | 'no-space';

// The Struggle chart only has the single-letter filter.
export type StruggleView = Extract<WordView, 'all' | 'no-singles'>;

export interface AggregateSummary {
  sessionCount: number;
  earliestStartMs: number | null;
  latestStartMs: number | null;
  totalEvents: number;
  totalKeyPresses: number;
  totalRepeats: number;
  keys: Record<KeyView, Ranking<KeycodeCount>>;
  words: Record<WordView, Ranking<WordCount>>;
  wordGraphs: Record<WordView, HubGraph>;
  struggleWords: Record<StruggleView, StruggleWord[]>;
  byProgram: ProgramBreakdown[];
}

export interface ProgramBreakdown {
  process: string;
  keyPresses: number;
  words: number;
  topWords: WordCount[];
  lastUsedMs: number;
}

export interface BuildAggregateSummaryOptions {
  topLimit?: number;
  // `false` leaves the graphs empty, for callers that don't show them.
  wordGraph?: HubGraphOptions | false;
  // A session counts entirely toward the time it started. Defaults to all time.
  range?: DateRange;
}

function sum(counts: ReadonlyMap<unknown, number>): number {
  let total = 0;
  for (const count of counts.values()) {
    total += count;
  }
  return total;
}

function rankKeys(counts: ReadonlyMap<number, number>, limit: number): Ranking<KeycodeCount> {
  return {
    total: sum(counts),
    distinct: counts.size,
    top: topNEntries(counts, limit).map(([keycode, count]) => ({ keycode, count })),
  };
}

// Words are dropped from the sequence before adjacency is counted, not from the
// result afterwards, so hiding stop words makes "fox the dog" link fox to dog.
// Counted per session, since the last word of one was not typed beside the
// first word of the next.
function countEdges(contributions: FileContribution[], view: WordView): Map<string, number> {
  const edgeCounts = new Map<string, number>();
  for (const { wordInstances } of contributions) {
    const shown = wordInstances.filter((instance) => isInWordView(instance.word, view));
    for (const [pair, weight] of countAdjacentWordPairs(shown)) {
      bump(edgeCounts, pair, weight);
    }
  }
  return edgeCounts;
}

// "Chrome.exe" and "chrome.exe" are one program. It is labelled with whichever
// spelling has the most key presses, so one odd session can't rename it.
function summarizePrograms(
  programKeyPresses: ReadonlyMap<string, number>,
  programLastUsedMs: ReadonlyMap<string, number>,
  wordInstances: WordInstance[],
  topLimit: number,
): ProgramBreakdown[] {
  const wordCounts = new Map<string, Map<string, number>>();
  for (const { process, word } of wordInstances) {
    const key = programFoldKey(process);
    let counts = wordCounts.get(key);
    if (counts === undefined) {
      counts = new Map();
      wordCounts.set(key, counts);
    }
    bump(counts, word);
  }

  const programs = new Map<string, ProgramBreakdown>();
  // Most used spelling first, so the first one seen supplies the label.
  for (const [process, keyPresses] of topNEntries(programKeyPresses, Infinity)) {
    const key = programFoldKey(process);
    const lastUsedMs = programLastUsedMs.get(process) ?? 0;
    const program = programs.get(key);
    if (program !== undefined) {
      program.keyPresses += keyPresses;
      program.lastUsedMs = Math.max(program.lastUsedMs, lastUsedMs);
      continue;
    }
    const counts = wordCounts.get(key) ?? new Map<string, number>();
    programs.set(key, {
      process: programDisplayName(process),
      keyPresses,
      words: sum(counts),
      topWords: topWords(counts, topLimit),
      lastUsedMs,
    });
  }
  return [...programs.values()].sort((a, b) => b.keyPresses - a.keyPresses);
}

export function mergeContributions(
  allContributions: FileContribution[],
  options: BuildAggregateSummaryOptions = {},
): AggregateSummary {
  const topLimit = options.topLimit ?? 10;
  const range = options.range ?? ALL_TIME;
  const graphOptions = options.wordGraph ?? {};
  const contributions = allContributions.filter((contribution) => isInRange(contribution.startEpochMs, range));

  let earliestStartMs: number | null = null;
  let latestStartMs: number | null = null;
  let totalEvents = 0;
  let totalKeyPresses = 0;
  let totalRepeats = 0;
  const merged = emptyMaps();
  for (const contribution of contributions) {
    const { startEpochMs } = contribution;
    earliestStartMs = Math.min(earliestStartMs ?? startEpochMs, startEpochMs);
    latestStartMs = Math.max(latestStartMs ?? startEpochMs, startEpochMs);
    totalEvents += contribution.totalEvents;
    totalKeyPresses += contribution.totalKeyPresses;
    totalRepeats += contribution.totalRepeats;
    mergeMaps(merged, contribution);
  }
  const wordInstances = contributions.flatMap((contribution) => contribution.wordInstances);

  const keycodeCountsNoSpace = new Map(merged.keycodeCounts);
  keycodeCountsNoSpace.delete(SPACE_KEYCODE);

  const wordCountsByView = mapWordViews(
    (view) => new Map([...merged.wordCounts].filter(([word]) => isInWordView(word, view))),
  );

  // Ranked once and then filtered, because scores are relative to the hardest
  // word: ranking each view by itself would change every score with the filter.
  const struggleRanking = rankStruggleWords(wordInstances);
  const struggleTop = (view: StruggleView): StruggleWord[] =>
    struggleRanking.filter(({ word }) => isInWordView(word, view)).slice(0, DEFAULT_STRUGGLE_LIMIT);

  return {
    sessionCount: contributions.length,
    earliestStartMs,
    latestStartMs,
    totalEvents,
    totalKeyPresses,
    totalRepeats,
    keys: {
      all: rankKeys(merged.keycodeCounts, topLimit),
      'no-space': rankKeys(keycodeCountsNoSpace, topLimit),
    },
    words: mapWordViews((view) => {
      const counts = wordCountsByView[view];
      return { total: sum(counts), distinct: counts.size, top: topWords(counts, topLimit) };
    }),
    wordGraphs: mapWordViews((view) =>
      graphOptions === false
        ? { hubs: [], links: [] }
        : buildHubGraph(wordCountsByView[view], countEdges(contributions, view), graphOptions),
    ),
    struggleWords: { all: struggleTop('all'), 'no-singles': struggleTop('no-singles') },
    byProgram: summarizePrograms(merged.programKeyPresses, merged.programLastUsedMs, wordInstances, topLimit),
  };
}

export function buildAggregateSummary(
  filePaths: string[],
  options: BuildAggregateSummaryOptions = {},
): AggregateSummary {
  return mergeContributions(filePaths.map(computeFileContribution), options);
}

export function formatAggregateSummary(summary: AggregateSummary): string {
  const lines = [`Sessions: ${summary.sessionCount}`];
  function addTable(title: string, width: number, rows: Array<[string, number]>): void {
    if (rows.length > 0) {
      lines.push(title, ...rows.map(([name, count]) => `  ${name.padEnd(width)} ${count}`));
    }
  }

  if (summary.earliestStartMs !== null && summary.latestStartMs !== null) {
    const [from, to] = [summary.earliestStartMs, summary.latestStartMs].map((ms) => new Date(ms).toISOString());
    lines.push(`Date range: ${from} to ${to}`);
  }
  lines.push(`Total events: ${summary.totalEvents}`);
  lines.push(`Key presses: ${summary.totalKeyPresses} (+ ${summary.totalRepeats} OS repeats)`);
  addTable(
    'Top keys:',
    13,
    summary.keys.all.top.map(({ keycode, count }) => [keycodeName(keycode), count]),
  );
  addTable(
    'Most used words:',
    13,
    summary.words.all.top.map(({ word, count }) => [word, count]),
  );
  // Wide enough for any name, so a long one doesn't run into its number.
  const programWidth = Math.max(19, ...summary.byProgram.map(({ process }) => process.length));
  addTable(
    'By program:',
    programWidth,
    summary.byProgram.map(({ process, keyPresses }) => [process, keyPresses]),
  );
  return lines.join('\n');
}
