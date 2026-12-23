import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { iconCacheKey, toDataUri } from './programIcon';

// Icons can only be read out of a program on Windows, so everywhere else the
// dashboard showed nothing but letter tiles. These cover common programs on
// any OS. Files are named by fold key; viewer/icons/SOURCES.md records where
// each came from.
const BUNDLED_ICONS_DIR = join(import.meta.dirname, 'icons');

// Fills gaps only: an icon extracted from the user's own copy of a program is
// the better one. Nothing is written to the session folder's icon cache, so a
// real icon still replaces the bundled one as soon as it can be extracted.
export function withBundledIcons(
  extracted: ReadonlyMap<string, string>,
  foldKeys: Iterable<string>,
  dir: string = BUNDLED_ICONS_DIR,
): Map<string, string> {
  const icons = new Map(extracted);
  for (const name of foldKeys) {
    if (icons.has(name)) {
      continue;
    }
    const file = join(dir, `${iconCacheKey(name)}.png`);
    try {
      if (existsSync(file)) {
        icons.set(name, toDataUri(readFileSync(file)));
      }
    } catch {
      // Icons are decoration: an unreadable file means a letter tile.
    }
  }
  return icons;
}
