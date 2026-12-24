import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { resolveConnectedRead, sendConnectedRead } from './connected-read.js';
import { requestPerformance } from './request-performance.js';

test('a closed read skips data access, while a live read sends its result', async () => {
  let calls = 0, sent: unknown;
  const res = { destroyed: true, writableEnded: false, json: (value: unknown) => { sent = value; } };
  const read = async () => { calls++; return 42; };
  await sendConnectedRead(res as unknown as Response, read);
  assert.equal(calls, 0);
  res.destroyed = false;
  await sendConnectedRead(res as unknown as Response, read);
  assert.equal(calls, 1); assert.equal(sent, 42);
  res.writableEnded = true;
  await sendConnectedRead(res as unknown as Response, read);
  assert.equal(calls, 1);
});

test('disconnect while read is in progress does not send or interrupt work; live read errors still propagate', async () => {
  let sent = false;
  const res = { destroyed: false, writableEnded: false, json: () => { sent = true; } };
  await sendConnectedRead(res as unknown as Response, async () => { res.destroyed = true; return 1; });
  assert.equal(sent, false);
  res.destroyed = false;
  await assert.rejects(sendConnectedRead(res as unknown as Response, async () => { throw new Error('fixture error'); }), /fixture error/);
});

test('read skipped after request close produces a correlated safe diagnostic', async t => {
  const logs: string[] = [];
  t.mock.method(console, 'info', (line: string) => logs.push(line));
  const emitter = Object.assign(new EventEmitter(), { destroyed: false, statusCode: 200, writableEnded: false,
    locals: { requestId: 'fixture-id' }, json: () => {} });
  let read!: Promise<void>;
  requestPerformance({ method: 'GET', path: '/admin/home/tasks' } as Request, emitter as unknown as Response, () => {
    emitter.destroyed = true;
    emitter.emit('close');
    read = sendConnectedRead(emitter as unknown as Response, async () => { throw new Error('must not load private data'); });
  });
  await read;
  assert.equal(logs.length, 2);
  assert.equal(JSON.parse(logs[0]).outcome, 'aborted');
  assert.deepEqual(JSON.parse(logs[1]), { event: 'request-read-disconnected', requestId: 'fixture-id',
    route: '/admin/home/tasks', phase: 'before-read' });
});

test('closed response skips auth entirely; active unauthorized reads retain their failure status', async () => {
  const res = { destroyed: true, writableEnded: false };
  let calls = 0;
  const resolve = async () => { calls++; return { status: 'unauthenticated' as const }; };
  const req = { method: 'GET', path: '/admin/home/orders' } as Request;
  assert.equal(await resolveConnectedRead(req, res as Response, resolve), undefined);
  assert.equal(calls, 0);
  res.destroyed = false;
  assert.deepEqual(await resolveConnectedRead(req, res as Response, resolve), { status: 'unauthenticated' });
  assert.equal(calls, 1);
});
