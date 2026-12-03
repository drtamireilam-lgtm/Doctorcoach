import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {wellnessStore} from '../lib/wellness-store.ts';
import {todayIsrael,parseWellness} from '../lib/wellness.ts';
import {nutritionFollowupSummary,observationSeries} from '../lib/nutrition-followup.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const diet={userId:'synthetic-diet',email:'diet@example.test'},other={userId:'synthetic-other',email:'other@example.test'};
const config={adminEmails:doctor.email,clinicianEmails:doctor.email,liorEmail:diet.email};
async function fixture(t){
 const f=platform(t);await f.connect();
 for(const a of [diet,other]){await f.care.saveStaff(doctor,{email:a.email,name:'Synthetic dietitian',role:'dietitian',active:true});verifySyntheticDietitian(f,a.email);}
 const invite=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email,other.email]});await f.care.acceptInvite(client,{code:invite.code,consent:true});
 return {...f,w:wellnessStore(f.db,config)};
}
const save=(f,a,kind,data,id=randomUUID(),version=0)=>f.w.save(a,client.userId,{id,kind,day:todayIsrael(),version,data});
test('daily journal records appetite without body measurements and preserves optional fields across older updates',async t=>{
 const f=await fixture(t),id=randomUUID();
 await save(f,client,'daily',{mealTiming:'Synthetic routine',appetiteDaily:'usual',appetiteContext:'Synthetic observation'},id);
 const newer=await save(f,client,'daily',{note:'Synthetic diary'},id,1),r=newer.records.find(x=>x.id===id);
 assert.equal(r.data.appetiteDaily,'usual');assert.equal(r.data.mealTiming,'Synthetic routine');
 assert.equal(nutritionFollowupSummary(newer.records).journalDays,1);assert.equal(nutritionFollowupSummary(newer.records).appetite.usual,1);
 assert.throws(()=>parseWellness('daily',{appetiteDaily:'not-reported'}));
 assert.throws(()=>parseWellness('daily',{appetiteDaily:'bad',note:'test'}));
});
test('manual lab observations preserve dates and units; only patient and exact verified assigned dietitian receive new records',async t=>{
 const f=await fixture(t);
 await save(f,client,'nutritionObservation',{testName:'Synthetic test',unit:'mg/dL',value:10});
 await save(f,client,'nutritionObservation',{testName:'Synthetic test',unit:'mg/dL',value:12});
 await save(f,client,'nutritionObservation',{testName:'Synthetic test',unit:'mmol/L',value:1});
 const own=await f.w.bundle(client,client.userId);assert.equal(own.canFollowup,true);assert.equal(observationSeries(own.records).length,2);assert.equal(observationSeries(own.records).find(s=>s.unit==='mg/dL').points.length,2);
 assert.equal((await f.w.bundle(diet,client.userId)).records.filter(r=>r.kind==='nutritionObservation').length,3);
 for(const a of [doctor,coach,other])assert.equal((await f.w.bundle(a,client.userId)).records.filter(r=>r.kind==='nutritionObservation').length,0);
 await assert.rejects(()=>save(f,diet,'nutritionObservation',{testName:'Synthetic',unit:'mg/dL',value:1}),e=>e.status===403);
 assert.throws(()=>parseWellness('nutritionObservation',{testName:'Synthetic',unit:'',value:2}));
});
test('visit documentation requires exact configured verified licensed dietitian; no automatic physician sharing',async t=>{
 const f=await fixture(t),data={summary:'Synthetic assessment',recommendations:'Synthetic documentation',followup:'Synthetic follow-up'},id=randomUUID();
 for(const actor of [client,doctor,coach,other,stranger])await assert.rejects(()=>save(f,actor,'nutritionVisit',data),e=>e.status===403);
 const saved=await save(f,diet,'nutritionVisit',data,id);assert.equal(saved.canDocumentVisit,true);assert.equal(saved.records.find(r=>r.id===id).data.summary,data.summary);
 assert.equal((await f.w.bundle(client,client.userId)).records.find(r=>r.id===id).kind,'nutritionVisit');
 assert.ok(!(await f.w.bundle(doctor,client.userId)).records.some(r=>r.id===id));assert.ok(!(await f.w.bundle(other,client.userId)).records.some(r=>r.id===id));
 await save(f,diet,'nutritionVisit',{...data,summary:'Updated summary'},id,1);
 await assert.rejects(()=>save(f,diet,'nutritionVisit',data,id,1),e=>e.status===409);
 f.sql.prepare("UPDATE nutrition_credentials SET active=0 WHERE email=?").run(diet.email);
 const denied=await f.w.bundle(diet,client.userId);assert.equal(denied.canDocumentVisit,false);assert.ok(!denied.records.some(r=>r.id===id));
 await assert.rejects(()=>save(f,diet,'nutritionVisit',data),e=>e.status===403);
});
