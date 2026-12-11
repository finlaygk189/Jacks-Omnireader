/** Expiring LRU cache bounded by both entry count and estimated memory cost. */
export class BoundedCache<T> {
  private entries = new Map<string, { value: T; expires: number; cost: number }>();
  private cost = 0;
  constructor(
    private readonly maxCost: number,
    private readonly maxEntries: number,
  ) {}
  get size() {
    return this.entries.size;
  }
  get totalCost() {
    return this.cost;
  }
  private remove(key: string) {
    const entry = this.entries.get(key);
    if (entry) {
      this.cost -= entry.cost;
      this.entries.delete(key);
    }
  }
  get(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expires <= Date.now()) {
      this.remove(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }
  set(key: string, value: T, ttl: number, estimatedCost: number): void {
    this.remove(key);
    for (const [id, entry] of this.entries) if (entry.expires <= Date.now()) this.remove(id);
    const cost = Math.max(1, Math.ceil(estimatedCost));
    if (!Number.isFinite(cost) || cost > this.maxCost || ttl <= 0) return;
    while (this.entries.size >= this.maxEntries || this.cost + cost > this.maxCost)
      this.remove(this.entries.keys().next().value!);
    this.entries.set(key, { value, expires: Date.now() + ttl, cost });
    this.cost += cost;
  }
  clear(): void {
    this.entries.clear();
    this.cost = 0;
  }
  delete(key: string): void {
    this.remove(key);
  }
}
