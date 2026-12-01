import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,client,doctor,coach,stranger} from './platform-db.mjs';
import {consultationSummaryStore,parseConsultationContent} from '../lib/consultation-summary-store.ts';
import {consultationPatientProgressStore} from '../lib/consultation-patient-progress-store.ts';
import {consultationRemindersStore} from '../lib/consultation-reminders-store.ts';
import {emptyConsultation} from '../lib/consultation-summary.ts';
const config={clinicianEmails:doctor.email,adminEmails:doctor.email,ownerProgramEmails:doctor.email};
const now=new Date('2026-12-01T22:30:00Z'), at=now.toISOString();
async function fixture(t){
 const f=platform(t);await f.connect();const id=crypto.randomUUID(),task=crypto.randomUUID(),future=crypto.randomUUID(),undated=crypto.randomUUID();
 f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,created_at,updated_at) VALUES(?,?,?,'medical-video','Synthetic consultation','tamir',30,5000,'fixture','completed',?,?,?,?)").run(id,client.userId,'Synthetic patient',at,at,at,at);
 const summaries=consultationSummaryStore(f.db,config),progress=consultationPatientProgressStore(f.db,config),reminders=consultationRemindersStore(f.db,config);
 const actions=[{id:task,title:'Synthetic overdue',dueDay:'2026-12-01'},{id:future,title:'Synthetic upcoming',dueDay:'2026-12-03'},{id:undated,title:'Synthetic undated'}];
 const publish=(version,state='shared',items=actions)=>summaries.save(doctor,{appointmentId:id,clientId:client.userId,version,requestId:crypto.randomUUID(),state,confirmed:state==='shared',content:{...emptyConsultation(),actions:items}});
 const report=(revision,done,summaryVersion=2)=>progress.update(client,{action:'report',revision,summaryVersion,appointmentId:id,clientId:client.userId,itemId:task,confirmed:true,requestId:crypto.randomUUID(),done});
 return {...f,id,task,future,undated,actions,publish,report,reminders,progress};
}
test('optional dates are validated without changing old task shape',()=>{
 const id=crypto.randomUUID(),action={id,title:'Synthetic task'},parse=dueDay=>parseConsultationContent({...emptyConsultation(),actions:[{...action,dueDay}]}).actions[0];
 assert.deepEqual(parse(undefined),action);assert.deepEqual(parse(''),action);assert.equal(parse('2028-02-29').dueDay,'2028-02-29');
 for(const day of ['2026-02-29','2026-02-30','2026-13-01','2026-2-01','1999-01-01','2101-01-01'])assert.throws(()=>parse(day));
});
test('shared open tasks only, Israel day, overdue clinician scope, report and undo',async t=>{
 const f=await fixture(t);await f.publish(0,'draft');assert.equal((await f.reminders.list(client,false,now)).items.length,0);
 await f.publish(1);const d=await f.reminders.list(client,false,now);assert.equal(d.today,'2026-12-02');assert.deepEqual(d.items.map(x=>x.itemId),[f.task,f.future,f.undated]);assert.equal((await f.reminders.list(stranger,false,now)).items.length,0);
 await assert.rejects(()=>f.reminders.list(coach,true,now),e=>e.status===403);await assert.rejects(()=>f.reminders.list(stranger,true,now),e=>e.status===403);
 assert.deepEqual((await f.reminders.list(doctor,true,now)).items.map(x=>x.itemId),[f.task]);assert.equal((await f.reminders.dueCount(client.userId,now)).n,1);
 await f.report(0,true);assert.equal((await f.reminders.dueCount(client.userId,now)).n,0);assert.equal((await f.reminders.list(doctor,true,now)).items.length,0);assert.equal((await f.reminders.list(client,false,now)).items.length,2);
 await f.report(1,false);assert.equal((await f.reminders.dueCount(client.userId,now)).n,1);
 await f.publish(2,'draft',[]);assert.equal((await f.reminders.list(client,false,now)).items.length,3);
 await f.publish(3,'shared',[{...f.actions[0],dueDay:'2026-12-03'}]);assert.equal((await f.reminders.dueCount(client.userId,now)).n,0);assert.equal((await f.reminders.list(client,false,now)).items[0].summaryVersion,4);
});
test('revocation removes clinician visibility and reminders; deletion removes all',async t=>{
 const f=await fixture(t);await f.publish(0);assert.equal((await f.reminders.list(doctor,true,now)).items.length,1);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
 assert.equal((await f.reminders.list(doctor,true,now)).items.length,0);assert.equal((await f.reminders.dueCount(client.userId,now)).n,0);assert.equal((await f.reminders.list(client,false,now)).items.length,3);
 f.sql.prepare("INSERT INTO account_deletions(user_id,request_id,state,reviewer_id,started_at) VALUES(?,?,'deleting',?,?)").run(client.userId,crypto.randomUUID(),doctor.userId,at);
 assert.equal((await f.reminders.list(client,false,now)).items.length,0);
});
test('reminder due today, generic notification, dismissal and consent controls',async t=>{
 const {notificationsStore}=await import('../lib/notifications-store.ts');
 const {notificationPreferencesStore,defaultNotificationPreferences}=await import('../lib/notification-preferences.ts');
 const f=await fixture(t);await f.publish(0);
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-01T10:00:00Z')});
 const {CONSENT_REVISION}=await import('../lib/intake.ts');f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run('fixture-notify',client.userId,'notifications',CONSENT_REVISION,at);
 const notifications=notificationsStore(f.db,config),prefs=notificationPreferencesStore(f.db);
 const notice=async()=> (await notifications.list(client)).items.find(i=>i.id.startsWith('consultation-tasks:'));
 assert.equal((await f.reminders.dueCount(client.userId)).n,1);
 const n=await notice();assert.equal(n.id,'consultation-tasks:2026-12-01');assert.equal(n.section,'home');assert.ok(!JSON.stringify(n).includes('Synthetic'));
 await prefs.save(client.userId,{version:0,preferences:{...defaultNotificationPreferences,categories:{...defaultNotificationPreferences.categories,team:false}}});assert.equal(await notice(),undefined);
 await prefs.save(client.userId,{version:1,preferences:{...defaultNotificationPreferences,quietEnabled:true,quietStart:'00:00',quietEnd:'23:59'}});assert.equal(await notice(),undefined);
 await prefs.save(client.userId,{version:2,preferences:defaultNotificationPreferences});assert.ok(await notice());
 await f.report(0,true,1);assert.equal(await notice(),undefined);await f.report(1,false,1);assert.ok(await notice());
 await prefs.dismiss(client.userId,{id:n.id});assert.equal(await notice(),undefined);
 f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='notifications'").run(client.userId);assert.equal((await notifications.list(client)).enabled,false);
});
