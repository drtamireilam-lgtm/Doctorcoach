import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as workoutSync from '../lib/workout-sync.ts';
import * as corrections from '../lib/completed-workout-corrections.ts';
import {followupDay} from '../lib/workout-context.ts';
import {completion,defaultPrescription,isScore} from '../lib/training.ts';
import * as responseHelpers from '../lib/api-response.ts';
const source=ts.transpileModule(readFileSync(new URL('../hooks/use-training.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function fixture(receipt=saved=>saved,responseStatus=200){
 const states=[],exports={};let cursor=0,fail=false,calls=0;
 const item={...defaultPrescription('goblet'),sets:1,occurrenceId:'slot',name:'Synthetic',results:[{done:true,amount:8,weight:20,actualRpe:7}]};
 const historical={id:'past',status:'completed',version:3,items:[item],startedAt:'2026-11-01T10:00:00Z',finishedAt:'2026-11-01T11:00:00Z',plannedSets:1,completedSets:1,before:0,after:0};
 const active={...historical,items:[structuredClone(item)],plannedSets:1,id:'ongoing',status:'active',finishedAt:null,after:null};
 const modules={'../lib/workout-sync':workoutSync,'../lib/completed-workout-corrections':corrections,'react':{useState(v){const i=cursor++;if(!(i in states))states[i]=typeof v==='function'?v():v;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v;}];},useRef(v){const i=cursor++;return states[i]??(states[i]={current:v});},useCallback:fn=>fn,useEffect:()=>{}},'../lib/api-response':responseHelpers,'../lib/workout-context':{followupDay},'../lib/training':{completion,isScore,workCompletion:items=>items.reduce((n,i)=>n+i.results.filter(s=>s.done).length,0)}};
 const fetch=async(url,options)=>{let body;
  if(url==='/api/training/bootstrap')body={program:{split:null,items:[],access:{canStart:true},workoutPreference:{mode:'fixed',version:0}},feed:{ownerId:'synthetic',active,history:[historical],stats:{total:1,week:1,sets:1}},logs:[],favorites:[]};
  else if(url==='/api/program')body={split:null,items:[],access:{canStart:true},workoutPreference:{mode:'fixed',version:0}};
  else if(url==='/api/training'&&options.method==='PATCH'){
   const payload=JSON.parse(options.body);
   assert.equal(payload.action,'followup');
   assert.equal(options.headers['X-DC-Training-Owner'],'synthetic');
   calls++;
   const session=receipt({...structuredClone(historical),version:4,followup:{day:'2026-11-02',pain:payload.pain,recordedAt:'2026-11-02T09:00:00Z'}});
   return Response.json({session},{status:responseStatus});
  }
  else if(url==='/api/training')body={ownerId:'synthetic',active,history:[historical],stats:{total:1,week:1,sets:1}};
  else if(url==='/api/logs')body={logs:[]};else if(url==='/api/favorites')body={favorites:[]};
  else {
   assert.equal(url,'/api/training/corrections');assert.equal(options.method,'PATCH');calls++;
   if(fail)return Response.json({error:'conflict'},{status:409});
   const payload=JSON.parse(options.body),saved=structuredClone(historical),row=saved.items[0].results[0];
   saved.version++;
   if(row.weight!==payload.weight)row.weightSource='manual';
   Object.assign(row,{amount:payload.amount,weight:payload.weight,actualRpe:payload.actualRpe});
   body=receipt(saved);
   if(responseStatus!==200)return Response.json({error:'denied',session:body},{status:responseStatus});
  }
  return Response.json(body);
 };
 vm.runInNewContext(source,{exports,require:key=>modules[key]??{},fetch,AbortSignal,Response,setTimeout,clearTimeout,queueMicrotask});
 return {render(){cursor=0;return exports.useTraining();},get calls(){return calls;},set fail(v){fail=v;},active,historical};
}
test('controller updates corrected history without completing, replacing, or changing active workout and aggregate counts',async()=>{
 const f=fixture();await f.render().refresh();let c=f.render();
 const result=await c.correctCompletedSet({sessionId:'past',version:3,requestId:'synthetic',exerciseId:'goblet',occurrenceId:'slot',setIndex:0,amount:8,weight:22.6,actualRpe:7});
 assert.equal(result.version,4);c=f.render();assert.equal(c.feed.history[0].items[0].results[0].weight,22.6);assert.deepEqual(c.feed.active,f.active);assert.deepEqual(c.feed.stats,{total:1,week:1,sets:1});assert.equal(f.calls,1);
});
test('controller passes conflict status to editor and retains known historical and active values',async()=>{
 const f=fixture();await f.render().refresh();f.fail=true;let error;
 const result=await f.render().correctCompletedSet({sessionId:'past',version:3},e=>{error=e;});
 assert.equal(result,null);assert.equal(error.status,409);assert.equal(f.render().feed.history[0].version,3);assert.deepEqual(f.render().feed.active,f.active);
});
const correction={sessionId:'past',version:3,requestId:'synthetic',exerciseId:'goblet',occurrenceId:'slot',setIndex:0,amount:8,weight:22.6,actualRpe:7};
test('retry must confirm the same completed session, occurrence and edited values before dismissing the draft',async()=>{
 for(const patch of [
  {id:'ongoing'},{version:3},{status:'active'},{retrospective:{}},{occurrenceId:'other'},{exerciseId:'other'},
  {done:false},{amount:9},{weight:20},{actualRpe:null},{duplicate:true},{wrongIndex:true},
 ]){
  const f=fixture(saved=>{
   const item=saved.items[0],set=item.results[0];
   saved.version=5;
   if(patch.duplicate)saved.items.push(item);
   else if(patch.wrongIndex)item.results.unshift({...set,weight:20});
   else if('occurrenceId' in patch||'exerciseId' in patch)Object.assign(item,patch);
   else if('done' in patch||'amount' in patch||'weight' in patch||'actualRpe' in patch)Object.assign(set,patch);
   else Object.assign(saved,patch);
   return saved;
  });
  await f.render().refresh();
  let error;
  assert.equal(await f.render().correctCompletedSet(correction,e=>{error=e;}),null,JSON.stringify(patch));
  assert.equal(error.status,409);
  assert.deepEqual(f.render().feed.active,f.active);
  assert.deepEqual(f.render().feed.history,[f.historical]);
 }
});
test('a later version changing another set still confirms the requested values including cleared effort',async()=>{
 const f=fixture(saved=>{
  saved.version=6;
  saved.items[0].results[0].actualRpe=null;
  saved.items[0].results[1].weight=33;
  return saved;
 });
 f.historical.items[0].sets=f.historical.plannedSets=f.historical.completedSets=2;
 f.historical.items[0].results.push({done:true,weight:30,amount:8,actualRpe:9});
 await f.render().refresh();
 const result=await f.render().correctCompletedSet({...correction,actualRpe:null});
 assert.equal(result.version,6);
 assert.equal(f.render().feed.history[0].items[0].results[1].weight,33);
});
test('the current check-in can confirm a lost response including zero without writing a second time',async()=>{
 for(const status of [200,409])for(const pain of [0,8]){
  const f=fixture(saved=>({...saved,version:6}),status);
  await f.render().refresh();
  const result=await f.render().followup(f.historical,pain);
  assert.equal(result.followup.pain,pain);
  assert.equal(f.render().feed.history[0].version,6);
  assert.deepEqual(f.render().feed.active,f.active);
  assert.equal(f.calls,1);
 }
});
test('wrong workout, day, version or denied check-in cannot replace history or confirm pain',async()=>{
 for(const [status,patch] of [
  [409,{id:'ongoing'}],[409,{version:3}],[200,{status:'active'}],[200,{finishedAt:'2026-11-02T11:00:00Z'}],
  [409,{followup:{day:'2026-11-03',pain:0}}],[200,{followup:{day:'2026-11-02',pain:11}}],[403,{}]
 ]){
  const f=fixture(saved=>({...saved,...patch}),status);
  await f.render().refresh();
  assert.equal(await f.render().followup(f.historical,0),null);
  assert.deepEqual(f.render().feed.history,[f.historical],JSON.stringify({status,patch}));
  assert.deepEqual(f.render().feed.active,f.active);
 }
});
test('a different current check-in is visible for review without confirming the attempted score',async()=>{
 const f=fixture(saved=>({...saved,followup:{...saved.followup,pain:3}}),409);
 await f.render().refresh();
 assert.equal(await f.render().followup(f.historical,8),null);
 assert.equal(f.render().feed.history[0].followup.pain,3);
 assert.equal(f.calls,1);
});

for(const status of [200,409]){
 for(const [damage,change] of [
  ['missing exercise',s=>{s.items=[];}],
  ['missing set on later revision',s=>{s.version=6;s.items[0].results=[];}],
  ['missing actual RPE',s=>{delete s.items[0].results[0].actualRpe;}],
  ['replaced manual load',s=>{s.items[0].results[0].weight=25;}],
  ['lost pain during set',s=>{delete s.items[0].results[0].painDuring;}],
  ['lost post-workout pain',s=>{s.after=null;}],
  ['missing feedback',s=>{delete s.finishFeedback;}],
  ['wrong completed count',s=>{s.completedSets=0;}],
  ['different check-in with partial workout',s=>{s.followup.pain=3;s.items=[];}],
 ])test('next-day pain needs complete workout history on '+status+' / '+damage,async()=>{
  const f=fixture(saved=>{change(saved);return saved;},status);
  Object.assign(f.historical.items[0].results[0],{weightSource:'manual',painDuring:2});
  f.historical.finishFeedback={effort:7,note:'Synthetic'};
  await f.render().refresh();
  assert.equal(await f.render().followup(f.historical,8),null);
  assert.deepEqual(f.render().feed.history,[f.historical]);
  assert.deepEqual(f.render().feed.active,f.active);
  assert.equal(f.calls,1);
 });
}
test('a later complete check-in can include a separate weight correction',async()=>{
 const f=fixture(saved=>{saved.version=5;saved.items[0].results[0].weight=24;return saved;},409);
 await f.render().refresh();
 const result=await f.render().followup(f.historical,0);
 assert.equal(result.followup.pain,0);
 assert.equal(f.render().feed.history[0].items[0].results[0].weight,24);
 assert.equal(f.calls,1);
});
test('a next-day check-in accepts a completed cardio workout without strength sets',async()=>{
 const f=fixture();
 f.historical.items=[{exerciseId:'walk',occurrenceId:'slot',cardio:{activityId:'walk'},sets:1,results:[],
  cardioResult:{status:'completed',elapsedSeconds:600,metrics:{durationSeconds:600},metricSources:{durationSeconds:'manual'}}}];
 f.historical.plannedSets=f.historical.completedSets=0;
 await f.render().refresh();
 const result=await f.render().followup(f.historical,0);
 assert.equal(result.followup.pain,0);
 assert.deepEqual(f.render().feed.history[0].items,f.historical.items);
 assert.equal(f.calls,1);
});

function historyFixture(receipt,status){
 const f=fixture(receipt,status),past=f.historical,first=past.items[0];
 Object.assign(first,{targetRpe:8,sets:2});
 Object.assign(first.results[0],{painDuring:2,weightSource:'automatic'});
 first.results.push({done:true,amount:8,weight:21,weightSource:'manual',actualRpe:6});
 past.items.push({...structuredClone(first),occurrenceId:'repeat'});
 past.plannedSets=past.completedSets=4;
 past.followup={day:'2026-11-02',pain:3,recordedAt:'2026-11-02T09:00:00Z'};
 past.finishFeedback={effort:8,note:'Synthetic'};
 return f;
}
for(const [damage,change,status] of [
 ['missing repeated exercise',s=>s.items.pop()],
 ['missing set on replay',s=>{s.version=6;s.items[1].results.pop();}],
 ['lost effort in repeated exercise',s=>{delete s.items[1].results[0].actualRpe;}],
 ['lost manual choice on second set',s=>{delete s.items[0].results[1].weightSource;}],
 ['changed target',s=>{s.items[0].targetRpe=7;}],
 ['lost pain on corrected set',s=>{delete s.items[0].results[0].painDuring;}],
 ['changed load still marked automatic',s=>{s.items[0].results[0].weightSource='automatic';}],
 ['lost next-day report',s=>{delete s.followup;}],
 ['lost workout summary',s=>{delete s.finishFeedback;}],
 ['missing finish time',s=>{s.finishedAt=null;}],
 ['incorrect completion count',s=>{s.completedSets=1;}],
 ['conflict carrying partial history',s=>s.items.pop(),409],
 ['denial carrying another workout',s=>{s.id='other';},403],
])test('history correction retains the last complete workout on '+damage,async()=>{
 const f=historyFixture(saved=>{change(saved);return saved;},status);
 await f.render().refresh();
 const stats=f.render().feed.stats;
 let error;
 assert.equal(await f.render().correctCompletedSet(correction,e=>{error=e;}),null);
 assert.equal(error.status,status??409);
 assert.deepEqual(f.render().feed.history,[f.historical]);
 assert.deepEqual(f.render().feed.active,f.active);
 assert.deepEqual(f.render().feed.stats,stats);
 assert.equal(f.calls,1);
});
test('effort-only history correction preserves the automatic load, manual next set and repeated exercise',async()=>{
 const f=historyFixture();
 await f.render().refresh();
 const saved=await f.render().correctCompletedSet({...correction,weight:20,actualRpe:6.5});
 const expected=structuredClone(f.historical);
 expected.version++;
 expected.items[0].results[0].actualRpe=6.5;
 assert.deepEqual(saved,expected);
 assert.equal(f.calls,1);
});

for(const action of ['correction','check-in'])test('a stale '+action+' reply cannot roll back a newer history revision',async()=>{
 let first=true;
 const f=fixture(saved=>{
  if(first){first=false;saved.version=6;}
  return saved;
 });
 await f.render().refresh();
 const old=f.render();
 const current=await old.followup(f.historical,7);
 assert.equal(current.version,6);
 const result=action==='correction'?await old.correctCompletedSet(correction):await old.followup(f.historical,0);
 assert.equal(result,null);
 assert.deepEqual(f.render().feed.history,[current]);
 assert.equal(f.calls,2);
});
