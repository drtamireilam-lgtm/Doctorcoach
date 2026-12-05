import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {apiResponseFailure} from '../lib/api-response.ts';
function fixture(fetch,timeout=AbortSignal.timeout.bind(AbortSignal)){
 const exports={};
 const code=ts.transpileModule(readFileSync(new URL('../hooks/use-training.ts',import.meta.url),'utf8')+'\nexport {request as testRequest,requestBootstrap as testBootstrap};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(code,{exports,require:k=>k==='../lib/api-response'?{apiResponseFailure}:({}),fetch,AbortSignal:{timeout},JSON,Error});
 return Object.assign(exports.testRequest,{bootstrap:exports.testBootstrap});
}
test('training requests bound stalled connections without changing mutation identity or payload',async()=>{
 let sent,deadline;
 const request=fixture(async(url,init)=>{sent={url,init};return Response.json({session:{id:'same-session',version:2}});},ms=>{deadline=ms;return AbortSignal.timeout(ms);});
 const payload={id:'same-session',version:1,action:'set',occurrenceId:'same-occurrence',setIndex:0};
 assert.equal((await request('/api/training','PATCH',payload)).session.version,2);
 assert.equal(deadline,15000);assert.ok(sent.init.signal instanceof AbortSignal);
 assert.deepEqual(JSON.parse(sent.init.body),payload);assert.equal(sent.init.method,'PATCH');
});
test('timed-out writes reject without acknowledging a save or retrying the mutation',async()=>{
 let calls=0;
 const request=fixture(async(url,init)=>{calls++;if(init.signal?.aborted)throw init.signal.reason;return Response.json({session:{id:'should-not-succeed'}});},()=>AbortSignal.abort(new DOMException('Timed out','TimeoutError')));
 await assert.rejects(()=>request('/api/training','PATCH',{id:'session',version:1,action:'finish'}),e=>e.status===0&&/לא אושר/.test(e.message));
 assert.equal(calls,1);
});

test('initial training data uses one uncached authenticated GET rather than four',async()=>{
 const calls=[],value={program:{items:[],split:null,access:{canStart:false},workoutPreference:{mode:'fixed',version:0}},feed:{ownerId:'synthetic',active:null,history:[],stats:{total:0,week:0,sets:0}},logs:[],favorites:[]};
 const request=fixture(async(url,init)=>{calls.push({url,method:init.method,cache:init.cache});return Response.json(value);});
 assert.deepEqual(await request.bootstrap(15000),value);
 assert.deepEqual(calls,[{url:'/api/training/bootstrap',method:'GET',cache:'no-store'}]);
});
test('compatibility retries only a missing read route, never denial, timeout or backend failure',async()=>{
 const legacy={'/api/program':{items:[]},'/api/training':{ownerId:'synthetic'},'/api/logs':{logs:[]},'/api/favorites':{favorites:['bench']}},calls=[];
 const request=fixture(async(url)=>{calls.push(url);return url==='/api/training/bootstrap'?Response.json({error:'missing'},{status:404}):Response.json(legacy[url]);});
 const value=await request.bootstrap(3500);assert.equal(value.feed.ownerId,'synthetic');assert.deepEqual(value.favorites,['bench']);assert.equal(calls.length,5);
 for(const status of [401,403,429,500,503]){let count=0;const r=fixture(async()=>{count++;return Response.json({error:'denied'},{status});});await assert.rejects(()=>r.bootstrap(3500),e=>e.status===status);assert.equal(count,1);}
 let count=0;const r=fixture(async()=>{count++;throw Error('offline');});await assert.rejects(()=>r.bootstrap(3500),e=>e.status===0);assert.equal(count,1);
});
