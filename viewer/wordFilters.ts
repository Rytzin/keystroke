import { STOP_WORDS } from './stopWords';

// A "word" of a single letter is almost never one: it's a movement key (WASD),
// a stray letter typed before a space, or a shortcut that missed its modifier.
// They dominate raw counts, so the dashboard can hide them.
function isSingleLetter(word: string): boolean {
  return word.length === 1;
}

// The dashboard's two word filters are independent, so there is one view of the
// data per combination. The ids are also the suffixes of the element ids the
// page's checkboxes pick between (see viewSceneId in web/scenes.ts).
export const WORD_VIEWS = ['all', 'no-stopwords', 'no-singles', 'no-stopwords-no-singles'] as const;

export type WordView = (typeof WORD_VIEWS)[number];

const IS_IN_VIEW: Record<WordView, (word: string) => boolean> = {
  all: () => true,
  'no-stopwords': (word) => !STOP_WORDS.has(word),
  'no-singles': (word) => !isSingleLetter(word),
  'no-stopwords-no-singles': (word) => !STOP_WORDS.has(word) && !isSingleLetter(word),
};

export function isInWordView(word: string, view: WordView): boolean {
  return IS_IN_VIEW[view](word);
}

export function mapWordViews<T>(build: (view: WordView) => T): Record<WordView, T> {
  return Object.fromEntries(WORD_VIEWS.map((view) => [view, build(view)])) as Record<WordView, T>;
}
