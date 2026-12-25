import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultPrescription} from '../lib/training.ts';
import {workoutFinishSummary} from '../lib/workout-finish.ts';
import {performanceReport,performanceSummary} from '../lib/performance.ts';
import {workoutActionState} from '../lib/workout-action-state.ts';
import {progressionProposal} from '../lib/program-progression.ts';
import {openingSetLoad} from '../lib/set-load.ts';
import {nextAssignedWorkout} from '../lib/workout-choice.ts';
import {workoutOrder} from '../lib/workout-order.ts';

const exercise={...defaultPrescription('bench'),dayId:'1',sets:1,reps:5,weight:100,targetRpe:8,
 results:[{weight:100,amount:5,actualRpe:null,done:false}]};
const active={programId:'p',planMode:'coached',id:'active',status:'active',before:0,after:null,
 items:[exercise],startedAt:'2026-12-03T08:00:00Z'};
const completed=(id,day,weight,actualRpe)=>({...active,id,status:'completed',startedAt:day+' 08:00:00',
 finishedAt:day+' 09:00:00',after:0,items:[{...exercise,results:[{weight,amount:5,actualRpe,done:true}]}]});
const old=completed('older','2026-12-01',80,8);
const live=completed('live','2026-12-02',100,6);
const logged=(time,weight=120)=>({...completed('retro','2026-12-02',weight,9),
 retrospective:{date:'2026-12-02',performedAt:'2026-12-02T'+time+':00+02:00'}});

test('a late entry inside a workout cannot create two records or hide a heavier set',()=>{
 for(const time of ['10:00','10:30','11:00']){
  const retro=logged(time);
  for(const history of [[old,live,retro],[retro,live,old]]){
   const snapshot=structuredClone(history);
   for(const current of [live,retro]){
    const summary=workoutFinishSummary(current,history);
    assert.equal(summary.recordCount,0,time);
    assert.equal(summary.comparisons[0].orderUnknown,true);
    assert.equal(summary.comparisons[0].prior,null);
    assert.equal(summary.volumeKg,current===live?500:600);
   }
   assert.deepEqual(history,snapshot);
  }
 }
 const unrelated={...logged('10:30'),items:[{...exercise,occurrenceId:'different',results:live.items[0].results}]};
 assert.equal(workoutFinishSummary(live,[unrelated,old]).recordCount,2);
});

test('correcting the time restores the previous set and the coach proposal without modifying a manual load',()=>{
 const retro=logged('10:30');
 const history=[old,live,retro];
 const manual={...exercise,results:[{...exercise.results[0],weight:96.375,weightSource:'manual'}]};
 const guide=()=>workoutActionState({...active,items:[manual]},history);
 assert.equal(guide().previous,null);
 assert.equal(progressionProposal(exercise,'p',{history}).weight,null);
 assert.equal(openingSetLoad(exercise,history,active).weight,null);
 assert.equal(workoutActionState(active,history).reference,null);
 assert.equal(workoutOrder(history,2).ambiguous,false);
 retro.retrospective=logged('09:59').retrospective;
 assert.equal(guide().previous.actualRpe,6);
 assert.equal(progressionProposal(exercise,'p',{history}).weight,102.5);
 assert.equal(workoutFinishSummary(live,history).comparisons[0].prior.weight,120);
 retro.retrospective=logged('11:01').retrospective;
 assert.equal(guide().previous.actualRpe,9);
 assert.equal(progressionProposal(exercise,'p',{history}).weight,117);
 assert.equal(guide().reference,null);
 assert.equal(guide().saved.weight,96.375);
});

test('progress keeps every observation and the period best until the order is known',()=>{
 const retro=logged('10:30',90);
 const history=[retro,live,old];
 const report=performanceReport(history,'bench');
 assert.equal(report.latest,null);
 assert.equal(report.points.length,3);
 assert.deepEqual(performanceSummary(report.points),{best:130,last:null,isPr:false});
 const later=completed('later','2026-12-03',110,6);
 const summary=workoutFinishSummary(later,history);
 assert.equal(summary.comparisons[0].prior,null);
 assert.equal(summary.recordCount,2);
 assert.equal(summary.comparisons[0].records[0].previousBest,100);
 assert.equal(performanceSummary(performanceReport([later,...history],'bench').points).isPr,true);
});

test('a workout across local midnight keeps the overlapping pain report and day choice visible',()=>{
 const overnight={...live,startedAt:'2026-12-01T21:40:00Z',finishedAt:'2026-12-01T22:10:00Z'};
 const retro={...logged('10:30'),after:3,retrospective:{date:'2026-12-01',performedAt:'2026-12-01T23:50:00+02:00'}};
 const history=[overnight,retro];
 const report=performanceReport(history,'bench');
 assert.equal(report.ambiguousPainIncrease,true);
 assert.equal(report.latest,null);
 const second={...exercise,dayId:'2'},days=[exercise,second];
 assert.equal(nextAssignedWorkout(days,history,'p'),'2');
 retro.items=[second];
 assert.equal(nextAssignedWorkout(days,history,'p'),undefined);
 retro.retrospective.performedAt='2026-12-01T23:30:00+02:00';
 assert.equal(nextAssignedWorkout(days,history,'p'),'2');
});
