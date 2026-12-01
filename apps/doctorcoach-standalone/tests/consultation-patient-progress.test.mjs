import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,client,doctor,coach,stranger} from './platform-db.mjs';
import {consultationSummaryStore,parseConsultationContent} from '../lib/consultation-summary-store.ts';
import {consultationPatientProgressStore} from '../lib/consultation-patient-progress-store.ts';
import {privateDocumentStore} from '../lib/private-document-store.ts';
import {onboardingStore} from '../lib/onboarding-store.ts';
import {emptyConsultation} from '../lib/consultation-summary.ts';
const config={clinicianEmails:doctor.email,adminEmails:doctor.email,ownerProgramEmails:doctor.email};
const at='2026-12-01T10:00:00Z';
async function fixture(t){
 const f=platform(t);await f.connect();const id=crypto.randomUUID(),task=crypto.randomUUID(),second=crypto.randomUUID();
 f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,'medical-video','Synthetic consultation','tamir',30,5000,'fixture','completed',?,?,?,?)").run(id,client.userId,'Synthetic patient',at,at,at,at);
 const summaries=consultationSummaryStore(f.db,config),progress=consultationPatientProgressStore(f.db,config);
 const publish=(version,state='shared',title='Synthetic task')=>summaries.save(doctor,{appointmentId:id,clientId:client.userId,version,requestId:crypto.randomUUID(),state,confirmed:state==='shared',content:{...emptyConsultation(),reason:'PRIVATE synthetic marker',actions:[{id:task,title},{id:second,title:'Synthetic second task'}]}});
 const change=(action,revision=0,extra={})=>({action,revision,summaryVersion:1,appointmentId:id,clientId:client.userId,itemId:task,confirmed:true,requestId:crypto.randomUUID(),...extra});
 const file=(owner=client.userId,uploader=owner,purpose='medical',status='ready')=>{const doc=crypto.randomUUID();f.sql.prepare("INSERT INTO private_documents(id,client_id,uploader_id,uploader_name,purpose,channel,category,filename,mime,bytes,object_key,status,created_at) VALUES(?,?,?,'Fixture',?,'','blood','Synthetic result.pdf','application/pdf',100,?,?,?)").run(doc,owner,uploader,purpose,'fixture/'+doc,status,at);return doc;};
 return {...f,id,task,second,summaries,progress,publish,change,file};
}
test('draft actions are not visible; latest shared checklist and acknowledgement are explicit',async t=>{
 const f=await fixture(t);await f.publish(0,'draft');assert.equal((await f.progress.list(client,client.userId)).items.length,0);await assert.rejects(()=>f.progress.get(client,client.userId,f.id,1),e=>e.status===404);
 await f.publish(1);let d=await f.progress.get(client,client.userId,f.id,2);assert.equal(d.items.length,2);assert.equal(d.acknowledgedAt,null);assert.ok(d.canRespond);assert.equal((await f.progress.list(client,client.userId)).items[0].taskCount,2);
 const ack=f.change('acknowledge',0,{summaryVersion:2});await assert.rejects(()=>f.progress.update(client,{...ack,confirmed:false}),e=>e.status===400);
 d=await f.progress.update(client,ack);assert.ok(d.acknowledgedAt);await f.progress.update(client,ack);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_patient_events').get().n,1);
 const clinician=await f.progress.get(doctor,client.userId,f.id,2);assert.equal(clinician.acknowledgedAt,d.acknowledgedAt);assert.equal(clinician.canRespond,false);assert.equal(clinician.isPatient,false);
});
test('patient reports and undoes completion; doctor and unrelated users cannot report',async t=>{
 const f=await fixture(t);await f.publish(0);const p=f.change('report',0,{done:true});await assert.rejects(()=>f.progress.update(doctor,p),e=>e.status===403);await assert.rejects(()=>f.progress.get(coach,client.userId,f.id,1),e=>e.status===403);await assert.rejects(()=>f.progress.get(stranger,client.userId,f.id,1),e=>e.status===403);
 await assert.rejects(()=>f.progress.update(client,{...p,itemId:crypto.randomUUID()}),e=>e.status===404);
 let d=await f.progress.update(client,p);assert.equal(d.items[0].reportedDone,true);assert.equal(d.acknowledgedAt,null);assert.equal(d.items[0].revision,1);assert.equal((await f.progress.list(doctor,client.userId)).items[0].reportedCount,1);
 await assert.rejects(()=>f.progress.update(client,f.change('report',0,{done:false})),e=>e.status===409);
 d=await f.progress.update(client,f.change('report',1,{done:false}));assert.equal(d.items[0].reportedDone,false);assert.equal(d.items[0].revision,2);assert.equal((await f.progress.list(doctor,client.userId)).items[0].reportedCount,0);
});
test('attach and unlink only own ready medical files; attachment never marks task done',async t=>{
 const f=await fixture(t);await f.publish(0);const doc=f.file(),other=f.file(stranger.userId),staff=f.file(client.userId,doctor.userId),message=f.file(client.userId,client.userId,'message'),uploading=f.file(client.userId,client.userId,'medical','uploading');
 for(const id of [other,staff,message,uploading])await assert.rejects(()=>f.progress.update(client,f.change('attach',0,{documentId:id})),e=>e.status===403);
 let d=await f.progress.update(client,f.change('attach',0,{documentId:doc}));assert.equal(d.items[0].reportedDone,false);assert.deepEqual(d.items[0].documents,[{id:doc,filename:'Synthetic result.pdf',category:'blood'}]);assert.equal((await f.progress.get(doctor,client.userId,f.id,1)).items[0].documents[0].id,doc);
 d=await f.progress.update(client,f.change('report',1,{done:true}));assert.equal(d.items[0].documents.length,1);d=await f.progress.update(client,f.change('detach',2,{documentId:doc}));assert.equal(d.items[0].reportedDone,true);assert.equal(d.items[0].documents.length,0);
 assert.equal(f.sql.prepare('SELECT status FROM private_documents WHERE id=?').get(doc).status,'ready');
});
test('archived file metadata is hidden; new summary version starts fresh and old events remain exportable',async t=>{
 const f=await fixture(t);await f.publish(0);const doc=f.file();await f.progress.update(client,f.change('attach',0,{documentId:doc}));await f.progress.update(client,f.change('report',1,{done:true}));
 f.sql.prepare("UPDATE private_documents SET status='archived' WHERE id=?").run(doc);assert.equal((await f.progress.get(doctor,client.userId,f.id,1)).items[0].documents.length,0);
 await f.publish(1,'shared','Revised task');await assert.rejects(()=>f.progress.get(client,client.userId,f.id,1),e=>e.status===409);await assert.rejects(()=>f.progress.update(client,f.change('report',2,{done:false})),e=>e.status===409);
 const d=await f.progress.get(client,client.userId,f.id,2);assert.equal(d.items[0].reportedDone,false);assert.equal(d.acknowledgedAt,null);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_patient_events').get().n,2);
 const exported=await onboardingStore(f.db,config).export(client);assert.equal(exported.consultationPatientProgress.length,2);
});
test('revocation, deletion and audit failures fail closed; atomic write',async t=>{
 const f=await fixture(t);await f.publish(0);f.sql.exec("CREATE TRIGGER fail_progress_audit BEFORE INSERT ON audit_events WHEN NEW.action LIKE 'consultation_patient.%' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END");
 await assert.rejects(()=>f.progress.update(client,f.change('report',0,{done:true})));assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_patient_events').get().n,0);f.sql.exec('DROP TRIGGER fail_progress_audit');
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);assert.equal((await f.progress.get(client,client.userId,f.id,1)).canRespond,false);await assert.rejects(()=>f.progress.update(client,f.change('report',0,{done:true})),e=>e.status===403);await assert.rejects(()=>f.progress.get(doctor,client.userId,f.id,1),e=>e.status===403);
});
test('action list validation rejects malformed or duplicate task IDs and oversized text',()=>{
 const id=crypto.randomUUID(),base=emptyConsultation();assert.throws(()=>parseConsultationContent({...base,actions:[{id,title:'First'},{id,title:'Second'}]}));
 assert.throws(()=>parseConsultationContent({...base,actions:[{id:'invalid',title:'First'}]}));assert.throws(()=>parseConsultationContent({...base,actions:[{id,title:'x'.repeat(301)}]}));assert.deepEqual(parseConsultationContent({...base,actions:[]}),base);
});

test('attachments respect the five-file cap and archived files free a slot; deletion barrier prevents further writes',async t=>{
 const f=await fixture(t);await f.publish(0);const docs=Array.from({length:6},()=>f.file());for(let i=0;i<5;i++)await f.progress.update(client,f.change('attach',i,{documentId:docs[i]}));
 await assert.rejects(()=>f.progress.update(client,f.change('attach',5,{documentId:docs[5]})),e=>e.status===400);
 f.sql.prepare("UPDATE private_documents SET status='archived' WHERE id=?").run(docs[0]);const d=await f.progress.update(client,f.change('attach',5,{documentId:docs[5]}));assert.equal(d.items[0].documents.length,5);assert.ok(!d.items[0].documents.some(x=>x.id===docs[0]));
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,?)").run(client.userId,crypto.randomUUID(),doctor.userId,at);await assert.rejects(()=>f.progress.update(client,f.change('report',6,{done:true})),e=>e.status===403);await assert.rejects(()=>f.progress.get(client,client.userId,f.id,1),e=>e.status===403);
});
