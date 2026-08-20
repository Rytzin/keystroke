import { test } from 'node:test';
import assert from 'node:assert/strict';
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

test('keycodeName falls back to a hex string for unrecognized codes', () => {
  assert.equal(keycodeName(0x0099), '0x0099');
  assert.equal(keycodeName(0xe0ff), '0xe0ff');
});
