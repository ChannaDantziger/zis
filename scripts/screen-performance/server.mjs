import {readFileSync,existsSync,statSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {gzipSync} from 'node:zlib';
import {resolve,sep,extname} from 'node:path';
import {output} from './build.mjs';
import {response} from './fixtures.mjs';
const modules=createRequire(resolve('apps/admin-mobile/package.json'));
const {unzipSync,strFromU8}=modules('fflate');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2'};
const files=new Map();
export function makeMedia(archive){
  if (!archive) throw Error('Expected local archive argument');
  const content=unzipSync(readFileSync(archive));
  const list=JSON.parse(strFromU8(content['manifest.json']));
  if (list.length!==24 || new Set(list.map(row=>row.name)).size!==24) throw Error('Expected exactly 24 images');
  const media = new Map();
  for(const [i,item] of list.entries()){
    const bytes=content[item.name];
    if(!item.name.endsWith('.png')||bytes.length!==item.bytes||new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0)!==0x89504e47) throw Error('Source mismatch');
    media.set('/media/'+i+'.png',Buffer.from(bytes));
  }
  return media;
}

function staticFile(site,version,name){
  const root=output(site,version);
  let file=resolve(root,name==='/'?'index.html':'.'+name);
  if(!file.startsWith(root+sep)||name.includes('..')||name.includes('/.'))return;
  if(!extname(name)) file=resolve(root,'index.html');
  const type=types[extname(file)];
  if(!type||!existsSync(file)||!statSync(file).isFile())return;
  if(!files.has(file)){
    const raw=readFileSync(file);
    const zipped=['.js','.css','.html','.svg'].includes(extname(file));
    files.set(file,{type, body:zipped?gzipSync(raw,{level:6}):raw,zipped,html:extname(file)==='.html'});
  }
  return files.get(file);
}

const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export async function serve(media,site,version,delayMs=45, galleryMode){
  const calls=[], misses=[];
  const server=createServer(async (req,res)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    const path=url.pathname;
    const send=(body,type,cache='no-store',zipped=false)=>{
      res.writeHead(200,{'Content-Type':type,'Content-Length':body.byteLength,'Cache-Control':cache,
        ...(zipped?{'Content-Encoding':'gzip'}:{}),'Content-Security-Policy':"default-src 'self'; connect-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src 'none'; form-action 'none'"});
      res.end(body);
    };
    try{
      if(req.method !== 'GET' && req.method!=='HEAD')throw Error('Writes are blocked');
      if(path.startsWith('/api/')){
        const json = response(url, version, galleryMode);
        if(json===undefined) throw Error('Missing fixture');
        const body=gzipSync(Buffer.from(JSON.stringify(json)),{level:6});
        calls.push({path,bytes:body.length});
        await wait(delayMs);
        return send(body,'application/json','no-store',true);
      }
      if(path.startsWith('/media/')){
        const data=media.get(path);
        if(!data)throw Error('No QA asset');
        return send(data, types[extname(path)], 'private,max-age=3600');
      }
      const file=staticFile(site,version,path);
      if(file)return send(file.body,file.type,file.html?'no-store':'public,max-age=31536000,immutable',file.zipped);
      if(path==='/favicon.ico'){res.writeHead(204);return res.end()}
      throw Error('Asset missing');
    }catch(error){
      misses.push(req.method+' '+path.slice(0,100)+' '+error.message.slice(0,50));
      res.writeHead(404,{'Content-Type':'application/json'});res.end('{}');
    }
  });
  await new Promise((ok,fail)=>server.on('error',fail).listen(0,'127.0.0.1',ok));
  const origin='http://127.0.0.1:'+server.address().port;
  return {origin,calls,misses,close(){server.closeAllConnections();server.close()}};
}
