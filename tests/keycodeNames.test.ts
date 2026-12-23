import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keycodeName } from '../viewer/keycodeNames';

test('keycodeName maps a base (non-extended) scan code to its key name', () => {
  assert.equal(keycodeName(0x001e), 'A');
  assert.equal(keycodeName(0x0039), 'Space');
  assert.equal(keycodeName(0x000e), 'Backspace');
});

test('keycodeName maps an extended (0xE0-prefixed) scan code to its key name', () => {
  assert.equal(keycodeName(0xe048), 'Up');
  assert.equal(keycodeName(0xe01d), 'RightCtrl');
});

test('keycodeName names the extended keys as uiohook-napi actually reports them', () => {
  // From the library's UiohookKey table.
  assert.equal(keycodeName(0x0e4f), 'End');
  assert.equal(keycodeName(0x0e53), 'Delete');
  assert.equal(keycodeName(0x0e1d), 'RightCtrl');
  assert.equal(keycodeName(0x0e5b), 'LeftWin');
  assert.equal(keycodeName(0xee47), 'NumpadHome');
});

test('keycodeName falls back to a hex string for unrecognized codes', () => {
  assert.equal(keycodeName(0x0099), '0x0099');
  assert.equal(keycodeName(0xe0ff), '0xe0ff');
});
