import type { DecodedEvent } from './sessionReader';
import { contextsEqual, type WindowContext } from '../src/activeWindow';
import { keycodeName, isLetterKey, SPACE_KEYCODE, BACKSPACE_KEYCODE } from './keycodeNames';
import { topNEntries } from './topN';

// A word is a run of letters, each typed within MAX_GAP_MS of the previous
// one, terminated by Space. OS auto-repeat is ignored so holding a key
// doesn't spam the word; Backspace pops the last letter so typo corrections
// don't pollute results; any other key (Enter, digits, punctuation, arrows,
// or a letter held with Ctrl/Alt/Win as a shortcut) abandons the
// in-progress word instead of joining it.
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
  // The window title is needed while a word is being built (a title change ends
  // the word, see contextsEqual) but is never read again afterwards, and
  // these instances are persisted verbatim into sessions/.aggregate-cache.json.
  // Keeping titles here would copy up to MAX_TITLE_BYTES of document names,
  // page titles and URLs into a second, larger file for every word ever typed —
  // data the .klog format deliberately bounds.
  process: string;
}

export function extractWordInstances(events: DecodedEvent[]): WordInstance[] {
  const instances: WordInstance[] = [];
  let buffer = '';
  let lastLetterMs: number | null = null;
  let deltas: number[] = [];
  let backspaceCount = 0;
  // Set alongside buffer's first letter; buffer.length > 0 implies this is
  // non-null.
  let bufferContext: WindowContext | null = null;

  function reset(): void {
    buffer = '';
    lastLetterMs = null;
    deltas = [];
    backspaceCount = 0;
    bufferContext = null;
  }

  for (const event of events) {
    if (event.eventType !== 'down') {
      continue;
    }

    // A word can't span an app/window switch — same reasoning as a session
    // boundary in aggregateViewer.ts, just triggered by a context change
    // instead of a file boundary.
    if (buffer.length > 0 && bufferContext !== null && !contextsEqual(bufferContext, event.context)) {
      reset();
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
      if (!event.isRepeat && buffer.length > 0 && bufferContext !== null) {
        instances.push({ word: buffer, deltas, backspaceCount, process: bufferContext.process });
      }
      reset();
      continue;
    }

    const isPlainLetter = isLetterKey(event.keycode) && !event.ctrl && !event.alt && !event.meta;

    if (isPlainLetter) {
      if (event.isRepeat) {
        continue;
      }
      if (lastLetterMs !== null && event.absoluteMs - lastLetterMs >= MAX_GAP_MS) {
        buffer = '';
        deltas = [];
        backspaceCount = 0;
      } else if (lastLetterMs !== null) {
        deltas.push(event.absoluteMs - lastLetterMs);
      }
      buffer += keycodeName(event.keycode).toLowerCase();
      bufferContext = event.context;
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
