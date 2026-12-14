-- Prepare only. The owner must review and apply through the approved database workflow.
-- Prevent duplicate live iCredit attempts for an order and replay of a sale across orders.
create unique index if not exists payments_icredit_active_order_unique
  on public.payments(order_id)
  where provider = 'icredit' and status in ('pending', 'authorized', 'paid');

create unique index if not exists payments_icredit_sale_unique
  on public.payments(provider_transaction_id)
  where provider = 'icredit' and provider_transaction_id is not null;
