import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger} from './platform-db.mjs';
import {defaultServices,externalLink} from '../lib/services.ts';
import {calendarEvent,israelAppointmentTime} from '../lib/appointments.ts';
const request=(service=defaultServices[0])=>({id:randomUUID(),clientName:'משתמש בדיקה',serviceId:service.id,expectedPrice:service.priceAgorot,preference:'יום ראשון בבוקר'});
const future=()=>new Date(Date.now()+7*86400000).toISOString();
async function scheduled(p){const service=await p.services.save(doctor,{...defaultServices[0],priceConfirmed:true,paymentUrl:'https://payments.example.test/checkout'});const a=await p.appointments.create(client,request(service));return p.appointments.update(doctor,{id:a.id,version:a.version,action:'schedule',startsAt:future(),meetingUrl:'https://meet.example.test/test'});}

test('appointment requests snapshot service data, deduplicate, and reject other accounts and stale prices',async t=>{
  const p=platform(t);const input=request();
  const a=await p.appointments.create(client,input);const retry=await p.appointments.create(client,input);
  assert.equal(a.id,retry.id);assert.equal((await p.appointments.list(client)).length,1);assert.equal((await p.appointments.list(stranger)).length,0);
  await assert.rejects(()=>p.appointments.list(coach,true),e=>e.status===403);
  await assert.rejects(()=>p.appointments.create(stranger,input),e=>e.status===403);
  await assert.rejects(()=>p.appointments.update(stranger,{id:a.id,version:1,action:'requestCancel'}),e=>e.status===403);
  await assert.rejects(()=>p.appointments.create(client,{...request(),expectedPrice:1}),e=>e.status===409);
  await assert.rejects(()=>p.appointments.update(doctor,{id:a.id,version:1,action:'schedule',startsAt:'2020-01-01T00:00:00Z'}));
});

test('scheduling prevents overlap and stale writes, and hides payment links when the catalog price changes',async t=>{
  const p=platform(t);const a=await scheduled(p);const b=await p.appointments.create(stranger,request());
  await assert.rejects(()=>p.appointments.update(doctor,{id:b.id,version:1,action:'schedule',startsAt:a.startsAt}),e=>e.status===409);
  await assert.rejects(()=>p.appointments.update(doctor,{id:a.id,version:1,action:'cancel'}),e=>e.status===409);
  assert.equal((await p.appointments.list(client))[0].paymentUrl,'https://payments.example.test/checkout');
  const s=(await p.services.listAdmin(doctor))[0];await p.services.save(doctor,{...s,priceAgorot:s.priceAgorot+100});
  assert.equal((await p.appointments.list(client))[0].paymentUrl,'');
  await assert.rejects(()=>p.appointments.update(doctor,{id:a.id,version:a.version,action:'schedule',startsAt:future()}));
});

test('reported payment is never confirmed automatically and refunds require an explicit verified reference',async t=>{
  const p=platform(t);let a=await scheduled(p);
  a=await p.appointments.update(client,{id:a.id,version:a.version,action:'reportPayment',reference:'TEST-123'});
  assert.equal(a.paymentState,'reported');
  await assert.rejects(()=>p.appointments.update(client,{id:a.id,version:a.version,action:'verifyPayment',reference:'TEST-123',verified:true}),e=>e.status===403);
  await assert.rejects(()=>p.appointments.update(doctor,{id:a.id,version:a.version,action:'verifyPayment',reference:'TEST-123',verified:false}));
  a=await p.appointments.update(doctor,{id:a.id,version:a.version,action:'verifyPayment',reference:'TEST-123',verified:true});
  assert.equal(a.paymentState,'confirmed');
  a=await p.appointments.update(client,{id:a.id,version:a.version,action:'requestCancel'});assert.equal(a.state,'cancel_requested');
  a=await p.appointments.update(doctor,{id:a.id,version:a.version,action:'cancel',staffNote:'בוטל לבקשת המתאמן'});assert.equal(a.paymentState,'refund_pending');
  await assert.rejects(()=>p.appointments.update(doctor,{id:a.id,version:a.version,action:'markRefunded',reference:'REF-123'}));
  a=await p.appointments.update(doctor,{id:a.id,version:a.version,action:'markRefunded',reference:'REF-123',verified:true});assert.equal(a.paymentState,'refunded');
});

test('calendar export has UTC times, two reminders and no health or client details',async t=>{
  const p=platform(t);const a=await scheduled(p);const ics=calendarEvent(a);
  assert.match(ics,/BEGIN:VCALENDAR\r\n/);assert.match(ics,/DTSTART:\d{8}T\d{6}Z/);
  assert.equal((ics.match(/BEGIN:VALARM/g)||[]).length,2);assert.ok(!ics.includes(a.clientName));assert.ok(!ics.includes(a.title));assert.ok(!ics.includes(a.meetingUrl));
  assert.throws(()=>calendarEvent({...a,state:'cancelled'}));
  for(const url of ['http://payments.example.test','javascript:alert(1)','https://user:password@example.test','https://localhost/pay','https://127.0.0.1/pay'])assert.throws(()=>externalLink(url));
});

 test('Israel scheduling resolves summer and winter and rejects ambiguous or skipped local times',()=>{
  assert.equal(israelAppointmentTime('2026-09-26T12:30'),'2026-09-26T09:30:00.000Z');
  assert.equal(israelAppointmentTime('2026-12-26T12:30'),'2026-12-26T10:30:00.000Z');
  assert.throws(()=>israelAppointmentTime('2026-10-25T01:30'));
  assert.throws(()=>israelAppointmentTime('2026-03-27T02:30'));
  assert.throws(()=>israelAppointmentTime('2026-02-30T12:30'));
 });

 test('confirmed built-in service can be scheduled without saving an identical catalog row',async t=>{
 const p=platform(t),a=await p.appointments.create(client,request());
 const saved=await p.appointments.update(doctor,{id:a.id,version:a.version,action:'schedule',startsAt:future()});
 assert.equal(saved.state,'scheduled');assert.equal((await p.appointments.list(client))[0].startsAt,saved.startsAt);
 assert.equal(p.sql.prepare('SELECT COUNT(*) AS n FROM consultation_services').get().n,0);
 });

function addNewerHistory(p,count){
  const insert=p.sql.prepare(`INSERT INTO care_appointments
    (id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,created_at,updated_at)
    VALUES(?,?,'Synthetic','medical-video','Synthetic','tamir',30,30000,'','cancelled',?,?)`);
  const timestamp=new Date(Date.now()+10000).toISOString();
  for(let i=0;i<count;i++)insert.run(randomUUID(),client.userId,timestamp,timestamp);
}

test('trainee can still find and request cancellation of a scheduled visit after 50 newer closures',async t=>{
  const p=platform(t),visit=await scheduled(p);
  addNewerHistory(p,50);
  const rows=await p.appointments.list(client);
  assert.equal(rows.length,50);
  assert.equal(rows[0].id,visit.id);
  const result=await p.appointments.update(client,{action:'requestCancel',id:rows[0].id,version:rows[0].version});
  assert.equal(result.state,'cancel_requested');
  assert.equal((await p.appointments.list(client))[0].id,visit.id);
});

test('open requests, follow-up and unanswered feedback stay ahead of closed history',async t=>{
  const p=platform(t),pending=await p.appointments.create(client,request());
  const followup=await p.appointments.create(client,request()),feedback=await p.appointments.create(client,request());
  p.sql.prepare("UPDATE care_appointments SET state='followup' WHERE id=?").run(followup.id);
  p.sql.prepare("UPDATE care_appointments SET state='completed',feedback_requested_at=? WHERE id=?").run(new Date().toISOString(),feedback.id);
  addNewerHistory(p,51);
  const rows=await p.appointments.list(client);
  assert.deepEqual(rows.slice(0,3).map(a=>a.id),[pending.id,followup.id,feedback.id]);
  await p.appointments.update(client,{action:'submitFeedback',id:feedback.id,version:feedback.version,content:'Synthetic reply'});
  assert.ok(!(await p.appointments.list(client)).some(a=>a.id===feedback.id));
  assert.ok((await p.appointments.list(client,false,{offset:50})).some(a=>a.id===feedback.id));
});

test('trainee history pages break timestamp ties, exclude other owners and stop at an exact boundary',async t=>{
  const p=platform(t);
  addNewerHistory(p,100);
  await p.appointments.create(stranger,request());
  const first=await p.appointments.list(client),last=await p.appointments.list(client,false,{offset:50});
  const all=[...first,...last];
  assert.equal(new Set(all.map(a=>a.id)).size,100);
  assert.equal((await p.appointments.listPage(client,false,{offset:50})).nextOffset,null);
  assert.ok(all.every(a=>a.clientId===client.userId));
  assert.deepEqual(await p.appointments.list(client,false,{offset:100}),[]);
  await assert.rejects(()=>p.appointments.list(client,false,{offset:-1}));
});

test('follow-up cannot close a future or ongoing appointment and release its reserved slot',async t=>{
  const p=platform(t,{now:'2026-12-01T10:00:00Z'}),a=await scheduled(p);
  const mark=()=>p.appointments.update(doctor,{id:a.id,version:a.version,action:'followup',staffNote:'Review'});
  const before=await p.appointments.list(client);
  for(const time of [Date.now(),Date.parse(a.startsAt),Date.parse(a.endsAt)-1]){
    t.mock.timers.setTime(time);
    await assert.rejects(mark,e=>e.status===400);
    assert.deepEqual(await p.appointments.list(client),before);
  }
  t.mock.timers.setTime(Date.parse(a.endsAt));
  const saved=await mark();
  assert.equal(saved.state,'followup');
  assert.equal(saved.version,a.version+1);
});

test('a legacy follow-up with a future booking still reserves the provider until its end',async t=>{
  const p=platform(t,{now:'2026-12-01T10:00:00Z'}),a=await scheduled(p),b=await p.appointments.create(stranger,request());
  p.sql.prepare("UPDATE care_appointments SET state='followup',ends_at=? WHERE id=?").run(a.endsAt.replace('.000Z','Z'),a.id);
  const book=startsAt=>p.appointments.update(doctor,{id:b.id,version:b.version,action:'schedule',startsAt});
  await assert.rejects(()=>book(a.startsAt),e=>e.status===409);
  await assert.rejects(()=>book(new Date(Date.parse(a.endsAt)-60000).toISOString()),e=>e.status===409);
  assert.equal((await book(a.endsAt)).state,'scheduled');
});

test('scheduling rejects date rollover before it changes the slot or queues a Calendar update',async t=>{
 const p=platform(t),a=await p.appointments.create(client,request());
 const schedule=startsAt=>p.appointments.update(doctor,{action:'schedule',id:a.id,version:a.version,startsAt});
 const queue=()=>p.sql.prepare('SELECT desired_version,operation FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
 const before=queue();
 for(const date of ['2099-02-29T00:00:00Z','2099-04-31T12:15:00+03:00','2099-02-28T24:00:00Z','2099-03-01T10:00:00','2099-03-01Z']){
  await assert.rejects(()=>schedule(date),/מועד עתידי תקין/,date);
  assert.deepEqual(queue(),before);
 }
 const saved=await schedule('2096-02-29T00:30:00+02:00');
 assert.equal(saved.startsAt,'2096-02-28T22:30:00.000Z');
 assert.equal(saved.version,a.version+1);
});
