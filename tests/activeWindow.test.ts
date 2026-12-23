import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeProcessName, readForegroundWindow, trimNulTerminated, truncateTitle } from '../src/activeWindow';

test('normalizeProcessName reduces a full image path to just the executable name', () => {
  assert.equal(normalizeProcessName('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'), 'chrome.exe');
  assert.equal(normalizeProcessName('code.exe'), 'code.exe');
});

test('trimNulTerminated cuts a string at its first NUL character, discarding leftover buffer bytes', () => {
  assert.equal(trimNulTerminated('GitHub\u0000\u0000\u0000'), 'GitHub');
  assert.equal(trimNulTerminated('no nul here'), 'no nul here');
  assert.equal(trimNulTerminated(''), '');
});

test('truncateTitle leaves a short title untouched', () => {
  assert.equal(truncateTitle('short title'), 'short title');
});

test('truncateTitle cuts a long title down to the byte limit without splitting a multi-byte character', () => {
  const title = 'a'.repeat(300);
  const truncated = truncateTitle(title, 255);
  assert.equal(Buffer.byteLength(truncated, 'utf8'), 255);

  // A title made entirely of a 3-byte UTF-8 character (e.g. "€") right at
  // the cutoff must not be split mid-character, leaving invalid UTF-8.
  const multiByteTitle = '€'.repeat(100);
  const truncatedMultiByte = truncateTitle(multiByteTitle, 10);
  assert.ok(Buffer.byteLength(truncatedMultiByte, 'utf8') <= 10);
  assert.equal(Buffer.byteLength(truncatedMultiByte, 'utf8') % 3, 0);
});

test('readForegroundWindow falls back to Unknown on a non-Windows platform', () => {
  // This suite runs on Linux/CI, so the win32-only native path is never
  // loaded — this just documents and locks in the safe fallback.
  if (process.platform === 'win32') {
    return;
  }
  assert.deepEqual(readForegroundWindow(), { process: 'Unknown', title: '' });
});
