import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import type { Pool } from 'pg';
import { createPostgresClientFactory } from '../infrastructure/postgres.js';
import { measureAsync, requestPerformance } from './request-performance.js';
import { createPostgresHomeRepository } from '../dashboard/postgres-home.repository.js';
import { createHomeService } from '../dashboard/home.service.js';
import { createSupabaseStorageService } from '../storage/storage.service.js';
import type { SqlClientFactory } from '../inventory/postgres-inventory.repository.js';

function fakeResponse(id: string) {
  const emitter = new EventEmitter();
  return Object.assign(emitter, { locals: { requestId: id }, statusCode: 200,
    json(_body: unknown) { return this; } }) as unknown as Response & EventEmitter;
}

test('request performance isolates concurrent requests, counts stages and never logs inputs', async t => {
  const logged: string[] = [];
  t.mock.method(console, 'info', (value: string) => logged.push(value));
  const launch = (id: string, count: number) => new Promise<void>((resolve, reject) => {
    const response = fakeResponse(id);
    const request = { method: 'GET', path: '/admin/home/orders', query: { private: 'never-log-query' },
      headers: { authorization: 'never-log-token' } } as unknown as Request;
    requestPerformance(request, response, () => {
      void (async () => {
        await measureAsync('auth.user', async () => 'never-log-user');
        await Promise.all(Array.from({ length: count }, () => measureAsync('db.query', async () => {
          await new Promise(r => setTimeout(r, 5));
          return 'never-log-sql';
        })));
        await assert.rejects(measureAsync('storage.sign', async () => { throw new Error('never-log-storage'); }));
        assert.equal(response.json({ secret: 'never-log-body' }), response);
        response.emit('finish');
        response.emit('close');
        resolve();
      })().catch(reject);
    });
  });
  await Promise.all([launch('first', 2), launch('second', 3)]);
  assert.equal(logged.length, 2);
  assert.ok(logged.every(line => !line.includes('never-log')));
  const rows = logged.map(line => JSON.parse(line));
  for (const [id, count] of [['first', 2], ['second', 3]] as const) {
    const row = rows.find(item => item.requestId === id);
    assert.equal(row.route, '/admin/home/orders');
    assert.equal(row.outcome, 'finished');
    assert.equal(row.stages['db.query'].count, count);
    assert.equal(row.stages['auth.user'].count, 1);
    assert.equal(row.stages['storage.sign'].errors, 1);
    assert.equal(row.stages['json.send'].count, 1);
    assert.ok(row.totalMs >= 0);
  }
});

test('only allowlisted GET routes are recorded; aborted requests log once', async t => {
  const logged: string[] = [];
  t.mock.method(console, 'info', (value: string) => logged.push(value));
  for (const [method, path] of [['POST', '/admin/home/orders'], ['GET', '/admin/orders/private-id']]) {
    const response = fakeResponse('ignored');
    requestPerformance({ method, path } as Request, response, () => response.emit('finish'));
  }
  const response = fakeResponse('aborted');
  requestPerformance({ method: 'GET', path: '/catalog' } as Request, response, () => response.emit('close'));
  response.emit('finish');
  assert.equal(logged.length, 1);
  assert.equal(JSON.parse(logged[0]).outcome, 'aborted');
  assert.equal(await measureAsync('db.query', async () => 42), 42);
});
test('real home service and repository expose named phases with synthetic DB and Storage', async t => {
  const logged: string[] = [];
  t.mock.method(console, 'info', (value: string) => logged.push(value));
  const rows = [
    [{ orderId: 'fixture-order', orderItemId: 'fixture-item', imagePath: 'private-fixture-path' }],
    [{ present: true }],
    [],
  ];
  let calls = 0, released = false;
  const factory = (async () => ({
    query: async () => ({ rows: rows[calls++] }),
    release: () => { released = true; },
  })) as unknown as SqlClientFactory;
  const storage = createSupabaseStorageService({ storage: { from: () => ({
    createSignedUrl: async () => ({ data: { signedUrl: 'private-fixture-url' }, error: null }),
  }) } } as never);
  const service = createHomeService(createPostgresHomeRepository(factory),
    path => storage.createSignedUrl('zis-product-media', path).then(result => result.url));
  const response = fakeResponse('home');
  await new Promise<void>((resolve, reject) => {
    requestPerformance({ method: 'GET', path: '/admin/home/orders' } as Request, response, () => {
      void service.listOrders('2026-12-24', '2026-12-24').then(result => {
        assert.equal(result.orders[0].items[0].imageUrl, 'private-fixture-url');
        response.json(result);
        response.emit('finish');
        resolve();
      }).catch(reject);
    });
  });
  assert.equal(calls, 3);
  assert.ok(released);
  assert.equal(logged.length, 1);
  assert.ok(!logged[0].includes('private-fixture'));
  const { stages } = JSON.parse(logged[0]);
  for (const stage of ['home.repository','home.sql.orders','home.sql.schema','home.sql.bundles','home.signBatch','storage.sign','json.send'])
    assert.equal(stages[stage].count, 1, stage);
});

test('empty home range skips optional bundle schema lookup and releases the client', async () => {
  let calls = 0, released = false;
  const factory = (async () => ({
    query: async () => { calls++; return { rows: [] }; },
    release: () => { released = true; },
  })) as unknown as SqlClientFactory;
  assert.deepEqual(await createPostgresHomeRepository(factory).list('2026-12-24', '2026-12-24'), []);
  assert.equal(calls, 1);
  assert.ok(released);
});

test('pool diagnostics distinguish physical creation, reuse and failure without changing pool limits', async t => {
  const logged: string[] = [];
  t.mock.method(console, 'info', (value: string) => logged.push(value));
  const emitter = new EventEmitter();
  let releaseError: Error | null = null;
  const client = { release() { emitter.emit('release', releaseError, client); } };
  const fake = Object.assign(emitter, {
    totalCount: 0, idleCount: 0, waitingCount: 0, calls: 0,
    async connect() {
      this.calls++;
      if (this.calls === 3) throw new Error('private-pool-error');
      if (this.calls === 1) {
        this.totalCount = 1;
        emitter.emit('connect', client);
      } else this.idleCount = 0;
      emitter.emit('acquire', client);
      return client;
    },
  });
  const factory1 = createPostgresClientFactory(fake as unknown as Pool);
  const factory2 = createPostgresClientFactory(fake as unknown as Pool);
  assert.equal(fake.listenerCount('connect'), 1);
  assert.equal(fake.listenerCount('acquire'), 1);
  assert.equal(fake.listenerCount('release'), 1);
  assert.equal(fake.listenerCount('remove'), 1);
  const res = fakeResponse('pool');
  await new Promise<void>((resolve, reject) => {
    requestPerformance({ method: 'GET', path: '/admin/home/orders' } as Request, res, () => {
      void (async () => {
        (await factory1()).release?.();
        fake.idleCount = 1;
        releaseError = new Error('private-release-error');
        (await factory2()).release?.();
        emitter.emit('remove', client);
        fake.totalCount = 0;
        await assert.rejects(factory2());
        res.json({});
        res.emit('finish');
        resolve();
      })().catch(reject);
    });
  });
  const row = JSON.parse(logged[0]);
  assert.equal(row.stages['db.pool'].count, 3);
  assert.equal(row.stages['db.pool'].errors, 1);
  assert.deepEqual(row.pool.map((entry: { kind: string }) => entry.kind), ['new', 'reused', 'failed']);
  assert.equal(row.pool[0].idleBefore, 0);
  assert.equal(row.pool[1].idleBefore, 1);
  assert.equal(row.pool[0].lifecycleBefore.connectedCount, 0);
  assert.equal(row.pool[1].lifecycleBefore.connectedCount, 1);
  assert.equal(row.pool[1].lifecycleBefore.releasedCount, 1);
  assert.equal(row.pool[1].lifecycleBefore.removedCount, 0);
  assert.ok(row.pool[1].lifecycleBefore.lastReleaseAgoMs >= 0);
  assert.equal(row.pool[2].lifecycleBefore.removedCount, 1);
  assert.equal(row.pool[2].lifecycleBefore.releaseErrorCount, 1);
  assert.ok(row.pool[2].lifecycleBefore.lastRemovedReleaseAgoMs >= 0);
  assert.ok(!logged[0].includes('private-pool-error'));
  assert.ok(!logged[0].includes('private-release-error'));
});

test('aborted response records in-flight stage names without mislabeling completed work', async t => {
  const logged: string[] = [];
  t.mock.method(console, 'info', (value: string) => logged.push(value));
  const response = fakeResponse('pending-auth');
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let work!: Promise<void>;
  requestPerformance({ method: 'GET', path: '/admin/commerce/shell-settings' } as Request, response, () => {
    work = measureAsync('auth.user', () => gate);
    response.emit('close');
  });
  release(); await work;
  const row = JSON.parse(logged[0]);
  assert.equal(row.outcome, 'aborted');
  assert.deepEqual(row.stages, {});
  assert.deepEqual(row.pendingStages, { 'auth.user': 1 });
  assert.equal(logged.length, 1);
});
