import { presetRange, type DayRange, type RangePreset } from '../datePresets';
import type { InsightsUpdate } from '../tabs/insights';
import { closest, find, findAll } from './dom';
import type { InsightsTab } from './insights';
import { currentRange, viewUrl } from './viewState';

async function fetchInsights({ from, to }: DayRange): Promise<InsightsUpdate> {
  const response = await fetch(`/insights?${new URLSearchParams({ from, to })}`);
  if (!response.ok) {
    throw new Error(`Could not load the date range: ${response.status}`);
  }
  return response.json();
}

// Applies a new range to the Insights tab without reloading the page.
export function setUpDateRange(insights: InsightsTab): void {
  const panel = find('.tab-panel[data-tab="Insights"]');
  const fromInput = find<HTMLInputElement>('.range-from-input', panel);
  const toInput = find<HTMLInputElement>('.range-to-input', panel);
  const presetButtons = findAll<HTMLButtonElement>('[data-preset]', panel);

  const presetDays = (button: HTMLButtonElement) => presetRange(button.dataset.preset as RangePreset, new Date());

  function showRange(range: DayRange): void {
    fromInput.value = range.from;
    toInput.value = range.to;
    for (const button of presetButtons) {
      const { from, to } = presetDays(button);
      button.classList.toggle('active', from === range.from && to === range.to);
    }
  }

  // Only the answer to the latest pick is applied, whatever order they arrive in.
  let latestRequest = 0;
  async function load(range: DayRange): Promise<void> {
    latestRequest += 1;
    const request = latestRequest;
    panel.setAttribute('aria-busy', 'true');
    try {
      const update = await fetchInsights(range);
      if (request !== latestRequest) {
        return;
      }
      insights.update(update);
      showRange(range);
      panel.removeAttribute('aria-busy');
    } catch {
      if (request === latestRequest) {
        // The URL already names the new range, so a reload shows it, or shows
        // the browser's own error if the server is gone.
        location.reload();
      }
    }
  }

  function pick(range: DayRange): void {
    history.pushState(null, '', viewUrl(range));
    void load(range);
  }

  for (const button of presetButtons) {
    button.addEventListener('click', () => pick(presetDays(button)));
  }
  for (const input of [fromInput, toInput]) {
    input.addEventListener('change', () => pick({ from: fromInput.value, to: toInput.value }));
  }
  // The notice is replaced with every range, so its button can't be listened to
  // directly.
  panel.addEventListener('click', (event) => {
    if (closest(event, '.range-reset') !== null) {
      pick({ from: '', to: '' });
    }
  });
  window.addEventListener('popstate', () => void load(currentRange()));

  showRange({ from: fromInput.value, to: toInput.value });
}
