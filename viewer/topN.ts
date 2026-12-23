// The most frequent entries of a count map, highest first.
export function topNEntries<K>(counts: ReadonlyMap<K, number>, limit: number): Array<[K, number]> {
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit);
}
