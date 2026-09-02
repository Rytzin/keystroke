import { STOP_WORDS } from './stopWords';

// A "word" of a single letter is almost never one: it's a movement key (WASD),
// a stray letter typed before a space, or an accelerator that missed its
// modifier. They dominate raw counts — in a real capture, `d`, `a` and `w`
// came out as the three most-typed "words" of all — so the dashboard offers a
// toggle to drop them.
//
// The rule exists in two shapes because it's needed in two places, and both
// are derived from the predicate so they can never disagree:
//   - the predicate, for filtering an ordered instance sequence (adjacency);
//   - the sets, for topNEntries' `exclude: ReadonlySet<K>` parameter.
// The set form is exhaustive rather than approximate: extractWordInstances
// only ever appends lowercased letter keys, so a single-letter word is always
// one of these 26.
export function isSingleLetterWord(word: string): boolean {
  return word.length === 1;
}

export const SINGLE_LETTER_WORDS: ReadonlySet<string> = new Set('abcdefghijklmnopqrstuvwxyz');

// STOP_WORDS already covers four single letters (i, a, s, t); this is the
// union, for the view where both toggles are on.
export const STOP_OR_SINGLE_LETTER_WORDS: ReadonlySet<string> = new Set([
  ...STOP_WORDS,
  ...SINGLE_LETTER_WORDS,
]);
