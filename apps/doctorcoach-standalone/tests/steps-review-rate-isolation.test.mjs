import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {stepsReviewIngress,stepsReviewRateLimit,stepsReviewOrigin as origin} from '../standalone/steps-review-ingress.ts';

const rateSchema=readFileSync(new URL('../standalone/steps-review-rate/0001_rate_only.sql',import.meta.url),'utf8');
const sid='12345678-1234-1234-1234-123456789abc'.repeat(2);
const secret=Buffer.alloc(32,47).toString('base64'); // synthetic test secret only
const appSchema="CREATE TABLE dc_auth_limits (id TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL); CREATE TABLE activity_step_days (synthetic INTEGER); CREATE TABLE dc_identity_principals (synthetic INTEGER); INSERT INTO dc_auth_limits VALUES ('ordinary-auth', 10, 2);";
function fixture(schema){
 const sqlite=new DatabaseSync(':memory:');
 sqlite.exec(schema);
 const db={prepare(sql){const stmt=sqlite.prepare(sql),at=(args)=>({async first(){return stmt.get(...args);},async run(){return stmt.run(...args);}});return {...at([]),bind(...args){return at(args);}};}};
 return {sqlite,db};
}
function post(){
 return new Request(origin+'/api/steps-review/participant/open',{method:'POST',headers:{
  'content-type':'application/json',origin,'sec-fetch-site':'same-origin','sec-fetch-mode':'cors','sec-fetch-dest':'empty',
  'x-dc-steps-review':'1',cookie:'__Host-dc_session='+sid},body:JSON.stringify({platform:'healthkit',confirmed:true})});
}
function handler(db,calls){
 return stepsReviewIngress({role:'participant',enabled:true,isolatedLab:true,origin,limit:stepsReviewRateLimit(db,'participant',secret,()=>120000),
  binding:{async open(){calls.push('rpc');return {ok:true,receipt:{code:'dcstepreview_'+'a'.repeat(64),expiresAt:Date.now()+60000}};}}});
}

test('misbound main app database denies review before RPC and never touches auth counters',async()=>{
 const {db,sqlite}=fixture(appSchema);
 try{
  const calls=[],response=await handler(db,calls)(post());
  assert.equal(response.status,503);
  assert.deepEqual(calls,[]);
  assert.deepEqual(sqlite.prepare('SELECT id,window_start,count FROM dc_auth_limits').all().map(r=>({...r})),[{id:'ordinary-auth',window_start:10,count:2}]);
 }finally{sqlite.close();}
});

test('misapplying the rate schema to the app DB also denies before either counter or RPC',async()=>{
 const {db,sqlite}=fixture(appSchema+rateSchema);
 try{
  const calls=[],response=await handler(db,calls)(post());
  assert.equal(response.status,503);assert.deepEqual(calls,[]);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM dc_steps_review_limits').get().n,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM dc_auth_limits').get().n,1);
 }finally{sqlite.close();}
});

test('dedicated rate-only schema permits review, enforces independent role limits and resets expired windows',async()=>{
 const {db,sqlite}=fixture(rateSchema);
 try{
  const calls=[],response=await handler(db,calls)(post());
  assert.equal(response.status,200);assert.deepEqual(calls,['rpc']);
  let now=120000;
  const participant=stepsReviewRateLimit(db,'participant',secret,()=>now);
  const operator=stepsReviewRateLimit(db,'operator',secret,()=>now);
  for(let i=0;i<9;i++)await participant(sid);
  await assert.rejects(participant(sid),e=>e.status===429);
  for(let i=0;i<6;i++)await operator(sid);
  await assert.rejects(operator(sid),e=>e.status===429);
  const rows=sqlite.prepare('SELECT id,window_start,count FROM dc_steps_review_limits ORDER BY id').all();
  assert.equal(rows.length,4);
  assert.ok(rows.every(r=>!r.id.includes(sid)));
  assert.ok(rows.some(r=>/^review-participant-session:[a-f0-9]{64}$/.test(r.id)&&r.count===11));
  assert.ok(rows.some(r=>/^review-operator-session:[a-f0-9]{64}$/.test(r.id)&&r.count===7));
  assert.deepEqual(sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(r=>r.name),['dc_steps_review_limits']);
  now+=60000;
  await participant(sid);await operator(sid);
  assert.ok(sqlite.prepare('SELECT count FROM dc_steps_review_limits').all().every(r=>r.count===1));
 }finally{sqlite.close();}
});

test('rate-only schema rejects raw sensitive identifiers and out-of-range counters',()=>{
 const {sqlite}=fixture(rateSchema);
 try{
  const put=sqlite.prepare('INSERT INTO dc_steps_review_limits VALUES (?,?,?)');
  for(const invalid of [sid,'review-participant-session:'+sid,'review-operator-session:'+'z'.repeat(64),'foreign-global'])
   assert.throws(()=>put.run(invalid,1,1));
  assert.throws(()=>put.run('review-participant-global',1,62));
  assert.throws(()=>put.run('review-participant-global',-1,1));
 }finally{sqlite.close();}
});
