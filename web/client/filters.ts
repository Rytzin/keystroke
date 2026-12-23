import type { WordView } from '../../viewer/wordFilters';
import { find } from './dom';

// The view of the data that a pair of word filter checkboxes asks for.
export function wordView(hideStopWords: boolean, hideSingles: boolean): WordView {
  if (hideStopWords) {
    return hideSingles ? 'no-stopwords-no-singles' : 'no-stopwords';
  }
  return hideSingles ? 'no-singles' : 'all';
}

export function setUpCheckbox(selector: string, onChange: () => void): HTMLInputElement {
  const checkbox = find<HTMLInputElement>(selector);
  checkbox.addEventListener('change', onChange);
  return checkbox;
}
