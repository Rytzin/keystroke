import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readSessionFile } from './sessionReader';
import { keycodeName, SPACE_KEYCODE } from './keycodeNames';
import { extractWordInstances, countWords, topWords, type WordCount, type WordInstance } from './wordStats';
import { computeStruggleWords, type StruggleWord } from './struggleWords';
import { STOP_WORDS } from './stopWords';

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
  topKeycodes: Array<{ keycode: number; count: number }>;
  topKeycodesNoSpace: Array<{ keycode: number; count: number }>;
  topWords: WordCount[];
  topWordsNoStopWords: WordCount[];
  struggleWords: StruggleWord[];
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
}

export function buildAggregateSummary(
  filePaths: string[],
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
  const wordInstances: WordInstance[] = [];

  for (const filePath of filePaths) {
    const { startEpochMs, events } = readSessionFile(filePath);
    if (earliestStartMs === null || startEpochMs < earliestStartMs) {
      earliestStartMs = startEpochMs;
    }
    if (latestStartMs === null || startEpochMs > latestStartMs) {
      latestStartMs = startEpochMs;
    }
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
    }

    // A word (and a struggle-timing instance) can't span a session
    // boundary — a new file means a fresh app launch, which already
    // interrupts whatever was mid-word.
    const instances = extractWordInstances(events);
    wordInstances.push(...instances);
    for (const [word, count] of countWords(instances.map((instance) => instance.word))) {
      wordCounts.set(word, (wordCounts.get(word) ?? 0) + count);
    }
  }

  return {
    sessionCount: filePaths.length,
    earliestStartMs,
    latestStartMs,
    totalEvents,
    totalKeyPresses,
    totalRepeats,
    topKeycodes: topNKeycodes(keycodeCounts, topLimit),
    topKeycodesNoSpace: topNKeycodes(keycodeCounts, topLimit, new Set([SPACE_KEYCODE])),
    topWords: topWords(wordCounts, topLimit),
    topWordsNoStopWords: topWords(wordCounts, topLimit, STOP_WORDS),
    struggleWords: computeStruggleWords(wordInstances),
  };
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
  return lines.join('\n');
}
