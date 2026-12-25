import test from 'node:test';
import assert from 'node:assert/strict';
import {completedMuscleDisplayHistory,completedMuscleSummary} from '../lib/completed-muscle-map.ts';
import {israelDay,followupDay} from '../lib/workout-context.ts';
import {workoutOccurrence} from '../lib/workout-order.ts';
import {formatDate} from '../lib/training.ts';
import * as display from '../lib/retrospective-display.ts';

function acrossDevices(run){
 const old=process.env.TZ;
 try{
  for(const zone of ['Asia/Jerusalem','Europe/Ljubljana','America/New_York','Asia/Tokyo','UTC']){
   process.env.TZ=zone;
   run(zone);
  }
 }finally{
  if(old===undefined)delete process.env.TZ;
  else process.env.TZ=old;
 }
}

const session={id:'night',status:'completed',startedAt:'2026-12-19T21:15:00Z',
 finishedAt:'2026-12-19 22:15:00',before:2,after:1,items:[]};

test('a late Saturday UTC finish belongs to Sunday in Israel with a Monday check-in',()=>{
 acrossDevices(zone=>{
  for(const finishedAt of [session.finishedAt,'2026-12-19T22:15:00','2026-12-19T22:15:00.000Z','2026-12-20T00:15:00+02:00']){
   const row={...session,finishedAt};
   assert.equal(workoutOccurrence(row).day,'2026-12-20');
   assert.equal(followupDay(finishedAt),'2026-12-21',zone);
   assert.equal(formatDate(finishedAt,'en'),'20 Dec 2026');
   assert.equal(formatDate(finishedAt,'he'),formatDate('2026-12-20T12:00:00Z','he'));
   const history=completedMuscleDisplayHistory([row]);
   assert.deepEqual(completedMuscleSummary(history,{weekOf:'2026-12-20'}).sessions.map(x=>x.day),['2026-12-20']);
   assert.equal(completedMuscleSummary(history,{weekOf:'2026-12-19'}).sessions.length,0);
  }
 });
});

test('workout duration uses elapsed time across mixed database and ISO stamps and offset changes',()=>{
 acrossDevices(zone=>{
  for(const [startedAt,finishedAt] of [
   [session.startedAt,session.finishedAt],
   ['2026-03-27 01:30:00','2026-03-27 02:30:00'],
   ['2026-10-25T01:30:00+03:00','2026-10-25T01:30:00+02:00'],
   ['2026-06-20 20:05:00','2026-06-20T21:05:00Z'],
  ])assert.equal(display.recordedWorkoutDuration({...session,startedAt,finishedAt},'en'),'1 h',zone);
  assert.equal(display.recordedWorkoutDuration({...session,startedAt:undefined},'en'),'Duration unavailable');
  assert.equal(israelDay('2026-06-20 21:05:00'),'2026-06-21');
  assert.equal(display.recordedWorkoutDuration({...session,retrospective:{durationMinutes:null}},'en'),'Duration not reported');
 });
});

test('pain chart labels agree with the history row and retain missing scores in both languages',()=>{
 acrossDevices(()=>{
  const rows=[session,{...session,finishedAt:'2026-12-19 21:50:00',after:null}];
  for(const [language,locale] of [['he','he-IL'],['en','en-GB']]){
   const label=new Intl.DateTimeFormat(locale,{timeZone:'Asia/Jerusalem',day:'numeric',month:'numeric'});
   assert.deepEqual(display.workoutPainChartData(rows,language),[
    {date:label.format(new Date('2026-12-19T12:00:00Z')),before:2,after:null},
    {date:label.format(new Date('2026-12-20T12:00:00Z')),before:2,after:1},
   ]);
   assert.equal(rows[0],session);
  }
 });
});
