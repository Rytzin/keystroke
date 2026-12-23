import { closest, find, findAll, setUpButtonGroup } from './dom';

export function setUpPrograms(): void {
  const list = document.querySelector<HTMLElement>('.program-list');
  if (list === null) {
    return; // Nothing typed yet.
  }
  const rows = findAll('.program-row', list);

  function highlight(active: Element | null): void {
    list?.classList.toggle('is-hovering', active !== null);
    for (const row of rows) {
      row.classList.toggle('is-active', row === active);
    }
  }

  for (const type of ['mouseover', 'focusin']) {
    list.addEventListener(type, (event) => {
      const row = closest(event, '.program-row');
      if (row !== null) {
        highlight(row);
      }
    });
  }
  list.addEventListener('mouseleave', () => highlight(null));
  list.addEventListener('focusout', (event) => {
    if (!(event.relatedTarget instanceof Node && list.contains(event.relatedTarget))) {
      highlight(null);
    }
  });

  setUpButtonGroup('data-sort-button', (mode) => {
    list.dataset.sort = mode;
    const order = (row: HTMLElement) => Number(mode === 'recent' ? row.dataset.orderRecent : row.dataset.orderUsed);
    // Moves the rows themselves, rather than using CSS order, so that Tab and
    // screen readers follow what is on screen.
    list.append(...[...rows].sort((a, b) => order(a) - order(b)));
    list.scrollTop = 0;
  });
}

export function setUpSessions(): void {
  for (const checkbox of findAll<HTMLInputElement>('.hide-empty-spans-checkbox')) {
    const details = checkbox.closest<HTMLElement>('.session-details');
    if (details === null) {
      continue;
    }
    const spans = find('.session-spans', details);
    const render = () => spans.classList.toggle('hide-empty', checkbox.checked);
    checkbox.addEventListener('change', render);
    // A reload can restore the checkbox to a different state.
    render();
  }
}
