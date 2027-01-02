import {applyCardioAction} from '../lib/cardio-player.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import * as domain from '../lib/workout-sync.ts';
import {nextSetLoad} from '../lib/set-load.ts';
import * as summary from '../lib/workout-finish.ts';
import * as corrections from '../lib/completed-workout-corrections.ts';
import * as context from '../lib/workout-context.ts';
import * as training from '../lib/training.ts';
import * as drafts from '../lib/workout-drafts.ts';
import * as split from '../lib/program-split.ts';
import * as days from '../lib/workout-days.ts';
import {apiError} from '../lib/api-helpers.ts';
import {privateTrainingJson} from '../lib/private-json.ts';
import * as api from '../lib/api-response.ts';
import {readTrainingBootstrap} from '../lib/training-bootstrap.ts';
import {platform,client,coach} from './platform-db.mjs';
const source=ts.transpileModule(readFileSync(new URL('../hooks/use-training.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function device(){const records=new Map();return {records,async queueWorkoutSet(q,prepare){
 if(records.has(q.key))return false;
 const entries=[...records.values()].filter(r=>r.ownerId===q.ownerId);
 records.set(q.key,structuredClone(prepare?prepare(structuredClone(entries)):q));return true;
},async queuedWorkoutSets(owner){return [...records.values()].filter(q=>q.ownerId===owner).map(q=>structuredClone(q));},async acknowledgeQueuedSet(q){const old=records.get(q.key);if(old&&old.revision!==q.revision)return false;records.delete(q.key);return true;}};}
async function server(t,targetRpe=8,extra,sets=3,dayId){
 const f=platform(t);await f.connect();const prescription={...training.defaultPrescription('bench'),sets,reps:8,weight:20,targetRpe,occurrenceId:'slot'};
 if(Array.isArray(targetRpe)){
  prescription.targetRpe=targetRpe[0];prescription.targetRpes=targetRpe;
  await f.care.assign(coach,client.userId,{id:randomUUID(),title:'Synthetic plan',items:[prescription]});
 }else await f.training.savePlan(client.userId,prescription);
 if(extra)await f.training.savePlan(client.userId,extra);
 await f.training.start(client.userId,{requestId:randomUUID(),before:0,dayId});
 const state={offline:false,denied:false,loseResponse:false,writes:0,owner:client.userId};
 const fetch=async(url,init)=>{
  if(state.offline)throw Error('network unavailable');if(state.denied)return Response.json({error:'signed out'},{status:401});
  if(url==='/api/training/bootstrap'&&init.method==='GET')return Response.json({program:{split:null,items:extra?[prescription,extra]:[prescription],access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},feed:await f.training.feed(state.owner),logs:[],favorites:[]});
  if(url==='/api/program')return Response.json({split:null,items:extra?[prescription,extra]:[prescription],access:{canStart:true},workoutPreference:{mode:'fixed',version:0}});
  if(url==='/api/logs')return Response.json({logs:[]});if(url==='/api/favorites')return Response.json({favorites:[]});
  if(url==='/api/training'&&init.method==='GET')return Response.json(await f.training.feed(state.owner));
  if(url==='/api/training'&&init.method==='PATCH'){
   state.writes++;try{const saved=await f.training.patch(state.owner,JSON.parse(init.body));if(state.loseResponse){state.loseResponse=false;throw new Error('lost response');}return Response.json({session:saved});}catch(error){if(!error.status)throw error;return apiError(error);}
  }
  throw new Error('unexpected API');
 };
 return {f,fetch,state};
}
function mount(s,storage,globals={}){
 const states=[],exports={};let cursor=0;
 const react={useState(v){const i=cursor++;if(!(i in states))states[i]=typeof v==='function'?v():v;return [states[i],next=>{states[i]=typeof next==='function'?next(states[i]):next;}];},useRef(v){const i=cursor++;return states[i]??(states[i]={current:v});},useCallback:fn=>fn,useEffect:()=>{}};
 const modules={'react':react,'../lib/workout-finish':summary,'../lib/completed-workout-corrections':corrections,'../lib/workout-context':context,'../lib/workout-sync':domain,'../lib/workout-sync-cache':storage,'../lib/workout-drafts':drafts,'../lib/workout-draft-cache':{loadWorkoutDrafts:storage.loadWorkoutDrafts??(async()=>[]),clearWorkoutDrafts:async()=>{},rememberWorkoutDraft:storage.rememberWorkoutDraft??(async()=>true),acknowledgeWorkoutDraft:storage.acknowledgeWorkoutDraft??(async()=>true)},'../lib/training':training,'../lib/workout-days':days,'../lib/program-split':split,'../lib/api-response':api};
 vm.runInNewContext(source,{exports,require:key=>modules[key]??{},fetch:s.fetch,AbortSignal,Response,JSON,Error,queueMicrotask,setTimeout,clearTimeout,...globals});
 return ()=>{cursor=0;return exports.useTraining();};
}
const action=(index,weight)=>({action:'set',exerciseId:'bench',occurrenceId:'slot',setIndex:index,done:true,amount:8,weight,actualRpe:7,targetRpe:8,weightSource:'manual',autoNextLoad:false});
test('controller keeps verified active workout during disconnection, persists multiple sets, prevents finish, then restores and replays on fresh authenticated mount',async t=>{
 const s=await server(t),storage=device();let render=mount(s,storage);assert.equal(await render().refresh(),true);
 s.state.offline=true;assert.equal(await render().refresh(),false);assert.equal(render().offline,true);assert.equal(render().auth,'ready');
 assert.ok(await render().patch(action(0,31.25)));assert.ok(await render().patch(action(1,32.5)));
 let c=render();assert.equal(c.queuedSets.length,2);assert.equal(c.feed.active.completedSets,0);assert.equal(s.state.writes,0);assert.equal(storage.records.size,2);
 assert.equal(await c.patch({action:'finish',after:0}),null);assert.equal(s.state.writes,0);
 render=mount(s,storage);assert.equal(await render().refresh(),false);assert.equal(render().feed.active,null);assert.equal(render().queuedSets.length,0);
 s.state.offline=false;assert.equal(await render().refresh(),true);c=render();assert.equal(c.queuedSets.length,0);assert.equal(c.feed.active.completedSets,2);assert.equal(c.feed.active.items[0].results[1].weight,32.5);assert.equal(storage.records.size,0);assert.equal(s.state.writes,2);
});
test('lost response after committed write never sends the same completion again, and sign out hides queue',async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);await render().refresh();s.state.loseResponse=true;
 assert.ok(await render().patch(action(0,33)));assert.equal(render().queuedSets.length,1);assert.equal(s.state.writes,1);
 await render().refresh();assert.equal(render().queuedSets.length,0);assert.equal(render().feed.active.completedSets,1);assert.equal(s.state.writes,1);
 s.state.offline=true;await render().refresh();await render().patch(action(1,34));assert.equal(storage.records.size,1);
 s.state.offline=false;s.state.denied=true;await render().refresh();assert.equal(render().auth,'required');assert.equal(render().queuedSets.length,0);assert.equal(render().feed.active,null);assert.equal(storage.records.size,1);assert.equal(s.state.writes,1);
});
function interruptedBody(error,status=200){
 const stream=new ReadableStream({
  start(controller){controller.enqueue(new TextEncoder().encode('{"session":'));},
  pull(controller){controller.error(error);}
 });
 return new Response(stream,{status,headers:{'Content-Type':'application/json'}});
}
for(const replay of [false,true])for(const error of [new TypeError('connection closed'),new DOMException('aborted','AbortError'),new DOMException('expired','TimeoutError')]){
 test(`interrupted training body after committed ${replay?'replay':'save'} (${error.name}) recovers without a second write`,async t=>{
  const s=await server(t),storage=device(),fetch=s.fetch;
  s.fetch=async(url,init)=>{
   const response=await fetch(url,init);
   return init.method==='PATCH'&&response.ok?interruptedBody(error):response;
  };
  const render=mount(s,storage);
  await render().refresh();
  if(replay){s.state.offline=true;await render().refresh();}
  const local=await render().patch(action(0,57.125));
  if(replay){s.state.offline=false;await render().refresh();}
  const pending=render();
  assert.equal(pending.offline,true);assert.equal(pending.syncIssue,false);
  assert.ok(local);assert.equal(storage.records.size,1);assert.equal(pending.queuedSets.length,1);
  assert.equal(await pending.discardQueuedSet(pending.queuedSets[0]),false);
  assert.equal(s.state.writes,1);
  assert.equal(await render().refresh(),true);
  const c=render(),saved=c.feed.active.items[0].results[0];
  assert.equal(c.offline,false);assert.equal(c.queuedSets.length,0);assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,1);assert.equal(c.feed.active.completedSets,1);
  assert.equal(saved.weight,57.125);assert.equal(saved.weightSource,'manual');assert.equal(saved.actualRpe,7);
 });
}
for(const variant of ['malformed JSON','login redirect','401','403','503']){
 test(`interrupted training body handling keeps ${variant} out of automatic offline replay`,async t=>{
  const s=await server(t),storage=device(),fetch=s.fetch;
  s.fetch=async(url,init)=>{
   if(init.method!=='PATCH')return fetch(url,init);
   if(variant==='malformed JSON')return new Response('{"session":',{headers:{'Content-Type':'application/json'}});
   const response=interruptedBody(new TypeError('connection closed'),Number(variant)||200);
   if(variant==='login redirect')Object.defineProperties(response,{redirected:{value:true},url:{value:'https://example.test/login'}});
   return response;
  };
  const render=mount(s,storage);await render().refresh();
  assert.equal(await render().patch(action(0,57.125)),null);
  const c=render();assert.equal(c.offline,false);assert.equal(storage.records.size,1);
  if(variant==='401'||variant==='login redirect'){
   assert.equal(c.auth,'required');assert.equal(c.feed.active,null);assert.equal(c.queuedSets.length,0);
  }else{
   assert.equal(c.syncIssue,true);assert.equal(c.queuedSets.length,1);
  }
 });
}
test('changed server set remains authoritative and queue remains visible for review; no automatic overwrite',async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);await render().refresh();s.state.offline=true;await render().refresh();await render().patch(action(0,34));
 const current=(await s.f.training.feed(client.userId)).active;
 await s.f.training.patch(client.userId,{...action(0,55),id:current.id,version:current.version});
 s.state.offline=false;await render().refresh();const c=render();
 assert.equal(c.syncIssue,true);assert.equal(c.queuedSets.length,1);assert.equal(c.feed.active.items[0].results[0].weight,55);assert.equal(s.state.writes,0);
 assert.equal(await c.discardQueuedSet(c.queuedSets[0]),true);assert.equal(render().queuedSets.length,0);assert.equal((await s.f.training.feed(client.userId)).active.items[0].results[0].weight,55);
});
test('when device storage is unavailable, offline completion is not reported as saved; online server save is still possible',async t=>{
 const s=await server(t),storage=device();storage.queueWorkoutSet=async()=>{throw Error('quota');};const render=mount(s,storage);await render().refresh();
 s.state.offline=true;await render().refresh();assert.equal(await render().patch(action(0,32)),null);assert.equal(render().queuedSets.length,0);assert.equal(s.state.writes,0);
 s.state.offline=false;await render().refresh();assert.ok(await render().patch(action(0,32)));assert.equal(render().feed.active.completedSets,1);assert.equal(s.state.writes,1);
});
test('stale UI and an existing durable queue entry never trigger a blind second write',async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);await render().refresh();const stale=render();
 assert.ok(await stale.patch(action(0,30)));assert.equal(s.state.writes,1);
 assert.equal(await stale.patch(action(1,31)),null);assert.equal(s.state.writes,1);
 const fresh=render();storage.queueWorkoutSet=async()=>false;storage.queuedWorkoutSets=async()=>{throw Error('device unavailable');};
 assert.equal(await fresh.patch(action(1,31)),null);assert.equal(s.state.writes,1);
});
for(const variant of ['open set','correction']){
 test('an autosave cannot supersede a completion queued in another tab: '+variant,async t=>{
  const s=await server(t),storage=device(),first=mount(s,storage),second=mount(s,storage);
  await first().refresh();
  const done=variant==='correction';
  if(done)await first().patch(action(0,55));
  await second().refresh();
  s.state.offline=true;await second().refresh();await second().patch(action(0,60));
  s.state.offline=false;
  const before=s.state.writes,revision=[...storage.records.values()][0].revision;
  let started=false;
  const result=await first().patch({...action(0,59.125),done},()=>{started=true;});
  assert.equal(s.state.writes,before);
  assert.equal(result,null);assert.equal(started,false);
  assert.equal(first().queuedSets[0].revision,revision);
  await first().refresh();await second().refresh();
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,before+1);
  const saved=second().feed.active.items[0].results[0];
  assert.deepEqual([saved.done,saved.weight,saved.actualRpe],[true,60,7]);
 });
}
test('an unreadable queue pauses background saving until the queue is readable',async t=>{
 const s=await server(t),storage=device(),view=mount(s,storage);
 await view().refresh();
 const read=storage.queuedWorkoutSets,edit={...action(0,59.125),done:false};
 storage.queuedWorkoutSets=async()=>{throw Error('interrupted');};
 assert.equal(await view().patch(edit,()=>{}),null);
 assert.equal(s.state.writes,0);
 assert.equal(view().storageRetry,true);
 storage.queuedWorkoutSets=read;
 await view().refresh();
 assert.equal(view().storageRetry,false);
 assert.ok(await view().patch(edit,()=>{}));
 assert.equal(s.state.writes,1);
});
for(const terminal of ['finish','cancel']){
 test('a stale tab cannot '+terminal+' over a set already queued by a second tab',async t=>{
  const s=await server(t),storage=device(),first=mount(s,storage),second=mount(s,storage);
  await first().refresh();await first().patch(action(0,30));await second().refresh();
  s.state.offline=true;await second().refresh();await second().patch(action(1,32.5));
  s.state.offline=false;
  assert.equal(first().queuedSets.length,0);
  assert.equal(await first().patch({action:terminal,after:0}),null);
  assert.equal(s.state.writes,1);assert.equal(first().queuedSets.length,1);
  assert.equal((await s.f.training.feed(client.userId)).active.completedSets,1);
  await first().refresh();assert.equal(s.state.writes,2);
  assert.equal(first().feed.active.items[0].results[1].weight,32.5);
  assert.equal(storage.records.size,0);
  assert.ok(await first().patch({action:terminal,after:0}));assert.equal(s.state.writes,3);
 });
}
test('failed queue read delays finish, other sessions do not prevent retry',async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);
 await render().refresh();await render().patch(action(0,30));
 const read=storage.queuedWorkoutSets;
 storage.queuedWorkoutSets=async()=>{throw Error('interrupted');};
 assert.equal(await render().patch({action:'finish',after:0}),null);assert.equal(s.state.writes,1);
 storage.queuedWorkoutSets=read;
 const other=domain.prepareQueuedSet(client.userId,{...render().feed.active,id:'other-session'},action(1,40));
 await storage.queueWorkoutSet(other);
 assert.equal((await render().patch({action:'finish',after:0})).status,'completed');
 assert.equal(storage.records.size,1);assert.equal(s.state.writes,2);
});
test('a callback retained before switching accounts cannot send changes as the new owner',async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);
 await render().refresh();const old=render();
 old.notify('first account notice');
 old.setSelectedPlanDay('3');
 s.state.owner='second-synthetic';
 assert.equal(await render().refresh(),true);
 assert.equal(render().feed.ownerId,'second-synthetic');
 const prior=s.state.writes;
 assert.equal(await old.toggleFavorite('bench'),null);
 assert.equal(await old.followup(old.feed.active,2),null);
 assert.equal(await old.rememberSetDraft(old.feed.active.items[0],0,action(0,40),action(0,20)),false);
 assert.equal(s.state.writes,prior);
 assert.equal(render().notice,'');
 assert.equal(render().selectedPlanDay,'1');
});
test('a changed account during reconnect hides the previous feed and retains its offline set until verified again',async t=>{
 const s=await server(t),storage=device(),fetch=s.fetch,headers=[];
 let switched=true;
 s.fetch=async(url,init)=>{
  if(init.method==='PATCH'){
   const expected=init.headers['X-DC-Training-Owner'];
   headers.push(expected);
   if(switched&&expected===encodeURIComponent(client.userId))return Response.json({error:'account changed'},{status:401});
  }
  return fetch(url,init);
 };
 const render=mount(s,storage);await render().refresh();
 s.state.offline=true;await render().refresh();await render().patch(action(0,40));
 s.state.offline=false;
 assert.equal(await render().refresh(),false);
 assert.equal(render().auth,'required');assert.equal(render().feed.active,null);
 assert.equal(render().queuedSets.length,0);assert.equal(storage.records.size,1);assert.equal(s.state.writes,0);
 switched=false;
 assert.equal(await render().refresh(),true);
 assert.equal(render().feed.active.items[0].results[0].weight,40);
 assert.equal(s.state.writes,1);assert.equal(storage.records.size,0);
 assert.deepEqual(headers,[client.userId,client.userId].map(encodeURIComponent));
});
test('interactive training writes identify the displayed account without changing the saved JSON',async t=>{
 const s=await server(t),storage=device(),fetch=s.fetch,seen=[];
 s.fetch=async(url,init)=>{
  if(init.method==='GET')return fetch(url,init);
  seen.push([url,init.method,init.headers['X-DC-Training-Owner'],JSON.parse(init.body)]);
  return Response.json({error:'account changed'},{status:401});
 };
 const render=mount(s,storage);
 for(const [url,method,body,invoke] of [
  ['/api/favorites','PUT',{exerciseId:'bench',favorite:true},c=>c.toggleFavorite('bench')],
  ['/api/program','POST',{exerciseId:'bench'},c=>c.savePlan({exerciseId:'bench'})],
  ['/api/program','PATCH',{mode:'fixed',version:0},c=>c.saveWorkoutPreference('fixed')],
  ['/api/program','DELETE',{exerciseId:'bench',dayId:'1'},c=>c.remove('bench')],
  ['/api/training','POST',{requestId:'synthetic',before:0},c=>c.start('synthetic',0)],
  ['/api/training/corrections','PATCH',{sessionId:'past'},c=>c.correctCompletedSet({sessionId:'past'})]
 ]){
  await render().refresh();assert.equal(await invoke(render()),null);
  assert.deepEqual(seen.shift(),[url,method,encodeURIComponent(client.userId),body]);
  assert.equal(render().auth,'required');assert.equal(render().feed.active,null);
 }
 assert.equal(seen.length,0);
});
test('a concurrent cancellation blocks an offline completion and releases the workout after failure',{timeout:5000},async t=>{
 const s=await server(t),storage=device(),fetch=s.fetch;
 const started=Promise.withResolvers(),release=Promise.withResolvers();
 s.fetch=async(url,init)=>{
  if(init.method==='PATCH'&&JSON.parse(init.body).action==='cancel'){
   started.resolve();await release.promise;
   return Response.json({error:'synthetic cancellation failed'},{status:503});
  }
  return fetch(url,init);
 };
 const a=mount(s,storage),b=mount(s,storage);
 await a().refresh();await b().refresh();
 s.state.offline=true;await b().refresh();s.state.offline=false;
 const cancelling=a().patch({action:'cancel'});
 await started.promise;
 try{
  const item=b().feed.active.items[0],base={...item.results[0],targetRpe:8};
  assert.equal(await b().rememberSetDraft(item,0,{...base,weight:38},base),false);
  assert.equal(await b().patch(action(0,35)),null);
  assert.match(b().notice,/השינוי לא נשמר/);
  assert.equal(storage.records.size,0);
 }finally{release.resolve();}
 assert.equal(await cancelling,null);
 assert.ok(await b().patch(action(0,35)));
 assert.equal(storage.records.size,1);
 await b().refresh();
 assert.equal(s.state.writes,1);
 assert.equal(b().feed.active.items[0].results[0].weight,35);
});
test('a replay cannot recreate a queued revision discarded before it acquired the lock',async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);
 await render().refresh();s.state.offline=true;await render().refresh();
 await render().patch(action(0,42));s.state.offline=false;
 const read=storage.queuedWorkoutSets;
 storage.queuedWorkoutSets=async owner=>{
  const snapshot=await read(owner);
  if(snapshot.length)await storage.acknowledgeQueuedSet(snapshot[0]);
  return snapshot;
 };
 await render().refresh();
 assert.equal(s.state.writes,0);assert.equal(render().queuedSets.length,0);
 assert.equal(render().feed.active.completedSets,0);
});
test('unavailable Web Locks preserves single-tab queue checks and never retries a failed write',async t=>{
 const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});
 t.after(()=>Object.defineProperty(globalThis,'navigator',nav));
 const s=await server(t),storage=device(),render=mount(s,storage);await render().refresh();
 s.state.offline=true;await render().refresh();await render().patch(action(0,38));
 assert.equal(await render().patch({action:'cancel'}),null);
 s.state.offline=false;s.state.loseResponse=true;await render().refresh();
 assert.equal(s.state.writes,1);assert.equal(storage.records.size,1);
 await render().refresh();assert.equal(storage.records.size,0);assert.equal(s.state.writes,1);
});
test('mixed fallback reads clear the old view before offline replay and leave its queue intact',async t=>{
 const s=await server(t),storage=device(),fetch=s.fetch;
 let mismatch=false;
 s.fetch=async(url,init)=>{
  if(!mismatch||init.method!=='GET')return fetch(url,init);
  if(url==='/api/training/bootstrap')return Response.json({},{status:404});
  const response=await fetch(url,init);
  response.headers.set('X-DC-Training-Owner',url==='/api/program'?'other':client.userId);
  return response;
 };
 const render=mount(s,storage);await render().refresh();
 s.state.offline=true;await render().refresh();await render().patch(action(0,39));
 s.state.offline=false;mismatch=true;
 assert.equal(await render().refresh(),false);
 const c=render();
 assert.equal(c.auth,'required');assert.equal(c.feed.active,null);
 assert.equal(c.plan.length+c.legacy.length+c.favorites.length+c.queuedSets.length,0);
 assert.equal(s.state.writes,0);assert.equal(storage.records.size,1);
 mismatch=false;await render().refresh();
 assert.equal(s.state.writes,1);assert.equal(storage.records.size,0);
 assert.equal(render().feed.active.items[0].results[0].weight,39);
});

for(const same of [true,false])test('replay racing a late '+(same?'matching':'different')+' completion checks the version conflict before clearing the queue',async t=>{
 const s=await server(t),storage=device(),send=s.fetch;
 let committed;
 s.fetch=async(url,init)=>{
  if(url==='/api/training'&&init.method==='PATCH'&&!committed){
   // The original request lands after bootstrap read the old version.
   const payload=JSON.parse(init.body);
   committed=await s.f.training.patch(client.userId,{...payload,weight:same?57.125:56});
  }
  return send(url,init);
 };
 const first=mount(s,storage);
 await first().refresh();s.state.offline=true;await first().refresh();
 await first().patch(action(0,57.125));assert.equal(storage.records.size,1);
 s.state.offline=false;
 const reload=mount(s,storage);
 await reload().refresh();
 assert.equal(s.state.writes,1);
 assert.equal(storage.records.size,same?0:1);
 assert.equal(reload().syncIssue,!same);
 assert.equal(reload().queuedSets.length,same?0:1);
 const current=(await s.f.training.feed(client.userId)).active;
 assert.equal(current.version,committed.version);
 assert.equal(current.completedSets,1);
 assert.equal(current.items[0].results[0].weight,same?57.125:56);
 assert.equal(reload().feed.active.version,current.version);
 if(!same){
  const [pending]=reload().queuedSets;
  assert.equal(pending.desired.weight,57.125);
  assert.equal(domain.matchQueuedSet(pending,client.userId,reload().feed.active),'conflict');
  assert.equal(reload().feed.active.items[0].results[0].weight,56);
  assert.ok(await reload().discardQueuedSet(pending));
  assert.equal(reload().syncIssue,false);
  assert.equal(reload().feed.active.items[0].results[0].weight,56);
  assert.equal(s.state.writes,1);
 }
 if(same){
  assert.ok(await reload().patch({action:'finish',after:0}));
  assert.equal((await s.f.training.feed(client.userId)).history.length,1);
 }
});

for(const variant of ['automatic','manual','disabled','changed version','second edit','later draft','unreadable drafts','5 kg step'])test('offline RPE correction and next load: '+variant,async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);
 await render().refresh();
 const first={...action(0,100),amount:8,actualRpe:6,autoNextLoad:true,step:2.5};
 await render().patch(first);
 const original=render().feed.active;
 assert.equal(original.items[0].results[1].weight,105);
 if(variant==='manual')await render().patch({...action(1,96.375),actualRpe:null,done:false});
 s.state.offline=true;await render().refresh();
 await render().patch({...first,actualRpe:9,autoNextLoad:variant!=='disabled',step:variant==='5 kg step'?5:2.5});
 if(variant==='later draft'){
  const context={ownerId:client.userId,sessionId:original.id,exerciseId:'bench',occurrenceId:'slot',setIndex:1};
  const base={...original.items[0].results[1],targetRpe:8};
  const draft=drafts.makeWorkoutDraft(context,base,{...base,weight:93.125,weightSource:'manual'});
  storage.loadWorkoutDrafts=async()=>[draft];
 }
 if(variant==='unreadable drafts')storage.loadWorkoutDrafts=async()=>{throw Error('offline storage blocked');};
 if(variant==='second edit')await render().patch(action(1,94));
 if(variant==='changed version')await s.f.training.patch(client.userId,{...action(2,89),id:original.id,version:original.version,actualRpe:null,done:false});
 s.state.offline=false;
 const restored=mount(s,storage);await restored().refresh();
 assert.equal(storage.records.size,0);
 const current=(await s.f.training.feed(client.userId)).active;
 const [corrected,next]=current.items[0].results;
 assert.equal(corrected.actualRpe,9);
 assert.equal(current.items[0].targetRpe,8);
 const expected={automatic:97.5,manual:96.375,'second edit':94,'5 kg step':100};
 assert.equal(next.weight,expected[variant]??105);
 if(variant==='later draft')assert.equal(restored().recoverSetDraft(current.items[0],1)?.fields.weight,93.125);
 assert.equal(next.weightSource,['manual','second edit'].includes(variant)?'manual':'automatic');
 assert.equal(next.done,variant==='second edit');
 assert.equal(next.actualRpe,variant==='second edit'?7:null);
 assert.equal(s.state.writes,['manual','second edit'].includes(variant)?3:2);
});

for(const variant of ['automatic','manual third','third draft','disabled','newer server','pain','lost last response']){
 test('reconnecting consecutive offline sets uses the last effort once: '+variant,async t=>{
  const s=await server(t),storage=device(),render=mount(s,storage);
  await render().refresh();
  if(variant==='manual third')await render().patch({...action(2,94.375),actualRpe:null,done:false});
  const base=render().feed.active,initialWrites=s.state.writes;
  s.state.offline=true;await render().refresh();
  await render().patch({...action(0,100),actualRpe:9,autoNextLoad:true,step:2.5,painDuring:variant==='pain'?2:0});
  await render().patch({...action(1,100),actualRpe:6,autoNextLoad:variant!=='disabled',step:2.5});
  assert.equal(storage.records.size,2);
  if(variant==='third draft'){
   const context={ownerId:client.userId,sessionId:base.id,exerciseId:'bench',occurrenceId:'slot',setIndex:2};
   const fields={...base.items[0].results[2],targetRpe:8};
   storage.loadWorkoutDrafts=async()=>[drafts.makeWorkoutDraft(context,fields,{...fields,weight:91.375,weightSource:'manual'})];
  }
  if(variant==='newer server')await s.f.training.patch(client.userId,{id:base.id,version:base.version,...action(2,20),weightSource:undefined,actualRpe:null,done:false,targetRpe:9});
  const request=s.fetch;
  s.fetch=async(url,init)=>{
   if(variant==='lost last response'&&init.method==='PATCH'&&JSON.parse(init.body).setIndex===1)s.state.loseResponse=true;
   return request(url,init);
  };
  s.state.offline=false;
  await mount(s,storage)().refresh();
  if(variant==='lost last response')assert.equal(storage.records.size,1);
  const reopened=mount(s,storage);await reopened().refresh();
  const current=reopened().feed.active;
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes-initialWrites,2);
  assert.equal(current.completedSets,2);
  const [first,second,third]=current.items[0].results;
  assert.deepEqual([first.actualRpe,second.actualRpe,second.weight,third.actualRpe??null,third.done],[9,6,100,null,false]);
  const automatic=variant==='automatic'||variant==='lost last response';
  assert.equal(third.weight,automatic?105:variant==='manual third'?94.375:20);
  assert.equal(third.weightSource,automatic?'automatic':base.items[0].results[2].weightSource);
  if(variant==='third draft')assert.equal(reopened().recoverSetDraft(current.items[0],2)?.fields.weight,91.375);
 });
}

function useStoredAccess(s){
 const fetch=s.fetch;
 s.fetch=async(url,init)=>{
  if(url!=='/api/training/bootstrap'||s.state.offline||s.state.denied)return fetch(url,init);
  const data=await readTrainingBootstrap(s.f.db,client.userId);
  // A stale program association can differ even with a valid entitlement.
  if(s.state.alternateAccess)data.program.access=s.state.alternateAccess;
  return Response.json(data);
 };
}
for(const timing of ['online','replay','during update']){
 test(`workout access lost after a successful read pauses edits on PATCH denial: ${timing}`,async t=>{
  const coached=timing==='replay';
  const s=await server(t,coached?[8,8,8]:8),storage=device();
  useStoredAccess(s);
  const expiry=s.f.sql.prepare('UPDATE training_access SET self_until=? WHERE user_id=?');
  const connection=s.f.sql.prepare('UPDATE care_connections SET active=? WHERE client_id=? AND staff_email=?');
  const expire=()=>expiry.run('2000-01-01',client.userId);
  let revokeOnReplay=false;
  const fetch=s.fetch;
  s.fetch=(url,init)=>{
   if(revokeOnReplay&&init.method==='PATCH')connection.run(0,client.userId,coach.email);
   return fetch(url,init);
  };
  const render=mount(s,storage);
  await render().refresh();const old=render();
  assert.equal(old.workoutAccessPaused,false);
  if(coached){
   s.state.offline=true;await render().refresh();
   assert.ok(await render().patch(action(0,57.125)));
   s.state.offline=false;revokeOnReplay=true;
   assert.equal(await render().refresh(),true);
   revokeOnReplay=false;
  }else{
   if(timing==='during update'){
    const prepare=s.f.db.prepare;
    s.f.db.prepare=query=>{
     if(query.startsWith('UPDATE training_sessions SET items_json')){
      s.f.db.prepare=prepare;
      expire();
     }
     return prepare(query);
    };
   }else expire();
   assert.equal(await old.patch(action(0,57.125)),null);
  }
  const paused=render(),pending=[...storage.records.values()];
  assert.equal(paused.syncIssue,true);
  assert.equal(paused.workoutAccessPaused,true);
  assert.equal(paused.feed.active.completedSets,0);
  assert.equal(paused.queuedSets.length,1);assert.equal(pending.length,1);
  assert.equal(await old.patch(action(1,60)),null);
  s.state.offline=true;await paused.refresh();
  assert.equal(render().workoutAccessPaused,true);
  assert.equal(await render().patch(action(1,60)),null);
  assert.deepEqual([...storage.records.values()],pending);assert.equal(s.state.writes,1);
  if(coached)connection.run(1,client.userId,coach.email);
  else expiry.run(old.access.selfUntil,client.userId);
  s.state.offline=false;await render().refresh();
  assert.equal(render().workoutAccessPaused,false);
  assert.equal(s.state.writes,2);assert.equal(storage.records.size,0);
  assert.equal(render().feed.active.completedSets,1);
  assert.equal(render().feed.active.items[0].results[0].weight,57.125);
 });
}
test('a coach-locked set count does not pause other workout edits',async t=>{
 const s=await server(t,[8,8,8]);useStoredAccess(s);
 const render=mount(s,device());await render().refresh();
 assert.equal(await render().patch({action:'addSet',exerciseId:'bench',occurrenceId:'slot'}),null);
 assert.equal(s.state.writes,1);assert.equal(render().workoutAccessPaused,false);
 assert.ok(await render().patch(action(0,55)));
 assert.equal(render().feed.active.completedSets,1);
});
for(const change of ['expired','coach disconnected','self to coached','coached to self','new assignment']){
 test(`verified access change pauses queued and stale workout edits until restoration: ${change}`,async t=>{
  const coached=change!=='expired'&&change!=='self to coached';
  const s=await server(t,coached?[8,8,8]:8),storage=device();
  useStoredAccess(s);
  const render=mount(s,storage);
  await render().refresh();const old=render(),session=old.feed.active;
  const expiry=s.f.sql.prepare('UPDATE training_access SET self_until=? WHERE user_id=?');
  const connection=s.f.sql.prepare('UPDATE care_connections SET active=? WHERE client_id=? AND staff_email=?');
  s.state.offline=true;await render().refresh();assert.ok(await render().patch(action(0,57.125)));
  const [pending]=storage.records.values();
  if(change==='expired')expiry.run('2000-01-01',client.userId);
  else if(change==='coach disconnected')connection.run(0,client.userId,coach.email);
  else s.state.alternateAccess=change==='coached to self'?{mode:'self',programId:null,canStart:true}:{mode:'coached',programId:randomUUID(),canStart:true};
  s.state.offline=false;assert.equal(await render().refresh(),true);
  const paused=render();
  assert.equal(paused.access.canStart,!!s.state.alternateAccess);
  assert.equal(s.state.writes,0);assert.equal(paused.workoutAccessPaused,true);
  assert.equal(paused.feed.active.id,session.id);assert.equal(paused.feed.active.completedSets,0);
  assert.equal(paused.queuedSets.length,1);assert.equal(paused.syncIssue,true);
  assert.equal(await old.patch(action(1,60)),null);
  assert.equal(await paused.patch({action:'addSet',exerciseId:'bench',occurrenceId:'slot'}),null);
  assert.equal(await paused.patch({action:'cancel'}),null);
  s.state.offline=true;await render().refresh();
  assert.equal(await render().patch(action(1,60)),null);
  assert.deepEqual([...storage.records.values()],[pending]);assert.equal(s.state.writes,0);
  if(change==='expired')expiry.run(old.access.selfUntil,client.userId);
  else if(change==='coach disconnected')connection.run(1,client.userId,coach.email);
  else delete s.state.alternateAccess;
  s.state.offline=false;await render().refresh();
  assert.equal(render().workoutAccessPaused,false);
  assert.equal(s.state.writes,1);assert.equal(storage.records.size,0);
  assert.equal(render().feed.active.completedSets,1);
  assert.equal(render().feed.active.items[0].results[0].weight,57.125);
 });
}
for(const closing of ['finish','cancel']){
 test(`confirmed set recovered after access expires still permits ${closing}`,async t=>{
  const s=await server(t),storage=device();useStoredAccess(s);
  const render=mount(s,storage);await render().refresh();
  s.state.loseResponse=true;await render().patch(action(0,55));
  assert.equal(storage.records.size,1);assert.equal(s.state.writes,1);
  s.f.sql.prepare("UPDATE training_access SET self_until='2000-01-01' WHERE user_id=?").run(client.userId);
  await render().refresh();
  assert.equal(storage.records.size,0);assert.equal(s.state.writes,1);
  assert.equal(render().workoutAccessPaused,true);
  assert.equal(await render().patch(action(1,60)),null);
  assert.equal(storage.records.size,0);assert.equal(s.state.writes,1);
  const saved=await render().patch({action:closing,after:0});
  assert.equal(saved.status,closing==='finish'?'completed':'cancelled');
  assert.equal(saved.completedSets,1);assert.equal(s.state.writes,2);
  assert.equal(render().workoutAccessPaused,false);
 });
}
test('denied bootstrap clears visible private data while keeping offline sets for the original account',async t=>{
 const s=await server(t),storage=device(),fetch=s.fetch;
 let restricted=false;
 s.fetch=(...args)=>restricted?Response.json({error:'Administrative account'},{status:403}):fetch(...args);
 const render=mount(s,storage);
 await render().refresh();
 s.state.offline=true;await render().refresh();
 await render().patch(action(0,51.25));
 assert.equal(render().queuedSets.length,1);
 s.state.offline=false;
 restricted=true;
 assert.equal(await render().refresh(),false);
 const denied=render();
 assert.equal(denied.auth,'error');
 assert.equal(denied.feed.ownerId,undefined);
 assert.equal(denied.feed.active,null);
 assert.equal(denied.plan.length,0);
 assert.equal(denied.queuedSets.length,0);
 assert.equal(storage.records.size,1);
 assert.equal(s.state.writes,0);
 restricted=false;
 await render().refresh();
 assert.equal(render().feed.active.items[0].results[0].weight,51.25);
 assert.equal(s.state.writes,1);
 assert.equal(storage.records.size,0);
});

test('draft receipt may wait for a held button before publishing the new workout version',async t=>{
 const s=await server(t),render=mount(s,device());
 await render().refresh();
 const version=render().feed.active.version;
 const release=Promise.withResolvers();
 let acknowledged=false;
 const pending=render().patch({...action(0,38),done:false},()=>{},()=>{acknowledged=true;return release.promise;});
 await new Promise(resolve=>setImmediate(resolve));
 try{
  assert.equal(acknowledged,true);
  assert.equal(s.state.writes,1);
  assert.equal((await s.f.training.feed(s.state.owner)).active.version,version+1);
  assert.equal(render().feed.active.version,version);
  assert.equal(render().busy,true);
 }finally{release.resolve();}
 assert.equal((await pending).version,version+1);
 assert.equal(render().feed.active.version,version+1);
 assert.equal(render().busy,false);
 assert.equal(s.state.writes,1);
});

for(const terminal of ['finish','cancel'])
for(const variant of ['correction','conflict','already saved','different owner','different session','different occurrence','unreadable','newer edit'])test(terminal+' checks local drafts: '+variant,async t=>{
 const s=await server(t),storage=device();
 let stored=[],unreadable=false;
 storage.loadWorkoutDrafts=async()=>{if(unreadable)throw Error('interrupted');return stored;};
 const render=mount(s,storage);
 await render().refresh();await render().patch(action(0,30));
 const session=render().feed.active,item=session.items[0];
 const ctx={ownerId:s.state.owner,sessionId:session.id,exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:0};
 if(variant==='different owner')ctx.ownerId='another';
 if(variant==='different session')ctx.sessionId='older';
 if(variant==='different occurrence')ctx.occurrenceId='repeated';
 const saved={...item.results[0],targetRpe:8};
 const draft=drafts.makeWorkoutDraft(ctx,variant==='conflict'?{...saved,weight:25}:saved,variant==='already saved'?saved:{...saved,weight:33.125,actualRpe:9});
 stored=[draft];unreadable=variant==='unreadable';
 const request=terminal==='finish'?{action:'finish',after:0}:{action:'cancel'};
 const expected=terminal==='finish'?'completed':'cancelled';
 const result=await render().patch(request);
 if(['correction','conflict','unreadable','newer edit'].includes(variant)){
  assert.equal(result?.status,undefined,'must not close over an unverified device draft');
  assert.equal(s.state.writes,1);
  assert.equal((await s.f.training.feed(s.state.owner)).active.id,session.id);
  if(unreadable)assert.equal(render().syncIssue,true);
  else assert.equal(render().finishDrafts.length,1);
  if(variant==='newer edit'){
   const previous=render().finishDrafts;
   stored=[{...draft,revision:'replacement'}];
   assert.equal(await render().patch(request,undefined,undefined,previous),null);
   assert.equal(s.state.writes,1);
   assert.equal((await render().patch(request,undefined,undefined,render().finishDrafts)).status,expected);
  }else{
   stored=[];unreadable=false;
   assert.equal((await render().patch(request)).status,expected);
  }
 }else assert.equal(result.status,expected);
 assert.equal(s.state.writes,2);
});

test('cancellation only cleans the confirmed draft revision without Web Locks',async t=>{
 const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});
 t.after(()=>Object.defineProperty(globalThis,'navigator',nav));
 const s=await server(t),storage=device(),request=s.fetch;
 let stored=[],acknowledged=[];
 storage.loadWorkoutDrafts=async()=>stored;
 storage.acknowledgeWorkoutDraft=async(key,revision)=>{
  acknowledged.push({key,revision});
  stored=stored.filter(d=>d.key!==key||d.revision!==revision);
  return false;
 };
 s.fetch=async(url,init)=>{
  if(init.method==='PATCH')stored=[{...stored[0],revision:'newer'}];
  return request(url,init);
 };
 const view=mount(s,storage);await view().refresh();
 const session=view().feed.active,item=session.items[0],base={...item.results[0],targetRpe:8};
 const context={ownerId:s.state.owner,sessionId:session.id,exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:0};
 const draft=drafts.makeWorkoutDraft(context,base,{...base,weight:93.125});
 stored=[draft];
 assert.equal(await view().patch({action:'cancel'}),null);
 assert.equal(acknowledged.length,0);
 assert.equal((await view().patch({action:'cancel'},undefined,undefined,view().finishDrafts)).status,'cancelled');
 assert.deepEqual(acknowledged,[{key:draft.key,revision:draft.revision}]);
 assert.equal(stored[0].revision,'newer');
 assert.equal(s.state.writes,1);
});

for(const variant of ['manual draft','autosave','memory only','storage error','other occurrence','other account','other workout','already synced','replaced receipt','queued successor','unreadable queue','no draft'])test('live RPE correction with next set on device: '+variant,async t=>{
 const s=await server(t),storage=device();
 let stored=[],unreadable=false;
 storage.loadWorkoutDrafts=async()=>{if(unreadable)throw Error('interrupted');return stored;};
 storage.acknowledgeWorkoutDraft=async(key,revision)=>{
  if(variant==='replaced receipt')return false;
  stored=stored.filter(d=>d.key!==key||d.revision!==revision);
  return true;
 };
 const render=mount(s,storage);
 await render().refresh();
 const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
 await render().patch(first);
 const session=render().feed.active,item=session.items[0];
 const base={...item.results[1],targetRpe:8};
 assert.equal(base.weight,105);
 const context={ownerId:s.state.owner,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:1};
 if(variant==='other occurrence')context.occurrenceId='repeated';
 if(variant==='other account')context.ownerId='another';
 if(variant==='other workout')context.sessionId='older';
 const fields={...base,weight:103.125,weightSource:'manual'};
 if(variant==='queued successor')await storage.queueWorkoutSet(domain.prepareQueuedSet(s.state.owner,session,action(1,103.125)));
 else if(variant==='memory only')assert.equal(await render().rememberSetDraft(item,1,fields,base),true);
 else if(variant==='unreadable queue'){
  const read=storage.queuedWorkoutSets;
  storage.queuedWorkoutSets=async()=>{storage.queuedWorkoutSets=read;throw Error('interrupted');};
 }
 else if(variant==='storage error')unreadable=true;
 else if(variant!=='no draft')stored=[drafts.makeWorkoutDraft(context,base,['already synced','replaced receipt'].includes(variant)?base:fields)];
 const correction={...first,actualRpe:9};
 await render().patch(correction,variant==='autosave'||variant==='queued successor'?()=>{}:undefined);
 if(variant==='unreadable queue'){
  const unchanged=(await s.f.training.feed(s.state.owner)).active.items[0].results;
  assert.deepEqual([unchanged[0].actualRpe,unchanged[1].weight,s.state.writes],[6,105,1]);
  assert.equal(render().storageRetry,true);
  assert.equal(render().queuedSets[0].desired.actualRpe,9);
  await render().refresh();
  assert.equal(render().storageRetry,false);
 }
 const current=(await s.f.training.feed(s.state.owner)).active;
 const [corrected,next]=current.items[0].results;
 assert.deepEqual([corrected.actualRpe,current.items[0].targetRpe,current.completedSets],[9,8,1]);
 assert.equal(next.weight,['manual draft','autosave','memory only','storage error','queued successor','replaced receipt'].includes(variant)?105:97.5);
 assert.equal(next.actualRpe,null);assert.equal(next.done,false);
 assert.equal(s.state.writes,2);
 assert.equal(render().storageRetry,variant==='storage error'||variant==='replaced receipt');
 if(variant==='already synced')assert.equal(stored.length,0,'old synced draft must not reappear as a conflict');
 if(variant==='queued successor'){
  await render().refresh();
  const second=render().feed.active.items[0].results[1];
  assert.deepEqual([second.weight,second.done],[103.125,true]);
  assert.equal(s.state.writes,3);
 }
 assert.equal(storage.records.size,0);
 assert.equal(correction.autoNextLoad,true);
 if(variant==='manual draft'||variant==='autosave'){
  await render().refresh();
  const recovered=render().recoverSetDraft(current.items[0],1);
  assert.equal(drafts.draftRecovery(recovered,context,{...next,targetRpe:8}),'restore');
  assert.equal(recovered.fields.weight,103.125);
 }
});

for(const variant of ['manual','no draft','autosave','direct fallback','preflight'])test('live set save recovers after interrupted device read: '+variant,async t=>{
 const s=await server(t),storage=device();
 let reads=0,interrupt=false,stored=[];
 storage.loadWorkoutDrafts=async()=>{
  if(interrupt&&++reads===(variant==='preflight'?1:2))throw new DOMException('interrupted','AbortError');
  return structuredClone(stored);
 };
 const view=mount(s,storage);
 await view().refresh();
 const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
 await view().patch(first);
 const session=view().feed.active,item=session.items[0],base={...item.results[1],targetRpe:8};
 const ctx={ownerId:s.state.owner,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:1};
 if(variant!=='no draft')stored=[drafts.makeWorkoutDraft(ctx,base,{...base,weight:91.375,weightSource:'manual'})];
 interrupt=true;
 if(variant==='direct fallback')storage.queueWorkoutSet=async()=>{throw Error('quota');};
 assert.ok(await view().patch({...first,actualRpe:9},variant==='autosave'?()=>{}:undefined));
 assert.equal(view().storageRetry,true);
 const [corrected,next]=(await s.f.training.feed(s.state.owner)).active.items[0].results;
 assert.deepEqual([corrected.actualRpe,next.weight,s.state.writes,storage.records.size],[9,105,2,0]);
 interrupt=false;
 await view().refresh();
 assert.equal(view().storageRetry,false);
 assert.equal(view().recoverSetDraft(item,1)?.fields.weight,variant==='no draft'?undefined:91.375);
 assert.equal(s.state.writes,2);
});

for(const variant of ['online','projection','lost second','all offline','out of order','manual next'])test('late first target keeps a completed set untargeted: '+variant,async t=>{
 const s=await server(t,null),storage=device(),render=mount(s,storage);
 await render().refresh();
 const early=variant==='out of order'?2:0;
 const targets=item=>Array.from(item.results,(_,i)=>training.targetRpeForSet(item,i));
 if(variant==='all offline'){s.state.offline=true;await render().refresh();}
 await render().patch({...action(early,100),targetRpe:null,actualRpe:9});
 if(variant==='manual next')await render().patch({...action(2,94.375),targetRpe:null,actualRpe:null,done:false});
 if(variant==='projection'||variant==='lost second'){s.state.offline=true;await render().refresh();}
 const second=await render().patch({...action(1,96.375),actualRpe:6,autoNextLoad:true,step:2.5});
 const expected=early===2?[8,8,null]:[null,8,8];
 if(variant==='projection'){
  assert.deepEqual(targets(second.items[0]),expected);
  assert.deepEqual(targets(render().feed.active.items[0]),[null,null,null]);
  return;
 }
 const interrupt=s.state.offline;
 if(interrupt){
  await render().patch({...action(2,95.125),targetRpe:7.5});
  orderMixedEdits(storage);
  const request=s.fetch;
  s.state.offline=false;
  const reconnect=mount({...s,fetch:(url,init)=>{
   if(init.method==='PATCH'&&JSON.parse(init.body).setIndex===1)s.state.loseResponse=true;
   return request(url,init);
  }},storage);
  await reconnect().refresh();
  assert.equal(s.state.writes,2);
  assert.equal(storage.records.size,2);
  expected[2]=7.5;
 }
 const retry=mount(s,storage);await retry().refresh();
 assert.equal(storage.records.size,0);
 const item=retry().feed.active.items[0];
 assert.deepEqual(targets(item),expected);
 assert.equal(item.results[early].actualRpe,9);
 if(early===0){
  const next=item.results[2];
  if(interrupt||variant==='manual next')assert.deepEqual([next.weight,next.weightSource],[interrupt?95.125:94.375,'manual']);
  else assert.deepEqual([next.weight,next.weightSource],[100,'automatic']);
 }
 assert.equal(s.state.writes,interrupt||variant==='manual next'?3:2);
 if(variant==='online'||variant==='manual next'){
  const corrected=await retry().patch({...action(1,96.375),actualRpe:9,autoNextLoad:true,step:2.5});
  const row=corrected.items[0];
  assert.deepEqual(targets(row),expected);
  assert.equal(row.results[1].actualRpe,9);
  assert.equal(row.results[2].weight,variant==='manual next'?94.375:95);
 }
 await retry().patch({action:'finish',after:0});
 const reopened=mount(s,storage);await reopened().refresh();
 assert.equal(reopened().feed.history.length,1);
 assert.deepEqual(targets(reopened().feed.history[0].items[0]),expected);
 assert.equal(reopened().feed.history[0].items[0].results[early].actualRpe,9);
});

for(const variant of ['projection','inherited','override','response lost','other target','other weight'])test('first independent target while offline: '+variant,async t=>{
 const s=await server(t,null),storage=device(),render=mount(s,storage);
 await render().refresh();s.state.offline=true;await render().refresh();
 const projected=await render().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5});
 if(variant==='projection'){
  assert.equal(training.targetRpeForSet(projected.items[0],1),8);
  assert.equal(training.targetRpeForSet(render().feed.active.items[0],1),null);
  return;
 }
 const secondTarget=variant==='override'?7.5:8;
 await render().patch({...action(1,96.375),actualRpe:6,targetRpe:secondTarget,autoNextLoad:true,step:2.5});
 assert.equal(s.state.writes,0);
 if(variant.startsWith('other')){
  const current=(await s.f.training.feed(client.userId)).active;
  await s.f.training.patch(client.userId,{...action(1,variant==='other weight'?88:20),id:current.id,version:current.version,done:false,actualRpe:null,weightSource:undefined,targetRpe:variant==='other target'?9:8});
 }
 s.state.offline=false;s.state.loseResponse=variant==='response lost';
 const fresh=mount(s,storage);
 await fresh().refresh();
 if(variant==='response lost')await fresh().refresh();
 const active=(await s.f.training.feed(client.userId)).active,item=active.items[0];
 if(variant.startsWith('other')){
  assert.ok(fresh().queuedSets.some(q=>q.setIndex===1));
  assert.equal(item.results[1].done,false);
  assert.equal(item.results[1].weight,variant==='other weight'?88:20);
  assert.equal(training.targetRpeForSet(item,1),variant==='other target'?9:8);
  return;
 }
 assert.equal(fresh().queuedSets.length,0);
 assert.equal(active.completedSets,2);
 assert.equal(training.targetRpeForSet(item,1),secondTarget);
 assert.equal(training.targetRpeForSet(item,2),8);
 assert.deepEqual([item.results[1].weight,item.results[1].weightSource,item.results[1].actualRpe],[96.375,'manual',6]);
 if(variant!=='response lost')assert.deepEqual([item.results[2].weight,item.results[2].weightSource,item.results[2].actualRpe],[100,'automatic',null]);
 await fresh().refresh();assert.equal(s.state.writes,2);
});

for(const variant of ['lost receipt','second request blocked','same target','manual third','other edit','new revision','missing evidence','damaged evidence'])test('interrupted first-target sync: '+variant,async t=>{
 const s=await server(t,null),storage=device(),render=mount(s,storage);
 await render().refresh();s.state.offline=true;await render().refresh();
 const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
 const target=variant==='same target'?8:7.5;
 await render().patch(first);
 await render().patch({...action(1,96.375),actualRpe:6,targetRpe:target,autoNextLoad:true,step:2.5});
 const second=[...storage.records.values()].find(q=>q.setIndex===1);
 assert.ok(second);
 if(variant==='missing evidence')delete second.predecessor;
 if(variant==='damaged evidence')second.predecessor={version:1,desired:{}};
 s.state.offline=false;
 const read=async()=> (await s.f.training.feed(client.userId)).active;
 if(variant==='other edit'){
  const base=await read();
  await s.f.training.patch(client.userId,{...first,id:base.id,version:base.version,weight:99,autoNextLoad:false});
 }else{
  const blocked=variant==='second request blocked';
  s.state.loseResponse=!blocked;
  const interrupted=mount({...s,fetch:(url,init)=>{
   if(blocked&&init.method==='PATCH'&&JSON.parse(init.body).setIndex===1)throw Error('offline again');
   return s.fetch(url,init);
  }},storage);
  await interrupted().refresh();
  const afterFirst=await read();
  assert.equal(afterFirst.completedSets,1);assert.equal(s.state.writes,1);
  assert.equal(storage.records.size,blocked?1:2);
  if(variant==='new revision')await s.f.training.patch(client.userId,{...first,id:afterFirst.id,version:afterFirst.version,autoNextLoad:false});
 }
 if(variant==='manual third'){
  const base=await read(),item=base.items[0];
  const ctx={ownerId:client.userId,sessionId:base.id,exerciseId:'bench',occurrenceId:'slot',setIndex:2};
  const saved={...item.results[2],targetRpe:8};
  storage.loadWorkoutDrafts=async()=>[drafts.makeWorkoutDraft(ctx,saved,{...saved,weight:98.125,weightSource:'manual'})];
 }
 const retry=mount(s,storage);
 await retry().refresh();
 await retry().refresh();
 const current=await read(),item=current.items[0];
 if(['other edit','new revision','missing evidence','damaged evidence'].includes(variant)){
  assert.equal(current.completedSets,1);assert.equal(item.results[1].done,false);
  assert.equal(storage.records.size,variant==='other edit'?2:1);assert.equal(retry().syncIssue,true);
  return;
 }
 assert.equal(current.completedSets,2);assert.equal(storage.records.size,0);assert.equal(s.state.writes,2);
 assert.equal(training.targetRpeForSet(item,1),target);
 assert.deepEqual([item.results[1].weight,item.results[1].weightSource,item.results[1].actualRpe],[96.375,'manual',6]);
 assert.equal(training.targetRpeForSet(item,2),8);
 assert.equal(item.results[2].weight,variant==='manual third'?20:100);
 assert.equal(item.results[2].actualRpe??null,null);
});

for(const [mode,targets] of [['coached',[8,7.5,8]],['self',8],['coached',[null,8,8]]])
for(const blocked of [false,true])test('resume '+mode+(targets[0]===null?' with a blank first target':'')+' targets after '+(blocked?'second request blocked':'first receipt lost'),async t=>{
 const s=await server(t,targets),storage=device(),render=mount(s,storage);
 const read=async()=> (await s.f.training.feed(client.userId)).active;
 const start=await read();
 assert.equal(start.planMode,mode);
 await render().refresh();s.state.offline=true;await render().refresh();
 for(const index of [0,1]){
  await render().patch({...action(index,index?96.375:100),occurrenceId:training.exerciseOccurrenceKey(start.items[0]),
   targetRpe:training.targetRpeForSet(start.items[0],index),actualRpe:6,autoNextLoad:true,step:2.5});
 }
 assert.equal(storage.records.size,2);
 s.state.offline=false;s.state.loseResponse=!blocked;
 const interrupted=mount({...s,fetch:(url,init)=>{
  if(blocked&&init.method==='PATCH'&&JSON.parse(init.body).setIndex===1)throw Error('offline again');
  return s.fetch(url,init);
 }},storage);
 await interrupted().refresh();
 assert.equal((await read()).completedSets,1);assert.equal(storage.records.size,blocked?1:2);
 const retry=mount(s,storage);await retry().refresh();await retry().refresh();
 const current=await read(),item=current.items[0];
 assert.equal(current.completedSets,2);assert.equal(storage.records.size,0);assert.equal(s.state.writes,2);
 assert.deepEqual([0,1,2].map(i=>training.targetRpeForSet(item,i)),Array.isArray(targets)?targets:[8,8,8]);
 assert.deepEqual(item.results.map(r=>[r.weight,r.weightSource,r.actualRpe??null]),[[100,'manual',6],[96.375,'manual',6],[100,'automatic',null]]);
});

for(const variant of ['lost first','lost second','blocked third','same first two','extra revision','missing evidence','damaged evidence'])test('three independent offline targets: '+variant,async t=>{
 const s=await server(t,null),storage=device(),render=mount(s,storage);
 const targets=[8,variant==='same first two'?8:7.5,9];
 const edits=[100,96.375,95.125].map((weight,i)=>({...action(i,weight),targetRpe:targets[i],actualRpe:i===2?8.5:6,autoNextLoad:true,step:2.5}));
 await render().refresh();s.state.offline=true;await render().refresh();
 for(const edit of edits)await render().patch(edit);
 assert.equal(storage.records.size,3);assert.equal(s.state.writes,0);
 s.state.offline=false;
 const committed=variant==='lost first'?1:2;
 const interrupted=mount({...s,fetch:(url,init)=>{
  if(init.method==='PATCH'){
   const index=JSON.parse(init.body).setIndex;
   if(variant==='blocked third'){
    if(index===2)throw Error('offline again');
   }else if(index===committed-1)s.state.loseResponse=true;
  }
  return s.fetch(url,init);
 }},storage);
 await interrupted().refresh();
 const feed=()=>s.f.training.feed(client.userId);
 const partial=(await feed()).active;
 assert.equal(partial.completedSets,committed);assert.equal(s.state.writes,committed);
 assert.equal(storage.records.size,variant==='blocked third'?1:4-committed);
 const third=[...storage.records.values()].find(q=>q.setIndex===2);
 if(variant==='extra revision')await s.f.training.patch(client.userId,{...edits[0],id:partial.id,version:partial.version,autoNextLoad:false});
 if(variant==='missing evidence')delete third.predecessor;
 if(variant==='damaged evidence')third.predecessor={version:1,earlier:[{}],desired:{}};
 const retry=mount(s,storage);await retry().refresh();
 const saved=(await feed()).active;
 if(['extra revision','missing evidence','damaged evidence'].includes(variant)){
  assert.equal(saved.completedSets,2);assert.equal(storage.records.size,1);assert.equal(retry().syncIssue,true);
  assert.equal(await retry().patch({action:'finish',after:0}),null);assert.equal(s.state.writes,2);
  return;
 }
 assert.equal(saved.completedSets,3);assert.equal(storage.records.size,0);assert.equal(s.state.writes,3);
 assert.equal((await retry().patch({action:'finish',after:0})).status,'completed');
 const reopened=mount(s,storage);await reopened().refresh();
 const {active,history}=reopened().feed;
 assert.equal(active,null);assert.equal(history.length,1);assert.equal(s.state.writes,4);
 const item=history[0].items[0];
 assert.deepEqual(Array.from(item.targetRpes),targets);
 assert.deepEqual(Array.from(item.results,r=>[r.weight,r.weightSource,r.actualRpe]),edits.map(e=>[e.weight,'manual',e.actualRpe]));
});

// The in-memory device can receive consecutive edits within one millisecond.
// Preserve the simulated user order for interruption and pain checks.
function orderMixedEdits(storage){
 let time=0;
 for(const entry of storage.records.values())entry.createdAt=++time;
}

for(const variant of ['both','manual','draft','disabled','later pain','new version','correction','next queued','lost last']){
 test('mixed offline loads: '+variant,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:3,reps:8,weight:12,targetRpe:8,occurrenceId:'extra'};
  const s=await server(t,8,extra),storage=device(),render=mount(s,storage);
  await render().refresh();
  const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
  if(variant==='manual')await render().patch({...action(1,94.375),actualRpe:null,done:false});
  if(variant==='correction')await render().patch(first);
  const base=render().feed.active,initial=s.state.writes;
  s.state.offline=true;await render().refresh();
  await render().patch({...first,actualRpe:variant==='correction'?9:6,autoNextLoad:variant!=='disabled'});
  await render().patch({...first,exerciseId:'goblet',occurrenceId:'extra',actualRpe:9,painDuring:variant==='later pain'?2:0});
  if(variant==='next queued')await render().patch({...first,setIndex:1,weight:96.375});
  if(variant==='draft'){
   const context={ownerId:client.userId,sessionId:base.id,exerciseId:'bench',occurrenceId:'slot',setIndex:1};
   const fields={...base.items.find(i=>i.exerciseId==='bench').results[1],targetRpe:8};
   storage.loadWorkoutDrafts=async()=>[drafts.makeWorkoutDraft(context,fields,{...fields,weight:91.375,weightSource:'manual'})];
  }
  if(variant==='new version')await s.f.training.patch(client.userId,{id:base.id,version:base.version,...action(2,20),weightSource:undefined,actualRpe:null,done:false,targetRpe:9});
  orderMixedEdits(storage);
  const request=s.fetch,patches=[];
  s.fetch=async(url,init)=>{
   if(init.method==='PATCH'){
    patches.push(JSON.parse(init.body));
    if(variant==='lost last'&&patches.length===2)s.state.loseResponse=true;
   }
   return request(url,init);
  };
  s.state.offline=false;
  await mount(s,storage)().refresh();
  const reopened=mount(s,storage);await reopened().refresh();
  const {items}=reopened().feed.active;
  const bench=items.find(i=>i.exerciseId==='bench'),goblet=items.find(i=>i.exerciseId==='goblet');
  const blocked=variant==='later pain'||variant==='new version';
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes-initial,variant==='next queued'?3:2);
  assert.equal(bench.results[1].weight,({manual:94.375,draft:20,disabled:20,correction:97.5,'next queued':96.375})[variant]??(blocked?20:105));
  assert.equal(goblet.results[1].weight,blocked?12:97.5);
  assert.equal(goblet.results[1].actualRpe??null,null);assert.equal(goblet.results[1].done,false);
  if(variant==='draft')assert.equal(reopened().recoverSetDraft(bench,1)?.fields.weight,91.375);
  if(variant==='next queued'){
   assert.deepEqual(patches.map(p=>[p.exerciseId,p.setIndex,p.autoNextLoad]),[['bench',0,false],['goblet',0,true],['bench',1,true]]);
   assert.equal(bench.results[1].weightSource,'manual');assert.equal(bench.results[2].weight,100);
  }
  if(blocked)assert.ok(patches.every(p=>!p.autoNextLoad));
 });
}

test('without Web Locks a second tab can queue a manual weight during mixed replay',async t=>{
 const extra={...training.defaultPrescription('goblet'),sets:3,reps:8,weight:12,targetRpe:8,occurrenceId:'extra'};
 const s=await server(t,8,extra),storage=device(),render=mount(s,storage);
 await render().refresh();const base=render().feed.active;
 s.state.offline=true;await render().refresh();
 const bench={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
 const goblet={...bench,exerciseId:'goblet',occurrenceId:'extra'};
 await render().patch(bench);await render().patch(goblet);
 orderMixedEdits(storage);
 const manual=domain.prepareQueuedSet(client.userId,base,{...goblet,setIndex:1,weight:81.125,autoNextLoad:false});
 const request=s.fetch;
 s.fetch=async(url,init)=>{
  if(init.method==='PATCH'&&JSON.parse(init.body).exerciseId==='bench')assert.equal(await storage.queueWorkoutSet(manual),true);
  return request(url,init);
 };
 s.state.offline=false;
 const retry=mount(s,storage);await retry().refresh();
 const read=async()=> (await s.f.training.feed(client.userId)).active.items.find(i=>i.exerciseId==='goblet');
 assert.equal((await read()).results[1].weight,12);
 assert.equal(retry().queuedSets.length,1);
 await retry().refresh();
 const result=(await read()).results[1];
 assert.deepEqual([result.weight,result.weightSource,result.done],[81.125,'manual',true]);
 assert.equal(storage.records.size,0);assert.equal(s.state.writes,3);
});

for(const variant of ['lost first','blocked second','draft','manual','prior pain','later pain','disabled','extra revision','legacy']){
 test('interrupted two-exercise round: '+variant,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:3,reps:8,weight:12,targetRpe:8,occurrenceId:'extra'};
  const s=await server(t,8,extra),storage=device(),render=mount(s,storage);
  await render().refresh();
  const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
  const second={...first,exerciseId:'goblet',occurrenceId:'extra',actualRpe:9};
  if(variant==='manual')await render().patch({...second,setIndex:1,weight:84.125,actualRpe:null,done:false,autoNextLoad:false});
  const base=render().feed.active,initial=s.state.writes;
  s.state.offline=true;await render().refresh();
  await render().patch({...first,painDuring:variant==='prior pain'?2:0});
  await render().patch({...second,painDuring:variant==='later pain'?2:0,autoNextLoad:variant!=='disabled'});
  orderMixedEdits(storage);
  const request=s.fetch,patches=[];
  s.fetch=async(url,init)=>{
   if(init.method==='PATCH'){
    if(variant==='blocked second'&&patches.length===1)throw Error('connection interrupted');
    patches.push(JSON.parse(init.body));
   }
   return request(url,init);
  };
  s.state.offline=false;s.state.loseResponse=variant!=='blocked second';
  await mount(s,storage)().refresh();
  assert.equal(s.state.writes-initial,1);
  assert.equal(storage.records.size,variant==='blocked second'?1:2);
  if(variant==='legacy')for(const q of storage.records.values())if(q.nextLoad)delete q.nextLoad.priorExercise;
  if(variant==='draft'){
   const context={ownerId:client.userId,sessionId:base.id,exerciseId:'goblet',occurrenceId:'extra',setIndex:1};
   const fields={...base.items.find(i=>i.exerciseId==='goblet').results[1],targetRpe:8};
   storage.loadWorkoutDrafts=async()=>[drafts.makeWorkoutDraft(context,fields,{...fields,weight:91.375,weightSource:'manual'})];
  }
  if(variant==='extra revision')await s.f.training.patch(client.userId,{id:base.id,version:base.version+1,...action(2,20),actualRpe:null,done:false});
  s.fetch=request;
  const retry=mount(s,storage);await retry().refresh();
  const reopened=mount(s,storage);await reopened().refresh();
  const {items,completedSets}=reopened().feed.active;
  const goblet=items.find(i=>i.exerciseId==='goblet'),next=goblet.results[1];
  assert.equal(s.state.writes-initial,2);assert.equal(completedSets,2);assert.equal(storage.records.size,0);
  assert.equal(goblet.results[0].actualRpe,9);
  const resumed=variant==='lost first'||variant==='blocked second';
  assert.equal(next.weight,resumed?97.5:variant==='manual'?84.125:12);
  assert.equal(next.weightSource==='automatic',resumed);
  assert.equal(next.done,false);assert.equal(next.actualRpe??null,null);
  if(variant==='draft')assert.equal(reopened().recoverSetDraft(goblet,1)?.fields.weight,91.375);
 });
}

const changes={
 removeSet:{},swap:{replacementId:'barbell-bench',confirmed:true},addSet:{},effortScale:{effortScale:'rir'},nextLoad:{setIndex:1,step:2.5}
};
for(const name of Object.keys(changes))test('stale exercise change checks the durable queue: '+name,async t=>{
 const s=await server(t),storage=device(),first=mount(s,storage),other=mount(s,storage);
 await first().refresh();
 if(name==='nextLoad')await first().patch(action(1,100));
 await other().refresh();
 const initial=s.state.writes;
 s.state.offline=true;await other().refresh();
 await other().patch(action(2,87.625));
 s.state.offline=false;
 assert.equal(first().queuedSets.length,0);
 const result=await first().patch({action:name,exerciseId:'bench',occurrenceId:'slot',...changes[name]});
 assert.equal(s.state.writes,initial);
 assert.equal(result,null);
 assert.equal(first().queuedSets.length,1);
 await first().refresh();await first().refresh();
 assert.equal(s.state.writes,initial+1);
 assert.equal(storage.records.size,0);
 const saved=first().feed.active.items[0];
 assert.equal(saved.exerciseId,'bench');assert.equal(saved.sets,3);
 assert.equal(saved.results[2].weight,87.625);assert.equal(saved.results[2].done,true);
});

for(const name of ['removeSet','swap','nextLoad']){
 for(const variant of ['draft','conflict','unreadable','other owner','other occurrence','synced','legacy action']){
  test('exercise change checks local edits: '+name+' '+variant,async t=>{
   const s=await server(t),storage=device();
   let stored=[],unreadable=false;
   storage.loadWorkoutDrafts=async()=>{if(unreadable)throw Error('interrupted');return stored;};
   const view=mount(s,storage);await view().refresh();
   if(name==='nextLoad')await view().patch(action(1,100));
   const initial=s.state.writes,session=view().feed.active,item=session.items[0];
   const ctx={ownerId:s.state.owner,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:2};
   if(variant==='other owner')ctx.ownerId='another';
   if(variant==='other occurrence')ctx.occurrenceId='repeated';
   const base={...item.results[2],targetRpe:8};
   const edit=drafts.makeWorkoutDraft(ctx,variant==='conflict'?{...base,weight:55}:base,
    variant==='synced'?base:{...base,weight:87.625,weightSource:'manual'});
   stored=[edit];unreadable=variant==='unreadable';
   const change={action:name,exerciseId:'bench',...(variant==='legacy action'?{}:{occurrenceId:'slot'}),...changes[name]};
   const result=await view().patch(change);
   if(['draft','conflict','unreadable','legacy action'].includes(variant)){
    assert.equal(s.state.writes,initial);
    assert.equal(result,null);
    assert.equal(view().feed.active.version,session.version);
    assert.equal(view().exerciseReview(item),unreadable?'unavailable':'draft');
    stored=[];unreadable=false;
    assert.ok(await view().patch(change));
   }else assert.ok(result);
   assert.equal(s.state.writes,initial+1);
   assert.equal(view().exerciseReview(item),undefined);
  });
 }
}

for(const variant of ['complete','autosave','offline']){
 test('a stale tab cannot submit over another tab’s manual draft for the same set: '+variant,async t=>{
  const s=await server(t),storage=device();
  let stored=[];
  storage.loadWorkoutDrafts=async()=>stored;
  const view=mount(s,storage);
  await view().refresh();
  if(variant==='offline'){s.state.offline=true;await view().refresh();}
  const session=view().feed.active,item=session.items[0],base={...item.results[0],targetRpe:8};
  const ctx={ownerId:s.state.owner,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:0};
  stored=[drafts.makeWorkoutDraft(ctx,base,{...base,weight:91.375,weightSource:'manual'})];
  const autosave=variant==='autosave';
  const result=await view().patch({...action(0,20),done:!autosave},autosave?()=>assert.fail('stale autosave started'):undefined);
  assert.equal(result,null);
  assert.match(view().notice,/רעננו ובדקו את הסט/);
  assert.equal(s.state.writes,0);
  assert.equal(storage.records.size,0);
 });
}

test('removing an untouched set leaves earlier drafts intact and holds the draft lock until acknowledgement',{timeout:5000},async t=>{
 const s=await server(t),storage=device(),request=s.fetch;
 const started=Promise.withResolvers(),release=Promise.withResolvers();
 let edits=[];
 storage.loadWorkoutDrafts=async()=>edits;
 s.fetch=async(url,init)=>{
  if(init.method==='PATCH'){started.resolve();await release.promise;}
  return request(url,init);
 };
 const view=mount(s,storage),other=mount(s,storage);
 await view().refresh();await other().refresh();
 const session=view().feed.active,item=session.items[0];
 const ctx={ownerId:s.state.owner,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:0};
 const base={...item.results[0],targetRpe:8};
 edits=[drafts.makeWorkoutDraft(ctx,base,{...base,weight:71.125,weightSource:'manual'})];
 const removal=view().patch({action:'removeSet',exerciseId:'bench',occurrenceId:'slot'});
 await started.promise;
 try{
  assert.equal(await other().rememberSetDraft(item,2,{...base,weight:87.625},base),false);
  assert.match(other().notice,/השינוי לא נשמר/);
 }finally{release.resolve();}
 assert.equal((await removal).items[0].sets,2);
 await view().refresh();
 assert.equal(view().recoverSetDraft(view().feed.active.items[0],0).fields.weight,71.125);
 assert.equal(s.state.writes,1);
});

for(const variant of ['pain','effort','note','same','legacy','new version','concurrent','lost','lost before commit','gateway','owner switch','denied','wrong workout']){
 test('finish receipt: '+variant,async t=>{
  const s=await server(t),view=mount({fetch:(...args)=>s.fetch(...args)},device());
  await view().refresh();await view().patch(action(0,77));
  const active=view().feed.active,initial=s.state.writes;
  const finish={action:'finish',after:4,feedback:{effort:7.5,note:'  local test note  '}};
  if(variant==='legacy')finish.feedback={effort:null,note:''};
  const earlier={...finish,id:active.id,version:active.version};
  const request=s.fetch;
  if(['lost','owner switch','denied'].includes(variant))s.state.loseResponse=true;
  else if(variant==='lost before commit')s.state.offline=true;
  else if(variant==='gateway')s.fetch=async(url,init)=>{
   const response=await request(url,init);
   return init.method==='PATCH'?new Response('gateway',{status:502}):response;
  };
  else if(variant==='wrong workout')s.fetch=async()=>Response.json({session:{...active,id:'other',status:'completed',after:4}});
  else{
   if(variant==='new version'){
    const updated=await s.f.training.patch(client.userId,{id:active.id,version:active.version,...action(0,81)});
    earlier.version=updated.version;
   }
   if(variant==='pain'||variant==='concurrent')earlier.after=1;
   if(variant==='effort')earlier.feedback={...finish.feedback,effort:5};
   if(variant==='note')earlier.feedback={...finish.feedback,note:'different'};
   if(variant==='legacy')delete earlier.feedback;
   const saved=await s.f.training.patch(client.userId,earlier);
   if(variant==='concurrent')s.fetch=async(url,init)=>init.method==='PATCH'?Response.json({session:saved,error:'concurrent'},{status:409}):request(url,init);
  }
  const result=await view().patch(finish);
  if(['same','legacy'].includes(variant)){
   assert.equal(result?.status,'completed');assert.equal(view().finishReview,null);return;
  }
  assert.equal(result,null,'a completed session alone does not confirm the submitted summary');
  assert.doesNotMatch(view().notice,/האימון נשמר בהיסטוריה/);
  if(variant==='wrong workout'){
   assert.equal(view().feed.active.id,active.id);assert.equal(view().feed.history.length,0);return;
  }
  if(['owner switch','denied','lost','gateway','lost before commit'].includes(variant)){
   assert.equal(view().finishReview,null);
   s.state.offline=false;
   if(variant==='owner switch')s.state.owner='second-synthetic';
   if(variant==='denied')s.state.denied=true;
   await view().refresh();
   if(['owner switch','denied'].includes(variant)){
    assert.equal(view().finishReview,null);
    s.state.owner=client.userId;s.state.denied=false;
    await view().refresh();assert.equal(view().finishReview,null);return;
   }
   if(variant==='lost before commit'){
    assert.equal(view().finishReview,null);assert.equal(view().feed.active.id,active.id);
    assert.equal(view().checkingFinish,false);
    assert.equal(s.state.writes,initial);
    assert.equal((await view().patch(finish)).status,'completed');
    assert.equal(view().finishReview,null);return;
   }
   assert.equal(s.state.writes,initial+1);
  }
  assert.equal(view().feed.history.length,1);assert.equal(view().feed.stats.total,1);
  const review=view().finishReview;
  assert.equal(review.saved.id,active.id);
  assert.equal(review.submitted.feedback.note,'local test note');
  assert.equal(review.status,['lost','gateway'].includes(variant)?'confirmed':variant==='new version'?'updated':'different');
  view().dismissFinishReview();await view().refresh();
  assert.equal(view().finishReview,null);
 });
}

for(const variant of ['fresh','lost receipt','manual next','changed first','old receipt']){
 test('replay keeps the current RPE sequence separate from a previous workout: '+variant,async t=>{
  const s=await server(t,null),storage=device(),render=mount(s,storage);
  await render().refresh();
  const previous=render().feed.active;
  s.state.offline=true;await render().refresh();
  await render().patch(action(0,variant==='old receipt'?55:60));
  const [old]=storage.records.values();
  const remote=(session,edit)=>s.f.training.patch(client.userId,{id:session.id,version:session.version,...edit});
  const saved=await remote(previous,action(0,55));
  await remote(saved,{action:'finish',after:0});
  const active=await s.f.training.start(client.userId,{requestId:randomUUID(),before:0});
  if(variant==='manual next')await remote(active,{...action(2,94.375),done:false,actualRpe:null,targetRpe:null});
  // The other tab can leave a matching receipt locally after the next workout opens.
  if(variant==='old receipt')storage.records.delete(old.key);
  s.state.offline=false;await render().refresh();
  assert.equal(render().feed.active.id,active.id);assert.equal(render().syncIssue,variant!=='old receipt');
  s.state.offline=true;await render().refresh();
  await render().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5});
  await render().patch({...action(1,96.375),actualRpe:6,targetRpe:7.5,autoNextLoad:true,step:2.5});
  if(variant==='old receipt')storage.records.set(old.key,old);
  orderMixedEdits(storage);
  s.state.offline=false;s.state.loseResponse=!['fresh','old receipt'].includes(variant);
  await render().refresh();
  if(variant==='changed first'){
   const partial=(await s.f.training.feed(client.userId)).active;
   await remote(partial,action(0,80));
  }
  const reopen=mount(s,storage);await reopen().refresh();
  const current=reopen().feed.active,row=current.items[0];
  assert.equal(current.id,active.id);
  assert.equal(reopen().feed.history.length,1);
  assert.equal(reopen().feed.history[0].items[0].results[0].weight,55);
  assert.deepEqual(reopen().queuedSets.filter(q=>q.sessionId===previous.id),variant==='old receipt'?[]:[old]);
  if(variant==='changed first'){
   assert.equal(current.completedSets,1);assert.equal(row.results[0].weight,80);
   assert.equal(row.results[1].done,false);assert.equal(storage.records.size,3);
   assert.equal(s.state.writes,1);return;
  }
  assert.equal(current.completedSets,2);
  assert.deepEqual(row.targetRpes,[8,7.5,8]);
  assert.equal(row.results[1].weight,96.375);assert.equal(row.results[1].actualRpe,6);
  assert.equal(row.results[2].weight,variant==='manual next'?94.375:100);
  assert.equal(row.results[2].weightSource,variant==='manual next'?'manual':'automatic');
  assert.equal(storage.records.size,variant==='old receipt'?0:1);
  assert.equal(s.state.writes,2);
 });
}

for(const replay of [false,true])test('workspace restriction during '+(replay?'reconnect':'set save')+' hides training and preserves the owner queue',async t=>{
 const s=await server(t),storage=device(),fetch=s.fetch;
 let restricted=true,attempts=0;
 s.fetch=async(url,init)=>{
  if(init.method!=='PATCH'||!restricted)return fetch(url,init);
  attempts++;
  const response=replay?interruptedBody(new TypeError('connection closed'),403):Response.json({error:'restricted'},{status:403});
  response.headers.set('X-DC-Workspace-Restricted','1');
  return response;
 };
 const render=mount(s,storage);
 await render().refresh();
 const stale=render();
 if(replay){
  s.state.offline=true;await render().refresh();
  await render().patch(action(0,51.25));
  await render().patch(action(1,48.5));
  s.state.offline=false;
  await render().refresh();
 }else await render().patch(action(0,51.25));
 const denied=render();
 assert.equal(denied.feed.active,null);
 assert.equal(denied.feed.ownerId,undefined);
 assert.equal(denied.auth,'error');
 assert.equal(denied.plan.length,0);
 assert.equal(denied.queuedSets.length,0);
 assert.equal(await stale.patch(action(2,40)),null);
 assert.equal(attempts,1);
 assert.equal(s.state.writes,0);
 const count=replay?2:1;
 assert.equal(storage.records.size,count);
 restricted=false;
 await render().refresh();
 assert.equal(render().feed.active.completedSets,count);
 assert.equal(render().feed.active.items[0].results[0].weight,51.25);
 assert.equal(storage.records.size,0);
 await render().refresh();
 assert.equal(s.state.writes,count);
});

for(const path of ['save','autosave','reconnect'])test('reverted next effort allows the preceding RPE correction on '+path,async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);
 await render().refresh();
 const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:0};
 await render().patch(first);
 const item=render().feed.active.items[0],base={...item.results[1],targetRpe:8};
 assert.equal(base.weight,105);
 if(path==='reconnect'){s.state.offline=true;await render().refresh();}
 assert.ok(await render().rememberSetDraft(item,1,{...base,actualRpe:9},base,false,undefined,{reviewActual:true}));
 assert.ok(await render().rememberSetDraft(item,1,{...base,actualRpe:null},base));
 assert.equal(s.state.writes,1);
 await render().patch({...first,actualRpe:9.5},path==='autosave'?()=>{}:undefined);
 if(path==='reconnect'){
  assert.equal(storage.records.size,1);
  s.state.offline=false;
  await render().refresh();
 }
 const current=(await s.f.training.feed(client.userId)).active;
 const [corrected,next]=current.items[0].results;
 assert.deepEqual([corrected.actualRpe,current.items[0].targetRpe,next.weight,next.weightSource,next.actualRpe,next.done],[9.5,8,96.25,'automatic',null,false]);
 assert.equal(current.completedSets,1);
 assert.equal(storage.records.size,0);
 assert.equal(s.state.writes,2);
});

for(const variant of ['manual','same weight','pain','unchanged'])test('refresh verifies the revision retired after a synced draft read: '+variant,async t=>{
 const s=await server(t),storage=device();
 let stored,replacement,attempts=0;
 storage.loadWorkoutDrafts=async()=>stored?[structuredClone(stored)]:[];
 storage.acknowledgeWorkoutDraft=async(key,revision)=>{
  attempts++;
  if(replacement)stored=replacement;
  if(stored.key!==key||stored.revision!==revision)return false;
  stored=undefined;
  return true;
 };
 const view=mount(s,storage);
 await view().refresh();
 const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:0};
 await view().patch(first);
 const session=view().feed.active,item=session.items[0],base={...item.results[1],targetRpe:8};
 assert.equal(base.weight,105);
 const ctx={ownerId:s.state.owner,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:1};
 stored=drafts.makeWorkoutDraft(ctx,base,base);
 if(variant!=='unchanged'){
  const fields=variant==='pain'?{...base,painDuring:4}:{...base,weight:variant==='manual'?91.375:105,weightSource:'manual'};
  replacement=drafts.makeWorkoutDraft(ctx,base,fields);
 }
 await view().refresh();
 assert.equal(attempts,1);
 assert.equal(view().storageRetry,!!replacement);
 assert.equal(view().recoverSetDraft(item,1),undefined);
 assert.equal(stored,replacement);
 if(replacement){
  await view().refresh();
  const recovered=view().recoverSetDraft(item,1);
  assert.equal(view().storageRetry,false);
  assert.equal(recovered.revision,replacement.revision);
  assert.deepEqual(recovered.fields,replacement.fields);
  assert.equal(attempts,1);
 }
 assert.equal(s.state.writes,1);
 assert.equal(storage.records.size,0);
});

test('late cleanup of a reverted effort keeps a newer same-weight manual override',{timeout:5000},async t=>{
 const s=await server(t),storage=device(),started=Promise.withResolvers(),release=Promise.withResolvers();
 storage.acknowledgeWorkoutDraft=async()=>{started.resolve();return release.promise;};
 const render=mount(s,storage);
 await render().refresh();
 const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:0};
 await render().patch(first);
 const item=render().feed.active.items[0],base={...item.results[1],targetRpe:8};
 await render().rememberSetDraft(item,1,{...base,actualRpe:9},base);
 const reverting=render().rememberSetDraft(item,1,base,base);
 await started.promise;
 assert.ok(await render().rememberSetDraft(item,1,{...base,weightSource:'manual'},base));
 release.resolve(true);
 await reverting;
 await render().patch({...first,actualRpe:9.5});
 const [corrected,next]=(await s.f.training.feed(s.state.owner)).active.items[0].results;
 assert.deepEqual([corrected.actualRpe,next.weight,next.done,s.state.writes],[9.5,105,false,2]);
});

for(const variant of ['reconnect','lost response','live','autosave','explicit','memory','other exercise','live other exercise','destination','conflict','zero','other owner','other session','manual next']){
 test('a local pain report protects the next load across the workout: '+variant,async t=>{
  const extra=variant.endsWith('other exercise')?{...training.defaultPrescription('goblet'),sets:2,reps:8,weight:12,targetRpe:8,occurrenceId:'extra'}:undefined;
  const s=await server(t,8,extra),storage=device();
  let edits=[];
  storage.loadWorkoutDrafts=async()=>edits;
  const view=mount(s,storage);
  await view().refresh();
  const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:0};
  if(variant==='explicit'||variant==='autosave')await view().patch({...first,actualRpe:8,autoNextLoad:false});
  if(variant==='manual next')await view().patch({...action(1,96.375),actualRpe:null,done:false});
  const session=view().feed.active,item=session.items.find(i=>i.occurrenceId===(extra?'extra':'slot'));
  const index=extra?0:variant==='destination'?1:2,base={...item.results[index],targetRpe:8};
  const ctx={ownerId:s.state.owner,sessionId:session.id,exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:index};
  if(variant==='other owner')ctx.ownerId='another';
  if(variant==='other session')ctx.sessionId='previous';
  const fields={...base,painDuring:variant==='zero'?0:4};
  const reconnect=['reconnect','lost response','other exercise','manual next'].includes(variant);
  const initial=s.state.writes;
  if(reconnect){
   s.state.offline=true;await view().refresh();
   await view().patch(first);
   assert.equal(storage.records.size,1);
   s.state.offline=false;
  }
  if(variant==='memory')await view().rememberSetDraft(item,index,fields,base);
  else edits=[drafts.makeWorkoutDraft(ctx,variant==='conflict'?{...base,weight:55}:base,fields)];
  if(reconnect){
   s.state.loseResponse=variant==='lost response';
   const restored=mount(s,storage);
   await restored().refresh();await restored().refresh();
   assert.equal(restored().recoverSetDraft(item,index)?.revision,edits[0].revision);
  }else if(variant==='explicit'){
   const adjust={action:'nextLoad',exerciseId:'bench',occurrenceId:'slot',setIndex:0,step:0};
   assert.equal(await view().patch(adjust),null);
   assert.equal(view().exerciseReview(item),'pain');
  }else await view().patch(first,variant==='autosave'?()=>{}:undefined);
  const active=(await s.f.training.feed(client.userId)).active;
  const [saved,next]=active.items.find(i=>i.occurrenceId==='slot').results;
  const allowed=['zero','other owner','other session'].includes(variant);
  if(!reconnect){
   const source=active.items.find(i=>i.occurrenceId==='slot');
   assert.equal(view().exerciseReview(source),allowed?undefined:'pain');
   if(variant==='live other exercise'){
    assert.ok(await view().patch({action:'addSet',exerciseId:'bench',occurrenceId:'slot'}));
    assert.equal(view().exerciseReview(source),'pain');
   }
   if(variant==='live'){
    edits=[];
    await view().refresh();
    assert.equal(view().exerciseReview(source),undefined);
   }
  }
  assert.equal(next.weight,variant==='manual next'?96.375:allowed?105:20);
  assert.equal(next.weightSource,variant==='manual next'?'manual':allowed?'automatic':undefined);
  assert.equal(next.done,false);
  assert.equal(saved.actualRpe,variant==='explicit'?8:6);
  assert.equal(active.completedSets,1);
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,initial+(variant==='explicit'?0:variant==='live other exercise'?2:1));
 });
}

for(const variant of ['live','autosave','explicit','memory','reconnect','lost response','queued','manual','synced','outside trend','other owner']){
 test('an unresolved RPE correction in the three-set trend protects the next load: '+variant,async t=>{
  const offset=variant==='outside trend'?1:0;
  const s=await server(t,8,undefined,4+offset),storage=device();
  let edits=[];
  storage.loadWorkoutDrafts=async()=>edits;
  const view=mount(s,storage);
  await view().refresh();
  // At RPE 9 the first estimate is below the second. Correcting it to 6
  // produces three declining estimates and vetoes the proposed increase.
  await view().patch({...action(0,100),actualRpe:9});
  if(offset)await view().patch({...action(1,100),actualRpe:9});
  await view().patch({...action(1+offset,98),actualRpe:6});
  const third={...action(2+offset,96),actualRpe:6,autoNextLoad:true,step:0};
  if(['autosave','explicit','queued'].includes(variant))await view().patch({...third,autoNextLoad:false,actualRpe:variant==='explicit'?6:8});
  if(variant==='manual')await view().patch({...action(3,93.125),done:false,actualRpe:null});
  const session=view().feed.active,item=session.items[0],base={...item.results[0],targetRpe:8};
  const ctx={ownerId:variant==='other owner'?'different':client.userId,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:0};
  const fields={...base,actualRpe:variant==='synced'?9:6};
  const before=s.state.writes;
  const reconnect=['reconnect','lost response'].includes(variant);
  if(reconnect){
   s.state.offline=true;await view().refresh();await view().patch(third);
   assert.equal(storage.records.size,1);
   s.state.offline=false;
  }
  if(variant==='queued'){
   const q=domain.prepareQueuedSet(client.userId,session,{...action(0,100),actualRpe:6});
   await storage.queueWorkoutSet(q);
  }else if(variant==='memory')await view().rememberSetDraft(item,0,fields,base);
  else edits=[drafts.makeWorkoutDraft(ctx,base,fields)];
  if(reconnect){
   s.state.loseResponse=variant==='lost response';
   const restored=mount(s,storage);
   await restored().refresh();await restored().refresh();
   assert.equal(storage.records.size,0);
  }else if(variant==='explicit'){
   assert.equal(await view().patch({action:'nextLoad',exerciseId:'bench',occurrenceId:'slot',setIndex:2,step:0}),null);
   assert.equal(view().exerciseReview(item),'trend');
  }else await view().patch(third,['autosave','queued'].includes(variant)?()=>{}:undefined);
  const active=(await s.f.training.feed(client.userId)).active;
  const results=active.items[0].results,next=results[3+offset];
  assert.deepEqual([results[0].actualRpe,results[2+offset].actualRpe,active.completedSets],[9,6,3+offset]);
  const clear=['synced','outside trend','other owner'].includes(variant);
  assert.equal(next.weight,variant==='manual'?93.125:clear?100.8:20);
  assert.equal(next.weightSource,variant==='manual'?'manual':clear?'automatic':undefined);
  assert.equal(s.state.writes,before+(variant==='explicit'?0:1));
  if(!reconnect)assert.equal(view().exerciseReview(item),clear?undefined:'trend');
  if(variant==='live'){
   const editor=mount(s,storage);
   await editor().refresh();
   await editor().patch({...action(0,100),actualRpe:6});
   await editor().patch({action:'nextLoad',exerciseId:'bench',occurrenceId:'slot',setIndex:2,step:0});
   assert.equal(editor().feed.active.items[0].results[3].weight,96);
  }
 });
}

test('a stale autosave cannot raise the next load over a pain report queued in another tab',async t=>{
 const s=await server(t),storage=device(),editor=mount(s,storage),viewer=mount(s,storage);
 await editor().refresh();
 await editor().patch({...action(0,100),actualRpe:8});
 await viewer().refresh();
 s.state.offline=true;await editor().refresh();
 await editor().patch({...action(2,20),done:false,actualRpe:null,painDuring:4});
 assert.equal(storage.records.size,1);
 s.state.offline=false;
 await viewer().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:0},()=>{});
 assert.equal(viewer().feed.active.items[0].results[1].weight,20);
 assert.equal(viewer().exerciseReview(viewer().feed.active.items[0]),'pain');
 await editor().refresh();
 const [first,next,report]=editor().feed.active.items[0].results;
 assert.deepEqual([first.actualRpe,next.weight,report.painDuring],[6,20,4]);
 assert.equal(storage.records.size,0);
 assert.equal(s.state.writes,3);
});

for(const variant of ['lost second','blocked third','uninterrupted','manual','draft','prior pain','extra revision','missing evidence','altered evidence']){
 test('replay of an alternating round before another bench set: '+variant,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:3,reps:8,weight:12,targetRpe:8,occurrenceId:'extra'};
  const s=await server(t,8,extra),storage=device(),render=mount(s,storage);
  await render().refresh();
  const first={...action(0,100),actualRpe:8,autoNextLoad:true,step:2.5};
  const second={...first,exerciseId:'goblet',occurrenceId:'extra',actualRpe:9};
  if(variant==='manual')await render().patch({...action(2,94.375),actualRpe:null,done:false});
  const base=render().feed.active,initial=s.state.writes;
  s.state.offline=true;await render().refresh();
  await render().patch(first);
  await render().patch({...second,painDuring:variant==='prior pain'?2:0});
  await render().patch({...first,setIndex:1,actualRpe:6});
  orderMixedEdits(storage);
  const request=s.fetch,patches=[];
  s.fetch=async(url,init)=>{
   if(init.method==='PATCH'){
    if(variant==='blocked third'&&patches.length===2)throw Error('connection interrupted');
    patches.push(JSON.parse(init.body));
    if(patches.length===2&&!['blocked third','uninterrupted'].includes(variant))s.state.loseResponse=true;
   }
   return request(url,init);
  };
  s.state.offline=false;
  await mount(s,storage)().refresh();
  assert.equal(s.state.writes-initial,variant==='uninterrupted'?3:2);
  assert.equal(storage.records.size,variant==='blocked third'?1:variant==='uninterrupted'?0:2);
  const tail=[...storage.records.values()].find(q=>q.setIndex===1);
  if(variant==='missing evidence')delete tail.nextLoad.priorRound;
  if(variant==='altered evidence')tail.nextLoad.priorRound[0].desired.weight=82;
  if(variant==='draft'){
   const context={ownerId:client.userId,sessionId:base.id,exerciseId:'bench',occurrenceId:'slot',setIndex:2};
   const fields={...base.items.find(i=>i.exerciseId==='bench').results[2],targetRpe:8};
   storage.loadWorkoutDrafts=async()=>[drafts.makeWorkoutDraft(context,fields,{...fields,weight:91.375,weightSource:'manual'})];
  }
  if(variant==='extra revision')await s.f.training.patch(client.userId,{id:base.id,version:base.version+2,...action(2,20),weightSource:undefined,actualRpe:null,done:false,targetRpe:9});
  s.fetch=request;
  const retry=mount(s,storage);await retry().refresh();
  const reopened=mount(s,storage);await reopened().refresh();
  const {items,completedSets}=reopened().feed.active;
  const bench=items.find(i=>i.exerciseId==='bench'),next=bench.results[2];
  assert.equal(s.state.writes-initial,3);assert.equal(completedSets,3);assert.equal(storage.records.size,0);
  assert.equal(bench.results[1].actualRpe,6);
  const resumed=['lost second','blocked third','uninterrupted'].includes(variant);
  assert.equal(next.weight,resumed?105:variant==='manual'?94.375:20);
  assert.equal(next.weightSource==='automatic',resumed);
  assert.equal(next.done,false);assert.equal(next.actualRpe??null,null);
  if(variant==='draft')assert.equal(reopened().recoverSetDraft(bench,2)?.fields.weight,91.375);
 });
}

for(const variant of ['lost first','lost second','blocked second','blocked third','manual','draft','later pain','changed revision','new version','disabled']){
 test('restarting two alternating exercises with several writes left: '+variant,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:3,reps:8,weight:12,targetRpe:8,occurrenceId:'extra'};
  const s=await server(t,8,extra),storage=device(),render=mount(s,storage);
  await render().refresh();
  const bench={...action(0,100),actualRpe:8,autoNextLoad:true,step:2.5};
  const goblet={...bench,exerciseId:'goblet',occurrenceId:'extra'};
  if(variant==='manual')await render().patch({...action(2,94.375),actualRpe:null,done:false});
  const base=render().feed.active,initial=s.state.writes;
  s.state.offline=true;await render().refresh();
  await render().patch(bench);await render().patch(goblet);
  await render().patch({...bench,setIndex:1,actualRpe:6,autoNextLoad:variant!=='disabled'});
  await render().patch({...goblet,setIndex:1,actualRpe:9,painDuring:variant==='later pain'?2:0});
  orderMixedEdits(storage);
  const committed=['lost first','blocked second'].includes(variant)?1:2;
  const blocked=variant.startsWith('blocked');
  const interrupted=mount({...s,fetch:(url,init)=>{
   if(init.method==='PATCH'){
    if(blocked&&s.state.writes-initial===committed)throw Error('offline again');
    if(!blocked&&s.state.writes-initial===committed-1)s.state.loseResponse=true;
   }
   return s.fetch(url,init);
  }},storage);
  s.state.offline=false;
  await interrupted().refresh();
  assert.equal(s.state.writes-initial,committed);
  assert.equal(storage.records.size,4-committed+Number(!blocked));
  if(variant==='changed revision')[...storage.records.values()][0].revision='replacement';
  if(variant==='new version')await s.f.training.patch(client.userId,{id:base.id,version:base.version+committed,...action(2,20),weightSource:undefined,actualRpe:null,done:false,targetRpe:9});
  if(variant==='draft'){
   const context={ownerId:client.userId,sessionId:base.id,exerciseId:'bench',occurrenceId:'slot',setIndex:2};
   const fields={...base.items.find(i=>i.exerciseId==='bench').results[2],targetRpe:8};
   storage.loadWorkoutDrafts=async()=>[drafts.makeWorkoutDraft(context,fields,{...fields,weight:91.375,weightSource:'manual'})];
  }
  await mount(s,storage)().refresh();
  const reopened=mount(s,storage);await reopened().refresh();
  const {items,completedSets}=reopened().feed.active;
  assert.equal(s.state.writes-initial,4);assert.equal(completedSets,4);assert.equal(storage.records.size,0);
  const [a,b]=['bench','goblet'].map(id=>items.find(i=>i.exerciseId===id));
  const safe=!['later pain','changed revision','new version'].includes(variant);
  const adjustBench=safe&&!['manual','draft','disabled'].includes(variant);
  assert.deepEqual([a.results[2].weight,b.results[2].weight],[adjustBench?105:variant==='manual'?94.375:20,safe?97.5:12]);
  assert.deepEqual([a.results[2].weightSource==='automatic',b.results[2].weightSource==='automatic'],[adjustBench,safe]);
  assert.deepEqual([a.results[1].actualRpe,b.results[1].actualRpe],[6,9]);
  if(variant==='draft')assert.equal(reopened().recoverSetDraft(a,2)?.fields.weight,91.375);
 });
}

for(const variant of ['completion','correction','unreadable','empty','other session','other account','manual next']){
 test('direct set save after a failed queue transaction: '+variant,async t=>{
  const s=await server(t),storage=device(),editor=mount(s,storage),stale=mount(s,storage);
  await editor().refresh();
  const edit={...action(0,100),actualRpe:8,autoNextLoad:true,step:2.5};
  if(variant==='correction')await editor().patch(edit);
  await stale().refresh();
  const base=editor().feed.active,initial=s.state.writes;
  const blocked=['completion','correction','unreadable'].includes(variant);
  if(blocked||variant==='manual next'){
   s.state.offline=true;await editor().refresh();
   await editor().patch(variant==='manual next'?action(1,93.125):{...edit,actualRpe:9});
   s.state.offline=false;
  }else if(variant!=='empty'){
   const session=variant==='other session'?{...base,id:'another'}:base;
   await storage.queueWorkoutSet(domain.prepareQueuedSet(variant==='other account'?'other':client.userId,session,edit));
  }
  const revision=[...storage.records.values()][0]?.revision;
  const read=storage.queuedWorkoutSets;
  storage.queueWorkoutSet=async()=>{throw Error('transaction aborted');};
  if(variant==='unreadable')storage.queuedWorkoutSets=async()=>{throw Error('read failed');};
  const saved=await stale().patch({...edit,actualRpe:6});
  assert.equal(s.state.writes-initial,blocked?0:1);
  assert.equal(saved===null,blocked);
  assert.equal([...storage.records.values()][0]?.revision,revision);
  if(variant==='unreadable')assert.equal(stale().syncIssue,true);
  else if(blocked)assert.equal(stale().queuedSets[0].revision,revision);
  storage.queuedWorkoutSets=read;
  await editor().refresh();await stale().refresh();
  const [first,next]=stale().feed.active.items[0].results;
  assert.equal(first.actualRpe,blocked?9:6);
  assert.equal(next.weight,blocked?97.5:variant==='manual next'?93.125:105);
  assert.equal(s.state.writes-initial,variant==='manual next'?2:1);
  assert.equal(storage.records.size,variant.startsWith('other')?1:0);
 });
}

for(const variant of ['live','autosave','second','rounded','manual','recorded','disabled','old client','wrong source','offline','lost response','new revision','offline draft','later draft','source draft','other correction','outside','pain','unrelated']){
 test('an earlier correction cancels a stale increase on the open set: '+variant,async t=>{
  const offset=variant==='outside'?1:0,s=await server(t,8,undefined,4+offset),storage=device();
  let edits=[];
  storage.loadWorkoutDrafts=async()=>edits;
  const view=mount(s,storage);
  await view().refresh();
  const second=variant==='second',step=variant==='rounded'?2.5:0;
  if(offset)await view().patch({...action(0,100),actualRpe:9});
  await view().patch({...action(offset,100),actualRpe:second?6:9});
  await view().patch({...action(offset+1,98),actualRpe:second?9:6});
  await view().patch({...action(offset+2,96),actualRpe:6,autoNextLoad:true,step});
  const initial=step?100:100.8;
  assert.equal(view().feed.active.items[0].results[offset+3].weight,initial);
  if(variant==='manual')await view().patch({...action(3,93.125),done:false,actualRpe:null});
  if(variant==='recorded')await view().patch({...action(3,initial),done:false,actualRpe:7,weightSource:'automatic'});
  const session=view().feed.active,item=session.items[0],before=s.state.writes;
  const corrected=second?1:0;
  const change={...action(corrected,second?98:100),actualRpe:variant==='unrelated'?9.5:6,autoNextLoad:variant!=='disabled',step};
  if(variant!=='old client')change.trendSource=variant==='wrong source'?1:offset+2;
  if(variant==='pain')change.painDuring=4;
  const offline=['offline','lost response','new revision','offline draft'].includes(variant);
  if(offline){s.state.offline=true;await view().refresh();}
  if(variant==='autosave'){
   const base={...item.results[0],targetRpe:8};
   await view().rememberSetDraft(item,0,{...base,actualRpe:6},base);
  }
  const pending=['later draft','source draft','other correction','offline draft'].includes(variant);
  if(pending){
   const index=variant==='source draft'?2:variant==='other correction'?1:3;
   const base={...item.results[index],targetRpe:8};
   edits=[drafts.makeWorkoutDraft({ownerId:client.userId,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:index},base,{...base,weight:92,weightSource:'manual'})];
  }
  await view().patch(change,variant==='autosave'?()=>{}:undefined);
  if(offline){
   assert.equal(storage.records.size,1);
   if(variant==='new revision')await s.f.training.patch(client.userId,{id:session.id,version:session.version,...action(1,98),actualRpe:6.5});
   s.state.offline=false;s.state.loseResponse=variant==='lost response';
   const restored=mount(s,storage);
   await restored().refresh();await restored().refresh();
   assert.equal(storage.records.size,0);
  }
  const saved=(await s.f.training.feed(client.userId)).active,results=saved.items[0].results;
  assert.equal(results[corrected].actualRpe,change.actualRpe);
  assert.deepEqual([s.state.writes-before,saved.completedSets,results[offset+3].done],[1,offset+3,false]);
  const hold=['live','autosave','second','rounded','offline','lost response'].includes(variant);
  assert.equal(results[offset+3].weight,hold?96:variant==='manual'?93.125:initial);
  assert.equal(results[offset+3].weightSource,variant==='manual'?'manual':'automatic');
  assert.deepEqual(results[offset+2],item.results[offset+2]);
 });
}

for(const variant of ['source','queued source','pain','queued pain','other owner','synced','manual','completed','clean','saved manual','changed RPE','rounded','storage error','target']){
 test('an open-set autosave rechecks the calculated weight: '+variant,async t=>{
  const s=await server(t),storage=device();
  let edits=[],unreadable=false;
  storage.loadWorkoutDrafts=async()=>{if(unreadable)throw Error('drafts unavailable');return edits;};
  const view=mount(s,storage);
  await view().refresh();
  const first={...action(0,100),actualRpe:8,autoNextLoad:true,step:0};
  await view().patch(first);
  if(variant==='saved manual')await view().patch({...action(1,93.125),done:false,actualRpe:null});
  if(variant==='changed RPE')await view().patch({...first,actualRpe:10,autoNextLoad:false});
  const session=view().feed.active,item=session.items[0],before=s.state.writes;
  const pain=variant.includes('pain'),index=pain?2:0;
  const base={...item.results[index],targetRpe:8};
  const ctx={ownerId:variant==='other owner'?'different':client.userId,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:index};
  const fields=pain?{...base,painDuring:4}:{...base,actualRpe:variant==='synced'?8:10};
  if(variant.startsWith('queued'))await storage.queueWorkoutSet(domain.prepareQueuedSet(client.userId,session,{...action(index,base.weight),...fields}));
  else if(['source','pain','other owner','synced','manual','completed','target'].includes(variant))edits=[drafts.makeWorkoutDraft(ctx,base,fields)];
  const target=variant==='target'?9:8,amount=target===9?8:7;
  const proposed=variant==='manual'?97.125:variant==='rounded'?102.5:102.5641;
  const next={...action(1,proposed),done:variant==='completed',actualRpe:variant==='completed'?7:null,
   weightSource:variant==='manual'?'manual':'automatic',targetRpe:target,amount};
  await view().rememberSetDraft(item,1,next,{...item.results[1],targetRpe:8});
  unreadable=variant==='storage error';
  await view().patch(next,()=>{});
  const active=(await s.f.training.feed(client.userId)).active,open=active.items[0].results[1];
  assert.deepEqual([s.state.writes-before,open.amount,open.done,training.targetRpeForSet(active.items[0],1)],[1,amount,next.done,target]);
  const held=['source','queued source','pain','queued pain','changed RPE','storage error','target'].includes(variant);
  assert.equal(open.weight,held?100:variant==='saved manual'?93.125:proposed);
  assert.equal(open.weightSource,['manual','saved manual'].includes(variant)?'manual':'automatic');
  if(['source','queued source','target'].includes(variant))assert.equal(view().exerciseReview(item),'trend');
  if(pain)assert.equal(view().exerciseReview(item),'pain');
  if(unreadable)assert.equal(view().exerciseReview(item),'loadStorage');
 });
}

for(const variant of ['reps','target','actual','partial','manual','replace manual','autosave','memory','explicit','queued','conflict','other owner','later set','synced']){
 test('next-set edits only hold previews that depend on the pending fields: '+variant,async t=>{
  const s=await server(t),storage=device();
  let edits=[];
  storage.loadWorkoutDrafts=async()=>edits;
  const view=mount(s,storage);
  await view().refresh();
  const first={...action(0,100),actualRpe:8,autoNextLoad:true,step:0};
  await view().patch(first);
  if(variant==='replace manual')await view().patch({...action(1,93.125),actualRpe:null,done:false});
  const session=view().feed.active,item=session.items[0],initial=s.state.writes;
  const index=variant==='later set'?2:1,base={...item.results[index],targetRpe:8};
  const ctx={ownerId:variant==='other owner'?'another':s.state.owner,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:index};
  const change=variant==='target'?{targetRpe:7}:variant==='actual'?{actualRpe:7}:
   variant.includes('manual')?{weight:91.375,weightSource:'manual'}:
   ['partial','synced'].includes(variant)?{}:{amount:10};
  const fields={...base,...change};
  if(variant==='memory')await view().rememberSetDraft(item,index,fields,base);
  else if(variant==='queued')await storage.queueWorkoutSet(domain.prepareQueuedSet(s.state.owner,session,{...action(1,100),amount:10}));
  else edits=[drafts.makeWorkoutDraft(ctx,variant==='conflict'?{...base,weight:55}:base,fields,undefined,false,variant==='partial'?'actual':undefined)];
  if(variant==='explicit')assert.equal(await view().patch({action:'nextLoad',exerciseId:'bench',occurrenceId:'slot',setIndex:0,step:0}),null);
  else await view().patch({...first,actualRpe:6},['autosave','queued'].includes(variant)?()=>{}:undefined);
  const [saved,next]=(await s.f.training.feed(s.state.owner)).active.items[0].results;
  const clear=['other owner','later set','synced'].includes(variant);
  assert.deepEqual([s.state.writes-initial,saved.actualRpe],variant==='explicit'?[0,8]:[1,6]);
  assert.deepEqual([next.weight,next.amount,next.done],[clear?105:base.weight,8,false]);
  assert.equal(view().exerciseReview(item),clear||variant==='manual'?undefined:'destination');
  if(variant==='reps'){
   await view().refresh();
   assert.equal(view().exerciseReview(item),undefined);
   assert.equal(view().recoverSetDraft(item,index)?.fields.amount,10);
   assert.equal(s.state.writes,initial+1);
  }
 });
}

for(const variant of ['same tab','reopen','four sets','coached','first target','lost first','lost middle','lost last','manual','pending weight','new effort','pending pain','declining']){
 test('replay checks draft receipts against the latest confirmed sets: '+variant,async t=>{
  const count=['four sets','lost middle'].includes(variant)?4:3;
  const lostIndex={'lost first':0,'lost middle':1,'lost last':count-1}[variant];
  const target=variant==='coached'?[8,8,8,8]:variant==='first target'?null:8;
  const s=await server(t,target,undefined,count+1),storage=device();
  const edits=new Map();
  storage.rememberWorkoutDraft=async record=>{edits.set(record.key,record);return true;};
  storage.loadWorkoutDrafts=async()=>[...edits.values()];
  storage.acknowledgeWorkoutDraft=async(key,revision)=>edits.get(key)?.revision===revision&&edits.delete(key);
  const view=mount(s,storage);
  await view().refresh();
  if(variant==='manual')await view().patch({...action(count,93.125),actualRpe:null,done:false});
  const session=view().feed.active,item=session.items[0],before=s.state.writes;
  const cache=(index,fields)=>{
   const ctx={ownerId:s.state.owner,sessionId:session.id,exerciseId:'bench',occurrenceId:'slot',setIndex:index};
   const base={...item.results[index],targetRpe:training.targetRpeForSet(item,index)};
   const record=drafts.makeWorkoutDraft(ctx,base,{...base,...fields});
   edits.set(record.key,record);
  };
  s.state.offline=true;await view().refresh();
  for(let i=0;i<count;i++){
   const weight=variant==='declining'?[120,110,100][i]:100;
   const change={...action(i,weight),actualRpe:i===count-1?6:8,autoNextLoad:true,step:0};
   await view().rememberSetDraft(item,i,change,{...item.results[i],targetRpe:training.targetRpeForSet(item,i)});
   await view().patch(change);
  }
  assert.equal(storage.records.size,count);
  assert.equal(s.state.writes,before);
  if(variant==='pending weight')cache(count,{weight:91.375,weightSource:'manual'});
  if(variant==='pending pain')cache(count,{painDuring:3});
  const request=s.fetch;
  s.fetch=async(url,init)=>{
   const index=init.method==='PATCH'?JSON.parse(init.body).setIndex:null;
   if(index===lostIndex)s.state.loseResponse=true;
   const response=await request(url,init);
   if(variant==='new effort'&&index===0)cache(0,{...action(0,100),actualRpe:9});
   return response;
  };
  s.state.offline=false;
  const restored=variant==='same tab'?view:mount(s,storage);
  await restored().refresh();
  if(lostIndex!==undefined){
   assert.equal(storage.records.size,count-lostIndex);
   await mount(s,storage)().refresh();
  }
  const reloaded=mount(s,storage);
  await reloaded().refresh();
  const saved=reloaded().feed.active,open=saved.items[0].results[count];
  assert.deepEqual([s.state.writes-before,saved.completedSets,storage.records.size,open.done],[count,count,0,false]);
  const pending=['pending weight','new effort','pending pain'].includes(variant);
  assert.equal(edits.size,pending?1:0);
  assert.equal(open.weight,pending?20:variant==='manual'?93.125:variant==='declining'?100:105);
  assert.equal(open.weightSource,pending?undefined:variant==='manual'?'manual':'automatic');
 });
}

for(const failure of ['TimeoutError','AbortError','InvalidStateError'])for(const variant of ['retry','signed out'])test('queue '+failure+' keeps a completion draft out of autosave until recheck: '+variant,async t=>{
 const s=await server(t),storage=device(),session=(await s.f.training.feed(client.userId)).active;
 const item=session.items[0],change=action(0,91.375),queued=domain.prepareQueuedSet(client.userId,session,change);
 await storage.queueWorkoutSet(queued);
 const record=drafts.makeWorkoutDraft(queued,{...item.results[0],targetRpe:8},change);
 let unreadable=true,reads=0,retired=false;
 const read=storage.queuedWorkoutSets;
 storage.queuedWorkoutSets=async owner=>{
  if(unreadable)throw Object.assign(new Error('queue unavailable'),{name:failure});
  return read(owner);
 };
 storage.loadWorkoutDrafts=async()=>{reads++;return retired?[]:[record];};
 storage.acknowledgeWorkoutDraft=async(key,revision)=>{
  assert.deepEqual([key,revision],[record.key,record.revision]);
  retired=true;return true;
 };
 const render=mount(s,storage);
 await render().refresh();
 assert.equal(render().storageRetry,true);
 assert.equal(render().busy,false);
 assert.equal(render().recoverSetDraft(item,0),undefined);
 assert.deepEqual([reads,s.state.writes,storage.records.size],[0,0,1]);
 unreadable=false;s.state.denied=variant==='signed out';
 await render().refresh();
 assert.equal(render().storageRetry,false);
 if(s.state.denied){
  assert.equal(render().auth,'required');
  assert.equal(render().feed.active,null);
  assert.deepEqual([reads,s.state.writes,storage.records.size],[0,0,1]);
  return;
 }
 assert.deepEqual([reads,s.state.writes,storage.records.size,retired],[1,1,0,true]);
 assert.equal(render().feed.active.completedSets,1);
 assert.equal(render().feed.active.items[0].results[0].weight,91.375);
});

for(const variant of ['manual next','signed out','lost reply'])test('interrupted queue read after recording an RPE correction: '+variant,async t=>{
 const s=await server(t),storage=device(),editor=mount(s,storage);
 await editor().refresh();
 const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
 await editor().patch(first);
 const stale=mount(s,storage);
 await stale().refresh();
 if(variant==='manual next'){
  s.state.offline=true;await editor().refresh();
  await editor().patch(action(1,93.125));
  s.state.offline=false;
 }
 const read=storage.queuedWorkoutSets;
 storage.queuedWorkoutSets=async()=>{throw Error('queue snapshot aborted');};
 const pending=await stale().patch({...first,actualRpe:9});
 assert.equal(pending.items[0].results[0].actualRpe,9);
 assert.equal(s.state.writes,1);
 assert.equal(stale().storageRetry,true);
 const size=variant==='manual next'?2:1;
 assert.equal(storage.records.size,size);
 storage.queuedWorkoutSets=read;
 s.state.denied=variant==='signed out';
 s.state.loseResponse=variant==='lost reply';
 await stale().refresh();
 if(s.state.denied){
  assert.equal(stale().auth,'required');
  assert.equal(stale().feed.active,null);
  assert.equal(s.state.writes,1);
  assert.equal(storage.records.size,1);
  return;
 }
 if(variant==='lost reply'){
  assert.equal(storage.records.size,1);
  await stale().refresh();
 }
 const [corrected,next]=stale().feed.active.items[0].results;
 assert.equal(corrected.actualRpe,9);
 assert.equal(next.weight,variant==='manual next'?93.125:97.5);
 assert.equal(next.weightSource,variant==='manual next'?'manual':'automatic');
 assert.equal(s.state.writes,size+1);
 assert.equal(storage.records.size,0);
 assert.equal(stale().storageRetry,false);
});

for(const fault of ['draft abort','queue abort','newer draft','newer queue','removed queue','unreadable queue']){
 test('discarding a conflicting offline set protects concurrent edits after '+fault,async t=>{
  const s=await server(t),storage=device(),session=(await s.f.training.feed(client.userId)).active;
  const local=action(0,57.125),queued=domain.prepareQueuedSet(client.userId,session,local);
  const draft=drafts.makeWorkoutDraft(queued,{...session.items[0].results[0],targetRpe:8},local);
  let stored=draft,interrupt=true;
  await storage.queueWorkoutSet(queued);
  storage.loadWorkoutDrafts=async()=>stored?[stored]:[];
  storage.acknowledgeWorkoutDraft=async(key,revision)=>{
   if(interrupt&&fault==='draft abort')throw Error('interrupted draft removal');
   if(stored&&(key!==stored.key||revision!==stored.revision))return false;
   stored=null;
   return true;
  };
  const remove=storage.acknowledgeQueuedSet;
  storage.acknowledgeQueuedSet=async q=>{
   if(interrupt&&fault==='queue abort')throw Error('interrupted queue removal');
   return remove(q);
  };
  await s.f.training.patch(client.userId,{...action(0,56),id:session.id,version:session.version});
  const render=mount(s,storage);
  await render().refresh();
  const c=render();
  assert.ok(c.syncIssue);
  const before=c.queuedSets[0];
  if(fault==='newer draft')stored={...draft,revision:randomUUID(),fields:{...draft.fields,weight:62.125}};
  if(fault==='removed queue')await remove(queued);
  if(fault==='newer queue')storage.records.set(queued.key,{...queued,revision:randomUUID()});
  if(fault==='unreadable queue')storage.queuedWorkoutSets=async()=>{throw Error('read aborted');};
  const expected=storage.records.get(queued.key);
  assert.equal(await c.discardQueuedSet(before),false);
  assert.deepEqual(storage.records.get(queued.key),expected);
  assert.equal(render().queuedSets[0]?.revision,before.revision);
  assert.equal(render().recoverSetDraft(session.items[0],0),undefined);
  assert.equal(render().syncIssue,true);
  if(fault==='newer draft')assert.equal(stored.fields.weight,62.125);
  else if(fault!=='queue abort')assert.equal(stored.revision,draft.revision);
  if(fault.endsWith('abort')){
   interrupt=false;
   assert.ok(await render().discardQueuedSet(before));
   assert.equal(storage.records.size,0);
   assert.equal(stored,null);
   assert.equal(render().queuedSets.length,0);
   assert.equal(render().syncIssue,false);
  }
  assert.equal(s.state.writes,0);
  assert.equal(render().feed.active.items[0].results[0].weight,56);
 });
}

for(const fault of ['interrupted read','still unreadable','delete aborted','other revision','changed during delete','missing']){
 test('discard a queued set after access paused and draft recovery failed: '+fault,async t=>{
  const s=await server(t),storage=device();
  useStoredAccess(s);
  let stored,unreadable=false,interrupt=true;
  storage.rememberWorkoutDraft=async d=>{stored=structuredClone(d);return true;};
  storage.loadWorkoutDrafts=async(owner,id)=>{
   assert.equal(owner,client.userId);
   if(unreadable)throw new DOMException('Draft read interrupted','AbortError');
   return stored&&stored.sessionId===id?[structuredClone(stored)]:[];
  };
  storage.acknowledgeWorkoutDraft=async(key,revision)=>{
   if(interrupt&&fault==='delete aborted')throw Error('Draft removal interrupted');
   if(interrupt&&fault==='changed during delete')stored={...stored,revision:randomUUID()};
   if(stored&&(key!==stored.key||revision!==stored.revision))return false;
   stored=null;
   return true;
  };
  const editor=mount(s,storage);
  await editor().refresh();
  const item=editor().feed.active.items[0],change=action(0,57.125);
  s.state.offline=true;
  await editor().refresh();
  assert.ok(await editor().rememberSetDraft(item,0,change,{...item.results[0],targetRpe:8}));
  assert.ok(await editor().patch(change));
  s.state.offline=false;
  s.state.alternateAccess={mode:'coached',programId:randomUUID(),canStart:true};
  unreadable=true;
  const view=mount(s,storage);
  await view().refresh();
  assert.ok(view().workoutAccessPaused&&view().storageRetry);
  const [queued]=view().queuedSets;
  assert.equal(queued.draftRevision,stored.revision);
  unreadable=fault==='still unreadable';
  if(fault==='other revision')stored={...stored,revision:randomUUID()};
  if(fault==='missing')stored=null;
  if(['still unreadable','delete aborted','changed during delete'].includes(fault)){
   assert.equal(await view().discardQueuedSet(queued),false);
   assert.equal(storage.records.get(queued.key).revision,queued.revision);
   assert.ok(stored);
   interrupt=false;
   unreadable=false;
  }
  assert.ok(await view().discardQueuedSet(queued));
  assert.equal(storage.records.size,0);
  delete s.state.alternateAccess;
  await view().refresh();
  assert.equal(view().workoutAccessPaused,false);
  const restored=view().recoverSetDraft(item,0);
  if(fault==='other revision'||fault==='changed during delete'){
   assert.notEqual(stored.revision,queued.draftRevision);
   assert.equal(restored.revision,stored.revision);
  }else{
   assert.equal(stored,null);
   assert.equal(restored,undefined);
  }
  assert.equal(s.state.writes,0);
 });
}

for(const original of [true,false])test('discard after reload preserves a separate draft with identical fields, original draft: '+original,async t=>{
 const s=await server(t),storage=device(),editor=mount(s,storage);
 let stored=null;
 storage.loadWorkoutDrafts=async()=>stored?[stored]:[];
 storage.rememberWorkoutDraft=async d=>{stored=d;return true;};
 storage.acknowledgeWorkoutDraft=async()=>assert.fail('the matching fields belong to a newer edit');
 await editor().refresh();
 const session=editor().feed.active,item=session.items[0],base={...item.results[0],targetRpe:8};
 const change=action(0,57.125);
 s.state.offline=true;await editor().refresh();
 if(original)assert.ok(await editor().rememberSetDraft(item,0,change,base));
 assert.ok(await editor().patch(change));
 const [queued]=editor().queuedSets;
 stored=drafts.makeWorkoutDraft(queued,base,change);
 await s.f.training.patch(client.userId,{...action(0,56),id:session.id,version:session.version});
 s.state.offline=false;
 const reload=mount(s,storage);
 await reload().refresh();
 assert.equal(reload().recoverSetDraft(item,0),undefined);
 assert.ok(await reload().discardQueuedSet(reload().queuedSets[0]));
 assert.equal(reload().recoverSetDraft(item,0).revision,stored.revision);
 assert.equal(storage.records.size,0);
 assert.equal(s.state.writes,0);
});

for(const variant of ['stale','wrong session','missing items','wrong RPE','autosave','direct fallback','cancel']){
 test('workout receipt keeps unconfirmed edits: '+variant,async t=>{
  const s=await server(t),storage=device(),request=s.fetch;
  let stored=[],deleted=0,displayed=0;
  storage.rememberWorkoutDraft=async draft=>{stored=[draft];return true;};
  storage.loadWorkoutDrafts=async()=>stored;
  storage.acknowledgeWorkoutDraft=async()=>{deleted++;stored=[];return true;};
  if(variant==='direct fallback')storage.queueWorkoutSet=async()=>{throw Error('quota');};
  const view=mount({fetch:async(url,init)=>{
   const response=await request(url,init);
   if(init.method!=='PATCH')return response;
   const {session}=await response.json();
   if(variant==='wrong session')session.id='other';
   else if(variant==='stale')session.version--;
   else if(variant==='missing items')delete session.items;
   else if(variant==='cancel')session.status='active';
   else session.items[0].results[0].actualRpe=9;
   return Response.json({session});
  }},storage);
  await view().refresh();
  const active=view().feed.active,item=active.items[0],change={...action(0,42),done:variant!=='autosave'};
  assert.ok(await view().rememberSetDraft(item,0,change,{...item.results[0],targetRpe:8}));
  const cancel=variant==='cancel',auto=variant==='autosave';
  if(cancel)assert.equal(await view().patch({action:'cancel'}),null);
  const result=await view().patch(cancel?{action:'cancel'}:change,auto?()=>{}:undefined,()=>{displayed++;},view().finishDrafts);
  assert.deepEqual([deleted,displayed,stored.length],[0,0,1]);
  assert.equal(result,null);
  assert.deepEqual(view().feed.active,active);
  assert.equal(s.state.writes,1);
  if(!auto&&!cancel&&variant!=='direct fallback'){
   assert.equal(view().syncIssue,true);
   assert.equal(view().queuedSets.length,1);
   await view().refresh();
   assert.deepEqual([s.state.writes,view().queuedSets.length,view().feed.active.items[0].results[0].actualRpe],[1,0,7]);
  }
 });
}

const inconsistentActive=new Map([
 ['bootstrap missing baseline',session=>{delete session.before;}],
 ['bootstrap invalid baseline',session=>{session.before=11;}],
 ['bootstrap changed baseline',session=>{session.before=0;}],
 ['bootstrap changed start time',session=>{session.startedAt='2026-01-01T10:00:00Z';}],
 ['bootstrap missing start time',session=>{delete session.startedAt;}],
 ['direct retrospective',session=>{session.retrospective={source:'free'};}],
 ['direct finished time',session=>{session.finishedAt=session.startedAt;}],
 ['direct changed baseline conflict',session=>{session.before=0;}],
 ['replay changed baseline conflict',session=>{session.version++;session.before=0;}],
 ['replay invalid end score',session=>{session.version++;session.after=3;}],
 ['direct stale completion',session=>{session.completedSets=0;}],
 ['missing completion',session=>{delete session.completedSets;}],
 ['direct missing plan size',session=>{delete session.plannedSets;}],
 ['wrong plan size',session=>{session.plannedSets--;}],
 ['stale completion conflict',session=>{session.completedSets=0;}],
 ['wrong plan size conflict',session=>{session.plannedSets++;}],
 ['bootstrap wrong completion',session=>{session.completedSets++;}],
 ['bootstrap missing plan size',session=>{delete session.plannedSets;}],
]);
for(const variant of [...inconsistentActive.keys(),'replay','replay conflict','invalid version','empty workout','missing exercise','duplicate occurrence','missing result','missing weight','direct missing amount','bad effort','bad pain','bad count','direct','direct conflict','bootstrap']){
 test('partial workout cannot acknowledge a set or advance the queue: '+variant,async t=>{
  const extra=['missing exercise','duplicate occurrence'].includes(variant)?{...training.defaultPrescription('goblet'),occurrenceId:'extra'}:undefined;
  const s=await server(t,8,extra),storage=device(),send=s.fetch;
  const direct=variant.startsWith('direct'),bootstrap=variant.startsWith('bootstrap');
  const corruptActive=inconsistentActive.get(variant);
  if(variant.includes('changed baseline')){
   const owner=client.userId,initial=(await s.f.training.feed(owner)).active;
   await s.f.training.patch(owner,{id:initial.id,version:initial.version,action:'cancel'});
   await s.f.training.start(owner,{requestId:randomUUID(),before:3,dayId:'1'});
  }
  let intercept=false;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!intercept)return response;
   if(bootstrap){
    if(url!=='/api/training/bootstrap')return response;
    const data=await response.json();
    if(corruptActive)corruptActive(data.feed.active);
    else data.feed.active.items[0].results.pop();
    return Response.json(data);
   }
   if(init.method!=='PATCH')return response;
   const {session}=await response.json();
   if(corruptActive)corruptActive(session);
   else if(variant==='invalid version')session.version=String(session.version);
   else if(variant==='empty workout')session.items=[];
   else if(variant==='missing exercise')session.items=session.items.filter(i=>i.occurrenceId==='slot');
   else if(variant==='duplicate occurrence'){
    const saved=session.items.find(i=>i.occurrenceId==='slot');
    session.items=[saved,structuredClone(saved)];
   }
   else if(variant==='missing result')session.items[0].results[2]=null;
   else if(variant==='missing weight')delete session.items[0].results[2].weight;
   else if(variant==='direct missing amount')delete session.items[0].results[2].amount;
   else if(variant==='bad effort')session.items[0].results[2].actualRpe=7.25;
   else if(variant==='bad pain')session.items[0].results[2].painDuring='0';
   else if(variant==='bad count')session.items[0].results[2].amount=101;
   else session.items[0].results.pop();
   return Response.json({session},{status:variant.endsWith('conflict')?409:200});
  };
  const view=mount(s,storage);
  await view().refresh();
  const active=view().feed.active;
  if(!direct){
   s.state.offline=true;await view().refresh();
   assert.ok(await view().patch(action(0,100)));
   assert.ok(await view().patch(action(1,97.5)));
   s.state.offline=false;
  }
  intercept=true;
  if(direct)assert.equal(await view().patch(action(0,100)),null);
  else await view().refresh();
  assert.deepEqual([s.state.writes,storage.records.size],[bootstrap?0:1,direct?1:2]);
  assert.deepEqual(view().feed.active,active);
  if(!bootstrap)assert.ok(view().syncIssue);
  intercept=false;
  assert.ok(await view().refresh());
  const saved=view().feed.active;
  assert.deepEqual([s.state.writes,storage.records.size,saved.completedSets],[direct?1:2,0,direct?1:2]);
  assert.deepEqual(saved.items[0].results.map(row=>row.weight),[100,direct?20:97.5,20]);
  assert.equal(saved.plannedSets,active.plannedSets);
  assert.equal(saved.startedAt,active.startedAt);
  if(variant.includes('changed baseline')){
   assert.equal(saved.before,3);
   assert.equal(nextSetLoad(saved.items[0],saved.completedSets-1,saved,0).weight,null);
  }
 });
}

for(const newer of [false,true])test('discard waits for the effort blur write and respects a newer revision: '+newer,async t=>{
 const s=await server(t),storage=device(),started=Promise.withResolvers(),release=Promise.withResolvers();
 let stored=null;
 storage.loadWorkoutDrafts=async()=>stored?[stored]:[];
 storage.rememberWorkoutDraft=async record=>{
  if(record.fields.actualRpe===7.5){
   started.resolve();
   await release.promise;
   if(stored)return false;
  }
  stored=record;
  return true;
 };
 storage.acknowledgeWorkoutDraft=async(key,revision)=>{
  if(stored&&stored.revision!==revision)return false;
  stored=null;
  return true;
 };
 const render=mount(s,storage);
 await render().refresh();
 const item=render().feed.active.items[0],base={...item.results[0],targetRpe:8};
 const saving=render().rememberSetDraft(item,0,{...base,actualRpe:7.5},base);
 await started.promise;
 const dropping=render().discardSetDraft(item,0);
 const replacement=newer?render().rememberSetDraft(item,0,{...base,weight:33,weightSource:'manual'},base):null;
 release.resolve();
 await saving;
 if(replacement)assert.ok(await replacement);
 assert.equal(await dropping,!newer);
 await render().refresh();
 assert.equal(render().recoverSetDraft(item,0)?.fields.weight,newer?33:undefined);
 assert.equal(s.state.writes,0);
});

for(const failure of ['temporary draft lock contention','aborted draft transaction'])
for(const retry of ['edit','discard','save','foreign edit','foreign discard','foreign save']){
 test('recovered manual load after '+failure+': '+retry,async t=>{
  const s=await server(t),storage=device();
  let stored,abort=false;
  storage.loadWorkoutDrafts=async()=>stored?[structuredClone(stored)]:[];
  storage.rememberWorkoutDraft=async(record,expected)=>{
   if(abort)throw new DOMException('Device write interrupted','AbortError');
   if(stored&&stored.revision!==expected)return false;
   stored=structuredClone(record);
   return true;
  };
  storage.acknowledgeWorkoutDraft=async(key,revision)=>{
   if(stored&&stored.revision!==revision)return false;
   stored=undefined;
   return true;
  };
  const view=mount(s,storage);
  await view().refresh();
  await view().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:0});
  const session=view().feed.active,item=session.items[0],base={...item.results[1],targetRpe:8};
  assert.equal(base.weight,105);
  const edit=weight=>view().rememberSetDraft(item,1,{...base,weight,weightSource:'manual'},base);
  assert.ok(await edit(97));
  await view().refresh();
  assert.equal(view().recoverSetDraft(item,1).fields.weight,97);
  s.state.offline=true;
  await view().refresh();
  const interrupted=async()=>{
   assert.equal(await edit(9),false);
   assert.equal(await edit(98),false);
   if(!abort&&retry==='discard')assert.equal(await view().discardSetDraft(item,1),false);
   if(retry==='save'){
    assert.equal(await view().patch(action(1,98)),null);
    assert.equal(storage.records.size,0);
   }
   assert.equal(stored.fields.weight,97);
  };
  if(failure==='aborted draft transaction'){
   abort=true;
   await interrupted();
   abort=false;
  }else await navigator.locks.request('dc-workout-drafts:'+session.id,interrupted);
  const foreign=retry.startsWith('foreign');
  if(foreign)stored={...stored,revision:randomUUID(),fields:{...stored.fields,weight:88}};
  if(retry.endsWith('edit'))assert.equal(await edit(98.5),!foreign);
  if(retry.endsWith('discard'))assert.equal(await view().discardSetDraft(item,1),!foreign);
  if(retry.endsWith('save')){
   await view().patch(action(1,98));
   assert.equal(storage.records.size,foreign?0:1);
  }
  s.state.offline=false;
  await view().refresh();
  const recovered=view().recoverSetDraft(item,1);
  assert.equal(recovered?.fields.weight,foreign?88:retry==='edit'?98.5:undefined);
  assert.equal(s.state.writes,retry==='save'?2:1);
  assert.equal(view().feed.active.items[0].results[1].weight,retry==='save'?98:105);
  assert.equal(storage.records.size,0);
 });
}

for(const manual of [false,true])test('offline clock rollback preserves the first effort target and '+(manual?'manual weight':'automatic next load'),async t=>{
 const s=await server(t,null),storage=device(),render=mount(s,storage);
 await render().refresh();
 if(manual)await render().patch({...action(2,94.375),targetRpe:null,actualRpe:null,done:false});
 s.state.offline=true;
 await render().refresh();
 const report=(index,targetRpe)=>({...action(index,100),targetRpe,actualRpe:6,autoNextLoad:true,step:2.5});
 const future=Date.now()+60000;
 const clock=t.mock.method(Date,'now',()=>future);
 try{await render().patch(report(0,8));}finally{clock.mock.restore();}
 const view=await render().patch(report(1,9));
 assert.deepEqual(Array.from(view.items[0].targetRpes),[8,9,8]);
 assert.equal(storage.records.size,2);
 s.state.offline=false;
 const reconnect=mount(s,storage);
 await reconnect().refresh();
 assert.equal(storage.records.size,0);
 const saved=reconnect().feed.active.items[0];
 assert.deepEqual(Array.from(saved.targetRpes),[8,9,8]);
 assert.equal(saved.results[1].actualRpe,6);
 const next=saved.results[2];
 if(manual)assert.deepEqual([next.weight,next.weightSource],[94.375,'manual']);
 else {assert.equal(next.weightSource,'automatic');assert.ok(next.weight>100);}
 await reconnect().refresh();
 assert.equal(s.state.writes,manual?3:2);
});

for(const variant of ['discard','replace','during load check','read error']){
 test('unlocked replay checks the pending revision before the second PATCH: '+variant,async t=>{
  const s=await server(t),storage=device(),render=mount(s,storage);
  await render().refresh();
  const base=render().feed.active;
  s.state.offline=true;
  await render().refresh();
  assert.ok(await render().patch(action(0,100)));
  assert.ok(await render().patch({...action(1,95),actualRpe:6,autoNextLoad:variant==='during load check',step:2.5}));
  const second=[...storage.records.values()].find(q=>q.setIndex===1);
  const replacement=domain.prepareQueuedSet(client.userId,base,action(1,91.125));
  const send=s.fetch,read=storage.queuedWorkoutSets;
  const sent=[];
  let changed=false;
  async function change(){
   changed=true;
   if(variant==='read error')return;
   assert.ok(await storage.acknowledgeQueuedSet(second));
   if(variant==='replace')assert.ok(await storage.queueWorkoutSet(replacement));
  }
  storage.queuedWorkoutSets=async(owner,mode,key)=>{
   if(variant==='read error'&&changed&&key===second.key)throw Error('interrupted device read');
   return (await read(owner)).filter(q=>key===undefined||key===q.key);
  };
  storage.loadWorkoutDrafts=async()=>{
   if(variant==='during load check'&&sent.length===1&&!changed)await change();
   return [];
  };
  s.fetch=async(url,init)=>{
   if(init.method==='PATCH'){
    const payload=JSON.parse(init.body);
    sent.push([payload.setIndex,payload.weight]);
    if(sent.length===1&&variant!=='during load check')await change();
   }
   return send(url,init);
  };
  s.state.offline=false;
  const retry=mount(s,storage);
  await retry().refresh();
  assert.ok(changed);
  assert.deepEqual(sent,[[0,100]]);
  assert.equal(retry().feed.active.completedSets,1);
  assert.equal(retry().syncIssue,variant==='read error');
  const pending=variant==='replace'?replacement:variant==='read error'?second:null;
  assert.deepEqual(Array.from(retry().queuedSets,q=>q.revision),pending?[pending.revision]:[]);
  storage.queuedWorkoutSets=read;
  await retry().refresh();
  await retry().refresh();
  assert.deepEqual(sent,pending?[[0,100],[1,pending.desired.weight]]:[[0,100]]);
  assert.equal(storage.records.size,0);
  const saved=(await s.f.training.feed(client.userId)).active;
  assert.equal(saved.completedSets,pending?2:1);
  assert.equal(saved.items[0].results[1].weight,pending?.desired.weight??20);
  assert.equal(saved.items[0].results[2].weight,20);
 });
}

for(const variant of ['single correction','rapid input','two aborts','other tab']){
 test('manual corrections queued before an interrupted draft write settles: '+variant,{timeout:5000},async t=>{
  const s=await server(t),storage=device(),started=Promise.withResolvers(),release=Promise.withResolvers();
  let stored;
  storage.loadWorkoutDrafts=async()=>stored?[stored]:[];
  // IndexedDB executes read/write transactions on the same store in order.
  let tail=Promise.resolve();
  storage.rememberWorkoutDraft=(record,expected)=>{
   const next=tail.then(async()=>{
    if(record.fields.weight===98){
     started.resolve();
     await release.promise;
     throw new DOMException('Device write interrupted','AbortError');
    }
    if(stored&&stored.revision!==expected)return false;
    if(variant==='two aborts'&&record.fields.weight===98.5)throw new DOMException('Interrupted again','AbortError');
    stored=record;
    return true;
   });
   tail=next.catch(()=>{});
   return next;
  };
  const view=mount(s,storage);
  await view().refresh();
  const item=view().feed.active.items[0],base={...item.results[0],targetRpe:8};
  const edit=weight=>view().rememberSetDraft(item,0,{...base,weight,weightSource:'manual'},base);
  assert.ok(await edit(97));
  const aborted=edit(98);
  await started.promise;
  const next=edit(98.5);
  const last=variant==='single correction'?null:edit(98.55);
  const foreign=variant==='other tab';
  if(foreign)stored={...stored,revision:randomUUID(),fields:{...stored.fields,weight:88}};
  release.resolve();
  assert.equal(await aborted,false);
  assert.equal(await next,!foreign&&variant!=='two aborts');
  if(last)assert.equal(await last,!foreign);
  await view().refresh();
  const recovered=view().recoverSetDraft(item,0).fields;
  assert.equal(recovered.weight,foreign?88:last?98.55:98.5);
  assert.equal(recovered.weightSource,'manual');
  assert.equal(s.state.writes,0);
 });
}

test('missing device draft storage still permits repeated input and an online save',async t=>{
 const s=await server(t),storage=device();
 storage.rememberWorkoutDraft=async()=>{throw Error('Storage unavailable');};
 const view=mount(s,storage);
 await view().refresh();
 const item=view().feed.active.items[0],base={...item.results[0],targetRpe:8};
 for(const weight of [9,98])assert.equal(await view().rememberSetDraft(item,0,{...base,weight,weightSource:'manual'},base),false);
 assert.ok(await view().patch(action(0,98)));
 assert.equal(s.state.writes,1);
 assert.equal(view().feed.active.items[0].results[0].weight,98);
});

for(const variant of ['first edit','correction','abort','other tab','timeout then abort']){
 test('reconnect during a pending device edit: '+variant,{timeout:12000},async t=>{
  const s=await server(t),storage=device(),started=Promise.withResolvers(),release=Promise.withResolvers();
  const queueRead=Promise.withResolvers(),queue=storage.queuedWorkoutSets;
  const abort=variant.endsWith('abort'),foreign=variant==='other tab';
  let stored,reads=0;
  storage.loadWorkoutDrafts=async()=>{
   reads++;
   return stored?[structuredClone(stored)]:[];
  };
  storage.rememberWorkoutDraft=async(record,expected)=>{
   if(record.fields.actualRpe===7.5){
    started.resolve();
    await release.promise;
    if(abort)throw new DOMException('Interrupted correction','AbortError');
   }
   if(stored&&stored.revision!==expected)return false;
   stored=structuredClone(record);
   return true;
  };
  const view=mount(s,storage);
  await view().refresh();
  const item=view().feed.active.items[0],base={...item.results[0],targetRpe:8};
  s.state.offline=true;
  await view().refresh();
  const edit=actualRpe=>view().rememberSetDraft(item,0,{...base,actualRpe},base,false,undefined,{reviewActual:true});
  if(variant!=='first edit')assert.ok(await edit(7));
  const saving=edit(7.5);
  await started.promise;
  storage.queuedWorkoutSets=async owner=>{queueRead.resolve();return queue(owner);};
  s.state.offline=false;
  const before=reads,refreshing=view().refresh();
  await queueRead.promise;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(reads,before);
  if(foreign)stored={...stored,revision:randomUUID(),fields:{...stored.fields,actualRpe:9}};
  if(variant==='timeout then abort'){
   assert.ok(await refreshing);
   assert.equal(view().storageRetry,true);
   assert.equal(view().busy,false);
   assert.equal(view().recoverSetDraft(item,0),undefined);
  }
  release.resolve();
  assert.equal(await saving,!abort&&!foreign);
  assert.ok(await refreshing);
  if(variant==='timeout then abort')assert.ok(await view().refresh());
  const recovered=view().recoverSetDraft(item,0);
  assert.equal(view().storageRetry,false);
  assert.equal(recovered.fields.actualRpe,foreign?9:7.5);
  assert.equal(view().isDraftUnstored(recovered),abort);
  assert.equal(stored.fields.actualRpe,abort?7:foreign?9:7.5);
  assert.equal(s.state.writes,0);
  assert.equal(storage.records.size,0);
 });
}

for(const variant of ['save','discard','partial','other tab','new mount','revert']){
 test('reconnect after an aborted actual effort correction: '+variant,{timeout:5000},async t=>{
  const s=await server(t),storage=device();
  let stored,abort=false;
  storage.loadWorkoutDrafts=async()=>stored?[structuredClone(stored)]:[];
  storage.rememberWorkoutDraft=async(record,expected)=>{
   if(abort)throw new DOMException('Interrupted correction','AbortError');
   if(stored&&stored.revision!==expected)return false;
   stored=structuredClone(record);
   return true;
  };
  storage.acknowledgeWorkoutDraft=async(key,revision)=>{
   if(stored&&stored.revision!==revision)return false;
   stored=undefined;
   return true;
  };
  let view=mount(s,storage);
  await view().refresh();
  await view().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:0});
  const item=view().feed.active.items[0],base={...item.results[1],targetRpe:8};
  assert.equal(base.weight,105);
  s.state.offline=true;
  await view().refresh();
  const edit=(actualRpe,partial)=>view().rememberSetDraft(item,1,{...base,actualRpe},base,false,partial,{reviewActual:true});
  assert.ok(await edit(7));
  abort=true;
  assert.equal(await edit(variant==='revert'?null:7.5,variant==='partial'?'actual':undefined),false);
  assert.equal(stored.fields.actualRpe,7);
  abort=false;
  if(variant==='other tab')stored={...stored,revision:randomUUID(),fields:{...stored.fields,actualRpe:9}};
  if(variant==='new mount')view=mount(s,storage);
  s.state.offline=false;
  assert.ok(await view().refresh());
  const recovered=view().recoverSetDraft(item,1);
  assert.equal(s.state.writes,1);
  if(variant==='revert'){
   assert.equal(recovered,undefined);
   assert.equal(stored,undefined);
   return;
  }
  if(variant==='other tab'||variant==='new mount'){
   assert.equal(recovered.fields.actualRpe,variant==='other tab'?9:7);
   assert.equal(view().isDraftUnstored(recovered),false);
   return;
  }
  assert.equal(view().isDraftUnstored(recovered),true);
  assert.equal(stored.fields.actualRpe,7);
  assert.equal(recovered.fields.actualRpe,variant==='partial'?null:7.5);
  assert.equal(recovered.incompleteEffort,variant==='partial'?'actual':undefined);
  if(variant==='save'){
   assert.ok(await view().patch({...action(1,105),weightSource:base.weightSource,actualRpe:7.5}));
   assert.equal(view().feed.active.items[0].results[1].actualRpe,7.5);
   assert.equal(s.state.writes,2);
  }else{
   assert.ok(await view().discardSetDraft(item,1));
   assert.equal(s.state.writes,1);
  }
  assert.equal(stored,undefined);
  assert.equal(storage.records.size,0);
 });
}

for(const variant of ['manual','effort','partial','discard','other tab','new mount','account switch','read failure','prior read failure','deleted prior']){
 test('reconnect protects a first unsaved set edit: '+variant,{timeout:5000},async t=>{
  const s=await server(t),storage=device();
  let stored,failed,readError=false;
  storage.loadWorkoutDrafts=async()=>{
   if(readError)throw new DOMException('Device read interrupted','AbortError');
   return stored?[structuredClone(stored)]:[];
  };
  storage.rememberWorkoutDraft=async record=>{
   if(record.fields.actualRpe===7){stored=structuredClone(record);return true;}
   failed=structuredClone(record);
   throw new DOMException('Device write interrupted','AbortError');
  };
  let view=mount(s,storage);
  await view().refresh();
  const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
  await view().patch(first);
  const item=view().feed.active.items[0],base={...item.results[1],targetRpe:8};
  assert.equal(base.weight,105);
  s.state.offline=true;
  await view().refresh();
  if(variant==='prior read failure'||variant==='deleted prior'){
   assert.ok(await view().rememberSetDraft(item,1,{...base,actualRpe:7},base));
  }
  const manual=variant==='manual'||variant==='discard';
  const fields=manual?{...base,weight:103.125,weightSource:'manual'}:{...base,actualRpe:7.5};
  assert.equal(await view().rememberSetDraft(item,1,fields,base,false,variant==='partial'?'actual':undefined,
   manual?{reviewWeight:true}:{reviewActual:true}),false);
  if(variant==='other tab')stored={...failed,revision:randomUUID(),fields:{...failed.fields,actualRpe:9}};
  if(variant==='deleted prior')stored=undefined;
  if(variant==='new mount')view=mount(s,storage);
  s.state.offline=false;
  if(variant==='account switch'){
   s.state.owner='second-synthetic';
   assert.ok(await view().refresh());
   assert.equal(view().feed.active,null);
   s.state.owner=client.userId;
  }
  if(variant.endsWith('read failure')){
   readError=true;
   assert.ok(await view().refresh());
   assert.equal(view().storageRetry,true);
   assert.equal(view().recoverSetDraft(item,1),undefined);
   readError=false;
  }
  assert.ok(await view().refresh());
  const recovered=view().recoverSetDraft(item,1);
  assert.equal(s.state.writes,1);
  if(['new mount','account switch','deleted prior'].includes(variant)){
   assert.equal(recovered,undefined);
   return;
  }
  if(variant==='other tab'){
   assert.equal(recovered.fields.actualRpe,9);
   assert.equal(view().isDraftUnstored(recovered),false);
   return;
  }
  assert.equal(view().isDraftUnstored(recovered),true);
  assert.equal(recovered.revision,failed.revision);
  if(manual){
   assert.equal(recovered.fields.weight,103.125);
   assert.equal(recovered.reviewWeight,true);
   if(variant==='discard')assert.ok(await view().discardSetDraft(item,1));
   await view().patch({...first,actualRpe:9});
   const results=(await s.f.training.feed(client.userId)).active.items[0].results;
   assert.equal(results[0].actualRpe,9);
   assert.equal(results[1].weight,variant==='discard'?97.5:105);
   assert.equal(s.state.writes,2);
  }else if(variant==='partial'){
   assert.equal(recovered.incompleteEffort,'actual');
   assert.equal(recovered.fields.actualRpe,null);
  }else{
   assert.equal(recovered.fields.actualRpe,7.5);
   assert.equal(recovered.reviewActual,true);
  }
  assert.equal(storage.records.size,0);
 });
}

for(const terminal of ['finish','cancel'])for(const variant of ['first edit','older on disk','discarded','stored']){
 test(terminal+' checks the live revision after a failed device write: '+variant,async t=>{
  const s=await server(t),storage=device(),acks=[];
  let stored,latest;
  storage.loadWorkoutDrafts=async()=>stored?[structuredClone(stored)]:[];
  storage.rememberWorkoutDraft=async record=>{
   latest=record;
   if(variant!=='stored'&&record.fields.actualRpe!==7)throw new DOMException('Write interrupted','AbortError');
   stored=record;
   return true;
  };
  storage.acknowledgeWorkoutDraft=async(key,revision)=>{
   acks.push(revision);
   if(stored&&stored.revision!==revision)return false;
   stored=undefined;
   return true;
  };
  const view=mount(s,storage);
  await view().refresh();
  await view().patch(action(0,100));
  const item=view().feed.active.items[0],base={...item.results[1],targetRpe:8};
  const edit=actualRpe=>view().rememberSetDraft(item,1,{...base,actualRpe},base,false,undefined,{reviewActual:true});
  const request=terminal==='finish'?{action:'finish',after:0}:{action:'cancel'};
  if(variant==='older on disk'){
   assert.ok(await edit(7));
   assert.equal(await view().patch(request),null);
   assert.equal(view().finishDrafts.length,1);
  }
  const prior=view().finishDrafts;
  assert.equal(await edit(7.5),variant==='stored');
  const deviceRevision=stored?.revision;
  if(variant==='discarded'){
   assert.ok(await view().discardSetDraft(item,1));
  }else{
   assert.equal(await view().patch(request,undefined,undefined,prior),null);
   assert.equal(s.state.writes,1);
   assert.equal(acks.length,0);
   assert.equal(view().finishDrafts.length,variant==='older on disk'?2:1);
   assert.ok(view().finishDrafts.some(d=>d.revision===latest.revision));
   const approved=view().finishDrafts;
   assert.equal(await edit(8.5),variant==='stored');
   assert.equal(await view().patch(request,undefined,undefined,approved),null);
   assert.ok(view().finishDrafts.some(d=>d.revision===latest.revision));
   assert.equal(s.state.writes,1);
   assert.equal(acks.length,0);
  }
  const result=await view().patch(request,undefined,undefined,view().finishDrafts);
  assert.equal(result.status,terminal==='finish'?'completed':'cancelled');
  assert.equal(s.state.writes,2);
  assert.equal(stored,undefined);
  if(variant!=='discarded')assert.deepEqual(acks,variant==='stored'?[latest.revision]:deviceRevision?[deviceRevision]:[]);
 });
}

for(const name of ['removeSet','swap','nextLoad']){
 test(name+' leaves a manual load intact after an aborted first write',async t=>{
  const s=await server(t),storage=device();
  storage.rememberWorkoutDraft=async()=>{throw new DOMException('Write interrupted','AbortError');};
  const view=mount(s,storage);
  await view().refresh();
  if(name==='nextLoad')await view().patch(action(1,100));
  const initial=s.state.writes,item=view().feed.active.items[0],base={...item.results[2],targetRpe:8};
  assert.equal(await view().rememberSetDraft(item,2,{...base,weight:87.625,weightSource:'manual'},base),false);
  const change={action:name,exerciseId:'bench',occurrenceId:'slot',...changes[name]};
  assert.equal(await view().patch(change),null);
  assert.equal(s.state.writes,initial);
  assert.equal(view().exerciseReview(item),'draft');
  assert.ok(await view().discardSetDraft(item,2));
  assert.ok(await view().patch(change));
  assert.equal(s.state.writes,initial+1);
 });
}

for(const variant of ['discard','replace','manual next','read error']){
 test('live RPE correction checks the queue after the load review: '+variant,async t=>{
  const s=await server(t),storage=device();
  const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
  const initial=mount(s,storage);
  await initial().refresh();
  const base=await initial().patch(first);
  assert.equal(base.items[0].results[1].weight,105);
  const manual=domain.prepareQueuedSet(client.userId,base,action(1,93.125));
  const alternative=domain.prepareQueuedSet(client.userId,base,{...first,actualRpe:8});
  const read=storage.queuedWorkoutSets;
  let changed=false,unreadable=false;
  storage.queuedWorkoutSets=async owner=>{
   if(unreadable)throw Error('interrupted after load review');
   return read(owner);
  };
  storage.loadWorkoutDrafts=async()=>{
   const correction=storage.records.get(alternative.key);
   if(!changed&&correction){
    changed=true;
    if(variant==='manual next')await storage.queueWorkoutSet(manual);
    else if(variant==='read error')unreadable=true;
    else{
     await storage.acknowledgeQueuedSet(correction);
     if(variant==='replace')await storage.queueWorkoutSet(alternative);
    }
   }
   return [];
  };
  const editor=mount(s,storage);
  await editor().refresh();
  const result=await editor().patch({...first,actualRpe:9});
  assert.ok(changed);
  assert.equal(s.state.writes,1,'never submit the captured correction over a changed queue');
  if(variant==='discard'||variant==='replace')assert.equal(result,null);
  if(variant==='read error')assert.equal(editor().storageRetry,true);
  unreadable=false;
  assert.deepEqual(Array.from(editor().queuedSets,q=>q.revision),Array.from(storage.records.values(),q=>q.revision));
  await editor().refresh();
  const [saved,next]=editor().feed.active.items[0].results;
  const [effort,weight,writes]={
   discard:[6,105,1],replace:[8,100,2],'manual next':[9,93.125,3],'read error':[9,97.5,2],
  }[variant];
  assert.deepEqual([saved.actualRpe,next.weight,s.state.writes],[effort,weight,writes]);
  assert.equal(next.weightSource,variant==='manual next'?'manual':'automatic');
  assert.equal(storage.records.size,0);
  assert.equal(editor().queuedSets.length,0);
 });
}

for(const variant of ['finish','cancel','nextLoad','removeSet','swap','read error']){
 test('a manual set queued during draft review blocks '+variant,async t=>{
  const s=await server(t,8,undefined,2),storage=device(),read=storage.queuedWorkoutSets;
  let incoming,unreadable=false;
  storage.queuedWorkoutSets=async owner=>{
   if(unreadable)throw Error('queue unavailable after draft read');
   return read(owner);
  };
  storage.loadWorkoutDrafts=async()=>{
   if(incoming){
    const entry=incoming;
    incoming=undefined;
    await storage.queueWorkoutSet(entry);
    unreadable=variant==='read error';
   }
   return [];
  };
  const editor=mount(s,storage);
  await editor().refresh();
  const base=await editor().patch({...action(0,100),actualRpe:6});
  const manual=domain.prepareQueuedSet(client.userId,base,action(1,93.125));
  incoming=manual;
  const finish={action:'finish',after:0};
  const change=variant==='cancel'?{action:'cancel'}:variant in changes?
   {action:variant,exerciseId:'bench',occurrenceId:'slot',...changes[variant],setIndex:0}:finish;
  const result=await editor().patch(change);
  assert.equal(incoming,undefined);
  assert.equal(s.state.writes,1,'no PATCH over a newly queued set');
  assert.equal(result,null);
  assert.equal(editor().feed.active.id,base.id);
  assert.equal(storage.records.get(manual.key).revision,manual.revision);
  if(unreadable)assert.equal(editor().storageRetry,true);
  else assert.deepEqual(Array.from(editor().queuedSets,q=>q.revision),[manual.revision]);
  unreadable=false;
  await editor().refresh();
  assert.equal(s.state.writes,2);
  assert.equal(storage.records.size,0);
  assert.equal(editor().queuedSets.length,0);
  const next=editor().feed.active.items[0].results[1];
  assert.deepEqual([next.done,next.weight,next.weightSource],[true,93.125,'manual']);
  if(change===finish){
   assert.equal((await editor().patch(finish)).status,'completed');
   const reopen=mount(s,storage);
   await reopen().refresh();
   assert.equal(s.state.writes,3);
   assert.equal(reopen().feed.history.length,1);
   assert.equal(reopen().feed.history[0].items[0].results[1].weight,93.125);
  }
 });
}

for(const path of ['replay','autosave','direct fallback']){
 for(const variant of ['manual next','pain','same set','other workout']){
  if(path==='replay'&&variant==='same set')continue;
  test(path+' rechecks the queue after reviewing an RPE correction: '+variant,async t=>{
   const s=await server(t),storage=device(),initial=mount(s,storage);
   await initial().refresh();
   const first={...action(0,100),actualRpe:8,autoNextLoad:true,step:2.5};
   const base=await initial().patch(first);
   assert.equal(base.items[0].results[1].weight,100);
   const correction={...first,actualRpe:6};
   const other=variant==='other workout';
   const incoming=domain.prepareQueuedSet(client.userId,other?{...base,id:'other'}:base,
    variant==='same set'?{...first,actualRpe:9}:variant==='pain'?{...action(2,70),painDuring:3}:action(1,93.125));
   const enqueue=storage.queueWorkoutSet;
   let reads=0,armed=false,inserted=false;
   storage.loadWorkoutDrafts=async()=>{
    if(armed&&++reads===(path==='replay'?1:2)){
     // The other tab commits while the draft read is still outstanding.
     await Promise.resolve();
     inserted=await enqueue(incoming);
    }
    return [];
   };
   const editor=mount(s,storage);
   if(path==='replay'){
    await enqueue(domain.prepareQueuedSet(client.userId,base,correction));
    armed=true;
    await editor().refresh();
   }else{
    await editor().refresh();
    if(path==='direct fallback')storage.queueWorkoutSet=async()=>{throw Error('quota');};
    armed=true;
    let started=false;
    const result=await editor().patch(correction,path==='autosave'?()=>{started=true;}:undefined);
    if(variant==='same set'){
     assert.equal(result,null);
     assert.equal(started,false);
    }
   }
   assert.equal(inserted,true);
   const rows=async()=>(await s.f.training.feed(client.userId)).active.items[0].results;
   const [saved,next]=await rows();
   const same=variant==='same set';
   assert.equal(s.state.writes,same?1:2);
   assert.equal(saved.actualRpe,same?8:6);
   if(!other&&!same&&path!=='replay')assert.equal(editor().exerciseReview(base.items[0]),variant==='pain'?'pain':'destination');
   assert.equal(next.weight,other?105:100,'never raise the next load over a pending change');
   assert.equal(storage.records.get(incoming.key).revision,incoming.revision);
   if(other)return;
   await editor().refresh();
   const [confirmed,second,third]=await rows();
   assert.equal(confirmed.actualRpe,same?9:6);
   if(variant==='manual next')assert.deepEqual([second.weight,second.weightSource,second.done],[93.125,'manual',true]);
   if(variant==='pain')assert.equal(third.painDuring,3);
   if(same)assert.equal(second.weight,97.5);
   assert.equal(s.state.writes,same?2:3);
   assert.equal(storage.records.size,0);
   assert.equal(editor().queuedSets.length,0);
  });
 }
}

test('a concurrent workout start leaves the unconfirmed pain score in the start dialog',async t=>{
 const s=await server(t),owner=client.userId,fetch=s.fetch;
 const initial=(await s.f.training.feed(owner)).active;
 await s.f.training.patch(owner,{id:initial.id,version:initial.version,action:'cancel'});
 let posts=0;
 s.fetch=async(url,init)=>{
  if(url!=='/api/training'||init.method!=='POST')return fetch(url,init);
  posts++;
  try{return Response.json({session:await s.f.training.start(owner,JSON.parse(init.body))});}
  catch(error){return apiError(error);}
 };
 const render=mount(s,device());
 await render().refresh();
 assert.equal(render().feed.active,null);
 const other=await s.f.training.start(owner,{requestId:randomUUID(),before:0});
 // Only a successful result dismisses the dialog. Do not adopt a conflict
 // snapshot or silently retry with the other device's score.
 assert.equal(await render().start(randomUUID(),4,'1'),null);
 assert.match(render().startError,/כאב.*לא נשמר/);
 assert.equal(render().feed.active,null);
 assert.equal(render().busy,false);
 await render().refresh();
 assert.equal(render().feed.active.id,other.id);
 assert.equal(render().feed.active.before,0);
 assert.equal(posts,1);
});

for(const scenario of ['lost response','another device']){
 test('workout start cannot silently switch days after '+scenario,async t=>{
  const second={...training.defaultPrescription('goblet'),dayId:'2',occurrenceId:'second'};
  const s=await server(t,8,second,3,'1'),owner=client.userId,fetch=s.fetch;
  const initial=(await s.f.training.feed(owner)).active;
  await s.f.training.patch(owner,{id:initial.id,version:initial.version,action:'cancel'});
  const requestId=randomUUID();
  let lose=scenario==='lost response';
  s.fetch=async(url,init)=>{
   if(url!=='/api/training'||init.method!=='POST')return fetch(url,init);
   const session=await s.f.training.start(owner,JSON.parse(init.body));
   if(lose){lose=false;throw new TypeError('reply lost after commit');}
   return Response.json({session});
  };
  const render=mount(s,device());
  await render().refresh();
  assert.equal(render().auth,'ready');
  if(lose)assert.equal(await render().start(requestId,0,'1'),null);
  else await s.f.training.start(owner,{requestId:randomUUID(),before:0,dayId:'1'});
  const original=(await s.f.training.feed(owner)).active;
  assert.equal(original.items[0].exerciseId,'bench');
  // The dialog keeps its request ID while the trainee changes the day.
  const result=await render().start(requestId,0,'2');
  assert.equal(result,null);
  assert.match(render().startError,/יום אימון אחר/);
  assert.equal(render().feed.active,null);
  assert.equal(render().busy,false);
  assert.equal((await render().start(requestId,0,'1')).id,original.id);
  assert.equal(render().startError,'');
  assert.equal(render().feed.active.id,original.id);
  assert.deepEqual((await s.f.training.feed(owner)).active,original);
 });
}

test('a workout start requires a complete receipt for the reported pain score',async t=>{
 const s=await server(t),owner=client.userId,fetch=s.fetch;
 const initial=(await s.f.training.feed(owner)).active;
 await s.f.training.patch(owner,{id:initial.id,version:initial.version,action:'cancel'});
 const requestId=randomUUID();
 let override;
 s.fetch=async(url,init)=>{
  if(url!=='/api/training'||init.method!=='POST')return fetch(url,init);
  const session=await s.f.training.start(owner,JSON.parse(init.body));
  return Response.json({session:{...session,...override}});
 };
 const render=mount(s,device());
 await render().refresh();
 for(override of [{items:[]},{before:0},{status:'unknown'},{startedAt:'invalid'},{after:0},{finishedAt:'2026-01-01T10:00:00Z'}]){
  assert.equal(await render().start(requestId,3,'1'),null);
  assert.match(render().startError,/לא התקבל אישור/);
  assert.equal(render().feed.active,null);
 }
 override={};
 assert.equal((await render().start(requestId,3,'1')).id,requestId);
 assert.equal(render().feed.active.before,3);
});

for(const interruption of ['lost response','blocked last request']){
 test('clearing a late shared target after alternating offline exercises: '+interruption,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:1,reps:8,weight:12,targetRpe:7,occurrenceId:'extra'};
  const s=await server(t,null,extra),storage=device(),render=mount(s,storage);
  await render().refresh();
  const id=render().feed.active.id;
  s.state.offline=true;await render().refresh();
  const edits=[
   {...action(0,100),targetRpe:null},
   {...action(0,60),exerciseId:'goblet',occurrenceId:'extra',targetRpe:7},
   action(1,100),
   {...action(2,96.375),targetRpe:null,actualRpe:9.5}
  ];
  for(const edit of edits)await render().patch(edit);
  assert.equal(storage.records.size,4);assert.equal(s.state.writes,0);
  orderMixedEdits(storage);
  s.state.offline=false;
  const lost=interruption==='lost response';
  const interrupted=mount({...s,fetch:(url,init)=>{
   if(init.method==='PATCH'){
    const {setIndex}=JSON.parse(init.body);
    if(lost&&setIndex===1)s.state.loseResponse=true;
    if(!lost&&setIndex===2)throw Error('offline again');
   }
   return s.fetch(url,init);
  }},storage);
  await interrupted().refresh();
  const partial=(await s.f.training.feed(client.userId)).active;
  assert.deepEqual(partial.items.find(i=>i.exerciseId==='bench').targetRpes,[null,8,8]);
  assert.equal(s.state.writes,3);assert.equal(storage.records.size,lost?2:1);
  const retry=mount(s,storage);
  await retry().refresh();await retry().refresh();
  assert.equal(storage.records.size,0);assert.equal(s.state.writes,4);
  assert.equal((await retry().patch({action:'finish',after:0})).status,'completed');
  const reopened=mount(s,storage);await reopened().refresh();
  const {active,history}=reopened().feed;
  assert.equal(active,null);assert.equal(history.length,1);assert.equal(history[0].id,id);
  assert.equal(history[0].completedSets,4);assert.equal(s.state.writes,5);
  const bench=history[0].items.find(i=>i.exerciseId==='bench');
  assert.deepEqual(Array.from(bench.targetRpes),[null,8,null]);
  assert.deepEqual(Array.from(bench.results,r=>[r.weight,r.weightSource,r.actualRpe]),
   [[100,'manual',7],[100,'manual',7],[96.375,'manual',9.5]]);
  assert.equal(history[0].items.find(i=>i.exerciseId==='goblet').targetRpe,7);
 });
}

for(const [scenario,actualRpe,expected] of [
 ['uninterrupted',6,105],['lost response',6,105],['blocked request',9,97.5],['manual',6,94.375]
]){
 test('first bench target entered after another offline exercise: '+scenario,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:1,reps:8,weight:12,targetRpe:7,occurrenceId:'extra'};
  const s=await server(t,null,extra),storage=device(),render=mount(s,storage);
  await render().refresh();
  if(scenario==='manual')await render().patch({...action(2,94.375),targetRpe:null,actualRpe:null,done:false});
  const initial=s.state.writes;
  s.state.offline=true;await render().refresh();
  await render().patch({...action(0,100),targetRpe:null,actualRpe:8});
  await render().patch({...action(0,20),exerciseId:'goblet',occurrenceId:'extra',targetRpe:7});
  await render().patch({...action(1,100),actualRpe,autoNextLoad:true,step:2.5});
  assert.equal(storage.records.size,3);orderMixedEdits(storage);
  s.state.offline=false;
  const reconnect=mount({...s,fetch:(url,init)=>{
   if(init.method==='PATCH'){
    const edit=JSON.parse(init.body);
    if(scenario==='blocked request'&&edit.setIndex===1)throw Error('offline again');
    if(edit.exerciseId==='goblet'&&['lost response','manual'].includes(scenario))s.state.loseResponse=true;
   }
   return s.fetch(url,init);
  }},storage);
  await reconnect().refresh();
  assert.equal(storage.records.size,scenario==='uninterrupted'?0:scenario==='blocked request'?1:2);
  await mount(s,storage)().refresh();
  const reopened=mount(s,storage);await reopened().refresh();
  const {items,completedSets}=reopened().feed.active;
  assert.equal(storage.records.size,0);assert.equal(s.state.writes-initial,3);assert.equal(completedSets,3);
  const bench=items.find(i=>i.exerciseId==='bench'),next=bench.results[2];
  assert.deepEqual(Array.from(bench.targetRpes),[null,8,8]);
  assert.equal(bench.results[1].actualRpe,actualRpe);
  assert.equal(next.weight,expected);assert.equal(next.weightSource,scenario==='manual'?'manual':'automatic');
  assert.equal(next.done,false);assert.equal(next.actualRpe??null,null);
 });
}

for(const [first,last,targetRpe,interrupt] of [[2,0,7.5,'lost response'],[0,2,null,'blocked request']]){
 test('offline sets entered out of order retain a manual load and target after '+interrupt,async t=>{
  const s=await server(t,null),storage=device(),render=mount(s,storage);
  await render().refresh();
  const id=render().feed.active.id;
  s.state.offline=true;
  await render().refresh();
  await render().patch(action(first,100));
  await render().patch({...action(last,96.375),actualRpe:9,targetRpe,autoNextLoad:true,step:2.5});
  assert.equal(storage.records.size,2);
  assert.equal(s.state.writes,0);
  orderMixedEdits(storage);
  s.state.offline=false;
  const lost=interrupt==='lost response';
  s.state.loseResponse=lost;
  const interrupted=mount({...s,fetch:(url,init)=>{
   if(!lost&&init.method==='PATCH'&&JSON.parse(init.body).setIndex===last)throw Error('offline again');
   return s.fetch(url,init);
  }},storage);
  await interrupted().refresh();
  assert.equal(s.state.writes,1);
  assert.equal(storage.records.size,lost?2:1);
  const retry=mount(s,storage);
  await retry().refresh();
  await retry().refresh();
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,2);
  const active=retry().feed.active;
  assert.equal(active.completedSets,2);
  assert.equal(active.items[0].results[1].weight,20);
  assert.equal(active.items[0].results[1].done,false);
  assert.equal((await retry().patch({action:'finish',after:0})).status,'completed');
  const reopened=mount(s,storage);
  await reopened().refresh();
  const {history}=reopened().feed;
  assert.equal(history.length,1);
  assert.equal(history[0].id,id);
  const bench=history[0].items[0],saved=bench.results[last];
  assert.equal(training.targetRpeForSet(bench,first),8);
  assert.equal(training.targetRpeForSet(bench,1),8);
  assert.equal(training.targetRpeForSet(bench,last),targetRpe);
  assert.deepEqual([saved.weight,saved.weightSource,saved.actualRpe,saved.done],[96.375,'manual',9,true]);
  assert.equal(s.state.writes,3);
 });
}

for(const lost of [true,false]){
 test('offline RPE correction before finishing a skipped set after '+(lost?'a lost reply':'another disconnect'),async t=>{
  const s=await server(t,null),storage=device(),render=mount(s,storage);
  await render().refresh();
  const id=render().feed.active.id;
  await render().patch({...action(0,100),targetRpe:null,actualRpe:6});
  s.state.offline=true;
  await render().refresh();
  const correction={...action(0,100),targetRpe:null,actualRpe:9};
  const firstTarget=action(2,98);
  for(const edit of lost?[correction,firstTarget]:[firstTarget,correction])await render().patch(edit);
  const target=lost?7.5:null;
  await render().patch({...action(1,96.375),actualRpe:8.5,targetRpe:target});
  assert.equal(storage.records.size,3);
  assert.equal(s.state.writes,1);
  orderMixedEdits(storage);
  s.state.offline=false;
  const interrupted=mount({...s,fetch:(url,init)=>{
   if(init.method==='PATCH'&&s.state.writes===2&&lost)s.state.loseResponse=true;
   if(init.method==='PATCH'&&s.state.writes===3&&!lost)throw Error('offline again');
   return s.fetch(url,init);
  }},storage);
  await interrupted().refresh();
  assert.equal(s.state.writes,3);
  assert.equal(storage.records.size,lost?2:1);
  const partial=(await s.f.training.feed(client.userId)).active.items[0];
  assert.deepEqual(Array.from(partial.targetRpes),[null,8,8]);
  assert.equal(partial.results[0].actualRpe,9);
  const retry=mount(s,storage);
  await retry().refresh();
  await retry().refresh();
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,4);
  assert.equal(retry().feed.active.completedSets,3);
  assert.equal((await retry().patch({action:'finish',after:0})).status,'completed');
  const reopened=mount(s,storage);
  await reopened().refresh();
  const {active,history}=reopened().feed;
  assert.equal(active,null);
  assert.equal(history.length,1);
  assert.equal(history[0].id,id);
  const bench=history[0].items[0];
  assert.deepEqual(Array.from(bench.targetRpes),[null,target,8]);
  assert.deepEqual(Array.from(bench.results,r=>[r.weight,r.weightSource,r.actualRpe]),
   [[100,'manual',9],[96.375,'manual',8.5],[98,'manual',7]]);
  assert.equal(s.state.writes,5);
 });
}

for(const undoFirst of [true,false]){
 test('offline undo and first target survive a lost second reply and history reload, undo first: '+undoFirst,async t=>{
  const s=await server(t,null),storage=device(),view=mount(s,storage);
  await view().refresh();
  const id=view().feed.active.id;
  const recorded={...action(0,100),targetRpe:null,actualRpe:6};
  await view().patch(recorded);
  s.state.offline=true;
  await view().refresh();
  const undo={...recorded,done:false},target=action(1,98);
  for(const edit of undoFirst?[undo,target]:[target,undo])await view().patch(edit);
  await view().patch({...action(2,96.375),targetRpe:7.5,actualRpe:9});
  assert.equal(storage.records.size,3);
  orderMixedEdits(storage);
  s.state.offline=false;
  const interrupted=mount({...s,fetch:(url,init)=>{
   if(init.method==='PATCH'&&s.state.writes===2)s.state.loseResponse=true;
   return s.fetch(url,init);
  }},storage);
  await interrupted().refresh();
  assert.equal(s.state.writes,3);
  assert.equal(storage.records.size,2);
  const retry=mount(s,storage);
  await retry().refresh();
  await retry().refresh();
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,4);
  assert.equal(retry().feed.active.completedSets,2);
  await retry().patch({action:'finish',after:0});
  const reopened=mount(s,storage);
  await reopened().refresh();
  const {history}=reopened().feed;
  assert.equal(history.length,1);
  assert.equal(history[0].id,id);
  const exercise=history[0].items[0];
  assert.deepEqual(Array.from(exercise.targetRpes),[undoFirst?8:null,8,7.5]);
  assert.deepEqual(Array.from(exercise.results,r=>[r.done,r.weight,r.weightSource,r.actualRpe]),
   [[false,100,'manual',6],[true,98,'manual',7],[true,96.375,'manual',9]]);
  assert.equal(s.state.writes,5);
 });
}

for(const undoFirst of [true,false]){
 test('mixed offline undo and target edit survive a lost reply and history reload, undo first: '+undoFirst,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:3,reps:8,weight:12,targetRpe:7,occurrenceId:'extra'};
  const s=await server(t,null,extra),storage=device(),view=mount(s,storage);
  await view().refresh();
  const id=view().feed.active.id;
  const recorded={...action(0,42),exerciseId:'goblet',occurrenceId:'extra',targetRpe:7};
  await view().patch(recorded);
  s.state.offline=true;
  await view().refresh();
  const undo={...recorded,done:false},target=action(0,100),targetRpe=undoFirst?null:7.5;
  for(const edit of undoFirst?[undo,target]:[target,undo])await view().patch(edit);
  await view().patch({...action(1,96.375),targetRpe,actualRpe:9});
  assert.equal(storage.records.size,3);
  orderMixedEdits(storage);
  s.state.offline=false;
  const interrupted=mount({...s,fetch:(url,init)=>{
   if(init.method==='PATCH'&&s.state.writes===2)s.state.loseResponse=true;
   return s.fetch(url,init);
  }},storage);
  await interrupted().refresh();
  assert.equal(s.state.writes,3);
  assert.equal(storage.records.size,2);
  const retry=mount(s,storage);
  await retry().refresh();
  await retry().refresh();
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,4);
  assert.equal((await retry().patch({action:'finish',after:0})).status,'completed');
  const reopened=mount(s,storage);
  await reopened().refresh();
  const {active,history}=reopened().feed;
  assert.equal(active,null);
  assert.equal(history.length,1);
  assert.equal(history[0].id,id);
  assert.equal(history[0].completedSets,2);
  const bench=history[0].items.find(i=>i.occurrenceId==='slot');
  const other=history[0].items.find(i=>i.occurrenceId==='extra');
  assert.deepEqual(Array.from(bench.targetRpes),[8,targetRpe,8]);
  assert.deepEqual([bench.results[1].weight,bench.results[1].weightSource,bench.results[1].actualRpe],[96.375,'manual',9]);
  assert.deepEqual([other.targetRpe,other.results[0].done,other.results[0].weight,other.results[0].actualRpe],[7,false,42,7]);
  assert.equal(s.state.writes,5);
 });
}

for(const [scenario,targetRpe,expected] of [['lost reply',7.5,105],['blocked request',null,105],['manual',7.5,94.375]]){
 test('resume the bench load after an offline target override and an intervening goblet set: '+scenario,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:1,reps:8,weight:12,targetRpe:7,occurrenceId:'extra'};
  const s=await server(t,null,extra),storage=device(),view=mount(s,storage);
  await view().refresh();
  const id=view().feed.active.id,manual=scenario==='manual';
  if(manual)await view().patch({...action(2,94.375),targetRpe:null,actualRpe:null,done:false});
  const initial=s.state.writes;
  s.state.offline=true;
  await view().refresh();
  await view().patch(action(0,100));
  await view().patch({...action(0,20),exerciseId:'goblet',occurrenceId:'extra',targetRpe:7});
  const second={...action(1,100),targetRpe,actualRpe:6,autoNextLoad:true,step:2.5};
  await view().patch(second);
  assert.equal(storage.records.size,3);
  orderMixedEdits(storage);
  s.state.offline=false;
  await mount({...s,fetch:(url,init)=>{
   if(init.method==='PATCH'){
    const edit=JSON.parse(init.body);
    if(scenario==='blocked request'&&edit.setIndex===1)throw Error('offline again');
    if(scenario!=='blocked request'&&edit.exerciseId==='goblet')s.state.loseResponse=true;
   }
   return s.fetch(url,init);
  }},storage)().refresh();
  assert.equal(storage.records.size,scenario==='blocked request'?1:2);
  assert.equal(s.state.writes-initial,2);
  const retry=mount(s,storage);
  await retry().refresh();
  await retry().refresh();
  const bench=()=>retry().feed.active.items.find(i=>i.occurrenceId==='slot');
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes-initial,3);
  assert.deepEqual(Array.from(bench().targetRpes),[8,targetRpe,8]);
  assert.equal(bench().results[2].weight,expected);
  assert.equal(bench().results[2].weightSource,manual?'manual':'automatic');
  await retry().patch({...second,actualRpe:9});
  assert.equal(bench().results[2].weight,manual?94.375:97.5);
  assert.equal(bench().results[2].weightSource,manual?'manual':'automatic');
  assert.equal((await retry().patch({action:'finish',after:0})).status,'completed');
  const reopened=mount(s,storage);
  await reopened().refresh();
  const {active,history}=reopened().feed;
  assert.equal(active,null);
  assert.equal(history.length,1);
  assert.equal(history[0].id,id);
  assert.equal(history[0].completedSets,3);
  const saved=history[0].items.find(i=>i.occurrenceId==='slot');
  assert.deepEqual(Array.from(saved.targetRpes),[8,targetRpe,8]);
  assert.equal(saved.results[1].actualRpe,9);
  assert.equal(s.state.writes-initial,5);
 });
}

test('a stale bootstrap cannot retire an offline correction that restores a previous RPE',async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);
 await render().refresh();
 const easy={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
 await render().patch(easy);
 const oldFeed=await s.f.training.feed(client.userId);
 await render().patch({...easy,actualRpe:9});
 await render().patch({...action(1,96.375),actualRpe:null,done:false});
 const before=s.state.writes;
 s.state.offline=true;
 await render().refresh();
 await render().patch(easy);
 assert.equal(storage.records.size,1);
 s.state.offline=false;
 const fetch=s.fetch;
 let stale=true;
 s.fetch=async(url,init)=>{
  const response=await fetch(url,init);
  if(stale&&url==='/api/training/bootstrap')return Response.json({...await response.json(),feed:oldFeed});
  return response;
 };
 const restored=mount(s,storage);
 await restored().refresh();
 assert.equal(restored().syncIssue,true);
 assert.equal(storage.records.size,1);
 assert.equal(s.state.writes,before);
 stale=false;
 await restored().refresh();
 assert.equal(restored().syncIssue,false);
 assert.equal(storage.records.size,0);
 assert.equal(s.state.writes,before+1);
 const [first,second]=(await s.f.training.feed(client.userId)).active.items[0].results;
 assert.deepEqual([first.actualRpe,second.weight,second.weightSource],[6,96.375,'manual']);
});

test('a stale matching bootstrap cannot erase an unsubmitted RPE draft after restart',async t=>{
 const s=await server(t),storage=device();
 let stored,removals=0;
 storage.rememberWorkoutDraft=async record=>{stored=structuredClone(record);return true;};
 storage.loadWorkoutDrafts=async()=>stored?[structuredClone(stored)]:[];
 storage.acknowledgeWorkoutDraft=async(key,revision)=>{
  if(stored?.key!==key||stored.revision!==revision)return false;
  removals++;stored=undefined;return true;
 };
 const view=mount(s,storage);
 await view().refresh();
 const easy={...action(0,100),actualRpe:6};
 await view().patch(easy);
 const prior=await s.f.training.feed(client.userId);
 await view().patch({...easy,actualRpe:9});
 const session=view().feed.active,item=session.items[0],base={...item.results[0],targetRpe:8};
 assert.equal(base.actualRpe,9);
 assert.ok(await view().rememberSetDraft(item,0,{...base,actualRpe:6},base));
 const revision=stored.revision,before=s.state.writes;
 const fetch=s.fetch;
 let stale=true;
 s.fetch=async(url,init)=>{
  const response=await fetch(url,init);
  if(stale&&url==='/api/training/bootstrap')return Response.json({...await response.json(),feed:prior});
  return response;
 };
 const restored=mount(s,storage);
 await restored().refresh();
 assert.equal(removals,0);
 assert.equal(restored().recoverSetDraft(item,0)?.revision,revision);
 stale=false;
 await restored().refresh();
 assert.equal(restored().feed.active.items[0].results[0].actualRpe,9);
 assert.equal(restored().recoverSetDraft(item,0)?.fields.actualRpe,6);
 assert.equal(stored.revision,revision);
 assert.equal(s.state.writes,before);
 await restored().patch(easy);
 await restored().refresh();
 assert.equal(s.state.writes,before+1);
 assert.equal(restored().feed.active.items[0].results[0].actualRpe,6);
 assert.equal(restored().recoverSetDraft(item,0),undefined);
 assert.equal(removals,1);
});

for(const recovery of ['fresh','still stale','signed out','new workout','paused']){
 test('an older active workout cannot replace an acknowledged RPE and manual load on refresh: '+recovery,async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  let previous,reads=0;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!previous||url!=='/api/training/bootstrap')return response;
   reads++;
   if(recovery==='paused'){
    const data=await response.json();
    data.program.access.canStart=false;
    return Response.json({...data,feed:previous});
   }
   if(reads===1||recovery==='still stale')return Response.json({...await response.json(),feed:previous});
   if(recovery==='signed out')return Response.json({error:'signed out'},{status:401});
   if(recovery==='new workout'){
    const feed=structuredClone(previous);
    feed.active.id='different-session';
    return Response.json({...await response.json(),feed});
   }
   return response;
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  const easy={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
  assert.ok(await view().patch(easy));
  const first=await s.f.training.feed(client.userId);
  assert.ok(await view().patch({...easy,actualRpe:9}));
  assert.ok(await view().patch({...action(1,96.375),actualRpe:null,done:false}));
  const confirmed=view().feed.active,before=s.state.writes;
  const [a,b]=confirmed.items[0].results;
  assert.deepEqual([a.actualRpe,b.weight,b.weightSource],[9,96.375,'manual']);
  previous=first;
  const refreshed=await view().refresh();
  if(recovery==='signed out'){
   assert.equal(view().auth,'required');
   assert.equal(view().feed.active,null);
  }else if(recovery==='new workout'){
   assert.equal(view().feed.active.id,'different-session');
  }else{
   assert.equal(view().feed.active.version,confirmed.version);
   assert.deepEqual(view().feed.active.items,confirmed.items);
   if(recovery==='still stale'||recovery==='paused'){
    assert.equal(view().auth,'error');
    previous=null;
    assert.ok(await view().refresh());
   }
   assert.equal(view().auth,'ready');
  }
  assert.equal(refreshed,recovery==='fresh'||recovery==='new workout');
  assert.equal(reads,recovery==='paused'?1:2);
  assert.equal(s.state.writes,before);
  assert.equal(storage.records.size,0);
 });
}

for(const variant of ['finish','cancel','other device','persistent','owner switch']){
 test('refresh cannot reopen a closed workout from an earlier feed: '+variant,async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  let stale,reads=0;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!stale||url!=='/api/training/bootstrap')return response;
   reads++;
   if(reads>1&&variant!=='persistent'&&variant!=='owner switch')return response;
   return Response.json({...await response.json(),feed:stale});
  };
  const view=mount(s,storage);
  await view().refresh();
  assert.ok(await view().patch({...action(0,96.375),actualRpe:9}));
  const open=await s.f.training.feed(client.userId);
  const close=variant==='cancel'?{action:'cancel'}:{action:'finish',after:2};
  if(variant==='other device'){
   await s.f.training.patch(client.userId,{...close,id:open.active.id,version:open.active.version});
   assert.ok(await view().refresh());
  }else assert.ok(await view().patch(close));
  assert.equal(view().feed.active,null);
  const before=s.state.writes;
  if(variant==='cancel')assert.ok(await view().refresh());
  stale=open;
  if(variant==='owner switch'){
   // Synthetic ID collision. Only the new owner's record should be visible.
   stale.ownerId='another-test-owner';
   stale.active.items[0].results[0].weight=45;
  }
  const ok=await view().refresh();
  if(variant==='owner switch'){
   assert.equal(ok,true);
   assert.equal(reads,1);
   assert.equal(view().feed.ownerId,stale.ownerId);
   assert.ok(await view().refresh());
   assert.equal(reads,2);
   assert.equal(view().feed.active.items[0].results[0].weight,45);
   assert.equal(view().feed.history.length,0);
   assert.equal(s.state.writes,before);
   return;
  }
  assert.equal(view().feed.active,null);
  assert.equal(reads,2);
  assert.equal(ok,variant!=='persistent');
  if(!ok){
   stale=null;
   assert.ok(await view().refresh());
  }
  const {active,history,stats}=view().feed;
  assert.equal(active,null);
  assert.equal(history.length,variant==='cancel'?0:1);
  assert.equal(stats.total,history.length);
  if(history.length){
   assert.equal(history[0].id,open.active.id);
   assert.equal(history[0].items[0].results[0].actualRpe,9);
  }
  assert.equal(s.state.writes,before);
  assert.equal(storage.records.size,0);
 });
}

test('a delayed history read cannot undo a confirmed correction to a completed set',async t=>{
 const s=await server(t),send=s.fetch;
 let feed;
 s.fetch=async(url,init)=>{
  const response=await send(url,init);
  if(!feed||url!=='/api/training/bootstrap')return response;
  return Response.json({...await response.json(),feed});
 };
 const view=mount(s,device());
 await view().refresh();
 await view().patch({...action(0,100),actualRpe:6});
 await view().patch({action:'finish',after:0});
 const earlier=await s.f.training.feed(client.userId);
 const corrected=structuredClone(earlier);
 corrected.history[0].version++;
 corrected.history[0].items[0].results[0].actualRpe=9;
 const before=s.state.writes;
 feed=corrected;
 assert.ok(await view().refresh());
 feed=earlier;
 assert.equal(await view().refresh(),false);
 assert.equal(view().feed.history[0].items[0].results[0].actualRpe,9);
 feed=corrected;
 assert.ok(await view().refresh());
 assert.equal(view().feed.history[0].items[0].results[0].actualRpe,9);
 assert.equal(s.state.writes,before);
});

for(const variant of ['truncated','omitted']){
 test('reconnect preserves individual targets when the target list is '+variant,async t=>{
  const s=await server(t,[8,6,9]),storage=device();
  useStoredAccess(s);
  const send=s.fetch;
  let incomplete=false;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!incomplete||url!=='/api/training/bootstrap')return response;
   const data=await response.json(),item=data.feed.active.items[0];
   if(variant==='omitted')delete item.targetRpes;
   else item.targetRpes=[8];
   return Response.json(data);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  const original=view().feed.active;
  s.state.offline=true;
  await view().refresh();
  assert.ok(await view().patch(action(0,100)));
  s.state.offline=false;
  incomplete=true;
  assert.equal(await view().refresh(),false);
  assert.deepEqual([s.state.writes,storage.records.size],[0,1]);
  assert.equal(view().feed.active,original);
  incomplete=false;
  assert.ok(await view().refresh());
  const saved=view().feed.active.items[0];
  assert.deepEqual(Array.from(saved.targetRpes),[8,6,9]);
  assert.deepEqual([saved.results[0].actualRpe,s.state.writes,storage.records.size],[7,1,0]);
 });
}

// The same malformed summary can arrive directly or after a lost response.
const invalidFinishSummaries=new Map([
 ['missing finish time',row=>{delete row.finishedAt;}],
 ['invalid finish time',row=>{row.finishedAt='invalid';}],
 ['finish before start',row=>{row.finishedAt=new Date(Date.parse(row.startedAt)-1000).toISOString();}],
 ['changed start',row=>{row.startedAt=new Date(Date.parse(row.startedAt)-1000).toISOString();}],
 ['changed initial pain',row=>{row.before=5;}],
 ['missing final pain',row=>{row.after=null;}],
 ['wrong planned count',row=>{row.plannedSets++;}],
 ['later partial summary',row=>{row.version++;row.finishedAt=null;}]
]);

for(const variant of [...invalidFinishSummaries.keys(),'missing weight','lost completion','truncated sets','duplicate','still active','stale version','new workout',
 'lost actual effort','changed target','lost manual choice','changed reps','changed weight','lost pain','moved completion','other occurrence']){
 test('lost finish only confirms one complete history receipt: '+variant,async t=>{
  const s=await server(t),send=s.fetch;
  let damaged=false,previous;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!damaged||url!=='/api/training/bootstrap')return response;
   const data=await response.json(),feed=data.feed,row=feed.history[0];
   invalidFinishSummaries.get(variant)?.(row);
   if(variant==='missing weight')delete row.items[0].results[0].weight;
   const item=row.items[0],set=item.results[0];
   if(variant==='lost completion')set.done=false;
   if(variant==='lost actual effort')delete set.actualRpe;
   if(variant==='changed target')item.targetRpes=item.results.map(()=>6);
   if(variant==='lost manual choice')delete set.weightSource;
   if(variant==='changed reps')set.amount=7;
   if(variant==='changed weight')set.weight=90;
   if(variant==='lost pain')delete set.painDuring;
   if(variant==='moved completion')item.results.reverse();
   if(variant==='other occurrence')item.occurrenceId='different-slot';
   if(variant==='truncated sets')row.items[0].results.pop();
   if(variant==='duplicate')feed.history.push(structuredClone(row));
   if(variant==='still active')feed.active=previous;
   if(variant==='stale version')row.version=previous.version;
   if(variant==='new workout')feed.active={...previous,id:'next-session',version:1};
   return Response.json(data);
  };
  const view=mount(s,device());
  assert.ok(await view().refresh());
  assert.ok(await view().patch({...action(0,96.375),actualRpe:9,painDuring:2}));
  previous=view().feed.active;
  const before=s.state.writes;
  s.state.loseResponse=true;
  assert.equal(await view().patch({action:'finish',after:0}),null);
  assert.equal(view().checkingFinish,true);
  damaged=true;
  const ok=await view().refresh();
  if(variant==='new workout'){
   assert.ok(ok);
   assert.equal(view().feed.active.id,'next-session');
  }else{
   assert.equal(view().finishReview,null,'an incomplete history cannot confirm the finish');
   assert.equal(ok,false);
   assert.equal(view().feed.active,previous);
   assert.equal(view().feed.history.length,0);
   damaged=false;
   assert.ok(await view().refresh());
   assert.equal(view().feed.active,null);
  }
  assert.equal(view().finishReview?.status,'confirmed');
  assert.equal(view().feed.history.length,1);
  const saved=view().feed.history[0].items[0].results[0];
  assert.deepEqual([saved.weight,saved.weightSource,saved.actualRpe],[96.375,'manual',9]);
  assert.equal(s.state.writes,before+1);
 });
}

for(const variant of [...invalidFinishSummaries.keys(),'missing completion','changed actual RPE','missing manual choice']){
 test('direct finish checks the saved set even when the total matches: '+variant,async t=>{
  const s=await server(t),send=s.fetch;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(init.method!=='PATCH'||JSON.parse(init.body).action!=='finish')return response;
   const data=await response.json();
   const set=data.session.items[0].results[0];
   invalidFinishSummaries.get(variant)?.(data.session);
   if(variant==='missing completion')set.done=false;
   if(variant==='changed actual RPE')set.actualRpe=8;
   if(variant==='missing manual choice')delete set.weightSource;
   return Response.json(data);
  };
  const view=mount(s,device());
  assert.ok(await view().refresh());
  assert.ok(await view().patch(action(0,100)));
  const before=s.state.writes;
  assert.equal(await view().patch({action:'finish',after:0}),null);
  assert.equal(view().feed.history.length,0);
  assert.ok(await view().refresh());
  assert.equal(view().finishReview?.status,'confirmed');
  assert.equal(view().feed.history[0].items[0].results[0].done,true);
  assert.equal(s.state.writes,before+1);
 });
}

test('lost finish still checks the original set when the history row appears on a later refresh',async t=>{
 const s=await server(t),send=s.fetch;
 let phase='initial';
 s.fetch=async(url,init)=>{
  const response=await send(url,init);
  if(url!=='/api/training/bootstrap'||phase==='initial')return response;
  const data=await response.json();
  if(phase==='absent')data.feed.history=[];
  if(phase==='partial')delete data.feed.history[0].items[0].results[0].actualRpe;
  return Response.json(data);
 };
 const view=mount(s,device());
 assert.ok(await view().refresh());
 assert.ok(await view().patch(action(0,100)));
 const before=s.state.writes;
 s.state.loseResponse=true;
 assert.equal(await view().patch({action:'finish',after:0}),null);
 phase='absent';
 assert.ok(await view().refresh());
 assert.equal(view().finishReview,null);
 phase='partial';
 assert.equal(await view().refresh(),false);
 assert.equal(view().feed.history.length,0);
 assert.equal(view().finishReview,null);
 phase='complete';
 assert.ok(await view().refresh());
 assert.equal(view().finishReview?.status,'confirmed');
 assert.equal(view().finishReview.saved.items[0].results[0].actualRpe,7);
 assert.equal(s.state.writes,before+1);
});

for(const variant of ['missing activity','missing mixed activity','later empty revision','paused','changed elapsed time','missing RPE','changed source','reordered metrics',
 'warmup removed','warmup weight','warmup pain','warmup completion']){
 test('finish verifies activity outside the work set count: '+variant,async t=>{
  const warmup=variant.startsWith('warmup');
  const extra=warmup
   ?{...training.defaultPrescription('goblet'),occurrenceId:'extra',warmupSets:[{weight:10,amount:6}]}
   :{...training.defaultPrescription('cardio:walking'),occurrenceId:'extra'};
  const s=await server(t,8,extra),send=s.fetch;
  let damage=false;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!damage)return response;
   const data=await response.json();
   const saved=data.session??data.feed.history[0];
   const item=saved.items.find(i=>i.occurrenceId==='extra');
   if(['missing activity','missing mixed activity','later empty revision'].includes(variant))delete item.cardioResult;
   if(variant==='later empty revision')saved.version++;
   if(variant==='paused')item.cardioResult.status='paused';
   if(variant==='changed elapsed time')item.cardioResult.elapsedSeconds+=10;
   if(variant==='missing RPE')delete item.cardioResult.metrics.rpe;
   if(variant==='changed source')item.cardioResult.metricSources.rpe='device_reported';
   if(variant==='reordered metrics'){
    for(const key of ['metrics','metricSources']){
     item.cardioResult[key]=Object.fromEntries(Object.entries(item.cardioResult[key]).reverse());
    }
   }
   if(variant==='warmup removed')delete item.warmupResults;
   if(variant==='warmup weight')item.warmupResults[0].weight=10;
   if(variant==='warmup pain')delete item.warmupResults[0].painDuring;
   if(variant==='warmup completion')item.warmupResults[0].done=false;
   return Response.json(data);
  };
  const view=mount(s,device());
  assert.ok(await view().refresh());
  const slot={exerciseId:extra.exerciseId,occurrenceId:'extra'};
  if(warmup){
   assert.ok(await view().patch({...slot,action:'warmupSet',setIndex:0,done:true,weight:12.5,amount:6,painDuring:2}));
   assert.ok(await view().patch(action(0,80)));
  }else{
   if(variant==='missing mixed activity')assert.ok(await view().patch(action(0,80)));
   assert.ok(await view().patch({...slot,action:'cardio',actionId:randomUUID(),command:'start'}));
   assert.ok(await view().patch({...slot,action:'cardio',actionId:randomUUID(),command:'finish',metrics:{durationSeconds:600,rpe:6.5}}));
  }
  const previous=view().feed.active,before=s.state.writes;
  assert.equal(previous.completedSets,warmup||variant==='missing mixed activity'?1:0);
  damage=true;
  const result=await view().patch({action:'finish',after:0});
  if(variant==='reordered metrics'){
   assert.equal(result?.status,'completed');
   assert.equal(view().finishReview,null);
  }else{
   assert.equal(result,null);
   assert.equal(await view().refresh(),false);
   assert.equal(view().finishReview,null);
   assert.equal(view().feed.active,previous);
   assert.equal(view().feed.history.length,0);
   damage=false;
   assert.ok(await view().refresh());
   assert.equal(view().finishReview?.status,'confirmed');
  }
  assert.equal(view().feed.history.length,1);
  const restored=view().feed.history[0].items.find(i=>i.occurrenceId==='extra');
  const original=previous.items.find(i=>i.occurrenceId==='extra');
  const field=warmup?'warmupResults':'cardioResult';
  assert.deepEqual(restored[field],original[field]);
  assert.equal(s.state.writes,before+1);
 });
}

for(const path of ['direct','replay'])for(const damage of ['lost origin','replaced weight']){
 test('an RPE correction keeps a manual next load through a damaged '+path+' receipt: '+damage,async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  let damageReply=false;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!damageReply||init.method!=='PATCH'||!response.ok)return response;
   const body=await response.json();
   const next=body.session.items[0].results[1];
   if(damage==='lost origin')delete next.weightSource;
   else next.weight=105;
   return Response.json(body);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  assert.ok(await view().patch({...action(0,100),actualRpe:9}));
  assert.ok(await view().patch({...action(1,96.375),actualRpe:null,done:false}));
  const before=s.state.writes;
  if(path==='replay'){
   s.state.offline=true;
   await view().refresh();
  }
  damageReply=true;
  await view().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:0});
  if(path==='replay'){
   s.state.offline=false;
   await view().refresh();
  }
  const pending=view(),next=pending.feed.active.items[0].results[1];
  assert.deepEqual([next.weight,next.weightSource],[96.375,'manual']);
  assert.equal(pending.syncIssue,true);
  assert.equal(storage.records.size,1);
  assert.equal(s.state.writes,before+1);
  damageReply=false;
  assert.ok(await view().refresh());
  const [first,second]=view().feed.active.items[0].results;
  assert.deepEqual([first.actualRpe,second.weight,second.weightSource],[6,96.375,'manual']);
  assert.equal(storage.records.size,0);
  assert.equal(view().syncIssue,false);
  assert.equal(s.state.writes,before+1);
 });
}

for(const variant of ['changed start','changed initial pain']){
 test('reopening an offline workout checks the queued start before replay: '+variant,async t=>{
  const s=await server(t),storage=device(),owner=client.userId;
  const initial=(await s.f.training.feed(owner)).active;
  await s.f.training.patch(owner,{id:initial.id,version:initial.version,action:'cancel'});
  await s.f.training.start(owner,{requestId:randomUUID(),before:3,dayId:'1'});
  const first=mount(s,storage);
  assert.ok(await first().refresh());
  const start=first().feed.active.startedAt;
  s.state.offline=true;
  await first().refresh();
  assert.ok(await first().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:0}));
  s.state.offline=false;
  const send=s.fetch;
  let changed=true;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!changed||url!=='/api/training/bootstrap')return response;
   const body=await response.json(),row=body.feed.active;
   if(variant==='changed initial pain')row.before=0;
   else invalidFinishSummaries.get(variant)(row);
   return Response.json(body);
  };
  const reopened=mount(s,storage);
  assert.equal(await reopened().refresh(),false);
  assert.equal(reopened().feed.active,null);
  assert.deepEqual([s.state.writes,storage.records.size],[0,1]);
  changed=false;
  assert.ok(await reopened().refresh());
  const saved=reopened().feed.active;
  assert.deepEqual([saved.startedAt,saved.before,saved.completedSets],[start,3,1]);
  assert.equal(saved.items[0].results[0].actualRpe,6);
  assert.equal(nextSetLoad(saved.items[0],0,saved,0).weight,null);
  assert.deepEqual([s.state.writes,storage.records.size],[1,0]);
 });
}

const invalidQueuedSummaries=new Map(invalidFinishSummaries);
invalidQueuedSummaries.set('missing initial pain',row=>{delete row.before;});
invalidQueuedSummaries.set('missing start',row=>{delete row.startedAt;});
invalidQueuedSummaries.set('wrong completed count',row=>{row.completedSets=0;});
invalidQueuedSummaries.set('retrospective workout',row=>{row.retrospective={source:'free'};});
for(const variant of ['matching first','matching last','also active','cancelled','still active',...invalidQueuedSummaries.keys()]){
 test('reopening a lost set save waits for one completed history record: '+variant,async t=>{
  const s=await server(t),storage=device(),first=mount(s,storage);
  assert.ok(await first().refresh());
  const base=first().feed.active;
  s.state.loseResponse=true;
  await first().patch({...action(0,96.375),actualRpe:6,painDuring:2});
  assert.equal(storage.records.size,1);
  // A second device finished after the set committed but before this tab restarted.
  const active=(await s.f.training.feed(client.userId)).active;
  await s.f.training.patch(client.userId,{id:active.id,version:active.version,action:'finish',after:0});
  const send=s.fetch;
  let ambiguous=true;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!ambiguous||url!=='/api/training/bootstrap')return response;
   const body=await response.json(),feed=body.feed,closed=feed.history[0];
   const different=structuredClone(closed);
   different.items[0].results[0].actualRpe=9;
   invalidQueuedSummaries.get(variant)?.(closed);
   if(variant==='matching first')feed.history.push(different);
   if(variant==='matching last')feed.history.unshift(different);
   if(variant==='also active')feed.active=base;
   if(variant==='cancelled')closed.status='cancelled';
   if(variant==='still active')feed.history=[active];
   return Response.json(body);
  };
  const reopened=mount(s,storage);
  const loaded=await reopened().refresh();
  assert.equal(s.state.writes,1,'no replay against an ambiguous workout');
  assert.equal(storage.records.size,1,'keep the only device copy');
  if(invalidQueuedSummaries.has(variant)){
   assert.equal(loaded,true);
   assert.equal(reopened().syncIssue,true);
   assert.equal(reopened().queuedSets.length,1);
  }else assert.equal(loaded,false);
  assert.equal(reopened().feed.history.length,0);
  assert.equal(reopened().feed.active,null);
  ambiguous=false;
  assert.ok(await reopened().refresh());
  assert.equal(reopened().feed.history.length,1);
  assert.equal(reopened().syncIssue,false);
  const saved=reopened().feed.history[0].items[0].results[0];
  assert.deepEqual([saved.weight,saved.actualRpe,saved.painDuring],[96.375,6,2]);
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,1);
 });
}

for(const path of ['direct','replay'])for(const field of ['weightSource','weight','actualRpe','painDuring']){
 test(path+' set save cannot discard another exercise report: '+field,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:2,reps:8,weight:12,targetRpe:8,occurrenceId:'extra'};
  const s=await server(t,8,extra),storage=device(),send=s.fetch;
  let damage=false;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!damage||init.method!=='PATCH'||!response.ok)return response;
   const body=await response.json();
   const row=body.session.items.find(i=>i.occurrenceId==='extra').results[0];
   if(field==='weight')row.weight=12;
   else delete row[field];
   return Response.json(body);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  assert.ok(await view().patch({...action(0,18.375),exerciseId:'goblet',occurrenceId:'extra',actualRpe:7.5,painDuring:2}));
  const other=()=>view().feed.active.items.find(i=>i.occurrenceId==='extra').results[0];
  const prior=structuredClone(other()),before=s.state.writes;
  assert.deepEqual([prior.weight,prior.weightSource,prior.actualRpe,prior.painDuring],[18.375,'manual',7.5,2]);
  if(path==='replay'){
   s.state.offline=true;
   await view().refresh();
  }
  damage=true;
  await view().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:0});
  if(path==='replay'){
   s.state.offline=false;
   await view().refresh();
  }
  assert.deepEqual(other(),prior);
  assert.equal(view().syncIssue,true);
  assert.equal(storage.records.size,1);
  assert.equal(s.state.writes,before+1);
  damage=false;
  assert.ok(await view().refresh());
  assert.deepEqual(other(),prior);
  assert.equal(view().feed.active.items.find(i=>i.occurrenceId==='slot').results[0].actualRpe,6);
  assert.equal(storage.records.size,0);
  assert.equal(view().syncIssue,false);
  assert.equal(s.state.writes,before+1);
 });
}

for(const path of ['direct','replay']){
 test(path+' RPE correction cannot remove an earlier pain report and enable a load increase',async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  let damage=false;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!damage||init.method!=='PATCH'||!response.ok)return response;
   const body=await response.json();
   delete body.session.items[0].results[0].painDuring;
   return Response.json(body);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  assert.ok(await view().patch({...action(0,100),painDuring:2}));
  assert.ok(await view().patch({...action(1,100),actualRpe:9}));
  const before=s.state.writes;
  if(path==='replay'){
   s.state.offline=true;
   await view().refresh();
  }
  damage=true;
  await view().patch({...action(1,100),actualRpe:6,autoNextLoad:true,step:0});
  if(path==='replay'){
   s.state.offline=false;
   await view().refresh();
  }
  const checkPain=()=>{
   const active=view().feed.active,item=active.items[0];
   assert.equal(nextSetLoad(item,1,active,0).weight,null);
   assert.equal(item.results[0].painDuring,2);
  };
  checkPain();
  assert.equal(view().syncIssue,true);
  assert.equal(storage.records.size,1);
  damage=false;
  assert.ok(await view().refresh());
  checkPain();
  assert.equal(view().feed.active.items[0].results[1].actualRpe,6);
  assert.equal(storage.records.size,0);
  assert.equal(view().syncIssue,false);
  assert.equal(s.state.writes,before+1);
 });
}

test('a saved set left on the device cannot suppress a later offline RPE correction across reloads',async t=>{
 const s=await server(t),storage=device(),remove=storage.acknowledgeQueuedSet;
 let retain=false;
 storage.acknowledgeQueuedSet=async q=>{
  if(retain)throw Error('interrupted local cleanup');
  return remove(q);
 };
 const view=mount(s,storage);
 await view().refresh();
 await view().patch(action(0,100));
 const easy={...action(1,100),actualRpe:6,autoNextLoad:true,step:0};
 await view().patch(easy);
 assert.equal(view().feed.active.items[0].results[2].weight,105);
 retain=true;
 await view().patch({...action(0,100),actualRpe:7.5});
 assert.equal(storage.records.size,1);
 assert.equal(view().feed.active.items[0].results[0].actualRpe,7.5);
 s.state.offline=true;
 await view().refresh();
 await view().patch({...easy,actualRpe:9});
 assert.equal(storage.records.size,2);
 const before=s.state.writes;
 retain=false;
 s.state.offline=false;
 s.state.loseResponse=true;
 await mount(s,storage)().refresh();
 assert.equal(s.state.writes,before+1);
 assert.equal(storage.records.size,1);
 const restored=mount(s,storage);
 await restored().refresh();
 assert.equal(storage.records.size,0);
 assert.equal(s.state.writes,before+1);
 const rows=restored().feed.active.items[0].results;
 assert.deepEqual([rows[0].actualRpe,rows[1].actualRpe,rows[2].weight,rows[2].weightSource],[7.5,9,97.5,'automatic']);
});

test('after interrupted cleanup a first-set correction still cancels a fourth-set increase across reloads',async t=>{
 const s=await server(t,8,undefined,4),storage=device(),remove=storage.acknowledgeQueuedSet;
 let retain=false;
 storage.acknowledgeQueuedSet=async q=>{
  if(retain)throw Error('interrupted local cleanup');
  return remove(q);
 };
 const view=mount(s,storage);
 await view().refresh();
 await view().patch({...action(0,100),actualRpe:9});
 await view().patch({...action(1,98),actualRpe:6});
 retain=true;
 await view().patch({...action(2,96),actualRpe:6,autoNextLoad:true,step:0});
 assert.equal(storage.records.size,1);
 assert.equal(view().feed.active.items[0].results[3].weight,100.8);
 s.state.offline=true;
 await view().refresh();
 await view().patch({...action(0,100),actualRpe:6,autoNextLoad:true,trendSource:2,step:0});
 assert.equal(storage.records.size,2);
 const before=s.state.writes;
 retain=false;
 s.state.offline=false;
 s.state.loseResponse=true;
 await mount(s,storage)().refresh();
 assert.equal(storage.records.size,1);
 const restored=mount(s,storage);
 await restored().refresh();
 const saved=restored().feed.active,rows=saved.items[0].results;
 assert.deepEqual([storage.records.size,s.state.writes-before,saved.completedSets],[0,1,3]);
 assert.deepEqual(rows.map(r=>r.actualRpe),[6,6,6,null]);
 assert.deepEqual(rows.map(r=>r.weight),[100,98,96,96]);
 assert.equal(rows[3].weightSource,'automatic');
});

test('two more offline sets after interrupted cleanup still adjust the fourth load when the second reply is lost',async t=>{
 const s=await server(t,8,undefined,4),storage=device(),remove=storage.acknowledgeQueuedSet;
 storage.acknowledgeQueuedSet=async()=>{throw Error('interrupted local cleanup');};
 const view=mount(s,storage);
 await view().refresh();
 await view().patch({...action(0,100),actualRpe:8});
 assert.equal(storage.records.size,1);
 s.state.offline=true;
 await view().refresh();
 await view().patch({...action(1,100),actualRpe:8});
 await view().patch({...action(2,100),actualRpe:9,autoNextLoad:true,step:0});
 assert.equal(storage.records.size,3);
 storage.acknowledgeQueuedSet=remove;
 s.state.offline=false;
 s.state.loseResponse=true;
 await mount(s,storage)().refresh();
 assert.equal(storage.records.size,2);
 const restored=mount(s,storage);
 await restored().refresh();
 const saved=restored().feed.active,rows=saved.items[0].results;
 assert.deepEqual([storage.records.size,s.state.writes,saved.completedSets],[0,3,3]);
 assert.deepEqual(rows.map(r=>r.actualRpe),[8,8,9,null]);
 assert.deepEqual([rows[3].weight,rows[3].weightSource],[97.5,'automatic']);
});

for(const variant of ['older','same revision','rejected','unknown state','partial finish','missing finish time','bad count','newer','finished','cancelled']){
 test('direct workout save checks the attached session on '+variant+' response',async()=>{
  const storage=device(),first=action(0,100);
  const exercise={...training.defaultPrescription('bench'),name:'Synthetic',occurrenceId:'slot',sets:2,reps:8,targetRpe:8,
   results:[{done:true,weight:100,amount:8,weightSource:'manual',actualRpe:9},{done:false,weight:96.375,amount:8,weightSource:'manual',actualRpe:null}]};
  const active={id:'synthetic',planMode:'self',status:'active',version:4,items:[exercise],plannedSets:2,completedSets:1,
   startedAt:'2026-12-01T10:00:00Z',finishedAt:null,before:0,after:null};
  const other=structuredClone(active);
  other.version=variant==='older'?3:variant==='same revision'?4:5;
  if(variant==='finished'||variant==='partial finish'||variant==='missing finish time'){
   other.status='completed';other.after=0;other.finishedAt='2026-12-01T10:30:00Z';
   if(variant==='partial finish')other.completedSets=2;
   if(variant==='missing finish time')other.finishedAt=null;
  }else if(variant==='cancelled'){other.status='cancelled';other.finishedAt='2026-12-01T10:30:00Z';}
  else if(variant==='bad count')other.completedSets=2;
  else if(variant==='unknown state')other.status='pending';
  else other.items[0].results[1].weight=88;
  let writes=0,confirmed=active;
  const view=mount({fetch:async(url,init)=>{
   if(url==='/api/training/bootstrap')return Response.json({
    program:{items:[exercise],split:null,access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
    feed:{ownerId:'owner',active:confirmed,history:[],stats:{sets:0,week:0,total:0}},logs:[],favorites:[]});
   assert.equal(init.method,'PATCH');writes++;
   return Response.json({session:other,error:'Synthetic failure'},{status:variant==='rejected'?500:409});
  }},storage);
  assert.equal(await view().refresh(),true);
  assert.equal(await view().patch({...first,actualRpe:6}),null);
  assert.equal(writes,1);
  assert.equal(storage.records.size,1);
  const {feed}=view();
  assert.deepEqual(feed.active,['finished','cancelled'].includes(variant)?null:variant==='newer'?other:active);
  assert.deepEqual([...feed.history],variant==='finished'?[other]:[]);
  assert.equal(feed.stats.total,variant==='finished'?1:0);
  if(!['finished','cancelled','newer'].includes(variant)){
   // The next authenticated read confirms a write whose response was unusable.
   confirmed=structuredClone(active);
   confirmed.version++;
   confirmed.items[0].results[0].actualRpe=6;
   assert.equal(await view().refresh(),true);
   assert.equal(writes,1);
   assert.equal(storage.records.size,0);
   assert.deepEqual(view().feed.active,confirmed);
  }
 });
}

for(const scenario of ['reopened','older history','older active','failed','conflict','unrelated finish','partial finish','aged out','repeat','another device','newer history']){
 test('replaying a workout start after refresh: '+scenario,async()=>{
  const requestId=randomUUID();
  const item={...training.defaultPrescription('bench'),name:'Synthetic',occurrenceId:'slot',sets:1,reps:8,targetRpe:8,
   results:[{done:true,weight:96.375,amount:8,weightSource:'manual',actualRpe:6}]};
  const active={id:requestId,planMode:'self',status:'active',version:3,items:[item],plannedSets:1,completedSets:1,
   startedAt:'2026-12-01T10:00:00Z',finishedAt:null,before:0,after:null};
  const finished={...active,version:5,status:'completed',after:0,finishedAt:'2026-12-01T10:30:00Z'};
  const previous=structuredClone(scenario==='older active'||scenario==='reopened'?active:finished);
  previous.version--;
  previous.items[0].results[0].actualRpe=9;
  const feed={ownerId:'owner',active:null,history:[],stats:{sets:0,week:0,total:0}};
  const view=mount({fetch:async(url,init)=>{
   if(url==='/api/training/bootstrap')return Response.json({
    program:{items:[item],split:null,access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
    feed,logs:[],favorites:[]});
   assert.equal(init.method,'POST');
   const session=scenario==='another device'?{...active,id:randomUUID()}:
    scenario==='unrelated finish'?{...finished,id:randomUUID()}:
    scenario==='partial finish'?{...finished,completedSets:2}:
    ['repeat','newer history','aged out'].includes(scenario)?finished:previous;
   const status=scenario==='failed'?500:scenario==='conflict'?409:200;
   return Response.json({session,...(status===200?{}:{error:'Start rejected'})},{status});
  }},device());
  assert.equal(await view().refresh(),true);
  const retry=view().start;
  if(scenario==='older active')feed.active=active;
  if(['reopened','older history','aged out','repeat','newer history'].includes(scenario)){
   feed.history=[scenario==='newer history'?previous:finished];
   feed.stats={sets:1,week:1,total:1};
  }
  assert.equal(await view().refresh(),true);
  if(scenario==='aged out'){
   feed.history=[];
   assert.equal(await view().refresh(),true);
  }
  const result=await retry(requestId,0,'1');
  const current=view();
  assert.equal(current.busy,false);
  assert.deepEqual(current.feed.stats,feed.stats);
  if(scenario==='another device'){
   assert.notEqual(result.id,requestId);
   assert.deepEqual(current.feed.active,result);
   return;
  }
  assert.deepEqual(current.feed.active,feed.active);
  assert.deepEqual([...current.feed.history],scenario==='newer history'?[finished]:feed.history);
  if(['repeat','newer history','aged out'].includes(scenario))assert.deepEqual(result,finished);
  else{
   assert.equal(result,null);
   assert.ok(current.startError);
  }
 });
}

test('a follow-up conflict still shows a verified correction without claiming the score was saved',async()=>{
 const item={...training.defaultPrescription('bench'),name:'Synthetic',occurrenceId:'slot',sets:1,reps:8,targetRpe:8,
  results:[{done:true,weight:96.375,amount:8,weightSource:'manual',actualRpe:9}]};
 const finished={id:randomUUID(),planMode:'self',status:'completed',version:4,items:[item],plannedSets:1,completedSets:1,
  startedAt:'2026-12-01T10:00:00Z',finishedAt:'2026-12-01T10:30:00Z',before:0,after:0};
 const corrected=structuredClone(finished);
 corrected.version+=2;
 corrected.items[0].results[0].actualRpe=6;
 const view=mount({fetch:async(url,init)=>{
  if(url==='/api/training/bootstrap')return Response.json({
   program:{items:[item],split:null,access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
   feed:{ownerId:'owner',active:null,history:[finished],stats:{sets:1,week:1,total:1}},logs:[],favorites:[]});
  assert.equal(init.method,'PATCH');
  return Response.json({session:corrected,error:'Conflict'},{status:409});
 }},device());
 assert.equal(await view().refresh(),true);
 assert.equal(await view().followup(finished,3),null);
 assert.match(view().notice,/הדיווח לא אושר/);
 assert.deepEqual([...view().feed.history],[corrected]);
 assert.equal(view().feed.stats.total,1);
});

for(const scenario of ['wrong workout','same version','missing result','stale suggestion','wrong origin','changed RPE','changed target','other manual weight','unexpected finish','recorded effort','valid','rounded','concurrent edit']){
 test('explicit next load confirmation checks '+scenario,async()=>{
  const item={...training.defaultPrescription('bench'),name:'Synthetic',occurrenceId:'slot',sets:2,reps:8,targetRpe:8,
   results:[{done:true,weight:101,amount:8,weightSource:'manual',actualRpe:6},
    {done:false,weight:95,amount:8,weightSource:'automatic',actualRpe:scenario==='recorded effort'?7:null}]};
  const other=structuredClone(item);
  other.occurrenceId='second';
  Object.assign(other.results[1],{weight:96.375,weightSource:'manual',actualRpe:null});
  const active={id:randomUUID(),planMode:'self',status:'active',version:4,items:[other,item],plannedSets:4,completedSets:2,
   startedAt:'2026-12-01T10:00:00Z',finishedAt:null,before:0,after:null};
  const step=scenario==='rounded'?2.5:0;
  const reply=structuredClone(active);
  reply.version++;
  const [sibling,selected]=reply.items;
  const suggestion=nextSetLoad(item,0,active,step);
  if(scenario!=='recorded effort')assert.equal(suggestion.weight,step===0?106.05:105);
  Object.assign(selected.results[1],{weight:suggestion.weight??105,actualRpe:null});
  if(scenario==='wrong workout')reply.id=randomUUID();
  if(scenario==='same version')reply.version--;
  if(scenario==='missing result')selected.results.pop();
  if(scenario==='stale suggestion')selected.results[1].weight=95;
  if(scenario==='wrong origin')selected.results[1].weightSource='manual';
  if(scenario==='changed RPE')selected.results[0].actualRpe=9;
  if(scenario==='changed target')selected.targetRpe=7;
  if(scenario==='other manual weight')sibling.results[1].weight=105;
  if(scenario==='unexpected finish')reply.status='completed';
  const conflict=scenario==='concurrent edit';
  if(conflict)Object.assign(selected.results[1],{weight:98.125,weightSource:'manual'});
  const valid=scenario==='valid'||scenario==='rounded';
  let writes=0,confirmed=active;
  const view=mount({fetch:async(url,init)=>{
   if(url==='/api/training/bootstrap')return Response.json({
    program:{items:active.items,split:null,access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
    feed:{ownerId:'owner',active:confirmed,history:[],stats:{sets:0,week:0,total:0}},logs:[],favorites:[]});
   assert.equal(init.method,'PATCH');
   writes++;
   return Response.json({session:reply},{status:conflict?409:200});
  }},device());
  assert.equal(await view().refresh(),true);
  const saved=await view().patch({action:'nextLoad',exerciseId:'bench',occurrenceId:'slot',setIndex:0,step});
  assert.equal(writes,1);
  assert.deepEqual(view().feed.active,valid||conflict?reply:active);
  assert.equal(view().feed.history.length,0);
  assert.deepEqual(saved,valid?reply:null);
  if(!valid&&!conflict)assert.match(view().notice,/לא התקבל אישור/);
  if(scenario==='stale suggestion'){
   confirmed=structuredClone(reply);
   confirmed.items[1].results[1].weight=suggestion.weight;
   assert.equal(await view().refresh(),true);
   assert.deepEqual(view().feed.active,confirmed);
   assert.equal(writes,1);
  }
 });
}

test('two interrupted replays keep a pain report visible through undo, finish and history',async t=>{
 const extra={...training.defaultPrescription('goblet'),sets:3,reps:8,weight:12,targetRpe:null,occurrenceId:'extra'};
 const s=await server(t,8,extra),storage=device(),view=mount(s,storage);
 await view().refresh();
 const recorded=action(1,97.125);
 await view().patch(recorded);
 s.state.offline=true;
 await view().refresh();
 const first={...action(0,40),exerciseId:'goblet',occurrenceId:'extra'};
 for(const edit of [action(0,100),first,{...recorded,done:false}])await view().patch(edit);
 assert.equal(storage.records.size,3);
 s.state.offline=false;
 const interrupt=async()=>{
  const before=s.state.writes;
  const paused=mount({fetch:async(url,init)=>{
   if(init.method==='PATCH'&&s.state.writes>before)throw new TypeError('connection lost');
   return s.fetch(url,init);
  }},storage);
  await paused().refresh();
  assert.equal(s.state.writes,before+1);
  assert.equal(paused().offline,true);
  return paused;
 };
 const partial=await interrupt();
 await partial().patch({...first,setIndex:1,weight:36.125,actualRpe:7.5,targetRpe:9,painDuring:4,autoNextLoad:true,step:0});
 assert.equal(storage.records.size,3);
 const paused=await interrupt();
 const {feed,queuedSets}=paused();
 assert.equal(queuedSets.length,2);
 const projected=domain.localWorkoutView(feed.active,feed.ownerId,queuedSets);
 const exercise=projected.items.find(i=>i.occurrenceId==='extra');
 assert.equal(exercise.results[1].painDuring,4);
 assert.equal(nextSetLoad(exercise,1,projected,0).weight,null);
 const resumed=mount(s,storage);
 await resumed().refresh();
 assert.equal(storage.records.size,0);
 assert.equal(s.state.writes,5);
 assert.equal((await resumed().patch({action:'finish',after:0})).status,'completed');
 const reopened=mount(s,storage);
 await reopened().refresh();
 const {active,history}=reopened().feed;
 assert.equal(active,null);
 assert.equal(history.length,1);
 assert.equal(history[0].completedSets,3);
 assert.equal(history[0].items.find(i=>i.occurrenceId==='slot').results[1].done,false);
 const saved=history[0].items.find(i=>i.occurrenceId==='extra');
 assert.deepEqual(Array.from(saved.targetRpes),[8,9,8]);
 const row=saved.results[1];
 assert.deepEqual([row.painDuring,row.weight,row.weightSource,row.actualRpe],[4,36.125,'manual',7.5]);
 assert.equal(s.state.writes,6);
});

test('reload clears a lost RPE correction after a second device chooses the same weight manually',async t=>{
 const s=await server(t),storage=device(),render=mount(s,storage);
 await render().refresh();
 await render().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5});
 const second={...action(1,105),actualRpe:6,weightSource:'automatic'};
 await render().patch(second);
 await render().patch({...action(2,96.375),done:false,actualRpe:null});
 s.state.loseResponse=true;
 await render().patch({...second,actualRpe:9,autoNextLoad:true,step:0});
 assert.equal(storage.records.size,1);
 const committed=(await s.f.training.feed(client.userId)).active;
 assert.equal(committed.items[0].results[1].weightSource,'automatic');
 assert.equal(committed.items[0].results[1].actualRpe,9);
 await s.f.training.patch(client.userId,{...action(1,105),actualRpe:9,id:committed.id,version:committed.version});
 const writes=s.state.writes;
 const restored=mount(s,storage);
 assert.equal(await restored().refresh(),true);
 assert.equal(restored().syncIssue,false);
 assert.equal(storage.records.size,0);
 assert.equal(s.state.writes,writes);
 const current=restored().feed.active;
 assert.equal(current.completedSets,2);
 const [,edited,next]=current.items[0].results;
 assert.deepEqual([edited.actualRpe,edited.weight,edited.weightSource,next.weight,next.weightSource],[9,105,'manual',96.375,'manual']);
});

for(const variant of ['missing row','missing pain','unchanged weight','changed RPE','changed manual load','old revision','unexpected finish']){
 test('a warm-up correction waits for a consistent workout receipt: '+variant,async t=>{
  const extra={...training.defaultPrescription('goblet'),occurrenceId:'extra',warmupSets:[{weight:10,amount:6}]};
  const s=await server(t,8,extra),send=s.fetch;
  let damage=false;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!damage||init.method!=='PATCH')return response;
   const body=await response.json(),saved=body.session;
   const warm=saved.items.find(i=>i.occurrenceId==='extra').warmupResults;
   const work=saved.items.find(i=>i.occurrenceId==='slot').results;
   if(variant==='missing row')warm[0]=null;
   if(variant==='missing pain')delete warm[0].painDuring;
   if(variant==='unchanged weight')warm[0].weight=10;
   if(variant==='changed RPE')work[0].actualRpe=9;
   if(variant==='changed manual load')work[1].weight=105;
   if(variant==='old revision')saved.version--;
   if(variant==='unexpected finish')saved.status='completed';
   return Response.json(body);
  };
  const view=mount(s,device());
  assert.ok(await view().refresh());
  const warmup={action:'warmupSet',exerciseId:'goblet',occurrenceId:'extra',setIndex:0,done:true,weight:10,amount:6};
  assert.ok(await view().patch({...warmup,painDuring:2}));
  assert.ok(await view().patch({...action(0,100),actualRpe:6}));
  assert.ok(await view().patch({...action(1,96.375),done:false,actualRpe:null}));
  const previous=view().feed.active,before=s.state.writes;
  damage=true;
  assert.equal(await view().patch({...warmup,weight:12.5}),null);
  assert.deepEqual(view().feed.active,previous);
  assert.equal(view().feed.history.length,0);
  damage=false;
  assert.ok(await view().refresh());
  const active=view().feed.active,bench=active.items.find(i=>i.occurrenceId==='slot');
  const saved=active.items.find(i=>i.occurrenceId==='extra').warmupResults[0];
  assert.deepEqual([saved.weight,saved.painDuring,active.completedSets],[12.5,2,1]);
  assert.deepEqual([bench.results[0].actualRpe,bench.results[1].weight,bench.results[1].weightSource],[6,96.375,'manual']);
  assert.equal(nextSetLoad(bench,0,active,0).weight,null);
  assert.equal(s.state.writes,before+1);
 });
}

for(const variant of ['warm-up pain','actual RPE','manual weight','manual source','target RPE']){
 test('reconnect rejects different set reports at the confirmed revision: '+variant,async t=>{
  const extra={...training.defaultPrescription('goblet'),occurrenceId:'extra',warmupSets:[{weight:10,amount:6}]};
  const s=await server(t,8,extra),storage=device(),send=s.fetch;
  let damage=false;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(!damage||url!=='/api/training/bootstrap')return response;
   const body=await response.json(),items=body.feed.active.items;
   const bench=items.find(i=>i.occurrenceId==='slot');
   if(variant==='warm-up pain')delete items.find(i=>i.occurrenceId==='extra').warmupResults[0].painDuring;
   if(variant==='actual RPE')bench.results[0].actualRpe=9;
   if(variant==='manual weight')bench.results[1].weight=105;
   if(variant==='manual source')delete bench.results[1].weightSource;
   if(variant==='target RPE')bench.targetRpe=7;
   return Response.json(body);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  assert.ok(await view().patch({action:'warmupSet',exerciseId:'goblet',occurrenceId:'extra',setIndex:0,done:true,weight:10,amount:6,painDuring:2}));
  assert.ok(await view().patch({...action(0,100),actualRpe:6}));
  assert.ok(await view().patch({...action(1,96.375),done:false,actualRpe:null}));
  const previous=view().feed.active,before=s.state.writes;
  s.state.offline=true;
  await view().refresh();
  assert.ok(await view().patch({...action(0,100),actualRpe:7.5,autoNextLoad:true,step:0}));
  assert.equal(storage.records.size,1);
  s.state.offline=false;
  damage=true;
  assert.equal(await view().refresh(),false);
  assert.deepEqual(view().feed.active,previous);
  assert.deepEqual([storage.records.size,s.state.writes],[1,before]);
  damage=false;
  assert.ok(await view().refresh());
  const saved=view().feed.active,bench=saved.items.find(i=>i.occurrenceId==='slot');
  assert.deepEqual([storage.records.size,s.state.writes,saved.version],[0,before+1,previous.version+1]);
  assert.deepEqual([bench.targetRpe,bench.results[0].actualRpe,bench.results[1].weight,bench.results[1].weightSource],[8,7.5,96.375,'manual']);
  assert.equal(nextSetLoad(bench,0,saved,0).weight,null);
 });
}

test('refresh accepts another device’s manual load at a newer workout revision',async t=>{
 const s=await server(t),first=mount(s,device()),second=mount(s,device());
 assert.ok(await first().refresh());
 assert.ok(await first().patch({...action(0,100),actualRpe:6}));
 const prior=first().feed.active;
 assert.ok(await second().refresh());
 assert.ok(await second().patch({...action(1,96.375),done:false,actualRpe:null}));
 assert.ok(await first().refresh());
 const saved=first().feed.active,row=saved.items[0].results[1];
 assert.deepEqual([saved.version,row.weight,row.weightSource,s.state.writes],[prior.version+1,96.375,'manual',2]);
});

for(const variant of ['actual RPE','manual weight','pain','target RPE']){
 test('a contradictory finish at the same revision cannot retire an offline set: '+variant,async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  let history,other=null,otherWrites=0;
  s.fetch=async(url,init)=>{
   if(other&&init.method==='PATCH'){
    const payload=JSON.parse(init.body);
    assert.equal(payload.id,other.id);
    otherWrites++;
    other={...other,version:other.version+1,items:training.updateSet(other.items,payload),completedSets:1};
    return Response.json({session:other});
   }
   const response=await send(url,init);
   if(!history||url!=='/api/training/bootstrap')return response;
   const body=await response.json();
   body.feed.active=other;
   body.feed.history=[history];
   return Response.json(body);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  const base=view().feed.active;
  const report={...action(0,96.375),actualRpe:6,painDuring:2};
  const entry=domain.prepareQueuedSet(view().feed.ownerId,base,report);
  await storage.queueWorkoutSet(entry);
  // Another device finished with a different report before this tab synced.
  const closed={...base,status:'completed',after:0,version:base.version+2,completedSets:1,
   finishedAt:new Date(Date.parse(base.startedAt)+60000).toISOString(),
   items:training.updateSet(base.items,report)};
  history=structuredClone(closed);
  const bench=history.items[0],row=bench.results[0];
  if(variant==='actual RPE')row.actualRpe=9;
  if(variant==='manual weight')row.weight=100;
  if(variant==='pain')delete row.painDuring;
  if(variant==='target RPE')bench.targetRpe=7;
  assert.ok(await view().refresh());
  assert.equal(view().feed.history.length,1);
  assert.equal(view().syncIssue,true);
  assert.equal(storage.records.size,1);
  if(variant==='manual weight'){
   other={...base,id:'another-workout'};
   await storage.queueWorkoutSet(domain.prepareQueuedSet(view().feed.ownerId,other,action(0,70)));
  }
  history=closed;
  for(let retry=0;retry<2;retry++){
   assert.ok(await view().refresh());
   assert.equal(storage.records.get(entry.key)?.revision,entry.revision);
   assert.equal(view().syncIssue,true);
   assert.equal(view().feed.history.length,0);
  }
  if(other){
   assert.equal(otherWrites,1);
   assert.equal(view().feed.active.items[0].results[0].weight,70);
  }
  history={...closed,version:closed.version+1};
  assert.ok(await view().refresh());
  assert.equal(view().feed.history.length,1);
  assert.equal(view().feed.history[0].version,history.version);
  assert.equal(view().syncIssue,false);
  assert.deepEqual([storage.records.size,s.state.writes],[0,0]);
 });
}

// Simulate a browser with fetch cancellation but no static AbortSignal.timeout.
// Run deadlines explicitly so a hung body never requires a wall-clock sleep.
function mobileTimers(){
 const timers=new Map();
 return {timers,globals:{AbortController,AbortSignal:{},
  setTimeout(fn,ms){timers.set(fn,ms);return fn;},
  clearTimeout(fn){timers.delete(fn);}
 }};
}
test('mobile training without AbortSignal.timeout loads and saves a manual set',async t=>{
 const s=await server(t),storage=device(),{timers,globals}=mobileTimers();
 const view=mount(s,storage,globals);
 assert.ok(await view().refresh());
 assert.equal(view().auth,'ready');
 assert.ok(await view().patch({...action(0,96.375),actualRpe:6}));
 const row=view().feed.active.items[0].results[0];
 assert.deepEqual([row.weight,row.weightSource,row.actualRpe],[96.375,'manual',6]);
 assert.deepEqual([s.state.writes,storage.records.size,timers.size],[1,0,0]);
});

test('mobile training bounds a lost PATCH body without resending the committed set',async t=>{
 const s=await server(t),storage=device(),send=s.fetch,{timers,globals}=mobileTimers();
 globals.AbortSignal.timeout=ms=>AbortSignal.timeout(ms);
 let expired=false;
 s.fetch=async(url,init)=>{
  const response=await send(url,init);
  if(init.method==='PATCH'){
   response.json=async()=>{
    for(const [fn,ms] of timers)if(ms===15000)fn();
    expired=init.signal.aborted;
    init.signal.throwIfAborted();
    throw new Error('body was not cancelled');
   };
  }
  return response;
 };
 const view=mount(s,storage,globals);
 assert.ok(await view().refresh());
 delete globals.AbortSignal.timeout;
 await view().patch({...action(0,96.375),actualRpe:6});
 assert.equal(expired,true);
 assert.deepEqual([s.state.writes,storage.records.size,timers.size],[1,1,0]);
 assert.ok(await view().refresh());
 assert.equal(view().feed.active.items[0].results[0].weight,96.375);
 assert.deepEqual([s.state.writes,storage.records.size,timers.size],[1,0,0]);
});

for(const stage of ['direct','replay','finish','denied','late headers']){
 test('a stalled workout write response cannot block recovery after headers: '+stage,{timeout:5000},async t=>{
  const s=await server(t),storage=device(),send=s.fetch,{timers,globals}=mobileTimers();
  const view=mount({fetch:(...args)=>s.fetch(...args)},storage,globals);
  assert.ok(await view().refresh());
  const set={...action(0,96.375),actualRpe:6};
  if(stage==='finish')assert.ok(await view().patch(set));
  if(stage==='replay'){
   s.state.offline=true;
   await view().refresh();
   assert.ok(await view().patch(set));
   s.state.offline=false;
  }
  const arrived=Promise.withResolvers(),headers=Promise.withResolvers(),body=Promise.withResolvers();
  let requests=0;
  s.fetch=async(url,init)=>{
   if(init.method!=='PATCH')return send(url,init);
   requests++;
   const response=stage==='denied'?Response.json({error:'denied'},{status:403}):await send(url,init);
   const read=response.json.bind(response);
   response.json=async()=>{await body.promise;return read();};
   arrived.resolve(init.signal);
   if(stage==='late headers')await headers.promise;
   return response;
  };
  const pending=stage==='replay'?view().refresh():view().patch(stage==='finish'?{action:'finish',after:0}:set);
  const signal=await arrived.promise;
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  await tick();
  try{
   assert.equal(view().busy,true);
   const [[expire,ms]]=timers;
   assert.equal(ms,15000);
   expire();
   await tick();
   assert.equal(signal.aborted,true);
   if(stage==='late headers'){
    assert.equal(view().busy,true,'keep the write serialized until fetch settles');
    headers.resolve();
    await tick();
   }
   assert.equal(view().busy,false,'a body reader may ignore cancellation');
   await pending;
   assert.equal(requests,1);
   assert.equal(timers.size,0);
   assert.equal(storage.records.size,stage==='finish'?0:1);
   if(stage==='denied'){
    assert.equal(view().offline,false);
    assert.equal(view().syncIssue,true);
    return;
   }
   assert.equal(view().offline,true);
   if(stage==='finish')assert.equal(view().checkingFinish,true);
   assert.ok(await view().refresh());
  }finally{
   headers.resolve();
   body.resolve();
   await pending;
   await tick();
  }
  assert.equal(requests,1);
  assert.equal(storage.records.size,0);
  assert.equal(view().offline,false);
  const feed=view().feed;
  if(stage==='finish'){
   assert.equal(view().finishReview?.status,'confirmed');
   assert.equal(feed.active,null);
   assert.equal(feed.history.length,1);
  }
  const saved=stage==='finish'?feed.history[0]:feed.active;
  const row=saved.items[0].results[0];
  assert.equal(saved.completedSets,1);
  assert.deepEqual([row.weight,row.weightSource,row.actualRpe],[96.375,'manual',6]);
 });
}

test('mobile training shares one fallback deadline across split reads and cancels pending siblings on denial',async t=>{
 const s=await server(t),{timers,globals}=mobileTimers(),signals=[];
 s.fetch=async(url,init)=>{
  signals.push(init.signal);
  if(url==='/api/training/bootstrap')return Response.json({},{status:404});
  if(url==='/api/favorites')return Response.json({},{status:401});
  return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(init.signal.reason),{once:true}));
 };
 const view=mount(s,device(),globals);
 assert.equal(await view().refresh(),false);
 assert.equal(view().auth,'required');
 assert.equal(view().feed.active,null);
 assert.equal(signals.length,5);
 assert.equal(new Set(signals).size,1);
 assert.equal(signals[0].aborted,true);
 assert.equal(timers.size,0);
});

for(const stage of ['fetch','body','denied body','split owner']){
 test('a training read ignoring abort cannot block recovery: '+stage,{timeout:5000},async t=>{
  const s=await server(t),storage=device(),send=s.fetch,{timers,globals}=mobileTimers();
  let stall=false;
  const arrived=Promise.withResolvers(),release=Promise.withResolvers();
  s.fetch=async(url,init)=>{
   if(!stall||init.method!=='GET')return send(url,init);
   if(stage==='split owner'){
    if(url==='/api/training/bootstrap')return Response.json({},{status:404});
    if(url!=='/api/training')return Response.json({},{headers:{'X-DC-Training-Owner':'different-owner'}});
   }
   const response=stage==='split owner'?Response.json({ownerId:'different-owner'}):
    stage==='denied body'?Response.json({error:'denied'},{status:403}):await send(url,init);
   const hold=async()=>{arrived.resolve(init.signal);await release.promise;};
   if(stage==='fetch'||stage==='split owner')await hold();
   else{
    const read=response.json.bind(response);
    response.json=async()=>{await hold();return read();};
   }
   return response;
  };
  const view=mount(s,storage,globals);
  assert.ok(await view().refresh());
  s.state.offline=true;
  await view().patch({...action(0,96.375),actualRpe:6});
  assert.equal(storage.records.size,1);
  s.state.offline=false;
  stall=true;
  const pending=view().refresh();
  const signal=await arrived.promise;
  await new Promise(resolve=>setImmediate(resolve));
  const [[expire,ms]]=timers;
  assert.equal(ms,3500);
  expire();
  await new Promise(resolve=>setImmediate(resolve));
  try{
   assert.equal(signal.aborted,true);
   assert.equal(view().busy,false);
   assert.equal(await pending,false);
   assert.deepEqual([timers.size,s.state.writes,storage.records.size],[0,0,1]);
   if(stage==='denied body'||stage==='split owner'){
    assert.equal(view().feed.active,null);
    assert.equal(view().auth,stage==='denied body'?'error':'required');
   }else assert.equal(view().offline,true);
   stall=false;
   assert.ok(await view().refresh());
  }finally{release.resolve();await pending;}
  await new Promise(resolve=>setImmediate(resolve));
  const row=view().feed.active.items[0].results[0];
  assert.deepEqual([row.weight,row.weightSource,row.actualRpe],[96.375,'manual',6]);
  assert.deepEqual([s.state.writes,storage.records.size,timers.size],[1,0,0]);
 });
}

for(const path of ['/api/program','/api/training','/api/training/bootstrap']){
 for(const changed of [true,false])test('owner header survives body loss on '+path+' changed='+changed,async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  let owner;
  s.fetch=async(url,init)=>{
   if(!owner||init.method!=='GET')return send(url,init);
   if(url===path){
    const reply=privateTrainingJson(owner,{});
    reply.json=async()=>{throw new TypeError('connection lost after headers');};
    return reply;
   }
   if(url==='/api/training/bootstrap')return Response.json({},{status:404});
   throw new TypeError('offline');
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  s.state.offline=true;
  await view().patch({...action(0,96.375),actualRpe:6});
  s.state.offline=false;
  owner=changed?'another owner':view().feed.ownerId;
  assert.equal(await view().refresh(),false);
  assert.equal(view().auth,changed?'required':'ready');
  if(changed){
   assert.equal(view().feed.active,null);
   assert.equal(view().plan.length+view().legacy.length+view().favorites.length+view().queuedSets.length,0);
  }else{
   assert.equal(view().offline,true);
   assert.ok(view().feed.active);
   assert.equal(view().queuedSets[0].desired.weight,96.375);
  }
  assert.deepEqual([s.state.writes,storage.records.size],[0,1]);
  owner=undefined;
  assert.ok(await view().refresh());
  const row=view().feed.active.items[0].results[0];
  assert.deepEqual([row.weight,row.weightSource,row.actualRpe],[96.375,'manual',6]);
  assert.deepEqual([s.state.writes,storage.records.size],[1,0]);
 });
}

for(const splitRead of [true,false])test('a complete account switch requires matching feed and header, split='+splitRead,async t=>{
 const s=await server(t),storage=device(),send=s.fetch;
 let mode='initial';
 s.fetch=async(url,init)=>{
  if(mode==='initial'||init.method!=='GET')return send(url,init);
  if(splitRead&&url==='/api/training/bootstrap')return Response.json({},{status:405});
  const data=await (await send('/api/training/bootstrap',init)).json();
  const next='new owner א';
  if(mode==='switch')data.feed={...data.feed,ownerId:next,active:null,history:[]};
  const isFeed=url==='/api/training'||url==='/api/training/bootstrap';
  const marker=isFeed?next:data.feed.ownerId;
  const value=({'/api/program':data.program,'/api/training':data.feed,'/api/favorites':{favorites:[]},'/api/logs':{logs:[]}})[url]??data;
  return Response.json(value,{headers:{'X-DC-Training-Owner':encodeURIComponent(marker)}});
 };
 const view=mount(s,storage);
 assert.ok(await view().refresh());
 mode='mismatch';
 assert.equal(await view().refresh(),false);
 assert.equal(view().auth,'required');
 assert.equal(view().feed.active,null);
 mode='initial';
 assert.ok(await view().refresh());
 mode='switch';
 assert.ok(await view().refresh());
 assert.equal(view().feed.ownerId,'new owner א');
 assert.equal(view().feed.active,null);
 assert.equal(s.state.writes,0);
});

function installWorkoutLocks(t,mock){
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:mock});
 t.after(()=>Object.defineProperty(globalThis,'navigator',descriptor));
}

for(const variant of ['getter','throw','reject']){
 for(const manual of [true,false])test('restricted Web Locks preserve offline RPE correction '+variant+' manual='+manual,async t=>{
  const s=await server(t),storage=device();
  const denied=()=>{throw new DOMException('Locks unavailable','SecurityError');};
  const mock=variant==='getter'?{get locks(){return denied();}}:
   {locks:{request:variant==='throw'?denied:async()=>denied()}};
  const editor=mount(s,storage,{navigator:mock});
  assert.ok(await editor().refresh());
  const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
  assert.ok(await editor().patch(first));
  assert.equal(editor().feed.active.items[0].results[1].weight,105);
  if(manual)assert.ok(await editor().patch({...action(1,96.375),actualRpe:null,done:false}));
  const writes=s.state.writes;
  installWorkoutLocks(t,mock);
  s.state.offline=true;
  await editor().refresh();
  const item=editor().feed.active.items[0],base={...item.results[0],targetRpe:8};
  assert.ok(await editor().rememberSetDraft(item,0,{...base,actualRpe:9},base));
  assert.ok(await editor().patch({...first,actualRpe:9}));
  assert.deepEqual([storage.records.size,s.state.writes],[1,writes]);
  s.state.offline=false;
  const reopened=mount(s,storage,{navigator:mock});
  assert.ok(await reopened().refresh());
  const [saved,next]=reopened().feed.active.items[0].results;
  assert.deepEqual([saved.actualRpe,next.weight,next.weightSource],[9,manual?96.375:97.5,manual?'manual':'automatic']);
  assert.deepEqual([storage.records.size,s.state.writes,reopened().syncIssue],[0,writes+1,false]);
  assert.ok(await reopened().refresh());
  assert.equal(s.state.writes,writes+1);
 });
}

test('denied workout lock still checks for a manual set queued during closure',async t=>{
 const s=await server(t),storage=device();
 let pending;
 storage.loadWorkoutDrafts=async()=>{
  if(pending){await storage.queueWorkoutSet(pending);pending=null;}
  return [];
 };
 const mock={locks:{async request(){throw new DOMException('Unavailable','SecurityError');}}};
 installWorkoutLocks(t,mock);
 const view=mount(s,storage,{navigator:mock});
 assert.ok(await view().refresh());
 pending=domain.prepareQueuedSet(view().feed.ownerId,view().feed.active,action(0,96.375));
 assert.equal(await view().patch({action:'cancel'}),null);
 assert.deepEqual([view().queuedSets.length,storage.records.size,s.state.writes],[1,1,0]);
 assert.ok(await view().refresh());
 assert.equal(view().feed.active.items[0].results[0].weight,96.375);
 assert.deepEqual([storage.records.size,s.state.writes],[0,1]);
});

for(const mode of ['busy','work failed','lock aborted'])test('workout lock does not repeat a callback or bypass contention: '+mode,async t=>{
 const denied=new DOMException('Unavailable',mode==='lock aborted'?'AbortError':'SecurityError');
 let calls=0,busy=0;
 installWorkoutLocks(t,{locks:{async request(name,options,run){
  if(mode==='lock aborted')throw denied;
  return run(mode==='busy'?null:{name});
 }}});
 const work=async()=>{calls++;throw denied;};
 const attempt=domain.withWorkoutWriteLock('synthetic',work,()=>{busy++;return null;});
 if(mode==='busy')assert.equal(await attempt,null);
 else await assert.rejects(attempt,error=>error===denied);
 assert.deepEqual([calls,busy],[mode==='work failed'?1:0,mode==='busy'?1:0]);
});

test('a lock holder sees a manual next set added during offline RPE replay',async t=>{
 const s=await server(t),storage=device(),send=s.fetch,updates=[];
 s.fetch=async(url,init)=>{
  if(init.method==='PATCH')updates.push(JSON.parse(init.body).autoNextLoad);
  return send(url,init);
 };
 const view=mount(s,storage,{navigator});
 assert.ok(await view().refresh());
 const report={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
 const base=await view().patch(report);
 const manual=domain.prepareQueuedSet(view().feed.ownerId,base,action(1,96.375));
 s.state.offline=true;
 await view().refresh();
 assert.ok(await view().patch({...report,actualRpe:9}));
 s.state.offline=false;
 // A second context without lock access writes directly to the shared queue.
 let added=false;
 storage.loadWorkoutDrafts=async()=>{
  if(!added)added=await storage.queueWorkoutSet(manual);
  return [];
 };
 const retry=mount(s,storage,{navigator});
 assert.ok(await retry().refresh());
 assert.equal(added,true);
 assert.deepEqual(updates,[true,false]);
 assert.equal(retry().queuedSets[0].revision,manual.revision);
 assert.ok(await retry().refresh());
 const [saved,next]=retry().feed.active.items[0].results;
 assert.deepEqual([saved.actualRpe,next.weight,next.weightSource],[9,96.375,'manual']);
 assert.deepEqual([storage.records.size,s.state.writes],[0,3]);
});

const cancellationChanges={
 'missing end':s=>{s.finishedAt=null;},
 'invalid end':s=>{s.finishedAt='invalid';},
 'earlier end':s=>{s.finishedAt='2026-01-01T08:00:00Z';},
 'different start':s=>{s.startedAt='2026-01-01T09:00:00Z';},
 'different baseline':s=>{s.before=5;},
 'unexpected final score':s=>{s.after=2;},
 'incorrect plan count':s=>{s.plannedSets++;},
 'incorrect completed count':s=>{s.completedSets++;},
 'retrospective':s=>{s.retrospective={};},
 'different effort':s=>{s.items[0].results[0].actualRpe=9;},
 'different manual load':s=>{s.items[0].results[1].weight=110;},
 'later revision':s=>{s.version++;s.items[0].results[0].actualRpe=9;},
 'unchanged':()=>{}
};
for(const route of ['cancel','conflict','start retry'])for(const [variant,change] of Object.entries(cancellationChanges)){
 test('workout cancellation receipt via '+route+': '+variant,async()=>{
  const item={...training.defaultPrescription('bench'),occurrenceId:'slot',sets:2,reps:8,targetRpe:8,
   results:[{done:true,weight:100,amount:8,weightSource:'manual',actualRpe:6},{done:false,weight:96.375,amount:8,weightSource:'manual',actualRpe:null}]};
  const active={id:'synthetic',planMode:'self',status:'active',version:4,items:[item],plannedSets:2,completedSets:1,
   startedAt:'2026-01-01T10:00:00Z',finishedAt:null,before:0,after:null};
  const cancelled={...structuredClone(active),status:'cancelled',version:5,finishedAt:'2026-01-01T10:30:00Z'};
  change(cancelled);
  const storage=device();
  let stored=[],writes=0,reads=0;
  storage.rememberWorkoutDraft=async d=>{stored=[d];return true;};
  storage.loadWorkoutDrafts=async()=>stored;
  storage.acknowledgeWorkoutDraft=async()=>{stored=[];return true;};
  const view=mount({fetch:async(url,init)=>{
   if(url==='/api/training/bootstrap'){
    reads++;
    return Response.json({program:{items:[item],access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
     feed:{ownerId:'owner',active,history:[]},logs:[],favorites:[]});
   }
   writes++;
   return Response.json({session:cancelled},{status:route==='conflict'?409:200});
  }},storage);
  assert.ok(await view().refresh());
  if(route==='cancel'){
   assert.ok(await view().rememberSetDraft(item,1,action(1,98.125),{...item.results[1],targetRpe:8}));
   assert.equal(await view().patch({action:'cancel'}),null);
   assert.equal(view().finishDrafts.length,1);
  }
  const result=route==='start retry'?await view().start(active.id,0):
   await view().patch({action:'cancel'},undefined,undefined,view().finishDrafts);
  const valid=variant==='unchanged'||variant==='later revision';
  assert.deepEqual(view().feed.active,valid?null:active);
  assert.deepEqual(result,valid&&route!=='conflict'?cancelled:null);
  assert.equal(stored.length,route==='cancel'&&!valid?1:0);
  if(!valid){
   // A spurious tombstone would also reject the next valid bootstrap.
   assert.ok(await view().refresh());
   assert.equal(reads,2);
   if(route==='cancel')assert.equal(view().recoverSetDraft(item,1)?.revision,stored[0].revision);
  }
  assert.equal(view().feed.history.length,0);
  assert.equal(writes,1);
 });
}

for(const variant of ['invalid end','incorrect plan count','unchanged']){
 test('start retry without an active workout checks cancellation: '+variant,async()=>{
  const item={...training.defaultPrescription('bench'),occurrenceId:'slot',sets:1,
   results:[{done:false,weight:100,amount:8}]};
  const cancelled={id:'synthetic',planMode:'self',status:'cancelled',version:2,items:[item],plannedSets:1,completedSets:0,
   startedAt:'2026-01-01T10:00:00Z',finishedAt:'2026-01-01T10:01:00Z',before:0,after:null};
  cancellationChanges[variant](cancelled);
  const view=mount({fetch:async url=>url==='/api/training/bootstrap'?Response.json({
   program:{items:[item],access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
   feed:{ownerId:'owner',active:null,history:[]},logs:[],favorites:[]
  }):Response.json({session:cancelled})},device());
  assert.ok(await view().refresh());
  assert.deepEqual(await view().start(cancelled.id,0),variant==='unchanged'?cancelled:null);
  assert.equal(view().feed.history.length,0);
 });
}

for(const state of ['history','unseen']){
 const changes={
  'different RPE':s=>{s.items[0].results[0].actualRpe=9;},
  'lost manual choice':s=>{s.items[0].results[0].weightSource='automatic';},
  'changed start':s=>{s.startedAt='2026-12-01T10:01:00Z';s.version++;},
  'different summary':s=>{s.after=4;s.version++;},
  'cancelled instead':s=>{s.status='cancelled';s.after=null;s.version++;},
  'lost followup':s=>{delete s.followup;},
  'invalid end':s=>{s.finishedAt='invalid';},
  'no score':s=>{s.after=null;},
  'empty finish':s=>{s.items[0].results[0].done=false;s.completedSets=0;},
  'wrong plan count':s=>{s.plannedSets++;},
  'new correction':s=>{s.items[0].results[0].actualRpe=7.5;s.version++;},
  'exact retry':()=>{}
 };
 const variants=state==='unseen'?['invalid end','no score','empty finish','wrong plan count','exact retry']:
  ['different RPE','lost manual choice','changed start','wrong plan count','new correction','exact retry',
   'different summary','cancelled instead','lost followup'];
 for(const variant of variants)test('verified start retry · '+state+' · '+variant,async()=>{
  const id=randomUUID();
  const item={...training.defaultPrescription('bench'),occurrenceId:'slot',sets:1,reps:8,targetRpe:8,
   results:[{done:true,weight:96.375,amount:8,weightSource:'manual',actualRpe:6}]};
  const active={id,planMode:'self',status:'active',version:3,items:[item],plannedSets:1,completedSets:1,
   startedAt:'2026-12-01T10:00:00Z',finishedAt:null,before:0,after:null};
  const finished={...active,version:5,status:'completed',after:0,finishedAt:'2026-12-01T10:30:00Z',
   followup:{day:'2026-12-02',pain:1,recordedAt:'2026-12-02T10:00:00Z'}};
  const reply=structuredClone(finished);
  changes[variant](reply);
  const feed={ownerId:'owner',active:null,history:[],stats:{sets:0,week:0,total:0}};
  let writes=0;
  const view=mount({fetch:async(url,init)=>{
   if(url==='/api/training/bootstrap')return Response.json({
    program:{items:[item],access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
    feed,logs:[],favorites:[]});
   assert.equal(init.method,'POST');
   writes++;
   return Response.json({session:reply});
  }},device());
  assert.ok(await view().refresh());
  const retry=view().start;
  if(state==='history'){feed.history=[finished];feed.stats={sets:1,week:1,total:1};}
  if(state!=='unseen')assert.ok(await view().refresh());
  const valid=variant==='exact retry'||variant==='new correction';
  assert.deepEqual(await retry(id,0),valid?reply:null);
  assert.deepEqual(view().feed.active,null);
  assert.deepEqual([...view().feed.history],valid?[reply]:feed.history);
  assert.deepEqual({...view().feed.stats},valid&&state==='unseen'?{sets:1,week:1,total:1}:feed.stats);
  if(!valid)assert.ok(view().startError);
  assert.equal(writes,1);
  if(variant==='new correction'){
   // An immediate repeat must compare with the accepted POST, even before another GET.
   reply.items[0].results[0].actualRpe=6;
   assert.equal(await retry(id,0),null);
   assert.equal(view().feed.history[0].items[0].results[0].actualRpe,7.5);
  }
 });
}

for(const path of ['direct','replay','history']){
 const variants=path==='history'?['conflict','removed','unchanged']:['new correction','conflict','removed','unchanged','read failure'];
 for(const variant of variants)test('queue replacement during acknowledgement · '+path+' · '+variant,async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  const remove=storage.acknowledgeQueuedSet,read=storage.queuedWorkoutSets;
  let latest,base,owner,first,replacement,unavailable=false,reads=0,closed;
  s.fetch=async(url,init)=>{
   const response=await send(url,init);
   if(init.method==='PATCH')latest=(await response.clone().json()).session;
   if(closed&&url==='/api/training/bootstrap'){
    const data=await response.json();
    data.feed.active=null;
    data.feed.history=[closed];
    return Response.json(data);
   }
   return response;
  };
  storage.queuedWorkoutSets=async(...args)=>{
   if(first)reads++;
   if(unavailable)throw Error('interrupted device read');
   return read(...args);
  };
  storage.acknowledgeQueuedSet=async entry=>{
   if(first)return remove(entry);
   first=entry;
   // A second tab sees the successful save and retires the same device
   // revision before the first tab's delayed acknowledgement runs.
   assert.ok(await remove(entry));
   if(variant!=='unchanged'){
    replacement=domain.prepareQueuedSet(owner,variant==='conflict'||path==='history'?base:latest,
     {...action(0,93.125),actualRpe:9});
    assert.ok(await storage.queueWorkoutSet(replacement));
    if(variant==='read failure')unavailable=true;
   }
   const result=await remove(entry);
   if(variant==='removed')assert.ok(await remove(replacement));
   return result;
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  ({active:base,ownerId:owner}=view().feed);
  const report={...action(0,96.375),actualRpe:6};
  if(path==='direct')assert.ok(await view().patch(report));
  else{
   assert.ok(await storage.queueWorkoutSet(domain.prepareQueuedSet(owner,base,report)));
   if(path==='history'){
    closed={...base,status:'completed',after:0,version:base.version+2,completedSets:1,
     items:training.updateSet(base.items,report),finishedAt:new Date(Date.parse(base.startedAt)+60000).toISOString()};
   }
   assert.ok(await view().refresh());
  }
  assert.ok(first);
  if(variant!=='unchanged')assert.ok(replacement);
  const count=path==='history'?0:1;
  assert.equal(s.state.writes,count);
  assert.equal((view().feed.active??view().feed.history[0]).items[0].results[0].actualRpe,6);
  if(variant==='unchanged'&&path!=='replay')assert.equal(reads,0);
  if(unavailable){
   assert.equal(view().storageRetry,true);
   assert.equal(view().syncIssue,true);
   unavailable=false;
  }else{
   assert.deepEqual(Array.from(view().queuedSets,q=>q.revision),Array.from(storage.records.values(),q=>q.revision));
   assert.equal(view().syncIssue,variant==='conflict');
  }
  assert.ok(await view().refresh());
  if(variant==='conflict'){
   assert.equal(view().queuedSets[0].revision,replacement.revision);
   assert.equal(view().queuedSets[0].desired.weight,93.125);
   assert.equal(view().syncIssue,true);
   assert.equal(s.state.writes,count);
   return;
  }
  const corrected=variant==='new correction'||variant==='read failure';
  assert.equal(view().queuedSets.length,0);
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,count+Number(corrected));
  const saved=(view().feed.active??view().feed.history[0]).items[0].results[0];
  assert.deepEqual([saved.weight,saved.actualRpe,saved.weightSource],corrected?[93.125,9,'manual']:[96.375,6,'manual']);
 });
}

for(const [second,third] of [[8,8],[8,7.5],[null,8]]){
 test('first offline target after interrupted cleanup survives a lost reply · '+second+' / '+third,async t=>{
  const s=await server(t,null,undefined,4),storage=device(),remove=storage.acknowledgeQueuedSet;
  storage.acknowledgeQueuedSet=async()=>{throw Error('interrupted local cleanup');};
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  assert.ok(await view().patch({...action(0,100),targetRpe:null,actualRpe:8}));
  assert.equal(storage.records.size,1);
  s.state.offline=true;
  await view().refresh();
  assert.ok(await view().patch({...action(1,100),targetRpe:second,actualRpe:8}));
  assert.ok(await view().patch({...action(2,100),targetRpe:third,actualRpe:9,autoNextLoad:true,step:0}));
  assert.equal(storage.records.size,3);
  storage.acknowledgeQueuedSet=remove;
  s.state.offline=false;
  s.state.loseResponse=true;
  await mount(s,storage)().refresh();
  assert.equal(storage.records.size,2);
  const resumed=mount(s,storage);
  assert.ok(await resumed().refresh());
  const saved=resumed().feed.active,exercise=saved.items[0];
  assert.deepEqual([storage.records.size,s.state.writes,saved.completedSets],[0,3,3]);
  assert.deepEqual(exercise.results.map((_,i)=>training.targetRpeForSet(exercise,i)),[null,second,third,8]);
  assert.deepEqual(exercise.results.map(r=>r.actualRpe??null),[8,8,9,null]);
  assert.deepEqual([exercise.results[3].weight,exercise.results[3].weightSource],[97.5,'automatic']);
 });
}

for(const variant of ['lost bench','lost goblet','uninterrupted','manual','pain','same target']){
 test('alternating exercises after interrupted cleanup and first target · '+variant,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:1,reps:8,weight:12,targetRpe:7,occurrenceId:'extra'};
  const s=await server(t,null,extra,4),storage=device(),remove=storage.acknowledgeQueuedSet;
  storage.acknowledgeQueuedSet=async q=>{
   if(q.setIndex===0)throw Error('interrupted local cleanup');
   return remove(q);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  const target=variant==='same target'?8:7.5;
  const manual=variant==='manual';
  if(manual)assert.ok(await view().patch({...action(3,93.125),targetRpe:null,done:false,actualRpe:null}));
  assert.ok(await view().patch({...action(0,100),targetRpe:null,actualRpe:8}));
  assert.equal(storage.records.size,1);
  s.state.offline=true;
  await view().refresh();
  assert.ok(await view().patch({...action(1,100),targetRpe:8,actualRpe:8}));
  assert.ok(await view().patch({...action(0,12),exerciseId:'goblet',occurrenceId:'extra',targetRpe:7,painDuring:variant==='pain'?3:0}));
  assert.ok(await view().patch({...action(2,100),targetRpe:target,actualRpe:9,autoNextLoad:true,step:0}));
  assert.equal(storage.records.size,4);
  storage.acknowledgeQueuedSet=remove;
  s.state.offline=false;
  const send=s.fetch;
  let lost=false;
  s.fetch=async(url,init)=>{
   if(!lost&&variant!=='uninterrupted'&&init.method==='PATCH'&&
      JSON.parse(init.body).exerciseId===(variant==='lost bench'?'bench':'goblet')){
    s.state.loseResponse=true;
    lost=true;
   }
   return send(url,init);
  };
  if(variant!=='uninterrupted'){
   await mount(s,storage)().refresh();
   assert.ok(lost);
   assert.equal(storage.records.size,variant==='lost bench'?3:2);
  }
  const resumed=mount(s,storage);
  assert.ok(await resumed().refresh());
  const saved=resumed().feed.active,bench=saved.items.find(i=>i.occurrenceId==='slot');
  assert.deepEqual([storage.records.size,s.state.writes,saved.completedSets],[0,manual?5:4,4]);
  assert.deepEqual(bench.results.map((_,i)=>training.targetRpeForSet(bench,i)),[null,8,target,8]);
  assert.deepEqual(bench.results.map(r=>r.actualRpe??null),[8,8,9,null]);
  assert.equal(saved.items.find(i=>i.occurrenceId==='extra').results[0].painDuring,variant==='pain'?3:0);
  const next=bench.results[3];
  if(variant==='pain')assert.equal(next.weight,20);
  else assert.deepEqual([next.weight,next.weightSource],manual?[93.125,'manual']:[97.5,'automatic']);
 });
}

for(const variant of ['continuous','lost first reply','manual','pain']){
 test('replay after correcting effort then switching exercises · '+variant,async t=>{
  const extra={...training.defaultPrescription('goblet'),sets:1,reps:8,weight:12,targetRpe:7,occurrenceId:'extra'};
  const s=await server(t,8,extra),storage=device(),view=mount(s,storage);
  assert.ok(await view().refresh());
  const first=action(0,100),second={...action(1,100),actualRpe:6,autoNextLoad:true,step:0};
  assert.ok(await view().patch(first));
  assert.ok(await view().patch(second));
  const manual=variant==='manual';
  if(manual)assert.ok(await view().patch({...action(2,96.375),done:false,actualRpe:null}));
  const before=s.state.writes;
  s.state.offline=true;
  await view().refresh();
  assert.ok(await view().patch({...first,actualRpe:8}));
  assert.ok(await view().patch({...second,actualRpe:9}));
  assert.ok(await view().patch({...action(0,12),exerciseId:'goblet',occurrenceId:'extra',targetRpe:7,painDuring:variant==='pain'?3:0}));
  assert.equal(storage.records.size,3);
  s.state.offline=false;
  if(variant!=='continuous'){
   s.state.loseResponse=true;
   await mount(s,storage)().refresh();
   assert.equal(s.state.writes-before,1);
   assert.equal(storage.records.size,3);
  }
  const reopened=mount(s,storage);
  assert.ok(await reopened().refresh());
  const active=reopened().feed.active,bench=active.items.find(i=>i.occurrenceId==='slot');
  assert.deepEqual([s.state.writes-before,storage.records.size,active.completedSets],[3,0,3]);
  assert.deepEqual([bench.targetRpe,bench.results[0].actualRpe,bench.results[1].actualRpe],[8,8,9]);
  const next=bench.results[2];
  assert.deepEqual([next.weight,next.weightSource],manual?[96.375,'manual']:[variant==='pain'?105:97.5,'automatic']);
  assert.equal(active.items.find(i=>i.occurrenceId==='extra').results[0].painDuring,variant==='pain'?3:0);
 });
}

for(const order of ['before','after'])for(const variant of ['reconnect','lost reply','manual','pain']){
 test('replay skips unchanged report '+order+' effort correction · '+variant,async t=>{
  const s=await server(t),storage=device(),view=mount(s,storage);
  assert.ok(await view().refresh());
  const first={...action(0,100),painDuring:variant==='pain'?3:0};
  const second={...action(1,100),actualRpe:6,autoNextLoad:true,step:0};
  assert.ok(await view().patch(first));
  assert.ok(await view().patch(second));
  if(variant==='manual')assert.ok(await view().patch({...action(2,96.375),done:false,actualRpe:null}));
  const before=s.state.writes;
  s.state.offline=true;
  await view().refresh();
  const correction={...second,actualRpe:9};
  for(const entry of order==='before'?[first,correction]:[correction,first])assert.ok(await view().patch(entry));
  assert.equal(storage.records.size,2);
  s.state.offline=false;
  if(variant==='lost reply'){
   s.state.loseResponse=true;
   await mount(s,storage)().refresh();
   assert.equal(storage.records.size,1);
  }
  const resumed=mount(s,storage);
  assert.ok(await resumed().refresh());
  const active=resumed().feed.active,bench=active.items[0],next=bench.results[2];
  assert.deepEqual([s.state.writes-before,storage.records.size,active.completedSets],[1,0,2]);
  assert.deepEqual([bench.targetRpe,bench.results[1].actualRpe],[8,9]);
  if(variant==='pain')assert.equal(next.weight,20);
  else assert.deepEqual([next.weight,next.weightSource],variant==='manual'?[96.375,'manual']:[97.5,'automatic']);
 });
}

for(const variant of ['reconnect','lost reply','manual','changed receipt','failed cleanup']){
 test('an unchanged set after an offline correction with an older receipt · '+variant,async t=>{
  const s=await server(t,8,undefined,4),storage=device(),remove=storage.acknowledgeQueuedSet;
  let retain=false;
  storage.acknowledgeQueuedSet=async q=>{
   if(retain)throw Error('interrupted local cleanup');
   if(variant==='failed cleanup'&&q.setIndex===0&&q.desired.actualRpe===7.5)return false;
   return remove(q);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  const repeat=action(1,100),easy={...action(2,100),actualRpe:6,autoNextLoad:true,step:0};
  for(const entry of [action(0,100),repeat,easy])assert.ok(await view().patch(entry));
  assert.equal(view().feed.active.items[0].results[3].weight,105);
  if(variant==='manual')assert.ok(await view().patch({...action(3,96.375),done:false,actualRpe:null}));
  retain=true;
  assert.ok(await view().patch({...action(0,100),actualRpe:7.5}));
  assert.equal(storage.records.size,1);
  const before=s.state.writes;
  s.state.offline=true;
  await view().refresh();
  assert.ok(await view().patch({...easy,actualRpe:9}));
  assert.ok(await view().patch(repeat));
  const entries=[...storage.records.values()];
  assert.equal(entries.length,3);
  const [receipt,edit]=entries;
  if(variant==='changed receipt')receipt.desired.actualRpe=8;
  const preview=domain.queuedLoadStep(client.userId,view().feed.active,entries,edit);
  retain=false;
  s.state.offline=false;
  if(variant==='lost reply'){
   s.state.loseResponse=true;
   await mount(s,storage)().refresh();
   assert.deepEqual([...storage.records.keys()],[edit.key]);
  }
  const resumed=mount(s,storage);
  await resumed().refresh();
  const active=resumed().feed.active,bench=active.items[0],next=bench.results[3];
  assert.deepEqual([s.state.writes-before,active.completedSets],[1,3]);
  assert.deepEqual([bench.targetRpe,...bench.results.slice(0,3).map(row=>row.actualRpe)],[8,7.5,7,9]);
  const held=variant==='failed cleanup'||variant==='changed receipt';
  assert.deepEqual([...storage.records.keys()],held?[receipt.key]:[]);
  assert.deepEqual([next.weight,next.weightSource],variant==='manual'?[96.375,'manual']:[held?105:97.5,'automatic']);
  assert.equal(preview,variant==='manual'||variant==='changed receipt'?null:0);
  if(held)return;
  assert.ok(await resumed().patch({...action(3,next.weight),weightSource:next.weightSource,actualRpe:8}));
  assert.equal((await resumed().patch({action:'finish',after:0})).status,'completed');
  const reopened=mount(s,storage);
  assert.ok(await reopened().refresh());
  const feed=reopened().feed;
  assert.equal(feed.active,null);
  assert.equal(feed.history.length,1);
  const completed=feed.history[0],rows=completed.items[0].results;
  assert.deepEqual([completed.id,completed.completedSets,rows[2].actualRpe],[active.id,4,9]);
  assert.deepEqual([rows[3].weight,rows[3].weightSource,rows[3].actualRpe],[next.weight,next.weightSource,8]);
  assert.equal(s.state.writes-before,3);
 });
}

for(const split of [false,true])for(const missing of ['access','canStart','string flag','items','favorites','account switch']){
 test('incomplete training read cannot release paused offline edits: '+missing+' split='+split,async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  let mode='initial';
  s.fetch=async(url,init)=>{
   if(mode==='initial'||init.method!=='GET')return send(url,init);
   if(split&&url==='/api/training/bootstrap')return Response.json({},{status:404});
   const data=await (await send('/api/training/bootstrap',init)).json();
   const {program,feed}=data;
   if(mode==='paused')program.access.canStart=false;
   else if(missing==='access')delete program.access;
   else if(missing==='canStart')delete program.access.canStart;
   else if(missing==='string flag')program.access.canStart='false';
   else if(missing==='items')delete program.items;
   else if(missing==='favorites')data.favorites={};
   else {feed.ownerId='another synthetic owner';feed.active=null;delete program.access;}
   const parts={'/api/program':program,'/api/training':feed,'/api/logs':{logs:data.logs},'/api/favorites':{favorites:data.favorites}};
   return privateTrainingJson(feed.ownerId,split?parts[url]:data);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  s.state.offline=true;
  await view().refresh();
  assert.ok(await view().patch({...action(0,96.375),actualRpe:6}));
  const pending=[...storage.records.values()];
  assert.equal(pending.length,1);
  s.state.offline=false;
  mode='paused';
  assert.ok(await view().refresh());
  assert.equal(view().workoutAccessPaused,true);
  mode='incomplete';
  const ok=await view().refresh();
  assert.equal(s.state.writes,0);
  assert.deepEqual([...storage.records.values()],pending);
  assert.equal(ok,false);
  if(missing==='account switch'){
   assert.equal(view().feed.active,null);
   assert.equal(view().queuedSets.length,0);
  }else{
   assert.equal(view().workoutAccessPaused,true);
   assert.equal(await view().patch(action(1,60)),null);
  }
  mode='initial';
  assert.ok(await view().refresh());
  assert.deepEqual([s.state.writes,storage.records.size],[1,0]);
  const row=view().feed.active.items[0].results[0];
  assert.deepEqual([row.weight,row.weightSource,row.actualRpe],[96.375,'manual',6]);
 });
}

for(const denial of ['abort','busy'])for(const previous of ['none','stored','pending','interrupted','other tab']){
 test('reconnect after a failed manual load lock: '+denial+' after '+previous,{timeout:5000},async t=>{
  const s=await server(t),storage=device(),started=Promise.withResolvers(),release=Promise.withResolvers();
  let stored,deny=false;
  const mock={locks:{async request(name,options,run){
   if(deny&&name.startsWith('dc-workout-drafts:')&&options.mode==='shared'){
    if(denial==='abort')throw new DOMException('Lock request interrupted','AbortError');
    return run(null);
   }
   return run({name});
  }}};
  installWorkoutLocks(t,mock);
  storage.loadWorkoutDrafts=async()=>stored?[structuredClone(stored)]:[];
  storage.rememberWorkoutDraft=async(record,expected)=>{
   if(record.fields.weight===96){
    started.resolve();
    await release.promise;
    if(previous==='interrupted')throw new DOMException('Device write interrupted','AbortError');
   }
   if(stored&&stored.revision!==expected)return false;
   stored=structuredClone(record);
   return true;
  };
  storage.acknowledgeWorkoutDraft=async(key,revision)=>{
   if(stored&&stored.revision!==revision)return false;
   stored=undefined;
   return true;
  };
  const view=mount(s,storage,{navigator:mock});
  assert.ok(await view().refresh());
  assert.ok(await view().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5}));
  const item=view().feed.active.items[0],base={...item.results[1],targetRpe:8};
  assert.equal(base.weight,105);
  s.state.offline=true;
  await view().refresh();
  const edit=weight=>view().rememberSetDraft(item,1,{...base,weight,weightSource:'manual',actualRpe:7.5},base);
  if(previous!=='none')assert.ok(await edit(97));
  const pending=['pending','interrupted'].includes(previous)?edit(96):null;
  if(pending)await started.promise;
  deny=true;
  const last=edit(96.375);
  await new Promise(resolve=>setImmediate(resolve));
  release.resolve();
  if(pending)assert.equal(await pending,previous==='pending');
  assert.equal(await last,false);
  deny=false;
  const foreign=previous==='other tab';
  if(foreign)stored={...stored,revision:randomUUID(),fields:{...stored.fields,weight:88}};
  s.state.offline=false;
  assert.ok(await view().refresh());
  const recovered=view().recoverSetDraft(item,1);
  assert.equal(recovered?.fields.weight,foreign?88:96.375);
  assert.equal(view().isDraftUnstored(recovered),!foreign);
  assert.equal(stored?.fields.weight,foreign?88:previous==='none'?undefined:previous==='pending'?96:97);
  assert.deepEqual([s.state.writes,storage.records.size],[1,0]);
  if(foreign)return;
  assert.ok(await view().patch({...action(1,96.375),actualRpe:7.5}));
  const saved=view().feed.active.items[0].results[1];
  assert.deepEqual([saved.weight,saved.weightSource,saved.actualRpe],[96.375,'manual',7.5]);
  assert.deepEqual([s.state.writes,storage.records.size,stored],[2,0,undefined]);
 });
}

for(const actionType of ['save','replay','discard','draft','finish'])for(const late of ['grant','denial']){
 test('delayed workout lock does not repeat '+actionType+' after late '+late,{timeout:5000},async t=>{
  const s=await server(t),storage=device(),waiting=Promise.withResolvers();
  let deferReplay=false,stall=false,complete,stored;
  const mock={locks:{request(name,options,run){
   const target=actionType==='finish'||actionType==='draft'?'dc-workout-drafts:':'dc-workout:';
   if(deferReplay)return run(null);
   if(!stall||!name.startsWith(target))return run({name});
   stall=false;
   return new Promise((resolve,reject)=>{
    complete=()=>late==='grant'?resolve(run({name})):reject(new DOMException('Unavailable','SecurityError'));
    waiting.resolve();
   });
  }}};
  installWorkoutLocks(t,mock);
  storage.loadWorkoutDrafts=async()=>stored?[stored]:[];
  storage.rememberWorkoutDraft=async record=>{stored=record;return true;};
  const view=mount(s,storage,{navigator:mock});
  assert.ok(await view().refresh());
  const item=view().feed.active.items[0],base={...item.results[0],targetRpe:8};
  const edit={...base,weight:96.375,weightSource:'manual',actualRpe:7.5};
  if(actionType==='replay'||actionType==='discard'){
   s.state.offline=true;
   await view().refresh();
   assert.ok(await view().patch({...action(0,96.375),actualRpe:7.5}));
   s.state.offline=false;
  }
  if(actionType==='discard'){
   deferReplay=true;
   assert.ok(await view().refresh());
   deferReplay=false;
  }
  const pending=[...storage.records.values()];
  t.mock.timers.enable({apis:['setTimeout']});
  stall=true;
  const operation=actionType==='replay'?view().refresh():
   actionType==='discard'?view().discardQueuedSet(view().queuedSets[0]):
   actionType==='draft'?view().rememberSetDraft(item,0,edit,base):
   actionType==='finish'?view().patch({action:'finish',after:0}):view().patch(action(0,100));
  await waiting.promise;
  let settled=false;
  operation.then(()=>{settled=true;});
  t.mock.timers.tick(2500);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(settled,true);
  assert.equal(await operation,actionType==='replay'?true:actionType==='draft'||actionType==='discard'?false:null);
  assert.equal(view().busy,false);
  complete();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(s.state.writes,0);
  assert.deepEqual([...storage.records.values()],pending);
  assert.equal(stored,undefined);
  assert.ok(await view().refresh());
  if(actionType==='draft'){
   const recovered=view().recoverSetDraft(item,0);
   assert.equal(recovered.fields.weight,96.375);
   assert.equal(view().isDraftUnstored(recovered),true);
   assert.ok(await view().rememberSetDraft(item,0,edit,base));
   assert.equal(stored.fields.weight,96.375);
   assert.equal(s.state.writes,0);
   return;
  }
  if(!pending.length)assert.ok(await view().patch({...action(0,96.375),actualRpe:7.5}));
  const row=view().feed.active.items[0].results[0];
  assert.deepEqual([s.state.writes,storage.records.size,row.weight,row.weightSource,row.actualRpe],[1,0,96.375,'manual',7.5]);
 });
}

test('a started workout write keeps its lock beyond the acquisition deadline',async t=>{
 const release=Promise.withResolvers();
 installWorkoutLocks(t,{locks:{request:(name,options,run)=>run({name})}});
 t.mock.timers.enable({apis:['setTimeout']});
 let settled=false;
 const saving=domain.withWorkoutWriteLock('synthetic',()=>release.promise,()=>null);
 saving.then(()=>{settled=true;});
 t.mock.timers.tick(6000);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(settled,false);
 release.resolve('confirmed');
 assert.equal(await saving,'confirmed');
});

for(const split of [false,true])for(const active of [undefined,false,0,'',null]){
 test('reconnect distinguishes an absent workout field from explicit null: '+JSON.stringify(active)+' split='+split,async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  let partial=false;
  s.fetch=async(url,init)=>{
   if(!partial||init.method!=='GET')return send(url,init);
   if(split&&url==='/api/training/bootstrap')return Response.json({},{status:404});
   const data=await (await send('/api/training/bootstrap',init)).json();
   const {program,feed}=data;
   feed.active=active;
   const parts={'/api/program':program,'/api/training':feed,'/api/logs':{logs:data.logs},'/api/favorites':{favorites:data.favorites}};
   return privateTrainingJson(feed.ownerId,split?parts[url]:data);
  };
  storage.rememberWorkoutDraft=async()=>{throw new DOMException('Device write interrupted','AbortError');};
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  assert.ok(await view().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5}));
  const item=view().feed.active.items[0],base={...item.results[1],targetRpe:8};
  assert.equal(base.weight,105);
  s.state.offline=true;
  await view().refresh();
  const manual={...base,weight:96.375,weightSource:'manual',actualRpe:7.5};
  assert.equal(await view().rememberSetDraft(item,1,manual,base),false);
  s.state.offline=false;
  partial=true;
  const accepted=await view().refresh();
  assert.deepEqual([s.state.writes,storage.records.size],[1,0]);
  if(active===null){
   assert.equal(accepted,true);
   assert.equal(view().feed.active,null);
   return;
  }
  partial=false;
  assert.ok(await view().refresh());
  const draft=view().recoverSetDraft(item,1);
  assert.equal(draft?.fields.weight,96.375);
  assert.equal(draft.fields.actualRpe,7.5);
  assert.equal(view().isDraftUnstored(draft),true);
  assert.equal(accepted,false);
  assert.deepEqual([s.state.writes,storage.records.size],[1,0]);
 });
}

for(const variant of ['early','late','rapid','other tab','failed cleanup','successful replacement']){
 test('reconnect after reverting an effort while the next manual edit is being stored: '+variant,{timeout:5000},async t=>{
  const s=await server(t),storage=device(),started=Promise.withResolvers(),release=Promise.withResolvers();
  let stored,interrupt=false;
  storage.loadWorkoutDrafts=async()=>stored?[structuredClone(stored)]:[];
  storage.rememberWorkoutDraft=async(record,expected)=>{
   if(interrupt){
    if(variant==='early')await new Promise(resolve=>setImmediate(resolve));
    throw new DOMException('Device write interrupted','AbortError');
   }
   if(stored&&stored.revision!==expected)return false;
   stored=structuredClone(record);
   return true;
  };
  storage.acknowledgeWorkoutDraft=async(key,revision)=>{
   started.resolve();
   await release.promise;
   if(interrupt&&variant==='failed cleanup')throw new DOMException('Cleanup interrupted','AbortError');
   if(stored&&stored.revision!==revision)return false;
   stored=undefined;
   return true;
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  assert.ok(await view().patch({...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5}));
  const item=view().feed.active.items[0],base={...item.results[1],targetRpe:8};
  assert.equal(base.weight,105);
  s.state.offline=true;
  await view().refresh();
  const edit=weight=>view().rememberSetDraft(item,1,{...base,weight,weightSource:'manual',actualRpe:7.5},base);
  assert.ok(await view().rememberSetDraft(item,1,{...base,actualRpe:7},base));
  const reverting=view().rememberSetDraft(item,1,base,base);
  await started.promise;
  interrupt=variant!=='successful replacement';
  if(variant==='rapid')assert.equal(await edit(96),false);
  const last=edit(96.375);
  if(variant!=='early')assert.equal(await last,!interrupt);
  if(variant==='other tab')stored={...stored,revision:randomUUID(),fields:{...stored.fields,weight:88,weightSource:'manual'}};
  release.resolve();
  await reverting;
  if(variant==='early')assert.equal(await last,false);
  interrupt=false;
  s.state.offline=false;
  assert.ok(await view().refresh());
  const recovered=view().recoverSetDraft(item,1),foreign=variant==='other tab';
  assert.equal(recovered?.fields.weight,foreign?88:96.375);
  if(foreign)return;
  assert.equal(recovered.fields.actualRpe,7.5);
  assert.equal(view().isDraftUnstored(recovered),variant!=='successful replacement');
  assert.deepEqual([s.state.writes,storage.records.size],[1,0]);
  assert.ok(await view().patch({...action(1,96.375),actualRpe:7.5}));
  const saved=view().feed.active.items[0].results[1];
  assert.deepEqual([saved.weight,saved.weightSource,saved.actualRpe],[96.375,'manual',7.5]);
  assert.deepEqual([s.state.writes,storage.records.size,stored],[2,0,undefined]);
 });
}

for(const variant of ['actual RPE','manual weight','pain','target RPE','delayed queue','read failure','missing rows','other workout','matching','newer','different owner']){
 test('reconnect compares a late offline set with previously displayed history: '+variant,async t=>{
  const s=await server(t),storage=device(),send=s.fetch;
  let history,failed=false,owner,other=null,otherWrites=0;
  const read=storage.queuedWorkoutSets;
  storage.queuedWorkoutSets=async id=>{
   if(failed)throw Error('Device temporarily unavailable');
   return read(id);
  };
  s.fetch=async(url,init)=>{
   if(other&&init.method==='PATCH'){
    const payload=JSON.parse(init.body);
    assert.equal(payload.id,other.id);
    otherWrites++;
    other={...other,version:other.version+1,items:training.updateSet(other.items,payload),completedSets:1};
    return Response.json({session:other});
   }
   const response=await send(url,init);
   if(!history||url!=='/api/training/bootstrap')return response;
   const body=await response.json();
   if(owner)body.feed.ownerId=owner;
   body.feed.active=other;
   body.feed.history=[history];
   return Response.json(body);
  };
  const view=mount(s,storage);
  assert.ok(await view().refresh());
  const base=view().feed.active,report={...action(0,96.375),actualRpe:6,painDuring:2};
  const entry=domain.prepareQueuedSet(view().feed.ownerId,base,report);
  const closed={...base,status:'completed',after:0,version:base.version+2,completedSets:1,
   finishedAt:new Date(Date.parse(base.startedAt)+60000).toISOString(),
   items:training.updateSet(base.items,report)};
  // The other tab's queued entry is not yet visible when this tab first
  // sees the completed workout. Its next read cannot rewrite that revision.
  history=structuredClone(closed);
  const item=history.items[0],row=item.results[0];
  if(variant==='pain')row.painDuring=4;
  else if(variant==='target RPE')item.targetRpe=7;
  else if(variant==='manual weight')row.weight=100;
  else if(variant!=='matching')row.actualRpe=9;
  assert.ok(await view().refresh());
  assert.equal(view().feed.history.length,1);
  history=closed;
  if(variant==='different owner'){
   owner='new-owner';
   assert.ok(await view().refresh());
   assert.equal(view().feed.history[0].items[0].results[0].actualRpe,6);
   assert.equal(view().syncIssue,false);
   return;
  }
  if(variant==='missing rows')history={...closed,items:undefined};
  if(variant==='other workout'){
   other={...base,id:'another-workout'};
   await storage.queueWorkoutSet(domain.prepareQueuedSet(view().feed.ownerId,other,action(0,70)));
  }
  if(variant==='newer')history={...closed,version:closed.version+1};
  if(variant!=='delayed queue')await storage.queueWorkoutSet(entry);
  failed=variant==='read failure';
  assert.ok(await view().refresh());
  failed=false;
  if(variant==='missing rows')history=closed;
  if(other)assert.deepEqual([otherWrites,view().feed.active.items[0].results[0].weight],[1,70]);
  if(!['matching','newer'].includes(variant)){
   if(variant==='delayed queue')await storage.queueWorkoutSet(entry);
   assert.ok(await view().refresh());
   assert.equal(storage.records.get(entry.key)?.revision,entry.revision);
   assert.equal(view().feed.history.length,0);
   assert.equal(view().syncIssue,true);
   history={...closed,version:closed.version+1};
   assert.ok(await view().refresh());
  }
  assert.equal(view().syncIssue,false);
  assert.equal(view().feed.history.length,1);
  assert.equal(view().feed.history[0].version,history.version);
  assert.deepEqual([storage.records.size,s.state.writes],[0,0]);
 });
}

for(const action of ['correction','followup'])for(const variant of [
 'same receipt','superseded correction','different RPE','lost manual load','different score','lost followup','newer receipt','older receipt'
]){
 test('history retry after refresh · '+action+' · '+variant,async()=>{
  const item={...training.defaultPrescription('bench'),occurrenceId:'slot',sets:2,reps:8,targetRpe:8,
   results:[{done:true,weight:100,amount:8,weightSource:'manual',actualRpe:6},
    {done:true,weight:103.125,amount:8,weightSource:'manual',actualRpe:8}]};
  const first={id:randomUUID(),planMode:'self',status:'completed',version:4,items:[item],plannedSets:2,completedSets:2,
   startedAt:'2026-12-01T10:00:00Z',finishedAt:'2026-12-01T10:30:00Z',before:0,after:0};
  const edit={sessionId:first.id,version:first.version,requestId:randomUUID(),exerciseId:'bench',
   occurrenceId:'slot',setIndex:0,weight:102.375,amount:8,actualRpe:8.5};
  const latest=structuredClone(first);
  latest.version+=2;
  latest.items[0].results[0].weight=edit.weight;
  latest.items[0].results[0].actualRpe=edit.actualRpe;
  latest.followup={day:'2026-12-02',pain:3,recordedAt:'2026-12-02T10:00:00Z'};
  const reply=structuredClone(latest);
  if(variant==='superseded correction')latest.items[0].results[0].weight=105;
  if(variant==='different RPE')reply.items[0].results[1].actualRpe=6;
  if(variant==='lost manual load')reply.items[0].results[1].weightSource='automatic';
  if(variant==='different score')reply.followup.pain=0;
  if(variant==='lost followup')delete reply.followup;
  if(variant==='newer receipt'){reply.version++;reply.items[0].results[1].weight=99.75;}
  if(variant==='older receipt')reply.version--;
  let row=first;
  const requests=[];
  const view=mount({fetch:async(url,init)=>{
   if(url==='/api/training/bootstrap')return Response.json({
    program:{items:[item],access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
    feed:{ownerId:'owner',active:null,history:[row],stats:{sets:2,week:1,total:1}},logs:[],favorites:[]});
   requests.push([url,JSON.parse(init.body)]);
   if(requests.length===1)throw Error('lost response');
   return action==='correction'?Response.json(reply):Response.json({session:reply,error:'Conflict'},{status:409});
  }},device());
  assert.equal(await view().refresh(),true);
  const old=view(),submit=()=>action==='correction'?old.correctCompletedSet(edit):old.followup(first,3);
  assert.equal(await submit(),null);
  row=latest;
  assert.equal(await view().refresh(),true);
  const valid=variant==='same receipt'||variant==='newer receipt';
  // A mounted editor may retry its original request using the refreshed controller.
  const result=action==='correction'&&variant==='superseded correction'?await view().correctCompletedSet(edit):await submit();
  assert.equal(requests.length,2);
  assert.deepEqual(requests[1],requests[0]);
  assert.deepEqual([...view().feed.history],[valid?reply:latest]);
  assert.deepEqual(result,valid?reply:null);
  assert.equal(view().feed.stats.total,1);
 });
}

for(const scale of ['rir','rpe'])for(const variant of [
 'valid','wrong scale','both occurrences','changed weight','lost manual choice','changed RPE','changed target',
 'lost pain','cancelled','completed','same revision','skipped revision'
]){
 test('effort scale reply · '+scale+' · '+variant,async()=>{
  const item={...training.defaultPrescription('bench'),occurrenceId:'slot',sets:2,reps:8,targetRpe:8,
   targetRpes:[8,7.5],effortScale:scale==='rir'?'rpe':'rir',
   results:[{done:true,weight:100,amount:8,weightSource:'manual',actualRpe:6,painDuring:2},
    {done:false,weight:103.125,amount:8,weightSource:'manual',actualRpe:null}]};
  const other={...structuredClone(item),occurrenceId:'other'};
  const active={id:randomUUID(),planMode:'self',status:'active',version:3,items:[item,other],plannedSets:4,completedSets:2,
   startedAt:'2026-12-01T10:00:00Z',finishedAt:null,before:0,after:null};
  const reply=structuredClone(active);
  reply.version++;
  reply.items[0].effortScale=scale;
  if(variant==='wrong scale')reply.items[0].effortScale=item.effortScale;
  if(variant==='both occurrences')reply.items[1].effortScale=scale;
  if(variant==='changed weight')reply.items[0].results[1].weight=105;
  if(variant==='lost manual choice')reply.items[0].results[1].weightSource='automatic';
  if(variant==='changed RPE')reply.items[0].results[0].actualRpe=8;
  if(variant==='changed target')reply.items[0].targetRpes[1]=8;
  if(variant==='lost pain')delete reply.items[0].results[0].painDuring;
  if(variant==='completed'||variant==='cancelled'){
   reply.status=variant;reply.finishedAt='2026-12-01T10:30:00Z';
   if(variant==='completed')reply.after=0;
  }
  if(variant==='same revision'){reply.version--;reply.items[0].effortScale=item.effortScale;}
  if(variant==='skipped revision')reply.version++;
  const requests=[];
  const view=mount({fetch:async(url,init)=>{
   if(url==='/api/training/bootstrap')return Response.json({
    program:{items:active.items,access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
    feed:{ownerId:'owner',active,history:[],stats:{sets:0,week:0,total:0}},logs:[],favorites:[]});
   requests.push(JSON.parse(init.body));
   return Response.json({session:reply});
  }},device());
  assert.equal(await view().refresh(),true);
  const change={action:'effortScale',exerciseId:'bench',occurrenceId:'slot',effortScale:scale};
  const result=await view().patch(change);
  assert.deepEqual(requests,[{id:active.id,version:active.version,...change}]);
  assert.deepEqual(view().feed.active,variant==='valid'?reply:active);
  assert.deepEqual(result,variant==='valid'?reply:null);
  assert.equal(view().feed.history.length,0);
  assert.equal(view().feed.stats.total,0);
 });
}

for(const change of ['moveExercise','warmupSet','cardio'])for(const manual of [false,true]){
 test('stale tab defers '+change+' until offline RPE correction syncs · '+(manual?'manual':'automatic'),async t=>{
  const extra=change==='cardio'?{...training.defaultPrescription('cardio:walking'),occurrenceId:'extra'}:
   {...training.defaultPrescription('goblet'),occurrenceId:'extra',warmupSets:[{weight:10,amount:6}]};
  const s=await server(t,8,extra),storage=device(),editor=mount(s,storage),stale=mount(s,storage);
  const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:0};
  assert.ok(await editor().refresh());
  assert.ok(await editor().patch(first));
  const bench=session=>session.items.find(i=>i.occurrenceId==='slot');
  assert.equal(bench(editor().feed.active).results[1].weight,105);
  if(manual)assert.ok(await editor().patch({...action(1,103.125),done:false,actualRpe:null}));
  assert.ok(await stale().refresh());
  const before=s.state.writes,previous=stale().feed.active;
  s.state.offline=true;
  await editor().refresh();
  assert.ok(await editor().patch({...first,actualRpe:9}));
  s.state.offline=false;
  assert.equal(stale().queuedSets.length,0);
  const edit={exerciseId:extra.exerciseId,occurrenceId:'extra',action:change,...(
   change==='moveExercise'?{direction:-1}:change==='cardio'?{command:'start',actionId:randomUUID()}:
    {setIndex:0,done:true,weight:12.5,amount:6})};
  const result=await stale().patch(edit);
  assert.equal(s.state.writes,before);
  assert.equal(result,null);
  assert.equal(stale().queuedSets.length,1);
  assert.deepEqual(stale().feed.active,previous);
  assert.equal(stale().exerciseReview(previous.items.find(i=>i.occurrenceId==='extra')),'queued');
  assert.ok(await stale().refresh());
  assert.equal(storage.records.size,0);
  assert.equal(s.state.writes,before+1);
  const corrected=stale().feed.active;
  const [saved,next]=bench(corrected).results;
  assert.equal(saved.actualRpe,9);
  assert.equal(next.weightSource,manual?'manual':'automatic');
  assert.equal(next.weight,manual?103.125:97.5);
  assert.ok(await stale().patch(edit));
  assert.ok(await editor().refresh());
  assert.equal(s.state.writes,before+2);
  assert.deepEqual(bench(editor().feed.active).results,bench(corrected).results);
 });
}

for(const variant of ['lost reply','replaced first','interrupted second','manual third','other edit','intact']){
 test('two offline tabs with distinct RPE targets · '+variant,async t=>{
  const s=await server(t,null),storage=device();
  const a=mount(s,storage),b=mount(s,storage);
  assert.ok(await a().refresh());assert.ok(await b().refresh());
  s.state.offline=true;
  await a().refresh();await b().refresh();
  const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:2.5};
  const second={...action(1,96.375),actualRpe:6,targetRpe:7.5,autoNextLoad:true,step:2.5};
  if(variant==='replaced first'){
   assert.ok(await b().patch({...first,weight:95}));
   assert.ok(await storage.acknowledgeQueuedSet(b().queuedSets[0]));
  }
  assert.ok(await a().patch(first));
  assert.equal(b().queuedSets.length,variant==='replaced first'?1:0);
  assert.ok(await b().patch(second));
  assert.equal(storage.records.size,2);
  assert.equal(s.state.writes,0);
  s.state.offline=false;
  const read=async()=> (await s.f.training.feed(client.userId)).active;
  if(variant==='other edit'){
   const base=await read();
   await s.f.training.patch(client.userId,{...first,id:base.id,version:base.version,weight:99,autoNextLoad:false});
  }else if(variant!=='intact'){
   s.state.loseResponse=variant!=='interrupted second';
   const partial=mount({...s,fetch:(url,init)=>{
    if(variant==='interrupted second'&&init.method==='PATCH'&&JSON.parse(init.body).setIndex===1)throw Error('offline again');
    return s.fetch(url,init);
   }},storage);
   await partial().refresh();
   assert.equal((await read()).completedSets,1);
   assert.equal(s.state.writes,1);
   assert.equal(storage.records.size,variant==='interrupted second'?1:2);
  }
  if(variant==='manual third'){
   const base=await read(),item=base.items[0];
   const ctx={ownerId:client.userId,sessionId:base.id,exerciseId:'bench',occurrenceId:'slot',setIndex:2};
   const saved={...item.results[2],targetRpe:8};
   storage.loadWorkoutDrafts=async()=>[drafts.makeWorkoutDraft(ctx,saved,{...saved,weight:98.125,weightSource:'manual'})];
  }
  const retry=mount(s,storage);
  await retry().refresh();
  const current=await read(),item=current.items[0];
  if(variant==='other edit'){
   assert.equal(retry().syncIssue,true);
   assert.equal(storage.records.size,2);assert.equal(s.state.writes,0);
   assert.equal(item.results[0].weight,99);
   return;
  }
  assert.equal(current.completedSets,2);
  assert.deepEqual([s.state.writes,storage.records.size,retry().syncIssue],[2,0,false]);
  assert.deepEqual(item.targetRpes,[8,7.5,8]);
  assert.deepEqual([item.results[1].weight,item.results[1].weightSource,item.results[1].actualRpe],[96.375,'manual',6]);
  assert.equal(item.results[2].weight,variant==='manual third'?20:100);
 });
}

for(const variant of ['other exercise','later set','direct fallback','manual next']){
 test('stale direct save respects offline next-load calculation · '+variant,async t=>{
  const extra={...training.defaultPrescription('goblet'),occurrenceId:'extra',weight:12,reps:8,sets:2,targetRpe:8};
  const s=await server(t,8,extra),storage=device(),editor=mount(s,storage);
  const fallback=variant==='direct fallback';
  const stale=mount(s,fallback?{...storage,async queueWorkoutSet(){throw Error('quota');}}:storage);
  const first={...action(0,100),actualRpe:6,autoNextLoad:true,step:0};
  assert.ok(await editor().refresh());
  assert.ok(await editor().patch(first));
  const bench=session=>session.items.find(i=>i.occurrenceId==='slot');
  assert.equal(bench(editor().feed.active).results[1].weight,105);
  const manual=variant==='manual next';
  if(manual)assert.ok(await editor().patch({...action(1,103.125),done:false,actualRpe:null}));
  assert.ok(await stale().refresh());
  const before=s.state.writes;
  s.state.offline=true;
  await editor().refresh();
  assert.ok(await editor().patch({...first,actualRpe:9}));
  s.state.offline=false;
  assert.equal(stale().queuedSets.length,0);
  const edit={...action(0,32.625),...(variant==='later set'?{setIndex:2}:{exerciseId:'goblet',occurrenceId:'extra'}),
   done:false,actualRpe:null};
  let started=false;
  const save=()=>stale().patch(edit,fallback?undefined:()=>{started=true;});
  const result=await save();
  assert.equal(s.state.writes-before,manual?1:0);
  assert.equal(!!result,manual);
  assert.equal(started,manual);
  assert.equal(stale().queuedSets.length,manual?0:1);
  assert.ok(await stale().refresh());
  assert.equal(storage.records.size,0);
  if(!manual)assert.ok(await save());
  assert.ok(await editor().refresh());
  const saved=editor().feed.active;
  const [corrected,next]=bench(saved).results;
  assert.deepEqual([corrected.actualRpe,next.weight,next.weightSource],[9,manual?103.125:97.5,manual?'manual':'automatic']);
  assert.equal(saved.items.find(i=>i.occurrenceId===edit.occurrenceId).results[edit.setIndex].weight,32.625);
  assert.equal(s.state.writes,before+2);
 });
}

for(const action of ['addSet','removeSet','moveExercise']){
 for(const variant of ['valid','unchanged','lost manual load','changed RPE','lost pain','wrong target','skipped revision','cancelled']){
  test('workout structure reply · '+action+' · '+variant,async()=>{
   const item={...training.defaultPrescription('bench'),occurrenceId:'slot',sets:3,reps:8,weight:20,targetRpe:8,
    targetRpes:[8,7.5,7],results:[
     {done:true,weight:100,amount:8,weightSource:'manual',actualRpe:6,painDuring:2},
     {done:false,weight:103.125,amount:8,weightSource:'manual',actualRpe:null},
     {done:false,weight:20,amount:8,actualRpe:null}
    ]};
   const other={...structuredClone(item),occurrenceId:'other'};
   const active={id:randomUUID(),planMode:'self',status:'active',version:3,items:[item,other],plannedSets:6,completedSets:2,
    startedAt:'2026-12-01T10:00:00Z',finishedAt:null,before:0,after:null};
   const reply=structuredClone(active);
   reply.version++;
   const [edited,untouched]=reply.items;
   if(variant!=='unchanged'){
    if(action==='moveExercise')reply.items.reverse();
    else if(action==='addSet'){
     edited.sets++;reply.plannedSets++;
     edited.results.push({done:false,weight:20,amount:8,actualRpe:null});
     edited.targetRpes.push(null);
    }else{
     edited.sets--;reply.plannedSets--;
     edited.results.pop();edited.targetRpes.pop();
    }
   }
   if(variant==='lost manual load')edited.results[1].weightSource='automatic';
   if(variant==='changed RPE')untouched.results[0].actualRpe=9;
   if(variant==='lost pain')delete edited.results[0].painDuring;
   if(variant==='wrong target')edited.targetRpes[1]=8;
   if(variant==='skipped revision')reply.version++;
   if(variant==='cancelled'){reply.status='cancelled';reply.finishedAt='2026-12-01T10:30:00Z';}
   const requests=[];
   const view=mount({fetch:async(url,init)=>{
    if(url==='/api/training/bootstrap')return Response.json({
     program:{items:active.items,access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
     feed:{ownerId:'owner',active,history:[],stats:{sets:0,week:0,total:0}},logs:[],favorites:[]});
    requests.push(JSON.parse(init.body));
    return Response.json({session:reply});
   }},device());
   assert.ok(await view().refresh());
   const change={action,exerciseId:'bench',occurrenceId:'slot',...(action==='moveExercise'?{direction:1}:{})};
   const result=await view().patch(change);
   assert.deepEqual(requests,[{id:active.id,version:active.version,...change}]);
   assert.deepEqual(view().feed.active,variant==='valid'?reply:active);
   assert.deepEqual(result,variant==='valid'?reply:null);
   assert.equal(view().feed.history.length,0);
   if(variant!=='valid')assert.match(view().notice,/לא התקבל אישור/);
  });
 }
}

for(const variant of ['start','pause','checkpoint','recover','resume','finish','edit-results','retry','lost manual load','changed RPE','lost pain','missing activity','wrong action','missing fingerprint','wrong time','wrong duration','lost cardio RPE','different source','cancelled','skipped revision','stale']){
 test('cardio response in a mixed workout · '+variant,async()=>{
  const bench={...training.defaultPrescription('bench'),occurrenceId:'slot',sets:2,reps:8,weight:20,targetRpe:8,results:[
   {done:true,weight:100,amount:8,weightSource:'manual',actualRpe:6,painDuring:2},
   {done:false,weight:103.125,amount:8,weightSource:'manual',actualRpe:null}
  ]};
  const walk={...training.defaultPrescription('cardio:walking'),occurrenceId:'walk',results:[]};
  const active={id:randomUUID(),planMode:'self',status:'active',version:3,items:[bench,walk],plannedSets:2,completedSets:1,
   startedAt:'2026-12-01T10:00:00Z',finishedAt:null,before:0,after:null};
  const command=(name,extra={})=>({action:'cardio',exerciseId:walk.exerciseId,occurrenceId:'walk',actionId:randomUUID(),command:name,...extra});
  const start=command('start');
  const metrics={durationSeconds:600,rpe:6.5};
  if(variant!=='start')walk.cardioResult=applyCardioAction(walk.cardio,undefined,start,'2026-12-01T10:01:00Z');
  if(variant==='resume'||variant==='edit-results'){
   const prior=variant==='resume'?command('pause'):command('finish',{metrics});
   walk.cardioResult=applyCardioAction(walk.cardio,walk.cardioResult,prior,'2026-12-01T10:01:05Z');
  }
  const valid=['start','pause','checkpoint','recover','resume','finish','edit-results','retry'].includes(variant);
  const edit=variant==='retry'?start:variant==='recover'?command('recover',{recoverySeconds:5}):
   variant==='edit-results'?command('edit-results',{metrics:{...metrics,rpe:7}}):
   !valid||variant==='finish'?command('finish',{metrics}):command(variant);
  const reply=structuredClone(active);
  if(variant!=='retry')reply.version++;
  const result=reply.items[1].cardioResult=applyCardioAction(walk.cardio,walk.cardioResult,edit,'2026-12-01T10:01:15Z');
  if(variant==='lost manual load')reply.items[0].results[1].weightSource='automatic';
  if(variant==='changed RPE')reply.items[0].results[0].actualRpe=9;
  if(variant==='lost pain')delete reply.items[0].results[0].painDuring;
  if(variant==='missing activity')delete reply.items[1].cardioResult;
  if(variant==='wrong action')result.actionIds.pop();
  if(variant==='missing fingerprint')delete result.actionPayloads[edit.actionId];
  if(variant==='wrong time')result.checkpointAt='invalid';
  if(variant==='wrong duration')result.elapsedSeconds++;
  if(variant==='lost cardio RPE')delete result.metrics.rpe;
  if(variant==='different source')result.metricSources.rpe='device_reported';
  if(variant==='cancelled'){reply.status='cancelled';reply.finishedAt=result.finishedAt;}
  if(variant==='skipped revision')reply.version++;
  const requests=[];
  const view=mount({fetch:async(url,init)=>{
   if(url==='/api/training/bootstrap')return Response.json({
    program:{items:active.items,access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
    feed:{ownerId:'owner',active,history:[],stats:{sets:0,week:0,total:0}},logs:[],favorites:[]});
   requests.push(JSON.parse(init.body));
   return Response.json({session:variant==='stale'?active:reply});
  }},device());
  assert.ok(await view().refresh());
  const saved=await view().patch(edit);
  assert.deepEqual(requests,[{id:active.id,version:active.version,...edit}]);
  assert.equal(!!saved,valid);
  assert.deepEqual(view().feed.active,valid?reply:active);
  assert.equal(view().feed.history.length,0);
  if(!valid)assert.match(view().notice,/לא התקבל אישור/);
 });
}

for(const variant of ['valid','coached','custom','original import','different unit','repeated swap','unchanged','wrong replacement','wrong occurrence','reordered',
 'lost manual load','changed RPE','lost pain','wrong target','missing targets','wrong reps','transferred load','carried warmup','wrong origin',
 'unapproved','recorded set','pain in warmup','missing original','changed original range','skipped revision','cancelled']){
 test('exercise swap response · '+variant,async()=>{
  const custom=variant==='custom',timed=variant==='different unit',coached=['coached','unapproved'].includes(variant);
  const restoring=variant==='original import';
  const replacementId=restoring?'import-0123456789abcdef':custom?'custom-'+randomUUID():timed?'balance':'barbell-bench';
  const base={...training.defaultPrescription('bench'),sets:2,reps:8,weight:20,targetRpe:8,targetRpes:[8,7.5],
   setReps:[{min:8,max:10},{min:6,max:8}],warmupSets:[{weight:10,amount:6}]};
  const item={...base,occurrenceId:'slot',prescription:base,name:'Bench',warmupResults:[{weight:10,amount:6,done:false}],
   results:[{done:false,weight:20,amount:8},{done:false,weight:20,amount:6}]};
  if(coached)item.approvedSubstitutions=variant==='coached'?[replacementId]:['goblet'];
  if(variant==='repeated swap'){
   item.swappedFromExerciseId='goblet';item.swappedFrom='Goblet';
   item.prescription={...base,exerciseId:'goblet'};
  }
  if(restoring){
   item.swappedFromExerciseId=replacementId;item.swappedFrom='Imported';
   item.prescription={...base,exerciseId:replacementId,customExercise:{name:'Imported',id:replacementId,unit:'reps'}};
  }
  if(variant==='recorded set')item.results[0].done=true;
  if(variant==='pain in warmup')item.warmupResults[0].painDuring=3;
  const other={...structuredClone(item),occurrenceId:'other',results:[
   {done:true,weight:100,amount:8,weightSource:'manual',actualRpe:6,painDuring:2},
   {done:false,weight:103.125,amount:6,weightSource:'manual',actualRpe:null}
  ]};
  const active={id:randomUUID(),planMode:coached?'coached':'self',status:'active',version:4,items:[item,other],plannedSets:4,completedSets:variant==='recorded set'?2:1,
   startedAt:'2026-12-01T10:00:00Z',finishedAt:null,before:0,after:null};
  const reply=structuredClone(active);
  reply.version++;
  const [changed,untouched]=reply.items;
  if(variant!=='unchanged'){
   if(timed)Object.assign(changed,{unit:'seconds',reps:25,setReps:undefined,targetRpe:null,targetRpes:undefined});
   if(restoring)changed.customExercise=item.prescription.customExercise;
   if(custom)changed.customExercise={name:'Custom',id:replacementId,unit:'reps'};
   Object.assign(changed,{name:'Replacement',exerciseId:replacementId,swappedFromExerciseId:item.swappedFromExerciseId??'bench',
    swappedFrom:item.swappedFrom??item.name,swapReason:'preference',weight:0,weightUnspecified:true,warmupSets:[],warmupResults:[],
    approvedSubstitutions:coached?['bench']:undefined,
    results:[0,1].map(i=>({done:false,weight:null,amount:changed.setReps?.[i].min??changed.reps,actualRpe:null}))});
  }
  if(variant==='wrong replacement')changed.exerciseId='goblet';
  if(variant==='wrong occurrence')changed.occurrenceId='third';
  if(variant==='reordered')reply.items.reverse();
  if(variant==='lost manual load')untouched.results[1].weightSource='automatic';
  if(variant==='changed RPE')untouched.results[0].actualRpe=9;
  if(variant==='lost pain')delete untouched.results[0].painDuring;
  if(variant==='wrong target')changed.targetRpes[1]=8;
  if(variant==='missing targets')delete changed.targetRpes;
  if(variant==='wrong reps')changed.results[1].amount=8;
  if(variant==='transferred load')changed.results[0].weight=20;
  if(variant==='carried warmup'){changed.warmupSets=item.warmupSets;changed.warmupResults=item.warmupResults;}
  if(variant==='recorded set')reply.completedSets=1;
  if(variant==='missing original')delete changed.prescription;
  if(variant==='changed original range')changed.prescription.setReps=[{min:8,max:10},{min:6,max:12}];
  if(variant==='wrong origin')changed.swappedFromExerciseId='goblet';
  if(variant==='skipped revision')reply.version++;
  if(variant==='cancelled'){reply.status='cancelled';reply.finishedAt='2026-12-01T10:30:00Z';}
  const requests=[];
  const view=mount({fetch:async(url,init)=>{
   if(url==='/api/training/bootstrap')return Response.json({
    program:{items:active.items,access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},
    feed:{ownerId:'owner',active,history:[],stats:{sets:0,week:0,total:0}},logs:[],favorites:[]});
   requests.push(JSON.parse(init.body));
   return Response.json({session:reply});
  }},device());
  assert.ok(await view().refresh());
  const edit={action:'swap',exerciseId:'bench',occurrenceId:'slot',replacementId,reason:'preference',confirmed:true};
  const saved=await view().patch(edit);
  const valid=['valid','coached','custom','original import','different unit','repeated swap'].includes(variant);
  assert.deepEqual(requests,[{id:active.id,version:active.version,...edit}]);
  assert.equal(!!saved,valid);
  assert.deepEqual(view().feed.active,valid?JSON.parse(JSON.stringify(reply)):active);
  assert.equal(view().feed.history.length,0);
  if(!valid)assert.match(view().notice,/לא התקבל אישור/);
 });
}
