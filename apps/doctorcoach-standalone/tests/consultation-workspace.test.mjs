import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,client,doctor,coach,stranger} from './platform-db.mjs';
import {consultationWorkspaceStore} from '../lib/consultation-workspace-store.ts';
import {consultationSummaryStore} from '../lib/consultation-summary-store.ts';
import {emptyConsultation} from '../lib/consultation-summary.ts';
const config={clinicianEmails:doctor.email,adminEmails:doctor.email,ownerProgramEmails:doctor.email};
const now='2026-12-01T10:00:00Z';
async function fixture(t){
 const f=platform(t);await f.connect();
 const appointment=(day,owner=client.userId,provider='tamir',state='completed')=>{const id=crypto.randomUUID(),at=day+'T10:00:00Z';f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,'medical-video','Synthetic consultation',?,30,5000,'fixture',?,?,?,?,?)").run(id,owner,'Synthetic patient',provider,state,at,at,at,at);return id;};
 const id=appointment('2026-12-01',client.userId,'tamir','scheduled'),past=appointment('2026-11-20'),older=appointment('2026-11-10'),future=appointment('2026-12-05'),other=appointment('2026-11-28',stranger.userId);
 const file=(owner=client.userId,status='ready',created=now)=>{const id=crypto.randomUUID();f.sql.prepare("INSERT INTO private_documents(id,client_id,uploader_id,uploader_name,purpose,channel,category,filename,mime,bytes,object_key,status,created_at) VALUES(?,?,?,'Fixture','medical','','blood','Synthetic medical file.pdf','application/pdf',100,?,?,?)").run(id,owner,owner,'fixture/'+id,status,created);return id;};
 const summaries=consultationSummaryStore(f.db,config),store=consultationWorkspaceStore(f.db,config);
 const publish=(appointmentId,version,state,text)=>summaries.save(doctor,{appointmentId,clientId:client.userId,version,state,requestId:crypto.randomUUID(),confirmed:state==='shared',content:{...emptyConsultation(),reason:text}});
 const read=(u=doctor)=>store.get(u,client.userId,id);
 return {...f,id,past,older,future,other,appointment,file,store,publish,read};
}
test('existing medical background, recent authorized files and latest previous shared visit are read-only',async t=>{
 const f=await fixture(t);f.sql.prepare("UPDATE user_intakes SET answers_json=?,updated_at=? WHERE user_id=?").run(JSON.stringify({medical_history:['Synthetic condition'],medications:'Synthetic medication',age:40}),now,client.userId);
 f.sql.prepare("INSERT INTO passport_details(client_id,content_json,updated_at) VALUES(?,?,?)").run(client.userId,JSON.stringify({allergies:'Synthetic allergy'}),now);
 const recent=f.file(),archived=f.file(client.userId,'archived'),foreign=f.file(stranger.userId);for(let i=0;i<6;i++)f.file(client.userId,'ready','2026-11-'+String(i+1).padStart(2,'0')+'T10:00:00Z');
 await f.publish(f.older,0,'shared','Older summary');await f.publish(f.past,0,'shared','Previous shared');await f.publish(f.past,1,'draft','PRIVATE draft');await f.publish(f.future,0,'shared','Future shared');await f.publish(f.id,0,'draft','Current draft');
 const d=await f.read();assert.equal(d.clientId,client.userId);assert.equal(d.appointmentId,f.id);assert.equal(d.background.medications,'Synthetic medication');assert.equal(d.background.allergies,'Synthetic allergy');assert.equal(d.background.history,'Synthetic condition');assert.equal(d.previous.appointmentId,f.past);assert.equal(d.previous.summary.content.reason,'Previous shared');
 assert.equal(d.documents.length,5);assert.equal(d.documents[0].id,recent);assert.ok(!d.documents.some(x=>x.id===foreign||x.id===archived));assert.ok(!JSON.stringify(d).includes('PRIVATE draft'));assert.ok(!JSON.stringify(d).includes('Current draft'));assert.ok(!JSON.stringify(d).includes('Future shared'));assert.ok(!JSON.stringify(d).includes('fixture/'));
});
test('empty data does not fabricate clinical information or a prior visit',async t=>{
 const f=await fixture(t),d=await f.read();assert.equal(d.background.medications,'');assert.equal(d.background.allergies,'');assert.equal(d.previous,null);assert.deepEqual(d.documents,[]);
});
test('only attached clinician with current grant and health consent can read; patient and coach excluded',async t=>{
 const f=await fixture(t);
 for(const u of [client,coach,stranger])await assert.rejects(()=>f.read(u),e=>e.status===403);
 await assert.rejects(()=>f.store.get(doctor,client.userId,f.other),e=>e.status===404);
 await assert.rejects(()=>f.store.get(doctor,client.userId,f.appointment('2026-11-29',client.userId,'coach')),e=>e.status===404);
 await assert.rejects(()=>f.store.get(doctor,client.userId,f.appointment('2026-11-29',client.userId,'tamir','cancelled')),e=>e.status===404);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
 await assert.rejects(()=>f.read(),e=>e.status===403);
});
test('grant revocation, deletion and late document archive fail closed',async t=>{
 const f=await fixture(t),doc=f.file();
 f.sql.exec("CREATE TRIGGER archive_after_workspace_read AFTER INSERT ON audit_events WHEN NEW.action='consultation_workspace.read' BEGIN UPDATE private_documents SET status='archived' WHERE client_id=NEW.subject_id; END");
 await assert.rejects(()=>f.read(),e=>e.status===403);f.sql.exec('DROP TRIGGER archive_after_workspace_read');
 assert.ok(!(await f.read()).documents.some(d=>d.id===doc));
 f.sql.prepare("UPDATE care_connections SET active=0 WHERE client_id=? AND staff_email=?").run(client.userId,doctor.email);await assert.rejects(()=>f.read(),e=>e.status===403);
});
test('account deletion and a changed shared summary prevent stale workspace read',async t=>{
 const f=await fixture(t);await f.publish(f.past,0,'shared','Prior shared');
 f.sql.exec("CREATE TRIGGER stale_workspace_summary AFTER INSERT ON audit_events WHEN NEW.action='consultation_workspace.read' BEGIN UPDATE consultation_summary_events SET state='draft' WHERE appointment_id='"+f.past+"'; END");
 await assert.rejects(()=>f.read(),e=>e.status===403);f.sql.exec('DROP TRIGGER stale_workspace_summary');
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,?)").run(client.userId,crypto.randomUUID(),doctor.userId,now);await assert.rejects(()=>f.read(),e=>e.status===403);
});
