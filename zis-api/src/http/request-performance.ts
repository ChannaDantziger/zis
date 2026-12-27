import { AsyncLocalStorage } from 'node:async_hooks';
import { performance } from 'node:perf_hooks';
import type { RequestHandler } from 'express';

// Fixed labels only: never record query strings, SQL, credentials, image paths or payloads.
const ROUTES = new Set([
  '/admin/home/orders', '/admin/home/tasks', '/admin/dashboard', '/admin/notifications/unread-count', '/admin/commerce/settings', '/admin/commerce/shell-settings', '/admin/products',
  '/catalog', '/categories', '/bundle-preview', '/event-gallery', '/faq', '/store-status',
]);
type Stage = 'auth.user' | 'auth.user.shared' | 'auth.role' | 'auth.role.shared' | 'db.pool' | 'db.query' | 'storage.sign' | 'storage.sign.batch' | 'storage.sign.cache_hit' | 'storage.sign.shared' | 'home.repository' | 'home.sql.orders' | 'home.sql.schema' | 'home.sql.bundles' | 'home.tasks.list' | 'admin.catalog.snapshot' | 'home.signBatch' | 'json.send';
interface StageStats { count: number; errors: number; sumMs: number; maxMs: number; first: number; last: number }
export type PoolAcquisitionKind = 'new' | 'reused' | 'failed' | 'unknown';
export interface PoolLifecycleSnapshot {
  poolAgeMs: number;
  connectedCount: number; releasedCount: number; removedCount: number; releaseErrorCount: number;
  lastReleaseAgoMs: number | null; lastRemoveAgoMs: number | null;
  lastRemovedReleaseAgoMs: number | null;
}
export interface PoolAcquisition {
  totalBefore: number; idleBefore: number; waitingBefore: number;
  kind: PoolAcquisitionKind; elapsedMs: number;
  lifecycleBefore: PoolLifecycleSnapshot;
}
const MAX_POOL_SAMPLES = 8;
interface Trace { route: string; requestId: string | undefined; disconnectedReadLogged: boolean; pending: Map<Stage, number>; stages: Map<Stage, StageStats>; pool: PoolAcquisition[]; omittedPoolSamples: number; authTraces: { phase: 'user' | 'role'; traceId: string }[] }
const context = new AsyncLocalStorage<Trace>();

export const requestPerformance: RequestHandler = (request, response, next) => {
  if (request.method !== 'GET' || !ROUTES.has(request.path)) { next(); return; }
  const route = request.path;
  const start = performance.now();
  const trace: Trace = { route, requestId: response.locals.requestId, disconnectedReadLogged: false, pending: new Map(), stages: new Map(), pool: [], omittedPoolSamples: 0, authTraces: [] };
  const originalJson = response.json;
  response.json = function (body) {
    const at = performance.now();
    let failed = true;
    try { const result = originalJson.call(this, body); failed = false; return result; }
    finally { record(trace, 'json.send', at, failed); }
  };
  let logged = false;
  const log = (outcome: 'finished' | 'aborted') => {
    if (logged) return;
    logged = true;
    const stages = Object.fromEntries([...trace.stages].map(([name, stat]) => [name, {
      count: stat.count, errors: stat.errors, sumMs: round(stat.sumMs),
      maxMs: round(stat.maxMs), spanMs: round(stat.last - stat.first),
    }]));
    console.info(JSON.stringify({ event: 'request-performance', requestId: response.locals.requestId,
      route, status: response.statusCode, outcome, totalMs: round(performance.now() - start), stages,
      ...(outcome === 'aborted' ? { pendingStages: Object.fromEntries(trace.pending) } : {}),
      ...(trace.authTraces.length ? { authTraces: trace.authTraces } : {}),
      ...(trace.pool.length ? { pool: trace.pool, omittedPoolSamples: trace.omittedPoolSamples } : {}) }));
  };
  response.once('finish', () => log('finished'));
  response.once('close', () => log('aborted'));
  context.run(trace, next);
};

// Only locally generated, bounded trace IDs are recorded; shared work belongs to its initiator.
export function recordAuthTrace(phase: 'user' | 'role', traceId: string): boolean {
  const trace = context.getStore();
  if (!trace || trace.authTraces.length >= 8 || !/^[0-9a-f]{32}$/.test(traceId)) return false;
  trace.authTraces.push({ phase, traceId });
  return true;
}

export async function measureAsync<T>(stage: Stage, work: () => PromiseLike<T>): Promise<T> {
  const trace = context.getStore();
  if (!trace) return work();
  const start = performance.now();
  trace.pending.set(stage, (trace.pending.get(stage) ?? 0) + 1);
  let failed = true;
  try { const result = await work(); failed = false; return result; }
  finally {
    const remaining = (trace.pending.get(stage) ?? 1) - 1;
    if (remaining > 0) trace.pending.set(stage, remaining); else trace.pending.delete(stage);
    record(trace, stage, start, failed);
  }
}

// The response close log may already have been emitted when authorization finishes.
export function recordDisconnectedRead(phase: 'before-auth' | 'before-role' | 'before-read' | 'after-read'): void {
  const trace = context.getStore();
  if (!trace || trace.disconnectedReadLogged) return;
  trace.disconnectedReadLogged = true;
  console.info(JSON.stringify({ event: 'request-read-disconnected', requestId: trace.requestId,
    route: trace.route, phase }));
}

// Fixed numeric fields only; the bounded samples distinguish new connection from pool reuse.
export function recordPoolAcquisition(sample: PoolAcquisition): void {
  const trace = context.getStore();
  if (!trace) return;
  if (trace.pool.length >= MAX_POOL_SAMPLES) { trace.omittedPoolSamples++; return; }
  trace.pool.push({ totalBefore: sample.totalBefore, idleBefore: sample.idleBefore,
    waitingBefore: sample.waitingBefore, kind: sample.kind, elapsedMs: round(sample.elapsedMs),
    lifecycleBefore: {
      poolAgeMs: round(sample.lifecycleBefore.poolAgeMs),
      connectedCount: sample.lifecycleBefore.connectedCount, releasedCount: sample.lifecycleBefore.releasedCount,
      removedCount: sample.lifecycleBefore.removedCount, releaseErrorCount: sample.lifecycleBefore.releaseErrorCount,
      lastReleaseAgoMs: roundNullable(sample.lifecycleBefore.lastReleaseAgoMs),
      lastRemoveAgoMs: roundNullable(sample.lifecycleBefore.lastRemoveAgoMs),
      lastRemovedReleaseAgoMs: roundNullable(sample.lifecycleBefore.lastRemovedReleaseAgoMs),
    } });
}

function record(trace: Trace, stage: Stage, start: number, failed: boolean): void {
  const end = performance.now(), elapsed = end - start;
  const stat = trace.stages.get(stage) ?? { count: 0, errors: 0, sumMs: 0, maxMs: 0, first: start, last: end };
  stat.count++;
  if (failed) stat.errors++;
  stat.sumMs += elapsed;
  stat.maxMs = Math.max(stat.maxMs, elapsed);
  stat.first = Math.min(stat.first, start);
  stat.last = Math.max(stat.last, end);
  trace.stages.set(stage, stat);
}
function roundNullable(value: number | null): number | null { return value === null ? null : round(value); }
function round(value: number): number { return Math.round(value * 10) / 10; }
