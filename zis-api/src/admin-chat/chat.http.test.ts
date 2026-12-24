import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../app.js';
import type { AdminUserResolution } from '../controllers/admin-inventory.controller.js';

const manager: AdminUserResolution = { status: 'authenticated', adminUserId: 'test', role:'operations_manager' };
function fixture(actor: AdminUserResolution) {
  const calls: unknown[] = [];
  const app = createApp({
    resolveAdminUserId: async () => actor,
    chatDatabase: async () => ({
      query: async (sql, params) => { calls.push({sql,params}); return { rows:[],rowCount:0 }; }
    })
  });
  return {app,calls};
}
test('a delivery driver cannot look up an order through chat',async()=>{
  const {app,calls}=fixture({...manager,role:'delivery_driver'});
  await request(app).post('/admin/chat/interpret').send({text:'פתחי הזמנה 1223'}).expect(403);
  assert.deepEqual(calls,[]);
});
test('preparing a category issues no writes',async()=>{
  const {app,calls}=fixture(manager);
  const response=await request(app).post('/admin/chat/interpret').send({text:'צרי קטגוריה בשם חג'}).expect(200);
  assert.equal(response.body.name,'חג');assert.deepEqual(calls,[]);
});
test('missing order returns 404 after an exact lookup',async()=>{
  const {app,calls}=fixture(manager);
  await request(app).post('/admin/chat/interpret').send({text:'פתחי הזמנה 1223'}).expect(404);
  assert.deepEqual(calls,[{sql:'select order_id as id from public.orders where order_number = $1 limit 2',params:['1223']}]);
});
