import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../http/api-error.js';
import type { SqlClient } from '../inventory/postgres-inventory.repository.js';
import { createPostgresHomeTasksRepository } from './postgres-home-tasks.repository.js';

const taskId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';

describe('home task list', () => {
  it('reads all stages and ordered history with one snapshot query, keeps fallback and releases the client', async () => {
    const calls: string[] = [];
    let released = false;
    const first = { taskId, source: 'manual', title: 'Task 1', description: null, status: 'in_progress',
      orderId: null, version: '1', createdAt: '2026-11-10T08:00:00.000Z' };
    const entries = [{ status: 'open', note: null, createdAt: '2026-11-10T08:00:00.000Z' },
      { status: 'in_progress', note: 'Started', createdAt: '2026-11-10T09:00:00.000Z' }];
    const second = { ...first, taskId: userId, title: 'Legacy', description: 'Legacy note', status: 'closed' };
    const client = { query: async (sql: string) => {
      calls.push(sql);
      return { rows: [{ ...first, history: entries }, { ...second, history: null }] };
    }, release: () => { released = true; } } as unknown as SqlClient;
    const repository = createPostgresHomeTasksRepository(async () => client);
    assert.deepEqual(await repository.list(), [
      { ...first, history: entries },
      { ...second, history: [{ status: second.status, note: second.description, createdAt: second.createdAt }] },
    ]);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /jsonb_agg\(jsonb_build_object/);
    assert.match(calls[0], /h\.admin_task_id = t\.admin_task_id/);
    assert.match(calls[0], /order by h\.created_at, h\.admin_task_history_id/);
    assert.match(calls[0], /order by case workflow_status/);
    assert.match(calls[0], /at time zone 'UTC'/);
    assert.ok(released);
  });

  it('returns an empty list with one query and releases on both empty and failed reads', async () => {
    for (const fails of [false, true]) {
      let calls = 0, released = false;
      const client = { query: async () => {
        calls++;
        if (fails) throw new Error('fixture read failed');
        return { rows: [] };
      }, release: () => { released = true; } } as unknown as SqlClient;
      const repository = createPostgresHomeTasksRepository(async () => client);
      if (fails) await assert.rejects(repository.list(), /fixture read failed/);
      else assert.deepEqual(await repository.list(), []);
      assert.equal(calls, 1);
      assert.ok(released);
    }
  });
});

describe('home task workflow', () => {
  it('keeps a system task note and status change in one transaction with history and audit', async () => {
    const calls: Array<{ sql: string; values?: readonly unknown[] }> = [];
    const before = { taskId, source: 'system', title: 'בדיקה', description: null, status: 'open',
      orderId: null, version: '1', createdAt: '2026-11-10T08:00:00Z' };
    const client = { query: async (sql: string, values?: readonly unknown[]) => {
      calls.push({ sql, values });
      if (sql.includes('from public.admin_tasks where admin_task_id')) return { rows: [before], rowCount: 1 };
      if (sql.includes('update public.admin_tasks')) return { rows: [{ ...before, status: 'in_progress', version: '2' }], rowCount: 1 };
      if (sql.includes('from public.admin_task_history')) return { rows: [{ taskId, status: 'in_progress', note: 'נבדק', createdAt: '2026-11-10T09:00:00Z' }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    } } as unknown as SqlClient;
    const repository = createPostgresHomeTasksRepository(async () => client);
    await assert.rejects(repository.change(taskId, 'in_progress', 'נבדק', '0', userId),
      error => error instanceof ApiError && error.statusCode === 409);
    assert.equal(calls.some(call => call.sql.includes('update public.admin_tasks')), false);
    calls.length = 0;
    const result = await repository.change(taskId, 'in_progress', 'נבדק', '1', userId);
    assert.equal(result.status, 'in_progress');
    assert.equal(result.history[0].note, 'נבדק');
    assert.deepEqual(calls.find(call => call.sql.includes('update public.admin_tasks'))?.values?.slice(0, 3), [taskId, 'in_progress', 'open']);
    assert.equal(calls.filter(call => call.sql.includes('insert into public.admin_task_history')).length, 1);
    assert.equal(calls.filter(call => call.sql.includes('insert into public.admin_audit_log')).length, 1);
    assert.equal(calls.at(-1)?.sql, 'commit');
  });
});
