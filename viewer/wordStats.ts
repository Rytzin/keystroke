import type { DecodedEvent } from './sessionReader';
import { keycodeName, isLetterKey, SPACE_KEYCODE, BACKSPACE_KEYCODE } from './keycodeNames';
import { topNEntries } from './topN';

// A word is a run of letters, each typed within MAX_GAP_MS of the previous
// one, terminated by Space. OS auto-repeat is ignored so holding a key
// doesn't spam the word; Backspace pops the last letter so typo corrections
// don't pollute results; any other key (Enter, digits, punctuation, arrows,
// or a letter held with Ctrl/Alt/Win as a shortcut) abandons the
// in-progress word instead of joining it.
//
// A gap longer than MAX_GAP_MS spoils the word: neither half is counted, and
// letters are ignored until the next Space or non-letter key. Keeping the
// second half would report the tail of a word ("ecessor") as a word.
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
    lastLetterMs = null;
    deltas = [];
    backspaceCount = 0;
    held = false;
    spoiled = false;
  }

  for (const event of events) {
    if (event.eventType !== 'down') {
      continue;
    }

    if (event.keycode === BACKSPACE_KEYCODE) {
      // Same auto-repeat guard the Space and letter branches already apply:
      // holding Backspace to erase a word is one correction, not one per
      // repeat. Without this, a single held key inflates avgBackspaces and —
      // because computeStruggleWords normalizes every word against
      // maxBackspaces — compresses every other word's score toward zero.
      if (event.isRepeat) {
        continue;
      }
      if (buffer.length > 0) {
        backspaceCount += 1;
      }
      buffer = buffer.slice(0, -1);
      continue;
    }

    if (event.keycode === SPACE_KEYCODE) {
      if (!event.isRepeat && buffer.length > 0 && !spoiled) {
        instances.push({ word: buffer, deltas, backspaceCount, process, ...(held && { held }) });
      }
      reset();
      continue;
    }

    const isPlainLetter = isLetterKey(event.keycode) && !event.ctrl && !event.alt && !event.meta;

    if (isPlainLetter) {
      if (event.isRepeat) {
        held ||= buffer.length > 0;
        continue;
      }
      if (lastLetterMs !== null && event.absoluteMs - lastLetterMs >= MAX_GAP_MS) {
        // Only if letters are still standing: with everything erased, this
        // letter starts a word of its own.
        spoiled ||= buffer.length > 0;
        buffer = '';
        deltas = [];
        backspaceCount = 0;
        held = false;
      } else if (lastLetterMs !== null) {
        deltas.push(event.absoluteMs - lastLetterMs);
      }
      buffer += keycodeName(event.keycode).toLowerCase();
      process = event.context.process;
      lastLetterMs = event.absoluteMs;
      continue;
    }

    reset();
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
