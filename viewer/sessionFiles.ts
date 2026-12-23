import { readdirSync } from 'node:fs';
import { join } from 'node:path';

// Oldest first: the names start with the time each session began.
export function listSessionFiles(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw err;
  }
  return names
    .filter((name) => name.endsWith('.klog'))
    .sort()
    .map((name) => join(dir, name));
}
