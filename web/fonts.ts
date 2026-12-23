import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The page shows everything the user has typed, so it must not contact anyone,
// not even a font host. The fonts are therefore kept in the repo and embedded
// in the page, which also keeps it one self-contained response.
//
// Only the Latin subset is bundled: the words on the page are A-Z, and other
// scripts can only appear in window titles, where the system font takes over.
// The files are the Latin ones from @fontsource/fira-sans and
// @fontsource/fira-code 5.3.1, under the licences beside them.
const FONTS_DIR = join(import.meta.dirname, 'fonts');

const FONT_FACES = [
  { family: 'Fira Sans', weight: 400, file: 'fira-sans-400.woff2' },
  { family: 'Fira Sans', weight: 500, file: 'fira-sans-500.woff2' },
  { family: 'Fira Sans', weight: 600, file: 'fira-sans-600.woff2' },
  { family: 'Fira Code', weight: 500, file: 'fira-code-500.woff2' },
  { family: 'Fira Code', weight: 600, file: 'fira-code-600.woff2' },
];

export function loadFontFaceCss(dir: string = FONTS_DIR): string {
  const rules: string[] = [];
  for (const { family, weight, file } of FONT_FACES) {
    try {
      const data = readFileSync(join(dir, file)).toString('base64');
      rules.push(
        `  @font-face { font-family: '${family}'; font-style: normal; font-weight: ${weight}; font-display: swap; src: url(data:font/woff2;base64,${data}) format('woff2'); }`,
      );
    } catch {
      // Fonts are decoration: an unreadable file means the system font.
    }
  }
  return rules.join('\n');
}
