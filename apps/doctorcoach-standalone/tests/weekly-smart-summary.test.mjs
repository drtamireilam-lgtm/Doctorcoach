import test from 'node:test';
import assert from 'node:assert/strict';
import {weeklySmartSummary} from '../lib/weekly-smart-summary.ts';
const week='2026-11-29',now=new Date('2026-11-30T12:00:00Z');
const exercise=(weight,extra={})=>({exerciseId:'bench',name:'Bench press',unit:'reps',targetRpe:7,results:[{done:true,weight,amount:6,actualRpe:7}],...extra});
const s=(id,day,weight,extra={})=>({id,version:1,status:'completed',planMode:'self',programId:null,startedAt:day+'T07:00:00Z',finishedAt:day+'T08:00:00Z',after:0,items:[exercise(weight)],...extra});
test('partial calendar week compares the same weekdays and omits future/cancelled and duplicate results',()=>{
 const data=[s('old','2026-11-22',40),s('late','2026-11-24',80),s('now','2026-11-29',45),s('now','2026-11-29',50,{version:2}),s('today','2026-11-30',55),s('future','2026-12-01',100),s('cancelled','2026-11-29',99,{status:'cancelled'})];
 const r=weeklySmartSummary(data,week,3,false,now);
 assert.deepEqual([r.end,r.previousStart,r.previousEnd,r.partial],['2026-11-30','2026-11-22','2026-11-23',true]);
 assert.deepEqual([r.workouts,r.previousWorkouts,r.planned],[2,1,3]);
 assert.equal(r.load.highlight.weight,55);assert.equal(r.load.highlight.prior,40);
 // The older, later weekday still counts as a prior personal best.
 assert.equal(r.recordCount,0);
});
test('recorded load comparison excludes incompatible programs and exercise types; reported zero is not missing',()=>{
 const old=s('a','2026-11-22',40),current=s('b','2026-11-29',60,{after:null,items:[exercise(60),exercise(99,{occurrenceId:'other'}),exercise(100,{side:'L'}),exercise(200,{load:{basis:'per-side'}}),exercise(120,{exerciseId:'assisted-pull-up'}),exercise(100,{results:[{done:false,weight:100,amount:6}]}),exercise(100,{unit:'minutes'})]});
 const r=weeklySmartSummary([old,current,s('other','2026-11-30',150,{programId:'different',after:null})],week,0,true,now);
 assert.equal(r.load.compared,1);assert.equal(r.load.higher,1);assert.equal(r.load.highlight.weight,60);assert.deepEqual(r.pain,{average:null,count:0});assert.deepEqual(r.previousPain,{average:0,count:1});assert.equal(r.planned,0);assert.equal(r.olderBaselineTruncated,true);
});
test('completed weeks compare full weeks, record count requires a prior result, and effort uses recorded per-set targets',()=>{
 const old=s('a','2026-11-15',40),current=s('b','2026-11-27',60,{after:2,items:[exercise(60,{targetRpes:[7,8,6],results:[{done:true,weight:60,amount:6,actualRpe:8},{done:true,weight:60,amount:6,actualRpe:8},{done:true,weight:60,amount:6,actualRpe:5},{done:false,weight:80,amount:6,actualRpe:10}]}),exercise(30,{exerciseId:'unmapped-test',name:'Unmapped',results:[{done:true,amount:6,weight:30}]})]});
 const r=weeklySmartSummary([old,current],'2026-11-22',null,false,now);
 assert.equal(r.partial,false);assert.equal(r.end,'2026-11-28');assert.equal(r.previousEnd,'2026-11-21');assert.equal(r.recordCount,2);assert.deepEqual(r.effort,{above:1,matched:1,below:1,total:3});assert.equal(r.pain.average,2);assert.ok(r.muscles.groups.length>0);assert.equal(r.muscles.unmappedSets,1);
 assert.equal(weeklySmartSummary([current],'2026-11-22',null,false,now).recordCount,0);
});
