import {verifySyntheticDietitian} from './platform-db.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client} from './platform-db.mjs';
const diet={userId:'diet',email:'diet@example.test'};
async function fixture(t){const f=platform(t);await f.connect();await f.care.saveStaff(doctor,{...diet,name:'Dietitian',role:'dietitian',active:true});verifySyntheticDietitian(f,diet.email);const invite=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email]});await f.care.acceptInvite(client,{code:invite.code,consent:true});await f.care.addNote(doctor,client.userId,{id:randomUUID(),kind:'medical',content:'private medical note',shared:false});await f.care.addNote(diet,client.userId,{id:randomUUID(),kind:'nutrition',content:'private nutrition note',shared:false});await f.care.addNote(coach,client.userId,{id:randomUUID(),kind:'training',content:'shared training note',shared:true});return f;}
function race(f,change){const prepare=f.db.prepare.bind(f.db);let fired=false;f.db.prepare=q=>{const s=prepare(q);if(!q.startsWith('SELECT id,author_name AS authorName,kind,content'))return s;return {bind(...args){const b=s.bind(...args);return {...b,async all(){const result=await b.all();if(!fired){fired=true;change();}return result;}};}};};}
for(const viewer of [doctor,coach,diet])for(const [name,change] of [
 ['connection revoked',(f,u)=>f.sql.prepare('UPDATE care_connections SET active=0 WHERE staff_email=?').run(u.email)],
 ['scope changed',(f,u)=>f.sql.prepare("UPDATE care_connections SET scope='coordinator' WHERE staff_email=?").run(u.email)],
 ['role changed',(f,u)=>f.sql.prepare("INSERT INTO care_staff(email,name,role,active,updated_at) VALUES(?,'Changed','coordinator',1,'2026-01-01') ON CONFLICT(email) DO UPDATE SET role='coordinator'").run(u.email)],
 ['staff disabled',(f,u)=>f.sql.prepare("INSERT INTO care_staff(email,name,role,active,updated_at) VALUES(?,'Disabled','clinician',0,'2026-01-01') ON CONFLICT(email) DO UPDATE SET active=0").run(u.email)],
])test('care bundle rejects '+viewer.userId+' '+name+' after notes fetched',async t=>{const f=await fixture(t);race(f,()=>change(f,viewer));await assert.rejects(()=>f.care.bundle(viewer,client.userId),e=>e.status===403);});
for(const [viewer,grant] of [[doctor,'medical_access'],[diet,'nutrition_access']])test('care bundle rejects '+grant+' withdrawal after clinical fetch',async t=>{const f=await fixture(t);race(f,()=>f.sql.prepare('UPDATE care_connections SET '+grant+'=0 WHERE staff_email=?').run(viewer.email));await assert.rejects(()=>f.care.bundle(viewer,client.userId),e=>e.status===403);});
test('valid role projections retain medical/nutrition isolation',async t=>{const f=await fixture(t);const medical=await f.care.bundle(doctor,client.userId),nutrition=await f.care.bundle(diet,client.userId),training=await f.care.bundle(coach,client.userId);assert.equal(medical.canViewMedical,true);assert.ok(medical.profile.medical);assert.ok(medical.notes.some(n=>n.content==='private medical note'));assert.ok(!medical.notes.some(n=>n.kind==='nutrition'));assert.equal(nutrition.canViewNutrition,true);assert.equal('medical' in nutrition.profile,false);assert.ok(nutrition.notes.some(n=>n.content==='private nutrition note'));assert.ok(!nutrition.notes.some(n=>n.kind==='medical'));assert.deepEqual(training.notes.map(n=>n.kind),['training']);});
test('owner retains own profile and shared history after team revocation',async t=>{const f=await fixture(t);race(f,()=>f.sql.prepare('UPDATE care_connections SET active=0').run());const own=await f.care.bundle(client,client.userId);assert.equal(own.profile.userId,client.userId);assert.ok(own.profile.medical);assert.deepEqual(own.notes.map(n=>n.content),['shared training note']);assert.equal(own.viewerRole,null);});
test('staff file reflects credential loss during a read without removing ordinary nutrition access',async t=>{
 const f=await fixture(t);
 const before=await f.care.bundle(diet,client.userId);
 assert.equal(before.canPlanNutrition,true);
 assert.equal(before.canViewNutrition,true);
 race(f,()=>f.sql.prepare('UPDATE nutrition_credentials SET active=0 WHERE email=?').run(diet.email));
 const after=await f.care.bundle(diet,client.userId);
 assert.equal(after.canPlanNutrition,false);
 assert.equal(after.canViewNutrition,true);
 assert.equal(after.viewerRole,'dietitian');
});
test('a clinical nutrition credential alone cannot grant planning on an unrelated scope',async t=>{
 const f=await fixture(t);
 f.sql.prepare('UPDATE care_connections SET nutrition_access=0 WHERE staff_email=?').run(diet.email);
 for(const viewer of [diet,client,coach,doctor]){
  const file=await f.care.bundle(viewer,client.userId);
  assert.equal(file.canPlanNutrition,false);
 }
});
