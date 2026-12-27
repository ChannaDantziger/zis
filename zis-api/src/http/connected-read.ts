import type { Request, Response } from 'express';
import type { AdminUserResolver } from '../controllers/admin-inventory.controller.js';
import { recordDisconnectedRead } from './request-performance.js';

/** Only for side-effect-free reads: a closed response cannot consume an authorization result. */
export async function resolveConnectedRead(request: Request, response: Response, resolve: AdminUserResolver) {
  const isDisconnected = () => response.destroyed || response.writableEnded;
  if (isDisconnected()) {
    recordDisconnectedRead('before-auth');
    return;
  }
  const identity = await resolve(request, isDisconnected);
  if (isDisconnected()) {
    recordDisconnectedRead('before-read');
    return;
  }
  return identity;
}

/** For side-effect-free GETs only, after the normal authorization check. */
export async function sendConnectedRead<T>(
  response: Response, read: () => Promise<T>, send: (value: T) => unknown = value => response.json(value),
): Promise<void> {
  if (response.destroyed || response.writableEnded) {
    recordDisconnectedRead('before-read');
    return;
  }
  const value = await read();
  if (response.destroyed || response.writableEnded) {
    recordDisconnectedRead('after-read');
    return;
  }
  send(value);
}
