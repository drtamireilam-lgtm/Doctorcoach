import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,client,doctor,coach,stranger} from './platform-db.mjs';
import {consultationSummaryStore} from '../lib/consultation-summary-store.ts';
import {teamTasksStore} from '../lib/team-tasks-store.ts';
import {notificationsStore} from '../lib/notifications-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
import {emptyConsultation} from '../lib/consultation-summary.ts';
import {SHIRA_COORDINATOR_EMAIL,followupBucket} from '../lib/medical-followup.ts';
const shira={userId:'shira',email:SHIRA_COORDINATOR_EMAIL};
const config={clinicianEmails:doctor.email,adminEmails:doctor.email,ownerProgramEmails:doctor.email,operationsEmails:shira.email};
const at='2026-12-01T10:00:00Z';
async function fixture(t,linked=true){
 const f=platform(t);await f.connect();await f.care.saveStaff(doctor,{...shira,name:'שירה',role:'coordinator',active:true});
 if(linked){const invite=await f.care.createInvite(doctor,{emails:[doctor.email,coach.email,shira.email]});await f.care.acceptInvite(client,{code:invite.code,consent:true});}
 const id=crypto.randomUUID();f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,'medical-video','Synthetic consultation','tamir',30,5000,'fixture','completed',?,?,?,?)").run(id,client.userId,'Synthetic patient',at,at,at,at);
 const store=consultationSummaryStore(f.db,config),tasks=teamTasksStore(f.db,config);
 const payload=(version,state='shared',day='2026-12-15')=>({appointmentId:id,clientId:client.userId,version,requestId:crypto.randomUUID(),state,confirmed:state==='shared',content:{...emptyConsultation(),reason:'PRIVATE CLINICAL MARKER',findings:'SECRET FINDINGS',followupDate:day}});
 return {...f,id,store,tasks,payload};
}
test('private draft sends nothing; shared date creates clinical and minimal Shira tasks atomically',async t=>{
 const f=await fixture(t);await f.store.save(doctor,f.payload(0,'draft'));assert.equal((await f.tasks.followups(doctor)).items.length,0);assert.equal((await f.tasks.list(shira)).tasks.length,0);
 const p=f.payload(1);await f.store.save(doctor,p);await f.store.save(doctor,p);const d=await f.tasks.followups(doctor);assert.equal(d.items.length,1);assert.equal(d.items[0].appointmentId,f.id);assert.equal(d.items[0].dueDay,'2026-12-15');assert.equal(d.items[0].coordination,'open');
 const s=await f.tasks.list(shira);assert.equal(s.tasks.length,1);assert.equal(s.tasks[0].title,'תיאום מעקב');assert.equal(s.tasks[0].followupAppointmentId,undefined);assert.equal(s.tasks[0].canEdit,false);assert.equal(s.tasks[0].dueDay,'2026-12-15');assert.ok(!JSON.stringify(s).includes('SECRET FINDINGS'));assert.ok(!JSON.stringify(s).includes('PRIVATE CLINICAL MARKER'));assert.equal((await f.tasks.coordinatorFollowupNotification(shira)).n,1);
 await assert.rejects(()=>f.tasks.followups(shira),e=>e.status===403);await assert.rejects(()=>f.store.get(shira,client.userId,f.id),e=>e.status===403);await assert.rejects(()=>f.tasks.history(shira,d.items[0].id),e=>e.status===403);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM care_tasks').get().n,2);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM care_task_events').get().n,2);
});
test('secretary completion is independent; doctor reschedule and close update both without replacing shared summary',async t=>{
 const f=await fixture(t);await f.store.save(doctor,f.payload(0));let d=(await f.tasks.followups(doctor)).items[0],s=(await f.tasks.list(shira)).tasks[0];
 await f.tasks.update(shira,{action:'state',id:s.id,version:s.version,state:'completed'});d=(await f.tasks.followups(doctor)).items[0];assert.equal(d.coordination,'completed');assert.equal(d.state,'open');
 await f.tasks.updateFollowup(doctor,{action:'reschedule',id:d.id,version:d.version,dueDay:'2026-12-20'});d=(await f.tasks.followups(doctor)).items[0];s=(await f.tasks.list(shira)).tasks[0];assert.equal(d.dueDay,'2026-12-20');assert.equal(s.dueDay,d.dueDay);assert.equal(s.state,'open');assert.equal((await f.store.get(client,client.userId,f.id)).shared.content.followupDate,'2026-12-15');
 await f.store.save(doctor,f.payload(1));assert.equal((await f.tasks.followups(doctor)).items[0].dueDay,'2026-12-20');
 await assert.rejects(()=>f.tasks.updateFollowup(shira,{action:'complete',id:s.id,version:s.version}),e=>e.status===403);
 await assert.rejects(()=>f.tasks.update(doctor,{id:d.id,version:d.version,action:'edit',title:'secret',details:'clinical',assigneeEmail:doctor.email,dueDay:d.dueDay}),e=>e.status===403);
 await f.tasks.updateFollowup(doctor,{action:'complete',id:d.id,version:d.version});assert.equal((await f.tasks.followups(doctor)).items.length,0);assert.equal((await f.tasks.list(shira)).tasks[0].state,'completed');assert.equal(await f.tasks.coordinatorFollowupNotification(shira),null);
});
test('no authorized coordinator link means no disclosure; ensure can create once link is granted',async t=>{
 const f=await fixture(t,false);await f.store.save(doctor,f.payload(0));assert.equal((await f.tasks.followups(doctor)).items[0].coordination,'unavailable');assert.equal((await f.tasks.list(shira)).tasks.length,0);
 const invite=await f.care.createInvite(doctor,{emails:[doctor.email,coach.email,shira.email]});await f.care.acceptInvite(client,{code:invite.code,consent:true});
 await f.store.ensureFollowup(doctor,client.userId,f.id);await f.store.ensureFollowup(doctor,client.userId,f.id);assert.equal((await f.tasks.list(shira)).tasks.length,1);
 f.sql.prepare('UPDATE care_connections SET active=0 WHERE staff_email=?').run(shira.email);assert.equal((await f.tasks.list(shira)).tasks.length,0);assert.equal((await f.tasks.followups(doctor)).items[0].coordination,'unavailable');
});
test('changed published date reopens; removed date closes both; private edit alone never changes tasks',async t=>{
 const f=await fixture(t);await f.store.save(doctor,f.payload(0));await f.store.save(doctor,f.payload(1,'draft','2026-12-22'));assert.equal((await f.tasks.followups(doctor)).items[0].dueDay,'2026-12-15');
 await f.store.save(doctor,f.payload(2,'shared','2026-12-22'));assert.equal((await f.tasks.followups(doctor)).items[0].dueDay,'2026-12-22');assert.equal((await f.tasks.list(shira)).tasks[0].dueDay,'2026-12-22');
 await f.store.save(doctor,f.payload(3,'shared',''));assert.equal((await f.tasks.followups(doctor)).items.length,0);assert.equal((await f.tasks.list(shira)).tasks[0].state,'completed');
});
test('consent reversal and cross-role access deny linked tasks, audit failure rolls the summary back',async t=>{
 const f=await fixture(t);f.sql.exec("CREATE TRIGGER fail_follow_audit BEFORE INSERT ON care_task_events BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");await assert.rejects(()=>f.store.save(doctor,f.payload(0)));assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_summary_events').get().n,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM care_tasks').get().n,0);
 f.sql.exec('DROP TRIGGER fail_follow_audit');await f.store.save(doctor,f.payload(0));await assert.rejects(()=>f.tasks.followups(client),e=>e.status===403);await assert.rejects(()=>f.tasks.followups(coach),e=>e.status===403);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);assert.equal((await f.tasks.followups(doctor)).items.length,0);assert.equal((await f.tasks.list(shira)).tasks.length,0);assert.equal(await f.tasks.coordinatorFollowupNotification(shira),null);
});
test('bucket uses ISO Israel-local dates',()=>{assert.equal(followupBucket('2026-12-01','2026-12-02'),'overdue');assert.equal(followupBucket('2026-12-02','2026-12-02'),'today');assert.equal(followupBucket('2026-12-03','2026-12-02'),'upcoming');});

test('notification is generic, consent-gated and only for the assigned coordinator',async t=>{
 const f=await fixture(t);await f.store.save(doctor,f.payload(0));const n=notificationsStore(f.db,config);assert.deepEqual(await n.list(shira),{enabled:false,items:[]});
 f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run('shira-notify',shira.userId,'notifications',CONSENT_REVISION,at);
 const list=await n.list(shira),notice=list.items.find(i=>i.kind==='care-followup');assert.ok(notice);assert.equal(notice.section,'dashboard');assert.equal(notice.count,1);assert.ok(!JSON.stringify(notice).includes('SECRET FINDINGS'));assert.ok(!JSON.stringify(notice).includes('Synthetic patient'));
 f.sql.prepare('UPDATE care_connections SET active=0 WHERE staff_email=?').run(shira.email);assert.ok(!(await n.list(shira)).items.some(i=>i.kind==='care-followup'));
});
test('a stale same-timestamp completion does not close a newly rescheduled coordination task',async t=>{
 const f=await fixture(t);await f.store.save(doctor,f.payload(0));const prior=(await f.tasks.followups(doctor)).items[0];
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-02T09:00:00Z')});
 await f.tasks.updateFollowup(doctor,{action:'reschedule',id:prior.id,version:prior.version,dueDay:'2026-12-24'});
 await assert.rejects(()=>f.tasks.updateFollowup(doctor,{action:'complete',id:prior.id,version:prior.version}),e=>e.status===409);
 const clinical=(await f.tasks.followups(doctor)).items[0],coord=(await f.tasks.list(shira)).tasks[0];assert.equal(clinical.dueDay,'2026-12-24');assert.equal(coord.dueDay,'2026-12-24');assert.equal(coord.state,'open');
});
test('relinking and ensuring a prior shared summary uses the current rescheduled date',async t=>{
 const f=await fixture(t);await f.store.save(doctor,f.payload(0));const d=(await f.tasks.followups(doctor)).items[0];
 f.sql.prepare('UPDATE care_connections SET active=0 WHERE staff_email=?').run(shira.email);
 await f.tasks.updateFollowup(doctor,{action:'reschedule',id:d.id,version:d.version,dueDay:'2026-12-28'});
 f.sql.prepare('UPDATE care_connections SET active=1 WHERE staff_email=?').run(shira.email);
 await f.store.ensureFollowup(doctor,client.userId,f.id);const s=(await f.tasks.list(shira)).tasks[0];assert.equal(s.dueDay,'2026-12-28');assert.equal(s.state,'open');
});
