import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DecodedEvent } from '../viewer/sessionReader';
import { countWords, extractWordInstances, topWords } from '../viewer/wordStats';
import { A, B, BACKSPACE, C, D, E, G, H, I, LEFT_ALT, O, SPACE, T, TAB } from './helpers';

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

function extractWords(events: DecodedEvent[]): string[] {
  return extractWordInstances(events).map((instance) => instance.word);
}

const DIGIT_1 = 0x02;

test('extractWords joins letters typed close together into a word, ended by space', () => {
  const events = [keyDown(H, 0), keyDown(I, 100), keyDown(SPACE, 200)];
  assert.deepEqual(extractWords(events), ['hi']);
});

test('extractWords counts neither half of a word broken by a gap of 2000ms or more', () => {
  // "h", a long pause, "i": keeping the "i" would report the tail of a word
  // as a word of its own ("pred" ... "ecessor").
  const events = [keyDown(H, 0), keyDown(I, 2500), keyDown(SPACE, 2600)];
  assert.deepEqual(extractWords(events), []);
});

test('extractWords picks up again with the first whole word after a broken one', () => {
  const broken = [keyDown(H, 0), keyDown(I, 2500)];
  const hi = [keyDown(H, 2700), keyDown(I, 2800), keyDown(SPACE, 2900)];
  assert.deepEqual(extractWords([...broken, keyDown(SPACE, 2600), ...hi]), ['hi']);
  assert.deepEqual(extractWords([...broken, keyDown(DIGIT_1, 2600), ...hi]), ['hi']);
});

test('extractWords keeps a word whole when only the window title changes', () => {
  // An editor marks its title on the first edit, so the title changes after
  // the first letter of a word typed into a saved file.
  const saved = { process: 'Code.exe', title: 'a.ts' };
  const edited = { process: 'Code.exe', title: '● a.ts' };
  const events = [
    keyDown(H, 0, { context: saved }),
    keyDown(I, 100, { context: edited }),
    keyDown(SPACE, 200, { context: edited }),
  ];
  assert.deepEqual(extractWords(events), ['hi']);
});

test('extractWordInstances marks a word that had a letter held down', () => {
  const held = [keyDown(H, 0), keyDown(H, 50, { isRepeat: true }), keyDown(I, 100), keyDown(SPACE, 200)];
  const typed = [keyDown(H, 300), keyDown(I, 400), keyDown(SPACE, 500)];
  assert.deepEqual(
    extractWordInstances([...held, ...typed]).map((i) => i.held ?? false),
    [true, false],
  );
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

const COMMA = 0x33;
const SLASH = 0x35;
const APOSTROPHE = 0x28;
const ENTER = 0x1c;
const LEFT_SHIFT = 0x2a;
const shift = { shift: true };

test('extractWords ends a word at the punctuation that follows it', () => {
  const hi = [keyDown(H, 0), keyDown(I, 100)];
  assert.deepEqual(extractWords([...hi, keyDown(COMMA, 200)]), ['hi']);
  assert.deepEqual(extractWords([...hi, keyDown(LEFT_SHIFT, 150, shift), keyDown(SLASH, 200, shift)]), ['hi'], 'hi?');
  assert.deepEqual(extractWords([...hi, keyDown(LEFT_SHIFT, 150, shift), keyDown(DIGIT_1, 200, shift)]), ['hi'], 'hi!');
  assert.deepEqual(extractWords([...hi, keyDown(SLASH, 200), keyDown(SPACE, 300)]), [], 'a bare slash is a path');
});

test('extractWords leaves out a word ended by Enter, which may be a password', () => {
  assert.deepEqual(extractWords([keyDown(H, 0), keyDown(I, 100), keyDown(ENTER, 200)]), []);
});

test('extractWords keeps an apostrophe inside a word but not the quotes around one', () => {
  const quote = (at: number) => keyDown(APOSTROPHE, at);
  assert.deepEqual(extractWords([keyDown(H, 0), quote(100), keyDown(I, 200), keyDown(SPACE, 300)]), ["h'i"]);
  assert.deepEqual(extractWords([quote(0), keyDown(H, 100), keyDown(I, 200), quote(300), keyDown(SPACE, 400)]), ['hi']);
});

test('extractWords does not cut a word at a capital in its middle', () => {
  const events = [keyDown(H, 0), keyDown(LEFT_SHIFT, 50, shift), keyDown(I, 100, shift), keyDown(SPACE, 200)];
  assert.deepEqual(extractWords(events), ['hi']);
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
  assert.deepEqual(extractWordInstances(events), [
    { word: 'he', deltas: [100, 300], backspaceCount: 1, process: 'Unknown' },
  ]);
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

test('extractWordInstances carries nothing over from a word broken by a gap', () => {
  const events = [
    keyDown(H, 0),
    keyDown(BACKSPACE, 100),
    keyDown(H, 200),
    keyDown(I, 2500),
    keyDown(SPACE, 2600),
    keyDown(H, 2700),
    keyDown(I, 2800),
    keyDown(SPACE, 2900),
  ];
  // The broken word's backspace and timings must not leak into the next one.
  assert.deepEqual(extractWordInstances(events), [
    { word: 'hi', deltas: [100], backspaceCount: 0, process: 'Unknown' },
  ]);
});

test('extractWordInstances does not count a backspace against an already-empty buffer', () => {
  const events = [keyDown(BACKSPACE, 0), keyDown(H, 100), keyDown(I, 200), keyDown(SPACE, 300)];
  assert.deepEqual(extractWordInstances(events), [
    { word: 'hi', deltas: [100], backspaceCount: 0, process: 'Unknown' },
  ]);
});

test('extractWordInstances does not mark a word for a key held before it began', () => {
  const events = [keyDown(B, 0, { isRepeat: true }), keyDown(H, 100), keyDown(I, 200), keyDown(SPACE, 300)];
  assert.deepEqual(extractWordInstances(events), [
    { word: 'hi', deltas: [100], backspaceCount: 0, process: 'Unknown' },
  ]);
});

test('extractWordInstances credits a word to the window it was finished in', () => {
  // The window record lands mid-word because the poller runs late, not because
  // the word was abandoned.
  const events = [
    keyDown(H, 0),
    keyDown(I, 100, { context: OTHER_CONTEXT }),
    keyDown(SPACE, 200, { context: OTHER_CONTEXT }),
  ];
  assert.deepEqual(extractWordInstances(events), [
    { word: 'hi', deltas: [100], backspaceCount: 0, process: OTHER_CONTEXT.process },
  ]);
});

test('countWords and topWords tally and rank word frequency', () => {
  const counts = countWords(['hi', 'bye', 'hi', 'hi', 'bye']);
  assert.equal(counts.get('hi'), 3);
  assert.equal(counts.get('bye'), 2);
  assert.deepEqual(topWords(counts, 1), [{ word: 'hi', count: 3 }]);
});

test('a word that was erased leaves nothing behind for the next one', () => {
  const instances = extractWordInstances([
    keyDown(C, 0),
    keyDown(A, 100),
    keyDown(T, 200),
    keyDown(BACKSPACE, 300),
    keyDown(BACKSPACE, 400),
    keyDown(BACKSPACE, 500),
    keyDown(D, 600),
    keyDown(O, 700),
    keyDown(G, 800),
    keyDown(SPACE, 900),
  ]);

  assert.deepEqual(instances, [{ word: 'dog', deltas: [100, 100], backspaceCount: 0, process: 'Unknown' }]);
});

test('holding Backspace erases a letter per repeat but counts as one correction', () => {
  const instances = extractWordInstances([
    keyDown(C, 0),
    keyDown(A, 100),
    keyDown(T, 200),
    keyDown(BACKSPACE, 300),
    keyDown(BACKSPACE, 350, { isRepeat: true }),
    keyDown(O, 500),
    keyDown(D, 600),
    keyDown(SPACE, 800),
  ]);

  assert.deepEqual(
    instances.map((i) => [i.word, i.backspaceCount]),
    [['cod', 1]],
  );
});

test('a window record leaves a word whole, and Alt+Tab ends it', () => {
  const code = { process: 'Code.exe', title: 'a.ts' };
  const chrome = { process: 'chrome.exe', title: 'Inbox' };

  const instances = extractWordInstances([
    keyDown(H, 0, { context: code }),
    keyDown(LEFT_ALT, 100, { context: code, alt: true }),
    keyDown(TAB, 150, { context: code, alt: true }),
    // Typed in the new window before the poller noticed it.
    keyDown(D, 400, { context: code }),
    keyDown(O, 500, { context: chrome }),
    keyDown(G, 600, { context: chrome }),
    keyDown(SPACE, 700, { context: chrome }),
  ]);

  assert.deepEqual(
    instances.map((i) => i.word),
    ['dog'],
  );
  assert.equal(instances[0].process, chrome.process, 'credited to the window the record names');
  assert.equal('title' in instances[0], false, 'window titles must not be retained on word instances');
});
