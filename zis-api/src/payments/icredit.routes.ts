import { Router } from 'express';
import type { createIcreditService } from './icredit.service.js';
import { ApiError } from '../http/api-error.js';

type Service = ReturnType<typeof createIcreditService>;

export function createIcreditRouter(service: Service | null): Router {
  const router = Router();
  router.post('/orders/payment', async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (!service) throw new ApiError(503, 'PAYMENT_NOT_CONFIGURED', 'Payment is unavailable');
    const token = request.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
    response.json(await service.start(token));
  });
  router.get('/payments/icredit/ipn', async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (!service) throw new ApiError(503, 'PAYMENT_NOT_CONFIGURED', 'Payment is unavailable');
    try {
      await service.receiveIpn(request.query);
      console.info(JSON.stringify({ event: 'ICREDIT_IPN_ACCEPTED', requestId: response.locals.requestId }));
    } catch (error) {
      console.warn(JSON.stringify({ event: 'ICREDIT_IPN_REJECTED', requestId: response.locals.requestId,
        code: error instanceof ApiError ? error.code : 'INTERNAL_ERROR' }));
      throw error;
    }
    response.sendStatus(200);
  });
  router.get('/payments/icredit/failed', async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    if (!service) throw new ApiError(503, 'PAYMENT_NOT_CONFIGURED', 'Payment is unavailable');
    await service.receiveFailure(request.query);
    response.sendStatus(200);
  });
  return router;
}
