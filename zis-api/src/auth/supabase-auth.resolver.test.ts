import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseAuthResolver } from './supabase-auth.resolver.js';
import { resolveConnectedRead } from '../http/connected-read.js';
import { PendingLookup } from './pending-lookup.js';
import { requestPerformance } from '../http/request-performance.js';

const paths = ['/admin/home/orders', '/admin/home/tasks', '/admin/notifications/unread-count', '/admin/commerce/shell-settings'];
function request(token: string, path = paths[0], method = 'GET'): Request {
  return { method, path, header: (name: string) => name === 'authorization' ? `Bearer ${token}` : undefined } as unknown as Request;
}
function fixture(sharePendingReads = true, sharePendingRoles = false) {
  let userCalls = 0, roleCalls = 0;
  let status = 'active', rejectAuth = false, roleError = false;
  let onUser: () => void = () => {};
  const client = { auth: { getUser: async (_token: string) => {
    userCalls++; onUser();
    if (rejectAuth) throw new Error('fixture failure');
    return { data: { user: { id: 'same-user' } }, error: null };
  } }, from: (table: string) => {
    assert.equal(table, 'admin_users');
    return { select: (fields: string) => {
      assert.equal(fields, 'admin_user_id, status, role');
      return { eq: (column: string, value: string) => {
        assert.equal(column, 'admin_user_id'); assert.equal(value, 'same-user');
        return { maybeSingle: async () => {
          roleCalls++;
          return { data: { admin_user_id: 'same-user', status, role: 'operations_manager' },
            error: roleError ? { message: 'fixture role error' } : null };
        } };
      } };
    } };
  } } as unknown as SupabaseClient;
  return { resolve: createSupabaseAuthResolver(client, sharePendingReads, sharePendingRoles), counts: () => [userCalls, roleCalls],
    onUser: (callback: () => void) => { onUser = callback; },
    setStatus: (value: string) => { status = value; }, failAuth: (value: boolean) => { rejectAuth = value; },
    failRole: (value: boolean) => { roleError = value; } };
}

test('four overlapping home reads with the same token share only pending user and role lookups; next request rechecks permissions', async t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (line: string) => logs.push(line));
  const f = fixture();
  const results = await Promise.all(paths.map((path, index) => new Promise((resolve, reject) => {
    const response = Object.assign(new EventEmitter(), { locals: { requestId: String(index) }, statusCode: 200, json: () => {} });
    const req = request('private-token-fixture', path);
    requestPerformance(req, response as unknown as Response, () => {
      void f.resolve(req).then(result => { response.emit('finish'); resolve(result); }, reject);
    });
  })));
  assert.ok(results.every(result => (result as { status: string }).status === 'authenticated'));
  assert.deepEqual(f.counts(), [1, 1]);
  const rows = logs.map(line => JSON.parse(line));
  assert.equal(rows.filter(row => row.stages['auth.user']).length, 1);
  assert.equal(rows.filter(row => row.stages['auth.user.shared']).length, 3);
  assert.equal(rows.filter(row => row.stages['auth.role']).length, 1);
  assert.equal(rows.filter(row => row.stages['auth.role.shared']).length, 3);
  assert.ok(logs.every(line => !line.includes('private-token-fixture') && !line.includes('same-user')));
  f.setStatus('disabled');
  assert.deepEqual(await f.resolve(request('private-token-fixture')), { status: 'forbidden' });
  assert.deepEqual(f.counts(), [2, 2]);
});

test('different tokens, writes and unlisted routes are not coalesced even for the same user', async () => {
  const f = fixture();
  await Promise.all([
    f.resolve(request('token-a')), f.resolve(request('token-b')),
    f.resolve(request('token-a', paths[0], 'POST')),
    f.resolve(request('token-a', '/admin/catalog')),
  ]);
  assert.deepEqual(f.counts(), [4, 4]);
});

test('rejected auth and failed role checks are not retained or bypassed', async () => {
  const f = fixture();
  f.failAuth(true);
  const failed = await Promise.allSettled([f.resolve(request('a')), f.resolve(request('a', paths[1]))]);
  assert.ok(failed.every(result => result.status === 'rejected'));
  assert.deepEqual(f.counts(), [1, 0]);
  f.failAuth(false); f.failRole(true);
  assert.deepEqual(await f.resolve(request('a')), { status: 'forbidden' });
  f.failRole(false);
  assert.equal((await f.resolve(request('a'))).status, 'authenticated');
  assert.deepEqual(f.counts(), [3, 2]);
});

test('pending lookup is bounded and removes settled work', async () => {
  const pending = new PendingLookup<number>();
  let release!: (value: number) => void;
  const gate = new Promise<number>(resolve => { release = resolve; });
  const entries = Array.from({ length: 128 }, (_, i) => pending.start(String(i), () => gate));
  assert.equal(pending.start('0', () => gate).shared, true);
  const extra = pending.start('overflow', () => gate);
  assert.equal(pending.start('overflow', () => gate).shared, false);
  release(1);
  await Promise.all([...entries, extra].map(entry => entry.promise));
  assert.equal(pending.start('0', async () => 2).shared, false);
});

test('independent baseline mode disables sharing for the same four overlapping reads', async () => {
  const f = fixture(false);
  await Promise.all(paths.map(path => f.resolve(request('same-token', path))));
  assert.deepEqual(f.counts(), [4, 4]);
});

test('disconnected measured reads skip role lookup after user verification and log the phase, without sending identity', async t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (line: string) => logs.push(line));
  for (const share of [false, true]) {
    for (const path of paths) {
      const f = fixture(share);
      const response = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: false,
        locals: { requestId: 'cancel-fixture' }, statusCode: 200, json: () => {} });
      const req = request('cancel-private-token', path);
      f.onUser(() => { response.destroyed = true; response.emit('close'); });
      const result = await new Promise((resolve, reject) => {
        requestPerformance(req, response as unknown as Response, () => {
          void resolveConnectedRead(req, response as unknown as Response, f.resolve).then(resolve, reject);
        });
      });
      assert.equal(result, undefined);
      assert.deepEqual(f.counts(), [1, 0]);
    }
  }
  const rows = logs.map(line => JSON.parse(line));
  assert.equal(rows.filter(row => row.event === 'request-read-disconnected' && row.phase === 'before-role').length, 8);
  assert.ok(logs.every(line => !line.includes('cancel-private-token')));
});

test('a disconnected shared reader cannot prevent a connected reader checking role; later role changes are rechecked', async () => {
  const f = fixture();
  const canceled = { destroyed: false, writableEnded: false } as Response;
  const live = { destroyed: false, writableEnded: false } as Response;
  f.onUser(() => { Object.assign(canceled, { destroyed: true }); });
  const [aborted, active] = await Promise.all([
    resolveConnectedRead(request('shared-token'), canceled, f.resolve),
    resolveConnectedRead(request('shared-token', paths[1]), live, f.resolve),
  ]);
  assert.equal(aborted, undefined);
  assert.equal(active?.status, 'authenticated');
  assert.deepEqual(f.counts(), [1, 1]);
  f.setStatus('disabled');
  assert.deepEqual(await resolveConnectedRead(request('shared-token'), live, f.resolve), { status: 'forbidden' });
  assert.deepEqual(f.counts(), [2, 2]);
});

test('writes and unlisted routes cannot skip current role checks even with a disconnected callback', async () => {
  const f = fixture(false);
  f.setStatus('disabled');
  for (const req of [request('t', paths[1], 'POST'), request('t', '/admin/products')]) {
    assert.deepEqual(await f.resolve(req, () => true), { status: 'forbidden' });
  }
  assert.deepEqual(f.counts(), [2, 2]);
});

test('role-only mode validates every access token independently, shares only pending identical role reads and never caches decisions', async () => {
  const f = fixture(false, true);
  const results = await Promise.all(paths.map(path => f.resolve(request('role-only-token', path))));
  assert.ok(results.every(result => result.status === 'authenticated'));
  assert.deepEqual(f.counts(), [4, 1]);
  f.setStatus('disabled');
  assert.deepEqual(await f.resolve(request('role-only-token')), { status: 'forbidden' });
  assert.deepEqual(f.counts(), [5, 2]);
});

test('role-only mode isolates different tokens, writes and unlisted reads; errors are checked again', async () => {
  const f = fixture(false, true);
  f.failRole(true);
  const results = await Promise.all([
    f.resolve(request('a')), f.resolve(request('b')), f.resolve(request('a', paths[1], 'POST')),
    f.resolve(request('a', '/admin/products')),
  ]);
  assert.ok(results.every(result => result.status === 'forbidden'));
  assert.deepEqual(f.counts(), [4, 4]);
  f.failRole(false);
  assert.equal((await f.resolve(request('a'))).status, 'authenticated');
  assert.deepEqual(f.counts(), [5, 5]);
});
