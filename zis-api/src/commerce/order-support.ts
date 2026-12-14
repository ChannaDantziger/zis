export const ORDER_SUPPORT_PHONE_KEY = 'order_support_phone';
export const ORDER_SUPPORT_EMAIL_KEY = 'order_support_email';
export const ORDER_SUPPORT_WHATSAPP_KEY = 'order_support_whatsapp';

export function readOrderSupport(values: ReadonlyMap<string, unknown>) {
  const phone = values.get(ORDER_SUPPORT_PHONE_KEY);
  const email = values.get(ORDER_SUPPORT_EMAIL_KEY);
  const whatsapp = values.get(ORDER_SUPPORT_WHATSAPP_KEY);
  return {
    orderSupportPhone: isOrderSupportPhone(phone) ? phone : null,
    orderSupportEmail: isOrderSupportEmail(email) ? email : null,
    orderSupportWhatsapp: isOrderSupportWhatsapp(whatsapp) ? whatsapp : null,
  };
}

export function isOrderSupportWhatsapp(value: unknown): value is string {
  return isOrderSupportPhone(value) && /^\+?[1-9]\d{6,14}$/.test(value.replace(/[ ()-]/g, ''));
}

export function isOrderSupportPhone(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 40 && /^\+?[\d ()-]+$/.test(value)
    && /^\+?\d{3,15}$/.test(value.replace(/[ ()-]/g, ''));
}

export function isOrderSupportEmail(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 254 && /^[A-Z0-9.!#$%&'*+/=^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+$/i.test(value);
}
