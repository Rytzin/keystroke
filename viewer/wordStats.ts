import type { DecodedEvent } from './sessionReader';
import { keycodeName, isLetterKey, SPACE_KEYCODE, BACKSPACE_KEYCODE } from './keycodeNames';

// A word is a run of letters, each typed within MAX_GAP_MS of the previous
// one, terminated by Space. OS auto-repeat is ignored so holding a key
// doesn't spam the word; Backspace pops the last letter so typo corrections
// don't pollute results; any other key (Enter, digits, punctuation, arrows,
// or a letter held with Ctrl/Alt/Win as a shortcut) abandons the
// in-progress word instead of joining it.
const MAX_GAP_MS = 2000;

export function extractWords(events: DecodedEvent[]): string[] {
  const words: string[] = [];
  let buffer = '';
  let lastLetterMs: number | null = null;

  for (const event of events) {
    if (event.eventType !== 'down') {
      continue;
    }

    if (event.keycode === BACKSPACE_KEYCODE) {
      buffer = buffer.slice(0, -1);
      continue;
    }

    if (event.keycode === SPACE_KEYCODE) {
      if (!event.isRepeat && buffer.length > 0) {
        words.push(buffer);
      }
      buffer = '';
      lastLetterMs = null;
      continue;
    }

    const isPlainLetter = isLetterKey(event.keycode) && !event.ctrl && !event.alt && !event.meta;

    if (isPlainLetter) {
      if (event.isRepeat) {
        continue;
      }
      if (lastLetterMs !== null && event.absoluteMs - lastLetterMs >= MAX_GAP_MS) {
        buffer = '';
      }
      buffer += keycodeName(event.keycode).toLowerCase();
      lastLetterMs = event.absoluteMs;
      continue;
    }

    buffer = '';
    lastLetterMs = null;
  }

  return words;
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

export function topWords(counts: Map<string, number>, limit = 10): WordCount[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([word, count]) => ({ word, count }));
}
