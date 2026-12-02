import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger} from './platform-db.mjs';
import {wellnessStore} from '../lib/wellness-store.ts';
import {careStore} from '../lib/care-store.ts';
import {coachWorkspacesStore} from '../lib/coach-workspaces.ts';
import {defaultPrescription} from '../lib/training.ts';
import {parseWellness} from '../lib/wellness.ts';
import {recoveryReadiness,recoveryEffort,recoveryDeloadReviews} from '../lib/smart-recovery.ts';
import {coachBoardRows,coachNextAction,matchesCoachBoard} from '../lib/smart-coach-board.ts';
const cfg={ownerProgramEmails:doctor.email,clinicianEmails:doctor.email,adminEmails:doctor.email};
const today='2026-12-02',now='2026-12-02T10:00:00.000Z';
const base={sleep:7,energy:6,stress:3,note:'private daily note'};
const plan=(patch={})=>({...defaultPrescription('bench'),occurrenceId:'1:bench',dayId:'1',sets:2,reps:5,targetRpe:7,...patch});
const item=(p=plan(),patch={})=>({...p,name:'Bench',prescription:p,results:[{done:true,weight:40,amount:5,actualRpe:8},{done:true,weight:40,amount:5,actualRpe:7}],...patch});
const session=(day,items,patch={})=>({id:randomUUID(),version:1,status:'completed',planMode:'coached',programId:'p',startedAt:day+'T08:00:00.000Z',finishedAt:day+'T09:00:00.000Z',before:0,after:0,plannedSets:2,completedSets:2,items,...patch});
const row=(day,data,patch={})=>({kind:'readiness',day,version:1,updatedAt:day+'T10:00:00Z',data,...patch});
test('optional daily ratings validate 0–10 integers, distinguish zero and absent',()=>{
 assert.deepEqual(parseWellness('readiness',base),base);
 assert.deepEqual(parseWellness('readiness',{...base,sleepQuality:0,recovery:10,soreness:null,fatigue:5}),{...base,sleepQuality:0,recovery:10,soreness:null,fatigue:5});
 for(const v of [-1,11,1.5,'6',Infinity])assert.throws(()=>parseWellness('readiness',{...base,fatigue:v}));
});
test('one daily row; older client updates preserve ratings, explicit clears, snapshot remains immutable',async t=>{
 const f=platform(t,{now});await f.connect();const w=wellnessStore(f.db,cfg),id=randomUUID(),p={id,kind:'readiness',day:today,version:0,data:{...base,fatigue:7,soreness:0,recovery:5,sleepQuality:8}};
 await w.save(client,client.userId,p);await f.training.savePlan(client.userId,plan());const started=await f.training.start(client.userId,{requestId:randomUUID(),before:0,dayId:'1'});assert.equal(started.readiness.data.fatigue,7);
 await w.save(client,client.userId,{...p,version:1,data:{...base,energy:8}});let record=(await w.bundle(client,client.userId)).records.find(r=>r.id===id);assert.equal(record.data.fatigue,7);assert.equal(record.data.soreness,0);
 await w.save(client,client.userId,{...p,version:2,data:{...base,fatigue:null}});record=(await w.bundle(client,client.userId)).records.find(r=>r.id===id);assert.equal(record.data.fatigue,null);assert.equal(record.data.soreness,0);assert.equal((await f.training.feed(client.userId)).active.readiness.data.fatigue,7);
 await assert.rejects(w.save(client,client.userId,{...p,version:1}),e=>e.status===409);
 assert.equal((await w.bundle(coach,client.userId)).records.filter(r=>r.kind==='readiness').length,1);
 await assert.rejects(w.bundle(stranger,client.userId),e=>e.status===403);
});
test('14 date slots retain gaps, latest record by version, and require >=3 values in each 7-day window',()=>{
 const input=[row('2026-11-19',{fatigue:2}),row('2026-11-20',{fatigue:3}),row('2026-11-21',{fatigue:4}),row('2026-11-26',{fatigue:6}),row('2026-11-27',{fatigue:7}),row(today,{fatigue:0,energy:0}),row(today,{fatigue:8,energy:0},{version:2}),row('2026-12-03',{fatigue:10}),row('2026-11-31',{fatigue:10}),row('2026-11-25',{fatigue:10},{kind:'daily'})];
 const r=recoveryReadiness(input,today);assert.equal(r.points.length,14);assert.equal(r.reportDays,6);
 assert.equal(r.summary.fatigue.latest,8);assert.equal(r.summary.energy.latest,0);assert.equal(r.summary.fatigue.previous,3);assert.equal(r.summary.fatigue.recent,7);assert.equal(r.summary.fatigue.change,4);assert.equal(r.summary.energy.change,null);assert.equal(r.points.find(p=>p.day==='2026-11-25').fatigue,null);assert.equal(r.summary.sleep.latest,null);
});
test('RPE only pairs original prescribed set with actual same exercise/day/index, no free, added sets or missing baseline',()=>{
 const p=plan({targetRpes:[7,8],effortScale:'rir'}),live=item(p,{targetRpe:9,results:[{done:true,amount:5,weight:40,actualRpe:8},{done:true,amount:5,weight:40,actualRpe:7},{done:true,amount:5,weight:40,actualRpe:9}]});
 const a=session('2026-12-01',[live]);const retro=session('2026-11-27',[item(p,{prescription:undefined})],{retrospective:{source:'program',date:'2026-11-27',performedAt:null,prescription:[p]}});
 const free=session('2026-11-29',[item(p)],{retrospective:{source:'free',date:'2026-11-29',performedAt:null,prescription:[]}});const swapped=session('2026-11-30',[item(p,{swappedFrom:'bench',exerciseId:'squat'})]);const old=session('2026-11-20',[item(p,{prescription:undefined})]);const active=session('2026-12-02',[item(p)],{status:'active'});
 const r=recoveryEffort([a,{...a,version:0},retro,free,swapped,old,active],today,now);
 assert.equal(r.recent.paired,4);assert.equal(r.recent.completed,9);assert.equal(r.recent.target,7.5);assert.equal(r.recent.actual,7.5);assert.equal(r.recent.above,2);assert.equal(r.previous.paired,0);assert.equal(r.previous.completed,2);assert.equal(r.points.find(p=>p.day==='2026-11-28').target,null);
});
test('Deload review is anchored to the current version and strict existing repeated-comparable rule',()=>{
 const p=plan({targetRpe:7,weight:40});const h=['2026-11-05','2026-11-12','2026-11-19','2026-11-26'].map(day=>session(day,[item(p,{results:[{done:true,weight:40,amount:5,actualRpe:9},{done:true,weight:40,amount:5,actualRpe:9}]})]));
 const r=recoveryDeloadReviews(h,today,{id:'p',mode:'coached'});assert.equal(r[0]?.kind,'plateau');assert.equal(r[0]?.workouts,4);
 assert.deepEqual(recoveryDeloadReviews(h,today,{id:'new',mode:'coached'}),[]);
 assert.deepEqual(recoveryDeloadReviews(h.slice(0,3),today,{id:'p',mode:'coached'}),[]);
});
async function clinic(t){const f=platform(t,{now});await f.connect();const care=careStore(f.db,cfg),pid=randomUUID();await care.assign(coach,client.userId,{id:pid,title:'Current plan',items:[plan()]});return {...f,care,pid};}
test('coach board fatigue aggregate only own authorized clinic assignment, no note or raw daily rows, current program effort',async t=>{
 const f=await clinic(t),w=wellnessStore(f.db,cfg);
 for(const day of ['2026-11-19','2026-11-20','2026-11-21','2026-11-26','2026-11-27',today])await w.save(client,client.userId,{id:randomUUID(),kind:'readiness',day,version:0,data:{...base,fatigue:day<'2026-11-26'?2:6}});
 const s=session('2026-12-01',[item()],{programId:f.pid});
 f.sql.prepare("INSERT INTO training_sessions(id,owner_id,status,items_json,started_at,finished_at,planned_sets,completed_sets,pain_before,plan_mode,program_id) VALUES(?,?,'completed',?,?,?,2,2,0,'coached',?)").run(s.id,client.userId,JSON.stringify(s.items),s.startedAt,s.finishedAt,f.pid);
 const decision=(await f.care.trainingDecisions(coach,0)).clients[0],r=decision.recovery;
 assert.equal(r.reportDays,6);assert.equal(r.fatigue.change,4);assert.equal(r.effort.paired,2);assert.equal(r.effort.target,7);assert.equal(r.effort.actual,7.5);
 assert.ok(!JSON.stringify(r).includes('private daily note'));assert.ok(!JSON.stringify(r).includes('records'));assert.equal((await f.care.trainingDecisions(doctor,0)).clients[0].recovery.fatigue,null);
 const roster=[{id:client.userId,name:'Client',activity:{programTitle:'Plan',programStarted:true,lastCompletedAt:now,completedThisWeek:1}}],rows=coachBoardRows(roster,[decision],new Date(now));
 assert.equal(matchesCoachBoard(rows[0],'recovery'),true);assert.equal(coachNextAction(rows[0]).kind,'review-recovery');
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
 assert.equal((await f.care.trainingDecisions(coach,0)).clients.length,0);
});
test('daily fatigue is not disclosed to an external workspace, even with current program',async t=>{
 const f=await clinic(t),ext={userId:'external',email:'external@example.test'},w=coachWorkspacesStore(f.db,cfg),id=randomUUID();await wellnessStore(f.db,cfg).save(client,client.userId,{id:randomUUID(),kind:'readiness',day:today,version:0,data:{...base,fatigue:9}});
 await w.saveProfile(ext,{id,version:0,profile:{name:'External',businessName:'Gym',specialties:'strength',bio:''}});await w.license(doctor,{workspaceId:id,version:1,plan:'growth',state:'active',licenseUntil:'2027-01-01T00:00:00Z'});
 const invite=await w.invite(ext,{workspaceId:id,email:client.email});await w.accept(client,{code:invite.code,consent:true,profile:{name:'Client',goal:'Strength',experience:'',equipment:'Gym',days:3}});
 await w.assign(ext,id,client.userId,{id:randomUUID(),title:'External program',items:[plan()]});
 const r=(await w.trainingDecisions(ext,id,0)).clients[0].recovery;assert.equal(r.fatigue,null);assert.equal(r.reportDays,null);
});
