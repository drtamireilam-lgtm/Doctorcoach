import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {downloadDetailedSource} from '../scripts/anatomy/download-detailed.mjs';
import {sourceUrl} from '../scripts/anatomy/detailed-asset.mjs';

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

for(const [reason,response,expected] of [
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
