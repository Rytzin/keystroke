import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ProgramPathStore,
  readProgramPaths,
  backfillRunningPrograms,
  listRunningPrograms,
  PROGRAM_PATHS_FILENAME,
} from '../src/programPaths';

function tempSessionsDir(): string {
  return mkdtempSync(join(tmpdir(), 'klog-paths-'));
}

test('record writes a newly seen program to disk', () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);

  store.record('Discord.exe', 'C:\\Users\\me\\AppData\\Local\\Discord\\Discord.exe');

  const saved = JSON.parse(readFileSync(join(dir, PROGRAM_PATHS_FILENAME), 'utf8'));
  assert.deepEqual(saved, { 'Discord.exe': 'C:\\Users\\me\\AppData\\Local\\Discord\\Discord.exe' });
});

test('record ignores a repeat of an already-known program without rewriting the file', () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);
  const file = join(dir, PROGRAM_PATHS_FILENAME);

  store.record('opera.exe', 'C:\\opera.exe');
  // Tamper with the file: a second record() of the same name must not rewrite
  // it, so the tampered content survives untouched.
  writeFileSync(file, '{"sentinel":"untouched"}');
  store.record('opera.exe', 'C:\\somewhere\\else\\opera.exe');

  assert.equal(readFileSync(file, 'utf8'), '{"sentinel":"untouched"}');
});

test('record keeps entries from a previous run', () => {
  const dir = tempSessionsDir();
  writeFileSync(join(dir, PROGRAM_PATHS_FILENAME), JSON.stringify({ 'explorer.exe': 'C:\\WINDOWS\\explorer.exe' }));

  new ProgramPathStore(dir).record('opera.exe', 'C:\\opera.exe');

  const saved = JSON.parse(readFileSync(join(dir, PROGRAM_PATHS_FILENAME), 'utf8'));
  assert.deepEqual(saved, { 'explorer.exe': 'C:\\WINDOWS\\explorer.exe', 'opera.exe': 'C:\\opera.exe' });
});

test('record ignores a program with no path, so a failed path read never poisons the map', () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);

  store.record('Unknown', undefined);

  assert.deepEqual(store.entries(), {});
});

test('a corrupt paths file loads as empty rather than throwing', () => {
  const dir = tempSessionsDir();
  writeFileSync(join(dir, PROGRAM_PATHS_FILENAME), 'not json at all {{{');

  const store = new ProgramPathStore(dir);

  assert.deepEqual(store.entries(), {});
  // and it recovers: the next record still writes
  store.record('opera.exe', 'C:\\opera.exe');
  assert.deepEqual(store.entries(), { 'opera.exe': 'C:\\opera.exe' });
});

test('a paths file holding non-string values drops just those entries', () => {
  const dir = tempSessionsDir();
  writeFileSync(join(dir, PROGRAM_PATHS_FILENAME), JSON.stringify({ 'a.exe': 'C:\\a.exe', 'b.exe': 42, 'c.exe': null }));

  assert.deepEqual(new ProgramPathStore(dir).entries(), { 'a.exe': 'C:\\a.exe' });
});

test('a failing write never throws out of record', () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);
  // Make the write impossible by turning the target path into a directory.
  mkdirSync(join(dir, PROGRAM_PATHS_FILENAME));

  assert.doesNotThrow(() => store.record('opera.exe', 'C:\\opera.exe'));

  rmSync(dir, { recursive: true, force: true });
});

test('readProgramPaths returns the map the store wrote, for the dashboard side', () => {
  const dir = tempSessionsDir();
  new ProgramPathStore(dir).record('opera.exe', 'C:\\opera.exe');

  assert.deepEqual(readProgramPaths(dir), { 'opera.exe': 'C:\\opera.exe' });
});

test('readProgramPaths returns an empty map when no file exists yet', () => {
  assert.deepEqual(readProgramPaths(tempSessionsDir()), {});
});

test('backfillRunningPrograms seeds paths for apps that are already running', async () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);

  await backfillRunningPrograms(store, async () => [
    { name: 'Discord', path: 'C:\\d\\Discord.exe' },
    { name: 'opera', path: 'C:\\o\\opera.exe' },
  ]);

  assert.deepEqual(store.entries(), {
    'Discord.exe': 'C:\\d\\Discord.exe',
    'opera.exe': 'C:\\o\\opera.exe',
  });
});

test('backfillRunningPrograms never overwrites a path the capture loop already recorded', async () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);
  store.record('opera.exe', 'C:\\real\\opera.exe');

  await backfillRunningPrograms(store, async () => [{ name: 'opera', path: 'C:\\stale\\opera.exe' }]);

  assert.deepEqual(store.entries(), { 'opera.exe': 'C:\\real\\opera.exe' });
});

test('backfillRunningPrograms tolerates a lister that throws, since it is best-effort', async () => {
  const store = new ProgramPathStore(tempSessionsDir());

  await backfillRunningPrograms(store, async () => {
    throw new Error('powershell missing');
  });
  assert.deepEqual(store.entries(), {});
});

test('listRunningPrograms returns nothing on a non-Windows platform', async () => {
  if (process.platform === 'win32') {
    return;
  }
  assert.deepEqual(await listRunningPrograms(), []);
});

test('recordMany persists a whole batch and reports how many were new', () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);

  const added = store.recordMany([
    ['a.exe', 'C:\\a.exe'],
    ['b.exe', 'C:\\b.exe'],
    ['c.exe', 'C:\\c.exe'],
  ]);

  assert.equal(added, 3);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, PROGRAM_PATHS_FILENAME), 'utf8')), {
    'a.exe': 'C:\\a.exe',
    'b.exe': 'C:\\b.exe',
    'c.exe': 'C:\\c.exe',
  });
});

test('recordMany skips already-known programs and writes nothing when the batch adds nothing new', () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);
  store.record('a.exe', 'C:\\real\\a.exe');
  const file = join(dir, PROGRAM_PATHS_FILENAME);
  writeFileSync(file, '{"sentinel":"untouched"}');

  store.recordMany([['a.exe', 'C:\\stale\\a.exe']]);

  // Nothing new in the batch, so the file must not be rewritten at all.
  assert.equal(readFileSync(file, 'utf8'), '{"sentinel":"untouched"}');
  assert.deepEqual(store.entries(), { 'a.exe': 'C:\\real\\a.exe' });
});

test('recordMany drops entries with no path', () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);

  const added = store.recordMany([
    ['a.exe', 'C:\\a.exe'],
    ['b.exe', ''],
  ]);

  assert.equal(added, 1);
  assert.deepEqual(store.entries(), { 'a.exe': 'C:\\a.exe' });
});

test('backfillRunningPrograms records the whole sweep as one batch', async () => {
  const dir = tempSessionsDir();
  const store = new ProgramPathStore(dir);

  await backfillRunningPrograms(store, async () => [
    { name: 'Discord', path: 'C:\\d\\Discord.exe' },
    { name: 'opera', path: 'C:\\o\\opera.exe' },
  ]);

  assert.deepEqual(JSON.parse(readFileSync(join(dir, PROGRAM_PATHS_FILENAME), 'utf8')), {
    'Discord.exe': 'C:\\d\\Discord.exe',
    'opera.exe': 'C:\\o\\opera.exe',
  });
});
