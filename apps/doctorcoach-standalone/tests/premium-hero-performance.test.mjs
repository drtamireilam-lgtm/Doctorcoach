import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,statSync} from 'node:fs';

const component=readFileSync(new URL('../components/premium-home.tsx',import.meta.url),'utf8');
const covers=[...component.matchAll(/<img\b[^>]*src="(\/doctorcoach-clear\/[^"]+)"[^>]*>/g)];
test('the eager home hero stays within a 250 KiB mobile image budget',()=>{
 const heroes=covers.filter(m=>m[0].includes('fetchPriority="high"'));
 assert.deepEqual(heroes.map(m=>m[1]).sort(),['/doctorcoach-clear/support-cover.webp','/doctorcoach-clear/training-cover.webp']);
 for(const hero of heroes)assert.ok(statSync(new URL('../public'+hero[1],import.meta.url)).size<=250*1024,'Each mutually exclusive above-the-fold hero must stay within the budget');
});
test('all seven distinct editorial WebP files stay within a 300 KiB mobile budget, including the reused care cover',()=>{
 assert.equal(covers.length,8);
 const unique=new Set(covers.map(m=>m[1]));
 assert.equal(unique.size,7);
 assert.equal(covers.filter(m=>m[1]==='/doctorcoach-clear/support-cover.webp').length,2,'Only the existing support cover is reused for the alternate care hero');
 let total=0;const accounted=new Set();
 for(const [tag,path] of covers){
  assert.match(path,/\.webp$/);
  const bytes=readFileSync(new URL('../public'+path,import.meta.url));
  assert.equal(bytes.subarray(0,4).toString(),'RIFF');
  assert.equal(bytes.subarray(8,12).toString(),'WEBP');
  if(!accounted.has(path)){total+=bytes.length;accounted.add(path);}
  if(!tag.includes('fetchPriority="high"'))assert.match(tag,/loading="lazy"/);
 }
 assert.ok(total<=300*1024,`Cover collection is ${total} bytes`);
});
