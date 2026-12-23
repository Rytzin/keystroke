import type { DayRange } from '../datePresets';
import { closest, findAll } from './dom';
import type { Wheel } from './wheel';

// Keeps the tab, filters and sort order in the URL, so that a reload, a
// bookmark or a new date range comes back to the same view. Only what differs
// from the defaults is written.

const CHECKBOXES: Record<string, string> = {
  space: '.hide-space-checkbox',
  stop: '.hide-stopwords-checkbox',
  one: '.hide-singles-checkbox',
  gstop: '.hide-graph-stopwords-checkbox',
  gone: '.hide-graph-singles-checkbox',
  sone: '.hide-struggle-singles-checkbox',
};

const BUTTON_GROUPS: Record<string, string> = {
  mode: 'data-mode-button',
  n: 'data-topn-button',
  sort: 'data-sort-button',
};

// Some controls are missing when there is no data for their tab.
function checkboxFor(flag: string): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(CHECKBOXES[flag]);
}

function activeButtonValue(attribute: string): string {
  return document.querySelector(`[${attribute}].active`)?.getAttribute(attribute) ?? '';
}

let wheel: Wheel;
let defaults: Record<string, string>;

function currentControls(): Record<string, string> {
  const buttons = Object.entries(BUTTON_GROUPS).map(([param, attribute]) => [param, activeButtonValue(attribute)]);
  const flags = Object.keys(CHECKBOXES).filter((flag) => checkboxFor(flag)?.checked);
  return { tab: wheel.activeTab(), ...Object.fromEntries(buttons), f: flags.join(',') };
}

export function currentRange(): DayRange {
  const params = new URLSearchParams(location.search);
  return { from: params.get('from') ?? '', to: params.get('to') ?? '' };
}

export function viewUrl(range: DayRange): string {
  const changed = Object.entries(currentControls()).filter(([param, value]) => value !== defaults[param]);
  const dates = Object.entries(range).filter(([, day]) => day !== '');
  const query = new URLSearchParams([...changed, ...dates]).toString();
  return query === '' ? location.pathname : `${location.pathname}?${query}`;
}

export function saveViewState(): void {
  history.replaceState(null, '', viewUrl(currentRange()));
}

function restore(): void {
  const params = new URLSearchParams(location.search);
  wheel.show(params.get('tab') ?? '');
  const flags = (params.get('f') ?? '').split(',');
  for (const flag of Object.keys(CHECKBOXES)) {
    const checkbox = checkboxFor(flag);
    const isWanted = flags.includes(flag);
    // Set through the controls' own events, so each tab updates itself. This
    // also corrects a checkbox the browser remembered from before a reload.
    if (checkbox !== null && checkbox.checked !== isWanted) {
      checkbox.checked = isWanted;
      checkbox.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  for (const [param, attribute] of Object.entries(BUTTON_GROUPS)) {
    const wanted = params.get(param);
    // Compared rather than put in a selector, since the URL can hold anything.
    findAll<HTMLButtonElement>(`[${attribute}]`)
      .find((button) => button.getAttribute(attribute) === wanted)
      ?.click();
  }
}

// Run last, once every control responds to its events.
export function setUpViewState(pageWheel: Wheel): void {
  wheel = pageWheel;
  defaults = { ...currentControls(), f: '' };
  restore();

  const buttons = Object.values(BUTTON_GROUPS).map((attribute) => `[${attribute}]`);
  document.addEventListener('click', (event) => {
    if (closest(event, buttons.join(',')) !== null) {
      saveViewState();
    }
  });
  document.addEventListener('change', (event) => {
    if (closest(event, Object.values(CHECKBOXES).join(',')) !== null) {
      saveViewState();
    }
  });
}
