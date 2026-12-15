import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {nextSetLoad,pendingSetLoadStatus,automaticSetDraft} from '../lib/set-load.ts';
import {defaultPrescription} from '../lib/training.ts';
import {platform,client} from './platform-db.mjs';
const session={before:0,after:null};
const item=(reps=5)=>({...defaultPrescription('goblet'),name:'test',sets:2,reps,weight:100,targetRpe:8,results:[{done:true,amount:reps,weight:100,actualRpe:9},{done:false,amount:reps,weight:97.5,weightSource:'automatic',actualRpe:null}]});
const draft=i=>({...i.results[1],targetRpe:8});
test('recognizes existing automatic recommendation across equipment increments without changing saved decimals',()=>{
 const i=item(); const before=JSON.stringify(i);
 const r=pendingSetLoadStatus(i,1,session,draft(i),0);
 assert.equal(r.state,'automatic'); assert.equal(r.recommendation,97.2973);
 assert.equal(JSON.stringify(i),before);
 assert.equal(pendingSetLoadStatus(i,1,session,{...draft(i),weight:97.2973},2.5).state,'automatic');
});
test('stale automatic load is distinguishable from a fresh estimate, manual and plan values',()=>{
 const i=item();i.results[0].actualRpe=6;
 const d=draft(i);
 assert.deepEqual(pendingSetLoadStatus(i,1,session,d,0),{state:'review',recommendation:105});
 assert.equal(automaticSetDraft(i,1,session,d,true,0).weight,105);
 assert.deepEqual(pendingSetLoadStatus(i,1,session,{...d,weightSource:'manual'},0),{state:'manual',recommendation:null});
 assert.deepEqual(pendingSetLoadStatus(i,1,session,{...d,weightSource:undefined},0),{state:'planned',recommendation:null});
});
test('blocked or undone predecessor never presents saved automatic load as a current recommendation',()=>{
 const i=item(15),d={...draft(i),amount:16};
 assert.deepEqual(pendingSetLoadStatus(i,1,session,d,0),{state:'review',recommendation:null});
 assert.deepEqual(pendingSetLoadStatus(i,1,{before:1,after:null},draft(i),0),{state:'review',recommendation:null});
 i.results[0].done=false;
 assert.deepEqual(pendingSetLoadStatus(i,1,session,draft(i),0),{state:'review',recommendation:null});
});
test('already entered actual effort is not eligible for auto-apply or a new recommendation',()=>{
 const i=item();i.results[1].actualRpe=8;
 assert.equal(nextSetLoad(i,0,session,0).weight,null);
 assert.deepEqual(pendingSetLoadStatus(i,1,session,draft(i),0),{state:'recorded',recommendation:null});
});
test('server rejects explicit overwriting of a pending set with reported actual effort',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:5,weight:100,actualRpe:9,autoNextLoad:true,step:0});
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:1,done:false,amount:5,weight:93.125,actualRpe:8,weightSource:'manual'});
 await assert.rejects(()=>f.training.patch(client.userId,{id:s.id,version:s.version,action:'nextLoad',exerciseId:'goblet',setIndex:0,step:0}));
 const saved=(await f.training.feed(client.userId)).active.items[0].results[1];
 assert.equal(saved.weight,93.125);assert.equal(saved.actualRpe,8);assert.equal(saved.weightSource,'manual');
});
test('persisted stale estimate can be deliberately refreshed and then later manual load remains authoritative',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const patch=async data=>{s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',...data});};
 await patch({setIndex:0,done:true,amount:5,weight:100,actualRpe:9,autoNextLoad:true,step:0});
 assert.equal(s.items[0].results[1].weight,97.2973);
 await patch({setIndex:0,done:true,amount:5,weight:100,actualRpe:6,autoNextLoad:false,step:0});
 s=(await f.training.feed(client.userId)).active;
 let i=s.items[0],d={...i.results[1],targetRpe:8};
 assert.deepEqual(pendingSetLoadStatus(i,1,s,d,0),{state:'review',recommendation:105});
 assert.equal(d.weight,97.2973);
 await patch({setIndex:1,...automaticSetDraft(i,1,s,d,true,0)});
 s=(await f.training.feed(client.userId)).active;i=s.items[0];d={...i.results[1],targetRpe:8};
 assert.equal(d.weight,105);assert.equal(pendingSetLoadStatus(i,1,s,d,0).state,'automatic');
 await patch({setIndex:1,done:false,amount:5,weight:101.375,weightSource:'manual'});
 await patch({setIndex:0,done:true,amount:5,weight:100,actualRpe:10,autoNextLoad:true,step:0});
 assert.equal(s.items[0].results[1].weight,101.375);assert.equal(s.items[0].results[1].weightSource,'manual');
 assert.equal((await f.training.getPlan(client.userId))[0].weight,100);
});

test('an explicit equipment change requires review even when the previous grid explains the load',()=>{
 const i=item(),d=draft(i);
 assert.deepEqual(pendingSetLoadStatus(i,1,session,d,5,'selected'),{state:'review',recommendation:100});
 assert.deepEqual(pendingSetLoadStatus(i,1,session,d,0,'selected'),{state:'review',recommendation:97.2973});
 assert.equal(pendingSetLoadStatus(i,1,session,d,2.5,'selected').state,'automatic');
 assert.equal(pendingSetLoadStatus(i,1,session,d,5).state,'automatic');
 assert.equal(i.results[1].weight,97.5);
 const poundStep=2.5*0.45359237;
 const poundLoad=nextSetLoad(i,0,session,poundStep).weight;
 assert.notEqual(poundLoad,d.weight);
 assert.deepEqual(pendingSetLoadStatus(i,1,session,d,poundStep,'selected'),{state:'review',recommendation:poundLoad});
 assert.equal(pendingSetLoadStatus(i,1,session,{...d,weight:poundLoad},poundStep,'selected').state,'automatic');
 assert.deepEqual(pendingSetLoadStatus(i,1,session,{...d,weightSource:'manual'},5,'selected'),{state:'manual',recommendation:null});
 assert.deepEqual(pendingSetLoadStatus(i,1,session,{...d,actualRpe:7},5,'selected'),{state:'recorded',recommendation:null});
 assert.deepEqual(pendingSetLoadStatus(i,1,{...session,hasDraftPain:true},d,5,'selected'),{state:'review',recommendation:null});
});
