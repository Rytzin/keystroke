import { test } from 'node:test';
import assert from 'node:assert/strict';
import { programDisplayName, programFoldKey } from '../viewer/programName';

test('programDisplayName strips a trailing .exe case-insensitively', () => {
  assert.equal(programDisplayName('chrome.exe'), 'chrome');
  assert.equal(programDisplayName('Chrome.EXE'), 'Chrome');
  assert.equal(programDisplayName('CODE.exe'), 'CODE');
});

test('programDisplayName leaves the "Unknown" fallback untouched', () => {
  assert.equal(programDisplayName('Unknown'), 'Unknown');
});

test('programDisplayName leaves a name with no extension untouched', () => {
  assert.equal(programDisplayName('firefox'), 'firefox');
});

test('programDisplayName only strips a trailing .exe, not one appearing mid-string', () => {
  assert.equal(programDisplayName('exe.reader'), 'exe.reader');
  assert.equal(programDisplayName('my.exe.backup'), 'my.exe.backup');
});

test('programFoldKey lowercases the display name for case-insensitive merging', () => {
  assert.equal(programFoldKey('Chrome.exe'), 'chrome');
  assert.equal(programFoldKey('chrome.exe'), 'chrome');
  assert.equal(programFoldKey('Unknown'), 'unknown');
});
