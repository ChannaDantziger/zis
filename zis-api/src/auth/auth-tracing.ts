import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { recordAuthTrace } from '../http/request-performance.js';

type Phase = 'user' | 'role';
const phaseContext = new AsyncLocalStorage<Phase>();

export function withAuthTrace<T>(phase: Phase, work: () => T): T {
  return phaseContext.run(phase, work);
}

// Only calls made inside a measured authentication lookup carry trace context.
export const authTracingFetch: typeof fetch = (input, init) => {
  const phase = phaseContext.getStore();
  if (!phase) return fetch(input, init);
  const traceId = randomBytes(16).toString('hex');
  if (!recordAuthTrace(phase, traceId)) return fetch(input, init);
  const headers = new Headers(input instanceof Request ? input.headers : undefined);
  new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
  headers.set('traceparent', `00-${traceId}-${randomBytes(8).toString('hex')}-00`);
  return fetch(input, { ...init, headers });
};
