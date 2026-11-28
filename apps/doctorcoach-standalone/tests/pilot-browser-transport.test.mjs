import test from 'node:test';
import assert from 'node:assert/strict';
import {request} from 'node:https';
import {localPilotTransport} from '../standalone/scripts/fixtures/pilot-browser-transport.mjs';

test('synthetic HTTPS bridge retains distinct browser cookie headers and maps only exact local origin',async t=>{
 const calls=[],errors=[],workerOrigin='https://isolated.example.test';
 const runtime={origin:workerOrigin,async fetch(req){calls.push({url:req.url,origin:req.headers.get('origin'),cookie:req.headers.get('cookie'),body:await req.text()});const h=new Headers({location:workerOrigin+'/next'});h.append('Set-Cookie','__Host-synthetic_a=one; Secure; HttpOnly; Path=/; SameSite=Strict');h.append('Set-Cookie','__Host-synthetic_b=two; Secure; HttpOnly; Path=/; SameSite=Strict');return new Response('synthetic',{status:303,headers:h});}};
 const proxy=await localPilotTransport(runtime,x=>errors.push(x));t.after(()=>proxy.close());
 function send(origin){return new Promise((resolve,reject)=>{const req=request(proxy.origin+'/auth/example',{method:'POST',rejectUnauthorized:false,headers:{origin,cookie:'existing=synthetic','content-type':'application/json'}},r=>{r.resume();r.on('end',()=>resolve({status:r.statusCode,headers:r.headers}));});req.on('error',reject);req.end('{"synthetic":true}');});}
 const first=await send(proxy.origin);assert.equal(first.status,303);assert.equal(first.headers.location,proxy.origin+'/next');assert.deepEqual(first.headers['set-cookie'],['__Host-synthetic_a=one; Secure; HttpOnly; Path=/; SameSite=Strict','__Host-synthetic_b=two; Secure; HttpOnly; Path=/; SameSite=Strict']);
 assert.deepEqual(calls[0],{url:workerOrigin+'/auth/example',origin:workerOrigin,cookie:'existing=synthetic',body:'{"synthetic":true}'});
 await send('https://unrelated.example.test');assert.equal(calls[1].origin,'https://unrelated.example.test');assert.deepEqual(errors,[]);
});
