import type { MediaUploadResult } from '../contracts/media.contracts.js';
import { measureAsync } from '../http/request-performance.js';

const CACHE_TTL_MS = 60_000;
const EXPIRY_MARGIN_MS = 60_000;
const MAX_ENTRIES = 256;
const MAX_PENDING = 128;

export class AdminSignedUrlCache {
  private readonly entries = new Map<string, { value: MediaUploadResult; until: number }>();
  private readonly pending = new Map<string, Promise<MediaUploadResult>>();
  private generation = 0;

  constructor(private readonly now = Date.now) {}

  get(key: string, sign: () => Promise<MediaUploadResult>): Promise<MediaUploadResult> {
    const now = this.now();
    for (const [id, entry] of this.entries) if (entry.until <= now) this.entries.delete(id);
    const hit = this.entries.get(key);
    if (hit) return measureAsync('storage.sign.cache_hit', async () => ({ ...hit.value }));
    const shared = this.pending.get(key);
    if (shared) return measureAsync('storage.sign.shared', async () => ({ ...await shared }));
    if (this.pending.size >= MAX_PENDING) return sign();
    const generation = this.generation;
    const promise = sign().then(value => {
      const until = Math.min(this.now() + CACHE_TTL_MS, Date.parse(value.expiresAt) - EXPIRY_MARGIN_MS);
      if (generation === this.generation && until > this.now()) {
        if (this.entries.size >= MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);
        this.entries.set(key, { value: { ...value }, until });
      }
      return value;
    });
    this.pending.set(key, promise);
    const cleanup = () => { if (this.pending.get(key) === promise) this.pending.delete(key); };
    void promise.then(cleanup, cleanup);
    return promise;
  }

  clear(): void {
    this.generation++;
    this.entries.clear();
    this.pending.clear();
  }
}
