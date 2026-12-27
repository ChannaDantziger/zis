// Only unfinished work is shared. Never retain a settled identity/authorization result.
const MAX_PENDING_LOOKUPS = 128;

export class PendingLookup<T> {
  private readonly pending = new Map<string, Promise<T>>();

  start(key: string, work: () => PromiseLike<T>): { promise: Promise<T>; shared: boolean } {
    const existing = this.pending.get(key);
    if (existing) return { promise: existing, shared: true };
    const promise = Promise.resolve().then(work);
    // At capacity, make an independent lookup instead of storing an unbounded key.
    if (this.pending.size >= MAX_PENDING_LOOKUPS) return { promise, shared: false };
    this.pending.set(key, promise);
    const cleanup = () => {
      if (this.pending.get(key) === promise) this.pending.delete(key);
    };
    void promise.then(cleanup, cleanup);
    return { promise, shared: false };
  }
}
