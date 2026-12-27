/**
 * A small in-memory cache for one server process. Callers asking for the same key at once share one load, failures are
 * never kept, and a load that was running when its key was dropped can't put the old value back.
 */
export function ttlCache<K, V>(load: (key: K) => Promise<V>, ttlMs: number, max = 5000, now = Date.now) {
  const entries = new Map<K, { value: Promise<V>; until: number }>();
  return {
    get(key: K): Promise<V> {
      const hit = entries.get(key);
      if (hit && hit.until > now()) return hit.value;
      const entry = { value: load(key), until: now() + ttlMs };
      entries.delete(key); entries.set(key, entry); // newest last, so the oldest is dropped first
      if (entries.size > max) entries.delete(entries.keys().next().value!);
      entry.value.catch(() => { if (entries.get(key) === entry) entries.delete(key); });
      return entry.value;
    },
    drop(key: K) { entries.delete(key); },
  };
}
