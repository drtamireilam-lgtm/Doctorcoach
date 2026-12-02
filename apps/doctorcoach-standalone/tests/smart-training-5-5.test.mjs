import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {clientDecision,exerciseDecision,parseDecisionPage} from '../lib/coach-training-decisions.ts';
import {trainingDeloadSignal} from '../lib/training-deload.ts';
import {defaultPrescription} from '../lib/training.ts';
import {platform,client,coach,doctor,stranger} from './platform-db.mjs';
import {coachWorkspacesStore} from '../lib/coach-workspaces.ts';
import {careStore} from '../lib/care-store.ts';
import {trainingStore} from '../lib/training-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';

const now='2026-12-02T10:00:00Z',dates=['2026-11-09','2026-11-16','2026-11-23','2026-11-30'];
const plan=(over={})=>({...defaultPrescription('goblet'),occurrenceId:'main',sets:2,reps:5,weight:100,targetRpe:8,...over});
const done=(i,weight,rpe,reps=i.reps)=>({...i,name:'synthetic',results:Array.from({length:i.sets},()=>({done:true,amount:reps,weight,actualRpe:rpe}))});
const session=(day,items,extra={})=>({id:day,planMode:'coached',programId:'prog',status:'completed',startedAt:day+'T08:00:00Z',finishedAt:day+'T09:00:00Z',before:0,after:0,items,...extra});
const history=(i,weights=[100,100,100,100],efforts=[8,8,8,8])=>dates.map((d,n)=>session(d,[done(i,weights[n],efforts[n])]));
const evaluate=(i,h,over=now)=>exerciseDecision(i,'prog',h,over);
test('all five classifications, only direct comparable observed performance, no mutation or session IDs',()=>{
 const i=plan(),cases=[
  ['progressing',history(i,[95,97,99,100])],
  ['stable',history(i)],
  ['plateau',history(i,[100,100,100,100],[9,9,9,9])],
  ['decline',history(i,[103,102,101,100],[9,9,9,9])],
  ['unknown',history(i).slice(-2)]
 ];
 for(const [kind,h] of cases){
  const before=JSON.stringify([i,h]),result=evaluate(i,h);
  assert.equal(result.kind,kind);assert.equal(JSON.stringify([i,h]),before);
  assert.ok(result.evidence.every(e=>!('id' in e)));
  if(kind==='plateau'||kind==='decline')assert.equal(trainingDeloadSignal(h.at(-1).items[0],h.at(-1),h).kind,kind);
 }
});
test('never calls a worsening/traded off/above-target pattern normal or suggests progress',()=>{
 const i=plan();
 assert.equal(evaluate(i,history(i,[100,100,101,102],[8,8,8.5,9])).kind,'unknown');
 assert.equal(evaluate(i,history(i,[100,100,99,98])).kind,'unknown');
 const h=history(i,[100,100,101,102]);h[3].items[0].results[0].amount=4;
 assert.equal(evaluate(i,h).kind,'unknown');
 const high=plan({reps:15});const r=history(high);r[3].items[0].results[0].amount=14;assert.equal(evaluate(high,r).kind,'unknown');
});
test('isolates current program, occurrence/day, side, completion and pain guard; missing data never becomes green',()=>{
 const i=plan(),base=history(i);
 for(const change of [s=>s.items[0].results[0].done=false,s=>s.items[0].results[0].actualRpe=null,s=>s.items[0].side='left',s=>s.items[0].weight=110,s=>s.before=2,s=>s.after=null,s=>s.followup={pain:2},s=>s.items[0].results[0].painDuring=3,s=>s.items[0].swappedFrom='bench',s=>s.items[0].occurrenceId='other']){
  const h=structuredClone(base);change(h[3]);assert.equal(evaluate(i,h).kind,'unknown');
 }
 assert.equal(evaluate(i,base.map(s=>({...s,programId:'old'}))).kind,'unknown');
 assert.equal(evaluate(i,base.map(s=>({...s,planMode:'self'}))).kind,'unknown');
 assert.equal(evaluate(i,base,'2026-12-25T10:00:00Z').reason,'stale');
 assert.equal(exerciseDecision(i,'prog',base,now,true).reason,'history-limit');
});
test('recent records on the same day or ambiguous retrospective ordering do not support decisions',()=>{
 const i=plan(),h=history(i);
 assert.equal(evaluate(i,[...h,{...h[3],id:'duplicate',finishedAt:dates[3]+'T11:00:00Z'}]).kind,'unknown');
 assert.equal(evaluate(i,[...h,h[2]]).kind,'unknown');
 h[0].retrospective={source:'program',date:dates[0],performedAt:null};h[0].finishedAt='2026-12-01T08:00:00Z';assert.equal(evaluate(i,h).kind,'stable');
 h[3].retrospective={source:'free',date:dates[3],performedAt:null};assert.equal(evaluate(i,h).kind,'unknown');
});
test('client grouping ranks red above orange and unknown above reassuring green; excludes prep/cardio',()=>{
 const main=plan(),second=plan({occurrenceId:'second',exerciseId:'bench'}),third=plan({occurrenceId:'third',exerciseId:'squat',dayId:'2'}),warm=plan({occurrenceId:'warm',workoutSection:'warmup'});
 const h=dates.map((d,n)=>session(d,[done(main,100-n,9),done(second,100,8),done(warm,100,8)]));
 const r=clientDecision('x','prog',[main,second,third,warm,defaultPrescription('cardio:walking')],h,now);
 assert.equal(r.kind,'decline');assert.deepEqual(r.exercises.map(e=>e.kind),['decline','stable','unknown']);
 assert.equal(clientDecision('x','prog',[second,third],h,now).kind,'unknown');
 assert.equal(clientDecision('x',null,[main],h,now).reason,'no-program');
 assert.equal(clientDecision('x','prog',[warm],h,now).reason,'no-strength');
});
test('cardio-only details are never returned or used in resistance decisions',()=>{
 const i=plan(),h=history(i);for(const s of h)s.items.push({...done(plan({exerciseId:'cardio:cycling'}),100,9),results:[{done:true,painDuring:9,amount:1,weight:100,actualRpe:10}],notes:'private cardio'});
 const r=evaluate(i,h);assert.equal(r.kind,'stable');assert.ok(!JSON.stringify(r).includes('private cardio'));
});
test('page parser rejects noncanonical, negative and huge values',()=>{
 assert.equal(parseDecisionPage(null),0);assert.equal(parseDecisionPage('3'),3);
 for(const x of ['00','-1','1e3','1.2','9999999',''])assert.equal(parseDecisionPage(x),null);
});
const config={ownerProgramEmails:doctor.email,clinicianEmails:doctor.email,adminEmails:doctor.email};
async function seedWorkouts(f,training){
 for(const d of dates){
  let s=await training.start(client.userId,{requestId:randomUUID(),before:0});
  for(let j=0;j<2;j++)s=await training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:j,done:true,amount:5,weight:100,actualRpe:9});
  await training.patch(client.userId,{id:s.id,version:s.version,action:'finish',after:0});
  f.sql.prepare('UPDATE training_sessions SET started_at=?,finished_at=? WHERE id=?').run(d+'T08:00:00.000Z',d+'T09:00:00.000Z',s.id);
 }
}
const assignment=()=>({id:randomUUID(),title:'Synthetic strength program',items:[{...plan(),notes:'private program notes'}]});
test('clinic board reads only active assigned program for connected and consented trainees, without writes',async t=>{
 const f=platform(t,{now});await f.connect();const care=careStore(f.db,config),training=trainingStore(f.db,config);
 const p=assignment();await care.assign(coach,client.userId,p);await seedWorkouts(f,training);
 const before=JSON.stringify(await training.feed(client.userId)),prescribed=JSON.stringify(await training.getPlan(client.userId));
 const board=await care.trainingDecisions(coach,0);assert.equal(board.total,1);assert.equal(board.clients[0].kind,'plateau');assert.equal(board.clients[0].programId,p.id);assert.equal(board.clients[0].exercises[0].evidence.length,4);
 assert.equal((await care.trainingDecisions(doctor,0)).clients[0].kind,'plateau');
 assert.equal(JSON.stringify(await training.feed(client.userId)),before);assert.equal(JSON.stringify(await training.getPlan(client.userId)),prescribed);
 const encoded=JSON.stringify(board);assert.ok(!encoded.includes('private program notes'));assert.ok(!encoded.includes('medical'));assert.ok(!encoded.includes('pain'));assert.ok(!encoded.includes('readiness'));
 await assert.rejects(()=>care.trainingDecisions(stranger,0),e=>e.status===403);
 const other={userId:'other',email:'other@example.test'};await care.saveStaff(doctor,{...other,name:'Other Coach',role:'coach',active:true});assert.equal((await care.trainingDecisions(other,0)).clients.length,0);
 const diet={userId:'diet',email:'diet@example.test'};await care.saveStaff(doctor,{...diet,name:'Dietitian',role:'dietitian',active:true});await assert.rejects(()=>care.trainingDecisions(diet,0),e=>e.status===403);
 await care.assign(coach,client.userId,assignment());assert.equal((await care.trainingDecisions(coach,0)).clients[0].kind,'unknown');
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);assert.equal((await care.trainingDecisions(coach,0)).clients.length,0);
});
const ext={userId:'external',email:'external@example.test'};
async function external(f){
 const s=coachWorkspacesStore(f.db,config),id=randomUUID();
 await s.saveProfile(ext,{id,version:0,profile:{name:'External Coach',businessName:'Synthetic Gym',specialties:'strength',bio:''}});
 await s.license(doctor,{workspaceId:id,version:1,plan:'growth',state:'active',licenseUntil:'2027-01-01T00:00:00Z'});
 const invite=await s.invite(ext,{workspaceId:id,email:client.email});await s.accept(client,{code:invite.code,consent:true,profile:{name:'Synthetic trainee',goal:'strength gains',experience:'intermediate',equipment:'gym',days:3}});
 return {s,id};
}
test('external board is isolated to its active licensed workspace and audited program; clinic does not see external history',async t=>{
 const f=platform(t,{now});await f.connect();const {s,id}=await external(f),training=trainingStore(f.db,config);
 const p=assignment();await s.assign(ext,id,client.userId,p);await seedWorkouts(f,training);
 assert.equal((await s.trainingDecisions(ext,id,0)).clients[0].kind,'plateau');
 assert.equal((await f.care.trainingDecisions(coach,0)).clients[0].reason,'no-program');
 await assert.rejects(()=>s.trainingDecisions(stranger,id,0),e=>e.status===404);
 f.sql.prepare("UPDATE workspace_clients SET state='archived' WHERE workspace_id=?").run(id);assert.equal((await s.trainingDecisions(ext,id,0)).clients.length,0);
 f.sql.prepare("UPDATE workspace_clients SET state='active' WHERE workspace_id=?").run(id);
 f.sql.prepare("DELETE FROM audit_events WHERE id=?").run('workspace-program-assigned:workspace-'+p.id);
 assert.equal((await s.trainingDecisions(ext,id,0)).clients[0].reason,'no-program');
 f.sql.prepare("UPDATE coach_workspaces SET state='paused' WHERE id=?").run(id);await assert.rejects(()=>s.trainingDecisions(ext,id,0),e=>e.status===403);
});
test('final snapshot guard rejects permission withdrawn during history read',async t=>{
 const f=platform(t,{now});await f.connect();const p=assignment();await f.care.assign(coach,client.userId,p);await seedWorkouts(f,f.training);
 let raced=false;const base=f.db.prepare.bind(f.db);f.db.prepare=q=>{if(q.startsWith('WITH selected')&&!raced){raced=true;f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);}return base(q);};
 await assert.rejects(()=>f.care.trainingDecisions(coach,0),e=>e.status===403);assert.ok(raced);
});
test('50-seat workspace board stays bounded with 50 assigned programs and 200 stored workouts',async t=>{
 const f=platform(t,{now});await f.connect();const {s,id}=await external(f),training=trainingStore(f.db,config);
 const p=assignment();await s.assign(ext,id,client.userId,p);await seedWorkouts(f,training);const pid='workspace-'+p.id;
 for(let n=0;n<49;n++){
  const who='seat-'+n;
  f.sql.prepare("INSERT INTO workspace_clients(workspace_id,client_id,state,profile_json,version,joined_at,updated_at) VALUES(?,?,'active','{}',1,'now','now')").run(id,who);
  for(const c of ['terms','privacy','health','team'])f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run(who+c,who,c,CONSENT_REVISION,'2026-01-01');
  const other='workspace-'+randomUUID();
  f.sql.prepare('INSERT INTO workspace_programs(id,workspace_id,client_id,author_name,title,items_json,created_at) SELECT ?,workspace_id,?,author_name,title,items_json,created_at FROM workspace_programs WHERE id=?').run(other,who,pid);
  f.sql.prepare("INSERT INTO training_access(user_id,mode,program_id,updated_at) VALUES(?,'coached',?,?)").run(who,other,now);
  f.sql.prepare("INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) VALUES(?,?,?,'workspace_program_assigned',?)").run('workspace-program-assigned:'+other,ext.userId,who,now);
  f.sql.prepare("INSERT INTO training_sessions(id,owner_id,status,items_json,started_at,finished_at,pain_before,pain_after,planned_sets,completed_sets,version,plan_mode,program_id) SELECT id||?,?,'completed',items_json,started_at,finished_at,pain_before,pain_after,planned_sets,completed_sets,version,'coached',? FROM training_sessions WHERE owner_id=? AND program_id=?").run(who,who,other,client.userId,pid);
 }
 let queries=0;const base=f.db.prepare.bind(f.db);f.db.prepare=q=>{queries++;return base(q);};const board=await s.trainingDecisions(ext,id,0);
 assert.equal(board.total,50);assert.equal(board.clients.length,50);assert.ok(board.clients.every(c=>c.kind==='plateau'));assert.ok(queries<=13);
});

test('workspace revocation during history read rejects the whole snapshot',async t=>{
 const f=platform(t,{now});await f.connect();const {s,id}=await external(f),training=trainingStore(f.db,config);await s.assign(ext,id,client.userId,assignment());await seedWorkouts(f,training);
 let raced=false;const base=f.db.prepare.bind(f.db);f.db.prepare=q=>{if(q.startsWith('WITH selected')&&!raced){raced=true;f.sql.prepare("UPDATE workspace_clients SET state='revoked' WHERE workspace_id=?").run(id);}return base(q);};
 await assert.rejects(()=>s.trainingDecisions(ext,id,0),e=>e.status===403);assert.ok(raced);
});
test('a larger roster paginates without returning inaccessible clients or duplicating IDs',async t=>{
 const f=platform(t,{now});await f.connect();
 for(let n=0;n<51;n++){
  const who='clinic-seat-'+String(n).padStart(2,'0');
  f.sql.prepare("INSERT INTO care_profiles(user_id,name,goal,experience,equipment,days,medical_json,updated_at) VALUES(?,?,'training','experience','gym',3,'{}',?)").run(who,who,now);
  f.sql.prepare("INSERT INTO care_connections(id,client_id,staff_email,active,scope,medical_access,nutrition_access,created_at) VALUES(?,?,?,1,'care',0,0,?)").run(randomUUID(),who,coach.email,now);
  for(const c of ['terms','privacy','health','team'])f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run(who+c,who,c,CONSENT_REVISION,'2026-01-01');
 }
 const first=await f.care.trainingDecisions(coach,0),second=await f.care.trainingDecisions(coach,1);
 assert.equal(first.total,52);assert.equal(second.total,52);
 assert.equal(first.clients.length,50);assert.equal(second.clients.length,2);
 assert.equal(new Set([...first.clients,...second.clients].map(c=>c.clientId)).size,52);
});
