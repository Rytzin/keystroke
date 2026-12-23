// A lasting preference rather than part of the view being looked at, so it is
// kept in the browser and not in the URL.
const STORAGE_KEY = 'keystroke-theme';

export function loadTheme(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    // Storage is blocked: use the default.
    return null;
  }
}

export function saveTheme(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Storage is blocked: the choice lasts until the page is reloaded.
  }
}
