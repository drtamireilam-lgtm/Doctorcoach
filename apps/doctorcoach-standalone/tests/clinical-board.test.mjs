import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {clinicalBoard} from '../lib/clinical-board-store.ts';
import {coordinatedReferralStore} from '../lib/coordinated-care-referral-store.ts';
import {jointCarePlanStore} from '../lib/joint-care-plan-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const diet={userId:'dietitian-synthetic',email:'diet@example.test'};
const config={adminEmails:doctor.email,clinicianEmails:doctor.email,ownerProgramEmails:doctor.email,liorEmail:diet.email,exclusiveMedical:true};
const now='2026-12-03T10:00:00Z',u=client.userId;
async function fixture(t){
 const f=platform(t,{now});await f.connect();
 await f.care.saveStaff(doctor,{email:diet.email,name:'Synthetic dietitian',role:'dietitian',active:true});
 const invite=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email]});await f.care.acceptInvite(client,{code:invite.code,consent:true});
 return {...f,board:(actor,options)=>clinicalBoard(f.db,actor,config,options),ref:coordinatedReferralStore(f.db,config),plan:jointCarePlanStore(f.db,config)};
}
const change=(r,action,other={})=>({id:r.id,version:r.version,action,confirmed:true,...other});
async function referral(f,actor,share){
 const id=randomUUID(),input={id,action:'create',category:'follow-up',summary:'SECRET SYNTHETIC clinical summary',question:'SECRET SYNTHETIC question',confirmed:true};
 let r=(await f.ref.change(actor,u,input)).referrals.find(x=>x.id===id);
 if(share)r=(await f.ref.change(client,u,change(r,'share'))).referrals.find(x=>x.id===id);
 return r;
}
async function task(f,actor,kind,assignee,dueDay,share=true){
 const id=randomUUID(),input={id,action:'create',kind,assignee,title:'SECRET SYNTHETIC title',detail:'SECRET SYNTHETIC detail',dueDay,confirmed:true};
 let r=(await f.plan.change(actor,u,input)).items.find(x=>x.id===id);
 if(share)r=(await f.plan.change(client,u,change(r,'share'))).items.find(x=>x.id===id);
 return r;
}
test('joint board counts only visible exact-pair referrals and plan items; own pending stays private; dates and states are documentary',async t=>{
 const f=await fixture(t);
 assert.equal((await f.board(doctor)).state,'verification-required');assert.equal((await f.board(diet)).state,'verification-required');
 for(const actor of [coach,client,stranger])await assert.rejects(()=>f.board(actor),e=>e.status===403);
 verifySyntheticDietitian(f,diet.email);
 assert.equal((await f.board(doctor)).clients.length,1);
 assert.equal((await f.board(diet)).clients.length,1);
 const incoming=await referral(f,diet,true),outgoing=await referral(f,doctor,true);
 await referral(f,doctor,false);await referral(f,doctor,false);
 const pendingDiet=await task(f,diet,'task','physician','2026-12-01',false);
 const review=await task(f,doctor,'goal','patient','2026-12-02');
 const reported=(await f.plan.change(client,u,change(review,'progress',{progress:'needs-review'}))).items.find(x=>x.id===review.id);
 const myTask=await task(f,doctor,'task','physician','2026-12-10');
 const dietTask=await task(f,diet,'task','dietitian','2026-12-11');
 const completed=await task(f,diet,'task','dietitian','2026-12-03');
 await f.plan.change(diet,u,change(completed,'progress',{progress:'done'}));
 const revoked=await task(f,doctor,'goal','patient','2026-12-01');await f.plan.change(client,u,change(revoked,'revoke'));
 const cancelled=await task(f,doctor,'task','patient','2026-12-01');await f.plan.change(doctor,u,change(cancelled,'cancel'));
 // A historical record for a different pair must not affect even an eligible patient's aggregate.
 f.sql.prepare("INSERT INTO coordinated_care_referrals(id,client_id,sender_id,sender_email,recipient_email,direction,summary,question,state,created_at,updated_at,consent_at) VALUES(?,?,?,?,?,'physician-to-dietitian','SECRET SYNTHETIC legacy','SECRET SYNTHETIC question','shared',?,?,?)").run(randomUUID(),u,doctor.userId,doctor.email,coach.email,now,now,now);
 f.sql.prepare("INSERT INTO joint_care_items(id,client_id,author_id,author_role,physician_email,dietitian_email,kind,assignee,title,detail,due_day,consent_state,progress,created_at,updated_at,consent_at) VALUES(?,?,?,'physician',?,?,'task','physician','SECRET SYNTHETIC legacy','SECRET SYNTHETIC detail','2026-01-01','shared','needs-review',?,?,?)").run(randomUUID(),u,doctor.userId,doctor.email,coach.email,now,now,now);
 const a=await f.board(doctor),b=await f.board(diet);
 assert.equal(a.today,'2026-12-03');
 const expected={id:u,name:a.clients[0].name,openReferrals:2,incomingReferrals:1,openGoals:1,openTasks:2,myOpenItems:1,reviewRequests:1,dueSoon:1,overdue:1,nextDueDay:'2026-12-02',awaitingPatientApproval:2,activeNutritionAppointments:0,nextNutritionAt:null,activePathways:0,summaryReviewPending:0,summaryConsentPending:0};
 assert.deepEqual(a.clients,[expected]);assert.deepEqual(b.clients,[{...expected,awaitingPatientApproval:1}]);
 assert.ok(!JSON.stringify([a,b]).includes('SECRET SYNTHETIC'));
 assert.ok(!JSON.stringify([a,b]).includes(diet.email));
 for(const filter of ['my-work','referrals','tasks','review','due','consent'])assert.equal((await f.board(doctor,{filter})).clients.length,1);
 assert.equal((await f.board(doctor,{query:'no matching synthetic name'})).clients.length,0);
 await f.ref.change(doctor,u,change(incoming,'complete'));
 await f.ref.change(client,u,change(outgoing,'revoke'));
 await f.plan.change(client,u,change(reported,'progress',{progress:'done'}));
 await f.plan.change(doctor,u,change(myTask,'progress',{progress:'done'}));
 await f.plan.change(diet,u,change(dietTask,'progress',{progress:'done'}));
 await f.plan.change(client,u,change(pendingDiet,'decline'));
 const next=(await f.board(diet)).clients[0];assert.equal(next.openReferrals,0);assert.equal(next.openGoals,0);assert.equal(next.openTasks,0);assert.equal(next.dueSoon,0);assert.equal(next.overdue,0);assert.equal(next.nextDueDay,null);assert.equal(next.awaitingPatientApproval,0);
 for(const filter of ['my-work','referrals','tasks','review','due','consent'])assert.deepEqual((await f.board(diet,{filter})).clients,[]);
});
test('team, credential, assignment, consent and deletion gates are applied to a single scoped board query',async t=>{
 const f=await fixture(t);verifySyntheticDietitian(f,diet.email);
 assert.equal((await f.board(diet)).clients.length,1);
 assert.equal((await clinicalBoard(f.db,doctor,{...config,liorEmail:undefined})).state,'setup-pending');
 await assert.rejects(()=>clinicalBoard(f.db,diet,{...config,liorEmail:undefined}),e=>e.status===403);
 await assert.rejects(()=>clinicalBoard(f.db,doctor,{...config,ownerProgramEmails:doctor.email+','+coach.email}),e=>e.status===403);
 f.sql.prepare('UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?').run(u,diet.email);
 assert.deepEqual((await f.board(doctor)).clients,[]);assert.deepEqual((await f.board(diet)).clients,[]);
 f.sql.prepare('UPDATE care_connections SET nutrition_access=1 WHERE client_id=? AND staff_email=?').run(u,diet.email);
 f.sql.prepare('UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?').run(u,doctor.email);assert.deepEqual((await f.board(diet)).clients,[]);
 f.sql.prepare('UPDATE care_connections SET medical_access=1 WHERE client_id=? AND staff_email=?').run(u,doctor.email);
 f.sql.prepare('UPDATE care_staff SET active=0 WHERE email=?').run(diet.email);assert.equal((await f.board(doctor)).state,'team-unavailable');await assert.rejects(()=>f.board(diet),e=>e.status===403);
 f.sql.prepare('UPDATE care_staff SET active=1 WHERE email=?').run(diet.email);
 f.sql.prepare('UPDATE nutrition_credentials SET active=0 WHERE email=?').run(diet.email);assert.equal((await f.board(doctor)).state,'verification-required');verifySyntheticDietitian(f,diet.email);
 f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,0,?)").run(randomUUID(),u,'team',CONSENT_REVISION,'2099-01-01T00:00:00Z');
 assert.deepEqual((await f.board(doctor)).clients,[]);assert.deepEqual((await f.board(diet)).clients,[]);
 f.sql.prepare("DELETE FROM user_consents WHERE user_id=? AND accepted=0").run(u);
 assert.equal((await f.board(diet)).clients.length,1);
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,?)").run(u,randomUUID(),doctor.userId,now);
 assert.deepEqual((await f.board(doctor)).clients,[]);assert.deepEqual((await f.board(diet)).clients,[]);
 await assert.rejects(()=>f.board(doctor,{filter:'bad'}),e=>e.status===400);
 await assert.rejects(()=>f.board(doctor,{query:'x'.repeat(101)}),e=>e.status===400);
});
test('search and filters are applied before the 100-file cap; no private text or unrelated patients is returned',async t=>{
 const f=await fixture(t);verifySyntheticDietitian(f,diet.email);
 for(let n=0;n<101;n++){
  const id='synthetic-client-'+n,name='Synthetic '+String(n).padStart(3,'0');
  f.sql.prepare("INSERT INTO care_profiles(user_id,name,goal,experience,equipment,days,medical_json,updated_at) VALUES(?,?,'private goal','Beginner','Weights',3,'{}',?)").run(id,name,now);
  for(const [email,m,nut] of [[doctor.email,1,0],[diet.email,0,1]])f.sql.prepare("INSERT INTO care_connections(id,client_id,staff_email,medical_access,nutrition_access,active,created_at,scope) VALUES(?,?,?,?,?,1,?,'care')").run(randomUUID(),id,email,m,nut,now);
  for(const consent of ['terms','privacy','health','team'])f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)").run(randomUUID(),id,consent,CONSENT_REVISION,now);
 }
 const listed=await f.board(doctor);assert.equal(listed.clients.length,100);assert.equal(listed.limited,true);
 const match=await f.board(diet,{query:'Synthetic 100'});assert.equal(match.clients.length,1);assert.equal(match.limited,false);assert.equal(match.clients[0].id,'synthetic-client-100');
 assert.ok(!JSON.stringify(listed).includes('private goal'));
});
