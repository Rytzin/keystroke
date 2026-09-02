// The "rank a count map, skipping some keys, keep the top N" step, which
// aggregateViewer (for keycodes) and wordStats (for words) each had their own
// copy of. They differ only in the shape they project the entries into, so
// that is all either one supplies now.
export function topNEntries<K>(
  counts: Map<K, number>,
  limit: number,
  exclude: ReadonlySet<K> = new Set(),
): Array<[K, number]> {
  return [...counts.entries()]
    .filter(([key]) => !exclude.has(key))
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);
}
