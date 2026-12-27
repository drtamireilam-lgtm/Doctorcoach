import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultPrescription} from '../lib/training.ts';
import {workoutFinishSummary} from '../lib/workout-finish.ts';
import {performanceReport,performanceSummary} from '../lib/performance.ts';
import {workoutActionState} from '../lib/workout-action-state.ts';
import {progressionProposal} from '../lib/program-progression.ts';
import {openingSetLoad} from '../lib/set-load.ts';
import {nextAssignedWorkout} from '../lib/workout-choice.ts';
import {trainingDeloadSignal} from '../lib/training-deload.ts';
import {exerciseDecision} from '../lib/coach-training-decisions.ts';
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

const hardWeeks=()=>['2026-11-09','2026-11-16','2026-11-23','2026-11-30']
 .map(day=>completed(day,day,100,9));
const coach=history=>exerciseDecision(exercise,'p',history,active.startedAt);
const review=(history,reference=active)=>trainingDeloadSignal(reference.items[0],reference,history);

test('a late entry across midnight cannot establish a plateau or a coach trend',()=>{
 const history=hardWeeks();
 const overnight=history[3],retro=history[2];
 overnight.startedAt='2026-11-29 21:40:00';
 overnight.finishedAt='2026-11-29 22:10:00';
 retro.retrospective={source:'program',date:'2026-11-29',performedAt:'2026-11-29T23:50:00+02:00'};
 const snapshot=structuredClone(history);
 assert.equal(review(history),null);
 assert.equal(review(history,overnight),null);
 assert.equal(coach(history).kind,'unknown');
 assert.deepEqual(history,snapshot);
 for(const row of history)row.items[0].results[0].actualRpe=8;
 overnight.items[0].results[0].weight=105;
 assert.equal(coach([...history].reverse()).kind,'unknown');
 retro.retrospective.performedAt='2026-11-29T23:39:00+02:00';
 assert.equal(coach(history).kind,'progressing');
});

test('an overnight fourth session cannot displace an overlapping fifth pain report',()=>{
 const history=hardWeeks();
 history[0].startedAt='2026-11-08T21:40:00Z';
 history[0].finishedAt='2026-11-08T22:10:00Z';
 const extra={...completed('extra','2026-11-08',100,9),after:3,
  retrospective:{source:'program',date:'2026-11-08',performedAt:null}};
 history.push(extra);
 for(const at of [null,'2026-11-08T21:40:00Z','2026-11-08T21:55:00Z']){
  extra.retrospective.performedAt=at;
  assert.equal(coach(history).kind,'unknown');
  assert.equal(review(history),null);
 }
 extra.retrospective.performedAt='2026-11-08T21:39:00Z';
 assert.equal(review(history).kind,'plateau');
 assert.equal(coach(history).kind,'plateau');
 assert.equal(extra.after,3);
});

test('a retrospective finish checks the live interval before excluding later finishes',()=>{
 const history=hardWeeks(),retro=history[3];
 retro.retrospective={source:'program',date:'2026-11-30',performedAt:'2026-11-30T08:30:00Z'};
 const concurrent=completed('concurrent','2026-11-30',105,8);
 history.push(concurrent);
 assert.equal(review(history,retro),null);
 concurrent.programId='other';
 assert.equal(review(history,retro).kind,'plateau');
 concurrent.programId='p';
 retro.retrospective.performedAt='2026-11-30T07:59:00Z';
 assert.equal(review(history,retro).kind,'plateau');
});

test('a zone-less active start cannot skip a same-day improvement in the deload review',()=>{
 const history=[...hardWeeks(),completed('improved','2026-12-03',105,8)];
 const before=process.env.TZ;
 try{
  for(const zone of ['Asia/Jerusalem','Europe/Ljubljana','America/New_York']){
   process.env.TZ=zone;
   for(const startedAt of ['2026-12-03 10:00:00','2026-12-03T10:00:00Z','2026-12-03T12:00:00+02:00']){
    assert.equal(review(history,{...active,startedAt}),null,zone+' '+startedAt);
    assert.equal(exerciseDecision(exercise,'p',history,startedAt).kind,'unknown');
   }
   assert.equal(review(history,{...active,startedAt:'2026-12-03 08:00:00'}).kind,'plateau');
  }
 }finally{
  if(before===undefined)delete process.env.TZ;
  else process.env.TZ=before;
 }
});

test('coach review cannot skip a pain report tied with the decision time',()=>{
 const history=[...hardWeeks(),{...completed('pain','2026-12-03',100,9),after:3}];
 assert.equal(exerciseDecision(exercise,'p',history,'2026-12-03T09:00:00Z').kind,'unknown');
 assert.equal(exerciseDecision(exercise,'p',history,'2026-12-03T08:59:59Z').kind,'plateau');
});
