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

test('unknown user schema objects deny review before rate writes or RPC, including late schema drift',async()=>{
 for(const ddl of [
  'CREATE TABLE other_tenant_records (synthetic INTEGER)',
  'CREATE VIEW unexpected_view AS SELECT id FROM dc_steps_review_limits',
  'CREATE INDEX unexpected_index ON dc_steps_review_limits(window_start)',
  "CREATE TRIGGER unexpected_trigger AFTER INSERT ON dc_steps_review_limits BEGIN UPDATE dc_steps_review_limits SET count=2 WHERE id=NEW.id; END",
 ]){
  const {db,sqlite}=fixture(rateSchema);
  try{
   const calls=[],handle=handler(db,calls);
   assert.equal((await handle(post())).status,200);
   const prior=sqlite.prepare('SELECT * FROM dc_steps_review_limits ORDER BY id').all();
   sqlite.exec(ddl);
   assert.equal((await handle(post())).status,503,ddl);
   assert.deepEqual(calls,['rpc'],ddl);
   assert.deepEqual(sqlite.prepare('SELECT * FROM dc_steps_review_limits ORDER BY id').all(),prior,ddl);
  }finally{sqlite.close();}
 }
});

test('uninitialized and incomplete rate schema deny before RPC',async()=>{
 for(const schema of ['', 'CREATE VIEW dc_steps_review_limits AS SELECT 1 AS count',
  'CREATE TABLE dc_steps_review_limits(id TEXT,window_start INTEGER,count INTEGER)']){
  const {db,sqlite}=fixture(schema);
  try{
   const calls=[];
   assert.equal((await handler(db,calls)(post())).status,503,schema);
   assert.deepEqual(calls,[]);
  }finally{sqlite.close();}
 }
});

test('known object names with a different table definition deny review before counters or RPC',async()=>{
 const variants=[
  'CREATE TABLE dc_steps_review_limits(id TEXT PRIMARY KEY NOT NULL,window_start INTEGER NOT NULL,count INTEGER NOT NULL)',
  rateSchema.replace('CHECK (count BETWEEN 1 AND 61)','CHECK (count BETWEEN 1 AND 6000)'),
  rateSchema.replace('count INTEGER NOT NULL CHECK (count BETWEEN 1 AND 61),','count INTEGER NOT NULL CHECK (count BETWEEN 1 AND 61),synthetic_extra TEXT,'),
 ];
 for(const schema of variants){
  const {db,sqlite}=fixture(schema);
  try{
   const calls=[],handle=handler(db,calls);
   assert.equal((await handle(post())).status,503,schema);
   assert.deepEqual(calls,[]);
   assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM dc_steps_review_limits').get().n,0);
  }finally{sqlite.close();}
 }
});

test('late column drift denies without writing counters or reaching RPC',async()=>{
 const {db,sqlite}=fixture(rateSchema);
 try{
  const calls=[],handle=handler(db,calls);
  assert.equal((await handle(post())).status,200);
  sqlite.exec('ALTER TABLE dc_steps_review_limits ADD COLUMN synthetic_extra TEXT');
  const prior=sqlite.prepare('SELECT * FROM dc_steps_review_limits ORDER BY id').all();
  assert.equal((await handle(post())).status,503);
  assert.deepEqual(calls,['rpc']);
  assert.deepEqual(sqlite.prepare('SELECT * FROM dc_steps_review_limits ORDER BY id').all(),prior);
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

// Exact provider-owned DDL observed using the Cloudflare REST schema API on
// the newly created dedicated steps rate D1, not a fabricated app table.
const observedRemoteMetadata="CREATE TABLE _cf_KV (\n        key TEXT PRIMARY KEY,\n        value BLOB\n      ) WITHOUT ROWID";
test('exact observed remote provider metadata does not block the canonical rate-only schema',async()=>{
 const {db,sqlite}=fixture(observedRemoteMetadata+';'+rateSchema);
 try{
  const calls=[];
  assert.equal((await handler(db,calls)(post())).status,200);
  assert.deepEqual(calls,['rpc']);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM _cf_KV').get().n,0);
  assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM dc_steps_review_limits').get().n,2);
 }finally{sqlite.close();}
});
test('lookalike remote metadata definitions or additional provider-prefixed tables deny review',async()=>{
 for(const ddl of [
  'CREATE TABLE _cf_KV (synthetic TEXT)',
  observedRemoteMetadata.replace('value BLOB','value TEXT'),
  observedRemoteMetadata.replace('value BLOB','value BLOB, synthetic TEXT'),
  observedRemoteMetadata+'; CREATE TABLE _cf_unexpected (synthetic INTEGER)',
 ]){
  const {db,sqlite}=fixture(ddl+';'+rateSchema);
  try{
   const calls=[];
   assert.equal((await handler(db,calls)(post())).status,503,ddl);
   assert.deepEqual(calls,[]);
   assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM dc_steps_review_limits').get().n,0);
  }finally{sqlite.close();}
 }
});
