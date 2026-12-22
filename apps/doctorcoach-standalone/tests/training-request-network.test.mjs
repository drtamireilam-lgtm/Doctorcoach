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
for(const reason of ['resume','timeout'])test('cancel all four fallback reads without cancelling a save on '+reason,async()=>{
 const deadline=new AbortController();
 const controller=new AbortController(),started=Promise.withResolvers(),saved=Promise.withResolvers(),pending=[];
 let write;
 const r=fixture(async(url,init)=>{
  if(init.method==='PATCH'){write=init.signal;return saved.promise;}
  if(url==='/api/training/bootstrap')return Response.json({}, {status:405});
  pending.push(init.signal);
  if(pending.length===4)started.resolve();
  return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
 },ms=>ms===3500?deadline.signal:AbortSignal.timeout(ms));
 const result=r.bootstrap(3500,'first',controller);
 await started.promise;
 const save=r('/api/training','PATCH',{action:'set'});
 if(reason==='timeout')deadline.abort();else controller.abort();
 assert.ok(pending.every(signal=>signal.aborted));
 assert.equal(write.aborted,false);
 saved.resolve(Response.json({ok:true}));
 await assert.rejects(result,e=>e.status===0);
 assert.equal((await save).ok,true);
});

test('compatibility retries only a missing read route, never denial, timeout or backend failure',async()=>{
 const legacy={'/api/program':{items:[]},'/api/training':{ownerId:'synthetic'},'/api/logs':{logs:[]},'/api/favorites':{favorites:['bench']}},calls=[];
 const request=fixture(async(url)=>{calls.push(url);return url==='/api/training/bootstrap'?Response.json({error:'missing'},{status:404}):Response.json(legacy[url],{headers:{'X-DC-Training-Owner':'synthetic'}});});
 const value=await request.bootstrap(3500);assert.equal(value.feed.ownerId,'synthetic');assert.deepEqual(value.favorites,['bench']);assert.equal(calls.length,5);
 for(const status of [401,403,429,500,503]){let count=0;const r=fixture(async()=>{count++;return Response.json({error:'denied'},{status});});await assert.rejects(()=>r.bootstrap(3500),e=>e.status===status);assert.equal(count,1);}
 let count=0;const r=fixture(async()=>{count++;throw Error('offline');});await assert.rejects(()=>r.bootstrap(3500),e=>e.status===0);assert.equal(count,1);
});

test('fallback never combines private data from independent account sessions',async()=>{
 for(const route of ['/api/program','/api/logs','/api/favorites']){
  for(const marker of ['other',null]){
   const r=fixture(async url=>{
    if(url==='/api/training/bootstrap')return Response.json({}, {status:405});
    if(url==='/api/training')return Response.json({ownerId:'first'});
    const owner=url===route?marker:'first';
    return Response.json({items:[],logs:[],favorites:[]},{headers:owner?{'X-DC-Training-Owner':owner}:{}});
   });
   await assert.rejects(r.bootstrap(3500),e=>e.status===401,route+' '+marker);
  }
 }
});
test('fallback sign-out is not masked by a faster network failure',async()=>{
 const r=fixture(async url=>{
  if(url==='/api/training/bootstrap')return Response.json({}, {status:404});
  if(url==='/api/program')throw Error('offline');
  if(url==='/api/training')return Response.json({ownerId:'first'});
  if(url==='/api/favorites'){await new Promise(resolve=>setTimeout(resolve,10));return Response.json({}, {status:401});}
  return Response.json({logs:[]},{headers:{'X-DC-Training-Owner':'first'}});
 });
 await assert.rejects(r.bootstrap(3500),e=>e.status===401);
});
test('training data needs an owner and cannot include a different owner’s legacy log',async()=>{
 for(const value of [{feed:{},logs:[]},{feed:{ownerId:'first'},logs:[null]},{feed:{ownerId:'first'},logs:[{ownerId:'second',before:3}]}]){
  let count=0;
  const r=fixture(async()=>{count++;return Response.json({...value,program:{items:[]},favorites:[]});});
  await assert.rejects(r.bootstrap(3500),e=>e.status===401);
  assert.equal(count,1);
 }
});
test('partial fallback keeps offline mode for the verified owner only',async()=>{
 const owner='synthetic + א';
 const r=fixture(async url=>{
  if(url==='/api/training/bootstrap')return Response.json({}, {status:404});
  if(url==='/api/logs')throw Error('offline');
  if(url==='/api/training')return Response.json({ownerId:owner});
  return Response.json({items:[],favorites:[]},{headers:{'X-DC-Training-Owner':encodeURIComponent(owner)}});
 });
 await assert.rejects(r.bootstrap(3500,owner),e=>e.status===0);
 await assert.rejects(r.bootstrap(3500,'other'),e=>e.status===401);
});

for(const status of [401,403])test('training rejects HTTP '+status+' at headers without cancelling a pending denial body',async()=>{
 const end=Promise.withResolvers();
 let cancelled=false;
 const response=new Response(new ReadableStream({
  start(controller){end.promise.then(()=>{if(!cancelled)controller.close();});},
  cancel(){cancelled=true;}
 }),{status,headers:status===403?{'X-DC-Workspace-Restricted':'1'}:{}});
 const request=fixture(async()=>response);
 let timer;
 try{
  const result=await Promise.race([
   request('/api/training','PATCH',{action:'set'}).catch(error=>error),
   new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1000);})
  ]);
  assert.equal(result?.status,status);
  assert.equal(cancelled,false);
 }finally{clearTimeout(timer);end.resolve();}
});

test('training requests opt into bodyless sign-out across bootstrap, split reads and writes',async()=>{
 const calls=[];
 const r=fixture(async(url,init)=>{
  calls.push([url,init.headers?.['X-DC-Empty-401']]);
  if(url==='/api/training/bootstrap')return Response.json({}, {status:404});
  return new Response(null,{status:401});
 });
 await assert.rejects(r.bootstrap(3500),e=>e.status===401);
 await assert.rejects(r('/api/training','PATCH',{action:'set'}),e=>e.status===401);
 assert.deepEqual(calls.map(([url])=>url),['/api/training/bootstrap','/api/program','/api/training','/api/logs','/api/favorites','/api/training']);
 for(const [url,flag] of calls)assert.equal(flag,'1',url);
});
