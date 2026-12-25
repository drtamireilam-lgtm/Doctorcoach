import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import ts from 'typescript';
import {platform,client,doctor,stranger} from './platform-db.mjs';
import * as helpers from '../lib/api-helpers.ts';
import * as responses from '../lib/private-json.ts';
import * as care from '../lib/care.ts';
import * as stores from '../lib/wellness-store.ts';
import {todayIsrael} from '../lib/wellness.ts';

const source=readFileSync(new URL('../app/api/wellness/route.ts',import.meta.url),'utf8');
const route=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const config={adminEmails:doctor.email,clinicianEmails:doctor.email};
const readiness=()=>({id:randomUUID(),kind:'readiness',day:todayIsrael(),version:0,
 data:{sleep:7,energy:6,stress:3,note:'Synthetic private note'}});

async function fixture(t){
 const f=platform(t);
 await f.connect();
 const modules={
  'cloudflare:workers':{env:{}},
  '../../../db/raw':{getRawDb:()=>f.db},
  '../../../lib/care-server':{careConfig:()=>config,serverCare:()=>f.care},
  '../../../lib/private-json':responses,'../../../lib/api-helpers':helpers,
  '../../../lib/care':care,'../../../lib/wellness-store':stores,
 };
 function send(user,body,target){
  const api={};
  vm.runInNewContext(route,{exports:api,require:key=>key==='../../chatgpt-auth'?{getChatGPTUser:async()=>user}:modules[key],URL});
  const method=body?'POST':'GET';
  return api[method](new Request('https://synthetic.example.test/api/wellness'+(target?'?client='+target:''),{
   method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
  }));
 }
 return {...f,send};
}

for(const [kind,data] of [['readiness',readiness().data],['daily',{weight:75.5}],['rehab',{region:'ברך',side:'ימין',motion:'כיפוף',pain:3,functionScore:7,response:'לפני אימון'}]]){
 test('switching accounts must not transfer '+kind+' into a new account',async t=>{
  const f=await fixture(t);
  for(const expectedViewerId of [stranger.userId,undefined,'']){
   const response=await f.send(client,{...readiness(),kind,data,expectedViewerId});
   assert.equal(response.status,401);
   assert.match(response.headers.get('cache-control'),/no-store/);
   assert.deepEqual(Object.keys(await response.json()),['error']);
  }
  assert.equal(f.sql.prepare('SELECT count(*) n FROM wellness_records').get().n,0);
 });
}
test('readiness read and write retain viewer and self ownership, including updates',async t=>{
 const f=await fixture(t);
 const page=await (await f.send(client)).json();
 assert.equal(page.viewerId,client.userId);
 assert.equal(page.ownerId,client.userId);
 const entry={...readiness(),expectedViewerId:page.viewerId};
 const response=await f.send(client,entry);
 assert.equal(response.status,200);
 const saved=await response.json();
 assert.equal(saved.ownerId,client.userId);
 assert.equal(saved.viewerId,client.userId);
 const edit={...entry,version:saved.records.find(r=>r.id===entry.id).version,data:{...entry.data,sleep:8}};
 assert.equal((await f.send(stranger,edit)).status,401);
 assert.equal((await f.send(client,edit)).status,200);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM wellness_records').get().n,1);
});
test('staff identity is distinct from the patient and does not confer access',async t=>{
 const f=await fixture(t);
 const page=await (await f.send(doctor,undefined,client.userId)).json();
 assert.equal(page.viewerId,doctor.userId);
 assert.equal(page.ownerId,undefined);
 const entry={...readiness(),clientId:client.userId,expectedViewerId:client.userId};
 assert.equal((await f.send(doctor,entry)).status,401);
 assert.equal((await f.send(doctor,{...entry,expectedViewerId:doctor.userId})).status,403);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM wellness_records').get().n,0);
});
