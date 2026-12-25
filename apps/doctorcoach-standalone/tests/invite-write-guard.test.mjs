import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,doctor,coach,client,stranger} from './platform-db.mjs';
async function fixture(t){const f=platform(t);await f.connect();const invite=await f.care.createInvite(doctor,{emails:[doctor.email,coach.email]});f.sql.prepare('DELETE FROM care_connections').run();return {...f,invite,payload:{code:invite.code,consent:true}};}
function raceBatch(f,change){const batch=f.db.batch.bind(f.db);f.db.batch=async s=>{change();f.db.batch=batch;return batch(s);};}
function empty(f){assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM care_connections').get().n,0);assert.equal(f.sql.prepare('SELECT consumed_by FROM care_invites WHERE hash=(SELECT hash FROM care_invites ORDER BY rowid DESC LIMIT 1)').get().consumed_by,null);}
test('coordinator role transition requires a fresh invitation before preview or acceptance',async t=>{const f=platform(t);await f.connect();await f.care.saveStaff(doctor,{...coach,name:'Coordinator',role:'coordinator',active:true});const invite=await f.care.createInvite(doctor,{emails:[doctor.email,coach.email]});await f.care.saveStaff(doctor,{...coach,name:'Coach',role:'coach',active:true});await assert.rejects(()=>f.care.previewInvite(client,{code:invite.code}),e=>e.status===403);await assert.rejects(()=>f.care.acceptInvite(client,{code:invite.code,consent:true}),e=>e.status===403);});
for(const [name,change] of [
 ['staff disabled',f=>f.sql.prepare('UPDATE care_staff SET active=0 WHERE email=?').run(coach.email)],
 ['staff promoted',f=>f.sql.prepare("UPDATE care_staff SET role='clinician' WHERE email=?").run(coach.email)],
 ['staff changed to coordinator',f=>f.sql.prepare("UPDATE care_staff SET role='coordinator' WHERE email=?").run(coach.email)],
 ['consent withdrawn',f=>f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE consent_id='team'").run()],
 ['profile removed',f=>f.sql.prepare("DELETE FROM care_profiles WHERE user_id='client'").run()],
])test('invite acceptance rejects concurrent '+name,async t=>{const f=await fixture(t);raceBatch(f,()=>change(f));await assert.rejects(()=>f.care.acceptInvite(client,f.payload),e=>e.status===403);empty(f);});
test('expired invitation creates no links or consumption',async t=>{const f=await fixture(t);raceBatch(f,()=>f.sql.prepare("UPDATE care_invites SET expires_at='2000-01-01'").run());await assert.rejects(()=>f.care.acceptInvite(client,f.payload),e=>e.status===409);empty(f);});
test('invitation lost to another recipient creates no links',async t=>{const f=await fixture(t);raceBatch(f,()=>f.sql.prepare('UPDATE care_invites SET consumed_by=?').run(stranger.userId));await assert.rejects(()=>f.care.acceptInvite(client,f.payload),e=>e.status===409);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM care_connections').get().n,0);});
test('consumed invitation retry preserves revoked connection',async t=>{const f=await fixture(t);await f.care.acceptInvite(client,f.payload);const link=f.sql.prepare('SELECT id FROM care_connections WHERE staff_email=?').get(coach.email);await f.care.revoke(client,{id:link.id});await f.care.acceptInvite(client,f.payload);assert.equal(f.sql.prepare('SELECT active FROM care_connections WHERE id=?').get(link.id).active,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM care_connections').get().n,2);});
test('invitation consumption failure rolls back all team links',async t=>{const f=await fixture(t);f.sql.exec("CREATE TRIGGER fail_consumption BEFORE UPDATE ON care_invites BEGIN SELECT RAISE(ABORT,'failure'); END");await assert.rejects(()=>f.care.acceptInvite(client,f.payload));empty(f);});
for(const name of ['disabled','role changed'])test('invite creation rejects concurrent recipient '+name,async t=>{const f=platform(t);await f.connect();const count=f.sql.prepare('SELECT COUNT(*) n FROM care_invites').get().n;const prepare=f.db.prepare.bind(f.db);f.db.prepare=q=>{const s=prepare(q);if(!q.startsWith('INSERT INTO care_invites'))return s;return {bind(...args){const b=s.bind(...args);return {...b,async first(){f.sql.prepare(name==='disabled'?'UPDATE care_staff SET active=0 WHERE email=?':"UPDATE care_staff SET role='clinician' WHERE email=?").run(coach.email);return b.first();}};}};};await assert.rejects(()=>f.care.createInvite(doctor,{emails:[doctor.email,coach.email]}),e=>e.status===403);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM care_invites').get().n,count);});
test('a coach preview cannot grant medical access after a clinician role is restored',async t=>{
 const f=await fixture(t);
 await f.care.saveStaff(doctor,{...coach,name:'Synthetic staff',role:'clinician',active:true});
 const {code}=await f.care.createInvite(doctor,{emails:[doctor.email,coach.email]});
 await f.care.saveStaff(doctor,{...coach,name:'Synthetic staff',role:'coach',active:true});
 const {staff}=await f.care.previewInvite(client,{code});
 assert.equal(staff.find(s=>s.email===coach.email).role,'coach');
 await f.care.saveStaff(doctor,{...coach,name:'Synthetic staff',role:'clinician',active:true});
 await assert.rejects(()=>f.care.acceptInvite(client,{code,consent:true,expectedStaff:staff}),e=>e.status===403);
 empty(f);
});
test('a different recipient, changed display name or incomplete preview cannot authorize sharing',async t=>{
 const f=await fixture(t);
 const {staff}=await f.care.previewInvite(client,f.payload);
 for(const expectedStaff of [staff.slice(1),staff.map(s=>({...s,email:'wrong@example.test'})),staff.map(s=>({...s,name:'Other staff'}))]){
  await assert.rejects(()=>f.care.acceptInvite(client,{...f.payload,expectedStaff}),e=>e.status===403);
  empty(f);
 }
});
