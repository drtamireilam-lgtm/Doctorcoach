import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {platform,doctor,coach,client,stranger} from './platform-db.mjs';
import {defaultPrescription} from '../lib/training.ts';
import {trainingCalendarStore} from '../lib/training-calendar-store.ts';
import {calendarViewRange,calendarDate,calendarRange,calendarStatus} from '../lib/training-calendar.ts';
import {programCycleStore} from '../lib/program-cycle-store.ts';
import {blankCycleBlock} from '../lib/program-cycles.ts';
const cfg={ownerProgramEmails:doctor.email,clinicianEmails:doctor.email,adminEmails:doctor.email};
const today='2026-12-02',tomorrow='2026-12-03',later='2026-12-04';
const schedule=(day=today,patch={})=>({action:'schedule',day,version:0,kind:'workout',dayId:'1',reminder:false,planMode:'self',programId:null,...patch});
async function fixture(t){const f=platform(t,{now:'2026-12-01T22:30:00Z'});await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('bench'),dayId:'1'});return {...f,store:trainingCalendarStore(f.db,cfg)};}
function session(f,{dayId='1',id=randomUUID(),at='2026-12-01T23:00:00.000Z',programId=null,mode='self',retro=null,owner=client.userId}={}){f.sql.prepare("INSERT INTO training_sessions(id,owner_id,status,items_json,started_at,finished_at,planned_sets,completed_sets,pain_before,plan_mode,program_id,retrospective_json) VALUES(?,?,'completed',?,?,?,1,1,0,?,?,?)").run(id,owner,JSON.stringify([{...defaultPrescription('bench'),dayId,results:[{done:true,weight:10,reps:5}]}]),at,at,mode,programId,retro?JSON.stringify(retro):null);return id;}
test('Israel week starts Sunday; month and DST-safe date ranges are bounded',()=>{assert.deepEqual(calendarViewRange('2026-12-02','week'),{start:'2026-11-29',end:'2026-12-05'});assert.deepEqual(calendarViewRange('2026-12-02','month'),{start:'2026-11-29',end:'2027-01-09'});assert.equal(calendarViewRange('2026-03-29','week').end,'2026-04-04');assert.throws(()=>calendarDate('2026-02-30'));assert.throws(()=>calendarRange('2026-12-02','2027-06-02'));});
test('schedule, rest, move, collision, stale version and delete; no workout or plan overwritten',async t=>{const f=await fixture(t),s=f.store;await s.write(client.userId,schedule());await s.write(client.userId,schedule(tomorrow,{kind:'rest',reminder:true}));let d=await s.get(client,today,later);const entryId=d.entries[0].id;assert.equal(d.today,today);assert.equal(d.entries[1].reminder,false);assert.equal(d.days[0].id,'1');await assert.rejects(s.write(client.userId,schedule()),e=>e.status===409);await assert.rejects(s.write(client.userId,{action:'move',entryId,day:today,target:tomorrow,version:1}),e=>e.status===409);await s.write(client.userId,{action:'move',entryId,day:today,target:later,version:1});d=await s.get(client,today,later);assert.deepEqual(d.entries.map(e=>[e.day,e.version]),[[tomorrow,1],[later,2]]);await assert.rejects(s.write(client.userId,{action:'delete',entryId,day:later,version:1,confirmed:true}),e=>e.status===409);await s.write(client.userId,{action:'delete',entryId,day:later,version:2,confirmed:true});assert.equal((await s.get(client,today,later)).entries.length,1);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM training_sessions').get().n,0);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM program_items').get().n,1);});
test('invalid slot, stale assignment, past and far-future dates cannot schedule',async t=>{const f=await fixture(t);for(const p of [schedule(today,{dayId:'7'}),schedule(today,{planMode:'coached',programId:'old'}),schedule('2026-12-01'),schedule('2028-01-01')])await assert.rejects(f.store.write(client.userId,p));assert.equal((await f.store.get(client,today,later)).entries.length,0);});
test('completed actual requires matching date, program and day; free retrospective never completes planned slot',async t=>{const f=await fixture(t);await f.store.write(client.userId,schedule(today,{reminder:true}));assert.equal((await f.store.reminder(client.userId)).kind,'calendar-workout');session(f,{dayId:'2'});session(f,{programId:'other',mode:'coached'});session(f,{retro:{source:'free',date:today,before:null}});let d=await f.store.get(client,today,later);assert.equal(d.actual.length,3);assert.equal(calendarStatus(d.entries[0],d.actual,today),'planned');assert.equal(calendarStatus(d.entries[0],d.actual,tomorrow),'unrecorded');session(f);d=await f.store.get(client,today,later);assert.equal(calendarStatus(d.entries[0],d.actual,today),'completed');assert.equal(await f.store.reminder(client.userId),null);await assert.rejects(f.store.write(client.userId,{action:'delete',entryId:d.entries[0].id,day:today,version:1,confirmed:true}),e=>e.status===409);});
test('reminders are opt-in and revoked health consent blocks owner reads and writes',async t=>{const f=await fixture(t);await f.store.write(client.userId,schedule());assert.equal(await f.store.reminder(client.userId),null);await f.store.write(client.userId,schedule(today,{entryId:(await f.store.get(client,today,today)).entries[0].id,version:1,reminder:true}));assert.ok(await f.store.reminder(client.userId));f.sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);assert.equal(await f.store.reminder(client.userId),null);await assert.rejects(f.store.get(client,today,later),e=>e.status===403);await assert.rejects(f.store.write(client.userId,schedule(tomorrow)),e=>e.status===403);});
test('coach sees own assigned program dates and linked blocks, never personal workout or appointments',async t=>{const f=await fixture(t),s=f.store,id=randomUUID();await s.write(client.userId,schedule(today));const items=[{...defaultPrescription('bench'),dayId:'1'}];f.sql.prepare("INSERT INTO care_programs(id,client_id,author_name,author_email,title,items_json,created_at,applied_at) VALUES(?,?,?,?,?,?,?,?)").run(id,client.userId,'Coach',coach.email,'Published',JSON.stringify(items),'2026-11-01','2026-11-02');f.sql.prepare("UPDATE training_access SET mode='coached',program_id=? WHERE user_id=?").run(id,client.userId);await s.write(client.userId,schedule(tomorrow,{planMode:'coached',programId:id,reminder:true}));await programCycleStore(f.db,cfg).write(coach,{clientId:client.userId},{action:'save',id:randomUUID(),title:'Training cycle',startDay:today,version:0,blocks:[{...blankCycleBlock(randomUUID(),'Volume'),programId:id,items}]});session(f,{at:'2026-12-03T10:00:00.000Z',mode:'coached',programId:id});session(f);f.sql.prepare("INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'scheduled',?,?,?)").run(randomUUID(),client.userId,'Client','test','Private title','tamir',30,0,'','2026-12-03T10:00:00.000Z',today,today);const own=await s.get(client,today,later);assert.equal(own.entries.length,2);assert.equal(own.appointments.length,1);assert.equal(own.phases.length,0);const view=await s.get(coach,today,later,client.userId);assert.equal(view.entries.length,1);assert.equal(view.entries[0].reminder,false);assert.equal(view.actual.length,1);assert.equal(view.appointments.length,0);assert.equal(view.phases[0].block,'Volume');assert.equal((await s.get(doctor,today,later,client.userId)).entries.length,0);await assert.rejects(s.get(stranger,today,later,client.userId),e=>e.status===403);f.sql.prepare("UPDATE care_connections SET active=0 WHERE staff_email=? AND client_id=?").run(coach.email,client.userId);await assert.rejects(s.get(coach,today,later,client.userId),e=>e.status===403);});

for(const action of ['delete','move','schedule'])for(const timing of ['before request','during write']){
 test('calendar '+action+' cannot change a same-version replacement '+timing,async t=>{
  const f=await fixture(t),owner=client.userId;
  await f.store.write(owner,schedule(today,{kind:'rest'}));
  const read=async()=>(await f.store.get(client,today,tomorrow)).entries;
  const [original]=await read(),replacement=randomUUID();
  const replace=()=>{
   f.sql.prepare('DELETE FROM training_calendar_entries WHERE id=?').run(original.id);
   f.sql.prepare("INSERT INTO training_calendar_entries(id,owner_id,day,kind,day_id,plan_mode,reminder,created_at,updated_at) VALUES(?,?,?,'workout','1','self',1,?,?)").run(replacement,owner,today,today,today);
  };
  if(timing==='before request')replace();
  else{
   const prepare=f.db.prepare.bind(f.db);
   f.db.prepare=sql=>{
    const statement=prepare(sql);
    if(!/^(DELETE FROM|UPDATE) training_calendar_entries/.test(sql))return statement;
    f.db.prepare=prepare;
    replace();
    return statement;
   };
  }
  const stale=schedule(today,{entryId:original.id,version:original.version,action,confirmed:true,target:tomorrow,kind:'rest'});
  await assert.rejects(f.store.write(owner,stale),e=>e.status===409);
  assert.deepEqual(await read(),[{...original,id:replacement,kind:'workout',dayId:'1',reminder:true}]);
  assert.ok(await f.store.reminder(owner));
 });
}

test('calendar edits need the displayed identity even with a matching version',async t=>{
 const f=await fixture(t),owner=client.userId;
 await f.store.write(owner,schedule());
 const [entry]=(await f.store.get(client,today,today)).entries;
 for(const entryId of [undefined,null,'',[entry.id],randomUUID()]){
  await assert.rejects(f.store.write(owner,{action:'delete',day:today,version:1,confirmed:true,entryId}),e=>e.status===409);
 }
 await f.store.write(owner,{action:'delete',day:today,version:1,confirmed:true,entryId:entry.id});
 await assert.rejects(f.store.write(owner,schedule(today,{entryId:entry.id})),e=>e.status===409);
});
