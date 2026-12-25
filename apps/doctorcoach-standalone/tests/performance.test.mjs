import test from 'node:test';
import assert from 'node:assert/strict';
import {performanceReport,performancePoints,performanceSummary} from '../lib/performance.ts';
import {setEstimated1RM} from '../lib/set-load.ts';
import {canonicalEffort} from '../lib/effort.ts';
const set=(patch={})=>({done:true,weight:100,amount:5,actualRpe:8,...patch});
const session=(id,results,patch={})=>({id,status:'completed',startedAt:`2026-10-0${id}T10:00:00Z`,finishedAt:`2026-10-0${id}T11:00:00Z`,items:[{exerciseId:'squat',unit:'reps',results}],...patch});

test('progress uses the exact live set estimate for RPE and canonical RIR',()=>{
 for(const effortScale of ['rpe','rir']){
  const result=set({actualRpe:canonicalEffort(effortScale==='rir'?'2':'8',effortScale)});
  const points=performancePoints([session('1',[result])],'squat');
  assert.equal(points[0].e1rm,123.3);
  assert.equal(points[0].e1rm,setEstimated1RM(result,'reps'));
 }
});
test('missing or unsupported effort stays a gap; historical formula is explicit',()=>{
 for(const patch of [{actualRpe:null},{actualRpe:5},{amount:11}]){
  const point=performancePoints([session('1',[set(patch)])],'squat')[0];
  assert.equal(point.e1rm,null);assert.equal(point.weight,100);
 }
 assert.equal(performancePoints([session('1',[set({actualRpe:null})])],'squat','reps')[0].e1rm,116.7);
});
test('only completed sessions and performed sets contribute; date order is stable without mutation',()=>{
 const history=[session('3',[set({weight:999})],{status:'active'}),session('2',[set({weight:200,done:false}),set()]),session('1',[set({weight:90})])];
 const original=JSON.stringify(history),points=performancePoints(history,'squat');
 assert.deepEqual(points.map(p=>p.id),['1','2']);assert.equal(points[1].weight,100);
 assert.equal(JSON.stringify(history),original);
 assert.deepEqual(performancePoints(history,'other'),[]);
 assert.deepEqual(performancePoints([session('1',[],{items:[{exerciseId:'squat',unit:'seconds',results:[set()]}]})],'squat'),[]);
});
test('best set estimate and highest working load are independent observations',()=>{
 const points=performancePoints([session('1',[set({weight:100,actualRpe:6}),set({weight:105,actualRpe:10})])],'squat');
 assert.equal(points[0].e1rm,130);assert.equal(points[0].weight,105);
});
test('a missing estimate in the latest workout does not masquerade as an older last result or PR',()=>{
 const points=performancePoints([session('1',[set()]),session('2',[set({actualRpe:null})])],'squat');
 assert.deepEqual(performanceSummary(points),{best:123.3,last:null,isPr:false});
 assert.deepEqual(performanceSummary([]),{best:null,last:null,isPr:false});
 assert.equal(performanceSummary(performancePoints([session('1',[set()]),session('2',[set({weight:105})])],'squat')).isPr,true);
});

test('latest progress uses performance date and instant, even for late entry and offset timestamps',()=>{
 const old=session('1',[set({weight:110})],{finishedAt:'2026-11-21T11:00:00Z',retrospective:{date:'2026-10-01',performedAt:null}});
 const early=session('2',[set({weight:95})],{finishedAt:'2026-10-02T18:00:00+03:00'});
 const late=session('3',[set()],{finishedAt:'2026-10-02T16:00:00Z'});
 const points=performancePoints([old,late,early],'squat');
 assert.deepEqual(points.map(p=>p.id),['1','2','3']);
 assert.equal(points[0].at,'2026-10-01');
 assert.deepEqual(performanceSummary(points),{best:135.7,last:123.3,isPr:false});
});

test('same-day unknown time or a tie cannot establish a last estimate or a new record',()=>{
 const known=session('2',[set({weight:110})],{finishedAt:'2026-10-01T22:30:00Z'});
 for(const performedAt of [null,'2026-10-02T01:30:00+03:00']){
  const other=session('1',[set()],{finishedAt:'2026-10-01T21:00:00Z',retrospective:{date:'2026-10-02',performedAt}});
  for(const history of [[known,other],[other,known]]){
   const points=performancePoints(history,'squat');
   assert.equal(points.length,2);
   assert.deepEqual(performanceSummary(points),{best:135.7,last:null,isPr:false});
   const later=session('3',[set({weight:120})]);
   assert.deepEqual(performanceSummary(performancePoints([...history,later],'squat')),{best:148,last:148,isPr:true});
  }
 }
});

test('uncertain order keeps pain increases visible without attributing them to the last session',()=>{
 const one=session('1',[set()],{before:1,after:3});
 const two=session('2',[set()],{retrospective:{date:'2026-10-01',performedAt:null}});
 const report=performanceReport([two,one],'squat');
 assert.equal(report.latest,null);
 assert.equal(report.ambiguousPainIncrease,true);
 assert.equal(performanceReport([two,one,session('3',[set()])],'squat').ambiguousPainIncrease,false);
});

test('a later session without a chartable load cannot promote an earlier record to latest',()=>{
 const three=session('3',[],{items:[{exerciseId:'squat',unit:'seconds',results:[]}]});
 const points=performancePoints([session('1',[set()]),session('2',[set({weight:110})]),three],'squat');
 assert.deepEqual(performanceSummary(points),{best:135.7,last:null,isPr:false});
});

test('an exercise-wide best needs prior evidence for the side and custom definition that earned it',()=>{
 const row=(weight,side,equipment)=>({exerciseId:'squat',unit:'reps',side,customExercise:{name:'Squat',equipment},results:[set({weight})]});
 const workout=(id,...items)=>session(id,[],{items});
 const old=workout('1',row(40,'left','cable'));
 for(const current of [row(50,'right','cable'),row(50,'left','machine')]){
  const latest=workout('3',row(35,'left','cable'),current);
  const history=[latest,old],snapshot=structuredClone(history);
  const points=performancePoints(history,'squat');
  assert.deepEqual(points.map(p=>p.weight),[40,50]);
  assert.equal(performanceSummary(points).isPr,false);
  assert.deepEqual(history,snapshot);
  const middle=workout('2',row(42,current.side,current.customExercise.equipment),row(45,'left','cable'));
  assert.equal(performanceSummary(performancePoints([latest,middle,old],'squat')).isPr,true);
  middle.items[0].results[0].actualRpe=null;
  assert.equal(performanceSummary(performancePoints([latest,middle,old],'squat')).isPr,false);
  assert.equal(performanceSummary(performancePoints([latest,middle,old],'squat','reps')).isPr,true);
 }
});
