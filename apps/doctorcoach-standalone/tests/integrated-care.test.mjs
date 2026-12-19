import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {integratedCareStore} from '../lib/integrated-care-store.ts';
import {personalNutritionPlanStore} from '../lib/personal-nutrition-plan-store.ts';
import {emptyPersonalPlan} from '../lib/personal-nutrition-plan.ts';
import {nutritionWorklist} from '../lib/nutrition-worklist-store.ts';
import {nutritionPlanFollowupNotifications} from '../lib/nutrition-plan-followup-notifications.ts';
import {onboardingStore} from '../lib/onboarding-store.ts';
import {labSeries} from '../lib/integrated-care.ts';
import {consultationJourney} from '../lib/appointment-navigation.ts';
import {patientMedicalHref,patientMedicalTarget} from '../lib/medical-timeline-navigation.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const diet={userId:'diet',email:'diet@example.test'},u=client.userId,day='2026-12-04',config={adminEmails:doctor.email,clinicianEmails:doctor.email,ownerProgramEmails:doctor.email,liorEmail:diet.email,exclusiveMedical:true};
async function setup(t){
 const f=platform(t,{now:day+'T10:00:00Z'});await f.connect();await f.care.saveStaff(doctor,{email:diet.email,name:'Synthetic dietitian',role:'dietitian',active:true});verifySyntheticDietitian(f,diet.email);
 const inv=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email]});await f.care.acceptInvite(client,{code:inv.code,consent:true});
 for(const a of [client,diet])f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)").run(id(),a.userId,'notifications',CONSENT_REVISION,day);
 return {...f,s:integratedCareStore(f.db,config),p:personalNutritionPlanStore(f.db,config)};
}
test('approved version feedback, private queues, review and consent withdrawal',async t=>{
 const f=await setup(t),content={...emptyPersonalPlan(),title:'Synthetic plan',goals:['adequacy'],meals:[{time:'breakfast',context:'all-days',foods:['bread'],alternatives:[],description:'Synthetic discussion',alternativesNote:''}],allergies:'Synthetic review',clinicalContext:'Synthetic context',followup:'Synthetic follow-up',followupDay:day};
 const draft=(await f.p.change(diet,u,{action:'create',id:id(),content})).plans[0],make=(kind='read',extra={})=>({action:'create',id:id(),planId:draft.id,kind,confirmed:true,...extra});
 await assert.rejects(()=>f.s.changeFeedback(client,u,make()),e=>e.status===409);
 await f.p.change(diet,u,{id:draft.id,editVersion:draft.editVersion,action:'publish',confirmed:true,adequacyReviewed:true,clinicalReviewed:true});
 for(const a of [doctor,coach,stranger])await assert.rejects(()=>f.s.feedback(a,u),e=>e.status===403);
 const read=(await f.s.changeFeedback(client,u,make())).items[0];assert.equal(read.kind,'read');
 await assert.rejects(()=>f.s.changeFeedback(client,u,make()),e=>e.status===409);
 await assert.rejects(()=>f.s.changeFeedback(client,u,make('checkin',{goal:'variety',experience:'mixed'})),e=>e.status===409);
 const q=make('question',{note:'Synthetic question'});await f.s.changeFeedback(client,u,q);
 assert.equal((await nutritionWorklist(f.db,diet,config)).clients[0].planFollowupPending,2);
 assert.equal((await nutritionPlanFollowupNotifications(f.db,diet,config)).find(x=>x.kind==='nutrition-plan-pending').count,2);
 assert.ok((await nutritionPlanFollowupNotifications(f.db,client,config)).some(x=>x.kind==='nutrition-plan-due'));
 await f.s.changeFeedback(diet,u,{action:'review',id:q.id,version:1,response:'Synthetic reply',confirmed:true});
 assert.equal((await f.s.feedback(client,u)).items.find(x=>x.id===q.id).response,'Synthetic reply');
 await assert.rejects(()=>f.s.changeFeedback(diet,u,{action:'review',id:q.id,version:1,response:'Duplicate',confirmed:true}),e=>e.status===409);
 await f.s.changeFeedback(client,u,{action:'withdraw',id:read.id,version:1,confirmed:true});assert.equal((await f.s.feedback(diet,u)).items.length,1);
 f.sql.prepare("UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?").run(u,diet.email);
 assert.equal((await f.s.feedback(diet,u)).available,false);assert.equal((await f.s.feedback(client,u)).active,null);
 assert.equal((await onboardingStore(f.db,config).export(client)).nutritionPlanFollowups.length,2);
});
test('lab observations group only identical units, human review, queue and withdrawal',async t=>{
 const f=await setup(t),make=(unit='u',value=0)=>({action:'create',id:id(),analyte:'Synthetic analyte',day,kind:'numeric',unit,value,confirmed:true});
 const a=make(),b=make('other',1);await f.s.changeLab(client,u,a);await f.s.changeLab(client,u,b);
 for(const x of [coach,stranger,diet])await assert.rejects(()=>f.s.labs(x,u),e=>e.status===403);
 assert.equal((await f.s.labQueue(doctor)).items[0].pending,2);assert.equal(labSeries((await f.s.labs(client,u)).items).length,2);
 await f.s.changeLab(doctor,u,{action:'review',id:a.id,version:1,note:'Synthetic review',confirmed:true});
 assert.equal((await f.s.labQueue(doctor)).items[0].pending,1);
 assert.equal((await f.s.labs(client,u)).items.find(x=>x.id===a.id).state,'reviewed');
 await f.s.changeLab(client,u,{action:'withdraw',id:b.id,version:1,confirmed:true});
 assert.equal((await f.s.labQueue(doctor)).items.length,0);assert.equal(labSeries((await f.s.labs(client,u)).items).length,1);
 assert.equal((await f.s.labs(doctor,u)).items.length,1);
 assert.equal((await onboardingStore(f.db,config).export(client)).medicalLabRecords.length,2);
 f.sql.prepare("UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?").run(u,doctor.email);
 await assert.rejects(()=>f.s.labs(doctor,u),e=>e.status===403);assert.equal((await f.s.labQueue(doctor)).items.length,0);
});
test('visit status does not treat reported payment or requested date as confirmed',()=>{
 const j=consultationJourney({state:'requested',startsAt:day,paymentState:'reported'});assert.equal(j.paid,false);assert.equal(j.scheduled,false);assert.equal(j.reported,true);assert.equal(j.preparation,false);
 assert.equal(patientMedicalTarget(patientMedicalHref('labs')).section,'labs');
});
test('a lost lab receipt can be retried only for the same patient and exact active result',async t=>{
 const f=await setup(t);
 const entry={action:'create',id:id(),analyte:'Synthetic',day,kind:'numeric',unit:'unit',value:0,sourceNote:'Report',confirmed:true};
 const first=await f.s.changeLab(client,u,entry);
 assert.deepEqual((await f.s.changeLab(client,u,entry)).items,first.items);
 for(const change of [{value:1},{kind:'text',value:'0'},{unit:'other'},{day:'2026-12-03'},{analyte:'Other'},{sourceNote:''}]){
  await assert.rejects(f.s.changeLab(client,u,{...entry,...change}),e=>e.status===409);
 }
 await assert.rejects(f.s.changeLab(client,u,{...entry,confirmed:false}));
 await assert.rejects(f.s.changeLab(stranger,u,entry),e=>e.status===403);
 for(const consent of ['terms','privacy','health','team']){
  f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run(id(),stranger.userId,consent,CONSENT_REVISION,day);
 }
 await assert.rejects(f.s.changeLab(stranger,stranger.userId,entry),e=>e.status===409);
 assert.equal((await f.s.labs(stranger,stranger.userId)).items.length,0);
 assert.equal((await f.s.labQueue(doctor)).items[0].pending,1);
 await f.s.changeLab(doctor,u,{action:'review',id:entry.id,version:1,note:'Reviewed',confirmed:true});
 const retry=await f.s.changeLab(client,u,entry);
 assert.equal(retry.items[0].state,'reviewed');
 assert.equal(retry.items[0].version,2);
 assert.equal((await f.s.labQueue(doctor)).items.length,0);
 await f.s.changeLab(client,u,{action:'withdraw',id:entry.id,version:2,confirmed:true});
 await assert.rejects(f.s.changeLab(client,u,entry),e=>e.status===409);
 assert.equal((await f.s.labs(client,u)).items[0].state,'withdrawn');
});
test('text result retries recheck consent and preserve the original result',async t=>{
 const f=await setup(t);
 const entry={action:'create',id:id(),analyte:'Synthetic',day,kind:'text',value:'Synthetic text',confirmed:true};
 await f.s.changeLab(client,u,entry);
 assert.equal((await f.s.changeLab(client,u,entry)).items.length,1);
 await assert.rejects(f.s.changeLab(client,u,{...entry,value:'Other'}),e=>e.status===409);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(u);
 await assert.rejects(f.s.changeLab(client,u,entry),e=>e.status===403);
});
