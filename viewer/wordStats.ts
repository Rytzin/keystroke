import type { DecodedEvent } from './sessionReader';
import {
  keycodeName,
  isApostrophe,
  isLetterKey,
  isSentencePunctuation,
  isShiftKey,
  SPACE_KEYCODE,
  BACKSPACE_KEYCODE,
} from './keycodeNames';
import { topNEntries } from './topN';

// A word is a run of letters (and apostrophes, so "don't" is one word), each
// typed within MAX_GAP_MS of the previous one, ended by Space or by the
// punctuation that follows a word in a sentence. Any other key abandons it:
// digits, arrows, or a letter pressed with Ctrl, Alt or Win.
//
// Enter abandons it too, which loses the last word of a chat message. Counting
// it would put a password typed at a login prompt on the dashboard.
//
// A gap longer than MAX_GAP_MS spoils the word: neither half is counted, and
// letters are ignored until the word would have ended. Keeping the second half
// would report the tail of a word ("ecessor") as a word.
const MAX_GAP_MS = 2000;

// One completed word, plus the raw material for judging how hard it was to
// type: the gap (ms) between each pair of consecutive letters — including
// gaps that span a mid-word backspace correction, since a pause to fix a
// typo is exactly the kind of "struggle" this is meant to surface — and how
// many backspaces fired while this instance was being built.
export interface WordInstance {
  word: string;
  deltas: number[];
  backspaceCount: number;
  // The foreground process name only — deliberately NOT the full WindowContext.
  // These instances are persisted verbatim into sessions/.aggregate-cache.json,
  // and keeping titles here would copy up to MAX_TITLE_BYTES of document names,
  // page titles and URLs into a second, larger file for every word ever typed —
  // data the .klog format deliberately bounds.
  process: string;
  // Set when a letter was held long enough to auto-repeat, which is moving in
  // a game or leaning on a key rather than typing. Left off otherwise, since
  // one of these is cached for every word ever typed.
  held?: true;
}

export function extractWordInstances(events: DecodedEvent[]): WordInstance[] {
  const instances: WordInstance[] = [];
  let buffer = '';
  // The most letters that have stood in the buffer since it was last empty.
  let longest = 0;
  let lastLetterMs: number | null = null;
  let deltas: number[] = [];
  let backspaceCount = 0;
  let held = false;
  let spoiled = false;
  // Where the latest letter was typed. A change of window never ends a word:
  // the poller records it up to CONTEXT_POLL_INTERVAL_MS late, so it can land
  // anywhere in a word typed after the switch. For the same reason the latest
  // window is the one to credit. Switching with the keyboard does end a word,
  // because Alt and Tab are key presses.
  let process = '';

  function reset(): void {
    buffer = '';
    longest = 0;
    lastLetterMs = null;
    deltas = [];
    backspaceCount = 0;
    held = false;
    spoiled = false;
  }

  function finishWord(): void {
    // A closing quote is the same key as an apostrophe.
    const word = buffer.replace(/'+$/, '');
    if (word.length > 0 && !spoiled) {
      instances.push({ word, deltas, backspaceCount, process, ...(held && { held }) });
    }
    reset();
  }

  function eraseLetter(isRepeat: boolean): void {
    // Holding Backspace erases a letter per repeat but is one correction.
    if (buffer.length > 0 && !isRepeat) {
      backspaceCount += 1;
    }
    buffer = buffer.slice(0, -1);
    // Erasing a single letter is a slip at the start of the same word, and the
    // effort belongs to it. Erasing more is taken as giving up on that word, so
    // its pauses and backspaces must not count against the next one. A spoiled
    // word still has its first half on screen, so it isn't gone yet.
    if (buffer.length === 0 && longest > 1 && !spoiled) {
      reset();
    }
  }

  function addLetter(letter: string, event: DecodedEvent): void {
    if (lastLetterMs !== null && event.absoluteMs - lastLetterMs >= MAX_GAP_MS) {
      // Only if letters are still standing: with everything erased, this
      // letter starts a word of its own.
      const isSpoiled = spoiled || buffer.length > 0;
      reset();
      spoiled = isSpoiled;
    } else if (lastLetterMs !== null) {
      deltas.push(event.absoluteMs - lastLetterMs);
    }
    buffer += letter;
    longest = Math.max(longest, buffer.length);
    process = event.context.process;
    lastLetterMs = event.absoluteMs;
  }

  for (const event of events) {
    const { keycode, isRepeat, shift } = event;
    // Shift only changes what the next key means. It is a key press of its own,
    // so without this it would cut "JavaScript" in half.
    if (event.eventType !== 'down' || isShiftKey(keycode)) {
      continue;
    }
    if (keycode === BACKSPACE_KEYCODE) {
      eraseLetter(isRepeat);
      continue;
    }
    const isShortcut = event.ctrl || event.alt || event.meta;
    if (keycode === SPACE_KEYCODE || (!isShortcut && isSentencePunctuation(keycode, shift))) {
      finishWord();
    } else if (!isShortcut && isLetterKey(keycode)) {
      if (isRepeat) {
        held ||= buffer.length > 0;
      } else {
        addLetter(keycodeName(keycode).toLowerCase(), event);
      }
    } else if (!isShortcut && isApostrophe(keycode, shift)) {
      // Before any letter it is an opening quote.
      if (!isRepeat && buffer.length > 0) {
        addLetter("'", event);
      }
    } else {
      reset();
    }
  }

  return instances;
}

export function extractWords(events: DecodedEvent[]): string[] {
  return extractWordInstances(events).map((instance) => instance.word);
}

export function countWords(words: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const word of words) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return counts;
}

export interface WordCount {
  word: string;
  count: number;
}

export function topWords(counts: Map<string, number>, limit = 10, exclude: ReadonlySet<string> = new Set()): WordCount[] {
  return topNEntries(counts, limit, exclude).map(([word, count]) => ({ word, count }));
}
