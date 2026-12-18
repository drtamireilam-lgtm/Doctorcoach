import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import ts from 'typescript';
import {platform,client,stranger} from './platform-db.mjs';
import * as helpers from '../lib/api-helpers.ts';
import * as responses from '../lib/private-json.ts';
import * as workouts from '../lib/retrospective-workout.ts';
import * as stores from '../lib/retrospective-workout-store.ts';

const source=readFileSync(new URL('../app/api/training/retrospective/route.ts',import.meta.url),'utf8');
const route=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const workout=()=>({requestId:randomUUID(),version:0,source:'free',date:'2026-10-20',
 durationMinutes:40,before:2,after:1,note:'Synthetic private note',
 exercises:[{id:randomUUID(),exerciseId:'goblet',name:'',sets:[{done:true,amount:8,weight:33.125,actualRpe:7.5}]}]});

async function fixture(t){
 const f=platform(t);
 await f.connect();
 const modules={
  '../../../chatgpt-auth':{getChatGPTUser:async()=>client},
  '../../../../db/raw':{getRawDb:()=>f.db},'../../../../lib/care-server':{careConfig:()=>({})},
  '../../../../lib/private-json':responses,'../../../../lib/api-helpers':helpers,
  '../../../../lib/retrospective-workout':workouts,'../../../../lib/retrospective-workout-store':stores,
 };
 const api={};
 vm.runInNewContext(route,{exports:api,require:key=>{assert.ok(key in modules,key);return modules[key];},URL});
 function send(method,owner,body,session){
  const headers={'Content-Type':'application/json'};
  if(owner!==undefined)headers['X-DC-Training-Owner']=encodeURIComponent(owner);
  return api[method](new Request('https://synthetic.example.test/api/training/retrospective'+(session?'?session='+session:''),{
   method,headers,body:JSON.stringify(body),
  }));
 }
 return {...f,send,store:stores.retrospectiveWorkoutStore(f.db)};
}

async function denied(response){
 assert.equal(response.status,401);
 assert.match(response.headers.get('cache-control'),/no-store/);
 assert.equal(response.headers.has('X-DC-Training-Owner'),false);
 assert.deepEqual(Object.keys(await response.json()),['error']);
}

for(const method of ['PUT','POST'])test('past workout '+method+' rejects a stale tab before creating a record',async t=>{
 const f=await fixture(t);
 const payload={...workout(),ownerId:client.userId};
 await denied(await f.send(method,stranger.userId,payload));
 await denied(await f.send(method,undefined,payload));
 assert.equal((await f.store.load(client.userId)).draft,null);
 assert.equal((await f.training.feed(client.userId)).history.length,0);
});

test('past workout context, saved entry and correction all require the same account',async t=>{
 const f=await fixture(t);
 const saved=await f.store.submit(client.userId,workout());
 const {draft}=await f.store.loadEntry(client.userId,saved.id);
 await f.store.saveDraft(client.userId,workout());
 for(const identity of [stranger.userId,undefined,'']){
  await denied(await f.send('GET',identity));
  await denied(await f.send('GET',identity,undefined,saved.id));
  await denied(await f.send('PATCH',identity,{...draft,note:'Stale edit'}));
 }
 assert.equal((await f.store.loadEntry(client.userId,saved.id)).draft.note,draft.note);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM retrospective_workout_revisions').get().n,0);
});

test('verified trainee can resume and submit once after a lost response',async t=>{
 const f=await fixture(t);
 async function ok(method,payload){
  const response=await f.send(method,client.userId,payload);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('X-DC-Training-Owner'),encodeURIComponent(client.userId));
  assert.match(response.headers.get('cache-control'),/no-store/);
  return response.json();
 }
 const original=workout();
 await ok('PUT',original);
 const {draft}=await ok('GET');
 assert.equal(draft.requestId,original.requestId);
 const saved=await ok('POST',draft);
 assert.equal((await ok('POST',draft)).id,saved.id);
 assert.equal((await f.training.feed(client.userId)).history.length,1);
 assert.equal((await ok('GET')).draft,null);
});
