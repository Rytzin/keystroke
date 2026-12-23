// Keeps the results of the last few distinct calls.
export class LruCache<Value> {
  // A Map iterates in insertion order, so re-inserting on every hit keeps the
  // least recently used entry first.
  private readonly entries = new Map<string, Value>();

  constructor(private readonly limit: number) {}

  getOrCreate(key: string, create: () => Value): Value {
    const cached = this.entries.get(key);
    const value = cached === undefined ? create() : cached;
    this.entries.delete(key);
    this.entries.set(key, value);
    if (this.entries.size > this.limit) {
      const [oldest] = this.entries.keys();
      this.entries.delete(oldest);
    }
    return value;
  }

  clear(): void {
    this.entries.clear();
  }
}
