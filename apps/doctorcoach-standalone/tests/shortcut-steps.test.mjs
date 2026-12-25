import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {issueShortcut,receiveShortcut,shortcutOrigin} from '../lib/shortcut-steps.ts';
import {activityStore} from '../lib/activity-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const request=(key,body,headers={})=>new Request(shortcutOrigin+'/shortcuts/steps',{method:'POST',headers:{'content-type':'application/json','X-DoctorCoach-Key':key,...headers},body:JSON.stringify(body)});
function fixture(t){
 const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
 sql.exec('CREATE TABLE dc_identity_principals(id TEXT,state TEXT);CREATE TABLE account_deletions(user_id TEXT);CREATE TABLE dc_managed_users(user_id TEXT,status TEXT);CREATE TABLE user_consents(user_id TEXT,consent_id TEXT,revision TEXT,accepted INTEGER,created_at TEXT);');
 for(const f of ['0056_activity','0099_activity_foreground_consent'])sql.exec(readFileSync(new URL('../drizzle/'+f+'.sql',import.meta.url),'utf8'));
 sql.exec("INSERT INTO dc_identity_principals VALUES('a','active')");
 for(const c of ['terms','privacy','health','team'])sql.prepare('INSERT INTO user_consents VALUES(?,?,?,1,?)').run('a',c,CONSENT_REVISION,'2026-01-01');
 const db={prepare(q){return {bind(...v){const stmt=sql.prepare(q);return {first:async()=>stmt.get(...v)??null,all:async()=>({results:stmt.all(...v)}),run:()=>({results:stmt.all(...v)})}}}},async batch(parts){sql.exec('BEGIN');try{const ret=parts.map(s=>s.run());sql.exec('COMMIT');return ret;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const issue=(opts={})=>issueShortcut(db,'a',{accountScope:'a',timezone:'UTC',consent:true,expectedSource:null,...opts});
 const user={userId:'a',email:'a@example.test'};
 const send=(key,b,headers)=>receiveShortcut(db,request(key,{steps:1250,date:new Date().toISOString().slice(0,10),...b},headers));
 return {db,sql,issue,send,user};
}
test('Shortcuts limits input to this owner, date and daily total and disconnect immediately stops collection',async t=>{
 const {db,sql,user,issue,send}=fixture(t);
 await assert.rejects(issue({consent:false}));await assert.rejects(issue({accountScope:'b'}));
 const {key}=await issue();assert.ok(!sql.prepare('select payload_json from activity_connections').get().payload_json.includes(key));
 for(const b of [{steps:-1},{steps:null},{steps:1.2},{date:'2001-10-14'},{owner:'b'},{pulse:78}])assert.equal((await send(key,b)).status,400);
 assert.equal((await send(key,{}, {cookie:'no=1'})).status,403);
 assert.equal((await send(key+'x')).status,403);
 assert.equal((await send(key)).status,200);
 const get=()=>activityStore(db).foregroundFeed(user);
 assert.equal((await get()).summary.today,1250);
 sql.exec('UPDATE activity_connections SET last_sync_at=NULL');
 assert.equal((await send(key,{steps:1400})).status,200);
 const f=await get();assert.equal(f.summary.today,1400);assert.equal(f.days.length,1);
 const {id,generation,version}=f.connection;
 const next=await issue({expectedSource:{id,generation,version}});
 assert.equal((await send(key)).status,403);
 await activityStore(db).mutateForeground(user,{action:'disconnect',accountScope:'a',connectionId:id,generation});
 assert.equal((await send(next.key)).status,403);
});
test('Shortcuts cannot persist a delayed write after revocation, deletion, account disablement or grant expiry',async t=>{
 for(const change of ["UPDATE user_consents SET accepted=0;UPDATE user_consents SET accepted=1","INSERT INTO account_deletions VALUES('a')","UPDATE dc_identity_principals SET state='blocked'","INSERT INTO dc_managed_users VALUES('a','inactive')","UPDATE activity_connections SET payload_json=json_set(payload_json,'$.expires',0)"]){
  const {issue,send,sql}=fixture(t);const {key}=await issue();sql.exec(change);
  assert.notEqual((await send(key)).status,200);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM activity_step_days').get().n,0);
 }
});
