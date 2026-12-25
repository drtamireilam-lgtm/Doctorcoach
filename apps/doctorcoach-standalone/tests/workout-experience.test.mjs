import test from 'node:test';
import assert from 'node:assert/strict';
import {previousSetPerformance} from '../lib/workout-experience.ts';
const item={exerciseId:'bench',occurrenceId:'row-1',dayId:'1',unit:'reps',results:[{done:true,weight:40,amount:8,actualRpe:8}]};
const active={id:'active',status:'active',planMode:'coached',programId:'p',startedAt:'2026-10-30T10:00:00Z'};
const prior={...active,id:'prior',status:'completed',finishedAt:'2026-10-29T11:00:00Z',items:[item]};
test('previous performance matches the actual occurrence, assignment and completed set only',()=>{
 assert.equal(previousSetPerformance(item,0,active,[prior]).weight,40);
 for(const patch of [{programId:'other'},{status:'cancelled'},{finishedAt:'2026-10-31T11:00:00Z'},{planMode:'self'}])assert.equal(previousSetPerformance(item,0,active,[{...prior,...patch}]),null);
 assert.equal(previousSetPerformance({...item,occurrenceId:'row-2'},0,active,[prior]),null);
 assert.equal(previousSetPerformance(item,1,active,[prior]),null);
});

test('previous set is withheld on tied or unknown times and ordered by instant across offsets',()=>{
 const other={...prior,id:'other',items:[{...item,results:[{...item.results[0],weight:50}]}]};
 for(const performedAt of [null,'2026-10-29T13:00:00+02:00']){
  const retro={...other,retrospective:{date:'2026-10-29',performedAt}};
  for(const rows of [[prior,retro],[retro,prior]])assert.equal(previousSetPerformance(item,0,active,rows),null);
 }
 const earlier={...other,finishedAt:'2026-10-29T12:00:00+02:00'};
 assert.equal(previousSetPerformance(item,0,active,[earlier,prior]).weight,40);
 const today={...other,retrospective:{date:'2026-10-30',performedAt:null},finishedAt:'2026-10-29T22:00:00Z'};
 assert.equal(previousSetPerformance(item,0,active,[today,prior]),null);
});

test('changing custom equipment under the same ID cannot carry a prior load or create records',async()=>{
 const {workoutActionState}=await import('../lib/workout-action-state.ts');
 const {workoutFinishSummary}=await import('../lib/workout-finish.ts');
 const {openingSetLoad}=await import('../lib/set-load.ts');
 const id='custom-00000000-0000-4000-8000-000000000001';
 const old={...item,name:'Row',exerciseId:id,sets:1,reps:8,weight:40,targetRpe:9,customExercise:{id,name:'Row',equipment:'cable'}};
 const history=[{...prior,items:[old],before:0,after:0}];
 const changed={...old,customExercise:{...old.customExercise,equipment:'machine'},results:[{...old.results[0],done:false,actualRpe:null}]};
 const current={...active,before:0,after:null,items:[changed]};
 const snapshot=structuredClone({history,current});
 assert.equal(previousSetPerformance(changed,0,current,history),null);
 assert.equal(workoutActionState(current,history).previous,null);
 assert.equal(openingSetLoad(changed,history,current).weight,null);
 const finished={...current,status:'completed',finishedAt:'2026-10-30T11:00:00Z',after:0,items:[{...changed,results:[{...old.results[0],weight:50}]}]};
 const summary=workoutFinishSummary(finished,history);
 assert.equal(summary.recordCount,0);
 assert.equal(summary.comparisons[0].prior,null);
 assert.equal(summary.volumeKg,400);
 assert.deepEqual({history,current},snapshot);
 const matched=[{...history[0],items:[{...old,customExercise:structuredClone(changed.customExercise)}]}];
 assert.equal(workoutActionState(current,matched).previous.weight,40);
 assert.equal(workoutFinishSummary(finished,matched).recordCount,2);
});

test('opening references cannot transfer loads across sides, days or a substitution',async()=>{
 const {openingSetLoad}=await import('../lib/set-load.ts');
 const old={...item,sets:1,reps:8,weight:40,targetRpe:8,side:'left'};
 const past={...prior,before:0,after:0,items:[old]};
 assert.equal(openingSetLoad(old,[past]).weight,40);
 assert.equal(openingSetLoad({...old,load:{basis:'total',sourceUnit:'kg',sourceValue:40}},[past]).weight,40);
 for(const patch of [{side:'right'},{dayId:'2'},{swappedFrom:'squat'},{workoutSection:'warmup'},{load:{basis:'total',sourceUnit:'lb',sourceValue:40/0.45359237}},{load:{basis:'per-side',sourceUnit:'kg',sourceValue:40}}]){
  assert.equal(openingSetLoad({...old,...patch},[past]).weight,null,JSON.stringify(patch));
  assert.equal(openingSetLoad(old,[{...past,items:[{...old,...patch}]}]).weight,null,JSON.stringify(patch));
 }
});

test('explicit total and both sides still match legacy defaults in previous performance and finish',async()=>{
 const {workoutFinishSummary}=await import('../lib/workout-finish.ts');
 const execution={...item,side:'both',load:{basis:'total',sourceUnit:'kg',sourceValue:40}};
 assert.equal(previousSetPerformance(execution,0,active,[prior]).weight,40);
 assert.equal(workoutFinishSummary({...active,items:[execution]},[prior]).comparisons[0].prior.weight,40);
});
