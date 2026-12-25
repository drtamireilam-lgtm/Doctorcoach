import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {nextSetLoad,setEstimated1RM,previewNextSetLoad,automaticSetDraft,openingSetLoad} from '../lib/set-load.ts';
import {nextLoad,defaultPrescription} from '../lib/training.ts';import {nextSetRecommendation} from '../lib/training-recommendation.ts';import {platform,client} from './platform-db.mjs';
const session={before:0,after:null};
const base=(reps=15,actualRpe=6,weight=100)=>({...defaultPrescription('goblet'),name:'test',sets:2,reps,weight,targetRpe:8,results:[{done:true,amount:reps,weight,actualRpe},{done:false,amount:reps,weight,actualRpe:null}]});
const near=(actual,expected)=>assert.ok(typeof actual==='number'&&Math.abs(actual-expected)<1e-6,`${actual} != ${expected}`);
test('11–20 reps use separate bounded method; 21–35 allow hold or reduction, never increase or extrapolate e1RM',()=>{
 for(const reps of [11,15,20,21,30,35]){
  const i=base(reps),r=nextSetLoad(i,0,session,0);assert.equal(r.method,'high-rep-effort');assert.equal(r.estimate,null);assert.equal(setEstimated1RM(i.results[0],'reps'),null);near(r.weight,reps<=20?102.5:100);
  near(nextSetLoad(base(reps,10),0,session,0).weight,97.5);near(nextSetLoad(base(reps,7.5),0,session,0).weight,100);assert.ok(nextSetRecommendation(i,0,session,0).constraints.includes('no-e1rm-extrapolation'));
 }assert.equal(nextSetLoad(base(36),0,session,0).weight,null);
});
test('high-rep comparison rejects mixed counts, invalid effort, ambiguous loads and pain',()=>{
 for(const patch of [{amount:14},{amount:10},{amount:36},{amount:null},{done:true},{painDuring:1}]){const i=base();Object.assign(i.results[1],patch);assert.equal(nextSetLoad(i,0,session,0).weight,null);}
 for(const patch of [{actualRpe:null},{actualRpe:5},{actualRpe:6.2},{weight:0},{weight:1001},{amount:15.5}]){const i=base();Object.assign(i.results[0],patch);assert.equal(nextSetLoad(i,0,session,0).weight,null);}
 for(const patch of [{unit:'seconds'},{exerciseId:'assisted-pull-up'},{load:{basis:'per-side'}},{workoutSection:'warmup'}])assert.equal(nextSetLoad({...base(),...patch},0,session,0).weight,null);
 assert.equal(nextSetLoad(base(),0,{before:null,after:null},0).weight,null);assert.equal(nextSetLoad(base(),0,{before:1,after:null},0).weight,null);const low=base(10);low.results[1].amount=11;assert.equal(nextSetLoad(low,0,session,0).weight,null);
});
test('three comparable declining high-rep sets veto increases; missing data cannot invent trend',()=>{
 const i=base();i.sets=4;i.results=[6,6.5,7].map(actualRpe=>({done:true,amount:15,weight:100,actualRpe})).concat([{done:false,amount:15,weight:100,actualRpe:null}]);
 assert.equal(nextSetLoad(i,2,session,0).fatigueLimited,true);assert.equal(nextSetLoad(i,2,session,0).weight,100);i.results[0].amount=14;near(nextSetLoad(i,2,session,0).weight,101.25);i.results[0].amount=15;i.results[2].actualRpe=9;near(nextSetLoad(i,2,session,0).weight,98.75);
});
test('preview and automatic draft share heuristic; manual decimal survives; rounding bounded',()=>{
 const i=base(15,6,57.125),original=JSON.stringify(i);near(previewNextSetLoad(i,0,session,{...i.results[0],done:false},0).weight,57.125*1.025);assert.equal(JSON.stringify(i),original);near(automaticSetDraft(i,1,session,{...i.results[1],targetRpe:8},true,0).weight,57.125*1.025);
 const manual={...i.results[1],targetRpe:8,weight:55.123,weightSource:'manual'};assert.equal(automaticSetDraft(i,1,session,manual,true,0).weight,55.123);
 for(const step of [0,.25,1,2.5,5]){const n=nextSetLoad(i,0,session,step).weight;assert.ok(n>=57.125&&n<=57.125*1.025+1e-8);}assert.equal(nextSetLoad(i,0,session,3).weight,null);
});
test('between-workout suggestions require exact high rep prescription, no pain, unanimous easier effort',()=>{
 const i=base(15);i.results[1]={...i.results[0]};const h={...session,status:'completed',after:0,items:[i]};
 assert.equal(openingSetLoad(i,[{...h,after:null}]).weight,null);
 near(openingSetLoad(i,[h]).weight,102.5);assert.equal(openingSetLoad({...i,restSeconds:90},[h]).weight,null);assert.equal(openingSetLoad({...i,setReps:[{min:15,max:16},{min:15,max:15}]},[h]).weight,null);i.results[1].actualRpe=9;near(nextLoad(i,h).weight,98.75);i.results[1].actualRpe=6;i.results[1].amount=14;assert.equal(nextLoad(i,h).weight,null);const high=base(35);high.results[1]={...high.results[0]};assert.equal(nextLoad(high,{...h,items:[high]}).weight,100);
});
test('server persists 15-rep next load without changing plan and preserves manual weight',async t=>{
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:3,reps:15,weight:100,targetRpe:8});let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:15,weight:100,actualRpe:6,autoNextLoad:true,step:0});near(s.items[0].results[1].weight,102.5);assert.equal(s.items[0].results[2].weight,100);assert.equal((await f.training.getPlan(client.userId))[0].weight,100);s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:2,done:false,amount:15,weight:93.125,weightSource:'manual'});s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:1,done:true,amount:15,weight:100,actualRpe:6,autoNextLoad:true,step:0});assert.equal((await f.training.feed(client.userId)).active.items[0].results[2].weight,93.125);
});
