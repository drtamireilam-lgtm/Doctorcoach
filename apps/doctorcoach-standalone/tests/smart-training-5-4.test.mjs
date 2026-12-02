import test from 'node:test';
import assert from 'node:assert/strict';
import {trainingDeloadSignal} from '../lib/training-deload.ts';
import {sessionOpeningLoad} from '../lib/session-opening-load.ts';
import {platform,client} from './platform-db.mjs';
import {randomUUID} from 'node:crypto';
import {defaultPrescription} from '../lib/training.ts';
const plan=(reps=5)=>({...defaultPrescription('goblet'),occurrenceId:'slot',name:'test',sets:2,reps,weight:100,targetRpe:8,results:Array.from({length:2},()=>({done:false,amount:reps,weight:100,actualRpe:null}))});
const current=(i=plan(),over={})=>({id:'active',status:'active',planMode:'self',programId:null,startedAt:'2026-12-02T10:00:00Z',finishedAt:null,before:0,after:null,items:[i],...over});
const prior=(i,day,weights=[100,100],efforts=[9,9],over={})=>({...current(i),id:day,status:'completed',startedAt:day+'T08:00:00Z',finishedAt:day+'T09:00:00Z',after:0,items:[{...i,results:weights.map((weight,n)=>({done:true,amount:i.reps,weight,actualRpe:efforts[n]}))}],...over});
const dates=['2026-11-09','2026-11-16','2026-11-23','2026-11-30'];
const rows=(i,efforts=[9,9])=>dates.map(day=>prior(i,day,[100,100],efforts));
const evaluate=(i,history,over={})=>trainingDeloadSignal(i,current(i,over),history);
test('four hard, comparable workouts identify plateau; evidence is chronological and input immutable',()=>{
 const i=plan(),h=rows(i),snapshot=JSON.stringify([i,h]);
 const signal=evaluate(i,[h[2],h[0],h[3],h[1]]);
 assert.equal(signal.kind,'plateau');assert.equal(signal.spanDays,21);assert.deepEqual(signal.evidence.map(e=>e.id),dates);
 assert.deepEqual(signal.evidence[0],{id:dates[0],day:dates[0],sets:2,minWeight:100,maxWeight:100,reps:10,meanRpe:9,hardSets:2});
 assert.equal(JSON.stringify([i,h]),snapshot);
 assert.notEqual(sessionOpeningLoad(i,current(i),h).reason,'increase');
});
test('same performance at target or easier is not stagnation; recent improvement blocks signal',()=>{
 const i=plan();
 for(const effort of [6,8,8.5])assert.equal(evaluate(i,rows(i,[effort,effort])),null);
 const h=rows(i);h[3].items[0].results[0].weight=102;assert.equal(evaluate(i,h),null);
 h[3].items[0].results[0].weight=100;h[3].items[0].results[0].actualRpe=8.5;assert.equal(evaluate(i,h),null);
});
test('declining performance at repeated hard effort and same rep count triggers decline',()=>{
 const i=plan(15);const h=dates.map((day,n)=>prior(i,day,[100-2*n,100-n],[9,9]));
 assert.equal(evaluate(i,h).kind,'decline');assert.equal(evaluate(i,h).evidence[3].minWeight,94);
 h[3].items[0].results[0].amount=14;assert.equal(evaluate(i,h),null);
});
test('repeated shortfalls with declining reps can trigger decline, but load/reps tradeoff cannot',()=>{
 const i=plan(8),h=rows(i,[8,8]);h.forEach((s,n)=>s.items[0].results.forEach(r=>r.amount=8-n));
 assert.equal(evaluate(i,h).kind,'decline');
 h[3].items[0].results[0].weight=105;assert.equal(evaluate(i,h),null);
});
test('four distinct recent days, minimum 14-day span; stale, future, duplicate and ambiguous data excluded',()=>{
 const i=plan(),h=rows(i);
 assert.equal(evaluate(i,h.slice(1)),null);
 assert.equal(evaluate(i,['2026-11-26','2026-11-27','2026-11-28','2026-11-29'].map(day=>prior(i,day))),null);
 assert.equal(evaluate(i,h,{startedAt:'2026-12-25T10:00:00Z'}),null);
 assert.equal(evaluate(i,[...h,h[1]]),null);
 assert.equal(evaluate(i,[...h,{...h[2],id:'other',finishedAt:'2026-11-23T11:00:00Z'}]),null);
 assert.equal(evaluate(i,[...h,prior(i,'2026-12-03')]).kind,'plateau');
});
test('no skipping over latest incomplete data, changed dose, occurrence, side, program or pain',()=>{
 const i=plan();
 for(const change of [r=>r.done=false,r=>r.actualRpe=null,r=>r.weight=null,r=>r.painDuring=2]){
  const h=rows(i);change(h[3].items[0].results[0]);assert.equal(evaluate(i,h),null);
 }
 for(const patch of [{after:null},{before:2},{followup:{pain:1}},{programId:'foreign'}]){
  const h=rows(i);Object.assign(h[3],patch);assert.equal(evaluate(i,h),null);
 }
 for(const patch of [{restSeconds:180},{weight:101},{side:'left'},{swappedFrom:'other'},{occurrenceId:'different'},{targetRpe:9}]){
  const h=rows(i);Object.assign(h[3].items[0],patch);assert.equal(evaluate(i,h),null);
 }
 assert.equal(evaluate(i,rows(i),{before:1}),null);
});
test('retrospective performed dates determine ordering, ambiguous chronology and free workouts do not support advice',()=>{
 const i=plan(),h=rows(i);
 h[0].finishedAt='2026-12-01T09:00:00Z';h[0].retrospective={source:'program',date:dates[0],performedAt:null};
 assert.equal(evaluate(i,h).kind,'plateau');
 h[0].retrospective.source='free';assert.equal(evaluate(i,h),null);
 h[0].retrospective.source='program';h[0].retrospective.performedAt='2026-12-01T09:00:00Z';assert.equal(evaluate(i,h),null);
});
test('completed workout summary includes saved current performance exactly once and no future workouts',()=>{
 const i=plan(),h=rows(i),saved=h[3];
 assert.equal(trainingDeloadSignal(saved.items[0],saved,h).kind,'plateau');
 assert.equal(trainingDeloadSignal(saved.items[0],saved,[...h,prior(i,'2026-12-01')]).kind,'plateau');
 assert.equal(trainingDeloadSignal(saved.items[0],saved,h.slice(0,2)),null);
 saved.items[0].results[0].done=false;assert.equal(trainingDeloadSignal(saved.items[0],saved,h),null);
});
test('coached sessions are isolated; a partial or unsupported exercise never generates a signal',()=>{
 const i=plan(),h=rows(i).map(s=>({...s,planMode:'coached',programId:'A'}));
 assert.equal(evaluate(i,h,{planMode:'coached',programId:'A'}).kind,'plateau');
 assert.equal(evaluate(i,h,{planMode:'coached',programId:'B'}),null);
 assert.equal(evaluate({...i,exerciseId:'assisted-pull-up'},h,{planMode:'coached',programId:'A'}),null);
 assert.equal(evaluate({...i,sets:3},h,{planMode:'coached',programId:'A'}),null);
});

test('persisted workout history yields a read-only signal, with plan and unfinished set intact',async t=>{
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8});
 for(const day of dates){
  let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  for(let j=0;j<2;j++)s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:j,done:true,amount:5,weight:100,actualRpe:9});
  await f.training.patch(client.userId,{id:s.id,version:s.version,action:'finish',after:0});
  f.sql.prepare('UPDATE training_sessions SET started_at=?,finished_at=? WHERE id=?').run(day+'T08:00:00.000Z',day+'T09:00:00.000Z',s.id);
 }
 const savedFeed=await f.training.feed(client.userId),saved=savedFeed.history[0];
 assert.equal(trainingDeloadSignal(saved.items[0],saved,savedFeed.history).kind,'plateau');
 const s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 f.sql.prepare('UPDATE training_sessions SET started_at=? WHERE id=?').run('2026-12-02T10:00:00.000Z',s.id);
 const feed=await f.training.feed(client.userId),before=JSON.stringify(feed),prescribed=JSON.stringify(await f.training.getPlan(client.userId));
 const signal=trainingDeloadSignal(feed.active.items[0],feed.active,feed.history);
 assert.equal(signal.kind,'plateau');
 assert.equal(JSON.stringify(await f.training.feed(client.userId)),before);
 assert.equal(JSON.stringify(await f.training.getPlan(client.userId)),prescribed);
 assert.equal(feed.active.items[0].results[0].done,false);
 assert.equal(feed.active.items[0].results[0].weight,100);
});
