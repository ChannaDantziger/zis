import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import { performance } from 'node:perf_hooks';
import { measureAsync, recordPoolAcquisition, type PoolAcquisitionKind, type PoolLifecycleSnapshot } from '../http/request-performance.js';
import type { SqlClient, SqlClientFactory } from '../inventory/postgres-inventory.repository.js';

export interface PostgresConfig {
  connectionString: string;
  max?: number;
  idleTimeoutMillis?: number;
}

export function createPostgresPool(config: PostgresConfig): Pool {
  return new Pool({ connectionString: config.connectionString, max: config.max, idleTimeoutMillis: config.idleTimeoutMillis });
}

// One observer per shared Pool, even when many repositories create their own factory.
interface PoolObserver {
  acquisitions: WeakMap<PoolClient, 'new' | 'reused'>;
  snapshot(): PoolLifecycleSnapshot;
}
const observedPools = new WeakMap<Pool, PoolObserver>();

export function createPostgresClientFactory(pool: Pool): SqlClientFactory {
  const observer = observePool(pool);
  return async (): Promise<SqlClient> => {
    const before = { totalBefore: pool.totalCount, idleBefore: pool.idleCount, waitingBefore: pool.waitingCount,
      lifecycleBefore: observer.snapshot() };
    const start = performance.now();
    let kind: PoolAcquisitionKind = 'failed';
    try {
      const client = await measureAsync('db.pool', () => pool.connect());
      kind = observer.acquisitions.get(client) ?? 'unknown';
      return new PoolClientAdapter(client);
    } finally {
      recordPoolAcquisition({ ...before, kind, elapsedMs: performance.now() - start });
    }
  };
}

function observePool(pool: Pool): PoolObserver {
  const existing = observedPools.get(pool);
  if (existing) return existing;
  const firstAcquire = new WeakSet<PoolClient>();
  const acquisitions = new WeakMap<PoolClient, 'new' | 'reused'>();
  const releasedAt = new WeakMap<PoolClient, number>();
  const startedAt = performance.now();
  let connectedCount = 0, releasedCount = 0, removedCount = 0, releaseErrorCount = 0;
  let lastRelease: number | null = null, lastRemove: number | null = null;
  let lastRemovedReleaseAgoMs: number | null = null;
  pool.on('connect', client => { connectedCount++; firstAcquire.add(client); });
  pool.on('acquire', client => {
    releasedAt.delete(client);
    acquisitions.set(client, firstAcquire.delete(client) ? 'new' : 'reused');
  });
  pool.on('release', (error: Error | null | undefined, client: PoolClient) => {
    releasedCount++;
    if (error) releaseErrorCount++;
    lastRelease = performance.now();
    releasedAt.set(client, lastRelease);
  });
  pool.on('remove', client => {
    removedCount++;
    lastRemove = performance.now();
    const released = releasedAt.get(client);
    // 'remove' fires after the connection closes. This is approximate release-to-remove, not a reason code.
    lastRemovedReleaseAgoMs = released === undefined ? null : lastRemove - released;
    releasedAt.delete(client);
  });
  const observer: PoolObserver = {
    acquisitions,
    snapshot: () => {
      const now = performance.now();
      return { poolAgeMs: now - startedAt, connectedCount, releasedCount, removedCount, releaseErrorCount,
        lastReleaseAgoMs: lastRelease === null ? null : now - lastRelease,
        lastRemoveAgoMs: lastRemove === null ? null : now - lastRemove, lastRemovedReleaseAgoMs };
    },
  };
  observedPools.set(pool, observer);
  return observer;
}

class PoolClientAdapter implements SqlClient {
  public constructor(private readonly client: PoolClient) {}

  query<Row extends QueryResultRow = QueryResultRow>(sql: string, values?: readonly unknown[]) {
    return measureAsync('db.query', () => this.client.query<Row>(sql, values as unknown[] | undefined));
  }

  release(): void {
    this.client.release();
  }
}
