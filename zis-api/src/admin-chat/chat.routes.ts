import express, { Router } from 'express';
import type { AdminUserResolver } from '../controllers/admin-inventory.controller.js';
import type { SqlClientFactory } from '../inventory/postgres-inventory.repository.js';
import { ApiError } from '../http/api-error.js';
import { interpret, transcribe } from './chat.service.js';

export function adminChatRouter(resolve:AdminUserResolver,factory:SqlClientFactory) {
  const router=Router();
  router.use(async (req,res,next)=>{
    res.set('Cache-Control','no-store');
    const actor=await resolve(req);
    if(actor.status==='unauthenticated') throw new ApiError(401,'AUTHENTICATION_REQUIRED','נדרשת התחברות');
    if(actor.status==='forbidden'||actor.role!=='operations_manager') throw new ApiError(403,'FORBIDDEN','נדרשת הרשאת ניהול');
    next();
  });
  router.post('/interpret',async(req,res)=>{
    const text=req.body?.text;
    if(typeof text!=='string'||!text.trim()||text.length>1200) throw new ApiError(400,'INVALID_INPUT','יש לכתוב בקשה קצרה');
    const intent=await interpret(text.trim());
    if(!('number' in intent)){res.json(intent);return;}
    const client=await factory();
    try {
      const result=await client.query<{id:string}>('select order_id as id from public.orders where order_number = $1 limit 2',[intent.number]);
      if(result.rows.length!==1) throw new ApiError(404,'ORDER_NOT_FOUND','לא נמצאה הזמנה תואמת. בדקי את המספר.');
      res.json({...intent,orderId:result.rows[0].id});
    } finally {client.release?.();}
  });
  router.post('/transcribe',express.raw({type:['audio/webm','audio/mp4','audio/ogg'],limit:'4mb'}),async(req,res)=>{
    if(!Buffer.isBuffer(req.body)||!req.body.length) throw new ApiError(400,'INVALID_AUDIO','נדרשת הקלטה קצרה');
    res.json(await transcribe(req.body,(req.get('Content-Type')??'').split(';')[0]));
  });
  return router;
}
