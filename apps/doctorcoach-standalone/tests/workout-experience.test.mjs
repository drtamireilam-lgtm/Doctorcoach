import test from 'node:test';
import assert from 'node:assert/strict';
import {workoutActionState} from '../lib/workout-action-state.ts';
import {sessionOpeningLoad} from '../lib/session-opening-load.ts';
import {openingSetLoad} from '../lib/set-load.ts';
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
 const {workoutFinishSummary}=await import('../lib/workout-finish.ts');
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

function openingFixture(){
 const exercise={...item,name:'Bench',sets:1,reps:5,weight:100,targetRpe:8,results:[{done:false,amount:5,weight:100,actualRpe:null}]};
 const current={...active,before:0,after:null,items:[exercise]};
 const row=(id,finishedAt,actualRpe=7)=>({...prior,id,startedAt:finishedAt,finishedAt,before:0,after:0,
  items:[{...exercise,results:[{done:true,amount:5,weight:100,actualRpe}]}]});
 const older=[row('a','2026-10-25T10:00:00Z'),row('b','2026-10-26T10:00:00Z')];
 return {exercise,current,row,older};
}

test('an opening load cannot skip an uncertain workout at the active start',()=>{
 const {exercise,current,row,older}=openingFixture();
 const tied={...row('tie','2026-10-30T12:00:00+02:00',9),after:3};
 for(const conflict of [tied,{...tied,retrospective:{date:'2026-10-30',performedAt:null}}]){
  for(const rows of [[...older,conflict],[conflict,...older]]){
   assert.equal(sessionOpeningLoad(exercise,current,rows).reason,'ambiguous');
   assert.equal(workoutActionState(current,rows).reference,null);
   assert.equal(openingSetLoad(exercise,rows,current).weight,null);
  }
 }
 for(const change of [{programId:'other'},{finishedAt:'2026-10-30T10:00:01Z'},{status:'cancelled'}]){
  const rows=[{...tied,...change},...older];
  assert.equal(workoutActionState(current,rows).reference.weight,102.5);
  assert.equal(openingSetLoad(exercise,rows,current).weight,102.5);
 }
});

test('opening references use performed time after late entry, independent of input order',()=>{
 const {exercise,current,row,older}=openingFixture();
 const late={...row('late','2026-10-30T09:50:00Z'),retrospective:{date:'2026-10-24',performedAt:null}};
 const hard=row('hard','2026-10-30T09:00:00Z',9);
 for(const rows of [[late,...older,hard],[hard,...older,late]]){
  const copy=structuredClone(rows);
  assert.equal(openingSetLoad(exercise,rows,current).weight,97.5);
  assert.equal(openingSetLoad(exercise,rows).weight,97.5);
  assert.equal(workoutActionState(current,rows).reference.weight,97.5);
  assert.deepEqual(rows,copy);
  const tie={...late,retrospective:{date:'2026-10-30',performedAt:'2026-10-30T11:00:00+02:00'}};
  assert.equal(openingSetLoad(exercise,[hard,tie],current).weight,null);
  assert.equal(openingSetLoad(exercise,[hard,hard],current).weight,null);
 }
 exercise.results[0].weightSource='manual';
 exercise.results[0].weight=96.375;
 assert.equal(workoutActionState(current,[hard]).reference,null);
 assert.equal(openingSetLoad(exercise,[hard],current).weight,null);
 assert.equal(exercise.results[0].weight,96.375);
});

test('UTC database times keep the guide and the previous set aligned across device zones',()=>{
 const before=process.env.TZ;
 try{
  const {exercise,current,row,older}=openingFixture();
  for(const zone of ['America/New_York','Asia/Jerusalem','UTC']){
   process.env.TZ=zone;
   for(const [start,finish] of [['2026-10-30T10:00:00Z','2026-10-30 09:00:00'],['2026-10-30 10:00:00','2026-10-30T09:00:00Z']]){
    const rows=[row('hard',finish,9),...older];
    const session={...current,startedAt:start};
    const guide=workoutActionState(session,rows);
    assert.equal(guide.previous.actualRpe,9);
    assert.equal(guide.reference.weight,97.5);
    assert.equal(openingSetLoad(exercise,rows,session).weight,97.5);
   }
  }
 }finally{
  if(before===undefined)delete process.env.TZ;
  else process.env.TZ=before;
 }
});

test('unplaced completed sets cannot expose a stale previous weight or manufacture a record',async()=>{
 const {workoutFinishSummary}=await import('../lib/workout-finish.ts');
 const weighted=weight=>({...item,results:[{...item.results[0],weight}]});
 const current={...active,items:[{...item,results:[{done:false}]}]};
 const finished={...active,status:'completed',finishedAt:'2026-10-30T11:00:00Z',items:[weighted(50)]};
 const other={...prior,id:'unknown',startedAt:'2026-10-29T12:00:00Z',finishedAt:null,items:[weighted(60)]};
 for(const patch of [{},{finishedAt:'invalid'},{finishedAt:prior.finishedAt,retrospective:{date:'2026-09-31',performedAt:null}}]){
  const unknown={...other,...patch};
  for(const rows of [[prior,unknown],[unknown,prior]]){
   const summary=workoutFinishSummary(finished,rows);
   assert.equal(summary.recordCount,0);
   assert.equal(summary.comparisons[0].orderUnknown,true);
   assert.equal(summary.comparisons[0].prior,null);
   assert.equal(summary.volumeKg,400);
   assert.equal(workoutActionState(current,rows).previous,null);
   assert.equal(previousSetPerformance(item,0,current,rows),null);
  }
 }
 for(const patch of [{programId:'other'},{planMode:'self'},{status:'cancelled'},{items:[{...item,occurrenceId:'row-2'}]}]){
  const rows=[prior,{...other,...patch}];
  assert.equal(previousSetPerformance(item,0,current,rows).weight,40);
  assert.equal(workoutFinishSummary(finished,rows).comparisons[0].prior.weight,40);
 }
});

test('a late entry with a known performance day counts even without a finish timestamp',async()=>{
 const {workoutFinishSummary}=await import('../lib/workout-finish.ts');
 const late={...prior,id:'late',retrospective:{date:'2026-10-28',performedAt:null},finishedAt:null,
  items:[{...item,results:[{...item.results[0],weight:60}]}]};
 const finished={...active,status:'completed',finishedAt:'2026-10-30T11:00:00Z',
  items:[{...item,results:[{...item.results[0],weight:50}]}]};
 assert.equal(previousSetPerformance(item,0,active,[late])?.weight,60);
 const summary=workoutFinishSummary(finished,[late,prior]);
 assert.equal(summary.comparisons[0].prior.weight,40);
 assert.equal(summary.recordCount,0);
});
