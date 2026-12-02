import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,client,doctor,coach,stranger} from './platform-db.mjs';
import {medicalTimelineStore} from '../lib/medical-timeline-store.ts';
import {privateDocumentStore} from '../lib/private-document-store.ts';
import {documentReviewStore} from '../lib/document-review-store.ts';
import {documentRetentionStore} from '../lib/document-retention.ts';
import {combinedProgressTimeline,filterProgress} from '../lib/progress-timeline.ts';
import {staffTimelineTarget,patientMedicalHref,patientMedicalTarget} from '../lib/medical-timeline-navigation.ts';
import {staffClientHref,staffClientTarget} from '../lib/staff-navigation.ts';
const config={clinicianEmails:doctor.email,adminEmails:doctor.email};
const at='2026-11-29T22:30:00Z';
const feed={active:null,history:[],stats:{total:0,week:0,sets:0}};
async function fixture(t){
 const f=platform(t);await f.connect();const store=medicalTimelineStore(f.db,config),docs=privateDocumentStore(f.db,config),reviews=documentReviewStore(f.db,config);
 const addDoc=async(owner=client,purpose='medical')=>{const id=crypto.randomUUID();await docs.initialize(owner,{id,clientId:owner.userId,purpose,channel:purpose==='message'?'training':'',category:'blood',filename:purpose==='medical'?'medical fixture.pdf':'PRIVATE ATTACHMENT',mime:'application/pdf',bytes:16});await docs.ready(owner,id,'synthetic/'+id);return id;};
 const doc=await addDoc(),attachment=await addDoc(client,'message');
 await reviews.update(doctor,{id:doc,version:0,state:'in_review',note:'SUPERSEDED NOTE',share:true});
 await reviews.update(doctor,{id:doc,version:1,state:'reviewed',confirmed:true,note:'CURRENT NOTE',share:true});
 const note=crypto.randomUUID(),privateNote=crypto.randomUUID(),review=crypto.randomUUID();
 for(const [id,owner,shared,kind] of [[note,client.userId,1,'medical'],[privateNote,client.userId,0,'medical'],['other-note',stranger.userId,1,'medical'],['coach-note',client.userId,1,'training']]){
  f.sql.prepare('INSERT INTO care_notes(id,client_id,author_id,author_name,kind,content,shared,created_at) VALUES(?,?,?,?,?,?,?,?)').run(id,owner,doctor.userId,'Synthetic doctor',kind,'PRIVATE NOTE BODY',shared,at);
 }
 f.sql.prepare("INSERT INTO medical_reviews(id,client_id,flags_json,urgency,state,response,reviewer,version,created_at,updated_at) VALUES(?,?,'[]','routine','cleared','PRIVATE RESPONSE','Synthetic doctor',2,?,?)").run(review,client.userId,'2026-11-20T10:00:00Z',at);
 function appointment(owner,provider,state){const id=crypto.randomUUID();f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,staff_note,payment_reference,created_at,updated_at) VALUES(?,?,?,'medical-video','Synthetic visit',?,30,5000,'PRIVATE PREFERENCE',?,?,?,'Recorded shared update','PRIVATE PAYMENT',?,?)").run(id,owner,'Synthetic patient',provider,state,at,at,at,at);return id;}
 const visit=appointment(client.userId,'tamir','completed'),future=appointment(client.userId,'tamir','scheduled'),other=appointment(stranger.userId,'tamir','completed'),nonMedical=appointment(client.userId,'nadav','completed');
 return {...f,store,doc,attachment,note,privateNote,review,visit,future,other,nonMedical};
}
test('medical timeline shows only scoped medical record events, preserves actual review history and excludes sensitive source bodies',async t=>{
 const f=await fixture(t);
 const result=await f.store.list(doctor,client.userId),own=await f.store.list(client,client.userId);
 assert.deepEqual(result,own);assert.equal(result.clientId,client.userId);
 const ids=result.events.map(e=>e.recordId),serialized=JSON.stringify(result);
 for(const id of [f.doc,f.note,f.review,f.visit,f.future])assert.ok(ids.includes(id),id);
 for(const id of [f.attachment,f.privateNote,f.other,f.nonMedical,'other-note','coach-note'])assert.ok(!ids.includes(id),id);
 assert.deepEqual(result.events.filter(e=>e.kind==='document_review').map(e=>e.state).sort(),['in_review','reviewed']);
 for(const val of ['PRIVATE NOTE BODY','PRIVATE RESPONSE','PRIVATE PREFERENCE','PRIVATE PAYMENT','SUPERSEDED NOTE','CURRENT NOTE','Recorded shared update'])assert.ok(!serialized.includes(val),val);
 const details=await f.store.visit(doctor,client.userId,f.visit);assert.equal(details.visit.staffNote,'Recorded shared update');assert.deepEqual(Object.keys(details.visit).sort(),['createdAt','feedbackResponse','id','staffNote','startsAt','state','title']);
 assert.equal((await f.store.visit(client,client.userId,f.visit)).visit.id,f.visit);
 await assert.rejects(f.store.visit(doctor,client.userId,f.other),e=>e.status===404);
 await assert.rejects(f.store.visit(client,client.userId,f.nonMedical),e=>e.status===404);
});
test('medical timeline and exact visit deny coach, stranger, role and consent revocation',async t=>{
 const f=await fixture(t);
 for(const user of [coach,stranger]){await assert.rejects(f.store.list(user,client.userId),e=>e.status===403);await assert.rejects(f.store.visit(user,client.userId,f.visit),e=>e.status===403);}
 f.sql.prepare('UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?').run(client.userId,doctor.email);
 await assert.rejects(f.store.list(doctor,client.userId),e=>e.status===403);await assert.rejects(f.store.visit(doctor,client.userId,f.visit),e=>e.status===403);
 assert.ok((await f.store.list(client,client.userId)).events.length);
});
test('archival hides the document and all associated review events, restoration makes them available again',async t=>{
 const f=await fixture(t),retention=documentRetentionStore(f.db,config);
 await retention.change(client,{id:f.doc,version:0,action:'archive',confirmed:true});assert.ok(!(await f.store.list(doctor,client.userId)).events.some(e=>e.recordId===f.doc));
 await retention.change(client,{id:f.doc,version:1,action:'restore',confirmed:true});assert.equal((await f.store.list(doctor,client.userId)).events.filter(e=>e.recordId===f.doc).length,3);
});
test('final authorization recheck rejects medical access withdrawn during snapshot assembly',async t=>{
 const f=await fixture(t),prepare=f.db.prepare.bind(f.db);let fired=false;
 f.db.prepare=q=>{const stmt=prepare(q);if(!q.startsWith('WITH allowed AS'))return stmt;return {bind(...args){const b=stmt.bind(...args);return {...b,async all(){const r=await b.all();fired=true;f.sql.prepare('UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?').run(client.userId,doctor.email);return r;}}}}};
 await assert.rejects(f.store.list(doctor,client.userId),e=>e.status===403);assert.equal(fired,true);
});
test('merged timeline distinguishes completed and scheduled visits, filters date and kind, and links exact authorized records',()=>{
 const medical=[
  {id:'visit:one',kind:'visit',recordId:'one',at,label:'Visit',state:'completed',actor:''},
  {id:'visit:two',kind:'visit',recordId:'two',at:'2026-12-03T10:00:00Z',label:'Visit',state:'scheduled',actor:''},
  {id:'doc:one',kind:'document_review',recordId:'file + &',at:'2026-11-28T10:00:00Z',label:'File',state:'reviewed',actor:'Doctor'},
  {id:'recommendation:one',kind:'recommendation',recordId:'note',at,label:'',state:'',actor:'Doctor'}
 ];
 const revision={id:'revision',kind:'return',slot:'current',day:'2026-11-22',data:{stage:'הערכה',episodeId:'episode'},version:2,authorName:'Doctor',updatedAt:'2026-11-22T09:00:00Z',baseline:false};
 const merged=combinedProgressTimeline(feed,[],medical,[revision]);
 assert.equal(merged[0].titleEn,'Medical visit scheduled');assert.ok(merged.some(e=>e.titleEn==='Completed medical visit'));
 assert.equal(filterProgress(merged,'visits','2026-11-30','2026-11-30').length,1);assert.equal(filterProgress(merged,'documents','','').length,1);
 const doc=merged.find(e=>e.category==='documents'),target=staffTimelineTarget(doc);
 assert.deepEqual(staffClientTarget(staffClientHref('client',target.tab,target.focus,target.record)),{client:'client',tab:'documents',focus:'medical-documents',record:'file + &'});
 assert.deepEqual(patientMedicalTarget(patientMedicalHref('documents',doc.recordId)),{section:'documents',record:'file + &'});
 assert.equal(patientMedicalTarget('#care?medical=admin&record=private'),null);
 assert.equal(staffTimelineTarget(merged.find(e=>e.destination==='return')).record,'episode');
});
test('current health consent is required for clinician timeline read and exact visit read',async t=>{
 const f=await fixture(t);f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
 await assert.rejects(f.store.list(doctor,client.userId),e=>e.status===403);await assert.rejects(f.store.visit(doctor,client.userId,f.visit),e=>e.status===403);
});
test('document archive between query and final response discards the snapshot',async t=>{
 const f=await fixture(t),prepare=f.db.prepare.bind(f.db);let fired=false;
 f.db.prepare=q=>{const stmt=prepare(q);if(!q.startsWith('WITH allowed AS'))return stmt;return {bind(...args){const b=stmt.bind(...args);return {...b,async all(){const r=await b.all();fired=true;f.sql.prepare("UPDATE private_documents SET status='archived' WHERE id=?").run(f.doc);return r;}}}}};
 await assert.rejects(f.store.list(doctor,client.userId),e=>e.status===403);assert.equal(fired,true);
});
test('bounded D1-compatible event groups retain the globally newest 300 rows and stable tie order',async t=>{
 const f=await fixture(t);
 for(let i=0;i<305;i++)f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,staff_note,payment_reference,created_at,updated_at) VALUES(?,?,?,'medical-video','Synthetic visit','tamir',30,5000,'','completed',?,?,'','',?,?)").run('bulk-'+String(i).padStart(3,'0'),client.userId,'Synthetic','2026-12-02T10:00:00Z','2026-12-02T10:30:00Z',at,at);
 const result=await f.store.list(client,client.userId);
 assert.equal(result.events.length,300);assert.equal(result.limited,true);
 const tied=result.events.filter(e=>e.recordId.startsWith('bulk-')).map(e=>e.recordId);
 assert.ok(tied.length>290);assert.deepEqual(tied,[...tied].sort());assert.ok(tied.includes('bulk-000'));assert.ok(!tied.includes('bulk-304'));
});
