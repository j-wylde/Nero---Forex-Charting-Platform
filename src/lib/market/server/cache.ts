import 'server-only';

/**
 * Small in-memory TTL cache that also shares in-flight requests. It is per
 * server instance; a shared store is only needed when running several.
 */
export class TtlCache<T> {
  private entries = new Map<string, { expires: number; value: Promise<T> }>();

  constructor(
    private maxEntries = 300,
    private now: () => number = Date.now,
  ) {}

  get(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
    const hit = this.entries.get(key);
    if (hit && hit.expires > this.now()) {
      // Re-insert to keep recently used entries at the back of the map.
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit.value;
    }
    const value = load();
    const entry = { expires: this.now() + ttlMs, value };
    this.entries.set(key, entry);
    value.catch(() => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    });
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value as string);
    }
    return value;
  }

  clear() {
    this.entries.clear();
  }
}
