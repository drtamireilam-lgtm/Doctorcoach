import test from 'node:test';
import assert from 'node:assert/strict';
import {workoutGuideState,workoutGuideVisibility} from '../lib/first-workout-guide.ts';
import {workoutSetAnchor,workoutWarmupAnchor} from '../lib/workout-navigation.ts';
const set=(done=false)=>({done,amount:10,weight:20,actualRpe:8});
const item=(over={})=>({exerciseId:'bench',occurrenceId:'slot',name:'Synthetic exercise',unit:'reps',sets:2,reps:10,weight:20,notes:'',results:[set(),set()],...over});
const session=(items,completedSets=0,plannedSets=items.filter(i=>!i.cardio).reduce((n,i)=>n+i.results.length,0))=>({id:'synthetic-1',status:'active',items,plannedSets,completedSets,version:1});
test('record phase follows the first uncompleted persisted set, not prefilled values',()=>{
 const s=session([item()]);const before=structuredClone(s);
 const guide=workoutGuideState(s);assert.equal(guide.phase,'record');assert.equal(guide.target.kind,'set');assert.equal(guide.target.index,0);assert.equal(guide.target.anchor,workoutSetAnchor(s.id,s.items[0],0));assert.equal(guide.canFinish,false);
 assert.deepEqual(s,before);
 s.items[0].results[0].done=true;s.completedSets=1;
 const next=workoutGuideState(s);assert.equal(next.phase,'continue');assert.equal(next.target.index,1);assert.equal(next.canFinish,true);
 s.items[0].results[1].done=true;s.completedSets=2;
 const finish=workoutGuideState(s);assert.equal(finish.phase,'finish');assert.equal(finish.target,null);assert.equal(finish.canFinish,true);
});
test('an optional warm-up is explained without implying a completed working set or blocking finish',()=>{
 const i=item({warmupResults:[set(),set()]});const s=session([i]);
 assert.equal(workoutGuideState(s).target.kind,'warmup');assert.equal(workoutGuideState(s).target.anchor,workoutWarmupAnchor(s.id,i,0));
 i.warmupResults[0].done=true;
 const warmup=workoutGuideState(s);assert.equal(warmup.phase,'continue');assert.equal(warmup.canFinish,false);assert.equal(warmup.target.index,1);
 i.results[0].done=true;s.completedSets=1;assert.equal(workoutGuideState(s).target.kind,'set');assert.equal(workoutGuideState(s).target.index,1);
});
test('cardio is not a resistance set and elapsed time is not recorded completion',()=>{
 const i=item({exerciseId:'cardio:walk',cardio:{activityId:'walk'},results:[],cardioResult:{status:'running',elapsedSeconds:120}});
 const s=session([i]);assert.equal(workoutGuideState(s).target.kind,'cardio');assert.equal(workoutGuideState(s).canFinish,false);
 i.cardioResult.status='completed';assert.equal(workoutGuideState(s).phase,'finish');assert.equal(workoutGuideState(s).canFinish,true);
});
test('mixed workout guidance follows existing visual section ordering and leaves partial finish available',()=>{
 const lower=item({exerciseId:'goblet',occurrenceId:'lower'});
 const prep=item({exerciseId:'balance',occurrenceId:'prep',workoutSection:'warmup',unit:'seconds'});
 const s=session([lower,prep]);assert.equal(workoutGuideState(s).target.item,prep);
 prep.results.forEach(r=>r.done=true);s.completedSets=2;
 assert.equal(workoutGuideState(s).target.item,lower);assert.equal(workoutGuideState(s).canFinish,true);
});
test('no target or incomplete server data never invents a completed summary',()=>{
 const s=session([],0,0);assert.deepEqual(workoutGuideState(s),{phase:'review',target:null,hasRecorded:false,canFinish:false});
});
test('first workout opens by default; an experienced user or dismissed session does not force the guide',()=>{
 assert.equal(workoutGuideVisibility(null,0),true);assert.equal(workoutGuideVisibility(null,1),false);
 assert.equal(workoutGuideVisibility('hide',0),false);assert.equal(workoutGuideVisibility('show',2),true);
 assert.equal(workoutGuideVisibility('unexpected',0),true);assert.equal(workoutGuideVisibility('unexpected',2),false);
});
