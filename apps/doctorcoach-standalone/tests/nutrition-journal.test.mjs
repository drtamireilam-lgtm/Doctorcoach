import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {nutritionJournalStore} from '../lib/nutrition-journal-store.ts';
import {journalSummary} from '../lib/nutrition-journal.ts';
import {wellnessStore} from '../lib/wellness-store.ts';
import {nutritionWorklist} from '../lib/nutrition-worklist-store.ts';
import {filterNutritionWorklist} from '../lib/nutrition-worklist.ts';
import {onboardingStore} from '../lib/onboarding-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
import {shiftCalendarDay} from '../lib/training-calendar.ts';
import {staffClientHref,staffClientTarget} from '../lib/staff-navigation.ts';
const diet={userId:'dietitian-synthetic',email:'diet@example.test'},other={userId:'other-dietitian',email:'other@example.test'};
const config={adminEmails:doctor.email,clinicianEmails:doctor.email,ownerProgramEmails:doctor.email,liorEmail:diet.email,exclusiveMedical:true};
const now='2026-12-03T10:00:00Z',day='2026-12-03',u=client.userId;
async function fixture(t){
 const f=platform(t,{now});await f.connect();
 for(const actor of [diet,other]){await f.care.saveStaff(doctor,{email:actor.email,name:'Synthetic professional',role:'dietitian',active:true});verifySyntheticDietitian(f,actor.email);}
 const invite=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email,other.email]});await f.care.acceptInvite(client,{code:invite.code,consent:true});
 const w=wellnessStore(f.db,config),s=nutritionJournalStore(f.db,config),id=randomUUID();
 await w.save(client,u,{id,kind:'daily',day,version:0,data:{mealDescription:'Synthetic journal meal',appetiteDaily:'usual',dayType:'training'}});
 return {...f,w,s,id,work:()=>nutritionWorklist(f.db,diet,config)};
}
const review=(f,extra={})=>({id:randomUUID(),recordId:f.id,recordVersion:1,note:'Synthetic professional clarification',confirmed:true,...extra});
test('only designated verified dietitian reads and reviews current version; patient keeps original and history',async t=>{
 const f=await fixture(t);
 for(const actor of [doctor,coach,stranger,other]){await assert.rejects(()=>f.s.list(actor,u),e=>e.status===403);await assert.rejects(()=>f.s.review(actor,u,review(f)),e=>e.status===403);}
 assert.equal((await f.s.list(client,u)).canReview,false);await assert.rejects(()=>f.s.review(client,u,review(f)),e=>e.status===403);
 await assert.rejects(()=>f.s.review(diet,u,review(f,{confirmed:false})),e=>e.status===400);
 const p=await f.s.list(diet,u);assert.equal(p.canReview,true);assert.equal(p.entries[0].mealDescription,'Synthetic journal meal');assert.deepEqual(p.context,[]);
 const queue=await f.work();assert.equal(queue.clients[0].journalPending,1);assert.equal(filterNutritionWorklist(queue.clients,'','journal').length,1);assert.ok(!JSON.stringify(queue).includes('Synthetic journal meal'));
 const result=await f.s.review(diet,u,review(f));assert.equal(result.entries[0].reviewed,true);assert.equal(result.reviews[0].note,'Synthetic professional clarification');
 assert.equal((await f.work()).clients[0].journalPending,0);
 assert.equal((await f.w.bundle(client,u)).records.find(x=>x.id===f.id).version,1);
 assert.ok(!JSON.stringify(result).includes(diet.email));assert.ok(!JSON.stringify(result).includes(diet.userId));
 await assert.rejects(()=>f.s.review(diet,u,review(f)),e=>e.status===409);
 await f.w.save(client,u,{id:f.id,kind:'daily',day,version:1,data:{mealDescription:'Synthetic corrected journal',appetiteDaily:'reduced'}});
 assert.equal((await f.work()).clients[0].journalPending,1);
 const changed=await f.s.list(client,u);assert.equal(changed.entries[0].version,2);assert.equal(changed.entries[0].reviewed,false);assert.equal(changed.reviews[0].recordVersion,1);
 await assert.rejects(()=>f.s.review(diet,u,review(f)),e=>e.status===409);
 const next=await f.s.review(diet,u,review(f,{recordVersion:2}));assert.equal(next.reviews.length,2);
 const exp=await onboardingStore(f.db,config).export(client);assert.equal(exp.nutritionJournalReviews.length,2);assert.ok(!JSON.stringify(exp.nutritionJournalReviews).includes(diet.email));
 assert.throws(()=>f.sql.prepare('UPDATE nutrition_journal_reviews SET note=? WHERE id=?').run('changed',next.reviews[0].id),/immutable/);
});
test('revocation is enforced at the write, and personal history stays available without team grant',async t=>{
 const f=await fixture(t);
 const prepare=f.db.prepare.bind(f.db);let raced=false;
 f.db.prepare=q=>{const s=prepare(q);if(q.startsWith('INSERT INTO nutrition_journal_reviews')&&!raced){raced=true;f.sql.prepare("UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?").run(u,diet.email);}return s;};
 await assert.rejects(()=>f.s.review(diet,u,review(f)),e=>e.status===409);assert.equal(f.sql.prepare('SELECT count(*) n FROM nutrition_journal_reviews').get().n,0);
 assert.equal((await f.s.list(diet,u)).available,false);assert.equal((await f.s.list(client,u)).entries.length,1);
 f.sql.prepare("UPDATE care_connections SET nutrition_access=1 WHERE client_id=? AND staff_email=?").run(u,diet.email);
 await f.s.review(diet,u,review(f));
 f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,0,?)").run(randomUUID(),u,'health',CONSENT_REVISION,'2099-01-01');
 assert.equal((await f.s.list(diet,u)).available,false);assert.equal((await f.s.list(client,u)).reviews.length,1);
 assert.deepEqual((await f.work()).clients,[]);
});
test('date window, measurements-only exclusion and private personal recovery context',async t=>{
 const f=await fixture(t),prev=shiftCalendarDay(day,-1);
 await f.w.save(client,u,{id:randomUUID(),kind:'daily',day:prev,version:0,data:{weight:80}});
 await f.w.save(client,u,{id:randomUUID(),kind:'readiness',day,version:0,data:{sleep:7,energy:6,stress:3,note:'Synthetic private recovery'}});
 f.sql.prepare("INSERT INTO training_sessions(id,owner_id,status,items_json,started_at,finished_at,pain_before,planned_sets) VALUES(?,?,'completed','[]',?,?,0,0)").run(randomUUID(),u,'2026-12-03T09:00:00Z','2026-12-03T10:00:00Z');
 const b=await f.s.list(client,u);assert.equal(b.entries.length,1);assert.deepEqual(b.context,[{day,completedWorkouts:1,sleep:7,energy:6}]);assert.ok(!JSON.stringify(b).includes('Synthetic private recovery'));
 assert.deepEqual((await f.s.list(diet,u)).context,[]);assert.equal((await f.work()).clients[0].journalPending,1);
 assert.deepEqual(journalSummary(b.entries),{days:1,reviewed:0,awaiting:1,appetite:{usual:1,reduced:0,increased:0,variable:0},trainingDays:1,restDays:0});
 assert.equal((await f.s.list(client,u,prev,prev)).entries.length,0);
 for(const dates of [['2020-01-01',day],[day,'2026-12-04'],[day,prev],['2026-02-31',day]])await assert.rejects(()=>f.s.list(client,u,...dates),e=>e.status===400);
 assert.equal(staffClientTarget(staffClientHref('x','nutrition','journal')).focus,'journal');
 const replacement=nutritionJournalStore(f.db,{...config,liorEmail:other.email});await f.s.review(diet,u,review(f));assert.equal((await replacement.list(other,u)).reviews.length,0);assert.equal((await replacement.list(client,u)).reviews.length,1);
});
test('account deletion barrier prevents late review and disallows deleted owner reads',async t=>{
 const f=await fixture(t);f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,'2026-12-03')").run(u,randomUUID(),doctor.userId);
 await assert.rejects(()=>f.s.review(diet,u,review(f)),e=>e.status===403);await assert.rejects(()=>f.s.list(client,u),e=>e.status===403);
 assert.throws(()=>f.sql.prepare('INSERT INTO nutrition_journal_reviews(id,client_id,dietitian_email,reviewer_id,record_id,record_version,day,note,created_at) VALUES(?,?,?,?,?,1,?,?,?)').run(randomUUID(),u,diet.email,diet.userId,f.id,day,'Synthetic late note',now),/write barrier/);
});
