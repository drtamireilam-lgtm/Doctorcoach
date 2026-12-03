import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {jointCareNotifications} from '../lib/joint-care-notifications.ts';
import {notificationsStore} from '../lib/notifications-store.ts';
import {notificationCopy,notificationDismissible} from '../lib/notification-center.ts';
import {notificationPreferencesStore,defaultNotificationPreferences} from '../lib/notification-preferences.ts';
import {jointCarePlanStore} from '../lib/joint-care-plan-store.ts';
import {coordinatedReferralStore} from '../lib/coordinated-care-referral-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const diet={userId:'dietitian-synthetic',email:'diet@example.test'};
const config={adminEmails:doctor.email,clinicianEmails:doctor.email,ownerProgramEmails:doctor.email,liorEmail:diet.email,exclusiveMedical:true};
const now='2026-12-03T10:00:00Z',u=client.userId;
const change=(r,action,extra={})=>({id:r.id,version:r.version,action,confirmed:true,...extra});
const counts=items=>Object.fromEntries(items.filter(i=>i.id.startsWith('joint-care:')).map(i=>[i.kind,i.count]));
async function fixture(t){
 const f=platform(t,{now});await f.connect();
 await f.care.saveStaff(doctor,{email:diet.email,name:'Synthetic dietitian',role:'dietitian',active:true});verifySyntheticDietitian(f,diet.email);
 const inv=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email]});await f.care.acceptInvite(client,{code:inv.code,consent:true});
 for(const a of [doctor,diet,client,coach,stranger])f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run(randomUUID(),a.userId,'notifications',CONSENT_REVISION,now);
 return {...f,r:coordinatedReferralStore(f.db,config),p:jointCarePlanStore(f.db,config),n:actor=>jointCareNotifications(f.db,actor,config)};
}
async function ref(f,actor,share=false){const id=randomUUID();let x=(await f.r.change(actor,u,{id,action:'create',summary:'SECRET SYNTHETIC referral',question:'SECRET question',confirmed:true})).referrals.find(r=>r.id===id);if(share)x=(await f.r.change(client,u,change(x,'share'))).referrals.find(r=>r.id===id);return x;}
async function plan(f,actor,assignee,share=false,dueDay='2026-12-10'){const id=randomUUID();let x=(await f.p.change(actor,u,{id,action:'create',kind:'task',assignee,title:'SECRET SYNTHETIC title',detail:'SECRET detail',dueDay,confirmed:true})).items.find(r=>r.id===id);if(share)x=(await f.p.change(client,u,change(x,'share'))).items.find(r=>r.id===id);return x;}
test('joint notifications follow explicit consent, exact pair, assignee, completion and revocation without exposing content',async t=>{
 const f=await fixture(t),r=await ref(f,doctor),p=await plan(f,diet,'patient');
 assert.deepEqual(counts(await f.n(client)),{'joint-referral-approval':1,'joint-plan-approval':1});
 assert.deepEqual(await f.n(doctor),[]);assert.deepEqual(await f.n(diet),[]);
 for(const a of [coach,stranger])assert.deepEqual(await f.n(a),[]);
 const sr=(await f.r.change(client,u,change(r,'share'))).referrals.find(x=>x.id===r.id);
 const sp=(await f.p.change(client,u,change(p,'share'))).items.find(x=>x.id===p.id);
 const task=await plan(f,doctor,'dietitian',true,'2026-12-02'),future=await plan(f,diet,'physician',true,'2026-12-11');
 assert.deepEqual(counts(await f.n(client)),{'joint-assigned':1,'joint-due':1});
 assert.deepEqual(counts(await f.n(diet)),{'joint-referral-incoming':1,'joint-assigned':1,'joint-due':1});
 assert.deepEqual(counts(await f.n(doctor)),{'joint-assigned':1});
 const review=(await f.p.change(client,u,change(sp,'progress',{progress:'needs-review'}))).items.find(x=>x.id===p.id);
 assert.equal(counts(await f.n(doctor))['joint-review'],1);assert.equal(counts(await f.n(diet))['joint-review'],1);
 const all=[...await f.n(doctor),...await f.n(diet),...await f.n(client)];
 for(const i of all){assert.ok(!notificationDismissible(i.id));assert.equal(i.category,'team');assert.ok(!JSON.stringify(i).includes('SECRET'));assert.ok(!JSON.stringify(i).includes(u));assert.ok(notificationCopy(i,'he').description.length>0);assert.ok(notificationCopy(i,'en').description.length>0);}
 await f.r.change(diet,u,change(sr,'complete'));await f.p.change(diet,u,change(task,'progress',{progress:'done'}));await f.p.change(doctor,u,change(future,'progress',{progress:'done'}));await f.p.change(client,u,change(review,'revoke'));
 for(const a of [doctor,diet,client])assert.deepEqual(await f.n(a),[]);
});
test('in-app feed integrates only when opted in, respects category, quiet hours, notifications consent and no dismiss bypass; background feed unchanged',async t=>{
 const f=await fixture(t);await ref(f,doctor);
 const app=notificationsStore(f.db,config,{inAppJointCare:true}),background=notificationsStore(f.db,config);
 assert.deepEqual(counts((await app.list(client)).items),{'joint-referral-approval':1});
 assert.deepEqual(counts((await background.list(client)).items),{});
 const prefs=notificationPreferencesStore(f.db);
 await assert.rejects(()=>prefs.dismiss(u,{id:'joint-care:joint-referral-approval'}),e=>e.status===400);
 f.sql.prepare('INSERT INTO notification_dismissals(user_id,notification_id,created_at) VALUES(?,?,?)').run(u,'joint-care:joint-referral-approval',now);
 assert.equal(counts((await app.list(client)).items)['joint-referral-approval'],1);
 let settings=structuredClone(defaultNotificationPreferences);settings.categories.team=false;await prefs.save(u,{preferences:settings,version:0});
 assert.deepEqual(counts((await app.list(client)).items),{});
 settings.categories.team=true;settings.quietEnabled=true;settings.quietStart='11:00';settings.quietEnd='13:00';await prefs.save(u,{preferences:settings,version:1});
 assert.equal((await app.list(client)).quiet,true);assert.deepEqual((await app.list(client)).items,[]);
 settings.quietEnabled=false;await prefs.save(u,{preferences:settings,version:2});
 f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,0,?)").run(randomUUID(),u,'notifications',CONSENT_REVISION,'2099-01-01T00:00:00Z');
 assert.deepEqual(await app.list(client),{enabled:false,items:[]});
});
test('withdrawn team access, credentials and deletion remove reminders for both clinicians and patient',async t=>{
 const f=await fixture(t);await ref(f,doctor,true);await plan(f,diet,'patient',true);
 assert.ok((await f.n(client)).length);assert.ok((await f.n(diet)).length);
 assert.deepEqual(await jointCareNotifications(f.db,client,{...config,liorEmail:undefined}),[]);
 f.sql.prepare('UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?').run(u,diet.email);
 for(const a of [doctor,diet,client])assert.deepEqual(await f.n(a),[]);
 f.sql.prepare('UPDATE care_connections SET nutrition_access=1 WHERE client_id=? AND staff_email=?').run(u,diet.email);
 f.sql.prepare('UPDATE nutrition_credentials SET active=0 WHERE email=?').run(diet.email);assert.deepEqual(await f.n(diet),[]);assert.deepEqual(await f.n(client),[]);verifySyntheticDietitian(f,diet.email);
 f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,0,?)").run(randomUUID(),u,'team',CONSENT_REVISION,'2099-01-01T00:00:00Z');
 assert.deepEqual(await f.n(diet),[]);assert.deepEqual(await f.n(client),[]);
 f.sql.prepare("DELETE FROM user_consents WHERE user_id=? AND accepted=0").run(u);
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,?)").run(u,randomUUID(),doctor.userId,now);
 assert.deepEqual(await f.n(diet),[]);assert.deepEqual(await f.n(client),[]);
});
