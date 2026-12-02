import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger} from './platform-db.mjs';
import {defaultPrescription} from '../lib/training.ts';
import {exercises} from '../lib/content.ts';
import {swapCandidates,replaceSessionExercise,swapBlockedByResults} from '../lib/smart-exercise.ts';
import {progressDashboard} from '../lib/progress-dashboard.ts';
import {trainingStore} from '../lib/training-store.ts';
import {careStore} from '../lib/care-store.ts';
const cfg={ownerProgramEmails:doctor.email,clinicianEmails:doctor.email,adminEmails:doctor.email};
const now='2026-12-02T10:00:00Z';
const item=(patch={})=>({...defaultPrescription('barbell-bench'),occurrenceId:'1:bench',dayId:'1',sets:2,reps:8,weight:80,targetRpe:8,targetRpes:[7,8],setReps:[{min:6,max:8},{min:9,max:10}],repsMax:10,warmupSets:[{amount:5,weight:40}],notes:'old exercise private cues',...patch});
const snapshot=(p=item())=>({...p,name:'Barbell bench',prescription:structuredClone(p),results:[{done:false,amount:6,weight:80},{done:false,amount:9,weight:80}],warmupResults:[{done:false,amount:5,weight:40}]});
const e=id=>exercises.find(x=>x.id===id);
const swap=(s,replacementId='bench',patch={})=>({id:s.id,version:s.version,action:'swap',exerciseId:s.items[0].exerciseId,occurrenceId:s.items[0].occurrenceId,replacementId,confirmed:true,reason:'equipment-busy',...patch});
async function fixture(t,coached=false){
 const f=platform(t,{now});await f.connect();const training=trainingStore(f.db,cfg),care=careStore(f.db,cfg);
 const p=item(coached?{approvedSubstitutions:['bench','machine-chest-press']}:{});if(coached)await care.assign(coach,client.userId,{id:randomUUID(),title:'Approved plan',items:[p]});else await training.savePlan(client.userId,p);
 const s=await training.start(client.userId,{requestId:randomUUID(),dayId:'1',before:0});return {...f,training,care,s};
}
function limits(f,episodeId=''){
 const id=randomUUID(),data={stage:'פעילות מותאמת',goal:'Plan',criteria:'Review',limits:'Synthetic clinical restriction',...(episodeId?{episodeId}:{})};
 f.sql.prepare("INSERT INTO wellness_records(id,client_id,kind,slot,day,content_json,author_name,updated_at) VALUES(?,?,'return',?,?,?,?,?)").run(id,client.userId,episodeId||'current','2026-12-02',JSON.stringify(data),'Doctor',now);return id;
}
test('rank authored movement and primary muscles; equipment/query filters; coach approvals are absolute',()=>{
 const list=swapCandidates(item(),exercises,false,{match:'similar'});
 assert.ok(list.some(c=>c.exercise.id==='bench'&&c.sameFamily));assert.ok(list.every(c=>c.exercise.id!=='barbell-bench'));assert.ok(!list.some(c=>c.exercise.id==='walk'));
 const equipment=swapCandidates(item(),exercises,false,{equipment:'dumbbell',match:'family'});assert.ok(equipment.some(c=>c.exercise.id==='bench'));assert.ok(equipment.every(c=>c.equipment.includes('dumbbell')&&c.sameFamily));
 const approved=swapCandidates(item({approvedSubstitutions:['bench','goblet']}),exercises,true,{match:'all'});assert.deepEqual(new Set(approved.map(c=>c.exercise.id)),new Set(['bench','goblet']));
 const unknown={...e('bench'),id:'custom-00000000-0000-0000-0000-000000000001',unit:'reps',group:'unknown',area:'unknown',family:'unknown'};
 assert.equal(swapCandidates(item({exerciseId:unknown.id,customExercise:unknown}),[unknown,...exercises],false,{match:'similar'}).length,0);
});
test('same-unit replacement preserves per-set ranges and effort, original snapshot, occurrence, no warmup or load/tempo/old cues transfer',()=>{
 const src=snapshot(item({tempo:{eccentric:3,pauseBottom:1,concentric:1,pauseTop:0},load:{sourceValue:80,sourceUnit:'kg',basis:'total'},approvedSubstitutions:['bench','machine-chest-press']}));
 const next=replaceSessionExercise(src,e('bench'),true,'equipment-busy');
 assert.equal(next.exerciseId,'bench');assert.equal(next.occurrenceId,src.occurrenceId);assert.deepEqual(next.prescription,src.prescription);assert.deepEqual(next.targetRpes,[7,8]);assert.deepEqual(next.results.map(r=>r.amount),[6,9]);
 assert.equal(next.weight,0);assert.equal(next.weightUnspecified,true);assert.equal(next.load,undefined);assert.deepEqual(next.warmupSets,[]);assert.deepEqual(next.warmupResults,[]);assert.equal(next.tempo,null);assert.equal(next.notes,'');assert.equal(next.swappedFromExerciseId,'barbell-bench');assert.equal(next.swapReason,'equipment-busy');
 assert.deepEqual(next.approvedSubstitutions,['machine-chest-press','barbell-bench']);
 assert.throws(()=>replaceSessionExercise(src,e('goblet'),true,'preference'),e=>e.status===403);
 assert.throws(()=>replaceSessionExercise(src,e('barbell-bench'),true));
});
test('legacy explicit different unit uses new defaults, never carrying repetition ranges or effort/tempo',()=>{
 const src=snapshot(),next=replaceSessionExercise(src,e('walk'),false,'other');assert.equal(next.unit,'minutes');assert.equal(next.sets,1);assert.equal(next.reps,10);assert.equal(next.setReps,undefined);assert.equal(next.targetRpes,undefined);assert.equal(next.targetRpe,null);assert.equal(next.results[0].amount,10);
});
test('saved warm-up/work sets and pain are never discarded by swap',()=>{
 for(const [patch,reason] of [[{warmupResults:[{done:true,weight:10,amount:5}]},'recorded'],[{results:[{done:true,weight:20,amount:5}]},'recorded'],[{results:[{done:false,weight:10,amount:5,painDuring:3}]},'pain']]){
  const src={...snapshot(),...patch};assert.equal(swapBlockedByResults(src),reason);assert.throws(()=>replaceSessionExercise(src,e('bench'),false));
 }
});
test('session swap changes actual exercise only, original plan unchanged; progress separates actual exercise history',async t=>{
 const f=await fixture(t,true),before=f.s,plan=await f.training.getPlan(client.userId);
 const a=await f.training.alternatives(client.userId,before.id,{exerciseId:before.items[0].exerciseId,occurrenceId:before.items[0].occurrenceId});assert.equal(a.allowed,true);
 let s=await f.training.patch(client.userId,swap(before));assert.equal(s.items[0].exerciseId,'bench');assert.equal(s.items[0].prescription.exerciseId,'barbell-bench');assert.equal(s.items[0].weightUnspecified,true);assert.deepEqual(await f.training.getPlan(client.userId),plan);
 await assert.rejects(f.training.patch(client.userId,swap(s,'goblet')),e=>e.status===403);
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'bench',occurrenceId:s.items[0].occurrenceId,setIndex:0,done:true,amount:6,weight:45,actualRpe:7});
 await f.training.patch(client.userId,{id:s.id,version:s.version,action:'finish',after:0});
 const feed=await f.training.feed(client.userId),report=progressDashboard(feed.history,feed.stats.total,30,new Date('2026-12-02T11:00Z'));assert.ok(report.cards.some(c=>c.exerciseId==='bench'));assert.ok(!report.cards.some(c=>c.exerciseId==='barbell-bench'));
 await assert.rejects(f.training.alternatives(stranger.userId,before.id,{exerciseId:'bench'}),e=>e.status===404);
});
test('active clinician restrictions block even approved swaps, closed episodes do not',async t=>{
 const f=await fixture(t,true),id=limits(f);
 let a=await f.training.alternatives(client.userId,f.s.id,{exerciseId:f.s.items[0].exerciseId});assert.equal(a.reason,'medical-limits');await assert.rejects(f.training.patch(client.userId,swap(f.s)),e=>e.status===403);
 f.sql.prepare('DELETE FROM wellness_records WHERE id=?').run(id);
 const ep=randomUUID();f.sql.prepare("INSERT INTO wellness_records(id,client_id,kind,slot,day,content_json,author_name,updated_at) VALUES(?,?,'episode',?,?,?,?,?)").run(ep,client.userId,ep,'2026-12-02',JSON.stringify({status:'closed'}),'Doctor',now);limits(f,ep);
 a=await f.training.alternatives(client.userId,f.s.id,{exerciseId:f.s.items[0].exerciseId});assert.equal(a.allowed,true);assert.equal((await f.training.patch(client.userId,swap(f.s))).items[0].exerciseId,'bench');
});
test('medical restriction created between precheck and persistence rejects swap atomically',async t=>{
 const f=await fixture(t),original=f.db.prepare.bind(f.db);let raced=false;
 f.db.prepare=q=>{if(q.startsWith('UPDATE training_sessions SET items_json')&&!raced){raced=true;limits(f);}return original(q);};
 await assert.rejects(f.training.patch(client.userId,swap(f.s)),e=>e.status===403);assert.ok(raced);assert.equal((await f.training.feed(client.userId)).active.items[0].exerciseId,'barbell-bench');
});
test('positive pain-map report for current exercise blocks swap, even with no set pain',async t=>{
 const f=await fixture(t),target=f.s.items[0];
 const pain=(occurrenceId,intensity)=>{const id=randomUUID();f.sql.prepare("INSERT INTO wellness_records(id,client_id,kind,slot,day,content_json,author_name,updated_at) VALUES(?,?,'painLocation',?,?,?,?,?)").run(id,client.userId,id,'2026-12-02',JSON.stringify({sessionId:f.s.id,exerciseId:target.exerciseId,occurrenceId,intensity}),'Synthetic',now);return id;};
 pain('other-occurrence',5);pain(target.occurrenceId,0);
 assert.equal((await f.training.alternatives(client.userId,f.s.id,{exerciseId:target.exerciseId})).allowed,true);
 const id=pain(target.occurrenceId,3);
 assert.equal((await f.training.alternatives(client.userId,f.s.id,{exerciseId:target.exerciseId})).reason,'pain');
 await assert.rejects(f.training.patch(client.userId,swap(f.s)),e=>e.status===403);
 f.sql.prepare('DELETE FROM wellness_records WHERE id=?').run(id);
 const original=f.db.prepare.bind(f.db);let raced=false;
 f.db.prepare=q=>{if(q.startsWith('UPDATE training_sessions SET items_json')&&!raced){raced=true;pain(undefined,4);}return original(q);};
 await assert.rejects(f.training.patch(client.userId,swap(f.s)),e=>e.status===403);
 assert.ok(raced);assert.equal((await f.training.feed(client.userId)).active.items[0].exerciseId,target.exerciseId);
});
