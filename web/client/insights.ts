import { viewSceneId } from '../scenes';
import type { InsightsUpdate } from '../tabs/insights';
import { setUpBarChart, type ReadoutText } from './barChart';
import { find, findAll, setUpButtonGroup } from './dom';
import { setUpCheckbox, wordView } from './filters';

export interface InsightsTab {
  update(update: InsightsUpdate): void;
}

function describeBar(bar: DOMStringMap, scene: SVGGElement): ReadoutText {
  const isWords = scene.dataset.unit === 'words';
  const count = Number(bar.count);
  const total = Number(scene.dataset.total);
  const topCount = Number(find<SVGGElement>('.bar-group', scene).dataset.count);
  const distinct = Number(scene.dataset.distinct).toLocaleString();
  return {
    word: `"${bar.word}"`,
    rank: `#${bar.rank} of ${distinct} ${isWords ? 'words typed' : 'keys pressed'}`,
    count: count.toLocaleString(),
    share: total > 0 ? `${((count / total) * 100).toFixed(1)}%` : '—',
    vsTop: bar.rank === '1' ? '—' : `${Math.round((count / topCount) * 100)}% as often as the top`,
  };
}

export function setUpInsights(): InsightsTab {
  const panel = find('.tab-panel[data-tab="Insights"]');
  const controls = find('.chart-controls', panel);
  const chart = setUpBarChart(panel, describeBar);

  function render(): void {
    const isWords = controls.dataset.mode === 'words';
    const view = isWords
      ? viewSceneId('words', wordView(hideStopWords.checked, hideSingles.checked))
      : viewSceneId('characters', hideSpace.checked ? 'no-space' : 'all');
    const labels: Record<string, string> = isWords
      ? { count: 'Times typed', share: 'Share of all words typed' }
      : { count: 'Times pressed', share: 'Share of all key presses' };
    for (const label of findAll('[data-readout-label]', panel)) {
      label.textContent = labels[label.dataset.readoutLabel ?? ''] ?? label.textContent;
    }
    chart.showScene(view, Number(controls.dataset.topn));
  }

  const hideSpace = setUpCheckbox('.hide-space-checkbox', render);
  const hideStopWords = setUpCheckbox('.hide-stopwords-checkbox', render);
  const hideSingles = setUpCheckbox('.hide-singles-checkbox', render);
  setUpButtonGroup('data-mode-button', (mode) => {
    controls.dataset.mode = mode;
    render();
  });
  setUpButtonGroup('data-topn-button', (n) => {
    controls.dataset.topn = n;
    render();
  });
  render();

  return {
    update({ scenes, emptyNotice }) {
      find<SVGGElement>('.chart-scenes', panel).innerHTML = scenes;
      find('[data-range-notice]', panel).innerHTML = emptyNotice;
      render();
    },
  };
}
