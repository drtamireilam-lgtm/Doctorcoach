import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {nutritionKnowledgeStore} from '../lib/nutrition-knowledge-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const diet={userId:'dietitian-synthetic',email:'diet@example.test'};
const config={adminEmails:doctor.email,clinicianEmails:doctor.email,ownerProgramEmails:doctor.email,liorEmail:diet.email,exclusiveMedical:true};
const payload=(extra={})=>({id:randomUUID(),action:'create',title:'SYNTHETIC education',topic:'appointments',body:'SYNTHETIC plain text <script>not markup</script>',sources:'SYNTHETIC reference',confirmed:true,...extra});
const change=(item,action,extra={})=>({id:item.id,version:item.version,action,confirmed:true,...extra});
async function fixture(t){
 const f=platform(t);await f.connect();await f.care.saveStaff(doctor,{email:diet.email,name:'Synthetic dietitian',role:'dietitian',active:true});verifySyntheticDietitian(f,diet.email);
 const invite=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email]});await f.care.acceptInvite(client,{code:invite.code,consent:true});
 return {...f,store:nutritionKnowledgeStore(f.db,config)};
}
test('private draft, distinct reviewer, explicit publishing, immutable edition, withdrawal and new approval for revision',async t=>{
 const f=await fixture(t),s=f.store,p=payload(),d=(await s.change(diet,p)).drafts[0];
 assert.equal(d.state,'draft');assert.equal(d.authorRole,'dietitian');
 assert.equal((await s.list(doctor)).drafts[0].body,p.body);
 for(const u of [client,coach,stranger]){assert.deepEqual((await s.list(u)).drafts,[]);await assert.rejects(()=>s.change(u,payload()),e=>e.status===403);}
 assert.deepEqual((await s.list(client)).materials,[]);
 await assert.rejects(()=>s.change(diet,change(d,'approve')),e=>e.status===409);
 await assert.rejects(()=>s.change(doctor,change(d,'publish')),e=>e.status===409);
 let approved=(await s.change(doctor,change(d,'approve'))).drafts[0];assert.equal(approved.reviewerRole,'physician');assert.equal(approved.state,'approved');
 assert.deepEqual((await s.list(client)).materials,[]);
 await assert.rejects(()=>s.change(doctor,change(approved,'edit',{title:p.title,topic:p.topic,body:p.body,sources:p.sources})),e=>e.status===409);
 const edited=(await s.change(diet,change(approved,'edit',{title:p.title,topic:p.topic,body:'SYNTHETIC revised text',sources:p.sources}))).drafts[0];
 assert.equal(edited.state,'draft');assert.equal(edited.reviewerRole,null);
 await assert.rejects(()=>s.change(doctor,change(approved,'publish')),e=>e.status===409);
 approved=(await s.change(doctor,change(edited,'approve'))).drafts[0];
 const returned=(await s.change(doctor,change(approved,'return'))).drafts[0];assert.equal(returned.state,'draft');
 approved=(await s.change(doctor,change(returned,'approve'))).drafts[0];
 await assert.rejects(()=>s.change(diet,change(approved,'publish',{confirmed:false})),e=>e.status===400);
 const pub=(await s.change(diet,change(approved,'publish'))).drafts[0];assert.equal(pub.state,'published');
 const materials=await s.list(client);assert.equal(materials.materials[0].body,edited.body);assert.deepEqual(materials.drafts,[]);assert.ok(!JSON.stringify(materials).includes(diet.email));assert.ok(!('version' in materials.materials[0]));
 assert.deepEqual((await s.list(stranger)).materials,[]);
 await assert.rejects(()=>s.change(diet,change(pub,'edit',{title:p.title,topic:p.topic,body:'SYNTHETIC modified',sources:p.sources})),e=>e.status===409);
 assert.throws(()=>f.sql.prepare('UPDATE nutrition_knowledge SET body=? WHERE id=?').run('SYNTHETIC replaced',pub.id),/immutable/);
 const withdrawn=(await s.change(doctor,change(pub,'withdraw'))).drafts[0];assert.equal(withdrawn.state,'withdrawn');assert.deepEqual((await s.list(client)).materials,[]);
 const revision={id:randomUUID(),previousId:pub.id,version:withdrawn.version,action:'revise',confirmed:true};
 const revised=(await s.change(doctor,revision)).drafts.find(x=>x.id===revision.id);assert.equal(revised.previousId,pub.id);assert.equal(revised.state,'draft');assert.equal(revised.reviewerRole,null);
 await assert.rejects(()=>s.change(diet,{...revision,id:randomUUID()}),e=>e.status===409);
 await assert.rejects(()=>s.change(doctor,change(revised,'approve')),e=>e.status===409);
 const ready=(await s.change(diet,change(revised,'approve'))).drafts.find(x=>x.id===revised.id);
 await s.change(doctor,change(ready,'publish'));assert.deepEqual((await s.list(client)).materials.map(x=>x.id),[revised.id]);
});
test('exact pair, changing authorization and consent fail closed for readers and writers',async t=>{
 const f=await fixture(t),s=f.store,d=(await s.change(doctor,payload())).drafts[0];
 await assert.rejects(()=>s.change({...doctor,email:diet.email},change(d,'approve')),e=>e.status===409);
 const approved=(await s.change(diet,change(d,'approve'))).drafts[0];
 const pub=(await s.change(doctor,change(approved,'publish'))).drafts[0];
 for(const bad of [{...config,liorEmail:undefined},{...config,liorEmail:diet.email+','+coach.email},{...config,ownerProgramEmails:coach.email}]){
  const store=nutritionKnowledgeStore(f.db,bad);assert.deepEqual((await store.list(client)).materials,[]);assert.deepEqual((await store.list(doctor)).drafts,[]);await assert.rejects(()=>store.change(doctor,payload()),e=>e.status===403);
 }
 f.sql.prepare('UPDATE nutrition_credentials SET active=0 WHERE email=?').run(diet.email);
 for(const u of [doctor,diet,client])assert.equal((await s.list(u)).viewer,'unavailable');
 await assert.rejects(()=>s.change(doctor,change(pub,'withdraw')),e=>e.status===403);
 verifySyntheticDietitian(f,diet.email);assert.equal((await s.list(client)).materials.length,1);
 f.sql.prepare("UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?").run(client.userId,diet.email);
 assert.deepEqual((await s.list(client)).materials,[]);
 f.sql.prepare("UPDATE care_connections SET nutrition_access=1 WHERE client_id=? AND staff_email=?").run(client.userId,diet.email);
 f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,0,?)").run(randomUUID(),client.userId,'team',CONSENT_REVISION,'2099-01-01T00:00:00Z');
 assert.deepEqual((await s.list(client)).materials,[]);assert.equal((await s.list(doctor)).drafts.length,1);
 f.sql.prepare("UPDATE care_staff SET active=0 WHERE email=?").run(diet.email);assert.deepEqual((await s.list(doctor)).drafts,[]);
});
test('validates manual materials and confirmations; deletion barrier and stale version',async t=>{
 const f=await fixture(t),s=f.store;
 for(const extra of [{confirmed:false},{title:' '},{topic:'invalid'},{body:'x'.repeat(8001)},{sources:''}])await assert.rejects(()=>s.change(diet,payload(extra)),e=>e.status===400);
 const d=(await s.change(diet,payload())).drafts[0];
 await assert.rejects(()=>s.change(doctor,change(d,'approve',{version:d.version+1})),e=>e.status===409);
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,?)").run(diet.userId,randomUUID(),doctor.userId,new Date().toISOString());
 assert.deepEqual((await s.list(doctor)).drafts,[]);await assert.rejects(()=>s.change(diet,payload()),e=>e.status===403);await assert.rejects(()=>s.change(doctor,change(d,'approve')),e=>e.status===409);
});
