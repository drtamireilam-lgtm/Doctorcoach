import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,client,doctor,coach,stranger} from './platform-db.mjs';
import {consultationSummaryStore,parseConsultationContent} from '../lib/consultation-summary-store.ts';
import {medicalTimelineStore} from '../lib/medical-timeline-store.ts';
import {onboardingStore} from '../lib/onboarding-store.ts';
import {emptyConsultation} from '../lib/consultation-summary.ts';
import {reportHtml} from '../lib/print-report.ts';
const config={clinicianEmails:doctor.email,adminEmails:doctor.email};
const at='2026-12-01T10:00:00Z';
const content=(text='Synthetic medical summary')=>({...emptyConsultation(),reason:text,findings:'Synthetic examination',recommendations:'Synthetic recommendation',trainingLimitations:'Synthetic recorded limitation',tests:'Synthetic tests',followupDate:'2026-12-15'});
async function fixture(t){
 const f=platform(t);await f.connect();const store=consultationSummaryStore(f.db,config),timeline=medicalTimelineStore(f.db,config);
 function add(owner=client.userId,provider='tamir',state='completed'){const id=crypto.randomUUID();f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,'medical-video','Synthetic consultation',?,30,5000,'fixture',?,?,?,?,?)").run(id,owner,'Synthetic patient',provider,state,at,at,at,at);return id;}
 const id=add(),scheduled=add(client.userId,'tamir','scheduled'),other=add(stranger.userId),nonmedical=add(client.userId,'nadav');
 const payload=(changes={})=>({appointmentId:id,clientId:client.userId,version:0,requestId:crypto.randomUUID(),state:'draft',content:content(),confirmed:false,...changes});
 return {...f,store,timeline,id,scheduled,other,nonmedical,payload};
}
test('private draft never exposes its version or content to patient or timeline; explicit shared snapshot stays unchanged by later draft',async t=>{
 const f=await fixture(t);
 const initial=await f.store.get(client,client.userId,f.id);
 assert.equal(initial.appointment.clientName,'Synthetic patient');assert.equal(initial.shared,null);assert.equal(initial.editor,undefined);assert.equal(initial.canEdit,false);
 const draft=await f.store.save(doctor,f.payload({content:content('DRAFT ONLY marker')}));
 assert.equal(draft.editor.latest.content.reason,'DRAFT ONLY marker');assert.equal(draft.shared,null);
 assert.deepEqual(await f.store.get(client,client.userId,f.id),initial);
 assert.ok(!(await f.timeline.list(client,client.userId)).events.some(e=>e.kind==='consultation_summary'));
 await assert.rejects(f.store.save(doctor,f.payload({version:1,state:'shared'})),e=>e.status===400);
 const published=await f.store.save(doctor,f.payload({version:1,state:'shared',content:content('SHARED version'),confirmed:true}));
 assert.equal(published.shared.version,2);assert.equal(published.shared.content.reason,'SHARED version');
 const saved=await f.store.get(client,client.userId,f.id);assert.equal(saved.shared.version,2);assert.equal(saved.editor,undefined);
 assert.ok(!JSON.stringify(saved).includes('DRAFT ONLY'));
 await f.store.save(doctor,f.payload({version:2,content:content('UNSHARED revision')}));
 assert.deepEqual(await f.store.get(client,client.userId,f.id),saved);
 const updated=await f.store.save(doctor,f.payload({version:3,state:'shared',content:content('NEW shared version'),confirmed:true}));
 assert.equal(updated.shared.version,4);assert.equal((await f.store.get(client,client.userId,f.id)).shared.content.reason,'NEW shared version');
 const timeline=await f.timeline.list(client,client.userId),events=timeline.events.filter(e=>e.kind==='consultation_summary');
 assert.equal(events.length,1);assert.equal(events[0].recordId,f.id);assert.ok(!JSON.stringify(events).includes('UNSHARED'));
 const exported=await onboardingStore(f.db,config).export(client);
 assert.equal(exported.consultationSummaries.length,2);assert.ok(!JSON.stringify(exported.consultationSummaries).includes('UNSHARED'));assert.ok(!JSON.stringify(exported.consultationSummaries).includes('DRAFT ONLY'));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_summary_events').get().n,4);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action IN ('consultation_summary.draft','consultation_summary.shared')").get().n,4);
});
test('scheduled visit supports private draft but cannot be shared before completion; no state mutation',async t=>{
 const f=await fixture(t);
 const draft=await f.store.save(doctor,f.payload({appointmentId:f.scheduled}));assert.equal(draft.canEdit,true);assert.equal(draft.canShare,false);
 await assert.rejects(f.store.save(doctor,f.payload({appointmentId:f.scheduled,version:1,state:'shared',confirmed:true})),e=>e.status===409);
 assert.equal(f.sql.prepare('SELECT state FROM care_appointments WHERE id=?').get(f.scheduled).state,'scheduled');
 f.sql.prepare("UPDATE care_appointments SET state='completed' WHERE id=?").run(f.scheduled);
 assert.equal((await f.store.get(doctor,client.userId,f.scheduled)).canShare,true);
 assert.equal((await f.store.save(doctor,f.payload({appointmentId:f.scheduled,version:1,state:'shared',confirmed:true}))).shared.version,2);
});
test('role, client and appointment ownership are enforced for every read/write',async t=>{
 const f=await fixture(t);
 for(const u of [coach,stranger]){
  await assert.rejects(f.store.get(u,client.userId,f.id),e=>e.status===403);
  await assert.rejects(f.store.save(u,f.payload()),e=>e.status===403);
 }
 await assert.rejects(f.store.save(client,f.payload()),e=>e.status===403);
 await assert.rejects(f.store.get(client,client.userId,f.other),e=>e.status===404);
 await assert.rejects(f.store.get(doctor,client.userId,f.other),e=>e.status===404);
 await assert.rejects(f.store.get(doctor,client.userId,f.nonmedical),e=>e.status===404);
 f.sql.prepare('UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?').run(client.userId,doctor.email);
 await assert.rejects(f.store.get(doctor,client.userId,f.id),e=>e.status===403);
 await assert.rejects(f.store.save(doctor,f.payload()),e=>e.status===403);
 assert.equal((await f.store.get(client,client.userId,f.id)).shared,null);
});
test('idempotent exact retries and stale versions cannot add or overwrite summary revisions',async t=>{
 const f=await fixture(t),p=f.payload();
 const first=await f.store.save(doctor,p),retry=await f.store.save(doctor,p);assert.deepEqual(first,retry);
 await assert.rejects(f.store.save(doctor,{...p,content:content('Different content')}),e=>e.status===409);
 await assert.rejects(f.store.save(doctor,f.payload()),e=>e.status===409);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_summary_events').get().n,1);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='consultation_summary.draft'").get().n,1);
});
test('write guard rechecks grant and medical consent at the mutation, and audit failure rolls back',async t=>{
 const f=await fixture(t),prepare=f.db.prepare.bind(f.db);let fired=false;
 f.db.prepare=q=>{const stmt=prepare(q);if(!q.startsWith('INSERT INTO consultation_summary_events'))return stmt;return {bind(...args){const b=stmt.bind(...args);return {...b,async run(){if(!fired){fired=true;f.sql.prepare('UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?').run(client.userId,doctor.email);}return b.run();}}}}};
 await assert.rejects(f.store.save(doctor,f.payload()),e=>e.status===403);assert.equal(fired,true);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_summary_events').get().n,0);
 f.db.prepare=prepare;f.sql.prepare('UPDATE care_connections SET medical_access=1 WHERE client_id=? AND staff_email=?').run(client.userId,doctor.email);
 f.sql.exec("CREATE TRIGGER fail_consult_audit BEFORE INSERT ON audit_events WHEN NEW.action='consultation_summary.shared' BEGIN SELECT RAISE(ABORT,'fixture audit failure'); END;");
 await assert.rejects(f.store.save(doctor,f.payload({state:'shared',confirmed:true})),/fixture audit failure/);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM consultation_summary_events').get().n,0);
});
test('schema deletion barrier, validation and print escaping preserve exactly the recorded fields',async t=>{
 const f=await fixture(t);
 assert.throws(()=>parseConsultationContent({...content(),followupDate:'2026-02-30'}));
 assert.throws(()=>parseConsultationContent({...content(),reason:'a'.repeat(4001)}));
 assert.equal(parseConsultationContent({...content(),unexpected:'not included'}).unexpected,undefined);
 await assert.rejects(f.store.save(doctor,f.payload({state:'shared',confirmed:true,content:emptyConsultation()})),e=>e.status===400);
 const html=reportHtml('Medical visit',[{title:'Recorded fields',rows:[{label:'Findings',value:'<script>fixture</script>\nsecond line'}]}],'en','2026-12-01');
 assert.ok(html.includes('&lt;script&gt;fixture&lt;/script&gt;\nsecond line'));assert.ok(!html.includes('<script>fixture</script>'));assert.ok(html.includes('white-space:pre-wrap'));
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting','doctor',?)").run(client.userId,crypto.randomUUID(),at);
 assert.throws(()=>f.sql.prepare("INSERT INTO consultation_summary_events(id,appointment_id,version,state,content_json,author_id,author_name,created_at) VALUES(?,?,1,'draft','{}','doctor','doctor',?)").run(crypto.randomUUID(),f.id,at),/deletion/);
});
