import sharp from 'sharp';
import { ApiError } from '../http/api-error.js';
import { MAX_THUMBNAIL_BYTES, MAX_WEB_BYTES } from '../contracts/media.contracts.js';
import { validateImageSignature } from './image-signature.js';

const limits = { limitInputPixels: 40_000_000, failOn: 'warning' } as const;
const web = { edge: 1600, bytes: MAX_WEB_BYTES };
const thumbnail = { edge: 480, bytes: MAX_THUMBNAIL_BYTES };

function invalid() {
  return new ApiError(400, 'INVALID_MEDIA_CONTENT', 'לא ניתן לעבד את התמונה. בחרו תמונה תקינה עד 40 מגה־פיקסל');
}

async function encode(source: Buffer, target: typeof web) {
  const pipeline = sharp(source, limits).autoOrient()
    .resize(target.edge, target.edge, { fit: 'inside', withoutEnlargement: true });
  for (const quality of [88, 80, 72, 64, 56]) {
    const result = await pipeline.clone().webp({ quality, alphaQuality: 100 }).toBuffer();
    if (result.length <= target.bytes) return result;
  }
  throw new ApiError(422, 'IMAGE_TOO_COMPLEX', 'לא ניתן לעמוד ביעד המשקל. נסו תמונה בגודל קטן יותר');
}

async function checkVariant(bytes: Buffer, target: typeof web) {
  if (!bytes.length || bytes.length > target.bytes) throw invalid();
  validateImageSignature('image/webp', bytes);
  const image = sharp(bytes, limits);
  const info = await image.metadata();
  if (info.format !== 'webp' || info.width > target.edge || info.height > target.edge ||
      (info.pages ?? 1) > 1 || info.exif || info.xmp || info.iptc || (info.orientation ?? 1) !== 1) throw invalid();
  await image.stats();
  return info;
}

export async function imageVariants(content: Buffer, type: string) {
  try {
    if (type === 'application/octet-stream') {
      // Two complete WebP files in Web then thumbnail order. RIFF sizes exclude the first 8 bytes.
      if (content.length < 24) throw invalid();
      const offset = content.readUInt32LE(4) + 8;
      if (offset < 12 || offset + 12 > content.length || content.readUInt32LE(offset + 4) + offset + 8 !== content.length) throw invalid();
      const large = content.subarray(0, offset);
      const small = content.subarray(offset);
      const a = await checkVariant(large, web);
      const b = await checkVariant(small, thumbnail);
      if (b.width > a.width || b.height > a.height ||
          Math.abs(a.width * b.height - a.height * b.width) > Math.max(a.width, a.height)) throw invalid();
      return { large, small };
    }
    validateImageSignature(type, content);
    const info = await sharp(content, limits).metadata();
    if ((info.pages ?? 1) > 1 || type !== 'image/' + info.format) throw invalid();
    return { large: await encode(content, web), small: await encode(content, thumbnail) };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw invalid();
  }
}
