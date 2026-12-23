import { viewSceneId } from '../scenes';
import { type ReadoutText, setUpBarChart } from './barChart';
import { find } from './dom';
import { setUpCheckbox, wordView } from './filters';

function describeBar(bar: DOMStringMap): ReadoutText {
  return {
    word: `"${bar.word}"`,
    rank: bar.rank === '1' ? '#1 hardest' : `#${bar.rank} hardest`,
    score: bar.count ?? '',
    occurrences: `${Number(bar.occurrences).toLocaleString()}×`,
    medianGap: `${bar.medianMs} ms`,
    backspaces: bar.backspaces ?? '',
  };
}

export function setUpStruggle(): void {
  const panel = find('.tab-panel[data-tab="Struggle"]');
  if (panel.querySelector('.chart-svg') === null) {
    return; // Nothing to rank yet.
  }
  const chart = setUpBarChart(panel, describeBar);
  const render = () => chart.showScene(viewSceneId('struggle', wordView(false, hideSingles.checked)));
  const hideSingles = setUpCheckbox('.hide-struggle-singles-checkbox', render);
  render();
}
