import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger,verifySyntheticDietitian} from './platform-db.mjs';
import {nutritionExchangesStore} from '../lib/nutrition-exchanges-store.ts';
import {nutritionExchangeNotifications} from '../lib/nutrition-exchange-notifications.ts';
import {nutritionWorklist} from '../lib/nutrition-worklist-store.ts';
import {filterNutritionWorklist} from '../lib/nutrition-worklist.ts';
import {onboardingStore} from '../lib/onboarding-store.ts';
import {notificationsStore} from '../lib/notifications-store.ts';
import {notificationPreferencesStore,defaultNotificationPreferences} from '../lib/notification-preferences.ts';
import {notificationDismissible,notificationCopy} from '../lib/notification-center.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const diet={userId:'dietitian-synthetic',email:'diet@example.test'},otherDiet={userId:'other-dietitian',email:'other-diet@example.test'};
const config={adminEmails:doctor.email,clinicianEmails:doctor.email,ownerProgramEmails:doctor.email,liorEmail:diet.email,exclusiveMedical:true};
const now='2026-12-03T10:00:00.000Z',u=client.userId;
const create=(kind,extra={})=>({id:randomUUID(),action:'create',kind,prompt:'SECRET SYNTHETIC prompt',confirmed:true,...extra});
const change=(item,action,extra={})=>({id:item.id,version:item.version,action,confirmed:true,...extra});
const reply=(item,extra={})=>change(item,'reply',{response:'SECRET SYNTHETIC reply',...extra});
const counts=x=>Object.fromEntries(x.filter(i=>i.id.startsWith('nutrition-communication:')).map(i=>[i.kind,i.count]));
async function fixture(t){
 const f=platform(t,{now});await f.connect();
 await f.care.saveStaff(doctor,{email:diet.email,name:'Synthetic dietitian',role:'dietitian',active:true});verifySyntheticDietitian(f,diet.email);
 await f.care.saveStaff(doctor,{email:otherDiet.email,name:'Other synthetic dietitian',role:'dietitian',active:true});verifySyntheticDietitian(f,otherDiet.email);
 const inv=await f.care.createInvite(doctor,{emails:[doctor.email,diet.email,otherDiet.email]});await f.care.acceptInvite(client,{code:inv.code,consent:true});
 for(const a of [doctor,diet,otherDiet,client,coach,stranger])f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run(randomUUID(),a.userId,'notifications',CONSENT_REVISION,now);
 return {...f,store:nutritionExchangesStore(f.db,config),alerts:a=>nutritionExchangeNotifications(f.db,a,config),work:()=>nutritionWorklist(f.db,diet,config)};
}
test('patient question, manual dietitian reply, author review and explicit withdrawal; no access for physician or another dietitian',async t=>{
 const f=await fixture(t),s=f.store,p=create('question');
 for(const a of [doctor,coach,otherDiet,stranger]){await assert.rejects(()=>s.list(a,u),e=>e.status===403);await assert.rejects(()=>s.change(a,u,p),e=>e.status===403);}
 await assert.rejects(()=>s.change(client,u,{...p,confirmed:false}),e=>e.status===400);
 const q=(await s.change(client,u,p)).items[0];assert.equal(q.state,'open');assert.equal(q.canReply,false);assert.equal(q.canWithdraw,true);
 assert.equal((await s.list(diet,u)).items[0].canReply,true);
 await assert.rejects(()=>s.change(client,u,reply(q)),e=>e.status===409);
 await assert.rejects(()=>s.change(diet,u,reply(q,{confirmed:false})),e=>e.status===400);
 const a=(await s.change(diet,u,reply(q))).items[0];assert.equal(a.state,'answered');assert.equal(a.response,'SECRET SYNTHETIC reply');
 assert.equal((await s.list(client,u)).items[0].canClose,true);
 assert.ok(!JSON.stringify(a).includes(diet.email));assert.ok(!JSON.stringify(a).includes(diet.userId));
 await assert.rejects(()=>s.change(diet,u,change(a,'close')),e=>e.status===409);
 await assert.rejects(()=>s.change(diet,u,reply(q)),e=>e.status===409);
 const closed=(await s.change(client,u,change(a,'close'))).items[0];assert.equal(closed.state,'closed');
 await s.change(client,u,change(closed,'withdraw'));assert.deepEqual((await s.list(diet,u)).items,[]);assert.equal((await s.list(client,u)).items[0].state,'withdrawn');
 const e=await onboardingStore(f.db,config).export(client);assert.equal(e.nutritionExchanges[0].id,q.id);assert.equal(e.nutritionExchanges[0].response,a.response);assert.ok(!JSON.stringify(e.nutritionExchanges).includes(diet.email));
});
test('dietitian requests, structured feedback in either direction, due-date and role validation',async t=>{
 const f=await fixture(t),s=f.store;
 for(const [a,p] of [[diet,create('question')],[client,create('checkin')],[client,create('question',{dueDay:'2026-12-04'})],[diet,create('feedback',{dueDay:'2026-12-02'})],[diet,create('checkin',{dueDay:'2028-01-01'})],[client,create('feedback')]])await assert.rejects(()=>s.change(a,u,p),e=>e.status===400);
 const req=(await s.change(diet,u,create('checkin',{dueDay:'2026-12-04'}))).items[0];assert.equal(req.dueDay,'2026-12-04');
 const feedback=(await s.change(diet,u,create('feedback',{dueDay:'2026-12-10'}))).items.find(x=>x.kind==='feedback');
 await assert.rejects(()=>s.change(client,u,reply(feedback)),e=>e.status===400);
 const fReply=(await s.change(client,u,reply(feedback,{feedbackChoice:'needs-clarification'}))).items.find(x=>x.id===feedback.id);assert.equal(fReply.feedbackChoice,'needs-clarification');
 const patientFeedback=(await s.change(client,u,create('feedback',{feedbackChoice:'helpful'}))).items.find(x=>x.author==='patient');
 assert.equal((await s.change(diet,u,reply(patientFeedback))).items.find(x=>x.id===patientFeedback.id).feedbackChoice,'helpful');
 await s.change(diet,u,change(req,'close'));assert.equal((await s.list(client,u)).items.find(x=>x.id===req.id).state,'closed');
 await assert.rejects(()=>s.change(client,u,reply(req)),e=>e.status===409);
 await s.change(diet,u,change(fReply,'close'));assert.equal((await s.list(client,u)).items.find(x=>x.id===feedback.id).state,'closed');
});
test('in-app-only reminders and worklist counts disjoint, no content, current consent and credentials',async t=>{
 const f=await fixture(t),s=f.store,q=(await s.change(client,u,create('question'))).items[0];
 const due=(await s.change(diet,u,create('checkin',{dueDay:'2026-12-10'}))).items.find(x=>x.author==='dietitian');
 const future=(await s.change(diet,u,create('checkin',{dueDay:'2026-12-11'}))).items.find(x=>x.dueDay==='2026-12-11');
 assert.deepEqual(counts(await f.alerts(client)),{'nutrition-incoming':1,'nutrition-due':1});assert.deepEqual(counts(await f.alerts(diet)),{'nutrition-incoming':1});
 for(const a of [doctor,coach,otherDiet,stranger])assert.deepEqual(await f.alerts(a),[]);
 const w=await f.work();assert.equal(w.clients[0].communicationPending,1);assert.equal(w.clients[0].communicationReplies,0);assert.equal(filterNutritionWorklist(w.clients,'','communication').length,1);assert.ok(!JSON.stringify(w).includes('SECRET'));
 const other=await nutritionWorklist(f.db,otherDiet,config);assert.equal(other.clients[0].communicationPending,undefined);
 const answered=(await s.change(diet,u,reply(q))).items.find(x=>x.id===q.id);await s.change(client,u,reply(due));
 assert.deepEqual(counts(await f.alerts(client)),{'nutrition-incoming':1,'nutrition-reply':1});assert.deepEqual(counts(await f.alerts(diet)),{'nutrition-reply':1});assert.equal((await f.work()).clients[0].communicationReplies,1);
 for(const item of [...await f.alerts(diet),...await f.alerts(client)]){assert.ok(!JSON.stringify(item).includes('SECRET'));assert.ok(!JSON.stringify(item).includes(q.id));assert.ok(!notificationDismissible(item.id));assert.ok(notificationCopy(item,'en').description);}
 const app=notificationsStore(f.db,config,{inAppJointCare:true}),bg=notificationsStore(f.db,config);
 assert.deepEqual(counts((await app.list(client)).items),{'nutrition-incoming':1,'nutrition-reply':1});assert.deepEqual(counts((await bg.list(client)).items),{});
 const prefs=notificationPreferencesStore(f.db);await assert.rejects(()=>prefs.dismiss(u,{id:'nutrition-communication:nutrition-reply'}),e=>e.status===400);
 let settings=structuredClone(defaultNotificationPreferences);settings.categories.team=false;await prefs.save(u,{preferences:settings,version:0});assert.deepEqual(counts((await app.list(client)).items),{});
 settings.categories.team=true;settings.quietEnabled=true;settings.quietStart='11:00';settings.quietEnd='13:00';await prefs.save(u,{preferences:settings,version:1});assert.equal((await app.list(client)).quiet,true);
 const closed=(await s.change(client,u,change(answered,'close'))).items.find(x=>x.id===q.id);assert.equal(closed.state,'closed');
 await s.change(diet,u,change(future,'close'));assert.deepEqual(await f.alerts(client),[]);
 f.sql.prepare('UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?').run(u,diet.email);
 assert.deepEqual(await f.alerts(diet),[]);assert.deepEqual((await f.work()).clients,[]);assert.deepEqual((await s.list(diet,u)).items,[]);
 assert.equal((await s.list(client,u)).canSend,false);assert.ok((await s.list(client,u)).items.some(x=>x.id===due.id));
 const d=(await s.list(client,u)).items.find(x=>x.id===due.id);await s.change(client,u,change(d,'withdraw'));
});
test('authorizations are checked again atomically and old team, revoked access and account deletion fail closed',async t=>{
 const f=await fixture(t),s=f.store,p=create('question'),q=(await s.change(client,u,p)).items[0];
 assert.equal((await nutritionExchangesStore(f.db,{...config,liorEmail:undefined}).list(client,u)).canSend,false);
 const switched=nutritionExchangesStore(f.db,{...config,liorEmail:otherDiet.email});const history=(await switched.list(client,u)).items[0];assert.equal(history.canReply,false);assert.equal(history.canClose,false);assert.deepEqual((await switched.list(otherDiet,u)).items,[]);
 // Race the existing read before atomic update; service must not write the reply.
 const prepare=f.db.prepare.bind(f.db);let raced=false;f.db.prepare=query=>{const st=prepare(query);if(!query.startsWith('UPDATE nutrition_exchanges SET response='))return st;return {bind(...a){const b=st.bind(...a);return {...b,async first(){if(!raced){raced=true;f.sql.prepare('UPDATE nutrition_credentials SET active=0 WHERE email=?').run(diet.email);}return b.first();}};}};};
 await assert.rejects(()=>s.change(diet,u,reply(q)),e=>e.status===409);assert.equal(f.sql.prepare('SELECT response FROM nutrition_exchanges WHERE id=?').get(q.id).response,null);assert.deepEqual(await f.alerts(client),[]);assert.deepEqual((await s.list(diet,u)).items,[]);
 verifySyntheticDietitian(f,diet.email);
 f.sql.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,0,?)").run(randomUUID(),u,'health',CONSENT_REVISION,'2099-01-01T00:00:00Z');
 await assert.rejects(()=>s.change(diet,u,reply(q)),e=>e.status===403);assert.deepEqual(await f.alerts(diet),[]);
 await s.change(client,u,change(q,'withdraw'));assert.equal((await s.list(client,u)).items[0].state,'withdrawn');
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,?)").run(u,randomUUID(),doctor.userId,now);
 await assert.rejects(()=>s.list(client,u),e=>e.status===403);assert.deepEqual((await s.list(diet,u)).items,[]);
 assert.throws(()=>f.sql.prepare('UPDATE nutrition_exchanges SET prompt=? WHERE id=?').run('Late synthetic text',q.id),/account deletion write barrier/);
});
test('bounded paging still allows patients to withdraw a historical item after access is revoked',async t=>{
 const f=await fixture(t),s=f.store;
 for(let i=0;i<102;i++)f.sql.prepare("INSERT INTO nutrition_exchanges(id,client_id,dietitian_email,author_id,author_role,kind,prompt,state,created_at,updated_at,closed_at) VALUES(?,?,?,?,'patient','question','SYNTHETIC historical','closed',?,?,?)").run(randomUUID(),u,diet.email,u,now,now,now);
 const first=await s.list(client,u),second=await s.list(client,u,100);assert.equal(first.items.length,100);assert.equal(first.limited,true);assert.equal(second.items.length,2);assert.equal(second.limited,false);assert.ok(!first.items.some(x=>second.items.some(y=>x.id===y.id)));
 f.sql.prepare('UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?').run(u,diet.email);
 const saved=await s.change(client,u,change(second.items[0],'withdraw'),100);assert.equal(saved.offset,100);assert.equal(f.sql.prepare('SELECT state FROM nutrition_exchanges WHERE id=?').get(second.items[0].id).state,'withdrawn');
 await assert.rejects(()=>s.list(client,u,-1),e=>e.status===400);
 assert.deepEqual((await s.list(diet,u)).items,[]);
});
test('revocation after row capture discards the private staff response',async t=>{
 const f=await fixture(t),s=f.store;await s.change(client,u,create('question'));
 const prepare=f.db.prepare.bind(f.db);let raced=false;f.db.prepare=query=>{const st=prepare(query);if(!query.includes('internalDietitian'))return st;return {bind(...a){const b=st.bind(...a);return {...b,async all(){const result=await b.all();if(!raced){raced=true;f.sql.prepare('UPDATE care_connections SET nutrition_access=0 WHERE client_id=? AND staff_email=?').run(u,diet.email);}return result;}};}};};
 const view=await s.list(diet,u);assert.equal(view.canSend,false);assert.deepEqual(view.items,[]);assert.equal(raced,true);
});
