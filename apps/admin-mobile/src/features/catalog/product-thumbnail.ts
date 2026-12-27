import { request } from '../../shared/api/http-client.js';
import { adminSessionStore } from '../../stores/admin-session.store.js';

const uploads = new WeakMap<File, string>();
export const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

async function render(image: ImageBitmap, edge: number, bytes: number) {
  const ratio = Math.min(1, edge / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * ratio));
  canvas.height = Math.max(1, Math.round(image.height * ratio));
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.88, 0.8, 0.72, 0.64, 0.56]) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
    if (!blob || blob.type !== 'image/webp' || !blob.size) return null;
    if (blob.size <= bytes) return blob;
  }
  return null;
}

export async function createImageVariants(file: File) {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try {
      const web = await render(image, 1600, 400_000);
      const thumbnail = await render(image, 480, 80_000);
      return web && thumbnail ? { web, thumbnail } : null;
    } finally { image.close(); }
  } catch { return null; }
}

export async function uploadImage(file: File, gallery = false, current = () => true) {
  const session = adminSessionStore.accessToken;
  const key = uploads.get(file) ?? crypto.randomUUID();
  uploads.set(file, key);
  const pair = typeof createImageBitmap === 'function' ? await createImageVariants(file) : null;
  if (!current() || session !== adminSessionStore.accessToken) throw new Error('העלאת התמונה בוטלה');
  const body = pair ? new Blob([pair.web, pair.thumbnail], { type: 'application/octet-stream' }) : file;
  return request<{ storagePath: string; url: string }>(
    gallery ? '/admin/event-gallery/media/variants/upload' : '/admin/media/variants/upload', {
      method: 'POST', body,
      headers: { 'Content-Type': body.type, 'X-File-Name': 'display.webp', 'Idempotency-Key': key },
    });
}
