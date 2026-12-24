// Diagnostics are opt-in per browser tab. Never log tokens, dates, request bodies or URLs.
const ROUTES = new Set(['/admin/home/orders', '/admin/home/tasks', '/admin/dashboard', '/admin/notifications/unread-count', '/admin/commerce/settings', '/admin/commerce/shell-settings', '/admin/products']);
export function performanceEnabled(): boolean {
  try { return sessionStorage.getItem('zis_performance') === '1'; } catch { return false; }
}
export function startApiTiming(path: string, method: string) {
  const route = path.split('?')[0];
  if (method.toUpperCase() !== 'GET' || !ROUTES.has(route) || !performanceEnabled()) return undefined;
  const start = performance.now();
  let headersAt: number | undefined, status: number | undefined, requestId: string | undefined;
  return {
    headers(response: Response) {
      headersAt = performance.now();
      status = response.status;
      // Accept only the server-generated UUID format.
      const id = response.headers.get('X-Request-Id');
      if (id && /^[0-9a-f-]{36}$/i.test(id)) requestId = id;
    },
    finish(outcome: 'success' | 'failed') {
      const end = performance.now();
      console.info('[zis-performance]', { event: 'api', route, requestId, status, outcome,
        headersMs: headersAt === undefined ? undefined : round(headersAt - start),
        bodyAndDecodeMs: headersAt === undefined ? undefined : round(end - headersAt),
        totalMs: round(end - start) });
    },
  };
}
export function round(value: number): number { return Math.round(value * 10) / 10; }
