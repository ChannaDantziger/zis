import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import { requestPerformance } from '../http/request-performance.js';
import { authTracingFetch, withAuthTrace } from './auth-tracing.js';
import { createClient } from '@supabase/supabase-js';
import { createSupabaseAuthResolver } from './supabase-auth.resolver.js';

test('concurrent measured auth calls get separate trace IDs without exposing private data', async t => {
  const logs: string[] = [];
  const sent: { headers: Headers; url: string }[] = [];
  t.mock.method(console, 'info', (line: string) => logs.push(line));
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    sent.push({ headers: new Headers(init?.headers), url: String(input) });
    await new Promise(resolve => setTimeout(resolve, 2));
    return new Response('{}');
  });
  const run = (id: string, phase: 'user' | 'role') => new Promise<void>((resolve, reject) => {
    const response = Object.assign(new EventEmitter(), { locals: { requestId: id }, statusCode: 200, json: () => {} });
    requestPerformance({ method: 'GET', path: '/admin/home/orders' } as ExpressRequest, response as unknown as ExpressResponse, () => {
      void withAuthTrace(phase, () => authTracingFetch('https://example.test/private?token=secret', {
        headers: { authorization: 'Bearer private-token' },
      })).then(() => { response.emit('finish'); resolve(); }, reject);
    });
  });
  await Promise.all([run('request-a', 'user'), run('request-b', 'role')]);
  const rows = logs.map(line => JSON.parse(line));
  assert.equal(rows.length, 2);
  assert.equal(new Set(rows.map(row => row.authTraces[0].traceId)).size, 2);
  for (const row of rows) {
    const trace = row.authTraces[0];
    assert.equal(trace.phase, row.requestId === 'request-a' ? 'user' : 'role');
    assert.ok(sent.some(call => call.headers.get('traceparent')?.startsWith(`00-${trace.traceId}-`)));
    assert.ok(!JSON.stringify(row).includes('private-token'));
    assert.ok(!JSON.stringify(row).includes('secret'));
  }
  assert.ok(sent.every(call => call.headers.get('authorization') === 'Bearer private-token'));
});

test('unmeasured requests and non-auth calls do not receive tracing headers', async t => {
  const headers: (HeadersInit | undefined)[] = [];
  t.mock.method(globalThis, 'fetch', async (_input: string | URL | Request, init?: RequestInit) => { headers.push(init?.headers); return new Response('{}'); });
  await withAuthTrace('user', () => authTracingFetch('https://example.test'));
  await authTracingFetch('https://example.test');
  assert.ok(headers.every(value => !new Headers(value).has('traceparent')));
});

test('Supabase SDK propagates separate user and role traces through the resolver', async t => {
  const logs: string[] = [];
  const sent: string[] = [];
  t.mock.method(console, 'info', (line: string) => logs.push(line));
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const trace = new Headers(init?.headers).get('traceparent');
    assert.ok(trace); sent.push(trace);
    const body = String(input).includes('/auth/v1/user')
      ? { id: 'fixture-user' } : { admin_user_id: 'fixture-user', status: 'active', role: 'operations_manager' };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  const client = createClient('https://example.test', 'fixture-key', {
    global: { fetch: authTracingFetch }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const resolver = createSupabaseAuthResolver(client);
  const req = { method: 'GET', path: '/admin/home/orders', header: () => 'Bearer fixture-token' } as unknown as ExpressRequest;
  const res = Object.assign(new EventEmitter(), { locals: { requestId: 'fixture-request' }, statusCode: 200, json: () => {} });
  const result = await new Promise<Awaited<ReturnType<typeof resolver>>>((resolve, reject) => {
    requestPerformance(req, res as unknown as ExpressResponse, () => {
      void resolver(req).then(value => { res.emit('finish'); resolve(value); }, reject);
    });
  });
  assert.equal(result.status, 'authenticated');
  const traces = JSON.parse(logs[0]).authTraces;
  assert.deepEqual(traces.map((entry: { phase: string }) => entry.phase), ['user', 'role']);
  assert.equal(sent.length, 2);
  assert.ok(traces.every((entry: { traceId: string }) => sent.some(value => value.startsWith(`00-${entry.traceId}-`))));
  assert.ok(!logs[0].includes('fixture-token') && !logs[0].includes('fixture-user') && !logs[0].includes('fixture-key'));
});
