import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';

const component=readFileSync(new URL('../components/premium-home.tsx',import.meta.url),'utf8');
const covers=[...component.matchAll(/<img\b[^>]*src="(\/doctorcoach-clear\/[^"]+)"[^>]*>/g)];
test('the eager home hero stays within a 250 KiB mobile image budget',()=>{
 const hero=covers.find(m=>m[0].includes('fetchPriority="high"'));
 assert.ok(hero,'Home hero asset must be explicit and high priority');
 assert.ok(statSync(new URL('../public'+hero[1],import.meta.url)).size<=250*1024,'The above-the-fold hero must not force a multi-megabyte PNG download');
});
test('all seven editorial covers are unique WebP files within a 300 KiB total mobile budget',()=>{
 assert.equal(covers.length,7);
 assert.equal(new Set(covers.map(m=>m[1])).size,7);
 let total=0;
 for(const [tag,path] of covers){
  assert.match(path,/\.webp$/);
  const bytes=readFileSync(new URL('../public'+path,import.meta.url));
  assert.equal(bytes.subarray(0,4).toString(),'RIFF');
  assert.equal(bytes.subarray(8,12).toString(),'WEBP');
  total+=bytes.length;
  if(!tag.includes('fetchPriority="high"'))assert.match(tag,/loading="lazy"/);
 }
 assert.ok(total<=300*1024,`Cover collection is ${total} bytes`);
});
