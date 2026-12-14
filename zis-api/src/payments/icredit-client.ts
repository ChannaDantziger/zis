import { ApiError } from '../http/api-error.js';

export interface IcreditConfig {
  mode: 'test' | 'production';
  groupPrivateToken: string;
  publicApiUrl: string;
  ipnSecret: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const API_PATH = '/API/PaymentPageRequest.svc/';

export function readIcreditConfig(settings: Record<string, string | undefined>): IcreditConfig | null {
  const mode = settings.ICREDIT_MODE;
  const groupPrivateToken = settings.ICREDIT_GROUP_PRIVATE_TOKEN;
  const publicApiUrl = settings.ICREDIT_PUBLIC_API_URL;
  const ipnSecret = settings.ICREDIT_IPN_SECRET;
  if (!mode && !groupPrivateToken && !publicApiUrl && !ipnSecret) return null;
  if ((mode !== 'test' && mode !== 'production') || !groupPrivateToken || !UUID.test(groupPrivateToken)
    || !publicApiUrl || !ipnSecret || ipnSecret.length < 32) {
    throw new Error('Incomplete iCredit configuration');
  }
  if (mode === 'production' && settings.ICREDIT_LIVE_ENABLED !== 'true') {
    throw new Error('Live iCredit payments require explicit enablement');
  }
  let url: URL;
  try { url = new URL(publicApiUrl); }
  catch { throw new Error('ICREDIT_PUBLIC_API_URL must be an HTTPS API base URL'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash
    || !['/', '/api', '/api/'].includes(url.pathname)) {
    throw new Error('ICREDIT_PUBLIC_API_URL must be an HTTPS API base URL');
  }
  return { mode, groupPrivateToken, publicApiUrl: url.origin + (url.pathname.startsWith('/api') ? '/api' : ''), ipnSecret };
}

export function createIcreditClient(config: IcreditConfig, request: typeof fetch = fetch) {
  const host = config.mode === 'test' ? 'testicredit.rivhit.co.il' : 'icredit.rivhit.co.il';
  async function post(method: 'GetUrl' | 'Verify', body: Record<string, unknown>) {
    let response: Response;
    try {
      response = await request(`https://${host}${API_PATH}${method}`, {
        method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new ApiError(503, 'PAYMENT_PROVIDER_UNAVAILABLE', 'iCredit is unavailable');
    }
    if (!response.ok) throw new ApiError(503, 'PAYMENT_PROVIDER_UNAVAILABLE', 'iCredit rejected the request');
    try { return await response.json() as Record<string, unknown>; }
    catch { throw new ApiError(503, 'PAYMENT_PROVIDER_INVALID', 'Invalid iCredit response'); }
  }
  return {
    async getUrl(order: { orderId: string; orderNumber: string; amount: string; email: string; name: string }, ipnUrl: string) {
      const body = {
        GroupPrivateToken: config.groupPrivateToken,
        Items: [{ UnitPrice: Number(order.amount), Quantity: 1, Description: `הזמנה ${order.orderNumber}` }],
        CustomerLastName: order.name.slice(0, 30),
        EmailAddress: order.email,
        RedirectURL: `${new URL(config.publicApiUrl).origin}/payment/return`,
        IPNURL: ipnUrl, IPNFailureURL: ipnUrl.replace('/ipn?', '/failed?'), IPNMethod: 2,
        PriceIncludeVAT: true, Currency: 1, SaleType: 1,
        RequestReference: order.orderId,
      };
      const result = await post('GetUrl', body);
      let url: URL | null = null;
      try { if (typeof result.URL === 'string') url = new URL(result.URL); } catch { /* reject below */ }
      if (result.Status !== 0 || !url || url.protocol !== 'https:' || url.hostname !== host
        || url.port || url.username || url.password || !url.pathname.startsWith('/payment/')
        || typeof result.PrivateSaleToken !== 'string' || !UUID.test(result.PrivateSaleToken)) {
        throw new ApiError(503, 'PAYMENT_PROVIDER_INVALID', 'Invalid iCredit payment page');
      }
      return { url: url.href, privateSaleToken: result.PrivateSaleToken };
    },
    async verify(saleId: string, amount: string) {
      const result = await post('Verify', {
        GroupPrivateToken: config.groupPrivateToken, SaleId: saleId, TotalAmount: Number(amount),
      });
      return result.Status === 'VERIFIED';
    },
  };
}
