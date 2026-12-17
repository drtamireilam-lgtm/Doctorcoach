import test from 'node:test';
import assert from 'node:assert/strict';
import {allowPublicRequest,LAB_ORIGIN} from '../scripts/anatomy/live-public-policy.mjs';
test('live probe permits only anonymous read methods on the exact LAB origin',()=>{
 for(const method of ['GET','HEAD'])assert.ok(allowPublicRequest(LAB_ORIGIN+'/anatomy/shoulder.glb',method));
 for(const url of ['https://example.com/','http://doctorcoach-isolated-staging.dr-tamireilam.workers.dev/','https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev.evil.com/',LAB_ORIGIN+'/api/auth/login',LAB_ORIGIN+'/logout','invalid'])assert.equal(allowPublicRequest(url,'GET'),false,url);
 for(const method of ['POST','PUT','PATCH','DELETE'])assert.equal(allowPublicRequest(LAB_ORIGIN+'/',method),false);
});

test('public LAB timeout captures reads awaiting headers and bodies without query data',async()=>{
 const {EventEmitter}=await import('node:events');
 const {trackPublicReads}=await import('../scripts/anatomy/live-public-timing.mjs');
 let clock=0;
 const page=new EventEmitter(),snapshot=trackPublicReads(page,()=>clock);
 const read=url=>{const r={url:()=>url,method:()=>'GET'};page.emit('request',r);return r;};
 const url=LAB_ORIGIN+'/viewer.js?test=private';
 const a=read(url);
 page.emit('response',{request:()=>a,status:()=>200});
 clock=500;
 const b=read(url);
 read('https://example.com/other.js');
 read(LAB_ORIGIN+'/auth/status');
 page.emit('requestfailed',read(url));
 page.emit('requestfinished',read(url));
 clock=30000;
 const evidence=snapshot();
 page.emit('requestfinished',a);
 page.emit('requestfailed',b);
 assert.deepEqual(snapshot(),[]);
 assert.deepEqual(evidence,[{path:'/viewer.js',status:200,elapsedMs:30000},{path:'/viewer.js',status:null,elapsedMs:29500}]);
});
