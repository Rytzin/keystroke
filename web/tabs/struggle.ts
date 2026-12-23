import type { StruggleView } from '../../viewer/aggregateViewer';
import { MIN_OCCURRENCES, type StruggleWord } from '../../viewer/struggleWords';
import { type Bar, renderBarChart, renderChartScenes } from '../barChart';
import { renderCheckbox, renderEmptyMessage } from '../html';
import { viewSceneId } from '../scenes';

const CLIP_ID = 'struggle-plot-clip';
const VIEWS: readonly StruggleView[] = ['all', 'no-singles'];

function toBar({ word, score, occurrences, medianDeltaMs, avgBackspaces }: StruggleWord): Bar {
  return {
    word,
    count: score,
    details: { occurrences, 'median-ms': Math.round(medianDeltaMs), backspaces: avgBackspaces.toFixed(1) },
  };
}

export function renderStruggleTab(words: Record<StruggleView, StruggleWord[]>): string {
  if (words.all.length === 0) {
    return renderEmptyMessage(
      `Not enough repeated words yet. A word needs to be typed at least ${MIN_OCCURRENCES} times before it can be scored.`,
    );
  }
  const scenes = renderChartScenes(
    VIEWS.map((view) => ({ id: viewSceneId('struggle', view), bars: words[view].map(toBar) })),
    'bar-struggle',
    CLIP_ID,
  );
  return `${renderBarChart('struggle', scenes, CLIP_ID, [
    { field: 'word', label: 'Word' },
    { field: 'rank', label: 'Rank' },
    { field: 'score', label: 'Struggle index' },
    { field: 'occurrences', label: 'Times typed' },
    { field: 'medianGap', label: 'Median gap' },
    { field: 'backspaces', label: 'Backspaces / attempt' },
  ])}
    <div class="struggle-controls">
      ${renderCheckbox('hide-struggle-singles-checkbox', 'Hide single-letter words')}
    </div>`;
}
