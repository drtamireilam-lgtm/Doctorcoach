import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultPrescription} from '../lib/training.ts';
import {workoutFinishSummary} from '../lib/workout-finish.ts';
import * as progress from '../lib/workout-progress.ts';

const walk={...defaultPrescription('cardio:walking'),results:[]};
const completed={...walk,cardioResult:{status:'completed',metrics:{durationSeconds:600}}};
const bench={...defaultPrescription('bench'),sets:3,results:Array.from({length:3},()=>({done:true,weight:100,amount:8,actualRpe:6}))};

for(const language of ['he','en']){
 const en=language==='en';
 test('start counts cardio separately even when the plan stores a placeholder set · '+language,()=>{
  assert.equal(walk.sets,1);
  assert.equal(progress.cardioPlanLabel([walk],language),en?'1 cardio activity':'פעילות אירובית אחת');
  assert.equal(progress.cardioPlanLabel([bench,walk],language),en?'3 sets · 1 cardio activity':'3 סטים · פעילות אירובית אחת');
  assert.equal(progress.cardioPlanLabel([walk,walk],language),en?'2 cardio activities':'2 פעילויות אירובי');
  assert.equal(progress.cardioPlanLabel([bench],language),null);
 });
 test('a completed walk contributes one activity and zero sets · '+language,()=>{
  const session={items:[completed],plannedSets:0,completedSets:0};
  const summary=workoutFinishSummary(session,[]);
  assert.deepEqual([summary.sets,summary.cardio.completed,summary.cardio.minutes],[0,1,10]);
  const result=progress.workoutProgress(session);
  assert.equal(result.allComplete,true);
  assert.equal(progress.cardioProgressLabel(result,language),en?'Cardio completed · 1/1':'פעילויות אירובי שהושלמו · 1/1');
 });
 for(const status of [undefined,'running','paused','interrupted']){
  test('all three sets can be done while cardio remains incomplete · '+status+' · '+language,()=>{
   const activity=status?{...walk,cardioResult:{status,metrics:{}}}:walk;
   const session={items:[bench,activity],plannedSets:3,completedSets:3};
   const result=progress.workoutProgress(session);
   assert.equal(result.percentage,75);
   assert.equal(result.allComplete,false);
   assert.equal(progress.cardioProgressLabel(result,language),en?'Cardio completed · 0/1':'פעילויות אירובי שהושלמו · 0/1');
  });
 }
 test('only finished activities count when multiple activities were planned · '+language,()=>{
  const result=progress.workoutProgress({items:[walk,completed],completedSets:0,plannedSets:0});
  assert.equal(result.percentage,50);
  assert.equal(progress.cardioProgressLabel(result,language),en?'Cardio completed · 1/2':'פעילויות אירובי שהושלמו · 1/2');
 });
}
