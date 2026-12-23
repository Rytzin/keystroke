import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withBundledIcons } from '../viewer/bundledIcons';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function decode(dataUri: string | undefined): Buffer {
  assert.ok(dataUri !== undefined && dataUri.startsWith('data:image/png;base64,'));
  return Buffer.from(dataUri.slice('data:image/png;base64,'.length), 'base64');
}

test('a known program with no extracted icon gets the bundled one', () => {
  const icons = withBundledIcons(new Map(), ['discord', 'valorant-win64-shipping']);

  for (const name of ['discord', 'valorant-win64-shipping']) {
    assert.deepEqual(decode(icons.get(name)).subarray(0, 8), PNG_SIGNATURE);
  }
});

test('an icon extracted from the real program wins over the bundled one', () => {
  const extracted = new Map([['discord', 'data:image/png;base64,REAL']]);

  assert.equal(withBundledIcons(extracted, ['discord']).get('discord'), 'data:image/png;base64,REAL');
});

test('a program with no bundled icon is left for the letter tile', () => {
  assert.equal(withBundledIcons(new Map(), ['someapp']).has('someapp'), false);
});

// javaw.exe is any Java program, so shipping Minecraft's icon for it would
// mislabel every other one.
test('javaw is not assumed to be Minecraft', () => {
  assert.equal(withBundledIcons(new Map(), ['javaw']).has('javaw'), false);
});

test('only the requested programs are added, and the input map is not changed', () => {
  const extracted = new Map<string, string>();

  assert.deepEqual([...withBundledIcons(extracted, ['chrome']).keys()], ['chrome']);
  assert.equal(extracted.size, 0);
});

test('a program name cannot reach a file outside the icon folder', () => {
  const dir = mkdtempSync(join(tmpdir(), 'klog-bundled-'));
  writeFileSync(join(dir, 'secret.png'), 'secret');

  assert.equal(withBundledIcons(new Map(), ['../secret'], join(dir, 'icons')).size, 0);
});

test('a missing icon folder means no icons, not an error', () => {
  assert.equal(withBundledIcons(new Map(), ['chrome'], join(tmpdir(), 'no-such-folder')).size, 0);
});
