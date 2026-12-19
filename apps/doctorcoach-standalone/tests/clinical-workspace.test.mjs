import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {clinicalWorkspaceStore} from '../lib/clinical-workspace-store.ts';
import {clinicalBoard} from '../lib/clinical-board-store.ts';
import {nutritionServicesStore} from '../lib/nutrition-services-store.ts';
import {jointCarePlanStore} from '../lib/joint-care-plan-store.ts';
import {conditionPathwaysStore} from '../lib/condition-pathways-store.ts';
import {coordinatedReferralStore} from '../lib/coordinated-care-referral-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const diet={userId:'dietitian-synthetic',email:'diet@example.test'};
const config={adminEmails:doctor.email,clinicianEmails:doctor.email,ownerProgramEmails:doctor.email,liorEmail:diet.email,exclusiveMedical:true};
const now='2026-12-03T10:00:00.000Z',u=client.userId;
async function fixture(t){
 const f=platform(t,{now});await f.connect();await f.care.saveStaff(doctor,{email:diet.email,name:'Synthetic dietitian',role:'dietitian',active:true});verifySyntheticDietitian(f,diet.email);
 const inv=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email]});await f.care.acceptInvite(client,{code:inv.code,consent:true});
 const offer={id:randomUUID(),title:'SYNTHETIC nutrition service',description:'SYNTHETIC service description',provider:'lior',format:'video',durationMinutes:45,priceAgorot:40000,priceConfirmed:true,status:'listed',bookingUrl:'',version:0};
 await nutritionServicesStore(f.db,config).save(diet,offer);
 const appointment=(patch={})=>{const id=randomUUID(),p={clientId:u,provider:'lior',state:'requested',start:null,end:null,serviceId:offer.id,...patch};f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,meeting_url,staff_note,payment_reference,created_at,updated_at) VALUES(?,?,?,?,'SYNTHETIC appointment',?,45,40000,'SECRET PREFERENCE',?,?,?,'https://example.test/SECRET-LINK','SECRET NOTE','SECRET PAYMENT',?,?)").run(id,p.clientId,'Synthetic patient',p.serviceId,p.provider,p.state,p.start,p.end,now,now);return id;};
 return {...f,offer,appointment,store:clinicalWorkspaceStore(f.db,config),plan:jointCarePlanStore(f.db,config),paths:conditionPathwaysStore(f.db,config),ref:coordinatedReferralStore(f.db,config)};
}
const change=(id,action,extra={})=>({id,version:1,action,confirmed:true,...extra});
test('scoped existing nutrition appointments, agreed scheduling, overlap/version/service guards, no financial or private fields',async t=>{
 const f=await fixture(t),a=f.appointment(),other=f.appointment({clientId:stranger.userId}),medical=f.appointment({provider:'tamir'}),past=f.appointment({state:'completed',start:'2026-12-01T09:00:00.000Z',end:'2026-12-01T09:45:00.000Z'}),old=f.appointment({state:'completed',start:'2026-09-01T09:00:00.000Z',end:'2026-09-01T09:45:00.000Z'});
 for(const actor of [doctor,diet,client]){
  const b=await f.store.list(actor,u);assert.deepEqual(new Set(b.appointments.map(x=>x.id)),new Set([a,past]));assert.equal(b.canManageAppointments,actor===diet);
  assert.ok(!JSON.stringify(b).includes('SECRET'));assert.ok(!JSON.stringify(b).includes(diet.email));
 }
 assert.equal((await f.store.list(diet,u,'2026-09-01','2026-09-02')).appointments.some(x=>x.id===old),true);
 for(const actor of [doctor,client,coach,stranger])await assert.rejects(()=>f.store.change(actor,u,change(a,'schedule',{localTime:'2026-12-04T12:00'})),e=>e.status===403);
 for(const id of [medical,other])await assert.rejects(()=>f.store.change(diet,u,change(id,'schedule',{localTime:'2026-12-04T12:00'})),e=>e.status===409);
 await assert.rejects(()=>f.store.change(diet,u,change(a,'schedule',{localTime:'2026-12-04T12:00',confirmed:false})),e=>e.status===400);
 await assert.rejects(()=>f.store.change(diet,u,change(a,'schedule',{localTime:'2026-12-02T12:00'})),e=>e.status===400);
 await assert.rejects(()=>f.store.change(diet,u,change(a,'schedule',{localTime:'2026-02-30T12:00'})),e=>e.status===400);
 await assert.rejects(()=>f.store.change(diet,u,change(a,'cancel')),e=>e.status===400);
 f.sql.prepare("UPDATE consultation_services SET status='draft' WHERE id=?").run(f.offer.id);
 await assert.rejects(()=>f.store.change(diet,u,change(a,'schedule',{localTime:'2026-12-04T12:00'})),e=>e.status===409);
 f.sql.prepare("UPDATE consultation_services SET status='listed' WHERE id=?").run(f.offer.id);
 const saved=(await f.store.change(diet,u,change(a,'schedule',{localTime:'2026-12-04T12:00'}))).appointments.find(x=>x.id===a);
 assert.equal(saved.startsAt,'2026-12-04T10:00:00.000Z');assert.equal(saved.endsAt,'2026-12-04T10:45:00.000Z');assert.equal(saved.version,2);assert.equal(saved.state,'scheduled');
 assert.equal((await f.store.list(client,u)).appointments.find(x=>x.id===a).startsAt,saved.startsAt);
 const fields=f.sql.prepare('SELECT preference,meeting_url,staff_note,payment_reference,payment_state,price_agorot FROM care_appointments WHERE id=?').get(a);
 assert.deepEqual({...fields},{preference:'SECRET PREFERENCE',meeting_url:'https://example.test/SECRET-LINK',staff_note:'SECRET NOTE',payment_reference:'SECRET PAYMENT',payment_state:'unpaid',price_agorot:40000});
 await assert.rejects(()=>f.store.change(diet,u,change(a,'schedule',{localTime:'2026-12-05T12:00'})),e=>e.status===409);
 await assert.rejects(()=>f.store.change(diet,u,change(a,'complete',{version:2})),e=>e.status===409);
 const second=f.appointment();
 await assert.rejects(()=>f.store.change(diet,u,change(second,'schedule',{localTime:'2026-12-04T12:30'})),e=>e.status===409);
 const board=await clinicalBoard(f.db,diet,config,{filter:'appointments'});assert.equal(board.clients[0].activeNutritionAppointments,2);assert.equal(board.clients[0].nextNutritionAt,saved.startsAt);
 f.sql.prepare("UPDATE care_appointments SET starts_at='2026-12-03T08:00:00.000Z',ends_at='2026-12-03T08:45:00.000Z' WHERE id=?").run(a);
 const done=(await f.store.change(diet,u,change(a,'complete',{version:2}))).appointments.find(x=>x.id===a);assert.equal(done.state,'completed');
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM appointment_status_history WHERE appointment_id=?").get(a).n,3);
});
test('report uses current sharing and exact pair; period bounds and revoked items never counted',async t=>{
 const f=await fixture(t);
 const p=(await f.plan.change(doctor,u,{id:randomUUID(),action:'create',kind:'task',assignee:'dietitian',title:'SECRET TASK',detail:'SECRET DETAIL',confirmed:true})).items[0];
 const shared=(await f.plan.change(client,u,{id:p.id,version:p.version,action:'share',confirmed:true})).items[0];
 await f.plan.change(diet,u,{id:p.id,version:shared.version,action:'progress',progress:'done',confirmed:true});
 const r=(await f.ref.change(doctor,u,{id:randomUUID(),action:'create',category:'follow-up',summary:'SECRET REF',question:'SECRET QUESTION',confirmed:true})).referrals[0];
 const rs=(await f.ref.change(client,u,{id:r.id,version:r.version,action:'share',confirmed:true})).referrals[0];await f.ref.change(diet,u,{id:r.id,version:rs.version,action:'complete',confirmed:true});
 const pth=(await f.paths.change(doctor,u,{id:randomUUID(),action:'create',condition:'diabetes',focus:'SECRET PATH',confirmed:true})).pathways[0];
 const ps=(await f.paths.change(client,u,{id:pth.id,version:pth.version,action:'share',confirmed:true})).pathways[0];
 const ci=(await f.paths.change(client,u,{id:randomUUID(),pathwayId:ps.id,version:ps.version,action:'submit',observations:'SECRET CHECKIN',confirmed:true})).pathways[0].checkins[0];
 // Wrong pair and pending current-pair records do not enter the report.
 f.sql.prepare("INSERT INTO joint_care_items(id,client_id,author_id,author_role,physician_email,dietitian_email,kind,assignee,title,detail,consent_state,progress,progress_at,created_at,updated_at,consent_at) VALUES(?,?,?,'physician',?,?,'task','physician','SECRET LEGACY','SECRET LEGACY','shared','done',?,?,?,?)").run(randomUUID(),u,doctor.userId,doctor.email,coach.email,now,now,now,now);
 await f.plan.change(doctor,u,{id:randomUUID(),action:'create',kind:'goal',assignee:'patient',title:'SECRET PENDING',detail:'SECRET PENDING',confirmed:true});

 for(const actor of [doctor,diet,client]){
  const result=await f.store.list(actor,u,'2026-12-03','2026-12-03');assert.deepEqual(result.report,{openGoals:0,openTasks:0,reviewRequests:0,activePathways:1,completedItems:1,completedReferrals:1,sharedCheckins:1,updatedItems:1,nextDueDay:null});assert.ok(!JSON.stringify(result).includes('SECRET'));
 }
 const outside=(await f.store.list(diet,u,'2026-12-02','2026-12-02')).report;assert.equal(outside.completedItems,0);assert.equal(outside.sharedCheckins,0);assert.equal(outside.activePathways,1);
 assert.equal((await clinicalBoard(f.db,doctor,config,{filter:'pathways'})).clients[0].activePathways,1);
 const current=(await f.plan.list(client,u)).items.find(x=>x.id===p.id);await f.plan.change(client,u,{id:p.id,version:current.version,action:'revoke',confirmed:true});
 await f.paths.change(client,u,{id:ci.id,version:ci.version,action:'withdraw-checkin',confirmed:true});
 const next=(await f.store.list(diet,u)).report;assert.equal(next.completedItems,0);assert.equal(next.sharedCheckins,0);
 await f.paths.change(client,u,{id:ps.id,version:ps.version,action:'revoke',confirmed:true});assert.equal((await f.store.list(diet,u)).report.activePathways,0);
 for(const dates of [['2025-01-01','2026-12-03'],['2026-12-03','2026-12-02'],['2026-12-03','2026-12-04'],['2026-02-30','2026-12-03']])await assert.rejects(()=>f.store.list(diet,u,...dates),e=>e.status===400);
});
test('consent and active exact roles checked on read and write including immediately before update',async t=>{
 const f=await fixture(t),id=f.appointment();
 for(const a of [coach,stranger])await assert.rejects(()=>f.store.list(a,u),e=>e.status===403);
 assert.equal((await clinicalWorkspaceStore(f.db,{...config,liorEmail:undefined}).list(doctor,u)).viewer,'unavailable');
 f.sql.prepare('UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?').run(u,diet.email);
 for(const a of [doctor,diet,client]){const v=await f.store.list(a,u);assert.equal(v.viewer,'unavailable');assert.equal(v.report,null);assert.deepEqual(v.appointments,[]);}
 await assert.rejects(()=>f.store.change(diet,u,change(id,'schedule',{localTime:'2026-12-04T12:00'})),e=>e.status===403);
 f.sql.prepare('UPDATE care_connections SET nutrition_access=1 WHERE client_id=? AND staff_email=?').run(u,diet.email);
 f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,0,?)").run(randomUUID(),u,'team',CONSENT_REVISION,'2099-01-01T00:00:00Z');
 assert.equal((await f.store.list(diet,u)).viewer,'unavailable');f.sql.prepare('DELETE FROM user_consents WHERE accepted=0').run();
 const prepare=f.db.prepare.bind(f.db);let raced=false;f.db.prepare=q=>{const s=prepare(q);if(!q.startsWith('UPDATE care_appointments SET'))return s;return {bind(...args){const stmt=s.bind(...args);return {...stmt,async first(){if(!raced){raced=true;f.sql.prepare('UPDATE nutrition_credentials SET active=0 WHERE email=?').run(diet.email);}return stmt.first();}};}};};
 await assert.rejects(()=>f.store.change(diet,u,change(id,'schedule',{localTime:'2026-12-04T12:00'})),e=>e.status===409);assert.equal(f.sql.prepare('SELECT state FROM care_appointments WHERE id=?').get(id).state,'requested');
 assert.equal((await f.store.list(doctor,u)).viewer,'unavailable');
});

test('dietitian scheduling respects an overlapping legacy follow-up without disclosing the other client',async t=>{
 const f=await fixture(t),id=f.appointment();
 f.appointment({clientId:stranger.userId,state:'followup',start:'2026-12-04T10:00:00.000Z',end:'2026-12-04T10:45:00.000Z'});
 const book=localTime=>f.store.change(diet,u,change(id,'schedule',{localTime}));
 await assert.rejects(()=>book('2026-12-04T12:30'),e=>e.status===409&&!e.message.includes(stranger.userId));
 const result=await book('2026-12-04T12:45');
 assert.deepEqual(result.appointments.map(a=>[a.id,a.state]),[[id,'scheduled']]);
});
