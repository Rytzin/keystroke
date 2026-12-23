import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { mergeContributions, type AggregateSummary, type BuildAggregateSummaryOptions } from './aggregateViewer';
import { computeFileContribution, MAP_FIELD_NAMES, type FileContribution } from './fileContribution';
import { listSessionFiles } from './sessionFiles';

// FileContribution as JSON can hold it: every Map becomes a list of pairs.
// Derived from it, so the two can't drift apart.
export type SerializedContribution = {
  [K in keyof FileContribution]: FileContribution[K] extends Map<infer MK, infer MV>
    ? Array<[MK, MV]>
    : FileContribution[K];
};

export interface CachedFileEntry {
  size: number;
  mtimeMs: number;
  contribution: SerializedContribution;
}

// Bump whenever a FileContribution comes out differently for the same file,
// whether its shape or its contents changed. An older cache is thrown away and
// rebuilt, never migrated. What mergeContributions derives is never cached, so
// changing that needs no bump.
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
  for (const field of MAP_FIELD_NAMES) {
    serialized[field] = [...contribution[field]];
  }
  return serialized as unknown as SerializedContribution;
}

function deserializeContribution(serialized: SerializedContribution): FileContribution {
  const contribution: Record<string, unknown> = { ...serialized };
  for (const field of MAP_FIELD_NAMES) {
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

// Every session's contribution, decoding only the files that changed since the
// last time. A finished recording never changes, so it is decoded once.
//
// The size is read before the contents on purpose. If the file grows in
// between, the entry is stored under the smaller size and simply recomputed
// next time, so a stale one can't be served.
export function loadCachedContributions(sessionsDir: string): FileContribution[] {
  const files = listSessionFiles(sessionsDir);
  if (files.length === 0) {
    return [];
  }

  const cachePath = defaultCachePath(sessionsDir);
  const cache = loadCacheFile(cachePath);
  const nextFiles: CacheData['files'] = {};
  let dirty = false;

  // One unreadable file must not hide all the others.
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

export function buildCachedAggregateSummary(
  sessionsDir: string,
  options: BuildAggregateSummaryOptions = {},
): AggregateSummary {
  return mergeContributions(loadCachedContributions(sessionsDir), options);
}
