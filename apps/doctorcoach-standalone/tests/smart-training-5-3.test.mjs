import test from 'node:test';
import assert from 'node:assert/strict';
import {setAutosaveAction} from '../lib/set-autosave.ts';
import {nextSetLoad} from '../lib/set-load.ts';
import {sessionOpeningLoad} from '../lib/session-opening-load.ts';
import {workoutActionState} from '../lib/workout-action-state.ts';
import {progressionProposal} from '../lib/program-progression.ts';
import {defaultPrescription,nextLoad} from '../lib/training.ts';
import {platform,client} from './platform-db.mjs';
import {randomUUID} from 'node:crypto';
const plan=(reps=5)=>({...defaultPrescription('goblet'),occurrenceId:'slot',name:'test',sets:2,reps,weight:100,targetRpe:8,results:[{done:false,amount:reps,weight:100,actualRpe:null},{done:false,amount:reps,weight:100,actualRpe:null}]});
const current=(i=plan(),over={})=>({id:'active',status:'active',planMode:'self',programId:null,startedAt:'2026-12-02T10:00:00Z',finishedAt:null,before:0,after:null,items:[i],...over});
const prior=(i,day,weights=[100,100],efforts=[6,6],over={})=>({...current(i),id:day,status:'completed',startedAt:day+'T08:00:00Z',finishedAt:day+'T09:00:00Z',after:0,items:[{...i,results:weights.map((weight,n)=>({done:true,amount:i.reps,weight,actualRpe:efforts[n]}))}],...over});
const evaluate=(i,rows,over={})=>sessionOpeningLoad(i,current(i,over),rows);
test('two compatible easy workouts suggest 2.5% on latest actual opening load, preserving plan and source',()=>{
 const i=plan(),older=prior(i,'2026-11-22',[97.5,95]),newer=prior(i,'2026-11-29',[100,102]);const snapshot=JSON.stringify([i,older,newer]);
 const r=evaluate(i,[older,newer]);assert.equal(r.reason,'increase');assert.equal(r.weight,102.5);assert.equal(r.percent,2.5);assert.deepEqual(r.evidence.map(e=>e.id),[newer.id,older.id]);assert.equal(JSON.stringify([i,older,newer]),snapshot);
});
test('one session holds, latest harder or low-rep shortfall reduces, neutral effort holds',()=>{
 const i=plan(),old=prior(i,'2026-11-20');
 assert.equal(evaluate(i,[old]).reason,'insufficient');assert.equal(evaluate(i,[old]).weight,100);
 const hard=prior(i,'2026-11-25',[100,97.5],[8,9]);assert.equal(evaluate(i,[old,hard]).weight,97.5);
 hard.items[0].results[1].actualRpe=8;hard.items[0].results[1].amount=4;assert.equal(evaluate(i,[old,hard]).reason,'reduce');
 hard.items[0].results[1].amount=5;assert.equal(evaluate(i,[old,hard]).reason,'decline');
});
test('readiness and reported overall effort veto increases, missing readiness is shown explicitly',()=>{
 const i=plan(),rows=[prior(i,'2026-11-20'),prior(i,'2026-11-25')];
 const ready={data:{sleep:6,energy:3,stress:5}};assert.equal(evaluate(i,rows,{readiness:ready}).reason,'fatigue');
 assert.equal(evaluate(i,rows,{readiness:{data:{sleep:7,energy:8,stress:8}}}).weight,100);
 assert.equal(evaluate(i,rows).readinessReported,false);
 rows[1].finishFeedback={effort:9,note:''};assert.equal(evaluate(i,rows).reason,'fatigue');
});
test('declining opening load prevents increase; high-rep guard preserves same-rep method',()=>{
 const i=plan(),rows=[prior(i,'2026-11-20',[100,100]),prior(i,'2026-11-25',[98,98])];
 assert.equal(evaluate(i,rows).reason,'decline');assert.equal(evaluate(i,rows).weight,98);
 const high=plan(15);assert.equal(evaluate(high,[prior(high,'2026-11-20'),prior(high,'2026-11-25')]).weight,102.5);
 const veryHigh=plan(25);assert.equal(evaluate(veryHigh,[prior(veryHigh,'2026-11-20'),prior(veryHigh,'2026-11-25')]).weight,100);
 const mixed=prior(high,'2026-11-25');mixed.items[0].results[0].amount=14;assert.equal(evaluate(high,[mixed]).weight,null);
});
test('pain, missing post report, incomplete latest workout or changed prescription never falls back to older easy data',()=>{
 const i=plan(),old=prior(i,'2026-11-20');
 for(const over of [{after:null},{after:1},{before:1},{followup:{pain:2}}])assert.equal(evaluate(i,[old,prior(i,'2026-11-25',[100,100],[6,6],over)]).weight,null);
 const incomplete=prior(i,'2026-11-25');incomplete.items[0].results[1].done=false;assert.equal(evaluate(i,[old,incomplete]).reason,'incompatible');
 const changed=prior({...i,reps:6},'2026-11-25');assert.equal(evaluate(i,[old,changed]).weight,null);
 assert.equal(evaluate(i,[old],{before:null}).weight,null);
});
test('isolates program/day/side, ignores future and obsolete records, blocks ambiguous same-day chronology',()=>{
 const i=plan(),old=prior(i,'2026-11-20');
 const foreign=prior(i,'2026-11-29',[100,100],[6,6],{programId:'other'});
 const future=prior(i,'2026-12-03');const obsolete=prior(i,'2026-09-01');
 assert.equal(evaluate(i,[foreign,future,obsolete,old]).evidence.length,1);
 const side=prior({...i,side:'left'},'2026-11-29');assert.equal(evaluate(i,[old,side]).reason,'incompatible');
 const retro=prior(i,'2026-11-28',[100,100],[6,6],{id:'retro',retrospective:{date:'2026-11-20',performedAt:null}});
 assert.equal(evaluate(i,[old,retro]).reason,'ambiguous');
 const earlier=prior(i,'2026-11-29',[100,100],[6,6],{id:'retrospective',retrospective:{date:'2026-11-18',performedAt:null}});
 assert.deepEqual(evaluate(i,[earlier,old]).evidence.map(e=>e.id),[old.id,earlier.id]);
});
test('coach envelope, manual choice and already recorded effort are protected',()=>{
 const i=plan(),rows=[prior(i,'2026-11-20',[105,105],[6,6],{planMode:'coached',programId:'p'}),prior(i,'2026-11-25',[105,105],[6,6],{planMode:'coached',programId:'p'})];
 assert.equal(evaluate(i,rows,{planMode:'coached',programId:'p'}).reason,'plan-limit');
 i.results[0].weightSource='manual';assert.equal(evaluate(i,[prior(i,'2026-11-20')]).weight,null);
 delete i.results[0].weightSource;i.results[0].actualRpe=8;assert.equal(evaluate(i,[]).weight,null);
});
test('action overview shares the multi-session estimate and withholds stale saved automatic references',()=>{
 const i=plan(),s=current(i);
 assert.equal(workoutActionState(s,[prior(i,'2026-11-20'),prior(i,'2026-11-25')]).reference.weight,102.5);
 i.results[0]={done:true,amount:5,weight:100,actualRpe:9};i.results[1]={done:false,amount:5,weight:105,weightSource:'automatic',actualRpe:null};s.completedSets=1;
 assert.equal(workoutActionState(s,[]).reference,null);
});
test('opening estimate follows the active first-set range, including coached overrides and high reps',()=>{
 const coached={planMode:'coached',programId:'p'};
 const i={...plan(8),setReps:[{min:4,max:6},{min:8,max:8}]};
 const rows=['2026-11-20','2026-11-25'].map(day=>prior(i,day,[100,100],[6,6],coached));
 for(const row of rows)row.items[0].results[0].amount=6;
 for(const amount of [3,7,8,20,null,4.5]){
  i.results[0].amount=amount;
  assert.equal(evaluate(i,rows,coached).weight,null);
  assert.equal(workoutActionState(current(i,coached),rows).reference,null);
 }
 for(const amount of [4,5,6]){
  i.results[0].amount=amount;
  assert.equal(evaluate(i,rows,coached).weight,102.5);
 }
 const high=plan(15),history=[prior(high,'2026-11-20'),prior(high,'2026-11-25')];
 high.results[0].amount=16;
 assert.equal(evaluate(high,history).weight,null);
 high.results[0].amount=15;
 assert.equal(evaluate(high,history).weight,102.5);
});
test('rep autosave and reload recheck opening eligibility before a manual choice without changing the plan',async t=>{
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8});
 for(let n=0;n<2;n++){
  let h=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  for(let j=0;j<2;j++)h=await f.training.patch(client.userId,{id:h.id,version:h.version,action:'set',exerciseId:'goblet',setIndex:j,done:true,amount:5,weight:100,actualRpe:6});
  await f.training.patch(client.userId,{id:h.id,version:h.version,action:'finish',after:0});
  await new Promise(resolve=>setTimeout(resolve,5));
 }
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const feed=await f.training.feed(client.userId),trend=sessionOpeningLoad(feed.active.items[0],feed.active,feed.history);
 assert.equal(trend.weight,102.5);assert.equal(trend.evidence.length,2);assert.equal(feed.active.items[0].results[0].weight,100);
 // An in-progress rep edit can be saved before the trainee chooses a weight.
 for(const amount of [20,5]){
  const item=s.items[0];
  const edit=setAutosaveAction(item,0,{...item.results[0],amount,targetRpe:8});
  s=await f.training.patch(client.userId,{id:s.id,version:s.version,...edit});
  const {active,history}=await f.training.feed(client.userId);
  const updated=sessionOpeningLoad(active.items[0],active,history);
  assert.equal(updated.weight,amount===20?null:102.5);
  assert.equal(workoutActionState(active,history).reference?.weight??null,updated.weight);
  assert.equal(active.items[0].results[0].weight,100);
  assert.equal(active.items[0].results[0].done,false);
 }
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:false,amount:5,weight:trend.weight,weightSource:'manual'});
 const saved=(await f.training.feed(client.userId)).active.items[0];assert.equal(saved.results[0].weight,102.5);assert.equal(saved.results[0].done,false);assert.equal(saved.results[0].weightSource,'manual');assert.equal((await f.training.getPlan(client.userId))[0].weight,100);
});
test('fractional loads round toward the prior load and never exceed the per-workout bound',()=>{
 const i={...plan(),weight:.001};
 const rows=[prior(i,'2026-11-20',[.001,.001]),prior(i,'2026-11-25',[.001,.001])];
 assert.equal(evaluate(i,rows).weight,.001);
 const d=plan();const r=evaluate(d,[prior(d,'2026-11-20',[97.1234,97.1234]),prior(d,'2026-11-25',[97.1234,97.1234])]);
 assert.ok(r.weight>=97.1234&&r.weight<=97.1234*1.025);
});

test('three declining high-rep sets block a higher opening load in the editor and guide',()=>{
 const coached={planMode:'coached',programId:'p'};
 const i={...plan(15),sets:3,weight:40,results:Array.from({length:3},()=>({done:false,amount:15,weight:40,actualRpe:null}))};
 const active=current(i,coached);
 const older=prior(i,'2026-11-20',[40,40,40],[6,6,6],coached);
 const latest=prior(i,'2026-11-25',[40,40,40],[6,6.5,7],coached);
 const history=[latest,older];
 const check=expected=>{
  assert.equal(nextLoad(latest.items[0],latest).weight,expected);
  assert.equal(progressionProposal(i,'p',{active:null,history}).weight,expected);
  assert.equal(sessionOpeningLoad(i,active,history).weight,expected);
  assert.equal(workoutActionState(active,history).reference.weight,expected);
 };
 check(40);
 latest.items[0].results[2].actualRpe=6;
 check(40.75);
 latest.items[0].results[2].actualRpe=9;
 check(39.5);
 latest.items[0].results[2].actualRpe=7;
 i.results[0].weight=39.375;i.results[0].weightSource='manual';
 assert.equal(sessionOpeningLoad(i,active,history).weight,null);
 assert.equal(workoutActionState(active,history).reference,null);
 assert.equal(i.results[0].weight,39.375);
});

test('only the final three comparable high-rep sets veto an otherwise supported opening increase',()=>{
 const base=plan(15);
 const i={...base,sets:4,results:Array.from({length:4},()=>({...base.results[0]}))};
 const older=prior(i,'2026-11-20',[100,100,100,100],[6,6,6,6]);
 const latest=prior(i,'2026-11-25',[100,100,99,98],[6,6,6,6]);
 assert.equal(evaluate(i,[older,latest]).weight,100);
 latest.items[0].results[3].weight=99;
 assert.equal(evaluate(i,[older,latest]).weight,102.5);
 older.items[0].results[2].actualRpe=6.5;
 older.items[0].results[3].actualRpe=7;
 assert.equal(evaluate(i,[older,latest]).weight,100);
});

for(const [reps,lastWeight,lastEffort] of [[15,40,7],[8,37.5,6.5]])
test('corrected effort at '+reps+' reps carries through history to the next workout',async t=>{
 const f=platform(t);await f.connect();
 const owner=client.userId;
 await f.training.savePlan(owner,{...defaultPrescription('goblet'),sets:3,reps,weight:40,targetRpe:8});
 const start=()=>f.training.start(owner,{requestId:randomUUID(),before:0});
 for(const correct of [false,true]){
  let s=await start();
  const report=(setIndex,actualRpe)=>f.training.patch(owner,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex,done:true,amount:reps,weight:setIndex===2?lastWeight:40,actualRpe});
  s=await report(0,6);s=await report(1,6.5);s=await report(2,6);
  if(correct)s=await report(2,lastEffort);
  await f.training.patch(owner,{id:s.id,version:s.version,action:'finish',after:0});
  await new Promise(resolve=>setTimeout(resolve,5));
 }
 const s=await start();
 const {active,history}=await f.training.feed(owner);
 assert.equal(history.length,2);
 assert.deepEqual(history[0].items[0].results.map(r=>r.actualRpe),[6,6.5,lastEffort]);
 assert.deepEqual(history[0].items[0].results.map(r=>r.weight),[40,40,lastWeight]);
 assert.equal(sessionOpeningLoad(active.items[0],active,history).weight,40);
 assert.equal(workoutActionState(active,history).reference.weight,40);
 await f.training.patch(owner,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:false,amount:reps,weight:39.375,weightSource:'manual'});
 const saved=await f.training.feed(owner);
 assert.equal(workoutActionState(saved.active,saved.history).reference,null);
 assert.equal(saved.active.items[0].results[0].weight,39.375);
 assert.equal((await f.training.getPlan(owner))[0].weight,40);
});

test('rising actual effort at the same load, reps and target holds progress and the coach proposal',()=>{
 const coached={planMode:'coached',programId:'p'};
 const base=plan(8),i={...base,sets:3,results:Array.from({length:3},()=>({...base.results[0]}))};
 const latest=prior(i,'2026-11-25',[100,100,100],[6,6.5,7],coached);
 const source=latest.items[0];
 const check=expected=>{
  assert.equal(nextLoad(source,latest).weight,expected);
  assert.equal(progressionProposal(i,'p',{active:null,history:[latest]}).weight,expected);
 };
 const fourth={...source,sets:4,results:[...source.results,i.results[0]]};
 assert.equal(nextSetLoad(fourth,2,current(fourth),0).fatigueLimited,true);
 check(100);
 source.results[2].actualRpe=6.5;
 check(102.5);
 source.results[2].actualRpe=9;
 check(97.5);
});

test('the opening guide follows corrections to the last three equal working sets without replacing manual weight',()=>{
 const base=plan(8),i={...base,sets:4,results:Array.from({length:4},()=>({...base.results[0]}))};
 const active=current(i);
 const older=prior(i,'2026-11-20',[100,100,100,100],[6,6,6,6]);
 const latest=prior(i,'2026-11-25',[100,100,100,100],[6,6,6.5,7]);
 const history=[latest,older];
 const check=expected=>{
  assert.equal(sessionOpeningLoad(i,active,history).weight,expected);
  assert.equal(workoutActionState(active,history).reference?.weight??null,expected);
 };
 check(100);
 latest.items[0].results[3].actualRpe=6;
 check(102.5);
 older.items[0].results[2].actualRpe=6.5;
 older.items[0].results[3].actualRpe=7;
 check(100);
 latest.items[0].results[3].actualRpe=9;
 check(97.5);
 Object.assign(i.results[0],{weight:101.125,weightSource:'manual'});
 check(null);
 assert.equal(i.results[0].weight,101.125);
});

test('planned effort ramps and differing rep counts are not repeated identical work',()=>{
 const base=plan(8),i={...base,sets:3,results:Array.from({length:3},()=>({...base.results[0]}))};
 const rows=['2026-11-20','2026-11-25'].map(day=>prior(i,day,[100,100,100],[6,6.5,7]));
 for(const item of [i,...rows.map(row=>row.items[0])])item.targetRpes=[7,7.5,8];
 assert.equal(evaluate(i,rows).weight,102.5);
 assert.equal(nextLoad(rows[0].items[0],rows[0]).weight,102.5);
 for(const item of [i,...rows.map(row=>row.items[0])])item.targetRpes=[8,8,8];
 for(const row of rows)row.items[0].results[2].amount=9;
 assert.equal(evaluate(i,rows).weight,102.5);
 assert.equal(nextLoad(rows[0].items[0],rows[0]).weight,102.5);
});

test('falling loads at unchanged reps and effort hold the next opening after a correction',()=>{
 const base=plan(8),i={...base,sets:3,results:Array.from({length:3},()=>({...base.results[0]}))};
 const active=current(i),older=prior(i,'2026-11-20',[100,100,100],[6,6,6]);
 const latest=prior(i,'2026-11-25',[100,97.5,95],[6,6,6]);
 const history=[latest,older],source=latest.items[0];
 const check=expected=>{
  assert.equal(sessionOpeningLoad(i,active,history).weight,expected);
  assert.equal(workoutActionState(active,history).reference?.weight??null,expected);
 };
 const fourth={...source,sets:4,results:[...source.results,i.results[0]]};
 assert.equal(nextSetLoad(fourth,2,current(fourth),0).fatigueLimited,true);
 check(100);
 source.results[2].weight=97.5;
 check(102.5);
 source.results[2].actualRpe=6.5;
 check(100);
 source.results[2].actualRpe=9;
 check(97.5);
 Object.assign(i.results[0],{weight:101.125,weightSource:'manual'});
 check(null);
 assert.equal(i.results[0].weight,101.125);
});

test('the opening guide compares both transitions and respects different targets and counts',()=>{
 const base=plan(8),i={...base,sets:3,results:Array.from({length:3},()=>({...base.results[0]}))};
 const older=prior(i,'2026-11-20',[100,100,97.5],[6,6.5,6.5]);
 const latest=prior(i,'2026-11-25',[100,100,100],[6,6,6]);
 const rows=[latest,older];
 assert.equal(evaluate(i,rows).weight,100);
 older.items[0].results[2].actualRpe=6;
 assert.equal(evaluate(i,rows).weight,102.5);
 older.items[0].results[2].actualRpe=6.5;
 for(const item of [i,...rows.map(row=>row.items[0])])item.targetRpes=[7,7.5,8];
 assert.equal(evaluate(i,rows).weight,102.5);
 for(const item of [i,...rows.map(row=>row.items[0])])item.targetRpes=[8,8,8];
 older.items[0].results[2].amount=9;
 assert.equal(evaluate(i,rows).weight,102.5);
});
