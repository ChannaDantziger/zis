// Local, read-only dry run. Pass files or directories explicitly. Never connects to Storage or the DB.
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import sharp from 'sharp';
import { imageVariants } from '../dist/storage/image-variants.js';

const sourcePaths = process.argv.slice(2);
if (!sourcePaths.length) throw Error('Pass a local image directory or image files');
const files = [];
for (const path of sourcePaths) {
  if ((await stat(path)).isDirectory()) {
    for (const item of await readdir(path, { withFileTypes: true })) {
      if (item.isFile() && /\.(png|jpe?g|webp)$/i.test(item.name)) files.push(join(path, item.name));
    }
  } else files.push(path);
}

async function quality(source, output) {
  const { width, height } = await sharp(output).metadata();
  const pixels = (input) => sharp(input).autoOrient().resize(width, height, { fit: 'fill' })
    .flatten({ background: 'white' }).toColourspace('srgb').raw().toBuffer();
  const reference = await pixels(source);
  const decoded = await pixels(output);
  let squared = 0;
  for (let i = 0; i < decoded.length; i++) squared += (reference[i] - decoded[i]) ** 2;
  return { bytes: output.length, width, height, psnrDb: (10 * Math.log10(255 ** 2 * decoded.length / squared)).toFixed(2) };
}

for (const path of files) {
  try {
    const source = await readFile(path);
    const type = (await sharp(source).metadata()).format;
    const { large, small } = await imageVariants(source, 'image/' + type);
    console.log(JSON.stringify({ file: basename(path), originalBytes: source.length,
      web: await quality(source, large), thumbnail: await quality(source, small) }));
  } catch (error) {
    console.error(basename(path), error.message);
    process.exitCode = 1;
  }
}
