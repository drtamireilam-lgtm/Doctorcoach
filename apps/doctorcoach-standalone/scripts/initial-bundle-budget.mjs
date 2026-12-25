// Static dependency graph of the built home entry. Dynamic imports and separate
// assets are intentionally excluded; this is compressed transfer size, not timing.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {gzipSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
export function staticFiles(manifest,entry='app/page.tsx'){
 const visited=new Set(),files=new Set();
 function visit(key){
  if(visited.has(key))return;visited.add(key);
  const chunk=manifest[key];assert.ok(chunk?.file,'Missing manifest entry: '+key);
  if(/\.m?js$/.test(chunk.file))files.add(chunk.file);
  for(const dependency of chunk.imports??[])visit(dependency);
 }
 visit(entry);return [...files].sort();
}
// Public deep links must hydrate and open the learning area even when
// the optional stories and feedback module is still in flight.
export function checkCommunityIsolation(manifest){
 const community=Object.values(manifest).find(chunk=>chunk.name==='community-workspace');
 assert.ok(community?.file,'Expected a separate community workspace chunk');
 for(const entry of ['app/page.tsx','components/learning-area.tsx']){
  assert.ok(!staticFiles(manifest,entry).includes(community.file),entry+' blocks on the community workspace');
 }
}
export function measureHomeBundle(root){
 const manifest=JSON.parse(readFileSync(join(root,'.vite/manifest.json'),'utf8'));
 checkCommunityIsolation(manifest);
 const files=staticFiles(manifest).map(file=>{const bytes=readFileSync(join(root,file));return {file,rawBytes:bytes.length,gzipBytes:gzipSync(bytes,{level:9}).length};});
 return {scope:'Built static home dependency graph; excludes lazy routes, CSS, separate media and network timing',files:files.length,rawBytes:files.reduce((n,f)=>n+f.rawBytes,0),gzipBytes:files.reduce((n,f)=>n+f.gzipBytes,0),chunks:files};
}
export const budget={rawBytes:2_150_000,gzipBytes:550_000};
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const result=measureHomeBundle(resolve(process.argv[2]??'dist/client'));
 console.log(JSON.stringify({...result,budget},null,2));
 assert.ok(result.rawBytes<=budget.rawBytes,'Initial raw JavaScript budget exceeded');
 assert.ok(result.gzipBytes<=budget.gzipBytes,'Initial gzip JavaScript budget exceeded');
}
