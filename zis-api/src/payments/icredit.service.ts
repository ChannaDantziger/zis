import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../http/api-error.js';
import type { SqlClient, SqlClientFactory } from '../inventory/postgres-inventory.repository.js';
import { aggregateOrderStock, readBundleStockLines } from '../commerce/order-stock.js';
import { createIcreditClient, type IcreditConfig } from './icredit-client.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
interface OrderRow extends Record<string, unknown> {
  order_id: string; order_number: string; total: string; customer_email: string; customer_name: string;
  status: string; payment_status: string; is_test: boolean;
}
interface PaymentRow extends Record<string, unknown> {
  payment_id: string; order_id: string; amount: string; status: string; provider_transaction_id: string | null;
  provider_payload: { url?: string } | null;
}
interface StockRow extends Record<string, unknown> { product_id: string; product_variant_id: string | null; quantity_sets: number; set_size_snapshot: number | null }
interface StockTotal { product_id: string; product_variant_id: string | null; quantity: number }

export function createIcreditService(factory: SqlClientFactory, config: IcreditConfig, client = createIcreditClient(config), inventoryEnabled = true) {
  async function start(token: unknown) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new ApiError(404, 'NOT_FOUND', 'Order unavailable');
    const db = await factory();
    try {
      await db.query('begin');
      const settings = await db.query<{ store_open: boolean; lock_mode: string }>(
        `select store_open, lock_mode from public.store_settings where store_setting_id = 1 for share`);
      if (!settings.rows[0]?.store_open || settings.rows[0].lock_mode !== 'open') {
        throw new ApiError(409, 'STORE_CLOSED', 'Store is closed for orders');
      }
      const result = await db.query<OrderRow>(`select o.order_id,o.order_number,o.total::text,o.customer_email,o.customer_name,o.status,o.payment_status,o.is_test
        from public.order_confirmation_tokens t join public.orders o on o.order_id=t.order_id
        where t.token_hash=$1 and t.revoked_at is null and t.expires_at>now() for update of o`,
      [createHash('sha256').update(token).digest('hex')]);
      const order = result.rows[0];
      if (!order || order.is_test) throw new ApiError(404, 'NOT_FOUND', 'Order unavailable');
      if (order.payment_status === 'paid') { await db.query('commit'); return { status: 'paid' as const }; }
      if (order.status !== 'ordered' || order.payment_status !== 'pending') throw new ApiError(409, 'INVALID_PAYMENT_STATE', 'Order is not payable');
      const existing = await db.query<PaymentRow>(`select payment_id,order_id,amount::text,status,provider_transaction_id,provider_payload
        from public.payments where order_id=$1 and provider='icredit' and status='pending' order by created_at desc limit 1`, [order.order_id]);
      if (existing.rows[0]) {
        const url = existing.rows[0].provider_payload?.url;
        if (!url) throw new ApiError(503, 'PAYMENT_SETUP_INCOMPLETE', 'Payment page is not ready');
        await db.query('commit');
        return { status: 'pending' as const, url };
      }
      const other = await db.query(`select payment_id from public.payments where order_id=$1 and status in ('pending','authorized','paid')`, [order.order_id]);
      if (other.rows.length) throw new ApiError(409, 'PAYMENT_ALREADY_STARTED', 'Payment has already started');
      const created = await db.query<{ payment_id: string }>(`insert into public.payments(order_id,provider,amount,status)
        values($1,'icredit',$2,'pending') returning payment_id`, [order.order_id, order.total]);
      const paymentId = created.rows[0].payment_id;
      const signature = sign(paymentId, config.ipnSecret);
      const ipnUrl = `${config.publicApiUrl}/payments/icredit/ipn?paymentId=${paymentId}&signature=${signature}`;
      const page = await client.getUrl({
        orderId: order.order_id, orderNumber: order.order_number, amount: order.total,
        email: order.customer_email, name: order.customer_name,
      }, ipnUrl);
      await db.query(`update public.payments set provider_payload=$2::jsonb where payment_id=$1`,
        [paymentId, JSON.stringify({ url: page.url, privateSaleToken: page.privateSaleToken })]);
      await db.query('commit');
      return { status: 'pending' as const, url: page.url };
    } catch (error) { await db.query('rollback'); throw error; }
    finally { db.release?.(); }
  }

  async function receiveIpn(query: Record<string, unknown>) {
    const paymentId = signedPaymentId(query, config.ipnSecret);
    const saleId = query.SaleId;
    if (typeof saleId !== 'string' || !UUID.test(saleId)) throw new ApiError(400, 'INVALID_IPN', 'Unsupported payment notification');
    const db = await factory();
    try {
      const result = await db.query<PaymentRow>(`select payment_id,order_id,amount::text,status,provider_transaction_id,provider_payload
        from public.payments where payment_id=$1 and provider='icredit'`, [paymentId]);
      const payment = result.rows[0];
      if (!payment) throw new ApiError(404, 'NOT_FOUND', 'Payment unavailable');
      if (payment.status === 'paid' && payment.provider_transaction_id === saleId) return;
      if (payment.status !== 'pending') throw new ApiError(409, 'INVALID_PAYMENT_STATE', 'Payment changed');
      if (!await client.verify(saleId, payment.amount)) throw new ApiError(403, 'PAYMENT_NOT_VERIFIED', 'Payment was not verified');
      await db.query('begin');
      const orders = await db.query<OrderRow>(`select order_id,order_number,total::text,customer_email,customer_name,status,payment_status,is_test
        from public.orders where order_id=$1 for update`, [payment.order_id]);
      const order = orders.rows[0];
      const locked = await db.query<PaymentRow>(`select payment_id,order_id,amount::text,status,provider_transaction_id,provider_payload
        from public.payments where payment_id=$1 for update`, [paymentId]);
      const current = locked.rows[0];
      if (current.status === 'paid' && current.provider_transaction_id === saleId) { await db.query('commit'); return; }
      if (!order || order.is_test || order.status !== 'ordered' || order.payment_status !== 'pending'
        || current.status !== 'pending' || order.total !== current.amount) throw new ApiError(409, 'PAYMENT_REVIEW_REQUIRED', 'Payment requires review');
      let stock: StockTotal[] = [];
      let available = false;
      if (inventoryEnabled) try {
        stock = await readStock(db, order.order_id);
        available = await lockAndCheckStock(db, stock);
      } catch (error) {
        if (!(error instanceof ApiError && error.code === 'ORDER_ITEM_UNITS_MISSING')) throw error;
      }
      if (available) await consumeStock(db, stock, order.order_id);
      const ready = !inventoryEnabled || available;
      await db.query(`update public.payments set status='paid',provider_transaction_id=$2,updated_at=now(),
        provider_payload=coalesce(provider_payload,'{}'::jsonb)||jsonb_build_object('inventoryConsumed',$3::boolean)
        where payment_id=$1`, [paymentId, saleId, available]);
      await db.query(`update public.orders set payment_status='paid',payment_confirmed_at=now(),updated_at=clock_timestamp()
        where order_id=$1`, [order.order_id]);
      await db.query(`insert into public.order_status_history(order_id,from_status,to_status,note)
        values($1,'ordered','ordered',$2)`, [order.order_id,
        !inventoryEnabled ? 'תשלום iCredit אומת; ניהול המלאי מושהה' : available ? 'תשלום iCredit אומת; המלאי הופחת' : 'תשלום iCredit אומת; נדרש טיפול מנהל בחוסר מלאי']);
      await db.query(`insert into public.admin_notifications(admin_user_id,notification_type,title,body,order_id)
        select admin_user_id,$2,$3,$4,$1
        from public.admin_users where status='active' and role='operations_manager'`,
      [order.order_id, ready ? 'new_order' : 'inventory_risk',
        ready ? 'הזמנה חדשה שולמה' : 'הזמנה שולמה — חוסר מלאי',
        ready ? 'התשלום אומת; אפשר להתחיל הכנה' : 'נדרש טיפול מנהל לפני הכנה']);
      await db.query('commit');
    } catch (error) { await db.query('rollback'); throw error; }
    finally { db.release?.(); }
  }
  async function receiveFailure(query: Record<string, unknown>) {
    signedPaymentId(query, config.ipnSecret);
    // A declined charge keeps the same hosted page available for another attempt.
  }
  return { start, receiveIpn, receiveFailure };
}

function signedPaymentId(query: Record<string, unknown>, secret: string) {
  const paymentId = query.paymentId;
  const signature = query.signature;
  if (typeof paymentId !== 'string' || !UUID.test(paymentId) || typeof signature !== 'string'
    || !validSignature(paymentId, signature, secret)) throw new ApiError(403, 'INVALID_IPN', 'Invalid notification');
  return paymentId;
}
function sign(paymentId: string, secret: string) {
  return createHmac('sha256', secret).update(paymentId).digest('hex');
}
function validSignature(paymentId: string, signature: string, secret: string) {
  if (!/^[0-9a-f]{64}$/.test(signature)) return false;
  return timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(paymentId, secret), 'hex'));
}
async function readStock(db: SqlClient, orderId: string): Promise<StockTotal[]> {
  const items = await db.query<StockRow>(`select product_id,product_variant_id,quantity_sets,set_size_snapshot
    from public.order_items where order_id=$1`, [orderId]);
  return aggregateOrderStock([...items.rows, ...await readBundleStockLines(db, orderId)]);
}
async function lockAndCheckStock(db: SqlClient, stock: StockTotal[]) {
  if (!stock.length) return false;
  let available = true;
  for (const line of stock) {
    const row = line.product_variant_id
      ? await db.query<{ stock: number }>(`select available_sets as stock from public.product_variants where product_variant_id=$1 for update`, [line.product_variant_id])
      : await db.query<{ stock: number }>(`select available_items as stock from public.products where product_id=$1 for update`, [line.product_id]);
    if (!row.rows[0] || row.rows[0].stock < line.quantity) available = false;
  }
  return available;
}
async function consumeStock(db: SqlClient, stock: StockTotal[], orderId: string) {
  for (const line of stock) {
    const row = line.product_variant_id
      ? await db.query<{ after: number }>(`update public.product_variants set available_sets=available_sets-$2
          where product_variant_id=$1 and available_sets >= $2 returning available_sets as after`, [line.product_variant_id, line.quantity])
      : await db.query<{ after: number }>(`update public.products set available_items=available_items-$2
          where product_id=$1 and available_items >= $2 returning available_items as after`, [line.product_id, line.quantity]);
    if (!row.rows[0]) throw new ApiError(409, 'STOCK_UNAVAILABLE', 'Stock changed during payment');
    await db.query(`insert into public.inventory_movements(product_id,product_variant_id,order_id,movement_type,stock_before,stock_after,reason)
      values($1,$2,$3,'sale',$4,$5,'תשלום iCredit מאומת')`,
    [line.product_id, line.product_variant_id, orderId, row.rows[0].after + line.quantity, row.rows[0].after]);
  }
}
