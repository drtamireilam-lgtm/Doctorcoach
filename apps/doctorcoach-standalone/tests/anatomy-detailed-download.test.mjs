import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {downloadDetailedSource} from '../scripts/anatomy/download-detailed.mjs';
import {sourceUrl} from '../scripts/anatomy/detailed-asset.mjs';

const skipDelay=async()=>{};
const reset=()=>new TypeError('fetch failed',{cause:Object.assign(new Error('read ECONNRESET'),{code:'ECONNRESET'})});

test('pinned model survives a connection reset and an interrupted body under one deadline',async()=>{
 const source=await readFile(new URL('../.sites-runtime/detailed-source.glb',import.meta.url));
 const signals=[];
 const result=await downloadDetailedSource(async(url,{signal})=>{
  assert.equal(url,sourceUrl);
  signals.push(signal);
  if(signals.length===1)throw reset();
  if(signals.length===2)return new Response(new ReadableStream({start(controller){controller.error(reset());}}));
  return new Response(source);
 });
 assert.equal(signals.length,3);
 assert.ok(signals[0] instanceof AbortSignal);
 assert.equal(new Set(signals).size,1);
 assert.deepEqual(result,source);
});

test('persistent resets stop after three requests and preserve the final failure',async()=>{
 const errors=[];
 await assert.rejects(downloadDetailedSource(async()=>{
  errors.push(reset());
  throw errors.at(-1);
 }),error=>error===errors[2]);
 assert.equal(errors.length,3);
});

test('a temporary 503 releases the response and retries the same pinned model',async()=>{
 const source=await readFile(new URL('../.sites-runtime/detailed-source.glb',import.meta.url));
 const signals=[];
 let cancelled=false;
 const result=await downloadDetailedSource(async(url,{signal})=>{
  assert.equal(url,sourceUrl);
  signals.push(signal);
  if(signals.length===1)return new Response(new ReadableStream({cancel(){cancelled=true;}}),{status:503});
  assert.ok(cancelled);
  return new Response(source);
 },skipDelay);
 assert.equal(signals.length,2);
 assert.equal(signals[0],signals[1]);
 assert.deepEqual(result,source);
});

test('a short 503 outage does not exhaust the pinned asset requests in the first two seconds',async()=>{
 const requests=[],signals=[];
 let elapsed=0;
 const wait=async(ms,_,{signal})=>{
  assert.equal(signal,signals[0]);
  elapsed+=ms;
 };
 // After recovery even a successful HTTP response must pass verification.
 await assert.rejects(downloadDetailedSource(async(url,{signal})=>{
  assert.equal(url,sourceUrl);
  requests.push(elapsed);
  signals.push(signal);
  return elapsed<7000?new Response(null,{status:503}):new Response('synthetic invalid source');
 },wait),/checksum mismatch/);
 assert.equal(requests.length,3);
 assert.ok(requests[1]>=2000&&requests[2]>=7000&&requests[2]<90000);
 assert.equal(new Set(signals).size,1);
});

test('retry-after and outage backoff share the remaining anatomy download budget',async t=>{
 t.mock.timers.enable({apis:['Date'],now:100000});
 const waits=[];
 let calls=0;
 await assert.rejects(downloadDetailedSource(async()=>{
  calls++;
  return new Response(null,{status:503,headers:{'Retry-After':calls===1?'86':'1'}});
 },async ms=>{waits.push(ms);t.mock.timers.tick(ms);}),/HTTP 503/);
 assert.deepEqual(waits,[86000]);
 assert.equal(calls,2);
});

test('HTTP and connection failures share three attempts and one deadline',async()=>{
 const signals=[];
 await assert.rejects(downloadDetailedSource(async(_url,{signal})=>{
  signals.push(signal);
  if(signals.length===2)throw reset();
  return new Response(null,{status:signals.length===1?503:504});
 },skipDelay),/HTTP 504/);
 assert.equal(signals.length,3);
 assert.equal(new Set(signals).size,1);
});

test('a gateway failure cannot bypass source verification or retry a checksum mismatch',async()=>{
 let calls=0;
 await assert.rejects(downloadDetailedSource(async()=>{
  if(++calls===1)return new Response(null,{status:502});
  return new Response('synthetic invalid source');
 },skipDelay),/checksum mismatch/);
 assert.equal(calls,2);
});

for(const [reason,response,expected] of [
 ['a retry window beyond the deadline',()=>new Response(null,{status:503,headers:{'Retry-After':'120'}}),/HTTP 503/],
 ['a retry date beyond the deadline',()=>new Response(null,{status:504,headers:{'Retry-After':new Date(Date.now()+180000).toUTCString()}}),/HTTP 504/],
 ['an access refusal',()=>new Response(null,{status:403}),/HTTP 403/],
 ['unexpected content',()=>new Response('wrong file'),/checksum mismatch/],
 ['excessive advertised size',()=>new Response('',{headers:{'content-length':String(16*1024*1024+1)}}),/exceeds budget/],
 ['excessive actual size',()=>new Response(new Uint8Array(16*1024*1024+1)),/exceeds budget/],
 ['missing pinned revision',()=>new Response(null,{status:404}),/HTTP 404/],
 ['unknown failure',()=>{throw new TypeError('bad request');},/bad request/]
])test('no anatomy retry for '+reason,async()=>{
 let calls=0;
 await assert.rejects(downloadDetailedSource(async()=>{calls++;return response();}),expected);
 assert.equal(calls,1);
});
