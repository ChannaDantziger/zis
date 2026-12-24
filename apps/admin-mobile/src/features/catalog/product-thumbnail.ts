const MAX_EDGE = 480;
const MAX_BYTES = 200 * 1024;

// Generate once, without modifying the source or making a network request.
export async function createProductThumbnail(file: File): Promise<Blob | null> {
  if (file.size <= MAX_BYTES || typeof createImageBitmap !== 'function') return null;
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!image) return null;
  try {
    const ratio = Math.min(1, MAX_EDGE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * ratio));
    canvas.height = Math.max(1, Math.round(image.height * ratio));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.7, 0.55, 0.4]) {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', quality));
      if (blob?.type === 'image/webp' && blob.size > 0 && blob.size <= MAX_BYTES) return blob;
    }
    return null;
  } finally { image.close(); }
}
