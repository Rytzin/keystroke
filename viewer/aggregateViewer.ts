import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readSessionFile } from './sessionReader';
import { keycodeName, SPACE_KEYCODE } from './keycodeNames';
import { extractWordInstances, countWords, topWords, type WordCount, type WordInstance } from './wordStats';
import { computeStruggleWords, type StruggleWord } from './struggleWords';
import { countAdjacentWordPairs, buildWordGraph, type WordGraph, type WordGraphOptions } from './wordGraph';
import { STOP_WORDS } from './stopWords';
import { programDisplayName, programFoldKey } from './programName';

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
  totalKeyPressesNoSpace: number;
  distinctWords: number;
  distinctWordsNoStopWords: number;
  distinctKeys: number;
  distinctKeysNoSpace: number;
  topKeycodes: Array<{ keycode: number; count: number }>;
  topKeycodesNoSpace: Array<{ keycode: number; count: number }>;
  topWords: WordCount[];
  topWordsNoStopWords: WordCount[];
  struggleWords: StruggleWord[];
  wordGraph: WordGraph;
  wordGraphNoStopWords: WordGraph;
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
  exclude: Set<number> = new Set(),
): Array<{ keycode: number; count: number }> {
  return [...counts.entries()]
    .filter(([keycode]) => !exclude.has(keycode))
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([keycode, count]) => ({ keycode, count }));
}

export interface BuildAggregateSummaryOptions {
  topLimit?: number;
  wordGraph?: WordGraphOptions;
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

export function computeFileContribution(filePath: string): FileContribution {
  const { startEpochMs, events } = readSessionFile(filePath);
  let totalEvents = 0;
  let totalKeyPresses = 0;
  let totalRepeats = 0;
  const keycodeCounts = new Map<number, number>();
  const wordCounts = new Map<string, number>();
  const edgeCounts = new Map<string, number>();
  const wordCountsNoStopWords = new Map<string, number>();
  const edgeCountsNoStopWords = new Map<string, number>();
  const programKeyPresses = new Map<string, number>();
  const programLastUsedMs = new Map<string, number>();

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
    keycodeCounts.set(event.keycode, (keycodeCounts.get(event.keycode) ?? 0) + 1);
    programKeyPresses.set(event.context.process, (programKeyPresses.get(event.context.process) ?? 0) + 1);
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
    wordCounts.set(word, (wordCounts.get(word) ?? 0) + count);
  }
  // Co-occurrence edges are counted per-file too — same reasoning as the
  // comment above: adjacency across a session boundary isn't real.
  for (const [key, weight] of countAdjacentWordPairs(instances)) {
    edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + weight);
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
    wordCountsNoStopWords.set(word, (wordCountsNoStopWords.get(word) ?? 0) + count);
  }
  for (const [key, weight] of countAdjacentWordPairs(contentInstances)) {
    edgeCountsNoStopWords.set(key, (edgeCountsNoStopWords.get(key) ?? 0) + weight);
  }

  return {
    startEpochMs,
    totalEvents,
    totalKeyPresses,
    totalRepeats,
    keycodeCounts,
    wordCounts,
    edgeCounts,
    wordCountsNoStopWords,
    edgeCountsNoStopWords,
    wordInstances: instances,
    programKeyPresses,
    programLastUsedMs,
  };
}

function addCounts<K>(target: Map<K, number>, source: Map<K, number>): void {
  for (const [key, count] of source) {
    target.set(key, (target.get(key) ?? 0) + count);
  }
}

export function mergeContributions(
  contributions: FileContribution[],
  options: BuildAggregateSummaryOptions = {},
): AggregateSummary {
  const topLimit = options.topLimit ?? 10;
  let earliestStartMs: number | null = null;
  let latestStartMs: number | null = null;
  let totalEvents = 0;
  let totalKeyPresses = 0;
  let totalRepeats = 0;
  const keycodeCounts = new Map<number, number>();
  const wordCounts = new Map<string, number>();
  const edgeCounts = new Map<string, number>();
  const wordCountsNoStopWords = new Map<string, number>();
  const edgeCountsNoStopWords = new Map<string, number>();
  const wordInstances: WordInstance[] = [];
  const programKeyPresses = new Map<string, number>();
  const programLastUsedMs = new Map<string, number>();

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
    addCounts(keycodeCounts, contribution.keycodeCounts);
    addCounts(wordCounts, contribution.wordCounts);
    addCounts(edgeCounts, contribution.edgeCounts);
    addCounts(wordCountsNoStopWords, contribution.wordCountsNoStopWords);
    addCounts(edgeCountsNoStopWords, contribution.edgeCountsNoStopWords);
    wordInstances.push(...contribution.wordInstances);
    addCounts(programKeyPresses, contribution.programKeyPresses);
    for (const [process, lastUsedMs] of contribution.programLastUsedMs) {
      programLastUsedMs.set(process, Math.max(programLastUsedMs.get(process) ?? 0, lastUsedMs));
    }
  }

  // Derived from wordCounts/keycodeCounts (not from wordCountsNoStopWords,
  // which is built from a separately-filtered instance sequence for the
  // graph) so these totals always agree with the bars computed from the
  // same maps below.
  let totalWords = 0;
  let totalWordsNoStopWords = 0;
  let distinctWordsNoStopWords = 0;
  for (const [word, count] of wordCounts) {
    totalWords += count;
    if (!STOP_WORDS.has(word)) {
      totalWordsNoStopWords += count;
      distinctWordsNoStopWords += 1;
    }
  }
  const spaceCount = keycodeCounts.get(SPACE_KEYCODE) ?? 0;

  const wordsByProgram = new Map<string, string[]>();
  for (const instance of wordInstances) {
    const list = wordsByProgram.get(instance.context.process) ?? [];
    list.push(instance.word);
    wordsByProgram.set(instance.context.process, list);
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
    entry.words.push(...(wordsByProgram.get(process) ?? []));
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
    totalKeyPressesNoSpace: totalKeyPresses - spaceCount,
    distinctWords: wordCounts.size,
    distinctWordsNoStopWords,
    distinctKeys: keycodeCounts.size,
    distinctKeysNoSpace: keycodeCounts.size - (keycodeCounts.has(SPACE_KEYCODE) ? 1 : 0),
    topKeycodes: topNKeycodes(keycodeCounts, topLimit),
    topKeycodesNoSpace: topNKeycodes(keycodeCounts, topLimit, new Set([SPACE_KEYCODE])),
    topWords: topWords(wordCounts, topLimit),
    topWordsNoStopWords: topWords(wordCounts, topLimit, STOP_WORDS),
    struggleWords: computeStruggleWords(wordInstances),
    wordGraph: buildWordGraph(wordCounts, edgeCounts, options.wordGraph),
    wordGraphNoStopWords: buildWordGraph(wordCountsNoStopWords, edgeCountsNoStopWords, options.wordGraph),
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
