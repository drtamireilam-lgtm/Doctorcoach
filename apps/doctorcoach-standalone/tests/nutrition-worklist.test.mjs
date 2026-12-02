import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {nutritionWorklist} from '../lib/nutrition-worklist-store.ts';
import {filterNutritionWorklist} from '../lib/nutrition-worklist.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
import {currentWeek} from '../lib/care.ts';
import {todayIsrael} from '../lib/wellness.ts';
import {wellnessStore} from '../lib/wellness-store.ts';
const diet={userId:'dietitian-synthetic',email:'diet@example.test'},config={adminEmails:doctor.email,clinicianEmails:doctor.email};
async function fixture(t){
 const f=platform(t);await f.connect();await f.care.saveStaff(doctor,{email:diet.email,name:'Synthetic dietitian',role:'dietitian',active:true});
 const invite=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email]});await f.care.acceptInvite(client,{code:invite.code,consent:true});
 return {...f,work:()=>nutritionWorklist(f.db,diet,config),w:wellnessStore(f.db,config)};
}
test('dietitian worklist requires active verified nutrition role, never shows medical content or records without consent',async t=>{
 const f=await fixture(t);
 assert.deepEqual(await f.work(),{state:'verification-required',clients:[],limited:false});
 for(const actor of [doctor,coach,client,stranger])await assert.rejects(()=>nutritionWorklist(f.db,actor,config),e=>e.status===403);
 verifySyntheticDietitian(f,diet.email);
 await f.w.save(client,client.userId,{id:randomUUID(),kind:'assessment',day:todayIsrael(),version:0,data:{goal:'SYNTHETIC private nutrition context',medications:'SYNTHETIC private medication',shareTeam:false}});
 const week=currentWeek();
 await f.w.save(client,client.userId,{id:randomUUID(),kind:'weekly',day:week,version:0,data:{success:'SYNTHETIC private weekly report',appetite:'reduced'}});
 let q=await f.work();assert.equal(q.state,'ready');assert.equal(q.clients.length,1);assert.equal(q.clients[0].assessmentRecorded,true);assert.equal(q.clients[0].planRecorded,false);assert.equal(q.clients[0].pendingReviews,1);assert.equal(q.clients[0].lastWeekly,week);
 assert.ok(!JSON.stringify(q).includes('SYNTHETIC private'));
 assert.equal(filterNutritionWorklist(q.clients,'','awaiting-review').length,1);assert.equal(filterNutritionWorklist(q.clients,'','assessment-missing').length,0);
 await f.w.save(diet,client.userId,{id:randomUUID(),kind:'weeklyReview',day:week,version:0,data:{response:'SYNTHETIC review'}});
 q=await f.work();assert.equal(q.clients[0].pendingReviews,0);
 f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,0,?)").run(randomUUID(),client.userId,'health',CONSENT_REVISION,'2099-01-01T00:00:00Z');
 assert.deepEqual((await f.work()).clients,[]);
});
test('withdrawing nutrition authorization or credential removes the queue; inactive staff cannot access it',async t=>{
 const f=await fixture(t);verifySyntheticDietitian(f,diet.email);
 assert.equal((await f.work()).clients.length,1);
 f.sql.prepare("UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?").run(client.userId,diet.email);assert.deepEqual((await f.work()).clients,[]);
 f.sql.prepare("UPDATE care_connections SET nutrition_access=1 WHERE client_id=? AND staff_email=?").run(client.userId,diet.email);
 f.sql.prepare('UPDATE nutrition_credentials SET active=0 WHERE email=?').run(diet.email);assert.equal((await f.work()).state,'verification-required');
 f.sql.prepare('UPDATE care_staff SET active=0 WHERE email=?').run(diet.email);await assert.rejects(f.work,e=>e.status===403);
});
test('journal-only daily reports persist, remain private, and survive legacy form edits',async t=>{
 const f=await fixture(t);verifySyntheticDietitian(f,diet.email);
 const id=randomUUID(),day=todayIsrael();
 await f.w.save(client,client.userId,{id,kind:'daily',day,version:0,data:{mealDescription:'SYNTHETIC private diary',toleranceNotes:'SYNTHETIC private symptom report',hydrationContext:'SYNTHETIC drink note'}});
 const record=(await f.w.bundle(diet,client.userId)).records.find(r=>r.id===id);
 assert.equal(record.data.mealDescription,'SYNTHETIC private diary');assert.equal(record.data.weight,null);
 await f.w.save(client,client.userId,{id,kind:'daily',day,version:1,data:{weight:80,dayType:'training'}});
 const updated=(await f.w.bundle(client,client.userId)).records.find(r=>r.id===id);
 assert.equal(updated.data.toleranceNotes,'SYNTHETIC private symptom report');
 assert.ok(!JSON.stringify(await f.w.bundle(coach,client.userId)).includes('SYNTHETIC private'));
 assert.ok(!JSON.stringify(await f.work()).includes('SYNTHETIC private'));
});
