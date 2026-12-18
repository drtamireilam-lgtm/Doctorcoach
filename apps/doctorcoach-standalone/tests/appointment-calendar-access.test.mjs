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
 vm.runInNewContext(route,{exports:api,require:key=>{assert.ok(key in modules,key);return modules[key];},URL});
 return {...f,row,calendar,as:identity=>{user=identity;},
  revoke:()=>f.sql.prepare('UPDATE care_connections SET active=0 WHERE client_id=? AND staff_email=?').run(client.userId,coordinator.email),
  list:(query='?manage=1')=>api.GET(new Request(url+query)),
  post:(action,extra={})=>api.POST(new Request(url,{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({action,id:row.id,version:row.version,...extra})})),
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
