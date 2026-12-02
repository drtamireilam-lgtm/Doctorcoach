import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger} from './platform-db.mjs';
import {careStore} from '../lib/care-store.ts';
import {coachWorkspacesStore} from '../lib/coach-workspaces.ts';
import {defaultPrescription} from '../lib/training.ts';
import {coachBoardRows,coachCalendarTotals,coachNextAction,matchesCoachBoard} from '../lib/smart-coach-board.ts';
const cfg={ownerProgramEmails:doctor.email,clinicianEmails:doctor.email,adminEmails:doctor.email};
const now='2026-12-01T22:30:00.000Z',today='2026-12-02',from='2026-11-18',to='2026-12-01';
const slot=(n,exerciseId='bench')=>({...defaultPrescription(exerciseId),dayId:String(n),occurrenceId:randomUUID()});
const items=[slot(1),slot(2),slot(3,'cardio:walking')];
const plan=()=>({id:randomUUID(),title:'Synthetic training plan',items});
const calendar=(f,programId,day,patch={})=>{
 const o={owner:client.userId,kind:'workout',dayId:'1',mode:'coached',reminder:0,...patch};
 f.sql.prepare('INSERT INTO training_calendar_entries(id,owner_id,day,kind,day_id,plan_mode,program_id,reminder,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),o.owner,day,o.kind,o.dayId,o.mode,programId,o.reminder,now,now);
};
const session=(f,programId,at,patch={})=>{
 const o={owner:client.userId,mode:'coached',status:'completed',dayId:'1',exerciseId:'bench',retro:null,...patch};
 f.sql.prepare('INSERT INTO training_sessions(id,owner_id,status,items_json,started_at,finished_at,planned_sets,completed_sets,pain_before,plan_mode,program_id,retrospective_json) VALUES(?,?,?,?,?,?,1,1,0,?,?,?)').run(randomUUID(),o.owner,o.status,JSON.stringify([{...slot(o.dayId,o.exerciseId),results:[{done:true,weight:10,reps:5}]}]),at,at,o.mode,programId,o.retro?JSON.stringify(o.retro):null);
};
async function clinic(t){const f=platform(t,{now});await f.connect();const care=careStore(f.db,cfg),p=plan();await care.assign(coach,client.userId,p);return {...f,care,p};}
test('14 elapsed Israel days: due own strength slots only, exact date/version/day, one match per entry',async t=>{
 const f=await clinic(t),id=f.p.id;
 calendar(f,id,from); // exact start of elapsed window
 calendar(f,id,'2026-11-23',{dayId:'2'});
 calendar(f,id,'2026-11-25',{reminder:1});
 calendar(f,id,'2026-11-26',{dayId:'3'}); // cardio slot hidden even if unrecorded
 calendar(f,id,'2026-11-27',{kind:'rest',dayId:null});
 calendar(f,'superseded','2026-11-28');
 calendar(f,null,'2026-11-29',{mode:'self'});
 calendar(f,id,to);
 calendar(f,id,today);
 calendar(f,id,'2026-12-03');
 calendar(f,id,'2026-11-17');
 // 22:00 UTC is midnight in Israel in winter. Two workouts must count as one scheduled slot.
 session(f,id,'2026-11-17T22:00:00.000Z');session(f,id,'2026-11-18T10:00:00.000Z');
 session(f,id,'2026-11-23T11:00:00.000Z',{dayId:'1'}); // wrong day
 session(f,id,'2026-11-25T10:00:00.000Z',{retro:{source:'free',date:'2026-11-25',before:0}});
 session(f,'superseded','2026-11-25T12:00:00.000Z');
 session(f,id,'2026-11-25T13:00:00.000Z',{exerciseId:'cardio:walking'}); // not strength
 session(f,id,'2026-11-30T22:00:00.000Z',{retro:{source:'program',date:to,before:0}});
 const snapshot=JSON.stringify(f.sql.prepare('SELECT * FROM training_calendar_entries ORDER BY day').all());
 const result=(await f.care.trainingDecisions(coach,0)).clients[0];
 assert.deepEqual(result.calendar,{from,to,planned:4,recorded:2,unrecorded:2,lastUnrecordedDay:'2026-11-25'});
 assert.equal((await f.care.trainingDecisions(doctor,0)).clients[0].calendar,null,'other connected clinician must not see calendar');
 assert.ok(!JSON.stringify(result.calendar).includes('reminder'));assert.equal(JSON.stringify(f.sql.prepare('SELECT * FROM training_calendar_entries ORDER BY day').all()),snapshot);
 // Reassignment makes the historical schedule unavailable in the current view.
 await f.care.assign(coach,client.userId,plan());assert.equal((await f.care.trainingDecisions(coach,0)).clients[0].calendar.planned,0);
});
test('calendar summary never confuses unavailable scope or no schedule with zero adherence',async t=>{
 const f=await clinic(t);assert.deepEqual((await f.care.trainingDecisions(coach,0)).clients[0].calendar,{from,to,planned:0,recorded:0,unrecorded:0,lastUnrecordedDay:null});
 assert.equal((await f.care.trainingDecisions(doctor,0)).clients[0].calendar,null);
 await assert.rejects(f.care.trainingDecisions(stranger,0),e=>e.status===403);
 calendar(f,f.p.id,to);f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
 assert.equal((await f.care.trainingDecisions(coach,0)).clients.length,0);
});
test('calendar and permissions rechecked after concurrent data change',async t=>{
 const f=await clinic(t);calendar(f,f.p.id,to);
 let changed=false;const base=f.db.prepare.bind(f.db);
 f.db.prepare=q=>{if(q.startsWith('WITH selected')&&!changed){changed=true;f.sql.prepare('DELETE FROM training_calendar_entries WHERE owner_id=?').run(client.userId);}return base(q);};
 await assert.rejects(f.care.trainingDecisions(coach,0),e=>e.status===403);assert.equal(changed,true);
});
test('external workspace receives only its own current audited program, no clinic/private data',async t=>{
 const f=await clinic(t),ext={userId:'external',email:'external@example.test'},w=coachWorkspacesStore(f.db,cfg),id=randomUUID();
 await w.saveProfile(ext,{id,version:0,profile:{name:'External',businessName:'Gym',specialties:'strength',bio:''}});
 await w.license(doctor,{workspaceId:id,version:1,plan:'growth',state:'active',licenseUntil:'2027-01-01T00:00:00Z'});
 const invite=await w.invite(ext,{workspaceId:id,email:client.email});await w.accept(client,{code:invite.code,consent:true,profile:{name:'Client',goal:'Strength',experience:'',equipment:'Gym',days:3}});
 calendar(f,f.p.id,'2026-11-25');
 const p=plan();await w.assign(ext,id,client.userId,p);const pid='workspace-'+p.id;
 calendar(f,pid,to);session(f,pid,'2026-12-01T12:00:00.000Z');
 assert.deepEqual((await w.trainingDecisions(ext,id,0)).clients[0].calendar,{from,to,planned:1,recorded:1,unrecorded:0,lastUnrecordedDay:null});
 assert.equal((await f.care.trainingDecisions(coach,0)).clients[0].calendar,null);
 await assert.rejects(w.trainingDecisions(stranger,id,0),e=>e.status===404);
 f.sql.prepare("UPDATE workspace_clients SET state='archived' WHERE workspace_id=?").run(id);assert.equal((await w.trainingDecisions(ext,id,0)).clients.length,0);
});
test('transparent prioritization, independent filters, no conclusions without source data',()=>{
 const activity={programTitle:'Plan',programStarted:true,completedThisWeek:1,lastCompletedAt:now};
 const roster=[{id:'a',name:'A',activity},{id:'b',name:'B',activity,unread:2},{id:'c',name:'C',activity,pendingVideos:1},{id:'d',name:'D'},{id:'e',name:'E',activity}];
 const summary={from,to,planned:4,recorded:2,unrecorded:2,lastUnrecordedDay:to};
 const decisions=[{clientId:'a',kind:'progressing',calendar:summary,exercises:[]},{clientId:'b',kind:'stable',calendar:{...summary,recorded:4,unrecorded:0,lastUnrecordedDay:null},exercises:[]},{clientId:'e',kind:'decline',calendar:summary,exercises:[]}];
 const rows=coachBoardRows(roster,decisions,new Date(now)),byId=Object.fromEntries(rows.map(r=>[r.id,r]));
 assert.equal(byId.a.reason,'unrecorded-schedule');assert.equal(coachNextAction(byId.a).tab,'programs');
 assert.equal(coachNextAction(byId.e).tab,'progress');assert.equal(coachNextAction(byId.b).tab,'messages');assert.equal(coachNextAction(byId.c).tab,'videos');assert.equal(coachNextAction(byId.d),null);
 assert.deepEqual(rows.filter(r=>matchesCoachBoard(r,'calendar')).map(r=>r.id),['e','a']);
 assert.equal(rows.filter(r=>matchesCoachBoard(r,'action')).length,4);
 assert.deepEqual(coachCalendarTotals(rows),{coverage:3,scheduled:3,planned:12,recorded:8,unrecorded:4,needsReview:2,actions:4});
});
