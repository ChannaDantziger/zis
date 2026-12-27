import assert from 'node:assert/strict';
import test from 'node:test';
import { gallerySidecars, EVENT_GALLERY_BUCKET, type MediaUploadResult } from '../contracts/media.contracts.js';
import { galleryUrls } from './gallery-urls.js';
import { createSupabaseStorageService } from '../storage/storage.service.js';

const legacy = EVENT_GALLERY_BUCKET + '/2026-12-01/00000000-0000-4000-8000-000000000001.jpg';
const pair = EVENT_GALLERY_BUCKET + '/variants/' + 'a'.repeat(64) + '.pair.webp';
const item = (key: string): MediaUploadResult => ({
  bucket: EVENT_GALLERY_BUCKET, storagePath:key, url:'signed:' + key, expiresAt:'2026-12-26T00:15:00Z',
});

test('legacy gallery derivatives stay in their own bucket and cannot be recursively derived', () => {
  assert.deepEqual(gallerySidecars(legacy), {web:legacy+'.web.webp',thumbnail:legacy+'.thumb.webp'});
  for(const path of [pair, legacy+'.thumb.webp', legacy.replace('zis-event-gallery','zis-product-media'), '../'+legacy]) {
    assert.equal(gallerySidecars(path),undefined);
  }
});

test('mix new pairs, converted legacy and originals without losing order or signing extra buckets', async () => {
  const other = legacy.replace('001.jpg','002.png');
  const calls: string[][] = [];
  const service = createSupabaseStorageService({ storage:{ from(bucket:string) {
    assert.equal(bucket,EVENT_GALLERY_BUCKET);
    return { async createSignedUrls(paths:string[]) {
      calls.push(paths);
      return { data: paths.map(path=>path.startsWith(other+'.') ? {path:null,error:'Object not found'} :
        {path,signedUrl:'signed:'+path,error:null}), error:null };
    } };
  } } } as never);
  const result = await galleryUrls([legacy,other,pair,legacy],service);
  assert.deepEqual(result[0], {url:item(legacy+'.web.webp').url, thumbnailUrl:item(legacy+'.thumb.webp').url});
  assert.equal(result[1].url,item(other).url);
  assert.equal(result[1].thumbnailUrl,undefined);
  assert.deepEqual(result[2],{url:item(pair).url,thumbnailUrl:item(pair+'.thumb.webp').url});
  assert.deepEqual(result[3],result[0]);
  assert.equal(calls.length,2);
  assert.equal(calls.flat().filter(p=>p===legacy+'.thumb.webp').length,1);
});

test('fallback on failed lookup, never swallow a required source error', async () => {
  const service = {
    async galleryPreviews(){ throw Error('offline'); },
    async createSignedUrl(_bucket:string,path:string){return item(path);},
    async upload(){throw Error('unused');}, async remove(){throw Error('unused');},
  };
  assert.deepEqual(await galleryUrls([legacy],service),[{url:item(legacy).url}]);
  await assert.rejects(galleryUrls([legacy],async ()=>{throw Error('source missing');}),/source missing/);
});

test('deleting a legacy event photo cleans up only its own derivatives',async()=>{
  const files:string[][]=[];
  const service=createSupabaseStorageService({storage:{from:()=>({
    remove:async (paths:string[])=>{ files.push(paths);return {error:null}; },
  })}} as never);
  await service.remove(EVENT_GALLERY_BUCKET,legacy);
  assert.deepEqual(files,[[legacy,legacy+'.web.webp',legacy+'.thumb.webp']]);
});
