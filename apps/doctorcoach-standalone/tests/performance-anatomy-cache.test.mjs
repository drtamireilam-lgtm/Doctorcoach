import test from 'node:test';
import assert from 'node:assert/strict';
import {createVerifiedAnatomyCache} from '../lib/verified-anatomy-cache.ts';
test('public anatomy repeat view performs one load and keeps isolated writable copies',async()=>{
 const cache=createVerifiedAnatomyCache(32,2),key={},signal=new AbortController().signal;let loads=0;
 const produce=async()=>{loads++;return Uint8Array.of(1,2,3,4).buffer;};
 const first=await cache.load(key,signal,produce);new Uint8Array(first.bytes)[0]=99;
 const second=await cache.load(key,signal,produce);assert.equal(second.hit,true);assert.equal(loads,1);
 assert.deepEqual([...new Uint8Array(second.bytes)],[1,2,3,4]);new Uint8Array(second.bytes)[1]=99;
 assert.deepEqual([...new Uint8Array((await cache.load(key,signal,produce)).bytes)],[1,2,3,4]);
 assert.deepEqual(cache.stats(),{entries:1,bytes:4});
});
test('cache is bounded by both bytes and count; least recent entry is evicted',async()=>{
 const cache=createVerifiedAnatomyCache(8,2),a={},b={},c={},signal=new AbortController().signal,produce=async()=>new ArrayBuffer(4);
 await cache.load(a,signal,produce);await cache.load(b,signal,produce);await cache.load(a,signal,produce);await cache.load(c,signal,produce);
 assert.deepEqual(cache.stats(),{entries:2,bytes:8});assert.equal((await cache.load(a,signal,produce)).hit,true);assert.equal((await cache.load(b,signal,produce)).hit,false);
 assert.equal((await cache.load({},signal,async()=>new ArrayBuffer(9))).hit,false);assert.deepEqual(cache.stats(),{entries:2,bytes:8});
});
test('aborted, invalid and differently specified assets do not reuse cached data',async()=>{
 const cache=createVerifiedAnatomyCache(32,2),a={},controller=new AbortController();
 await assert.rejects(cache.load(a,controller.signal,async()=>{controller.abort();return new ArrayBuffer(4);}),{name:'AbortError'});
 assert.equal(cache.stats().entries,0);
 const signal=new AbortController().signal;
 await assert.rejects(cache.load(a,signal,async()=>{throw Error('validation failed');}),/validation failed/);assert.equal(cache.stats().entries,0);
 await cache.load(a,signal,async()=>new ArrayBuffer(4));
 assert.equal((await cache.load({},signal,async()=>new ArrayBuffer(4))).hit,false);
});
