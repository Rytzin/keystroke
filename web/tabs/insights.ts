import type { AggregateSummary, KeyView, Ranking } from '../../viewer/aggregateViewer';
import { formatLocalDay, isAllTime, type DateRange } from '../../viewer/dateRange';
import { keycodeName } from '../../viewer/keycodeNames';
import { WORD_VIEWS, type WordView } from '../../viewer/wordFilters';
import type { WordCount } from '../../viewer/wordStats';
import { renderBarChart, renderChartScenes, type ChartScene } from '../barChart';
import { RANGE_PRESETS } from '../datePresets';
import { renderCheckbox, renderSegmented } from '../html';
import { viewSceneId } from '../scenes';

const CLIP_ID = 'insights-plot-clip';
const TOP_N_OPTIONS = ['10', '25', '50'];
const KEY_VIEWS: readonly KeyView[] = ['all', 'no-space'];

export interface InsightsData {
  words: Record<WordView, Ranking<WordCount>>;
  characters: Record<KeyView, Ranking<WordCount>>;
}

export interface RangeInfo extends DateRange {
  // The first and last session ever recorded, which bound the date pickers.
  // Null when there are none.
  corpusFromMs: number | null;
  corpusToMs: number | null;
  sessionsInRange: number;
}

function nameKeys({ total, distinct, top }: AggregateSummary['keys'][KeyView]): Ranking<WordCount> {
  return { total, distinct, top: top.map(({ keycode, count }) => ({ word: keycodeName(keycode), count })) };
}

export function insightsData({ words, keys }: Pick<AggregateSummary, 'words' | 'keys'>): InsightsData {
  return { words, characters: { all: nameKeys(keys.all), 'no-space': nameKeys(keys['no-space']) } };
}

export function renderInsightsScenes({ words, characters }: InsightsData): string {
  const scene = (id: string, unit: string, { total, distinct, top }: Ranking<WordCount>): ChartScene => ({
    id,
    bars: top,
    attributes: { total, distinct, unit },
  });
  return renderChartScenes(
    [
      ...WORD_VIEWS.map((view) => scene(viewSceneId('words', view), 'words', words[view])),
      ...KEY_VIEWS.map((view) => scene(viewSceneId('characters', view), 'keys', characters[view])),
    ],
    'bar',
    CLIP_ID,
  );
}

function renderRangeControl({ fromMs, toMs, corpusFromMs, corpusToMs }: RangeInfo): string {
  const day = (ms: number | null) => (ms === null ? '' : formatLocalDay(ms));
  const input = (name: string, label: string, valueMs: number | null) => `
        <label class="range-input-label">${label}
          <input type="date" class="range-${name}-input" value="${day(valueMs)}" min="${day(corpusFromMs)}" max="${day(corpusToMs)}" />
        </label>`;
  // No preset is marked active: only the browser knows what day it is there.
  return `
    <div class="range-control">
      ${renderSegmented('Date range preset', 'data-preset', RANGE_PRESETS)}
      <div class="range-inputs">${input('from', 'From', fromMs)}${input('to', 'To', toMs)}
      </div>
    </div>`;
}

// Without this, a range that matched nothing would look like a broken chart.
export function renderRangeEmptyNotice(range: RangeInfo): string {
  if (range.sessionsInRange > 0 || isAllTime(range)) {
    return '';
  }
  return `
  <div class="range-empty-notice">
    <span>No sessions found in the selected range.</span>
    <button type="button" class="range-reset">View all time</button>
  </div>`;
}

// What the browser swaps into the tab when a new date range is picked.
export interface InsightsUpdate {
  scenes: string;
  emptyNotice: string;
}

export function renderInsightsUpdate(data: InsightsData, range: RangeInfo): InsightsUpdate {
  return { scenes: renderInsightsScenes(data), emptyNotice: renderRangeEmptyNotice(range) };
}

export function renderInsightsTab(data: InsightsData, range: RangeInfo): string {
  const { scenes, emptyNotice } = renderInsightsUpdate(data, range);
  const [defaultTopN] = TOP_N_OPTIONS;
  return `<div data-range-notice>${emptyNotice}</div>
    ${renderRangeControl(range)}
    ${renderBarChart('insights', scenes, CLIP_ID, [
      { field: 'word', label: 'Word' },
      { field: 'rank', label: 'Rank' },
      { field: 'count', label: 'Times typed' },
      { field: 'share', label: 'Share of all words typed' },
      { field: 'vsTop', label: 'Vs. top word' },
    ])}
    <div class="chart-controls" data-mode="words" data-topn="${defaultTopN}">
      ${renderSegmented(
        'Chart data',
        'data-mode-button',
        [
          { value: 'words', text: 'Words' },
          { value: 'characters', text: 'Characters' },
        ],
        'words',
      )}
      ${renderSegmented(
        'Top N',
        'data-topn-button',
        TOP_N_OPTIONS.map((n) => ({ value: n, text: `Top ${n}` })),
        defaultTopN,
      )}
      ${renderCheckbox('hide-space-checkbox', 'Hide space', { mode: 'characters' })}
      ${renderCheckbox('hide-stopwords-checkbox', 'Hide stop words', { mode: 'words' })}
      ${renderCheckbox('hide-singles-checkbox', 'Hide single-letter words', { mode: 'words' })}
    </div>`;
}
