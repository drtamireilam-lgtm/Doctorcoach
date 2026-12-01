import test from 'node:test';import assert from 'node:assert/strict';
import {progressMuscleMap} from '../lib/progress-muscle-map.ts';
const current={start:'2026-11-24',end:'2026-11-30'},previous={start:'2026-11-17',end:'2026-11-23'};
const item=(exerciseId,done,extra={})=>({exerciseId,name:exerciseId,sets:3,dayId:'1',unit:'reps',results:Array.from({length:3},(_,i)=>({done:i<done,amount:8,weight:40})),...extra});
const session=(id,date,items,extra={})=>({id,status:'completed',version:1,startedAt:date+'T10:00:00Z',finishedAt:date+'T11:00:00Z',items,...extra});
const group=(r,id)=>r.groups.find(g=>g.id===id);
test('groups count each completed working set once per region at highest authored role',()=>{
 const r=progressMuscleMap([session('a','2026-11-30',[item('barbell-bench',2),item('front-squat',3),item('barbell-bench',3,{workoutSection:'warmup'}),item('barbell-bench',3,{cardio:{activityId:'walk'}})])],current,previous,true,true);
 assert.equal(r.current.workingSets,5);assert.equal(r.current.mappedSets,5);
 assert.equal(group(r,'chest').counts.primary,2);assert.equal(group(r,'quads').counts.primary,3,'quadriceps has multiple mapped muscles but each set counts once');
 assert.equal(group(r,'arms').counts.secondary,2);assert.equal(group(r,'chest').primaryChange,2);
});
test('same-length periods use performed date, latest version, and exclude future or cancelled records',()=>{
 const h=[session('a','2026-11-29',[item('barbell-bench',3)]),session('a','2026-11-29',[item('barbell-bench',1)],{version:2}),session('older','2026-11-20',[item('barbell-bench',2)]),session('retro','2026-12-02',[item('barbell-bench',1)],{retrospective:{source:'free',date:'2026-11-24'}}),session('future','2026-12-01',[item('barbell-bench',3)]),session('cancel','2026-11-30',[item('barbell-bench',3)],{status:'cancelled'})];
 const r=progressMuscleMap(h,current,previous,true,true);
 assert.equal(r.current.sessions,2);assert.equal(r.previous.sessions,1);assert.equal(group(r,'chest').counts.primary,2);assert.equal(group(r,'chest').primaryChange,0);
});
test('unmapped or malformed history and truncated periods never imply full comparison',()=>{
 const r=progressMuscleMap([session('a','2026-11-30',[item('barbell-bench',2),item('custom-unknown',1)])],current,previous,true,true);
 assert.equal(r.current.workingSets,3);assert.equal(r.current.unmappedSets,1);assert.equal(r.current.mappedSets,2);assert.equal(r.comparable,false);assert.equal(group(r,'chest').primaryChange,null);
 const invalid=progressMuscleMap([session('bad','2026-11-30',[item('barbell-bench',2,{results:[null]})])],current,previous,true,true);
 assert.equal(invalid.current.result.invalidResults,1);assert.equal(invalid.comparable,false);
 assert.equal(progressMuscleMap([],current,previous,false,true).comparable,false);
});
test('an empty period reports no mapped work and does not invent muscles',()=>{
 const r=progressMuscleMap([],current,previous,true,true);
 assert.equal(r.current.mappedSets,0);assert.ok(r.groups.every(g=>Object.values(g.counts).every(n=>n===0)));
});
