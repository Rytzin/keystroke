import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DecodedEvent } from '../viewer/sessionReader';
import { extractWords, extractWordInstances, countWords, topWords } from '../viewer/wordStats';

const CONTEXT = { process: 'Unknown', title: '' };
const OTHER_CONTEXT = { process: 'notepad.exe', title: 'Untitled' };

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
    context: CONTEXT,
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

test('extractWordInstances records the gap between each letter and how many backspaces fired', () => {
  // "h" "i" <backspace> "e" <space> => "he", one gap h->i (100ms), one
  // backspace, then the gap from i (the letter that got popped, not the
  // backspace itself) to e is still measured from the last accepted letter.
  const events = [keyDown(H, 0), keyDown(I, 100), keyDown(BACKSPACE, 250), keyDown(E, 400), keyDown(SPACE, 500)];
  assert.deepEqual(extractWordInstances(events), [{ word: 'he', deltas: [100, 300], backspaceCount: 1, process: CONTEXT.process }]);
});

test('extractWordInstances gives each word instance its own deltas and backspace count', () => {
  const events = [
    keyDown(H, 0),
    keyDown(I, 100),
    keyDown(SPACE, 200),
    keyDown(B, 500),
    keyDown(BACKSPACE, 600),
    keyDown(B, 700),
    keyDown(E, 900),
    keyDown(SPACE, 1000),
  ];
  assert.deepEqual(extractWordInstances(events), [
    { word: 'hi', deltas: [100], backspaceCount: 0, process: CONTEXT.process },
    // "be" took 3 accepted letters (b, backspace, b, e) even though only 2
    // survive in the final word, so it has 2 deltas, not 1 — the discarded
    // keystroke is still real typing effort.
    { word: 'be', deltas: [200, 200], backspaceCount: 1, process: CONTEXT.process },
  ]);
});

test('extractWordInstances discards deltas and backspaces from an abandoned attempt when the gap resets the word', () => {
  const events = [
    keyDown(H, 0),
    keyDown(BACKSPACE, 100),
    keyDown(H, 200),
    keyDown(I, 2500),
    keyDown(SPACE, 2600),
  ];
  // The 2300ms gap between the second h and i exceeds MAX_GAP_MS, so "h" and
  // its backspace are discarded — only "i" survives, with no predecessor.
  assert.deepEqual(extractWordInstances(events), [{ word: 'i', deltas: [], backspaceCount: 0, process: CONTEXT.process }]);
});

test('extractWordInstances does not count a backspace against an already-empty buffer', () => {
  const events = [keyDown(BACKSPACE, 0), keyDown(H, 100), keyDown(I, 200), keyDown(SPACE, 300)];
  assert.deepEqual(extractWordInstances(events), [{ word: 'hi', deltas: [100], backspaceCount: 0, process: CONTEXT.process }]);
});

test('extractWordInstances abandons an in-progress word on a context (active window) switch', () => {
  const events = [
    keyDown(H, 0),
    keyDown(I, 100, { context: OTHER_CONTEXT }),
    keyDown(SPACE, 200, { context: OTHER_CONTEXT }),
  ];
  // "h" was typed in CONTEXT, then the window switched before "i" — the
  // in-progress word is abandoned, so only "i" survives as its own instance.
  assert.deepEqual(extractWordInstances(events), [
    { word: 'i', deltas: [], backspaceCount: 0, process: OTHER_CONTEXT.process },
  ]);
});

test('countWords and topWords tally and rank word frequency', () => {
  const counts = countWords(['hi', 'bye', 'hi', 'hi', 'bye']);
  assert.equal(counts.get('hi'), 3);
  assert.equal(counts.get('bye'), 2);
  assert.deepEqual(topWords(counts, 1), [{ word: 'hi', count: 3 }]);
});

test('topWords excludes words in the given exclude set, without them displacing kept entries', () => {
  const counts = countWords(['the', 'the', 'the', 'hi', 'hi', 'bye']);
  assert.deepEqual(topWords(counts, 2, new Set(['the'])), [
    { word: 'hi', count: 2 },
    { word: 'bye', count: 1 },
  ]);
});
