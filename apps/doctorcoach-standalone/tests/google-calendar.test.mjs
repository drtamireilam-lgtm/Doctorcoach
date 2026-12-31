import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {platform,doctor,coach,client} from './platform-db.mjs';
import {googleCalendarStore,CALENDAR_SCOPE,CALENDAR_CALLBACK,CALENDAR_ORIGIN,calendarPayload,calendarEventId,calendarSameOrigin,sealCalendar,openCalendar} from '../lib/google-calendar.ts';
const key=randomBytes(32).toString('base64url');
const config={clientId:'test-client.apps.googleusercontent.com',ownerEmail:doctor.email,adminEmails:doctor.email,encryptionKey:key};
function provider(){const events=new Map(),calls=[];let email=doctor.email,fail=false,scope=CALENDAR_SCOPE;const f=async(url,init={})=>{calls.push({url,method:init.method??'GET'});if(url.endsWith('/token'))return Response.json({access_token:'TEST-ACCESS',refresh_token:'TEST-REFRESH',scope});if(url.endsWith('/userinfo'))return Response.json({email,verified_email:true});if(fail)return Response.json({error:'provider failed'}, {status:503});const path=new URL(url).pathname,id=path.split('/').at(-1);
 if(path.endsWith('/events')&&(init.method??'GET')==='GET')return Response.json({kind:'calendar#events',accessRole:'owner'});
 if(init.method==='POST'){const body=JSON.parse(init.body);if(events.has(body.id))return Response.json({}, {status:409});events.set(body.id,{...body,etag:'"test"'});return Response.json({id:body.id});}
 if(init.method==='PATCH'){
  if(!events.has(id))return Response.json({},{status:404});
  events.set(id,{...events.get(id),...JSON.parse(init.body),etag:'"test"'});
  return Response.json({id});
 }
 if(init.method==='DELETE'){events.delete(id);return new Response(null,{status:204});}return events.has(id)?Response.json(events.get(id)):Response.json({}, {status:404});};return {events,calls,f,setEmail:v=>email=v,setFail:v=>fail=v,setScope:v=>scope=v};}
async function linked(p,g=provider()){const s=googleCalendarStore(p.db,config,g.f);await s.credentials(doctor,'TEST-CLIENT-SECRET',0);const b=await s.begin(doctor);await s.finish(doctor,b.state,b.state,'TEST-CODE');return {s,g};}
async function scheduled(p,days=7){const a=await p.appointments.create(client,{id:randomUUID(),clientName:'Calendar Test',serviceId:'medical-video',expectedPrice:30000,preference:'מידע פרטי לא לייצוא'});return p.appointments.update(doctor,{id:a.id,version:a.version,action:'schedule',startsAt:new Date(Date.now()+days*86400000).toISOString(),staffNote:'אבחנה פרטית לא לייצוא'});}
test('owner-only configuration seals credentials and never returns secrets',async t=>{const p=platform(t),{s}=await linked(p);assert.deepEqual(await s.status(coach),{canConfigure:false});await assert.rejects(()=>s.credentials(coach,'TEST-CLIENT-SECRET',0),e=>e.status===403);const raw=p.sql.prepare('SELECT * FROM google_calendar_connection').get();assert.ok(!JSON.stringify(raw).includes('TEST-CLIENT-SECRET'));assert.ok(!JSON.stringify(raw).includes('TEST-REFRESH'));const status=await s.status(doctor);assert.equal(status.connected,true);assert.ok(!JSON.stringify(status).includes('cipher'));await assert.rejects(()=>s.credentials(doctor,'REPLACEMENT-SECRET',0),e=>e.status===409);await s.credentials(doctor,'REPLACEMENT-SECRET',status.revision);assert.equal((await s.status(doctor)).connected,false);});
test('AES purpose binding and same-origin checks reject substitution',async()=>{const sealed=await sealCalendar('private',key,'one');assert.equal(await openCalendar(sealed,key,'one'),'private');await assert.rejects(()=>openCalendar(sealed,key,'two'));await assert.rejects(()=>openCalendar(sealed,key,'three'));assert.throws(()=>calendarSameOrigin(new Request(CALENDAR_ORIGIN,{headers:{Origin:'https://attacker.example'}})),e=>e.status===403);calendarSameOrigin(new Request(CALENDAR_ORIGIN,{headers:{Origin:CALENDAR_ORIGIN}}));});
test('OAuth is PKCE-bound, one-use, owner-bound and verifies Google identity and scope',async t=>{const p=platform(t),g=provider(),s=googleCalendarStore(p.db,config,g.f);await s.credentials(doctor,'TEST-CLIENT-SECRET',0);let b=await s.begin(doctor);const url=new URL(b.url);assert.equal(url.searchParams.get('redirect_uri'),CALENDAR_CALLBACK);assert.equal(url.searchParams.get('access_type'),'offline');assert.equal(url.searchParams.get('code_challenge_method'),'S256');await assert.rejects(()=>s.finish(doctor,b.state,'wrong','CODE'),e=>e.status===403);g.setEmail('someone@example.test');await assert.rejects(()=>s.finish(doctor,b.state,b.state,'CODE'),e=>e.status===403);assert.equal((await s.status(doctor)).connected,false);g.setEmail(doctor.email);b=await s.begin(doctor);g.setScope('https://www.googleapis.com/auth/userinfo.email');await assert.rejects(()=>s.finish(doctor,b.state,b.state,'CODE'),e=>e.status===403);g.setScope(CALENDAR_SCOPE);b=await s.begin(doctor);await s.finish(doctor,b.state,b.state,'CODE');await assert.rejects(()=>s.finish(doctor,b.state,b.state,'CODE'),e=>e.status===403);});
test('approval, reschedule and cancellation maintain one private Google event with Israel times',async t=>{const p=platform(t),{s,g}=await linked(p);let a=await scheduled(p);assert.equal((await s.sync(a.id)).status,'synced');const eventId=await calendarEventId(a.id);assert.equal(g.events.size,1);let e=g.events.get(eventId);assert.equal(e.start.timeZone,'Asia/Jerusalem');assert.equal(e.visibility,'private');assert.ok(!JSON.stringify(e).includes(a.staffNote));assert.ok(!JSON.stringify(e).includes(a.preference));assert.equal(e.attendees,undefined);assert.equal((await s.sync(a.id)).status,'unchanged');a=await p.appointments.update(doctor,{action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+9*86400000).toISOString()});await s.sync(a.id);assert.equal(g.events.size,1);assert.equal(g.events.get(eventId).start.dateTime,a.startsAt);a=await p.appointments.update(client,{action:'requestCancel',id:a.id,version:a.version});assert.equal((await s.sync(a.id)).status,'unchanged');a=await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});assert.equal((await s.sync(a.id)).status,'synced');assert.equal(g.events.size,0);assert.equal((await s.statuses([a.id]))[a.id],'synced');});
test('provider failures stay pending for retry; foreign events are never overwritten',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);g.setFail(true);assert.equal((await s.sync(a.id)).status,'error');assert.equal((await s.statuses([a.id]))[a.id],'error');assert.equal(p.sql.prepare('SELECT state FROM care_appointments WHERE id=?').get(a.id).state,'scheduled');g.setFail(false);const id=await calendarEventId(a.id);g.events.set(id,{id,extendedProperties:{private:{doctorcoachAppointment:'OTHER'}}});assert.equal((await s.sync(a.id)).status,'error');assert.equal(g.events.get(id).extendedProperties.private.doctorcoachAppointment,'OTHER');g.events.delete(id);await s.sync(a.id);assert.equal(g.events.size,1);assert.equal((await s.statuses([a.id]))[a.id],'synced');});
test('a newer appointment edit during a Google write remains queued',async t=>{const p=platform(t),g=provider();let update=null;const f=async(url,init)=>{const r=await g.f(url,init);if(init?.method==='POST'&&url.includes('/events?')&&update){const run=update;update=null;await run();}return r;};const s=googleCalendarStore(p.db,config,f);await s.credentials(doctor,'TEST-CLIENT-SECRET',0);const b=await s.begin(doctor);await s.finish(doctor,b.state,b.state,'CODE');let a=await scheduled(p);update=async()=>{a=await p.appointments.update(doctor,{action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+10*86400000).toISOString()});};await s.sync(a.id);assert.equal((await s.statuses([a.id]))[a.id],'pending');await s.sync(a.id);assert.equal(g.events.size,1);assert.equal([...g.events.values()][0].start.dateTime,a.startsAt);});
test('disconnect and concurrent worker lease stop writes without cancelling appointments',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);p.sql.prepare("UPDATE google_calendar_connection SET lease_id='other',lease_until=?").run(new Date(Date.now()+60000).toISOString());assert.equal((await s.sync(a.id)).status,'pending');await assert.rejects(()=>s.disconnect(doctor),e=>e.status===409);assert.equal(g.events.size,0);p.sql.prepare('UPDATE google_calendar_connection SET lease_id=NULL,lease_until=NULL').run();await s.disconnect(doctor);await s.sync(a.id);assert.equal(g.events.size,0);assert.equal(p.sql.prepare('SELECT state FROM care_appointments WHERE id=?').get(a.id).state,'scheduled');});
test('deleting an appointment retains a cancellation task and cancelled events are idempotent',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);await s.sync(a.id);p.sql.prepare('DELETE FROM care_appointments WHERE id=?').run(a.id);const q=p.sql.prepare('SELECT * FROM google_calendar_sync WHERE appointment_id=?').get(a.id);assert.equal(q.operation,'delete');assert.equal((await s.sync(a.id)).status,'synced');assert.equal(g.events.size,0);assert.equal((await s.sync(a.id)).status,'unchanged');});
test('unconfirmed and Nadav appointments are not exported; generic event titles omit clinical free text',async t=>{const p=platform(t);const id=randomUUID();await p.appointments.create(client,{id,clientName:'Test Name',serviceId:'medical-video',expectedPrice:30000,preference:'Private'});assert.equal(p.sql.prepare('SELECT COUNT(*) n FROM google_calendar_sync').get().n,0);assert.throws(()=>calendarPayload({provider:'nadav'},'id'));const body=calendarPayload({id,provider:'tamir',clientName:'Test\nName',serviceId:'custom',state:'scheduled',startsAt:'2026-12-01T12:00:00Z',endsAt:'2026-12-01T12:30:00Z',title:'PRIVATE DIAGNOSIS',staffNote:'PRIVATE DIAGNOSIS'},'id');assert.ok(!JSON.stringify(body).includes('PRIVATE DIAGNOSIS'));assert.equal(body.summary,'DoctorCoach — ייעוץ רפואי');});

test('LAB OAuth uses LAB redirect and explicit secondary test calendar, never primary',async t=>{
 const p=platform(t),g=provider(),lab='https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev';
 const cfg={...config,origin:lab,calendarId:'synthetic@group.calendar.google.com'};
 const s=googleCalendarStore(p.db,cfg,g.f);await s.credentials(doctor,'TEST-CLIENT-SECRET',0);const b=await s.begin(doctor);
 assert.equal(new URL(b.url).searchParams.get('redirect_uri'),lab+'/api/google-calendar/callback');
 await s.finish(doctor,b.state,b.state,'TEST-CODE');const a=await scheduled(p);await s.sync(a.id);
 assert.ok(g.calls.some(c=>c.url.includes('/calendars/synthetic%40group.calendar.google.com/events')));
 assert.ok(!g.calls.some(c=>c.url.includes('/calendars/primary/')));
 calendarSameOrigin(new Request(lab,{headers:{Origin:lab}}),cfg);
 assert.throws(()=>calendarSameOrigin(new Request(lab,{headers:{Origin:CALENDAR_ORIGIN}}),cfg),e=>e.status===403);
 await assert.rejects(()=>googleCalendarStore(p.db,{...config,origin:lab},g.f).credentials(doctor,'TEST-CLIENT-SECRET',0));
});
test('missing calendar configuration reports disabled without losing the appointment or making network calls',async t=>{
 const p=platform(t),a=await scheduled(p);let calls=0;const s=googleCalendarStore(p.db,{},async()=>{calls++;throw new Error('must not call');});
 assert.equal((await s.sync(a.id)).status,'disabled');assert.equal(calls,0);assert.equal((await p.appointments.list(client))[0].state,'scheduled');
});

test('calendar sync never labels a past appointment delivered without a Google event',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);p.sql.prepare("UPDATE care_appointments SET starts_at='2020-01-01T10:00:00.000Z',ends_at='2020-01-01T10:30:00.000Z' WHERE id=?").run(a.id);const result=await s.sync(a.id);assert.equal(result.status,'synced');assert.equal(g.events.size,1);assert.equal(p.sql.prepare('SELECT event_id FROM google_calendar_sync WHERE appointment_id=?').get(a.id).event_id,await calendarEventId(a.id));});
test('calendar delivery requires matching Google acknowledgement and persisted readback',async t=>{for(const mode of ['wrong-id','missing-readback']){const p=platform(t),g=provider(),f=async(url,init)=>{const r=await g.f(url,init);if(init?.method==='POST'&&url.includes('/events?')){if(mode==='wrong-id')return Response.json({id:'foreign'});g.events.clear();}return r;};const {s}=await linked(p,{...g,f}),a=await scheduled(p);assert.equal((await s.sync(a.id)).status,'error');assert.equal((await s.statuses([a.id]))[a.id],'error');assert.equal(p.sql.prepare('SELECT synced_version FROM google_calendar_sync WHERE appointment_id=?').get(a.id).synced_version,0);}});
test('calendar stable ID recovers Google success followed by local acknowledgement failure',async t=>{const p=platform(t),g=provider();let fail=true;const raced={...p.db,prepare(query){const st=p.db.prepare(query);if(query.includes('SET synced_version=MAX'))return {bind(...args){const b=st.bind(...args);return {...b,async run(){if(fail){fail=false;throw new Error('synthetic local write failure');}return b.run();}};}};return st;}};const {s}=await linked({...p,db:raced},g),a=await scheduled(p);assert.equal((await s.sync(a.id)).status,'error');assert.equal(g.events.size,1);assert.equal((await s.sync(a.id)).status,'synced');assert.equal(g.events.size,1);assert.equal(g.calls.filter(x=>x.method==='POST'&&x.url.includes('/events?')).length,1);});
test('calendar refreshes a rejected access token once without duplicating the event',async t=>{const p=platform(t),g=provider();let reject=true,refreshes=0;const f=async(url,init)=>{if(url.endsWith('/token'))refreshes++;if(url.includes('/events/')&&reject){reject=false;return Response.json({error:{message:'DO NOT EXPOSE TOKEN'}},{status:401});}return g.f(url,init);};const {s}=await linked(p,{...g,f}),a=await scheduled(p),before=refreshes;assert.equal((await s.sync(a.id)).status,'synced');assert.equal(refreshes-before,2);assert.equal(g.events.size,1);});
test('calendar failures retain safe codes and attempt timestamps with no provider secrets',async t=>{for(const code of [401,403,404,429,500]){const p=platform(t),g=provider(),f=async(url,init)=>url.includes('/events')?Response.json({error:{message:'SYNTHETIC-SECRET'}},{status:code}):g.f(url,init);const {s}=await linked(p,{...g,f}),a=await scheduled(p);assert.equal((await s.sync(a.id)).status,'error');const row=p.sql.prepare('SELECT * FROM google_calendar_sync WHERE appointment_id=?').get(a.id);assert.ok(row.last_attempt_at);assert.ok(row.last_error_code);assert.ok(!row.last_error.includes('SYNTHETIC-SECRET'));assert.equal(row.synced_version,0);}});
test('calendar rechecks administrative authorization immediately before a Google mutation',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);let checks=0;assert.equal((await s.sync(a.id,async()=>{if(++checks>1)throw new Error('synthetic revoked permission');})).status,'error');assert.equal(g.events.size,0);assert.ok(checks>=2);});
test('calendar approval title is fixed and omits patient name and custom clinical titles',()=>{const p=calendarPayload({id:'synthetic',provider:'tamir',clientName:'Synthetic Patient',serviceId:'medical-video',state:'scheduled',startsAt:'2090-01-01T10:00:00Z',endsAt:'2090-01-01T10:30:00Z'},'synthetic');assert.equal(p.summary,'DoctorCoach — ייעוץ רפואי');assert.ok(!JSON.stringify(p).includes('Synthetic Patient'));});

test('UID secretary schedules and retries administratively without clinical or OAuth access; revoke is immediate',async t=>{const p=platform(t);for(const file of ['0001_identity.sql','0002_user_management.sql','0003_trainee_guidance.sql'])p.sql.exec(await (await import('node:fs/promises')).readFile(new URL('../standalone/migrations/'+file,import.meta.url),'utf8'));p.sql.exec("INSERT INTO dc_identity_principals VALUES('secretary','active','synthetic','secretary',0);INSERT INTO dc_identity_aliases VALUES('synthetic','secretary','secretary',0);INSERT INTO dc_identity_details VALUES('secretary','doctor@example.test','Synthetic secretary',0);UPDATE dc_managed_users SET approval='approved',role='physician' WHERE user_id='secretary';INSERT INTO dc_management_grants VALUES('secretary','secretary','owner',0)");const secretary={userId:'secretary',email:doctor.email,administration:'secretary'},a=await scheduled(p);const target=await p.appointments.calendarTarget(secretary,a.id);assert.equal(target.preference,'');assert.equal(target.staffNote,'');await p.appointments.update(secretary,{action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+12*86400000).toISOString(),staffNote:'MUST NOT WRITE'});const updated=await p.appointments.calendarTarget(secretary,a.id);assert.notEqual(p.sql.prepare('SELECT staff_note FROM care_appointments WHERE id=?').get(a.id).staff_note,'MUST NOT WRITE');await assert.rejects(()=>p.appointments.update(secretary,{action:'followup',id:a.id,version:updated.version}),e=>e.status===403);await assert.rejects(()=>googleCalendarStore(p.db,config).begin(secretary),e=>e.status===403);p.sql.prepare("DELETE FROM dc_management_grants WHERE user_id='secretary'").run();await assert.rejects(()=>p.appointments.calendarTarget(secretary,a.id),e=>e.status===403);await assert.rejects(()=>p.appointments.calendarTarget(coach,a.id),e=>e.status===403);await assert.rejects(()=>p.appointments.calendarTarget(client,a.id),e=>e.status===403);});
test('legacy acknowledgement without a verified receipt stays pending until Google readback',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);p.sql.prepare('UPDATE google_calendar_sync SET event_id=?,synced_version=desired_version,last_synced_at=NULL WHERE appointment_id=?').run(await calendarEventId(a.id),a.id);assert.equal((await s.statuses([a.id]))[a.id],'pending');assert.ok((await s.pendingIds()).includes(a.id));assert.equal((await s.sync(a.id)).status,'synced');assert.equal(g.events.size,1);assert.ok(p.sql.prepare('SELECT last_synced_at FROM google_calendar_sync WHERE appointment_id=?').get(a.id).last_synced_at);});
test('explicit retry verifies and repairs a previously acknowledged event without changing booking version',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);await s.sync(a.id);const id=await calendarEventId(a.id);g.events.get(id).start.dateTime='2000-01-01T10:00:00Z';assert.equal((await s.sync(a.id,undefined,true)).status,'synced');assert.equal(g.events.get(id).start.dateTime,a.startsAt);g.events.delete(id);assert.equal((await s.sync(a.id,undefined,true)).status,'synced');assert.equal(g.events.size,1);assert.equal(p.sql.prepare('SELECT version FROM care_appointments WHERE id=?').get(a.id).version,a.version);});
test('no-show preserves pending event synchronization and cancellation tombstones are verified',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);p.sql.prepare("UPDATE care_appointments SET state='no_show' WHERE id=?").run(a.id);assert.equal((await s.sync(a.id)).status,'synced');p.sql.prepare("UPDATE care_appointments SET state='cancelled',version=version+1 WHERE id=?").run(a.id);const id=await calendarEventId(a.id);const deleted={...g.events.get(id),status:'cancelled'};g.f;const base=g.f;const wrapped=async(url,init)=>{const r=await base(url,init);if(init?.method==='DELETE')g.events.set(id,deleted);return r;};const another=googleCalendarStore(p.db,config,wrapped);assert.equal((await another.sync(a.id)).status,'synced');assert.equal(g.events.get(id).status,'cancelled');});
test('permission revoked during a rejected write prevents the token-refresh mutation retry',async t=>{const p=platform(t),g=provider();let allowed=true;const f=async(url,init)=>{if(init?.method==='POST'&&url.includes('/events?')){allowed=false;return Response.json({}, {status:401});}return g.f(url,init);};const {s}=await linked(p,{...g,f}),a=await scheduled(p);assert.equal((await s.sync(a.id,async()=>{if(!allowed)throw new Error('revoked');})).status,'error');assert.equal(g.events.size,0);});
test('Israel wall times and existing consultation durations remain exact across summer and winter',async t=>{const {israelAppointmentTime}=await import('../lib/appointments.ts');assert.equal(israelAppointmentTime('2026-10-18T18:00'),'2026-10-18T15:00:00.000Z');assert.equal(israelAppointmentTime('2026-10-23T18:00'),'2026-10-23T15:00:00.000Z');assert.equal(israelAppointmentTime('2026-10-27T18:00'),'2026-10-27T16:00:00.000Z');const p=platform(t);for(const [serviceId,price,duration,days] of [['medical-clinic',50000,60,30],['medical-video',30000,30,31],['medical-followup',20000,25,32]]){const a=await p.appointments.create(client,{id:randomUUID(),clientName:'Synthetic',serviceId,expectedPrice:price,preference:'Synthetic time'});const next=await p.appointments.update(doctor,{action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+days*86400000).toISOString()});assert.equal((Date.parse(next.endsAt)-Date.parse(next.startsAt))/60000,duration);}});
test('already cancelled Google tombstone without private fields is a verified deletion',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);await s.sync(a.id);await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});const id=await calendarEventId(a.id);g.events.set(id,{id,status:'cancelled'});assert.equal((await s.sync(a.id)).status,'synced');});
test('200 response with wrong persisted time is never counted delivered and can retry',async t=>{const p=platform(t),g=provider();let wrong=true;const f=async(url,init)=>{const r=await g.f(url,init);if(!init?.method&&url.includes('/events/')&&wrong&&g.events.size){const event=await r.json();return Response.json({...event,start:{...event.start,dateTime:'2000-01-01T10:00:00Z'}});}return r;};const {s}=await linked(p,{...g,f}),a=await scheduled(p);assert.equal((await s.sync(a.id)).status,'error');wrong=false;assert.equal((await s.sync(a.id)).status,'synced');assert.equal(g.events.size,1);});
test('failed explicit verification wins over an older valid receipt and can recover',async t=>{const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);await s.sync(a.id);g.setFail(true);assert.equal((await s.sync(a.id,undefined,true)).status,'error');assert.equal((await s.statuses([a.id]))[a.id],'error');assert.ok((await s.pendingIds()).includes(a.id));g.setFail(false);assert.equal((await s.sync(a.id,undefined,true)).status,'synced');assert.equal((await s.statuses([a.id]))[a.id],'synced');const broken=googleCalendarStore(p.db,{...config,clientId:undefined},g.f);assert.equal((await broken.sync(a.id,undefined,true)).status,'disabled');assert.equal((await broken.statuses([a.id]))[a.id],'disabled');});
test('cancellation uses ETag and refuses deletion if Google changed after ownership read',async t=>{const p=platform(t),g=provider();let enforce=false,sent=null;const f=async(url,init)=>{if(enforce&&init?.method==='DELETE'){sent=init.headers['If-Match'];return Response.json({}, {status:412});}return g.f(url,init);};const {s}=await linked(p,{...g,f}),a=await scheduled(p);await s.sync(a.id);await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});enforce=true;assert.equal((await s.sync(a.id)).status,'error');assert.equal(sent,'"test"');assert.equal(g.events.size,1);assert.equal(p.sql.prepare('SELECT state FROM care_appointments WHERE id=?').get(a.id).state,'cancelled');});
test('global retry rotates past persistent failures so later appointments are not starved',async t=>{const p=platform(t),{s,g}=await linked(p);for(let days=7;days<11;days++)await scheduled(p,days);g.setFail(true);const batch=await s.pendingIds();assert.equal(batch.length,3);for(const id of batch)await s.sync(id);const next=await s.pendingIds();assert.ok(next.some(id=>!batch.includes(id)));});
test('failed or disabled Calendar result is an error notice rather than a success banner',async()=>{const {calendarMutationFeedback}=await import('../lib/appointments.ts');for(const status of ['error','disabled']){const notice=calendarMutationFeedback({appointment:{provider:'tamir'},calendarSync:{status}},'schedule');assert.equal(typeof notice,'object');assert.match(notice.error,/נכשל/);}assert.equal(typeof calendarMutationFeedback({appointment:{provider:'tamir'},calendarSync:{status:'synced'}},'schedule'),'string');});

test('LAB OAuth can connect while all legacy appointments remain disabled; only one designated synthetic appointment may sync',async t=>{
 const p=platform(t),g=provider();const old=await scheduled(p,7),synthetic=await scheduled(p,8);
 const lab={...config,origin:'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev',calendarId:'synthetic@group.calendar.google.com',labTestOnly:true};
 const closed=googleCalendarStore(p.db,lab,g.f);await closed.credentials(doctor,'TEST-CLIENT-SECRET',0);const b=await closed.begin(doctor);await closed.finish(doctor,b.state,b.state,'TEST-CODE');
 const before=g.calls.length;assert.equal((await closed.status(doctor)).pending,0);assert.deepEqual(await closed.pendingIds(),[]);assert.equal((await closed.sync(old.id)).status,'disabled');assert.equal((await closed.sync(synthetic.id)).status,'disabled');assert.equal(g.calls.length,before);
 const scoped=googleCalendarStore(p.db,{...lab,labAppointmentId:synthetic.id},g.f);assert.deepEqual(await scoped.pendingIds(),[synthetic.id]);assert.equal((await scoped.status(doctor)).pending,1);assert.equal((await scoped.statuses([old.id,synthetic.id]))[old.id],'disabled');assert.equal((await scoped.sync(old.id,undefined,true)).status,'disabled');assert.equal(g.calls.length,before);
 assert.equal((await scoped.sync(synthetic.id)).status,'synced');assert.equal(g.events.size,1);assert.equal(g.events.has(await calendarEventId(old.id)),false);assert.equal(g.events.has(await calendarEventId(synthetic.id)),true);
 assert.deepEqual(await scoped.pendingIds(),[]);assert.equal(p.sql.prepare('SELECT last_attempt_at FROM google_calendar_sync WHERE appointment_id=?').get(old.id).last_attempt_at,null);
});

for(const scenario of ['cancel before create','reschedule before update','cancel during token refresh','cancel after create','cancel during failed create']){
 test('calendar ignores superseded work: '+scenario,async t=>{
  const p=platform(t),g=provider(),mutations=[];
  let change=null,refreshPending=false;
  async function changeOnce(){
   const edit=change;
   change=null;
   await edit();
  }
  const f=async(url,init={})=>{
   const event=new URL(url).pathname.includes('/events');
   const method=init.method??'GET';
   if(event&&method!=='GET')mutations.push(method);
   if(change&&scenario==='cancel during token refresh'){
    if(event&&method==='POST'&&!refreshPending){
     refreshPending=true;
     return Response.json({},{status:401});
    }
    if(refreshPending&&url.endsWith('/token'))await changeOnce();
   }
   if(change&&event&&scenario==='cancel during failed create'&&method==='POST'){
    await changeOnce();
    return Response.json({},{status:503});
   }
   const response=await g.f(url,init);
   if(change&&event&&(
    (method==='GET'&&scenario.includes('before'))||
    (method==='POST'&&scenario==='cancel after create')
   ))await changeOnce();
   return response;
  };
  const {s}=await linked(p,{...g,f});
  let a=await scheduled(p);
  const eventId=await calendarEventId(a.id);
  const move=async days=>{
   a=await p.appointments.update(doctor,{action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+days*86400000).toISOString()});
  };
  const reschedule=scenario==='reschedule before update';
  if(reschedule){
   assert.equal((await s.sync(a.id)).status,'synced');
   await move(9);
   mutations.length=0;
  }
  const receipt=()=>p.sql.prepare('SELECT synced_version,last_synced_at,event_id FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
  const previous=receipt();
  change=reschedule?()=>move(11):async()=>{a=await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});};
  assert.equal((await s.sync(a.id)).status,'pending');
  assert.equal(change,null);
  assert.deepEqual(mutations,scenario.includes('before')?[]:['POST']);
  assert.deepEqual(receipt(),previous);
  assert.equal((await s.statuses([a.id]))[a.id],'pending');
  assert.ok((await s.pendingIds()).includes(a.id));
  assert.equal(p.sql.prepare('SELECT lease_id FROM google_calendar_connection').get().lease_id,null);
  assert.equal((await s.status(doctor)).error,'');
  mutations.length=0;
  assert.equal((await s.sync(a.id)).status,'synced');
  assert.deepEqual(mutations,reschedule?['PATCH']:scenario==='cancel after create'?['DELETE']:[]);
  assert.equal(receipt().synced_version,a.version);
  assert.equal(g.events.size,reschedule?1:0);
  if(reschedule)assert.equal(g.events.get(eventId).start.dateTime,a.startsAt);
  assert.equal((await s.sync(a.id)).status,'unchanged');
 });
}

for(const fault of ['missing id','different id','foreign marker','different lookup id','foreign lookup marker','foreign provider only']){
 test('Calendar cancellation rejects '+fault+' and retries only the intended event',async t=>{
  const p=platform(t),g=provider(),{s}=await linked(p,g),a=await scheduled(p);
  assert.equal((await s.sync(a.id)).status,'synced');
  const id=await calendarEventId(a.id);
  const receipt=()=>p.sql.prepare('SELECT synced_version,last_synced_at,event_id FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
  const previous=receipt();
  const cancelled=await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});
  let reads=0;
  const inject=async(url,init)=>{
   const response=await g.f(url,init);
   if(!url.includes('/events/')||(init.method??'GET')!=='GET')return response;
   reads++;
   if(fault==='different lookup id'&&reads===1)return Response.json({...g.events.get(id),id:'unrelated'});
   if(fault==='foreign lookup marker'||(fault==='foreign marker'&&reads===2))
    return Response.json({status:'cancelled',id,extendedProperties:{private:{doctorcoachAppointment:'other'}}});
   if(reads===2&&fault==='foreign provider only')return Response.json({status:'cancelled',id,extendedProperties:{private:{doctorcoachProvider:'other-provider'}}});
   if(reads===2&&fault==='missing id')return Response.json({status:'cancelled'});
   if(reads===2&&fault==='different id')return Response.json({id:'other',status:'cancelled'});
   return response;
  };
  const broken=googleCalendarStore(p.db,config,inject);
  assert.equal((await broken.sync(a.id)).status,'error');
  assert.equal((await s.statuses([a.id]))[a.id],'error');
  assert.deepEqual(receipt(),previous);
  assert.ok((await s.pendingIds()).includes(a.id));
  const deletes=()=>g.calls.filter(c=>c.method==='DELETE').length;
  assert.equal(deletes(),fault.includes('lookup')?0:1);
  assert.equal((await s.sync(a.id,undefined,true)).status,'synced');
  assert.equal(receipt().synced_version,cancelled.version);
  assert.equal(deletes(),1);
  assert.equal(g.events.size,0);
 });
}
test('Calendar cancellation feedback keeps the local cancellation distinct from provider confirmation on retry',async()=>{
 const {calendarMutationFeedback}=await import('../lib/appointments.ts');
 const feedback=(action,status,state='cancelled')=>calendarMutationFeedback({appointment:{provider:'tamir',state},calendarSync:{status}},action);
 for(const action of ['cancel','retryCalendar']){
  assert.match(feedback(action,'synced'),/בוטל והביטול אומת/);
  assert.match(feedback(action,'pending'),/בוטל.*ממתין/);
  for(const status of ['error','disabled'])assert.match(feedback(action,status).error,/בוטל.*לא אומת/);
 }
 assert.match(feedback('retryCalendar','synced','cancel_requested'),/נשמר וסונכרן/);
});

for(const [field,value] of [['visibility','public'],['visibility','default'],['visibility',undefined],['status','tentative'],['status',undefined],
 ['transparency','transparent'],['transparency',null],['endTimeUnspecified',true],['endTimeUnspecified','false']]){
 test('Calendar refuses an unverified event with '+field+'='+value+' and retries without duplication',async t=>{
  const p=platform(t),g=provider();
  let fault=true;
  const f=async(url,init)=>{
   const response=await g.f(url,init);
   if(!url.includes('/events'))return response;
   if(fault&&init.method==='POST'){
    const event=g.events.get(JSON.parse(init.body).id);
    event[field]=value;
   }
   if((init.method??'GET')!=='GET'||!response.ok)return response;
   const event=await response.json();
   const fields=new URL(url).searchParams.get('fields').split(',');
   return Response.json(Object.fromEntries(fields.map(key=>[key,event[key]])));
  };
  const {s}=await linked(p,{...g,f}),a=await scheduled(p),id=await calendarEventId(a.id);
  const receipt=()=>p.sql.prepare('SELECT synced_version,last_synced_at,last_error_code FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
  const previous=receipt();
  assert.equal((await s.sync(a.id)).status,'error');
  assert.equal((await s.statuses([a.id]))[a.id],'error');
  assert.deepEqual({...receipt()},{...previous,last_error_code:'unverified'});
  assert.ok((await s.pendingIds()).includes(a.id));
  assert.equal(p.sql.prepare('SELECT state FROM care_appointments WHERE id=?').get(a.id).state,'scheduled');
  // The provider reports endTimeUnspecified. A PATCH with an explicit
  // end is insufficient evidence while the provider still reports an open end.
  if(field==='endTimeUnspecified'){
   assert.equal((await s.sync(a.id,undefined,true)).status,'error');
   assert.equal(receipt().synced_version,previous.synced_version);
   g.events.get(id).endTimeUnspecified=false;
  }
  fault=false;
  assert.equal((await s.sync(a.id,undefined,true)).status,'synced');
  assert.equal(receipt().synced_version,a.version);
  assert.equal(g.events.size,1);
  assert.equal(g.events.get(id).visibility,'private');
  assert.equal(g.events.get(id).status,'confirmed');
  assert.deepEqual(g.calls.filter(c=>c.url.includes('/events')&&c.method!=='GET').map(c=>c.method),
   field==='endTimeUnspecified'?['POST','PATCH','PATCH']:['POST','PATCH']);
 });
}

for(const action of ['schedule','cancel']){
 test('Calendar '+action+' waits for a single strong event version before writing',async t=>{
  const p=platform(t),g=provider(),writes=[];
  const f=async(url,init={})=>{
   if(url.includes('/events')&&init.method){
    writes.push([init.method,init.headers['If-Match']]);
   }
   return g.f(url,init);
  };
  const {s}=await linked(p,{...g,f}),a=await scheduled(p),id=await calendarEventId(a.id);
  assert.equal((await s.sync(a.id)).status,'synced');
  assert.deepEqual(writes.splice(0),[['POST',undefined]]);
  const edited=await p.appointments.update(doctor,{id:a.id,version:a.version,action,
   ...(action==='schedule'?{startsAt:new Date(Date.now()+10*86400000).toISOString()}:{})});
  const receipt=()=>p.sql.prepare('SELECT synced_version,last_synced_at,event_id FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
  const previous=receipt();
  for(const tag of [undefined,null,12,'','*','W/"old"','"old", "new"','"broken','"bad\nvalue"']){
   g.events.get(id).etag=tag;
   const result=await s.sync(a.id);
   assert.deepEqual(writes,[],String(tag));
   assert.equal(result.status,'error');
   const details=(await s.details([a.id]))[a.id];
   assert.equal(details.errorCode,'unverified');
   assert.match(details.error,/גרסת האירוע/);
   assert.equal((await s.statuses([a.id]))[a.id],'error');
   assert.ok((await s.pendingIds()).includes(a.id));
   assert.deepEqual(receipt(),previous);
   assert.equal(g.events.get(id).start.dateTime,a.startsAt);
   assert.equal(p.sql.prepare('SELECT state FROM care_appointments WHERE id=?').get(a.id).state,edited.state);
  }
  g.events.get(id).etag='"fresh"';
  assert.equal((await s.sync(a.id)).status,'synced');
  assert.deepEqual(writes,[[action==='cancel'?'DELETE':'PATCH','"fresh"']]);
  assert.equal(receipt().synced_version,edited.version);
  assert.equal(g.events.size,action==='cancel'?0:1);
  if(action==='schedule')assert.equal(g.events.get(id).start.dateTime,edited.startsAt);
  assert.equal((await s.sync(a.id)).status,'unchanged');
 });
 test('Calendar '+action+' keeps a concurrent provider edit when the version changes during sync',async t=>{
  const p=platform(t),g=provider(),{s}=await linked(p,g),a=await scheduled(p);
  assert.equal((await s.sync(a.id)).status,'synced');
  const id=await calendarEventId(a.id),event=g.events.get(id);
  await p.appointments.update(doctor,{id:a.id,version:a.version,action,
   ...(action==='schedule'?{startsAt:new Date(Date.now()+10*86400000).toISOString()}:{})});
  const attempts=[];
  const concurrent=googleCalendarStore(p.db,config,async(url,init)=>{
   if(url.includes('/events/')&&init.method){
    attempts.push(init.headers['If-Match']);
    event.etag='"changed"';
    event.extendedProperties.private.doctorcoachAppointment='other';
    if(init.headers['If-Match']==='"test"')return Response.json({message:'SYNTHETIC-SECRET'},{status:412});
   }
   return g.f(url,init);
  });
  assert.equal((await concurrent.sync(a.id)).status,'error');
  const details=(await s.details([a.id]))[a.id];
  assert.equal(details.errorCode,'conflict');
  assert.match(details.error,/האירוע השתנה/);
  assert.doesNotMatch(details.error,/SYNTHETIC-SECRET/);
  assert.ok((await s.pendingIds()).includes(a.id));
  assert.equal((await concurrent.sync(a.id)).status,'error');
  assert.deepEqual(attempts,['"test"']);
  assert.equal(g.events.get(id),event);
  assert.equal(event.extendedProperties.private.doctorcoachAppointment,'other');
 });
}

test('Calendar requires explicit, valid instants at both ends before acknowledging the same event',async t=>{
 const p=platform(t),g=provider();
 let field='start',dateTime;
 const f=async(url,init={})=>{
  const response=await g.f(url,init);
  if(!url.includes('/events/')||!response.ok||(init.method??'GET')!=='GET')return response;
  const event=await response.json();
  event[field].dateTime=dateTime;
  return Response.json(event);
 };
 const {s}=await linked(p,{...g,f}),a=await scheduled(p);
 const moved=await p.appointments.update(doctor,{id:a.id,version:a.version,action:'schedule',startsAt:'2099-03-01T00:00:00Z'});
 const receipt=()=>p.sql.prepare('SELECT synced_version,last_synced_at FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
 const before=receipt();
 for([field,dateTime] of [
  ['start','2099-02-29T00:00:00Z'],['start','2099-03-01'],['start','2099-03-01T00:00:00'],
  ['end',moved.endsAt.replace('2099-03-01','2099-02-29')],['end',moved.endsAt.slice(0,-1)],
 ]){
  assert.equal((await s.sync(a.id)).status,'error',dateTime);
  assert.equal((await s.details([a.id]))[a.id].errorCode,'unverified');
  assert.deepEqual(receipt(),before);
  assert.ok((await s.pendingIds()).includes(a.id));
 }
 field='start';
 dateTime='2099-03-01T02:00:00+02:00';
 assert.equal((await s.sync(a.id)).status,'synced');
 assert.equal(receipt().synced_version,moved.version);
 assert.equal(g.events.size,1);
 assert.equal(g.calls.filter(c=>c.url.includes('/events')&&c.method==='POST').length,1);
});

// Simulate a partial response. The app only needs to know whether anyone
// is on the guest list, without requesting addresses or contact details.
function selectedEvent(event,fields){
 const selected={};
 for(const key of fields){
  if(key==='attendees(responseStatus)'){
   selected.attendees=Array.isArray(event.attendees)
    ?event.attendees.map(({responseStatus})=>({responseStatus})):event.attendees;
  }else{
   assert.ok(!key.startsWith('attendees')||key==='attendeesOmitted',key);
   selected[key]=event[key];
  }
 }
 return Response.json(selected);
}

for(const action of ['schedule','cancel']){
 for(const phase of ['lookup','readback'])for(const kind of ['a recurring event','an event with guests or incomplete attendance','a mismatched provider']){
  test('Calendar '+action+' rejects '+kind+' at '+phase+' and retries only a single visit',async t=>{
   const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
   let afterWrite;
   const f=async(url,init={})=>{
    const response=await g.f(url,init);
    if(!url.includes('/events/')||!response.ok)return response;
    if(init.method==='PATCH'||init.method==='DELETE'){
     if(afterWrite){
      const event=g.events.get(id)??{id,status:'cancelled'};
      g.events.set(id,{...event,...afterWrite});
     }
     return response;
    }
    const event=await response.json();
    const fields=new URL(url).searchParams.get('fields').split(',');
    return selectedEvent(event,fields);
   };
   const {s}=await linked(p,{...g,f});
   assert.equal((await s.sync(a.id)).status,'synced');
   const original=g.events.get(id);
   const receipt=()=>p.sql.prepare('SELECT synced_version,last_synced_at,event_id FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
   const before=receipt();
   const edit=await p.appointments.update(doctor,{id:a.id,version:a.version,action,
    ...(action==='schedule'?{startsAt:new Date(Date.now()+10*86400000).toISOString()}:{})});
   const writes=()=>g.calls.filter(c=>c.url.includes('/events')&&c.method!=='GET').length;
   // Even with the correct appointment ID, an event attributed to another
   // provider must not be changed or accepted as a successful sync.
   const providers=['other-provider',null];
   if(phase==='lookup'||action==='schedule')providers.push(undefined);
   const changes=kind==='a mismatched provider'
    ?providers.map(doctorcoachProvider=>({extendedProperties:{private:{doctorcoachAppointment:a.id,doctorcoachProvider}}}))
    :kind==='a recurring event'
    ?[{recurrence:['RRULE:FREQ=WEEKLY;COUNT=4']},{recurringEventId:'test-series'},{originalStartTime:original.start}]
    :[{attendees:[{email:'guest@example.test',responseStatus:'accepted'}]},{attendeesOmitted:true},{attendees:[],attendeesOmitted:true},{attendeesOmitted:'false'},{attendees:null},{attendees:{}}];
   for(const marker of changes){
    g.events.set(id,phase==='lookup'?{...original,...marker}:original);
    afterWrite=phase==='readback'?marker:undefined;
    const count=writes();
    assert.equal((await s.sync(a.id)).status,'error');
    const details=(await s.details([a.id]))[a.id];
    assert.equal(details.errorCode,phase==='lookup'?'conflict':'unverified');
    if(kind==='a mismatched provider')assert.doesNotMatch(JSON.stringify(details),/other-provider/);
    if(marker.attendees!==undefined||marker.attendeesOmitted!==undefined)assert.match(details.error,/אורחים/);
    assert.equal(writes(),count+(phase==='lookup'?0:1));
    const remote=g.events.get(id);
    assert.equal((await s.sync(a.id)).status,'error');
    assert.equal(writes(),count+(phase==='lookup'?0:1));
    assert.equal(g.events.get(id),remote);
    assert.deepEqual(receipt(),before);
    assert.ok((await s.pendingIds()).includes(a.id));
   }
   afterWrite=undefined;
   g.events.set(id,{...original,recurrence:[],attendees:[],attendeesOmitted:false});
   assert.equal((await s.sync(a.id)).status,'synced');
   assert.equal(receipt().synced_version,edit.version);
   assert.equal(g.events.size,action==='schedule'?1:0);
   if(action==='schedule')assert.equal(g.events.get(id).start.dateTime,edit.startsAt);
   assert.equal((await s.sync(a.id)).status,'unchanged');
  });
 }
}

test('Calendar creation with an unexpected guest stays pending without a second insert',async t=>{
 const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
 const f=async(url,init={})=>{
  const response=await g.f(url,init);
  if(!url.includes('/events')||!response.ok)return response;
  if(init.method==='POST')g.events.get(id).attendees=[{email:'guest@example.test',responseStatus:'needsAction'}];
  if(!init.method||init.method==='GET')return selectedEvent(await response.json(),new URL(url).searchParams.get('fields').split(','));
  return response;
 };
 const {s}=await linked(p,{...g,f});
 assert.equal((await s.sync(a.id)).status,'error');
 assert.equal((await s.details([a.id]))[a.id].errorCode,'unverified');
 assert.ok((await s.pendingIds()).includes(a.id));
 assert.equal((await s.sync(a.id)).status,'error');
 assert.doesNotMatch(JSON.stringify(await s.details([a.id])),/guest@example/);
 const writes=()=>g.calls.filter(c=>c.url.includes('/events')&&c.method!=='GET').map(c=>c.method);
 assert.deepEqual(writes(),['POST']);
 delete g.events.get(id).attendees;
 assert.equal((await s.sync(a.id)).status,'synced');
 assert.deepEqual(writes(),['POST','PATCH']);
 assert.equal(g.events.size,1);
});

test('Calendar rescheduling requires the entire time slot to be busy and accepts omitted defaults',async t=>{
 const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
 let change={endTimeUnspecified:false};
 const f=async(url,init={})=>{
  const response=await g.f(url,init);
  if(!response.ok||!url.includes('/events'))return response;
  if(init.method==='POST'||init.method==='PATCH'){
   Object.assign(g.events.get(id),change);
   return response;
  }
  return selectedEvent(await response.json(),new URL(url).searchParams.get('fields').split(','));
 };
 const {s}=await linked(p,{...g,f});
 assert.equal((await s.sync(a.id)).status,'synced');
 const receipt=()=>p.sql.prepare('SELECT synced_version,last_synced_at,event_id FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
 const before=receipt();
 const moved=await p.appointments.update(doctor,{id:a.id,version:a.version,action:'schedule',startsAt:new Date(Date.now()+10*86400000).toISOString()});
 for(change of [{transparency:'transparent'},{endTimeUnspecified:true}]){
  assert.equal((await s.sync(a.id)).status,'error');
  assert.equal(g.events.get(id).end.dateTime,moved.endsAt);
  assert.equal((await s.details([a.id]))[a.id].errorCode,'unverified');
  assert.deepEqual(receipt(),before);
  assert.ok((await s.pendingIds()).includes(a.id));
 }
 change={transparency:undefined,endTimeUnspecified:undefined};
 assert.equal((await s.sync(a.id)).status,'synced');
 assert.equal(receipt().synced_version,moved.version);
 assert.equal(receipt().event_id,id);
 assert.equal(g.events.size,1);
 assert.equal((await s.sync(a.id)).status,'unchanged');
 assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.includes('/events?')).length,1);
});

for(const newer of ['error','synced','pending']){
 test('expired Calendar readback cannot replace '+newer+' status for the same booking version',async t=>{
  const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
  const retry=googleCalendarStore(p.db,config,g.f);
  let replacement,snapshot;
  const f=async(url,init={})=>{
   const response=await g.f(url,init);
   if(!url.includes('/events/')||!new URL(url).searchParams.get('fields')?.includes('visibility'))return response;
   // Pause after the first write and read. Let another worker claim the
   // same appointment without changing the local booking version.
   p.sql.prepare("UPDATE google_calendar_connection SET lease_until='2000-01-01T00:00:00.000Z'").run();
   if(newer==='error')g.events.get(id).attendees=[{responseStatus:'accepted'}];
   if(newer!=='pending')replacement=await retry.sync(a.id);
   snapshot=await retry.details([a.id]);
   return newer==='synced'?Response.json({}, {status:503}):response;
  };
  const {s}=await linked(p,{...g,f});
  const late=await s.sync(a.id);
  if(newer!=='pending')assert.equal(replacement.status,newer);
  assert.equal((await s.statuses([a.id]))[a.id],newer);
  assert.deepEqual(await s.details([a.id]),snapshot);
  assert.equal(late.status,'pending');
  assert.equal((await s.pendingIds()).includes(a.id),newer!=='synced');
  if(newer==='error'){
   assert.equal(snapshot[a.id].errorCode,'conflict');
   delete g.events.get(id).attendees;
  }
  assert.equal((await retry.sync(a.id)).status,newer==='synced'?'unchanged':'synced');
  assert.equal(g.events.size,1);
  assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.includes('/events?')).length,1);
 });
}

test('expired Calendar authorization cannot clear a newer retry error at the start of an attempt',async t=>{
 const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);
 let replacement,snapshot;
 const late=await s.sync(a.id,async()=>{
  if(replacement)return;
  p.sql.prepare("UPDATE google_calendar_connection SET lease_until='2000-01-01T00:00:00.000Z'").run();
  g.setFail(true);
  replacement=await s.sync(a.id);
  g.setFail(false);
  snapshot=await s.details([a.id]);
 });
 assert.equal(replacement.status,'error');
 assert.equal(snapshot[a.id].errorCode,'provider_unavailable');
 assert.deepEqual(await s.details([a.id]),snapshot);
 assert.equal(late.status,'pending');
 assert.equal(g.calls.filter(c=>c.url.includes('/events/')).length,1);
 assert.equal((await s.sync(a.id)).status,'synced');
 assert.equal(g.events.size,1);
});

test('expired Calendar verification cannot reuse an old cancellation receipt after a failed retry',async t=>{
 const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);
 await s.sync(a.id);
 await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});
 assert.equal((await s.sync(a.id)).status,'synced');
 let replacement;
 const delayed=googleCalendarStore(p.db,config,async(url,init)=>{
  const response=await g.f(url,init);
  if(url.includes('/events/')&&!new URL(url).searchParams.get('fields')?.includes('etag')){
   p.sql.prepare("UPDATE google_calendar_connection SET lease_until='2000-01-01T00:00:00.000Z'").run();
   g.setFail(true);
   replacement=await s.sync(a.id,undefined,true);
   g.setFail(false);
  }
  return response;
 });
 const late=await delayed.sync(a.id,undefined,true);
 assert.equal(replacement.status,'error');
 assert.equal((await s.statuses([a.id]))[a.id],'error');
 assert.equal(late.status,'pending');
 assert.equal((await s.sync(a.id)).status,'synced');
 assert.equal(g.events.size,0);
 assert.equal(g.calls.filter(c=>c.method==='DELETE').length,1);
});

for(const phase of ['lookup','delete']){
 test('Calendar cancellation stays pending when the calendar becomes inaccessible at '+phase,async t=>{
  const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
  let armed=false,hidden=false;
  const probes=[];
  const f=async(url,init={})=>{
   const u=new URL(url);
   if(u.pathname.endsWith('/events')&&(init.method??'GET')==='GET')probes.push(u);
   if(armed&&(phase==='lookup'||init.method==='DELETE'))hidden=true;
   if(hidden&&u.pathname.includes('/events'))return Response.json({error:'private provider detail'},{status:404});
   return g.f(url,init);
  };
  const {s}=await linked(p,{...g,f});
  assert.equal((await s.sync(a.id)).status,'synced');
  const receipt=()=>p.sql.prepare('SELECT synced_version,last_synced_at,event_id FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
  const previous=receipt();
  const cancelled=await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});
  armed=true;
  const result=await s.sync(a.id);
  assert.ok(g.events.has(id));
  assert.equal(result.status,'error');
  assert.deepEqual(receipt(),previous);
  assert.ok((await s.pendingIds()).includes(a.id));
  const row=p.sql.prepare('SELECT last_error_code,last_error FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
  assert.equal(row.last_error_code,'calendar_not_found');
  assert.doesNotMatch(row.last_error,/private provider detail/);
  assert.equal(probes.length,1);
  assert.equal(probes[0].pathname,'/calendar/v3/calendars/primary/events');
  assert.deepEqual(Object.fromEntries(probes[0].searchParams),{maxResults:'1',fields:'kind,accessRole'});
  armed=hidden=false;
  assert.equal((await s.sync(a.id)).status,'synced');
  assert.equal(receipt().synced_version,cancelled.version);
  assert.equal(g.events.size,0);
  assert.equal(probes.length,1);
  assert.deepEqual(g.calls.filter(c=>c.url.includes('/events')&&c.method!=='GET').map(c=>c.method),['POST','DELETE']);
 });
}

test('Calendar cancellation with an absent event requires access to private events',async t=>{
 const p=platform(t),g=provider(),a=await scheduled(p);
 let metadata;
 const f=async(url,init={})=>{
  if(new URL(url).pathname.endsWith('/events')&&(init.method??'GET')==='GET')return Response.json(metadata);
  return g.f(url,init);
 };
 const {s}=await linked(p,{...g,f});
 assert.equal((await s.sync(a.id)).status,'synced');
 await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});
 g.events.clear();
 const restricted=['reader','freeBusyReader','writerWithoutPrivateAccess'].map(accessRole=>({kind:'calendar#events',accessRole}));
 for(const response of [{},{kind:'other',accessRole:'owner'},...restricted]){
  metadata=response;
  assert.equal((await s.sync(a.id)).status,'error');
  assert.ok((await s.pendingIds()).includes(a.id));
 }
 for(const accessRole of ['owner','writer']){
  metadata={kind:'calendar#events',accessRole};
  assert.equal((await s.sync(a.id,undefined,true)).status,'synced');
  assert.ok(!(await s.pendingIds()).includes(a.id));
 }
 assert.equal(g.calls.filter(c=>c.method==='DELETE').length,0);
});

for(const [kind,reminders] of [
 ['missing',undefined],
 ['disabled',{useDefault:false,overrides:[]}],
 ['calendar defaults',{useDefault:true,overrides:[{method:'popup',minutes:60}]}],
 ['email only',{useDefault:false,overrides:[{method:'email',minutes:60}]}],
 ['wrong time',{useDefault:false,overrides:[{method:'popup',minutes:15}]}],
 ['partial',{useDefault:false,overrides:[null,{method:'popup'}]}]
]){
 test('Calendar verifies the one-hour popup before confirming a booking: '+kind,async t=>{
  const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
  const f=async(url,init={})=>{
   const response=await g.f(url,init);
   if(!response.ok||!url.includes('/events'))return response;
   if(init.method==='POST')g.events.get(id).reminders=reminders;
   if(!init.method||init.method==='GET'){
    return selectedEvent(await response.json(),new URL(url).searchParams.get('fields').split(','));
   }
   return response;
  };
  const {s}=await linked(p,{...g,f});
  const receipt=()=>p.sql.prepare('SELECT synced_version,last_error_code FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
  const before=receipt().synced_version;
  assert.equal((await s.sync(a.id)).status,'error');
  assert.equal(receipt().last_error_code,'unverified');
  assert.equal(receipt().synced_version,before);
  assert.ok((await s.pendingIds()).includes(a.id));
  assert.equal((await s.sync(a.id)).status,'synced');
  assert.equal(receipt().synced_version,a.version);
  assert.equal(g.events.size,1);
  assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.includes('/events?')).length,1);
  const retained=kind==='email only'||kind==='wrong time'?reminders.overrides:[];
  assert.deepEqual(g.events.get(id).reminders,{useDefault:false,overrides:[{method:'popup',minutes:60},...retained]});
 });
}

test('Calendar accepts a matching popup alongside other reminders and ignores reminder settings on cancellation',async t=>{
 const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
 const f=async(url,init={})=>{
  const response=await g.f(url,init);
  if(init.method==='POST'&&url.includes('/events?')){
   g.events.get(id).reminders.overrides.unshift({method:'popup',minutes:15});
  }
  return response;
 };
 const {s}=await linked(p,{...g,f});
 assert.equal((await s.sync(a.id)).status,'synced');
 delete g.events.get(id).reminders;
 await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});
 assert.equal((await s.sync(a.id)).status,'synced');
 assert.equal(g.events.size,0);
});

test('Calendar reschedule preserves distinct owner reminders and copies only supported fields',async t=>{
 const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
 const f=async(url,init={})=>{
  const response=await g.f(url,init);
  if(!response.ok||!url.includes('/events/')||(init.method??'GET')!=='GET')return response;
  return selectedEvent(await response.json(),new URL(url).searchParams.get('fields').split(','));
 };
 const {s}=await linked(p,{...g,f});
 assert.equal((await s.sync(a.id)).status,'synced');
 g.events.get(id).reminders.overrides.push(
  {method:'email',minutes:60,extra:'discard'},{method:'email',minutes:60},
  {method:'popup',minutes:0},{method:'popup',minutes:40320},
  {method:'sms',minutes:1},{method:'email',minutes:-1},{method:'email',minutes:40321},
  {method:'popup',minutes:1.5},{method:'popup',minutes:'15'}
 );
 const moved=await p.appointments.update(doctor,{action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+9*86400000).toISOString()});
 assert.equal((await s.sync(a.id)).status,'synced');
 assert.equal(g.events.get(id).start.dateTime,moved.startsAt);
 assert.deepEqual(g.events.get(id).reminders.overrides,[
  {method:'popup',minutes:60},{method:'email',minutes:60},
  {method:'popup',minutes:0},{method:'popup',minutes:40320}
 ]);
 assert.equal(g.events.size,1);
});

test('Calendar keeps a full reminder list intact until the owner makes room for the required popup',async t=>{
 const p=platform(t),{s,g}=await linked(p),a=await scheduled(p),id=await calendarEventId(a.id);
 assert.equal((await s.sync(a.id)).status,'synced');
 const custom=[5,10,15,20,25].map(minutes=>({method:'popup',minutes}));
 g.events.get(id).reminders.overrides=structuredClone(custom);
 assert.equal((await s.sync(a.id,undefined,true)).status,'error');
 assert.equal(g.calls.filter(c=>c.method==='PATCH').length,0);
 assert.deepEqual(g.events.get(id).reminders.overrides,custom);
 assert.equal(p.sql.prepare('SELECT last_error_code FROM google_calendar_sync WHERE appointment_id=?').get(a.id).last_error_code,'conflict');
 assert.ok((await s.pendingIds()).includes(a.id));
 g.events.get(id).reminders.overrides.pop();
 assert.equal((await s.sync(a.id)).status,'synced');
 assert.equal((await s.sync(a.id,undefined,true)).status,'synced');
 assert.deepEqual(g.events.get(id).reminders.overrides,[{method:'popup',minutes:60},...custom.slice(0,4)]);
});

test('Calendar verifies retained reminders on readback before acknowledging a move',async t=>{
 const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
 let incomplete=false,once=true;
 const f=async(url,init={})=>{
  const response=await g.f(url,init);
  if(init.method==='PATCH'&&once){incomplete=true;once=false;}
  else if(incomplete&&url.includes('/events/')){
   incomplete=false;
   const event=await response.json();
   event.reminders.overrides=event.reminders.overrides.filter(r=>r.method==='popup');
   return Response.json(event);
  }
  return response;
 };
 const {s}=await linked(p,{...g,f});
 assert.equal((await s.sync(a.id)).status,'synced');
 g.events.get(id).reminders.overrides.push({method:'email',minutes:30});
 const moved=await p.appointments.update(doctor,{action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+9*86400000).toISOString()});
 assert.equal((await s.sync(a.id)).status,'error');
 const receipt=()=>p.sql.prepare('SELECT synced_version,last_error_code FROM google_calendar_sync WHERE appointment_id=?').get(a.id);
 assert.equal(receipt().last_error_code,'unverified');
 assert.equal(receipt().synced_version,a.version);
 assert.ok((await s.pendingIds()).includes(a.id));
 assert.equal((await s.sync(a.id)).status,'synced');
 assert.equal(receipt().synced_version,moved.version);
 assert.equal(g.events.size,1);
});

test('Calendar reschedule and retry preserve owner location, color and private properties without copying them',async t=>{
 const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
 const writes=[];
 let drop=true;
 const f=async(url,init={})=>{
  const response=await g.f(url,init);
  if(!url.includes('/events/')||!response.ok)return response;
  const params=new URL(url).searchParams;
  if(!init.method||init.method==='GET'){
   const fields=params.get('fields').split(',');
   return selectedEvent(await response.json(),fields);
  }
  writes.push({method:init.method,tag:init.headers['If-Match'],fields:params.get('fields'),
   updates:params.get('sendUpdates'),body:JSON.parse(init.body)});
  if(drop){drop=false;throw Error('lost provider response');}
  return response;
 };
 const {s}=await linked(p,{...g,f});
 assert.equal((await s.sync(a.id)).status,'synced');
 const original=g.events.get(id);
 Object.assign(original,{location:'Synthetic room',colorId:'5',etag:'"owner"'});
 original.extendedProperties.private.ownerNote='Synthetic note';
 const moved=await p.appointments.update(doctor,{action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+9*86400000).toISOString()});
 assert.equal((await s.sync(a.id)).status,'error');
 assert.ok((await s.pendingIds()).includes(a.id));
 assert.equal(g.events.get(id).location,'Synthetic room');
 assert.equal((await s.sync(a.id)).status,'synced');
 const event=g.events.get(id);
 assert.deepEqual([event.location,event.colorId,event.extendedProperties.private.ownerNote],['Synthetic room','5','Synthetic note']);
 assert.deepEqual([event.start.dateTime,event.end.dateTime,event.visibility],[moved.startsAt,moved.endsAt,'private']);
 assert.equal(g.events.size,1);
 assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.includes('/events?')).length,1);
 assert.deepEqual(writes.map(w=>[w.method,w.tag,w.fields,w.updates]),[
  ['PATCH','"owner"','id','none'],['PATCH','"test"','id','none']
 ]);
 for(const {body} of writes){
  for(const key of ['location','colorId','extendedProperties','id','attendees','endTimeUnspecified'])assert.ok(!(key in body),key);
  assert.doesNotMatch(JSON.stringify(body),/Synthetic room|Synthetic note|Calendar Test/);
 }
});

test('Calendar rechecks authorization before retrying a rejected reschedule after token refresh',async t=>{
 const p=platform(t),g=provider(),a=await scheduled(p),id=await calendarEventId(a.id);
 let authorized=true,attempts=0,refreshes=0;
 const f=async(url,init={})=>{
  if(!authorized&&url.endsWith('/token'))refreshes++;
  if(url.includes('/events/')&&init.method&&init.method!=='GET'){
   attempts++;
   authorized=false;
   return Response.json({},{status:401});
  }
  return g.f(url,init);
 };
 const {s}=await linked(p,{...g,f});
 assert.equal((await s.sync(a.id)).status,'synced');
 await p.appointments.update(doctor,{action:'schedule',id:a.id,version:a.version,startsAt:new Date(Date.now()+10*86400000).toISOString()});
 const result=await s.sync(a.id,async()=>{if(!authorized)throw Error('revoked');});
 assert.equal(result.status,'error');
 assert.deepEqual([attempts,refreshes],[1,1]);
 assert.equal(g.events.get(id).start.dateTime,a.startsAt);
 assert.ok((await s.pendingIds()).includes(a.id));
});

for(const disconnect of [false,true]){
 test('Calendar reconnect preserves failed verification until event repair, disconnect='+disconnect,async t=>{
  const p=platform(t),{s,g}=await linked(p),a=await scheduled(p),other=await scheduled(p,10);
  const id=await calendarEventId(a.id);
  for(const visit of [a,other])assert.equal((await s.sync(visit.id)).status,'synced');

  // A prior receipt exists, but the provider slot has changed since then.
  const event=g.events.get(id);
  event.start.dateTime=new Date(Date.parse(a.startsAt)+3600000).toISOString();
  event.end.dateTime=new Date(Date.parse(a.endsAt)+3600000).toISOString();
  g.setFail(true);
  assert.equal((await s.sync(a.id,undefined,true)).status,'error');
  const failed=(await s.details([a.id]))[a.id];
  assert.equal(failed.errorCode,'provider_unavailable');
  assert.ok(failed.lastSynced);
  assert.deepEqual(await s.pendingIds(),[a.id]);
  g.setFail(false);

  if(disconnect)await s.disconnect(doctor);
  const calls=g.calls.length;
  const login=await s.begin(doctor);
  await s.finish(doctor,login.state,login.state,'TEST-CODE');
  assert.ok(!g.calls.slice(calls).some(c=>c.url.includes('/events')));
  assert.deepEqual((await s.details([a.id]))[a.id],failed);
  assert.deepEqual(await s.statuses([a.id,other.id]),{[a.id]:'error',[other.id]:'synced'});
  assert.equal((await s.status(doctor)).pending,1);
  assert.deepEqual(await s.pendingIds(),[a.id]);

  // A normal queue retry must repair the same event without a forced check.
  assert.equal((await s.sync(a.id)).status,'synced');
  const repaired=g.events.get(id);
  assert.deepEqual([repaired.start.dateTime,repaired.end.dateTime],[a.startsAt,a.endsAt]);
  assert.equal((await s.details([a.id]))[a.id].errorCode,'');
  assert.deepEqual(await s.pendingIds(),[]);
  assert.equal((await s.sync(a.id)).status,'unchanged');
  assert.deepEqual(g.calls.slice(calls).filter(c=>c.url.includes('/events')&&c.method!=='GET').map(c=>c.method),['PATCH']);
  assert.equal(g.events.size,2);
 });
}

for(const operation of ['upsert','delete'])for(const phase of ['lookup','readback']){
 test('interrupted Calendar recheck stays queued after lease expiry at '+phase+' for '+operation,async t=>{
  const p=platform(t),{s,g}=await linked(p),a=await scheduled(p),id=await calendarEventId(a.id);
  assert.equal((await s.sync(a.id)).status,'synced');
  const event=g.events.get(id);
  if(operation==='delete'){
   await p.appointments.update(doctor,{action:'cancel',id:a.id,version:a.version});
   assert.equal((await s.sync(a.id)).status,'synced');
   g.events.set(id,event);
  }else event.start.dateTime=new Date(Date.parse(a.startsAt)+3600000).toISOString();
  const previous=(await s.details([a.id]))[a.id].lastSynced;
  assert.ok(previous);
  // A prior receipt exists. Lose ownership during a forced check with
  // no replacement worker to mark success or failure.
  const interrupted=googleCalendarStore(p.db,config,async(url,init)=>{
   const response=await g.f(url,init);
   if(url.includes('/events/')&&(init.method??'GET')==='GET'&&
      new URL(url).searchParams.get('fields').includes('etag')===(phase==='lookup')){
    p.sql.prepare("UPDATE google_calendar_connection SET lease_until='2000-01-01T00:00:00.000Z'").run();
   }
   return response;
  });
  assert.equal((await interrupted.sync(a.id,undefined,true)).status,'pending');
  assert.equal((await s.statuses([a.id]))[a.id],'pending');
  assert.equal((await s.status(doctor)).pending,1);
  assert.deepEqual(await s.pendingIds(),[a.id]);
  const details=(await s.details([a.id]))[a.id];
  assert.deepEqual([details.lastSynced,details.errorCode,details.error],[previous,'','']);
  // Another interrupted attempt must not clear the pending state.
  assert.equal((await interrupted.sync(a.id)).status,'pending');
  assert.deepEqual(await s.pendingIds(),[a.id]);
  assert.equal((await s.sync(a.id)).status,'synced');
  assert.deepEqual(await s.pendingIds(),[]);
  assert.equal((await s.statuses([a.id]))[a.id],'synced');
  assert.equal((await s.sync(a.id)).status,'unchanged');
  assert.equal(g.events.size,operation==='delete'?0:1);
  if(operation==='upsert')assert.equal(g.events.get(id).start.dateTime,a.startsAt);
  assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.includes('/events?')).length,1);
 });
}

test('Calendar retry treats a blank receipt as pending and recovers the same event',async t=>{
 const p=platform(t),{s,g}=await linked(p),a=await scheduled(p),id=await calendarEventId(a.id);
 assert.equal((await s.sync(a.id)).status,'synced');
 for(const field of ['last_synced_at','event_id']){
  p.sql.prepare("UPDATE google_calendar_sync SET "+field+"='' WHERE appointment_id=?").run(a.id);
  assert.equal((await s.statuses([a.id]))[a.id],'pending');
  assert.deepEqual(await s.pendingIds(),[a.id]);
  assert.equal((await s.sync(a.id)).status,'synced');
  const details=(await s.details([a.id]))[a.id];
  assert.equal(details.eventId,id);
  assert.ok(details.lastSynced);
 }
 assert.equal(g.events.size,1);
 assert.equal(g.calls.filter(c=>c.method==='POST'&&c.url.includes('/events?')).length,1);
});

function changedCalendarOwner(p,g){
 const user={...doctor,email:'replacement@example.test'};
 const store=googleCalendarStore(p.db,{...config,ownerEmail:user.email,adminEmails:user.email},g.f);
 return {user,store};
}

test('Calendar owner change hides earlier receipts and leaves unsent appointments queued for the original connection',async t=>{
 const p=platform(t),{s,g}=await linked(p),a=await scheduled(p);
 assert.equal((await s.sync(a.id)).status,'synced');
 const other=await scheduled(p,9),before=g.calls.length;
 const {user,store}=changedCalendarOwner(p,g);
 const actual={
  settings:await store.status(user),
  statuses:await store.statuses([a.id,other.id]),
  receipts:await store.details([a.id]),
  queue:await store.pendingIds(user),
  retry:await store.sync(a.id,undefined,true)
 };
 assert.deepEqual(actual,{
  settings:{canConfigure:false},
  statuses:{[a.id]:'disabled',[other.id]:'disabled'},
  receipts:{},queue:[],retry:{status:'disabled'}
 });
 assert.equal(g.calls.length,before);
 assert.deepEqual(await s.pendingIds(doctor),[other.id]);
 assert.equal((await s.statuses([a.id]))[a.id],'synced');
 assert.ok((await s.details([a.id]))[a.id].eventId);
});

for(const action of ['credentials','disconnect','begin','finish']){
 test('Calendar owner change cannot alter the earlier connection via '+action,async t=>{
  const p=platform(t),{s,g}=await linked(p);
  const original=await s.status(doctor),b=await s.begin(doctor),before=g.calls.length;
  const {user,store}=changedCalendarOwner(p,g);
  const attempt={
   credentials:()=>store.credentials(user,'REPLACEMENT-SECRET',original.revision),
   disconnect:()=>store.disconnect(user),
   begin:()=>store.begin(user),
   finish:()=>store.finish(user,b.state,b.state,'TEST-CODE')
  }[action];
  await assert.rejects(attempt,e=>e.status===403||e.status===409);
  assert.equal(g.calls.length,before);
  assert.deepEqual(await s.status(doctor),original);
  assert.equal(p.sql.prepare('SELECT COUNT(*) n FROM google_calendar_states').get().n,1);
  await s.finish(doctor,b.state,b.state,'TEST-CODE');
  assert.equal((await s.status(doctor)).connected,true);
 });
}

test('Calendar owner identity requires the stored user ID for configuration and bulk retry',async t=>{
 const p=platform(t),{s}=await linked(p),a=await scheduled(p);
 const replacement={...doctor,userId:randomUUID()};
 assert.deepEqual(await s.status(replacement),{canConfigure:false});
 assert.deepEqual(await s.pendingIds(replacement),[]);
 assert.deepEqual(await s.pendingIds(doctor),[a.id]);
});

test('Calendar owner comparison normalizes case and spacing and still distinguishes a busy lease',async t=>{
 const p=platform(t),{g}=await linked(p),a=await scheduled(p);
 const store=googleCalendarStore(p.db,{...config,ownerEmail:' '+doctor.email.toUpperCase()+' '},g.f);
 assert.equal((await store.status(doctor)).connected,true);
 const b=await store.begin(doctor);
 assert.equal(new URL(b.url).searchParams.get('login_hint'),doctor.email.toLowerCase());
 await store.finish(doctor,b.state,b.state,'TEST-CODE');
 p.sql.prepare("UPDATE google_calendar_connection SET lease_id='busy',lease_until=?").run(new Date(Date.now()+60000).toISOString());
 assert.equal((await store.sync(a.id)).status,'pending');
 assert.deepEqual(await store.pendingIds(doctor),[a.id]);
});

test('Calendar owner can only see LAB receipts for the designated synthetic appointment',async t=>{
 const p=platform(t),{s,g}=await linked(p),a=await scheduled(p),b=await scheduled(p,9);
 assert.equal((await s.sync(a.id)).status,'synced');
 const lab={...config,origin:'https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev',
  labTestOnly:true,calendarId:'synthetic@group.calendar.google.com'};
 const closed=googleCalendarStore(p.db,lab,g.f);
 const scoped=googleCalendarStore(p.db,{...lab,labAppointmentId:b.id},g.f);
 const before=g.calls.length;
 assert.deepEqual(await closed.details([a.id,b.id]),{});
 assert.deepEqual(Object.keys(await scoped.details([a.id,b.id])),[b.id]);
 assert.deepEqual(await scoped.pendingIds(doctor),[b.id]);
 assert.equal(g.calls.length,before);
});
