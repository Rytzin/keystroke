import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import {
  computeFileContribution,
  mergeContributions,
  listSessionFiles,
  type AggregateSummary,
  MAP_METRICS,
  type BuildAggregateSummaryOptions,
  type FileContribution,
  type MapFieldName,
} from './aggregateViewer';

// The serialized twin of FileContribution: every Map becomes a [key, value][]
// pair list so it round-trips through JSON.stringify/parse, and every other
// field is carried through unchanged.
//
// Derived from FileContribution rather than declared alongside it, so adding a
// field to the contribution automatically adds it here — the two can no longer
// drift, which they previously could in either direction (a field added to only
// one of the two hand-written mirrors below type-checked fine and produced
// `undefined` at runtime).
export type SerializedContribution = {
  [K in keyof FileContribution]: FileContribution[K] extends Map<infer MK, infer MV>
    ? Array<[MK, MV]>
    : FileContribution[K];
};

// Serialization is driven by aggregateViewer's MAP_METRICS registry — the same
// table mergeContributions folds with — so a new metric is picked up here with
// no edit at all, and the two can never disagree about which fields are Maps.
const MAP_FIELDS = Object.keys(MAP_METRICS) as MapFieldName[];

export interface CachedFileEntry {
  size: number;
  mtimeMs: number;
  contribution: SerializedContribution;
}

// Bumped whenever the shape of a *cached* FileContribution changes. Fields
// derived inside mergeContributions never need a bump — see the note on
// buildCachedAggregateSummary below.
//
// 4: WordInstance carries a bare `process` instead of a full WindowContext, so
//    window titles are no longer persisted into the cache.
// 5: words are no longer cut at window records or counted after a long gap,
//    and WordInstance carries `held`.
// 6: words also end at punctuation, and keep apostrophes and mid-word capitals.
export const CACHE_VERSION = 6;

export interface CacheData {
  version: number;
  files: Record<string, CachedFileEntry>;
}

function emptyCache(): CacheData {
  return { version: CACHE_VERSION, files: {} };
}

function serializeContribution(contribution: FileContribution): SerializedContribution {
  const serialized: Record<string, unknown> = { ...contribution };
  for (const field of MAP_FIELDS) {
    serialized[field] = [...contribution[field]];
  }
  return serialized as unknown as SerializedContribution;
}

function deserializeContribution(serialized: SerializedContribution): FileContribution {
  const contribution: Record<string, unknown> = { ...serialized };
  for (const field of MAP_FIELDS) {
    contribution[field] = new Map(serialized[field] as ReadonlyArray<readonly [unknown, unknown]>);
  }
  return contribution as unknown as FileContribution;
}

export function defaultCachePath(sessionsDir: string): string {
  return join(sessionsDir, '.aggregate-cache.json');
}

export function loadCacheFile(cachePath: string): CacheData {
  if (!existsSync(cachePath)) {
    return emptyCache();
  }
  try {
    const parsed = JSON.parse(readFileSync(cachePath, 'utf8'));
    if (parsed && parsed.version === CACHE_VERSION && parsed.files && typeof parsed.files === 'object') {
      return parsed as CacheData;
    }
    // A missing/older version (1, from before per-program tracking existed;
    // 2, from before per-program last-used timestamps; 3, from before window
    // titles were dropped from word instances) is discarded rather than
    // migrated — every file gets recomputed once and the cache heals itself on
    // the next build.
    return emptyCache();
  } catch {
    return emptyCache();
  }
}

// The cache only saves time, so failing to write it (a full disk, a read-only
// folder) must not cost the user the page. Written to a temporary file first,
// so a crash halfway or a second viewer never sees half a cache.
export function saveCacheFile(cachePath: string, data: CacheData): void {
  const tempPath = `${cachePath}.${process.pid}.tmp`;
  try {
    writeFileSync(tempPath, JSON.stringify(data));
    renameSync(tempPath, cachePath);
  } catch (err) {
    console.warn('Could not save the aggregate cache:', err);
    rmSync(tempPath, { force: true });
  }
}

// Loads every session file's contribution, reusing a disk-persisted per-file
// entry keyed on the file's (size, mtimeMs). Any append changes the size, so
// an actively-growing capture file invalidates itself; a finished session
// never changes again and so is decoded exactly once ever. Returned
// contributions are unfiltered — callers merge them (possibly more than once,
// with different range options) via mergeContributions.
//
// Note the stat-then-read ordering below is deliberate. If the file grows
// between the two, the entry is stored under the *smaller* pre-read size, so
// the next build sees a mismatch and recomputes — the stale entry can never be
// served. The failure direction is a wasted cache write, never wrong data.
export function loadCachedContributions(sessionsDir: string): FileContribution[] {
  const files = listSessionFiles(sessionsDir);
  if (files.length === 0) {
    return [];
  }

  const cachePath = defaultCachePath(sessionsDir);
  const cache = loadCacheFile(cachePath);
  const nextFiles: CacheData['files'] = {};
  let dirty = false;

  // flatMap, not map: one unreadable file must not blank the whole dashboard.
  // readSessionFile only converts RangeError into graceful truncation, so a
  // zero-length or non-.klog file throws from decodeHeader ('bad magic bytes'),
  // and a file deleted between readdirSync and statSync throws ENOENT — both of
  // which used to propagate all the way to the server's 500 handler. Skipping
  // the bad file keeps the other N-1 readable sessions on the page; note this
  // makes sessionCount the number of *readable* sessions, which is the honest
  // number.
  const contributions = files.flatMap((filePath) => {
    const name = basename(filePath);
    try {
      const stat = statSync(filePath);

      const cached = cache.files[name];
      if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
        nextFiles[name] = cached;
        return [deserializeContribution(cached.contribution)];
      }

      const contribution = computeFileContribution(filePath);
      nextFiles[name] = { size: stat.size, mtimeMs: stat.mtimeMs, contribution: serializeContribution(contribution) };
      dirty = true;
      return [contribution];
    } catch (err) {
      console.warn(`Skipping unreadable session file ${name}:`, err);
      return [];
    }
  });

  if (Object.keys(cache.files).length !== Object.keys(nextFiles).length) {
    dirty = true;
  }
  if (dirty) {
    saveCacheFile(cachePath, { version: CACHE_VERSION, files: nextFiles });
  }

  return contributions;
}

// Builds the same AggregateSummary as buildAggregateSummary, but reuses
// loadCachedContributions's disk-persisted per-file contributions instead of
// decoding every session file on every render.
//
// This is why AggregateSummary fields that are computed inside
// mergeContributions (e.g. the totalWords/distinctWords family) never need a
// cache version bump when added: mergeContributions always runs fresh on
// every dashboard build, over whichever FileContributions came out of
// loadCachedContributions — cached or freshly decoded. Only a field that needs
// to live *inside* FileContribution/SerializedContribution requires a version
// bump.
export function buildCachedAggregateSummary(
  sessionsDir: string,
  options: BuildAggregateSummaryOptions = {},
): AggregateSummary {
  return mergeContributions(loadCachedContributions(sessionsDir), options);
}
