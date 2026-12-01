import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,client,doctor,coach,stranger} from './platform-db.mjs';
import {consultationPreparationStore,parsePreparation} from '../lib/consultation-preparation-store.ts';
import {onboardingStore} from '../lib/onboarding-store.ts';
const config={clinicianEmails:doctor.email,adminEmails:doctor.email,ownerProgramEmails:doctor.email},now='2026-12-01T10:00:00.000Z',at='2026-12-02T10:00:00.000Z';
async function fixture(t){
 const f=platform(t,{now});await f.connect();
 const appt=(owner=client.userId,provider='tamir',state='scheduled',start=at)=>{const id=crypto.randomUUID();f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,'medical-video','Synthetic consultation',?,30,5000,'fixture',?,?,?,?,?)").run(id,owner,'Synthetic patient',provider,state,start,start,now,now);return id;};
 const id=appt(),second=appt();
 const file=(owner=client.userId,purpose='medical',status='ready',channel='')=>{const doc=crypto.randomUUID();f.sql.prepare("INSERT INTO private_documents(id,client_id,uploader_id,uploader_name,purpose,channel,category,filename,mime,bytes,object_key,status,created_at) VALUES(?,?,?,'Fixture',?,?,'blood','Synthetic result.pdf','application/pdf',100,?,?,?)").run(doc,owner,owner,purpose,channel,'fixture/'+doc,status,now);return doc;};
 const store=consultationPreparationStore(f.db,config);
 const payload=(version=0,extra={})=>({appointmentId:id,clientId:client.userId,version,requestId:crypto.randomUUID(),confirmed:true,content:{changes:'Synthetic change',questions:'Synthetic question',documentIds:[]},...extra});
 return {...f,id,second,appt,file,store,payload};
}
test('patient can submit and revise an optional update for one scheduled visit; clinician read-only',async t=>{
 const f=await fixture(t),doc=f.file();let d=await f.store.get(client,client.userId,f.id);assert.equal(d.version,0);assert.ok(d.canEdit);assert.equal(d.availableDocuments[0].id,doc);
 assert.equal((await f.store.get(doctor,client.userId,f.id)).version,0);
 const p=f.payload(0,{content:{changes:'Synthetic update',questions:'Synthetic question',documentIds:[doc]}});
 d=await f.store.save(client,p);assert.equal(d.version,1);assert.equal(d.documents[0].id,doc);assert.equal((await f.store.save(client,p)).version,1);
 const doctorView=await f.store.get(doctor,client.userId,f.id);assert.equal(doctorView.canEdit,false);assert.deepEqual(doctorView.availableDocuments,[]);assert.equal(doctorView.content.questions,'Synthetic question');
 assert.equal((await f.store.get(client,client.userId,f.second)).version,0);
 await assert.rejects(()=>f.store.save(doctor,f.payload(1)),e=>e.status===403);
 await assert.rejects(()=>f.store.save(client,f.payload(0)),e=>e.status===409);
 d=await f.store.save(client,f.payload(1));assert.equal(d.version,2);assert.equal(d.documents.length,0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_preparation_events').get().n,2);
 const exported=await onboardingStore(f.db,config).export(client);assert.equal(exported.consultationPreparation.length,2);
});
test('no medical access for unrelated users or coach, other clients, non-medical visits',async t=>{
 const f=await fixture(t);await f.store.save(client,f.payload());
 for(const u of [coach,stranger])await assert.rejects(()=>f.store.get(u,client.userId,f.id),e=>e.status===403);
 await assert.rejects(()=>f.store.get(client,stranger.userId,f.id),e=>e.status===403);
 await assert.rejects(()=>f.store.get(client,client.userId,f.appt(client.userId,'coach')),e=>e.status===404);
 await assert.rejects(()=>f.store.save(client,f.payload(0,{clientId:stranger.userId})),e=>e.status===403);
 const appointment=f.sql.prepare('SELECT * FROM care_appointments WHERE id=?').get(f.id);assert.ok(!JSON.stringify(appointment).includes('Synthetic change'));
});
test('only existing ready medical files owned by the patient; archived metadata removed',async t=>{
 const f=await fixture(t),doc=f.file(),foreign=f.file(stranger.userId),message=f.file(client.userId,'message','ready','medical'),pending=f.file(client.userId,'medical','uploading');
 for(const bad of [foreign,message,pending])await assert.rejects(()=>f.store.save(client,f.payload(0,{content:{changes:'Test',questions:'',documentIds:[bad]}})),e=>e.status===403);
 await f.store.save(client,f.payload(0,{content:{changes:'Test',questions:'',documentIds:[doc]}}));
 f.sql.prepare("UPDATE private_documents SET status='archived' WHERE id=?").run(doc);
 const d=await f.store.get(doctor,client.userId,f.id);assert.deepEqual(d.documents,[]);assert.deepEqual(d.content.documentIds,[]);
});
test('consent, deadline, cancellation and deletion barrier enforce read/write boundaries',async t=>{
 const f=await fixture(t);await f.store.save(client,f.payload());
 f.sql.prepare("UPDATE care_appointments SET state='completed' WHERE id=?").run(f.id);assert.equal((await f.store.get(client,client.userId,f.id)).canEdit,false);await assert.rejects(()=>f.store.save(client,f.payload(1)),e=>e.status===403);
 f.sql.prepare("UPDATE care_appointments SET state='scheduled',starts_at=? WHERE id=?").run(now,f.id);assert.equal((await f.store.get(client,client.userId,f.id)).canEdit,false);
 f.sql.prepare("UPDATE care_appointments SET starts_at=? WHERE id=?").run(at,f.id);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
 assert.equal((await f.store.get(client,client.userId,f.id)).canEdit,false);await assert.rejects(()=>f.store.get(doctor,client.userId,f.id),e=>e.status===403);await assert.rejects(()=>f.store.save(client,f.payload(1)),e=>e.status===403);
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,?)").run(client.userId,crypto.randomUUID(),doctor.userId,now);await assert.rejects(()=>f.store.get(client,client.userId,f.id),e=>e.status===403);
});
test('bounded input, explicit share and audit failure roll back writes',async t=>{
 const f=await fixture(t);assert.throws(()=>parsePreparation({changes:'x'.repeat(2001),questions:'',documentIds:[]}));const d=crypto.randomUUID();assert.throws(()=>parsePreparation({changes:'x',questions:'',documentIds:[d,d]}));assert.throws(()=>parsePreparation({changes:'x',questions:'',documentIds:Array.from({length:6},()=>crypto.randomUUID())}));
 await assert.rejects(()=>f.store.save(client,f.payload(0,{confirmed:false})),e=>e.status===400);
 await assert.rejects(()=>f.store.save(client,f.payload(0,{content:{changes:'',questions:'',documentIds:[]}})),e=>e.status===400);
 f.sql.exec("CREATE TRIGGER fail_prep_audit BEFORE INSERT ON audit_events WHEN NEW.action='consultation_preparation.share' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");
 await assert.rejects(()=>f.store.save(client,f.payload()));assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_preparation_events').get().n,0);
});
