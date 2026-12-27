// Run from the API workspace with its normal server configuration and compiled code.
// Dry run by default. Never changes rows, overwrites a file or removes a source.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readServerConfig } from '../dist/config/server-config.js';
import { createPostgresClientFactory, createPostgresPool } from '../dist/infrastructure/postgres.js';
import { createPostgresAdminCatalogRepository } from '../dist/catalog/postgres-admin-catalog.repository.js';
import sharp from 'sharp';
import { createSupabaseServerClient } from '../dist/auth/supabase.client.js';
import { EVENT_GALLERY_BUCKET, gallerySidecars, MAX_SOURCE_BYTES } from '../dist/contracts/media.contracts.js';
import { imageVariants } from '../dist/storage/image-variants.js';

async function main() {
  const args = process.argv.slice(2);
  const apply = args[0] === '--apply';
  if (apply) args.shift();
  if (args.length !== 1 || !args[0] || args[0].startsWith('-')) throw Error('Expected [--apply] <private-backup-directory>');
  const directory = args[0];
  const client = createSupabaseServerClient();
  const storage = client.storage.from(EVENT_GALLERY_BUCKET);
  const { databaseUrl } = readServerConfig();
  if (!databaseUrl) throw Error('Missing database connection');
  const pool = createPostgresPool({ connectionString: databaseUrl, max: 1 });
  try {
    const repository = createPostgresAdminCatalogRepository(createPostgresClientFactory(pool));
    const images = await repository.listGallery();
    await prepareGallery(storage, images, directory, apply);
  } finally {
    await pool.end();
  }
}

export async function prepareGallery(storage, data, directory, apply = false) {
  await mkdir(directory, { recursive:true });
  let legacy = 0;
  for (const row of data) {
    const source = row.storagePath;
    const paths = gallerySidecars(source);
    if (!paths) {
      if (!source.endsWith('.pair.webp')) throw Error('Unrecognized legacy image path');
      continue;
    }
    const { data: blob, error: failed } = await storage.download(source);
    if (failed || !blob || blob.size > MAX_SOURCE_BYTES) throw Error('Cannot read legacy image');
    const original = Buffer.from(await blob.arrayBuffer());
    const format = (await sharp(original, {limitInputPixels:40_000_000}).metadata()).format;
    const pair = await imageVariants(original, 'image/' + format);
    const hash = createHash('sha256').update(original).digest('hex');
    const backup = join(directory, hash + '.' + format);
    if (!apply) {
      try { await writeFile(backup, original, {flag:'wx',mode:0o600}); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    if (!(await readFile(backup)).equals(original)) throw Error('Backup mismatch');
    if (apply) {
      await save(storage, paths.thumbnail, pair.small);
      await save(storage, paths.web, pair.large);
    }
    legacy++;
    console.log(row.imageId, hash, original.length, pair.large.length, pair.small.length);
  }
  console.log(apply ? 'verified' : 'backed up', legacy, 'of', data.length);
}

async function save(storage, path, content) {
  const { error } = await storage.upload(path, content, {contentType:'image/webp',cacheControl:'3600',upsert:false});
  if (error && String(error.statusCode) !== '409' && error.message !== 'The resource already exists') {
    throw Error('Cannot add gallery preview');
  }
  const { data, error: failed } = await storage.download(path);
  if (failed || !data || !Buffer.from(await data.arrayBuffer()).equals(content)) throw Error('Preview mismatch');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(() => {
  console.error('Gallery preparation stopped. Check server configuration, backup and file access before retrying.');
  process.exitCode = 1;
});
