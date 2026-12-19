import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import ts from 'typescript';
import {platform,client,doctor,stranger} from './platform-db.mjs';
import * as appointments from '../lib/appointments-store.ts';
import * as helpers from '../lib/api-helpers.ts';
import * as care from '../lib/care.ts';
import * as training from '../lib/training.ts';
import * as privateJson from '../lib/private-json.ts';

const coordinator={userId:'coordinator',email:'coordinator@example.test'};
const url='https://synthetic.example.test/api/appointments';
const source=readFileSync(new URL('../app/api/appointments/route.ts',import.meta.url),'utf8');
const route=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;

async function fixture(t){
 const f=platform(t);
 await f.care.saveStaff(doctor,{...coordinator,name:'Coordinator',role:'coordinator',active:true});
 for(const owner of [client,stranger]){
  f.sql.prepare("INSERT INTO care_connections(id,client_id,staff_email,scope,active,created_at) VALUES(?,?,?,'coordinator',1,'2026-10-09')").run(randomUUID(),owner.userId,coordinator.email);
  await f.appointments.create(owner,{id:randomUUID(),clientName:'Synthetic '+owner.userId,serviceId:'medical-video',expectedPrice:30000,preference:'Private preference'});
 }
 const [row]=await f.appointments.list(client);
 const calendar={statuses:async()=>({}),details:async()=>({}),sync:async()=>({status:'synced'})};
 let user=coordinator;
 const modules={
  'cloudflare:workers':{env:{DOCTORCOACH_ADMIN_EMAILS:doctor.email}},
  '../../chatgpt-auth':{getChatGPTUser:async()=>user},'../../../db/raw':{getRawDb:()=>f.db},
  '../../../lib/appointments-store':appointments,'../../../lib/api-helpers':helpers,
  '../../../lib/care':care,'../../../lib/training':training,'../../../lib/private-json':privateJson,
  '../../../lib/calendar-server':{serverCalendar:()=>calendar},
 };
 const api={};
 vm.runInNewContext(route,{exports:api,require:key=>{assert.ok(key in modules,key);return modules[key];},URL,URLSearchParams});
 return {...f,row,calendar,as:identity=>{user=identity;},
  revoke:()=>f.sql.prepare('UPDATE care_connections SET active=0 WHERE client_id=? AND staff_email=?').run(client.userId,coordinator.email),
  list:(query='?manage=1',headers)=>api.GET(new Request(url+query,{headers})),
  post:(action,extra={})=>api.POST(new Request(url,{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({action,expectedViewerId:user.userId,id:row.id,version:row.version,...extra})})),
 };
}

async function denied(response){
 assert.equal(response.status,403);
 assert.match(response.headers.get('cache-control'),/no-store/);
 const body=await response.json();
 assert.deepEqual(Object.keys(body),['error']);
 assert.doesNotMatch(body.error,/Synthetic|Private preference/);
}

test('management discards the entire page when one client disconnects during Calendar details',async t=>{
 const f=await fixture(t);
 let captured;
 f.calendar.details=async ids=>{captured=ids.length;f.revoke();return {[f.row.id]:{status:'synced'}};};
 const response=await f.list();
 assert.equal(captured,2);
 await denied(response);
 const next=await (await f.list()).json();
 assert.deepEqual(next.appointments.map(a=>a.clientId),[stranger.userId]);
 assert.equal(next.pendingCount,1);
});

for(const action of ['schedule','cancel','retryCalendar'])test(action+' withholds the reply when appointment access ends during Calendar sync',async t=>{
 const f=await fixture(t);
 let called=false;
 f.calendar.sync=async (id,authorize)=>{
  await authorize();
  called=true;
  f.revoke();
  if(action==='cancel')await authorize();
  return {status:'synced'};
 };
 const response=await f.post(action,{startsAt:'2090-10-20T09:00:00Z'});
 assert.ok(called);
 await denied(response);
 f.as(client);
 const {appointments:[saved]}=await (await f.list('')).json();
 assert.equal(saved.preference,'Private preference');
 assert.equal(saved.version,f.row.version+(action==='retryCalendar'?0:1));
 assert.equal(saved.state,{schedule:'scheduled',cancel:'cancelled',retryCalendar:'requested'}[action]);
});

test('retry checks access after reading an unchanged Calendar receipt',async t=>{
 const f=await fixture(t);
 f.calendar.sync=async()=>({status:'unchanged'});
 f.calendar.statuses=async()=>{f.sql.prepare("UPDATE care_staff SET role='coach' WHERE email=?").run(coordinator.email);return {[f.row.id]:'synced'};};
 await denied(await f.post('retryCalendar'));
});

test('revoked secretary cannot receive the sync result even with a configured admin email',async t=>{
 const f=await fixture(t);
 for(const file of ['0001_identity.sql','0002_user_management.sql','0003_trainee_guidance.sql']){
  f.sql.exec(readFileSync(new URL('../standalone/migrations/'+file,import.meta.url),'utf8'));
 }
 f.sql.exec(`INSERT INTO dc_identity_principals VALUES('secretary','active','synthetic','secretary',0);
  INSERT INTO dc_identity_aliases VALUES('synthetic','secretary','secretary',0);
  INSERT INTO dc_identity_details VALUES('secretary','doctor@example.test','Synthetic secretary',0);
  UPDATE dc_managed_users SET approval='approved' WHERE user_id='secretary';
  INSERT INTO dc_management_grants VALUES('secretary','secretary','owner',0)`);
 f.as({userId:'secretary',email:doctor.email,administration:'secretary'});
 assert.equal((await f.list()).status,200);
 f.calendar.sync=async()=>{f.sql.exec("DELETE FROM dc_management_grants WHERE user_id='secretary'");return {status:'synced'};};
 await denied(await f.post('retryCalendar'));
});

test('provider failures keep authorized replies redacted and trainee cancellation requests remain independent',async t=>{
 const f=await fixture(t);
 f.calendar.sync=async()=>{throw new Error('synthetic provider failure');};
 const response=await f.post('retryCalendar');
 assert.equal(response.status,200);
 const result=await response.json();
 assert.equal(result.calendarSync.status,'error');
 assert.equal(result.appointment.preference,'');
 f.revoke();
 f.as(client);
 assert.equal((await f.post('requestCancel')).status,200);
});

const draft=()=>({id:randomUUID(),clientName:'Synthetic draft',preference:'Private draft time',
 serviceId:'medical-video',expectedPrice:30000});

test('a stale tab cannot create a consultation for the account now signed in',async t=>{
 const f=await fixture(t),payload=draft();
 f.as(client);
 const page=await (await f.list('')).json();
 f.as(stranger);
 const response=await f.post('create',{...payload,expectedOwnerId:page.ownerId,userId:client.userId});
 assert.equal(response.status,401);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.deepEqual(Object.keys(await response.json()),['error']);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM care_appointments WHERE id=?').get(payload.id).n,0);
});

test('appointment creation needs an exact owner even on first use and retry',async t=>{
 const f=await fixture(t),payload=draft();
 f.as(client);
 for(const expectedOwnerId of [undefined,null,'',[client.userId],stranger.userId]){
  assert.equal((await f.post('create',{...payload,expectedOwnerId})).status,401);
 }
 const page=await (await f.list('?offset=50')).json();
 assert.deepEqual(page.appointments,[]);
 assert.equal(page.ownerId,client.userId);
 for(let i=0;i<2;i++){
  const result=await f.post('create',{...payload,expectedOwnerId:page.ownerId,userId:stranger.userId});
  assert.equal(result.status,200);
  assert.equal((await result.json()).appointment.clientId,client.userId);
 }
 assert.equal((await f.post('create',{...payload,expectedOwnerId:stranger.userId})).status,401);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM care_appointments WHERE id=?').get(payload.id).n,1);
});

test('staff paging checks scope before counting more visits and sends only the visible page to Calendar',async t=>{
 const f=await fixture(t);
 // Give the first client 100 requests and the second one scheduled visit.
 const insert=f.sql.prepare(`INSERT INTO care_appointments
  (id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,created_at,updated_at)
  VALUES(?,?,'Synthetic','medical-video','Consult','tamir',30,30000,'','requested','2026-01-01','2026-01-01')`);
 for(let i=0;i<99;i++)insert.run(randomUUID(),client.userId);
 f.sql.prepare("UPDATE care_appointments SET state='scheduled',starts_at='2090-01-01T10:00:00Z',ends_at='2090-01-01T10:30:00Z' WHERE client_id=?").run(stranger.userId);
 const captured=[];
 f.calendar.statuses=f.calendar.details=async ids=>{captured.push([...ids]);return {};};
 const path='?manage=1&view=active';
 const first=await (await f.list(path)).json();
 assert.equal(first.nextOffset,100);
 assert.equal(first.appointments.length,100);
 const visible=first.appointments.map(a=>a.id);
 assert.deepEqual(captured,[visible,visible]);
 const last=await (await f.list(path+'&offset='+first.nextOffset)).json();
 assert.deepEqual(last.appointments.map(a=>a.clientId),[stranger.userId]);
 assert.equal(last.nextOffset,null);
 f.sql.prepare('UPDATE care_connections SET active=0 WHERE client_id=? AND staff_email=?').run(stranger.userId,coordinator.email);
 const scoped=await (await f.list(path)).json();
 assert.equal(scoped.nextOffset,null);
 assert.deepEqual(scoped.appointments.map(a=>a.id),visible);
});

test('active staff search finds a sole authorized match beyond page one by name, service or provider',async t=>{
 const f=await fixture(t);
 const insert=f.sql.prepare(`INSERT INTO care_appointments
  (id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,created_at,updated_at)
  VALUES(?,?,'Synthetic','medical-video','Consult','tamir',30,30000,'','requested','2025-01-01','2025-01-01')`);
 for(let i=0;i<99;i++)insert.run(randomUUID(),client.userId);
 f.sql.prepare("UPDATE care_appointments SET client_name='בדיקה 100%', title='Test Nutrition',provider='lior',created_at='2024-01-01' WHERE client_id=?").run(stranger.userId);
 const path='?manage=1&view=active';
 const search=async(query,provider='all')=>{
  const response=await f.list(path+'&provider='+provider+(query?'&search=1':''),{'X-DC-Search':new URLSearchParams({q:query}).toString()});
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control'),/no-store/);
  return response.json();
 };
 const initial=await (await f.list(path)).json();
 assert.equal(initial.nextOffset,100);
 assert.ok(initial.appointments.every(a=>a.clientId===client.userId));
 for(const [query,provider] of [['בדיקה'],['nUtRiTiOn'],['','lior'],['100% Test','lior']]){
  const page=await search(query,provider);
  assert.deepEqual(page.appointments.map(a=>a.clientId),[stranger.userId]);
  assert.equal(page.nextOffset,null);
 }
 assert.equal((await search('בדיקה','tamir')).appointments.length,0);
 assert.equal((await search('_')).appointments.length,0);
 assert.equal((await f.list(path+'&search=1')).status,400);
 assert.equal((await f.list(path+'&provider=unknown')).status,400);
 f.sql.prepare('UPDATE care_connections SET active=0 WHERE client_id=? AND staff_email=?').run(stranger.userId,coordinator.email);
 assert.deepEqual((await search('בדיקה')).appointments,[]);
 assert.deepEqual((await search('','lior')).appointments,[]);
});

for(const action of ['schedule','cancel','retryCalendar'])test(action+' cannot carry an old staff tab into another authorized session',async t=>{
 const f=await fixture(t);
 const first=await (await f.list()).json();
 const row=first.appointments.find(a=>a.id===f.row.id);
 f.as(doctor);
 const current=await (await f.list()).json();
 assert.ok(current.appointments.some(a=>a.id===row.id&&a.version===row.version));
 let syncs=0;
 f.calendar.sync=async()=>{syncs++;return {status:'synced'};};
 const payload={id:row.id,version:row.version,startsAt:'2090-10-20T09:00:00Z'};
 for(const expectedViewerId of [coordinator.userId,undefined,'',[doctor.userId]]){
  const reply=await f.post(action,{...payload,expectedViewerId,userId:doctor.userId});
  assert.equal(reply.status,401);
  assert.match(reply.headers.get('cache-control'),/no-store/);
  assert.deepEqual(Object.keys(await reply.json()),['error']);
 }
 assert.equal(syncs,0);
 assert.deepEqual((await f.appointments.list(client)).find(a=>a.id===row.id),f.row);
 assert.equal(first.viewerId,coordinator.userId);
 assert.equal(current.viewerId,doctor.userId);
 assert.equal((await (await f.list('?manage=1&view=history')).json()).viewerId,doctor.userId);
 assert.equal((await f.post(action,{...payload,expectedViewerId:current.viewerId})).status,200);
 assert.equal(syncs,1);
});
