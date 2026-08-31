import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  computeFileContribution,
  mergeContributions,
  listSessionFiles,
  type AggregateSummary,
  type BuildAggregateSummaryOptions,
  type FileContribution,
} from './aggregateViewer';
import type { WordInstance } from './wordStats';

// A FileContribution with its two Maps swapped for [key, value][] pairs, so
// it round-trips through JSON.stringify/parse.
export interface SerializedContribution {
  startEpochMs: number;
  totalEvents: number;
  totalKeyPresses: number;
  totalRepeats: number;
  keycodeCounts: Array<[number, number]>;
  wordCounts: Array<[string, number]>;
  edgeCounts: Array<[string, number]>;
  wordCountsNoStopWords: Array<[string, number]>;
  edgeCountsNoStopWords: Array<[string, number]>;
  wordInstances: WordInstance[];
  programKeyPresses: Array<[string, number]>;
  programLastUsedMs: Array<[string, number]>;
}

export interface CachedFileEntry {
  size: number;
  mtimeMs: number;
  contribution: SerializedContribution;
}

export interface CacheData {
  version: 3;
  files: Record<string, CachedFileEntry>;
}

function serializeContribution(contribution: FileContribution): SerializedContribution {
  return {
    startEpochMs: contribution.startEpochMs,
    totalEvents: contribution.totalEvents,
    totalKeyPresses: contribution.totalKeyPresses,
    totalRepeats: contribution.totalRepeats,
    keycodeCounts: [...contribution.keycodeCounts],
    wordCounts: [...contribution.wordCounts],
    edgeCounts: [...contribution.edgeCounts],
    wordCountsNoStopWords: [...contribution.wordCountsNoStopWords],
    edgeCountsNoStopWords: [...contribution.edgeCountsNoStopWords],
    wordInstances: contribution.wordInstances,
    programKeyPresses: [...contribution.programKeyPresses],
    programLastUsedMs: [...contribution.programLastUsedMs],
  };
}

function deserializeContribution(serialized: SerializedContribution): FileContribution {
  return {
    startEpochMs: serialized.startEpochMs,
    totalEvents: serialized.totalEvents,
    totalKeyPresses: serialized.totalKeyPresses,
    totalRepeats: serialized.totalRepeats,
    keycodeCounts: new Map(serialized.keycodeCounts),
    wordCounts: new Map(serialized.wordCounts),
    edgeCounts: new Map(serialized.edgeCounts),
    wordCountsNoStopWords: new Map(serialized.wordCountsNoStopWords),
    edgeCountsNoStopWords: new Map(serialized.edgeCountsNoStopWords),
    wordInstances: serialized.wordInstances,
    programKeyPresses: new Map(serialized.programKeyPresses),
    programLastUsedMs: new Map(serialized.programLastUsedMs),
  };
}

export function defaultCachePath(sessionsDir: string): string {
  return join(sessionsDir, '.aggregate-cache.json');
}

export function loadCacheFile(cachePath: string): CacheData {
  if (!existsSync(cachePath)) {
    return { version: 3, files: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
    if (parsed && parsed.version === 3 && typeof parsed.files === 'object') {
      return parsed as CacheData;
    }
    // A missing/older version (e.g. 1, from before per-program tracking
    // existed; or 2, from before per-program last-used timestamps existed)
    // is discarded rather than migrated — every file gets recomputed once
    // and the cache heals itself on the next build.
    return { version: 3, files: {} };
  } catch {
    return { version: 3, files: {} };
  }
}

export function saveCacheFile(cachePath: string, data: CacheData): void {
  writeFileSync(cachePath, JSON.stringify(data));
}

// Builds the same AggregateSummary as buildAggregateSummary, but reuses a
// disk-persisted per-file cache for every session file except the
// most-recently-modified one (by filename order — session filenames are
// sortable timestamps, so the last one is always the newest). That file is
// assumed to possibly still be growing (an active capture session appends
// to it roughly once a second) and is always freshly decoded, never cached.
// Every older file is a finished session that will never change again, so
// once its contribution is cached, it never needs to be re-decoded.
//
// This is why AggregateSummary fields that are computed inside
// mergeContributions (e.g. the totalWords/distinctWords family) never need a
// cache version bump when added: mergeContributions always runs fresh on
// every dashboard build, over whichever FileContributions came out of this
// function — cached or freshly decoded. Only a field that needs to live
// *inside* FileContribution/SerializedContribution requires a version bump.
export function buildCachedAggregateSummary(
  sessionsDir: string,
  options: BuildAggregateSummaryOptions = {},
): AggregateSummary {
  const files = listSessionFiles(sessionsDir);
  if (files.length === 0) {
    return mergeContributions([], options);
  }

  const cachePath = defaultCachePath(sessionsDir);
  const cache = loadCacheFile(cachePath);
  const hotFile = files[files.length - 1];
  const nextFiles: CacheData['files'] = {};
  let dirty = false;

  const contributions = files.map((filePath) => {
    const name = basename(filePath);
    const stat = statSync(filePath);

    if (filePath !== hotFile) {
      const cached = cache.files[name];
      if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
        nextFiles[name] = cached;
        return deserializeContribution(cached.contribution);
      }
    }

    const contribution = computeFileContribution(filePath);
    if (filePath !== hotFile) {
      nextFiles[name] = { size: stat.size, mtimeMs: stat.mtimeMs, contribution: serializeContribution(contribution) };
      dirty = true;
    }
    return contribution;
  });

  if (Object.keys(cache.files).length !== Object.keys(nextFiles).length) {
    dirty = true;
  }
  if (dirty) {
    saveCacheFile(cachePath, { version: 3, files: nextFiles });
  }

  return mergeContributions(contributions, options);
}
