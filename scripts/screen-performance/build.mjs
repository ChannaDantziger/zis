import {execFileSync} from 'node:child_process';
import {readFileSync, mkdirSync} from 'node:fs';
import {resolve, relative, extname, sep} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';

export const apps = { admin: 'admin-mobile', shop: 'storefront' };
export const reference = '100c89a2ea5a06e787f6910788597b3142e54ab1';
export const folder = resolve('apps/admin-mobile/node_modules/.cache/screen-performance');
export const output = (site, version) => resolve(folder, site, version);

function snapshot(prefix) {
  const sources = new Map();
  const specs = ['ts','tsx','css','js'].map(ext => prefix + '/src/*.' + ext);
  const files = execFileSync('git',['ls-files','-z','--', prefix+'/index.html', ...specs])
    .toString().split('\0').filter(Boolean);
  if (files.some(file => file.split('/').some(part => part.startsWith('.')))) throw Error('Unexpected hidden source');
  const objects = execFileSync('git',['cat-file','--batch'],{
    input: files.map(p => reference + ':' + p + '\n').join(''), maxBuffer: 32 * 1024 * 1024
  });
  let pos = 0;
  for (const file of files) {
    const end = objects.indexOf(10, pos);
    const [,type,length] = objects.toString('utf8',pos,end).split(' ');
    pos = end + 1;
    if (type === 'blob') {
      sources.set(resolve(file), objects.toString('utf8',pos,pos + Number(length)));
      pos += Number(length) + 1;
    }
  }
  return sources;
}

export async function compile(site, version) {
  const prefix = 'apps/' + apps[site];
  const root = resolve(prefix);
  const modules = createRequire(resolve(root, 'package.json'));
  const { build } = await import(pathToFileURL(modules.resolve('vite')).href);
  const outDir = output(site, version);
  mkdirSync(outDir, {recursive:true});
  const sources = version === 'before' ? snapshot(prefix) : null;
  const entry = resolve(root, 'index.html');
  if (sources && sources.get(entry)?.replaceAll('\r\n','\n') !== readFileSync(entry,'utf8').replaceAll('\r\n','\n')) {
    throw Error('HTML entry changed since the reference');
  }
  const historic = {
    transform(code, id) {
      // Both builds use only the same-origin fixture server. No live API.
      if (id.endsWith('/http-client.ts') && code.includes('http://localhost:3000')) {
        return code.replaceAll('http://localhost:3000', '/api');
      }
    },
    name:'reference-snapshot', enforce:'pre',
    load(id) {
      const path = resolve(id.split('?')[0]);
      if (!sources || !path.startsWith(resolve(root,'src')+sep)) return;
      if (!['.ts','.tsx','.js','.css'].includes(extname(path))) return;
      if (!sources.has(path)) throw Error('Not present in reference: '+relative(root,path));
      return sources.get(path);
    }
  };
  await build({ root, envDir:false, envFile:false, configFile:false, plugins:[historic], esbuild:{jsx:"automatic"},
    logLevel:'error', build: { outDir, emptyOutDir:false, reportCompressedSize:false, manifest:true } });
  console.log(site,version,JSON.parse(readFileSync(resolve(outDir,'.vite/manifest.json'),'utf8'))['index.html'].file);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const app of Object.keys(apps)) for (const version of ['before','after']) await compile(app,version);
}
