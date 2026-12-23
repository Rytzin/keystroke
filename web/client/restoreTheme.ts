import { loadTheme } from './themeStorage';

// Runs before the body is drawn, so a reload doesn't flash the default theme.
// An id that no longer exists matches no styles, which leaves the default.
const theme = loadTheme();
if (theme !== null) {
  document.documentElement.dataset.theme = theme;
}
