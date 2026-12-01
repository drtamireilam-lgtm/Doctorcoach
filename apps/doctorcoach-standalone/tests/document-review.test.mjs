import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,client,doctor,coach,stranger} from './platform-db.mjs';
import {privateDocumentStore} from '../lib/private-document-store.ts';
import {documentReviewStore} from '../lib/document-review-store.ts';
import {onboardingStore} from '../lib/onboarding-store.ts';
import {documentRetentionStore} from '../lib/document-retention.ts';
const config={clinicianEmails:doctor.email,adminEmails:doctor.email};
async function fixture(t){const f=platform(t);await f.connect();const docs=privateDocumentStore(f.db,config),reviews=documentReviewStore(f.db,config);async function add(purpose='medical'){const id=crypto.randomUUID();await docs.initialize(client,{id,clientId:client.userId,purpose,channel:purpose==='message'?'training':'',category:'blood',filename:'synthetic.pdf',mime:'application/pdf',bytes:16});await docs.ready(client,id,'synthetic/'+id);return id;}const id=await add();return {...f,docs,reviews,id,add};}
test('medical review starts pending, requires explicit physician actions and shares only an approved comment',async t=>{
 const f=await fixture(t);const get=async()=> (await f.docs.list(client,client.userId)).find(d=>d.id===f.id).review;
 assert.equal((await get()).state,'pending');assert.equal((await f.reviews.queue(doctor)).items.length,1);
 await f.docs.readable(doctor,f.id);assert.equal((await get()).state,'pending');
 for(const u of [client,coach,stranger]){await assert.rejects(f.reviews.queue(u),e=>e.status===403);await assert.rejects(f.reviews.update(u,{id:f.id,version:0,state:'in_review'}),e=>e.status===403);}
 await assert.rejects(f.reviews.update(doctor,{id:f.id,version:0,state:'reviewed'}));
 await f.reviews.update(doctor,{id:f.id,version:0,state:'in_review'});assert.equal((await get()).state,'in_review');
 await assert.rejects(f.reviews.update(doctor,{id:f.id,version:1,state:'reviewed',confirmed:true,note:'Synthetic comment',share:false}));
 assert.equal((await get()).sharedNote,'');
 await f.reviews.update(doctor,{id:f.id,version:1,state:'reviewed',confirmed:true,note:'Synthetic comment',share:true});
 assert.equal((await get()).state,'reviewed');assert.equal((await get()).sharedNote,'Synthetic comment');assert.equal((await get()).version,2);assert.equal((await f.reviews.queue(doctor)).items.length,0);
 await assert.rejects(f.reviews.update(doctor,{id:f.id,version:1,state:'in_review'}),e=>e.status===409);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM document_review_events').get().n,2);
 assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM audit_events WHERE action LIKE 'documents.clinical_review.%'").get().n,2);
});
test('attachments and archived files are excluded; restoration preserves review history',async t=>{
 const f=await fixture(t);const attachment=await f.add('message');assert.equal((await f.reviews.queue(doctor)).items.length,1);
 await assert.rejects(f.reviews.update(doctor,{id:attachment,version:0,state:'in_review'}),e=>e.status===404);
 await f.reviews.update(doctor,{id:f.id,version:0,state:'in_review',note:'Shared synthetic note',share:true});
 const retention=documentRetentionStore(f.db,config);await retention.change(client,{id:f.id,version:0,action:'archive',confirmed:true});assert.equal((await f.reviews.queue(doctor)).items.length,0);
 await assert.rejects(f.reviews.update(doctor,{id:f.id,version:1,state:'reviewed',confirmed:true}),e=>e.status===404);
 await retention.change(client,{id:f.id,version:1,action:'restore',confirmed:true});assert.equal((await f.reviews.queue(doctor)).items[0].review.sharedNote,'Shared synthetic note');
});
test('revoked medical sharing prevents queue disclosure and writes',async t=>{
 const f=await fixture(t);f.sql.prepare('UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?').run(client.userId,doctor.email);
 assert.equal((await f.reviews.queue(doctor)).items.length,0);await assert.rejects(f.reviews.update(doctor,{id:f.id,version:0,state:'in_review'}),e=>e.status===403);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM document_review_events').get().n,0);
});
test('atomic guarded write fails when access is revoked at insert; audit failure rolls back',async t=>{
 const f=await fixture(t);const prepare=f.db.prepare.bind(f.db);let fired=false;
 f.db.prepare=query=>{const s=prepare(query);if(!query.startsWith('INSERT INTO document_review_events'))return s;return {bind(...args){const b=s.bind(...args);return {...b,async run(){if(!fired){fired=true;f.sql.prepare('UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?').run(client.userId,doctor.email);}return b.run();}};}};};
 await assert.rejects(f.reviews.update(doctor,{id:f.id,version:0,state:'in_review'}),e=>e.status===403);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM document_review_events').get().n,0);
 f.db.prepare=prepare;f.sql.prepare('UPDATE care_connections SET medical_access=1 WHERE client_id=? AND staff_email=?').run(client.userId,doctor.email);
 f.sql.exec("CREATE TRIGGER fail_document_review_audit BEFORE INSERT ON audit_events WHEN NEW.action LIKE 'documents.clinical_review.%' BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END");
 await assert.rejects(f.reviews.update(doctor,{id:f.id,version:0,state:'in_review'}));assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM document_review_events').get().n,0);
});
test('queue rechecks captured grants at final snapshot',async t=>{
 const f=await fixture(t);const prepare=f.db.prepare.bind(f.db);let fired=false;
 f.db.prepare=query=>{if(query.startsWith('WITH captured')&&!fired){fired=true;f.sql.prepare('UPDATE care_connections SET medical_access=0 WHERE client_id=? AND staff_email=?').run(client.userId,doctor.email);}return prepare(query);};
 await assert.rejects(f.reviews.queue(doctor),e=>e.status===403);
});

test('patient export includes only their own shared review history',async t=>{const f=await fixture(t);await f.reviews.update(doctor,{id:f.id,version:0,state:'reviewed',confirmed:true,note:'Synthetic exported note',share:true});const data=await onboardingStore(f.db,config).export(client);assert.equal(data.documentReviews.length,1);assert.equal(data.documentReviews[0].shared_note,'Synthetic exported note');assert.equal(data.documentReviews[0].document_id,f.id);assert.ok(!('reviewer_id' in data.documentReviews[0]));});
