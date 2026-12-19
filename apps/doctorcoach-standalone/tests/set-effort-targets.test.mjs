import {programDecimalPatch} from '../lib/program-decimal.ts';
import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {platform,client} from './platform-db.mjs';import {defaultPrescription,parsePlanItem,targetRpeForSet,resizedSetTargets} from '../lib/training.ts';import {nextSetLoad} from '../lib/set-load.ts';
const prescription=()=>({...defaultPrescription('goblet'),sets:3,reps:6,weight:100,targetRpe:8,targetRpes:[7,7,8]});
test('per-set targets validate, preserve fallback, resize and survive persisted plan and session snapshots',async t=>{assert.throws(()=>parsePlanItem({...prescription(),targetRpes:[7]}));assert.throws(()=>parsePlanItem({...prescription(),targetRpes:[7,10.3,8]}));assert.equal(targetRpeForSet({targetRpe:8},0),8);assert.deepEqual(resizedSetTargets(prescription(),4),[7,7,8,8]);const f=platform(t);await f.connect();await f.training.savePlan(client.userId,prescription());assert.deepEqual((await f.training.getPlan(client.userId))[0].targetRpes,[7,7,8]);const s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});assert.deepEqual(s.items[0].targetRpes,[7,7,8]);});
test('100kg x 6 at RPE6 raises immediate next weight to 102.5 for that set RPE7 and keeps later sets unchanged',async t=>{const f=platform(t);await f.connect();await f.training.savePlan(client.userId,prescription());let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:6,weight:100,actualRpe:6,autoNextLoad:true,step:2.5});assert.equal(s.items[0].results[1].weight,102.5);assert.equal(s.items[0].results[1].done,false);assert.equal(s.items[0].results[2].weight,100);assert.equal((await f.training.feed(client.userId)).active.items[0].results[1].weight,102.5);assert.equal((await f.training.getPlan(client.userId))[0].weight,100);});
test('same-session calculation uses next set target and reps rather than exercise default',()=>{const item={...prescription(),name:'test',results:[{done:true,amount:6,weight:100,actualRpe:8},{done:false,amount:6,weight:100},{done:false,amount:6,weight:100}]};assert.equal(nextSetLoad(item,0,{before:0,after:null}).weight,97.5);item.targetRpes=[7,9,8];assert.equal(nextSetLoad(item,0,{before:0,after:null}).weight,102.5);});
test('auto adjustment is optional and pain or completed later sets blocks it without losing the saved source result',async t=>{const f=platform(t);await f.connect();await f.training.savePlan(client.userId,prescription());let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:6,weight:100,actualRpe:6,autoNextLoad:true,step:2.5,painDuring:2});assert.equal(s.items[0].results[0].done,true);assert.equal(s.items[0].results[1].weight,100);});
test('independent active session can set a new target without editing the saved plan; it applies to unset exercise targets',async t=>{const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),weight:100,reps:6});let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:6,weight:100,actualRpe:6,targetRpe:7,autoNextLoad:true,step:2.5});assert.equal(s.items[0].targetRpe,7);assert.equal(s.items[0].results[1].weight,102.5);assert.equal((await f.training.getPlan(client.userId))[0].targetRpe,null);await assert.rejects(()=>f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:6,weight:100,actualRpe:6,targetRpe:8}),e=>e.status===409);});

test('decimal RIR for just set two drives the next load after plan persistence',async t=>{
  const f=platform(t);
  await f.connect();
  const original={...prescription(),effortScale:'rir'};
  const patch=programDecimalPatch(original,1,'0,5');
  await f.training.savePlan(client.userId,{...original,...patch});
  const session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  assert.deepEqual(session.items[0].targetRpes,[7,9.5,8]);
  const logged=await f.training.patch(client.userId,{
    id:session.id,version:session.version,action:'set',exerciseId:'goblet',setIndex:0,
    done:true,amount:6,weight:100,actualRpe:8,autoNextLoad:true,step:2.5
  });
  assert.equal(logged.items[0].results[1].weight,102.5);
  assert.equal(logged.items[0].results[2].weight,100);
  assert.equal((await f.training.feed(client.userId)).active.items[0].results[1].weight,102.5);
});
