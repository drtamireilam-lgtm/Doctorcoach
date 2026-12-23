// Offline, synthetic upgrade rehearsal. Never opens a real database or deploys.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {capturePreservation,verifyPreservation} from '../standalone/scripts/cardio-migration-preflight.mjs';

const migrations=new URL('../drizzle/',import.meta.url);
const standalone=new URL('../standalone/migrations/',import.meta.url);
const stepsFiles=['0100_steps_background_grants.sql','0101_steps_enrollments.sql','0102_steps_release_cancellations.sql'];
const names=dir=>readdirSync(dir).filter(f=>/^\d{4}_.*\.sql$/.test(f)).sort();
const apply=(db,dir,file)=>db.exec(readFileSync(new URL(file,dir),'utf8'));
const value=(db,sql,...params)=>Object.values(db.prepare(sql).get(...params))[0];
const date='2026-12-01T12:00:00Z';
const a='synthetic-upgrade-ios',b='synthetic-upgrade-android';
const hex=ch=>ch.repeat(64);

function seed(db){
 for(const [owner,platform,zone,n,email] of [
  [a,'healthkit','Asia/Jerusalem',4500,'synthetic-ios@example.invalid'],
  [b,'health_connect','America/New_York',6300,'synthetic-android@example.invalid'],
 ]){
  db.prepare('INSERT INTO dc_identity_principals(id,state,origin_issuer,origin_subject,created_at) VALUES(?,?,?,?,?)').run(owner,'active','synthetic-issuer',owner,1);
  db.prepare('INSERT INTO dc_identity_details(principal_id,email,display_name,legacy) VALUES(?,?,?,0)').run(owner,email,'Synthetic');
  db.prepare('INSERT INTO dc_auth_sessions(id_hash,issuer,subject,email,tokens_cipher,version,created_at,last_seen,expires_at) VALUES(?,?,?,?,?,3,1,2,999)').run(hex(owner===a?'a':'b'),'synthetic-issuer',owner,email,'synthetic-ciphertext');
  for(const consent of ['terms','privacy','health','team']) db.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run(owner+'-'+consent,owner,consent,'synthetic-revision',date);
  db.prepare('INSERT INTO activity_connections(id,owner_id,platform,generation,status,timezone,enabled,version,revision,payload_json,last_sync_at,created_at) VALUES(?,?,?,?,?,?,1,7,4,?,?,?)').run(owner+'-connection',owner,platform,owner+'-generation','connected',zone,JSON.stringify({synthetic:true,steps:n}),date,date);
  db.prepare('INSERT INTO activity_step_days(owner_id,connection_id,generation,activity_date,timezone,payload_json,revision) VALUES(?,?,?,?,?,?,4)').run(owner,owner+'-connection',owner+'-generation','2026-12-01',zone,JSON.stringify({synthetic:true,steps:n}));
  db.prepare('INSERT INTO activity_step_goals(owner_id,version,daily_target,weekly_target,author_id,author_role,effective_at) VALUES(?,2,8000,56000,?,?,?)').run(owner,owner,'owner',date);
  db.prepare('INSERT INTO activity_shares(owner_id,coach_email,steps,cardio,heart_rate,version,updated_at) VALUES(?,?,1,0,0,2,?)').run(owner,'synthetic-coach@example.invalid',date);
  db.prepare('INSERT INTO activity_cardio_weekly_goals(owner_id,week,cardio_sessions,cardio_minutes,author_id,author_role,effective_at) VALUES(?,?,3,90,?,?,?)').run(owner,'2026-W49',owner,'owner',date);
 }
 // A prior disconnected source must not become active or lose its history.
 db.prepare('INSERT INTO activity_connections(id,owner_id,platform,generation,status,timezone,enabled,version,revision,created_at,revoked_at) VALUES(?,?,?,?,?,?,0,3,2,?,?)').run(a+'-old',a,'healthkit','synthetic-old','disconnected','UTC',date,date);
 db.prepare('INSERT INTO activity_step_days(owner_id,connection_id,generation,activity_date,timezone,payload_json,revision) VALUES(?,?,?,?,?,?,2)').run(a,a+'-old','synthetic-old','2026-11-30','UTC',JSON.stringify({synthetic:true,steps:1100}));
}

function withBaseline(run){
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('PRAGMA foreign_keys=ON');
  // The real pre-steps migration corpus, plus the separate identity namespace.
  // Do not apply any steps migration until the existing rows are populated.
  for(const file of names(migrations).filter(f=>f<'0100_')) apply(db,migrations,file);
  for(const file of names(standalone)) apply(db,standalone,file);
  seed(db);
  assert.equal(value(db,'SELECT COUNT(*) FROM activity_step_days'),3);
  assert.equal(value(db,'SELECT COUNT(*) FROM dc_auth_sessions'),2);
  assert.equal(value(db,"SELECT COUNT(*) FROM sqlite_master WHERE name IN ('activity_background_grants','activity_steps_enrollments','activity_steps_release_cancellations')"),0);
  return run(db,capturePreservation(db));
 }finally{db.close();}
}

function atomicApply(db,file){
 db.exec('BEGIN');
 try{apply(db,migrations,file);db.exec('COMMIT');}
 catch(e){db.exec('ROLLBACK');throw e;}
}

function insertGrant(db,owner,platform,hash,enrollment){
 const values=[owner,hash,hex(owner===a?'a':'b'),owner+'-connection',owner+'-generation',platform,'steps-background-v1',5,50];
 if(enrollment===undefined) db.prepare('INSERT INTO activity_background_grants(owner_id,token_hash,session_hash,connection_id,generation,platform,consent_revision,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)').run(...values);
 else db.prepare('INSERT INTO activity_background_grants(owner_id,token_hash,session_hash,connection_id,generation,platform,consent_revision,created_at,expires_at,enrollment_id) VALUES(?,?,?,?,?,?,?,?,?,?)').run(...values,enrollment);
}

test('steps-only 0100–0102 upgrade preserves populated pre-steps app/identity rows and all prior schema objects',()=>withBaseline((db,before)=>{
 for(const file of stepsFiles){
  atomicApply(db,file);
  verifyPreservation(db,before);
 }
 for(const table of ['activity_background_grants','activity_steps_enrollments','activity_steps_release_cancellations']) assert.equal(value(db,'SELECT COUNT(*) FROM '+table),0);
 assert.equal(value(db,"SELECT COUNT(*) FROM activity_connections WHERE enabled=1 AND status='connected' AND version=7 AND revision=4"),2);
 assert.equal(value(db,"SELECT COUNT(*) FROM activity_connections WHERE enabled=0 AND status='disconnected'"),1);
 assert.equal(value(db,"SELECT COUNT(*) FROM sqlite_master WHERE type='index' AND name='activity_steps_release_cancellations_expiry'"),1);
}));

test('resuming a partial 0100 upgrade to 0101 intentionally retires old grants, not observations or account state',()=>withBaseline((db,before)=>{
 atomicApply(db,stepsFiles[0]);
 insertGrant(db,a,'healthkit',hex('c'));
 insertGrant(db,b,'health_connect',hex('d'));
 assert.equal(value(db,'SELECT COUNT(*) FROM activity_background_grants'),2);
 atomicApply(db,stepsFiles[1]);
 assert.equal(value(db,'SELECT COUNT(*) FROM activity_background_grants'),0);
 verifyPreservation(db,before);
 atomicApply(db,stepsFiles[2]);
 verifyPreservation(db,before);
}));

test('upgraded triggers retire only the affected owner; cancellation table retains only opaque expiry metadata',()=>withBaseline((db)=>{
 for(const file of stepsFiles)atomicApply(db,file);
 for(const [owner,platform,x,y,hash] of [[a,'healthkit','A','B','c'],[b,'health_connect','C','D','d']]){
  db.prepare('INSERT INTO activity_steps_enrollments(id,owner_id,session_hash,connection_id,generation,platform,public_x,public_y,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(owner+'-pin',owner,hex(owner===a?'a':'b'),owner+'-connection',owner+'-generation',platform,x.repeat(43),y.repeat(43),5,50);
  insertGrant(db,owner,platform,hex(hash),owner+'-pin');
 }
 // The SQL fixture uses synthetic opaque coordinates to exercise triggers only;
 // actual curve-point validation belongs to existing server/native proof tests.
 const otherBefore=db.prepare('SELECT * FROM activity_connections WHERE owner_id=?').all(b);
 const observationsBefore=db.prepare('SELECT * FROM activity_step_days ORDER BY owner_id,connection_id').all();
 db.prepare('UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id=?').run(a,'health');
 assert.equal(value(db,'SELECT COUNT(*) FROM activity_steps_enrollments WHERE owner_id=?',a),0);
 assert.equal(value(db,'SELECT COUNT(*) FROM activity_background_grants WHERE owner_id=?',a),0);
 assert.equal(value(db,'SELECT COUNT(*) FROM activity_background_grants WHERE owner_id=?',b),1);
 assert.deepEqual(db.prepare('SELECT * FROM activity_connections WHERE owner_id=?').all(b),otherBefore);
 db.prepare("UPDATE activity_connections SET status='disconnected' WHERE owner_id=? AND enabled=1").run(b);
 assert.equal(value(db,'SELECT COUNT(*) FROM activity_steps_enrollments'),0);
 assert.equal(value(db,'SELECT COUNT(*) FROM activity_background_grants'),0);
 assert.deepEqual(db.prepare('SELECT * FROM activity_step_days ORDER BY owner_id,connection_id').all(),observationsBefore);
 assert.deepEqual(db.prepare('PRAGMA table_info(activity_steps_release_cancellations)').all().map(c=>c.name),['token_hash','expires_at']);
 assert.throws(()=>db.prepare('INSERT INTO activity_steps_release_cancellations VALUES(?,?)').run('z'.repeat(64),100),/CHECK/);
 assert.throws(()=>db.prepare('INSERT INTO activity_steps_release_cancellations VALUES(?,?)').run(hex('f'),0),/CHECK/);
 db.prepare('INSERT INTO activity_steps_release_cancellations VALUES(?,?)').run(hex('f'),100);
 assert.equal(value(db,'SELECT COUNT(*) FROM activity_steps_release_cancellations'),1);
 assert.equal(value(db,'PRAGMA integrity_check'),'ok');
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
}));
