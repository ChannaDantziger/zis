import test from 'node:test';
import assert from 'node:assert/strict';
import { createIcreditClient, readIcreditConfig, type IcreditConfig } from './icredit-client.js';

const config: IcreditConfig = {
  mode: 'test', groupPrivateToken: '00000000-0000-4000-8000-000000000001',
  publicApiUrl: 'https://api.example.invalid', ipnSecret: 'synthetic-secret-at-least-32-characters',
};
const order = { orderId: '00000000-0000-4000-8000-000000000002', orderNumber: '1000',
  amount: '52.00', email: 'a@example.invalid', name: 'Example' };
const response = { Status: 0, PrivateSaleToken: '00000000-0000-4000-8000-000000000003',
  URL: 'https://testicredit.rivhit.co.il/payment/PaymentItems.aspx?Token=synthetic' };

test('configuration is disabled until complete and rejects insecure callback origins', () => {
  assert.equal(readIcreditConfig({}), null);
  assert.throws(() => readIcreditConfig({ ICREDIT_MODE: 'test' }), /Incomplete/);
  assert.throws(() => readIcreditConfig({ ICREDIT_MODE: 'test', ICREDIT_GROUP_PRIVATE_TOKEN: config.groupPrivateToken,
    ICREDIT_PUBLIC_API_URL: 'http://api.example.invalid/', ICREDIT_IPN_SECRET: config.ipnSecret }), /HTTPS/);
  assert.throws(() => readIcreditConfig({ ICREDIT_MODE: 'test', ICREDIT_GROUP_PRIVATE_TOKEN: config.groupPrivateToken,
    ICREDIT_PUBLIC_API_URL: 'store.example.invalid/apiu', ICREDIT_IPN_SECRET: config.ipnSecret }), /ICREDIT_PUBLIC_API_URL must be/);
  assert.throws(() => readIcreditConfig({ ICREDIT_MODE: 'production', ICREDIT_GROUP_PRIVATE_TOKEN: config.groupPrivateToken,
    ICREDIT_PUBLIC_API_URL: 'https://api.example.invalid/', ICREDIT_IPN_SECRET: config.ipnSecret }), /explicit enablement/);
  assert.equal(readIcreditConfig({ ICREDIT_MODE: 'test', ICREDIT_GROUP_PRIVATE_TOKEN: config.groupPrivateToken,
    ICREDIT_PUBLIC_API_URL: 'https://store.example.invalid/api', ICREDIT_IPN_SECRET: config.ipnSecret })?.publicApiUrl,
  'https://store.example.invalid/api');
});

test('GetUrl uses server order amount and GET notification without any card fields', async () => {
  let sent: Record<string, unknown> = {};
  const request = async (url: string | URL | Request, options?: RequestInit) => {
    assert.equal(String(url), 'https://testicredit.rivhit.co.il/API/PaymentPageRequest.svc/GetUrl');
    sent = JSON.parse(String(options?.body));
    return Response.json(response);
  };
  const page = await createIcreditClient(config, request as typeof fetch).getUrl(order,
    'https://api.example.invalid/payments/icredit/ipn?paymentId=synthetic');
  assert.equal(page.url, response.URL);
  assert.equal(sent.IPNMethod, 2);
  assert.equal(sent.RedirectURL, 'https://api.example.invalid/payment/return');
  assert.equal(sent.IPNFailureURL, 'https://api.example.invalid/payments/icredit/failed?paymentId=synthetic');
  assert.equal(sent.GroupPrivateToken, config.groupPrivateToken);
  assert.deepEqual(sent.Items, [{ UnitPrice: 52, Quantity: 1, Description: 'הזמנה 1000' }]);
  assert.equal(JSON.stringify(sent).includes('CardNumber'), false);
});

test('payment page from another host and unverified sale are rejected', async () => {
  const hostile = async () => Response.json({ ...response, URL: 'https://evil.example.invalid/pay' });
  await assert.rejects(createIcreditClient(config, hostile as typeof fetch).getUrl(order, 'https://api.example.invalid/ipn'),
    { code: 'PAYMENT_PROVIDER_INVALID' });
  const verify = async (_url: string | URL | Request, options?: RequestInit) => {
    assert.equal(JSON.parse(String(options?.body)).TotalAmount, 52);
    return Response.json({ Status: 'NOTVERIFIED' });
  };
  assert.equal(await createIcreditClient(config, verify as typeof fetch).verify(
    '00000000-0000-4000-8000-000000000004', '52.00'), false);
});
