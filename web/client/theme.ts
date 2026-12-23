import { findAll } from './dom';
import { saveTheme } from './themeStorage';

export function setUpThemePicker(): void {
  const root = document.documentElement;
  const buttons = findAll<HTMLButtonElement>('[data-theme-button]');

  function markChosen(id: string | undefined): void {
    const chosen = buttons.find((button) => button.dataset.themeButton === id) ?? buttons[0];
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button === chosen));
    }
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const id = button.dataset.themeButton ?? '';
      root.dataset.theme = id;
      markChosen(id);
      saveTheme(id);
    });
  }
  markChosen(root.dataset.theme);
}
