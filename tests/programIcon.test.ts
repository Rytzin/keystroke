import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ProgramPathStore } from '../src/programPaths';
import {
  extractIconsWithPowerShell,
  type IconExtractor,
  iconCacheDir,
  iconCacheKey,
  resetPowerShellProbe,
  resolvePowerShellCommand,
  resolveProgramIcons,
} from '../viewer/programIcon';
import { PNG, tempDir } from './helpers';

function neverCalled(): IconExtractor {
  return () => {
    throw new Error('extractor should not have been called');
  };
}

test('iconCacheKey strips path separators and traversal out of a program name', () => {
  assert.equal(iconCacheKey('Discord.exe'), 'Discord.exe');
  assert.equal(iconCacheKey('../../etc/passwd'), '.._.._etc_passwd');
  assert.equal(iconCacheKey('C:\\evil\\x.exe'), 'C__evil_x.exe');
  assert.equal(iconCacheKey('sp ace & sym*bols'), 'sp_ace___sym_bols');
});

test('an icon already on disk is returned without invoking the extractor', () => {
  const dir = tempDir();
  mkdirSync(iconCacheDir(dir));
  writeFileSync(join(iconCacheDir(dir), 'opera.png'), PNG);

  const icons = resolveProgramIcons(dir, ['opera'], neverCalled());

  assert.equal(icons.get('opera'), `data:image/png;base64,${PNG.toString('base64')}`);
});

test('a program marked as having no icon is never retried', () => {
  const dir = tempDir();
  mkdirSync(iconCacheDir(dir));
  writeFileSync(join(iconCacheDir(dir), 'ghost.none'), '');
  new ProgramPathStore(dir).record('ghost.exe', 'C:\\gone\\ghost.exe');

  const icons = resolveProgramIcons(dir, ['ghost'], neverCalled());

  assert.equal(icons.has('ghost'), false);
});

test('a freshly extracted icon is returned and cached to disk for next time', () => {
  const dir = tempDir();
  new ProgramPathStore(dir).record('opera.exe', 'C:\\opera\\opera.exe');

  const first = resolveProgramIcons(dir, ['opera'], () => new Map([['opera', PNG]]));
  assert.equal(first.get('opera'), `data:image/png;base64,${PNG.toString('base64')}`);

  // Second call must be served from disk, with no extraction at all.
  const second = resolveProgramIcons(dir, ['opera'], neverCalled());
  assert.equal(second.get('opera'), first.get('opera'));
});

test('the extractor is asked only for programs that are actually missing', () => {
  const dir = tempDir();
  mkdirSync(iconCacheDir(dir));
  writeFileSync(join(iconCacheDir(dir), 'opera.png'), PNG);
  const store = new ProgramPathStore(dir);
  store.record('opera.exe', 'C:\\opera\\opera.exe');
  store.record('Discord.exe', 'C:\\d\\Discord.exe');

  let asked: string[] = [];
  resolveProgramIcons(dir, ['opera', 'discord'], (paths) => {
    asked = [...paths.keys()];
    return new Map([['discord', PNG]]);
  });

  assert.deepEqual(asked, ['discord']);
});

test('a program the extractor could not produce an icon for is marked, not retried', () => {
  const dir = tempDir();
  new ProgramPathStore(dir).record('ghost.exe', 'C:\\gone\\ghost.exe');

  const icons = resolveProgramIcons(dir, ['ghost'], () => new Map());

  assert.equal(icons.has('ghost'), false);
  assert.ok(existsSync(join(iconCacheDir(dir), 'ghost.none')));
  // The marker makes the next render skip it entirely.
  assert.doesNotThrow(() => resolveProgramIcons(dir, ['ghost'], neverCalled()));
});

test('a program with no known path yet is skipped without a permanent marker', () => {
  const dir = tempDir();

  // No path recorded — the user simply hasn't switched to this app since the
  // path store was added. Marking it .none would make the icon never appear.
  const icons = resolveProgramIcons(dir, ['discord'], neverCalled());

  assert.equal(icons.has('discord'), false);
  const cached = existsSync(iconCacheDir(dir)) ? readdirSync(iconCacheDir(dir)) : [];
  assert.deepEqual(cached, []);
});

test('an extractor that throws degrades to no icons instead of taking the page down', () => {
  const dir = tempDir();
  new ProgramPathStore(dir).record('opera.exe', 'C:\\opera\\opera.exe');

  const icons = resolveProgramIcons(dir, ['opera'], () => {
    throw new Error('powershell exploded');
  });

  assert.equal(icons.size, 0);
});

test('extractIconsWithPowerShell reports a machine with no PowerShell as an unavailable batch', () => {
  // Must throw rather than return empty: an empty result makes resolveProgramIcons
  // write a permanent .none marker for every program, which would hide icons for
  // good on a sessions directory later opened somewhere extraction does work.
  assert.throws(() => extractIconsWithPowerShell(new Map([['opera.exe', 'C:\\opera.exe']]), null), /needs PowerShell/);
});

test('an empty batch is not an extraction attempt, even with no PowerShell', () => {
  assert.equal(extractIconsWithPowerShell(new Map(), null).size, 0);
});

test('resolvePowerShellCommand caches its probe instead of spawning per render', () => {
  resetPowerShellProbe();
  const first = resolvePowerShellCommand();
  const second = resolvePowerShellCommand();

  assert.equal(first, second);
  // Either a usable command or an explicit "not here" — never undefined.
  assert.ok(first === null || first === 'powershell.exe');
});

test('extraction availability follows PowerShell, not the platform name', () => {
  resetPowerShellProbe();
  const command = resolvePowerShellCommand();

  if (process.platform === 'win32') {
    assert.equal(command, 'powershell.exe', 'Windows must always resolve a command');
    return;
  }
  // Elsewhere (WSL included) it depends on whether powershell.exe is reachable.
  // The point of the change is that "not win32" alone no longer means "no icons":
  // when a command IS found, a batch must be attempted rather than refused.
  if (command !== null) {
    assert.doesNotThrow(() => extractIconsWithPowerShell(new Map([['nope.exe', 'C:\\nope.exe']]), command));
  }
});

test('a failed extraction marks no program as icon-less, so a later render tries again', () => {
  const dir = tempDir();
  const store = new ProgramPathStore(dir);
  store.record('opera.exe', 'C:\\opera\\opera.exe');
  store.record('code.exe', 'C:\\code\\code.exe');

  const icons = resolveProgramIcons(dir, ['opera', 'code'], () => {
    throw new Error('Icon extraction batch failed');
  });

  assert.equal(icons.size, 0);
  const cached = existsSync(iconCacheDir(dir)) ? readdirSync(iconCacheDir(dir)) : [];
  assert.deepEqual(cached, [], 'a later render must be able to retry');
});
