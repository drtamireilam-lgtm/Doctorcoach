import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {jointCareReviewStore} from '../lib/joint-care-review-store.ts';
import {clinicalBoard} from '../lib/clinical-board-store.ts';
import {jointCareNotifications} from '../lib/joint-care-notifications.ts';
import {onboardingStore} from '../lib/onboarding-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const diet={userId:'diet-synthetic',email:'diet@example.test'},u=client.userId,day='2026-12-04',config={adminEmails:doctor.email,clinicianEmails:doctor.email,ownerProgramEmails:doctor.email,liorEmail:diet.email,exclusiveMedical:true};
async function fixture(t){
 const f=platform(t,{now:day+'T10:00:00Z'});await f.connect();await f.care.saveStaff(doctor,{email:diet.email,name:'Synthetic dietitian',role:'dietitian',active:true});verifySyntheticDietitian(f,diet.email);
 const inv=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email]});await f.care.acceptInvite(client,{code:inv.code,consent:true});
 for(const a of [client,diet,doctor])f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)").run(id(),a.userId,'notifications',CONSENT_REVISION,day);
 return {...f,s:jointCareReviewStore(f.db,config)};
}
const make=(other={})=>({action:'create',id:id(),title:'SYNTHETIC review',periodFrom:'2026-11-01',periodTo:day,meetingDay:day,nextReviewDay:'2026-12-07',summary:'SYNTHETIC recorded discussion',nextSteps:'SYNTHETIC follow-up',confirmed:true,...other});
const act=(item,action,other={})=>({id:item.id,version:item.version,action,confirmed:true,...other});
const find=(b,id)=>b.items.find(x=>x.id===id);
test('proposal needs explicit patient consent, separate review, immutable publication and revocation',async t=>{
 const f=await fixture(t),p=make();
 for(const a of [coach,stranger]){await assert.rejects(()=>f.s.list(a,u),e=>e.status===403);await assert.rejects(()=>f.s.change(a,u,p),e=>e.status===403);}
 await assert.rejects(()=>f.s.change(client,u,p),e=>e.status===403);
 await assert.rejects(()=>f.s.change(doctor,u,{...p,confirmed:false}),e=>e.status===400);
 const pending=find(await f.s.change(doctor,u,p),p.id);assert.equal(pending.state,'pending');assert.equal(pending.currentPair,true);
 assert.deepEqual((await f.s.list(diet,u)).items,[]);assert.equal(find(await f.s.list(client,u),p.id).summary,p.summary);
 assert.equal((await clinicalBoard(f.db,doctor,config,{filter:'summaries'})).clients[0].summaryConsentPending,1);
 assert.deepEqual((await clinicalBoard(f.db,diet,config,{filter:'summaries'})).clients,[]);
 assert.equal((await jointCareNotifications(f.db,client,config)).find(x=>x.kind==='joint-summary-consent').count,1);
 await assert.rejects(()=>f.s.change(diet,u,act(pending,'publish')),e=>e.status===409);
 const shared=find(await f.s.change(client,u,act(pending,'share')),p.id);assert.equal(shared.state,'shared');
 assert.equal(find(await f.s.list(diet,u),p.id).state,'shared');assert.equal((await clinicalBoard(f.db,diet,config,{filter:'summaries'})).clients[0].summaryReviewPending,1);
 assert.equal((await jointCareNotifications(f.db,diet,config)).find(x=>x.kind==='joint-summary-review').count,1);
 await assert.rejects(()=>f.s.change(doctor,u,act(shared,'publish')),e=>e.status===409);
 await assert.rejects(()=>f.s.change(diet,u,act(pending,'publish')),e=>e.status===409);
 const published=find(await f.s.change(diet,u,act(shared,'publish',{summary:'tamper'})),p.id);
 assert.equal(published.state,'published');assert.equal(published.summary,p.summary);assert.equal(published.reviewer,'dietitian');
 assert.equal((await jointCareNotifications(f.db,client,config)).find(x=>x.kind==='joint-summary-due').count,1);
 assert.deepEqual((await clinicalBoard(f.db,diet,config,{filter:'summaries'})).clients,[]);
 assert.throws(()=>f.sql.prepare("UPDATE joint_care_reviews SET summary='tamper',version=version+1 WHERE id=?").run(p.id),/invalid joint review transition/);
 const exported=(await onboardingStore(f.db,config).export(client)).jointCareReviews;assert.equal(exported.length,1);assert.ok(!JSON.stringify(exported).includes(diet.email));
 await f.s.change(client,u,act(published,'revoke'));assert.deepEqual((await f.s.list(doctor,u)).items,[]);assert.deepEqual((await f.s.list(diet,u)).items,[]);
 assert.equal(find(await f.s.list(client,u),p.id).state,'revoked');
});
test('role, share and deletion gates remain effective even after proposal; history is patient-only',async t=>{
 const f=await fixture(t),p=make();const pending=find(await f.s.change(diet,u,p),p.id);const shared=find(await f.s.change(client,u,act(pending,'share')),p.id);
 f.sql.prepare("UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?").run(u,diet.email);
 assert.equal((await f.s.list(doctor,u)).available,false);assert.deepEqual((await f.s.list(doctor,u)).items,[]);assert.equal(find(await f.s.list(client,u),p.id).currentPair,false);
 await assert.rejects(()=>f.s.change(doctor,u,act(shared,'publish')),e=>e.status===409);
 assert.deepEqual(await jointCareNotifications(f.db,doctor,config),[]);
 await f.s.change(client,u,act(shared,'revoke'));
 f.sql.prepare("UPDATE care_connections SET nutrition_access=1 WHERE client_id=? AND staff_email=?").run(u,diet.email);
 const p2=make();const pending2=find(await f.s.change(doctor,u,p2),p2.id);
 const swapped=jointCareReviewStore(f.db,{...config,liorEmail:'other@example.test'});assert.equal(find(await swapped.list(client,u),p2.id).currentPair,false);
 await assert.rejects(()=>swapped.change(client,u,act(pending2,'share')),e=>e.status===409);
 await f.s.change(client,u,act(pending2,'decline'));assert.deepEqual((await f.s.list(diet,u)).items,[]);
 const p3=make(),pending3=find(await f.s.change(doctor,u,p3),p3.id);
 await f.s.change(doctor,u,act(pending3,'cancel'));assert.equal(find(await f.s.list(client,u),p3.id).state,'cancelled');
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,?)").run(u,id(),doctor.userId,day);
 await assert.rejects(()=>f.s.list(client,u),e=>e.status===403);
 await assert.rejects(()=>f.s.change(doctor,u,make()),e=>e.status===403);
});
test('date, field and confirmation validation; no unsupported automatic recommendations',async t=>{
 const f=await fixture(t);
 for(const other of [{periodFrom:'2025-01-01'},{periodTo:'2026-12-05'},{meetingDay:'2026-10-31'},{nextReviewDay:'2026-12-03'},{summary:' '},{calories:800}])await assert.rejects(()=>f.s.change(doctor,u,make(other)),e=>e.status===400);
 const p=make(),r=find(await f.s.change(diet,u,p),p.id);assert.equal(r.author,'dietitian');await assert.rejects(()=>f.s.change(client,u,act(r,'share',{confirmed:false})),e=>e.status===400);
});
