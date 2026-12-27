import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { prepareGallery } from './prepare-event-gallery.mjs';

test('backup before upload, verify both images, support an interrupted run and keep the source', async () => {
  const dir = await mkdtemp(join(tmpdir(),'zis-gallery-qa-'));
  const source = 'zis-event-gallery/2026-12-26/11111111-1111-4111-8111-111111111111.png';
  const png = await sharp({create:{width:1750,height:920,channels:4,background:'#aa804580'}}).png().toBuffer();
  const files = new Map([[source,png]]);
  const rows = [{imageId:'fixture',storagePath:source}];
  let interrupt = true;
  const storage = {
    download: async key => ({ data:new Blob([files.get(key)]) }),
    upload: async (key,bytes,options)=>{
      assert.equal(options.upsert,false);
      if(files.has(key)) return {error:{statusCode:409}};
      if(interrupt && key.endsWith('.web.webp')) return {error:{statusCode:503}};
      files.set(key,bytes);
      return {error:null};
    }
  };
  await assert.rejects(prepareGallery(storage,rows,dir,true));
  assert.equal(files.size,1);
  await prepareGallery(storage,rows,dir);
  assert.equal(files.size,1);
  const [name] = await readdir(dir);
  assert.deepEqual(await readFile(join(dir,name)),png);
  await assert.rejects(prepareGallery(storage,rows,dir,true),/Cannot add/);
  interrupt = false;
  await prepareGallery(storage,rows,dir,true);
  await prepareGallery(storage,rows,dir,true);
  assert.equal(files.size,3);
  assert.deepEqual(files.get(source),png);
  for (const [suffix,edge,max] of [['.web.webp',1600,400000],['.thumb.webp',480,80000]]) {
    const file=files.get(source+suffix);
    assert.ok(file.length<=max);
    const meta=await sharp(file).metadata();
    assert.equal(meta.width,edge);
    assert.equal(meta.hasAlpha,true);
    assert.equal(meta.format,'webp');
  }
});
