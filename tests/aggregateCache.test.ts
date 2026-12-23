import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildAggregateSummary, mergeContributions } from '../viewer/aggregateViewer';
import { computeFileContribution, MAP_METRICS } from '../viewer/fileContribution';
import { parseDateRange } from '../viewer/dateRange';
import { buildCachedAggregateSummary, loadCachedContributions, defaultCachePath, loadCacheFile, saveCacheFile, CACHE_VERSION, type SerializedContribution } from '../viewer/aggregateCache';
import { B, E, H, I, SPACE, Y, down, tempDir, writeSessionFile, writeTwoSessions } from './helpers';


// file1 ("hi ") always sorts before file2 ("bye ") by filename, so file2 is
// always the most-recently-modified ("hot") file in these tests.
function writeTwoFiles(dir: string): { file1: string; file2: string } {
  const file1 = writeSessionFile(dir, '20260101T000000.klog', 1000, [
    down(H, 0),
    down(I, 100),
    down(SPACE, 100),
  ]);
  const file2 = writeSessionFile(dir, '20260102T000000.klog', 2000, [
    down(B, 0),
    down(Y, 100),
    down(E, 100),
    down(SPACE, 100),
  ]);
  return { file1, file2 };
}

const bogusContribution: SerializedContribution = {
  startEpochMs: 1000,
  totalEvents: 1,
  totalKeyPresses: 1,
  totalRepeats: 0,
  keycodeCounts: [],
  wordCounts: [['bogus', 999]],
  wordInstances: [],
  programKeyPresses: [],
  programLastUsedMs: [],
};

test('buildCachedAggregateSummary matches buildAggregateSummary on a fresh, uncached directory', () => {
  const dir = tempDir();
  const { file1, file2 } = writeTwoFiles(dir);
  const expected = buildAggregateSummary([file1, file2]);
  const actual = buildCachedAggregateSummary(dir);
  assert.deepEqual(actual, expected);
});

test('buildCachedAggregateSummary persists a cache entry for every session file', () => {
  const dir = tempDir();
  writeTwoFiles(dir);
  buildCachedAggregateSummary(dir);

  const cachePath = defaultCachePath(dir);
  assert.ok(existsSync(cachePath), 'expected a cache file to be written');
  const cache = loadCacheFile(cachePath);
  // Every file is cacheable now: invalidation is by (size, mtimeMs), which
  // an append always trips, so the newest file no longer needs a blanket
  // "never cache this one" rule that made it re-decode on every page load.
  assert.deepEqual(Object.keys(cache.files).sort(), ['20260101T000000.klog', '20260102T000000.klog']);
});

test('buildCachedAggregateSummary reuses a cached contribution for an unchanged, non-hot file instead of recomputing it', () => {
  const dir = tempDir();
  const { file1 } = writeTwoFiles(dir);
  const stat = statSync(file1);
  saveCacheFile(defaultCachePath(dir), {
    version: CACHE_VERSION,
    files: {
      '20260101T000000.klog': { size: stat.size, mtimeMs: stat.mtimeMs, contribution: bogusContribution },
    },
  });

  const summary = buildCachedAggregateSummary(dir);
  assert.ok(
    summary.words.all.top.some((w) => w.word === 'bogus' && w.count === 999),
    'expected the planted bogus cache entry to be used instead of decoding the real file',
  );
  assert.equal(
    summary.words.all.top.some((w) => w.word === 'hi'),
    false,
    'the real word from file1 should not appear — its cached entry should have been used instead',
  );
});

test('buildCachedAggregateSummary computes correct totals/distinct counts from a cached FileContribution', () => {
  // AggregateSummary's totalWords/distinctWords/etc. fields are derived
  // entirely inside mergeContributions, from FileContributions that can
  // come from disk cache — so these totals must be correct regardless of
  // whether a given file's contribution was freshly decoded or reused from
  // a cache entry.
  const dir = tempDir();
  const { file1 } = writeTwoFiles(dir);
  const stat = statSync(file1);
  saveCacheFile(defaultCachePath(dir), {
    version: CACHE_VERSION,
    files: {
      '20260101T000000.klog': { size: stat.size, mtimeMs: stat.mtimeMs, contribution: bogusContribution },
    },
  });

  const summary = buildCachedAggregateSummary(dir);
  // file1's cached contribution: 1 key press, word "bogus" x999.
  // file2 (hot, freshly decoded): "bye" — B, Y, E, Space.
  assert.equal(summary.words.all.total, 999 + 1);
  assert.equal(summary.words.all.distinct, 2);
  assert.equal(summary.totalKeyPresses, 1 + 4);
});

test('buildCachedAggregateSummary serves the newest file from cache when its size and mtime are unchanged', () => {
  const dir = tempDir();
  const { file2 } = writeTwoFiles(dir);
  const stat = statSync(file2);
  saveCacheFile(defaultCachePath(dir), {
    version: CACHE_VERSION,
    files: {
      '20260102T000000.klog': { size: stat.size, mtimeMs: stat.mtimeMs, contribution: bogusContribution },
    },
  });

  const summary = buildCachedAggregateSummary(dir);
  // Previously the newest file was excluded from the cache unconditionally,
  // which meant re-decoding the largest file on every render even when
  // capture was stopped. A matching (size, mtimeMs) signature is now trusted
  // for it like any other file.
  assert.ok(
    summary.words.all.top.some((w) => w.word === 'bogus' && w.count === 999),
    'expected the planted cache entry to be used for the newest file',
  );
});

test('buildCachedAggregateSummary recomputes the newest file when it has grown since it was cached', () => {
  const dir = tempDir();
  const { file2 } = writeTwoFiles(dir);
  const stat = statSync(file2);
  // A stale signature — exactly what an appending capture session produces,
  // since every append changes the size.
  saveCacheFile(defaultCachePath(dir), {
    version: CACHE_VERSION,
    files: {
      '20260102T000000.klog': { size: stat.size - 1, mtimeMs: stat.mtimeMs, contribution: bogusContribution },
    },
  });

  const summary = buildCachedAggregateSummary(dir);
  assert.ok(
    summary.words.all.top.some((w) => w.word === 'bye'),
    'expected the grown file to be freshly decoded',
  );
  assert.equal(
    summary.words.all.top.some((w) => w.word === 'bogus'),
    false,
    'a stale-signature entry must never be served',
  );
});

test('buildCachedAggregateSummary detects a genuinely changed non-hot file and recomputes it', () => {
  const dir = tempDir();
  const { file1 } = writeTwoFiles(dir);
  const first = buildCachedAggregateSummary(dir);
  assert.ok(first.words.all.top.some((w) => w.word === 'hi'));

  // Rewrite file1 with different content — a new "app launch" producing a
  // new session file would never do this, but the size/mtime check should
  // still catch it and treat it as new data rather than trusting the
  // stale cache.
  writeSessionFile(dir, '20260101T000000.klog', 1000, [down(B, 0), down(Y, 100), down(E, 100), down(SPACE, 100)]);

  const second = buildCachedAggregateSummary(dir);
  assert.ok(second.words.all.top.some((w) => w.word === 'bye'));
  assert.equal(
    second.words.all.top.some((w) => w.word === 'hi'),
    false,
  );
});

test('loadCacheFile discards a cache file written under an older version instead of trusting its shape', () => {
  const dir = tempDir();
  const oldVersionPath = join(dir, 'old-version.json');
  writeFileSync(
    oldVersionPath,
    JSON.stringify({ version: 1, files: { 'some.klog': { size: 1, mtimeMs: 1, contribution: bogusContribution } } }),
  );
  assert.deepEqual(loadCacheFile(oldVersionPath), { version: CACHE_VERSION, files: {} });
});

test('buildCachedAggregateSummary recomputes from scratch when the on-disk cache predates the current version', () => {
  const dir = tempDir();
  const { file1 } = writeTwoFiles(dir);
  const stat = statSync(file1);
  writeFileSync(
    defaultCachePath(dir),
    JSON.stringify({
      version: 1,
      files: {
        '20260101T000000.klog': { size: stat.size, mtimeMs: stat.mtimeMs, contribution: bogusContribution },
      },
    }),
  );

  const summary = buildCachedAggregateSummary(dir);
  assert.ok(
    summary.words.all.top.some((w) => w.word === 'hi'),
    'expected the v1 cache entry to be ignored and file1 recomputed from its real contents',
  );
  assert.equal(
    summary.words.all.top.some((w) => w.word === 'bogus'),
    false,
    'a v1 cache entry must never be trusted, even with a matching size/mtime signature',
  );
});

test('loadCacheFile returns an empty cache for a missing or corrupt cache file, instead of throwing', () => {
  const dir = tempDir();
  const missingPath = join(dir, 'does-not-exist.json');
  assert.deepEqual(loadCacheFile(missingPath), { version: CACHE_VERSION, files: {} });

  const corruptPath = join(dir, 'corrupt.json');
  writeFileSync(corruptPath, 'not valid json {{{');
  assert.deepEqual(loadCacheFile(corruptPath), { version: CACHE_VERSION, files: {} });
});

test('buildCachedAggregateSummary still returns correct results when the cache file on disk is corrupt', () => {
  const dir = tempDir();
  const { file1, file2 } = writeTwoFiles(dir);
  writeFileSync(defaultCachePath(dir), 'not valid json {{{');

  const expected = buildAggregateSummary([file1, file2]);
  const actual = buildCachedAggregateSummary(dir);
  assert.deepEqual(actual, expected);
});

test('buildCachedAggregateSummary prunes cache entries for session files that no longer exist', () => {
  const dir = tempDir();
  const { file1 } = writeTwoFiles(dir);
  buildCachedAggregateSummary(dir);
  assert.deepEqual(
    Object.keys(loadCacheFile(defaultCachePath(dir)).files).sort(),
    ['20260101T000000.klog', '20260102T000000.klog'],
  );

  rmSync(file1);
  // file2 remains and is itself cacheable now; what matters is that the
  // entry for the deleted file1 is pruned rather than left behind forever.
  buildCachedAggregateSummary(dir);
  assert.deepEqual(Object.keys(loadCacheFile(defaultCachePath(dir)).files), ['20260102T000000.klog']);
});

test('buildCachedAggregateSummary preserves a program\'s last-used timestamp across a cache round-trip', () => {
  const dir = tempDir();
    const filePath = writeSessionFile(dir, '20260101T000000.klog', 1000, [
      { process: 'chrome.exe', title: 'Tab', deltaMs: 0 },
      down(H, 0),
      down(I, 100),
      down(SPACE, 100),
    ]);
  // A second, later-named file so the one above is never the "hot" file
  // and actually gets persisted to (and later read back from) the cache.
  writeSessionFile(dir, '20260102T000000.klog', 2000, [down(B, 0), down(Y, 100), down(E, 100), down(SPACE, 100)]);

  const first = buildCachedAggregateSummary(dir);
  const firstChrome = first.byProgram.find((p) => p.process === 'chrome');
  assert.ok(firstChrome, 'expected a "chrome" entry in the first build');
  assert.ok(firstChrome!.lastUsedMs > 0);

  // The second build reads file1's contribution back from the on-disk
  // JSON cache (round-tripping programLastUsedMs through serialize →
  // JSON.stringify → JSON.parse → deserialize) instead of decoding it.
  const second = buildCachedAggregateSummary(dir);
  const secondChrome = second.byProgram.find((p) => p.process === 'chrome');
  assert.equal(secondChrome?.lastUsedMs, firstChrome!.lastUsedMs);
});

// A cache with other maps in it than the code expects would be read wrong. If
// this fails because a map was added or removed, bump CACHE_VERSION too.
test('CACHE_VERSION goes with these cached maps', () => {
  assert.equal(CACHE_VERSION, 6);
  assert.deepEqual(Object.keys(MAP_METRICS), [
    'keycodeCounts',
    'wordCounts',
    'programKeyPresses',
    'programLastUsedMs',
  ]);
});

test('a date range filters the summary, but every file is still cached', () => {
  const dir = tempDir();
  writeTwoSessions(dir);
  const range = parseDateRange(new URLSearchParams('from=2026-01-01&to=2026-01-01'));

  assert.equal(buildCachedAggregateSummary(dir, { range }).sessionCount, 1);
  assert.equal(Object.keys(loadCacheFile(defaultCachePath(dir)).files).length, 2);
});

test('loadCachedContributions returns unfiltered per-file contributions that mergeContributions can merge directly', () => {
  const dir = tempDir();
  const { file1, file2 } = writeTwoFiles(dir);
  const expected = buildAggregateSummary([file1, file2]);

  const contributions = loadCachedContributions(dir);
  assert.equal(contributions.length, 2);
  assert.deepEqual(mergeContributions(contributions), expected);
});

test('loadCachedContributions lets a caller merge the same contributions twice under different range options, without a second disk read', () => {
  const dir = tempDir();
  writeTwoFiles(dir);
  const contributions = loadCachedContributions(dir);

  const allTime = mergeContributions(contributions);
  // Both fixture sessions carry a startEpochMs of 1000ms/2000ms (1970-01-01,
  // near-UTC midnight), so a range naming a later day excludes both.
  const range = parseDateRange(new URLSearchParams('from=1970-01-02&to=1970-01-02'));
  const filtered = mergeContributions(contributions, { range });

  assert.equal(allTime.sessionCount, 2);
  assert.equal(filtered.sessionCount, 0);
});

test('loadCachedContributions returns an empty array for a directory with no session files', () => {
  const dir = tempDir();
  assert.deepEqual(loadCachedContributions(dir), []);
});

test('buildCachedAggregateSummary still behaves identically now that it wraps loadCachedContributions + mergeContributions', () => {
  const dir = tempDir();
  const { file1, file2 } = writeTwoFiles(dir);
  const expected = buildAggregateSummary([file1, file2], { topLimit: 5 });
  const actual = buildCachedAggregateSummary(dir, { topLimit: 5 });
  assert.deepEqual(actual, expected);
});

test('buildCachedAggregateSummary skips an unreadable file, keeps the good data, and never caches the bad file', () => {
  const dir = tempDir();
  const { file1, file2 } = writeTwoFiles(dir);
  // Sorts between the two good files, so it's a cold (cacheable) file.
  const coldBad = join(dir, '20260101T120000.klog');
  writeFileSync(coldBad, Buffer.from('not a klog'));
  // Sorts last, so it's the hot file — e.g. capture just created it and
  // hasn't written the header yet.
  const hotBad = join(dir, '20260103T000000.klog');
  writeFileSync(hotBad, Buffer.alloc(0));

  const expected = buildAggregateSummary([file1, file2]);
  assert.equal(expected.sessionCount, 2);

  const actual = buildCachedAggregateSummary(dir);
  assert.deepEqual(actual, expected);
  assert.deepEqual(Object.keys(loadCacheFile(defaultCachePath(dir)).files).sort(), [
    '20260101T000000.klog',
    '20260102T000000.klog',
  ]);

  // Second build is served from the cache and skips the same files.
  assert.deepEqual(buildCachedAggregateSummary(dir), expected);
});

test('a cache that cannot be written costs nothing but time', () => {
  const dir = tempDir();
  writeTwoFiles(dir);
  // A directory in the cache file's place makes every write to it fail.
  mkdirSync(join(defaultCachePath(dir), 'in-the-way'), { recursive: true });
  assert.equal(buildCachedAggregateSummary(dir).sessionCount, 2);
  assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith('.tmp')), []);
});

test('a cache of the right version but the wrong shape is rebuilt', () => {
  const dir = tempDir();
  writeTwoFiles(dir);
  writeFileSync(defaultCachePath(dir), JSON.stringify({ version: CACHE_VERSION, files: null }));
  assert.equal(buildCachedAggregateSummary(dir).sessionCount, 2);
});

test('every field of a contribution survives being cached', () => {
  const dir = tempDir();
  const [filePath] = writeTwoSessions(dir);
  const fresh = computeFileContribution(filePath);
  assert.ok(fresh.wordInstances.length > 0 && fresh.programKeyPresses.size > 0);

  loadCachedContributions(dir);
  // The second call reads them back.
  assert.deepEqual(loadCachedContributions(dir)[0], fresh);
});
