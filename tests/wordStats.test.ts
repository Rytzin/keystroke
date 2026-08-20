import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DecodedEvent } from '../viewer/sessionReader';
import { extractWords, countWords, topWords } from '../viewer/wordStats';

function keyDown(keycode: number, absoluteMs: number, overrides: Partial<DecodedEvent> = {}): DecodedEvent {
  return {
    eventType: 'down',
    isRepeat: false,
    shift: false,
    ctrl: false,
    alt: false,
    meta: false,
    keycode,
    deltaMs: 0,
    absoluteMs,
    ...overrides,
  };
}

const H = 0x23;
const I = 0x17;
const B = 0x30;
const E = 0x12;
const SPACE = 0x0039;
const BACKSPACE = 0x000e;
const DIGIT_1 = 0x02;

test('extractWords joins letters typed close together into a word, ended by space', () => {
  const events = [keyDown(H, 0), keyDown(I, 100), keyDown(SPACE, 200)];
  assert.deepEqual(extractWords(events), ['hi']);
});

test('extractWords starts a fresh word after a gap of 2000ms or more between letters', () => {
  const events = [keyDown(H, 0), keyDown(I, 2500), keyDown(SPACE, 2600)];
  // The 2500ms gap between h and i is >= the 2000ms limit, so "h" is
  // discarded and only "i" survives to be terminated by the space.
  assert.deepEqual(extractWords(events), ['i']);
});

test('extractWords treats Backspace as popping the last letter', () => {
  // "h" "i" <backspace> "e" <space> => "he"
  const events = [keyDown(H, 0), keyDown(I, 100), keyDown(BACKSPACE, 200), keyDown(E, 300), keyDown(SPACE, 400)];
  assert.deepEqual(extractWords(events), ['he']);
});

test('extractWords ignores OS auto-repeat letters instead of duplicating them', () => {
  const events = [keyDown(H, 0), keyDown(H, 50, { isRepeat: true }), keyDown(I, 100), keyDown(SPACE, 200)];
  assert.deepEqual(extractWords(events), ['hi']);
});

test('extractWords does not finalize a word on a repeated (held) space', () => {
  const events = [
    keyDown(H, 0),
    keyDown(I, 100),
    keyDown(SPACE, 200),
    keyDown(SPACE, 250, { isRepeat: true }),
    keyDown(SPACE, 300, { isRepeat: true }),
  ];
  assert.deepEqual(extractWords(events), ['hi']);
});

test('extractWords abandons an in-progress word on a non-letter key like a digit', () => {
  const events = [keyDown(H, 0), keyDown(DIGIT_1, 100), keyDown(I, 200), keyDown(SPACE, 300)];
  assert.deepEqual(extractWords(events), ['i']);
});

test('extractWords abandons an in-progress word on a Ctrl/Alt/Win-held letter (shortcut, not typing)', () => {
  const events = [keyDown(H, 0), keyDown(B, 100, { ctrl: true }), keyDown(I, 200), keyDown(SPACE, 300)];
  assert.deepEqual(extractWords(events), ['i']);
});

test('extractWords ignores key-up events', () => {
  const events = [keyDown(H, 0), { ...keyDown(H, 0), eventType: 'up' as const }, keyDown(I, 100), keyDown(SPACE, 200)];
  assert.deepEqual(extractWords(events), ['hi']);
});

test('countWords and topWords tally and rank word frequency', () => {
  const counts = countWords(['hi', 'bye', 'hi', 'hi', 'bye']);
  assert.equal(counts.get('hi'), 3);
  assert.equal(counts.get('bye'), 2);
  assert.deepEqual(topWords(counts, 1), [{ word: 'hi', count: 3 }]);
});
