import type { StoreStatus } from '../store-status';
import { apiRequest } from './http-client';

// Public, parameter-free status only. A checkout opened after a completed read
// always revalidates, even if the banner still has fresh React Query data.
let inFlight: Promise<StoreStatus> | undefined;

export function readStoreStatus(): Promise<StoreStatus> {
  if (!inFlight) {
    inFlight = apiRequest<StoreStatus>('/store-status', {
      cache: 'no-store', signal: AbortSignal.timeout(15_000),
    }).finally(() => { inFlight = undefined; });
  }
  return inFlight;
}
