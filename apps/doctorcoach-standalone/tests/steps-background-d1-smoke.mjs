import {createRequire} from 'node:module';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {authStore} from '../standalone/auth-store.ts';
import {authGateway,sessionCookie} from '../standalone/gateway.ts';
import {stepsGrantStore} from '../standalone/steps-grants.ts';
import {stepsEnrollmentStore} from '../standalone/steps-enrollments.ts';
import {activityStore} from '../lib/activity-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
import {digest} from '../standalone/crypto.ts';
import {syntheticStepsOperator} from './steps-operator-fixture.mjs';
import {createStepsOperatorSigner} from '../standalone/steps-operator-signer.ts';

// Manual integration smoke, intentionally not part of the fast SQLite test glob.
 // node --experimental-strip-types tests/steps-background-d1-smoke.mjs
 // Creates a fresh disposable local D1 and uses the app's pinned Wrangler runtime.
const require=createRequire(import.meta.url),wranglerPkg=require.resolve('wrangler/package.json');
const {Miniflare}=createRequire(wranglerPkg)('miniflare');
const root=mkdtempSync(join(tmpdir(),'dc-steps-d1-')),config=join(root,'wrangler.json'),persist=join(root,'persist');
const databaseId='22222222-2222-4222-8222-222222222222';
const migrations=fileURLToPath(new URL('../drizzle/',import.meta.url));
const identity=fileURLToPath(new URL('../standalone/migrations/0001_identity.sql',import.meta.url));
const wrangler=join(dirname(wranglerPkg),'bin/wrangler.js');
writeFileSync(config,JSON.stringify({name:'dc-steps-snapshot-synthetic-local',compatibility_date:'2026-05-01',d1_databases:[{binding:'DB',database_name:'snapshot-synthetic',database_id:databaseId,migrations_dir:migrations}]}));
function localD1(args){
 const r=spawnSync(process.execPath,[wrangler,'d1',...args,'--config',config,'--local','--persist-to',persist],{encoding:'utf8',env:{...process.env,WRANGLER_SEND_METRICS:'false'},timeout:180000,maxBuffer:8*1024*1024});
 if(r.status!==0)throw Error('Synthetic local D1 setup failed: '+(r.stderr||r.error||r.status));
}
let mf;
try{
 localD1(['migrations','apply','DB']);
 localD1(['execute','DB','--file',identity]);
 mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("synthetic local only")}}',compatibilityDate:'2026-05-01',d1Databases:{DB:databaseId},d1Persist:join(persist,'v3','d1')});
 const db=await mf.getD1Database('DB');
 assert.equal((await db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name IN ('activity_background_grants','dc_identity_principals')").first()).n,2);
 const tokens=new Map(),provider={issuer:'https://synthetic.example.test/auth/v1',async send(){},async verify(email){
  const value={access_token:crypto.randomUUID(),refresh_token:crypto.randomUUID(),expires_at:Date.now()+300000};
  tokens.set(value.access_token,{claims:{issuer:this.issuer,subject:crypto.randomUUID(),authenticatedAt:Date.now(),expiresAt:value.expires_at},email});return value;
 },async authenticate(token){return tokens.get(token)??null;},async refresh(){throw Error('not needed');},async logout(token){tokens.delete(token);}};
 const settings={origin:'https://synthetic.example.test',legacyIssuer:'synthetic-old',encryptionKey:Buffer.alloc(32,7).toString('base64'),allowNewAccounts:true,reservedEmails:[]};
 const auth=authStore(db,provider,settings);
 const activity=activityStore(db),grants=stepsGrantStore(db,auth,false);
 async function fixture(platform){
  const email=crypto.randomUUID()+'@example.test',challenge=await auth.send(email,email),s=await auth.verify(challenge.challenge,'123456'),owner=await auth.register(s.sid);
  for(const id of ['terms','privacy','health','team'])await db.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').bind(crypto.randomUUID(),owner.userId,id,CONSENT_REVISION,'2026-01-01').run();
  const c=(await activity.mutate(owner,{action:'connect',accountScope:owner.userId,consent:true,platform,timezone:'UTC'})).connection;
  await db.prepare("UPDATE activity_connections SET status='connected' WHERE id=?").bind(c.id).run();
  const req={connectionId:c.id,generation:c.generation,version:c.version,consent:true,consentRevision:'steps-background-v1'};
  return {owner,c,grant:await grants.issue(s.sid,req),sid:s.sid,req};
 }
 const a=await fixture('healthkit'),b=await fixture('health_connect');
 const day=(steps,date,android=false)=>({date,timezone:'UTC',startAt:date+'T00:00:00.000Z',endAt:new Date(Date.parse(date+'T00:00:00.000Z')+86400000).toISOString(),steps,observedAt:new Date(Date.parse(date+'T00:00:00.000Z')+86400000).toISOString(),partial:false,method:android?'health_connect_aggregate':'healthkit_cumulative',provenance:[android?'health-connect:platform-aggregate':'healthkit:platform-aggregate']});
 const first={revision:1,timezone:'UTC',days:[day(100,'2026-10-24'),day(null,'2026-10-25')]};
 assert.deepEqual(await grants.syncSnapshot(a.grant.token,first),{revision:1});
 let saved=(await activity.feed(a.owner));assert.equal(saved.days.length,2);assert.equal(saved.days[0].steps,null);
 assert.deepEqual(await grants.syncSnapshot(a.grant.token,first),{revision:1});assert.deepEqual(await activity.feed(a.owner),saved);
 await assert.rejects(grants.syncSnapshot(a.grant.token,{...first,days:[day(999,'2026-10-24')]}));
 await assert.rejects(grants.syncSnapshot(a.grant.token,{...first,ownerId:b.owner.userId}));
 assert.equal((await activity.feed(b.owner)).days.length,0);
 const android={revision:1,timezone:'UTC',days:[day(200,'2026-10-24',true)]};
 assert.deepEqual(await grants.syncSnapshot(b.grant.token,android),{revision:1});assert.equal((await activity.feed(b.owner)).days[0].steps,200);
 const lower={revision:2,timezone:'UTC',days:[day(0,'2026-10-24')]};
 assert.deepEqual(await grants.syncSnapshot(a.grant.token,lower),{revision:2});assert.equal((await activity.feed(a.owner)).days.find(d=>d.date==='2026-10-24').steps,0);
 // A separate synthetic owner exercises the background calendar envelope
 // against the real D1 transaction without disturbing later fixture revisions.
 const traveler=await fixture('healthkit');
 const fall={...day(777,'2026-10-25'),timezone:'Asia/Jerusalem',startAt:'2026-10-24T21:00:00.000Z',
  endAt:'2026-10-25T22:00:00.000Z',observedAt:'2026-10-26T12:00:00.000Z'};
 const spring={...day(123,'2026-03-27'),timezone:'Asia/Jerusalem',startAt:'2026-03-26T22:00:00.000Z',
  endAt:'2026-03-27T21:00:00.000Z',observedAt:'2026-03-27T21:00:00.000Z'};
 const emptyTraveler=await activity.feed(traveler.owner),travelerOtherBefore=await activity.feed(b.owner);
 for(const invalid of [
  {revision:1,timezone:'UTC',days:[fall]},
  {revision:1,timezone:'Asia/Jerusalem',days:[day(1,'2026-10-24'),fall]},
  {revision:1,timezone:'UTC',days:Array.from({length:8},(_,i)=>day(i,'2026-10-'+(20+i)))},
  {revision:1,timezone:'UTC',days:[day(1,'2026-10-18'),day(2,'2026-10-25')]},
 ]){
  await assert.rejects(grants.syncSnapshot(traveler.grant.token,invalid),e=>e.status===400);
  assert.deepEqual(await activity.feed(traveler.owner),emptyTraveler);
 }
 assert.deepEqual(await grants.syncSnapshot(traveler.grant.token,{revision:1,timezone:'Asia/Jerusalem',days:[spring]}),{revision:1});
 assert.deepEqual(await grants.syncSnapshot(traveler.grant.token,{revision:2,timezone:'UTC',days:[day(444,'2026-10-25')]}),{revision:2});
 const travel={revision:3,timezone:'Asia/Jerusalem',days:[fall]};
 assert.deepEqual(await grants.syncSnapshot(traveler.grant.token,travel),{revision:3});
 const moved=await activity.feed(traveler.owner);
 assert.equal(moved.connection.timezone,'Asia/Jerusalem');
 assert.deepEqual(moved.days.filter(d=>d.date===fall.date).map(d=>d.steps),[777]);
 assert.deepEqual(await grants.syncSnapshot(traveler.grant.token,travel),{revision:3});
 assert.deepEqual(await activity.feed(traveler.owner),moved);
 assert.deepEqual(await activity.feed(b.owner),travelerOtherBefore);
 console.log('Synthetic D1 reporting envelope: four invalid windows unchanged; 23/25-hour DST, zone change, exact replay and owner isolation passed.');
 // Foreground app-open and background delivery share the same actual
 // D1 freshness predicate. Exercise both directions + a race after a
 // foreground connection read and before its atomic write.
 for(const platform of ['healthkit','health_connect']){
  const f=await fixture(platform),isAndroid=platform==='health_connect';
  const latest={...day(500,'2026-10-24',isAndroid),observedAt:'2026-10-26T12:00:00.000Z'};
  const base={action:'sync',accountScope:f.owner.userId,connectionId:f.c.id,generation:f.c.generation,timezone:'UTC'};
  assert.deepEqual(await grants.syncSnapshot(f.grant.token,{revision:1,timezone:'UTC',days:[latest]}),{revision:1});
  const before=await activity.feed(f.owner),other=await activity.feed(b.owner);
  // A browser-zone change cannot stamp the captured UTC observation with
  // another zone or alter the connection/other owner's data.
  await assert.rejects(activity.mutate(f.owner,{...base,revision:2,timezone:'Asia/Jerusalem',days:[latest]}),e=>e.status===400);
  assert.deepEqual(await activity.feed(f.owner),before);assert.deepEqual(await activity.feed(b.owner),other);
  const ny=(date)=>({...day(999,date,isAndroid),timezone:'America/New_York',startAt:date+'T04:00:00.000Z',
   endAt:new Date(Date.parse(date+'T04:00:00.000Z')+86400000).toISOString(),observedAt:'2026-10-26T11:59:59.999Z'});
  for(const stale of [
   {...base,revision:2,days:[{...latest,steps:999,observedAt:'2026-10-26T11:59:59.999Z'}]},
   {...base,revision:2,timezone:'America/New_York',days:[ny('2026-10-24')]},
   {...base,revision:2,timezone:'America/New_York',days:[ny('2026-10-23')]},
  ]){
   await assert.rejects(activity.mutate(f.owner,stale),e=>e.status===409);
   assert.deepEqual(await activity.feed(f.owner),before);
  }
  let winner;
  const raced=activityStore({prepare:db.prepare.bind(db),async batch(statements){
   assert.deepEqual(await grants.syncSnapshot(f.grant.token,{revision:2,timezone:'UTC',
    days:[{...latest,steps:450,observedAt:'2026-10-26T13:00:00.000Z'}]}),{revision:2});
   winner=await activity.feed(f.owner);
   return db.batch(statements);
  }});
  await assert.rejects(raced.mutate(f.owner,{...base,revision:3,days:[{...latest,steps:800,observedAt:'2026-10-26T12:30:00.000Z'}]}),e=>e.status===409);
  assert.deepEqual(await activity.feed(f.owner),winner);
  const fresh={...base,revision:3,days:[{...latest,steps:400,observedAt:'2026-10-26T13:00:00.001Z'}]};
  const updated=await activity.mutate(f.owner,fresh);
  assert.equal(updated.days[0].steps,400);
  assert.deepEqual(await activity.mutate(f.owner,fresh),updated);
  await assert.rejects(grants.syncSnapshot(f.grant.token,{revision:4,timezone:'UTC',days:[latest]}),e=>e.status===409);
  assert.deepEqual(await activity.feed(f.owner),updated);
  assert.deepEqual(await activity.feed(b.owner),other);
 }
 console.log('Synthetic D1 shared freshness: both platforms, background-to-foreground and reverse stale denial, concurrent winning update, exact replay and owner isolation passed.');
 // Foreground collection must fail closed on current app consent even
 // at the actual D1 write boundary, not just an initial application check.
 for(const platform of ['healthkit','health_connect']){
  const f=await fixture(platform),other=await activity.feed(b.owner),sample=day(123,'2026-10-24',platform==='health_connect');
  const p={action:'sync',accountScope:f.owner.userId,connectionId:f.c.id,generation:f.c.generation,revision:1,timezone:'UTC',days:[sample]};
  const prior=await activity.mutate(f.owner,p);
  await assert.rejects(activity.mutate(f.owner,{...p,revision:2,days:[{...sample,steps:null}]}),e=>e.status===409);
  assert.deepEqual(await activity.feed(f.owner),prior);
  for(const operation of ['connect','sync']){
   const before=await activity.feed(f.owner);
   const raced=activityStore({prepare:db.prepare.bind(db),async batch(statements){
    await db.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").bind(f.owner.userId).run();
    return db.batch(statements);
   }});
   const request=operation==='connect'?{action:'connect',accountScope:f.owner.userId,consent:true,platform:platform==='healthkit'?'health_connect':'healthkit',timezone:'UTC'}:
    {...p,revision:2,days:[{...sample,steps:999}]};
   await assert.rejects(raced.mutate(f.owner,request),e=>e.status===403);
   const after=await activity.feed(f.owner);
   assert.equal(after.connection.id,before.connection.id);assert.equal(after.connection.status,before.connection.status);
   assert.equal(after.connection.revision,before.connection.revision);assert.equal(after.connection.lastSyncAt,before.connection.lastSyncAt);
   assert.deepEqual(after.days,before.days);
   assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_connections WHERE owner_id=?').bind(f.owner.userId).first()).n,1);
   await assert.rejects(activity.mutate(f.owner,p),e=>e.status===403);
   await db.prepare("UPDATE user_consents SET accepted=1 WHERE user_id=? AND consent_id='health'").bind(f.owner.userId).run();
   await assert.rejects(grants.syncSnapshot(f.grant.token,{revision:2,timezone:'UTC',days:[sample]}),e=>e.status===401);
  }
  // After new explicit app consent, a fresh valid zero is a successful read.
  const updated=await activity.mutate(f.owner,{...p,revision:2,days:[{...sample,steps:0}]});
  assert.equal(updated.days[0].steps,0);assert.deepEqual(await activity.feed(b.owner),other);
 }
 console.log('Synthetic D1 foreground consent: both platforms, atomic connect/sync denial on withdrawal, all-null rejection, old grant revoked, fresh zero after reconsent and owner isolation passed.');
 // Full migration set: the pre-OS-read source version must survive only
 // until a new consent or read-status transition, even if reconsent has
 // completed before the delayed HTTP snapshot arrives.
 for(const platform of ['healthkit','health_connect']){
  const f=await fixture(platform),other=await activity.feed(b.owner);
  const sample=day(123,'2026-10-24',platform==='health_connect');
  let before=await activity.foregroundFeed(f.owner);
  const base={action:'sync',accountScope:f.owner.userId,connectionId:before.connection.id,generation:before.connection.generation,timezone:'UTC'};
  assert.equal(before.collectionAllowed,true);
  await assert.rejects(activity.mutateForeground(f.owner,{...base,revision:1,days:[sample]}),e=>e.status===400);
  let req={...base,version:before.connection.version,revision:1,days:[sample]};
  const first=await activity.mutateForeground(f.owner,req);
  assert.deepEqual(await activity.mutateForeground(f.owner,req),first);
  for(const transition of ['permission-loss','reconsent']){
   before=await activity.foregroundFeed(f.owner);
   req={...base,version:before.connection.version,revision:before.connection.revision+1,days:[{...sample,steps:999}]};
   if(transition==='permission-loss')await activity.mutateForeground(f.owner,{...base,action:'read-status',version:before.connection.version,status:'no-readable-data'});
   else {
    // Real D1 triggers invalidate the version through both consent changes.
    for(const accepted of [0,1]){
     await db.prepare("UPDATE user_consents SET accepted=? WHERE user_id=? AND consent_id='health'").bind(accepted,f.owner.userId).run();
     assert.equal((await activity.foregroundFeed(f.owner)).collectionAllowed,!!accepted);
    }
   }
   const changed=await activity.foregroundFeed(f.owner);
   await assert.rejects(activity.mutateForeground(f.owner,req),e=>e.status===409);
   assert.deepEqual(await activity.foregroundFeed(f.owner),changed);
   assert.equal((await activity.mutateForeground(f.owner,{...req,version:changed.connection.version,days:[{...sample,steps:0}]})).days[0].steps,0);
  }
  before=await activity.foregroundFeed(f.owner);
  const source={id:before.connection.id,generation:before.connection.generation,version:before.connection.version};
  const rotate={action:'connect',accountScope:f.owner.userId,expectedSource:source,consent:true,platform,timezone:'UTC'};
  // Force a disconnect between the store's initial consent read and its
  // atomic rotation. Neither UPDATE nor INSERT may restore the old source.
  const raced=activityStore({prepare:db.prepare.bind(db),async batch(statements){
   await activity.mutateForeground(f.owner,{action:'disconnect',accountScope:f.owner.userId,connectionId:source.id,generation:source.generation});
   return db.batch(statements);
  }});
  await assert.rejects(raced.mutateForeground(f.owner,rotate),e=>e.status===409);
  const disconnected=await activity.foregroundFeed(f.owner);
  assert.equal(disconnected.connection.status,'disconnected');
  await assert.rejects(activity.mutateForeground(f.owner,rotate),e=>e.status===409);
  const replacement=await activity.mutateForeground(f.owner,{...rotate,expectedSource:{...source,version:disconnected.connection.version}});
  assert.notEqual(replacement.connection.id,source.id);
  // Active source rotation uses changes() from the atomic UPDATE in real D1.
  const next=replacement.connection;
  const rotated=await activity.mutateForeground(f.owner,{...rotate,expectedSource:{id:next.id,generation:next.generation,version:next.version}});
  assert.notEqual(rotated.connection.id,next.id);
  assert.deepEqual(await activity.feed(b.owner),other);
 }
 console.log('Synthetic D1 public pre-read version: both platforms, missing/stale denial after completed permission/consent transitions, no-op ACK, fresh zero, concurrent disconnect, CAS rotation, owner isolation passed.');
 // Deliberately interleave a second request after the real D1 day rows
 // have been fetched. The original read must not reveal a retired source,
 // nor combine an old source version with new/old day rows as current.
 for(const platform of ['healthkit','health_connect']){
  const f=await fixture(platform),other=await activity.feed(b.owner);
  const sample=day(123,'2026-10-24',platform==='health_connect');
  const base={action:'sync',accountScope:f.owner.userId,connectionId:f.c.id,generation:f.c.generation,timezone:'UTC'};
  let current=await activity.foregroundFeed(f.owner);
  current=await activity.mutateForeground(f.owner,{...base,version:current.connection.version,revision:1,days:[sample]});
  for(const transition of ['revision','disconnect']){
   const before=current;
   let fired=false;
   const raced=activityStore({prepare(query){
    const st=db.prepare(query);
    if(query.startsWith('SELECT payload_json FROM activity_step_days'))return {bind(...args){const bound=st.bind(...args);return {async all(){
     const rows=await bound.all();assert.equal(fired,false);fired=true;
     if(transition==='revision')await activity.mutateForeground(f.owner,{...base,version:before.connection.version,revision:2,days:[{...sample,steps:321}]});
     else await activity.mutateForeground(f.owner,{action:'disconnect',accountScope:f.owner.userId,connectionId:f.c.id,generation:f.c.generation});
     return rows;
    }};}};
    return st;
   }});
   await assert.rejects(raced.foregroundFeed(f.owner),e=>e.status===409&&e.message==='Activity source changed during read');
   assert.equal(fired,true);current=await activity.foregroundFeed(f.owner);
   if(transition==='revision'){assert.equal(current.connection.revision,2);assert.equal(current.days[0].steps,321);}
   else {assert.equal(current.connection.status,'disconnected');assert.deepEqual(current.days,[]);}
   assert.deepEqual(await activity.feed(b.owner),other);
  }
 }
 console.log('Synthetic D1 feed read fence: concurrent replacement revision and disconnect on both platforms, fresh read recovery and other owner isolation passed.');
 // A later revision cannot disguise a stale observation or reset the
 // reporting timezone. All reads and writes use this actual local D1.
 for(const stale of [
  {revision:4,timezone:'Asia/Jerusalem',days:[{...fall,steps:999,observedAt:'2026-10-26T11:59:59.999Z'}]},
  {revision:4,timezone:'UTC',days:[day(999,'2026-10-25')]},
  {revision:4,timezone:'UTC',days:[day(999,'2026-10-23')]},
 ]){
  await assert.rejects(grants.syncSnapshot(traveler.grant.token,stale),e=>e.status===409);
  assert.deepEqual(await activity.feed(traveler.owner),moved);
  assert.deepEqual(await activity.feed(b.owner),travelerOtherBefore);
 }
 const corrected={revision:4,timezone:'Asia/Jerusalem',days:[{...fall,steps:700,observedAt:'2026-10-26T12:00:00.001Z'}]};
 assert.deepEqual(await grants.syncSnapshot(traveler.grant.token,corrected),{revision:4});
 const travelerCorrected=await activity.feed(traveler.owner);
 assert.deepEqual(travelerCorrected.days.filter(d=>d.date===fall.date).map(d=>d.steps),[700]);
 assert.deepEqual(await grants.syncSnapshot(traveler.grant.token,corrected),{revision:4});
 assert.deepEqual(await activity.feed(traveler.owner),travelerCorrected);
 console.log('Synthetic D1 stale queue: same day, cross-zone, disjoint-zone denial, fresh downward correction and exact retry passed.');
 // Both native calendar formats must pass the same actual snapshot store.
 // Use historical synthetic dates so results don't depend on runner clock.
 for(const platform of ['healthkit','health_connect']){
  const f=await fixture(platform),otherBefore=await activity.feed(b.owner);
  const civil=(date,zone,startAt,endAt)=>({...day(123,date,platform==='health_connect'),timezone:zone,startAt,endAt,observedAt:endAt});
  const apia='Pacific/Apia',prior=civil('2011-12-29',apia,'2011-12-29T10:00:00.000Z','2011-12-30T10:00:00.000Z'),
   next=civil('2011-12-31',apia,'2011-12-30T10:00:00.000Z','2011-12-31T10:00:00.000Z');
  assert.deepEqual(await grants.syncSnapshot(f.grant.token,{revision:1,timezone:apia,days:[prior,next]}),{revision:1});
  assert.deepEqual((await activity.feed(f.owner)).days.map(d=>d.date),['2011-12-31','2011-12-29']);
  const zone='America/Santiago',before=civil('2025-09-06',zone,'2025-09-06T04:00:00.000Z','2025-09-07T04:00:00.000Z'),
   gap=civil('2025-09-07',zone,'2025-09-07T04:00:00.000Z','2025-09-08T03:00:00.000Z'),
   after=civil('2025-09-08',zone,'2025-09-08T03:00:00.000Z','2025-09-09T03:00:00.000Z');
  const snapshot={revision:2,timezone:zone,days:[before,gap,after]};
  assert.deepEqual(await grants.syncSnapshot(f.grant.token,snapshot),{revision:2});
  const saved=await activity.feed(f.owner);
  assert.deepEqual(await grants.syncSnapshot(f.grant.token,snapshot),{revision:2});
  assert.deepEqual(await activity.feed(f.owner),saved);
  const fold=civil('2025-11-02','America/Havana','2025-11-02T04:00:00.000Z','2025-11-03T05:00:00.000Z');
  for(const invalid of [{...gap,startAt:'2025-09-07T05:00:00.000Z'},{...fold,startAt:'2025-11-02T05:00:00.000Z'}]){
   await assert.rejects(grants.syncSnapshot(f.grant.token,{revision:3,timezone:invalid.timezone,days:[invalid]}),e=>e.status===400);
   assert.deepEqual(await activity.feed(f.owner),saved);
  }
  assert.deepEqual(await grants.syncSnapshot(f.grant.token,{revision:3,timezone:fold.timezone,days:[fold]}),{revision:3});
  assert.deepEqual(await activity.feed(b.owner),otherBefore);
 }
 console.log('Synthetic D1 civil windows: both platforms, midnight DST gap/fold and skipped civil date, malformed boundaries unchanged, exact retry and owner isolation passed.');

 // Inject a local D1 trigger to test actual transaction rollback on second statement.
 await db.prepare("CREATE TRIGGER synthetic_fail_day BEFORE INSERT ON activity_step_days WHEN NEW.activity_date='2026-10-26' BEGIN SELECT RAISE(ABORT,'synthetic failure'); END").run();
 const next={revision:3,timezone:'UTC',days:[day(50,'2026-10-24'),day(80,'2026-10-26')]};
 await assert.rejects(grants.syncSnapshot(a.grant.token,next));assert.equal((await activity.feed(a.owner)).connection.revision,2);
 assert.equal((await activity.feed(a.owner)).days.find(d=>d.date==='2026-10-24').steps,0);
 await db.prepare('DROP TRIGGER synthetic_fail_day').run();
 // Race after provider check, before actual D1 batch.
 let race=true;
 const raced=stepsGrantStore({...db,prepare:db.prepare.bind(db),async batch(statements){
  if(race){race=false;await db.prepare('UPDATE activity_connections SET enabled=0 WHERE id=?').bind(a.c.id).run();}
  return db.batch(statements);
 }},auth,false);
 await assert.rejects(raced.syncSnapshot(a.grant.token,next));assert.equal((await db.prepare('SELECT revision FROM activity_connections WHERE id=?').bind(a.c.id).first()).revision,2);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_step_days WHERE owner_id=?').bind(a.owner.userId).first()).n,2);
 assert.equal((await activity.feed(b.owner)).days[0].steps,200);
 // Route through the real gateway into actual local D1, with the opt-in
 // enabled only for this in-process synthetic isolated LAB fixture.
 const c=await fixture('healthkit'),e=await fixture('healthkit');
 const keyPairs=new Map(),operator=await syntheticStepsOperator(settings.origin),enrollment=stepsEnrollmentStore(db,auth,operator.trust);
 async function enroll(account){
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  keyPairs.set(account.owner.userId,pair.privateKey);
  const session=await auth.bindStepsSession(account.sid),connection=(await activity.feed(account.owner)).connection;
  return enrollment.provision(session,await operator.reviewed(session,{...account.req,version:connection.version,revision:connection.revision,platform:connection.platform,publicKey:await crypto.subtle.exportKey('jwk',pair.publicKey),expiresAt:Date.now()+1800000}));
 }
 const gateway=authGateway(db,provider,{...settings,isolatedStaging:true,stepsBackgroundApiEnabled:true});
 const call=(op,body,headers)=>gateway.handle(new Request(settings.origin+'/api/native-steps/'+op,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)}),async()=>{throw Error('Steps request escaped the dedicated gateway');});
 const session=sid=>({origin:settings.origin,'sec-fetch-site':'same-origin',cookie:sessionCookie+'='+sid});
 const nativeSession=sid=>({cookie:sessionCookie+'='+sid});
 const bearer=token=>({authorization:'Bearer '+token});
 async function claim(account){
  const token='dcsteps_'+Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex');
  const version=(await activity.feed(account.owner)).connection.version;
  const body={...account.req,version,platform:account.c.platform,tokenHash:await digest(token),deadline:Date.now()+30000};
  const bytes=new TextEncoder().encode(JSON.stringify(['doctorcoach/native-steps/issue/v1',settings.origin,await digest(account.sid),'steps-background-v1',body.platform,body.connectionId,body.generation,body.version,body.tokenHash,body.deadline]));
  body.signature=Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},keyPairs.get(account.owner.userId),bytes)).toString('hex');
  return {body,token};
 }
 // An internal synthetic grant is never a runtime HTTP capability.
 assert.equal((await call('snapshot',first,bearer(c.grant.token))).status,401);
 // Resolve only the active source and identity of a live foreground cookie.
 // This step is available before enrollment and cannot create a grant.
 const context=async(account,headers=nativeSession(account.sid))=>call('context',{platform:account.c.platform},headers);
 for(const account of [c,e,b]){
  const expected=(await activity.feed(account.owner)).connection;
  const r=await context(account);
  assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store');
  assert.equal(r.headers.get('set-cookie'),null);
  assert.deepEqual(await r.json(),{ownerId:account.owner.userId,platform:expected.platform,connectionId:expected.id,generation:expected.generation,version:expected.version,revision:expected.revision,consentRevision:'steps-background-v1'});
 }
 assert.equal((await context(c,session(c.sid))).status,403);
 assert.equal((await call('context',{platform:c.c.platform,ownerId:e.owner.userId},nativeSession(c.sid))).status,400);
 assert.equal((await call('context',{platform:'health_connect'},nativeSession(c.sid))).status,409);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments').first()).n,0);
 await db.prepare("UPDATE activity_connections SET status='permission-required' WHERE id=?").bind(c.c.id).run();
 assert.equal((await context(c)).status,409);assert.equal((await context(e)).status,200);
 await db.prepare("UPDATE activity_connections SET status='connected' WHERE id=?").bind(c.c.id).run();
 // Use a separate gateway whose actual D1 select is delayed until after logout.
 // The guarded SELECT must fail even if the live provider proof was already made.
 let raceContext=true;
 const delayedDb={...db,prepare(sql){
  if(raceContext&&sql.includes('SELECT id,generation,platform,version,revision FROM activity_connections')){
   raceContext=false;
   return {bind(...args){return {async first(){
    await auth.logout(e.sid);
    return db.prepare(sql).bind(...args).first();
   }};}};
  }
  return db.prepare(sql);
 },batch:db.batch.bind(db)};
 const delayedGateway=authGateway(delayedDb,provider,{...settings,isolatedStaging:true,stepsBackgroundApiEnabled:true});
 const delayed=await delayedGateway.handle(new Request(settings.origin+'/api/native-steps/context',{method:'POST',headers:{'Content-Type':'application/json',...nativeSession(e.sid)},body:JSON.stringify({platform:e.c.platform})}),async()=>{throw Error('Context escaped gateway');});
 assert.equal(delayed.status,409);assert.equal(raceContext,false);
 assert.equal((await context(e)).status,401);
 assert.equal((await context(c)).status,200);
 // Restore e's test session via a fresh synthetic fixture with the same owner.
 const subject=(await db.prepare('SELECT subject FROM dc_auth_sessions WHERE id_hash=?').bind(await digest(e.sid)).first()).subject;
 const email=(await db.prepare('SELECT email FROM dc_auth_sessions WHERE id_hash=?').bind(await digest(e.sid)).first()).email;
 // The provider fixture creates a new subject on verify, so create a fresh
 // session using the existing synthetic subject via the same OAuth acceptance.
 const replacement={access_token:crypto.randomUUID(),refresh_token:crypto.randomUUID(),expires_at:Date.now()+300000};
 tokens.set(replacement.access_token,{claims:{issuer:provider.issuer,subject,authenticatedAt:Date.now(),expiresAt:replacement.expires_at},email});
 const reauth=await auth.acceptOAuth(replacement);assert.equal(reauth.user.userId,e.owner.userId);e.sid=reauth.sid;
 console.log('PASS actual local D1 native context: live cookie scope, browser denial, source loss, logout race, account isolation, no enrollment.');
 // The operator is an independent synthetic signer, never the device signer.
 // Exercise actual D1 trigger/SQL semantics with a pending (not yet used)
 // approval and a consent loss/reacceptance before its guarded INSERT.
 const opAccount=await fixture('healthkit'),opSession=await auth.bindStepsSession(opAccount.sid);
 const opKey=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const opPublic=await crypto.subtle.exportKey('jwk',opKey.publicKey);
 const opIntent=async()=>{
  const conn=(await activity.feed(opAccount.owner)).connection;
  return {...opAccount.req,platform:conn.platform,version:conn.version,revision:conn.revision,publicKey:opPublic,expiresAt:Date.now()+120000};
 };
 const stale=await operator.reviewed(opSession,await opIntent());
 await assert.rejects(stepsEnrollmentStore(db,auth).provision(opSession,stale),e=>e.status===401);
 await assert.rejects(enrollment.provision(opSession,{...stale,handoff:undefined}),e=>e.status===401);
 await assert.rejects(enrollment.provision(opSession,{...stale,handoff:stale.handoff+'\n'}),e=>e.status===401);
 await assert.rejects(enrollment.provision(opSession,{...stale,approval:{...stale.approval,signature:'0'.repeat(128)}}),e=>e.status===401);
 for(const accepted of [0,1])await db.prepare("UPDATE user_consents SET accepted=? WHERE user_id=? AND consent_id='health'").bind(accepted,opAccount.owner.userId).run();
 const otherBefore=await activity.feed(c.owner);
 await assert.rejects(enrollment.provision(opSession,stale),e=>e.status===409);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments WHERE owner_id=?').bind(opAccount.owner.userId).first()).n,0);
 const lostPermission=await operator.reviewed(opSession,await opIntent());
 for(const status of ['permission-required','connected'])await db.prepare('UPDATE activity_connections SET status=? WHERE id=?').bind(status,opAccount.c.id).run();
 await assert.rejects(enrollment.provision(opSession,lostPermission),e=>e.status===409);
 const fresh=await operator.reviewed(opSession,await opIntent());
 const concurrent=await Promise.allSettled([enrollment.provision(opSession,fresh),enrollment.provision(opSession,fresh)]);
 assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(concurrent.filter(x=>x.status==='rejected'&&x.reason.status===409).length,1);
 const approved=concurrent.find(x=>x.status==='fulfilled').value;
 assert.equal((await activity.feed(opAccount.owner)).connection.revision,0);
 assert.deepEqual(await activity.feed(c.owner),otherBefore);
 await enrollment.revoke(opSession,approved.id);
 console.log('PASS actual local D1 independent signed operator approval: missing trust/signature/handoff denied, consent and permission restore invalidate pending receipt, concurrent replay denied, no cross-owner or revision mutation.');

 for(const account of [c,e,b])await enroll(account);
 const signed=await claim(c);
 assert.equal((await call('grant',signed.body,session(c.sid))).status,403);
 // Competing claims for the same connection version: exactly one may activate.
 const competing=await claim(c);
 const outcomes=await Promise.all([call('grant',signed.body,nativeSession(c.sid)),call('grant',competing.body,nativeSession(c.sid))]);
 assert.deepEqual(outcomes.map(r=>r.status).sort(),[200,409]);
 const winner=outcomes[0].status===200?signed:competing,loser=winner===signed?competing:signed,issue=outcomes.find(r=>r.status===200);
 assert.equal(issue.headers.get('cache-control'),'no-store');assert.equal(issue.headers.get('access-control-allow-origin'),null);
 const ack=await issue.json();assert.deepEqual(Object.keys(ack).sort(),['expiresAt','version']);assert.equal(ack.version,winner.body.version+1);
 const grant={...ack,token:winner.token};
 assert.equal((await call('snapshot',first,bearer(loser.token))).status,401);
 assert.equal((await call('grant',winner.body,nativeSession(c.sid))).status,409);
 // Force the second batch statement to fail: grant activation and source
 // version consumption must roll back together without affecting the winner.
 const failed=await claim(c);
 await db.prepare(`CREATE TRIGGER synthetic_fail_issue BEFORE INSERT ON activity_background_grants WHEN NEW.connection_id='${c.c.id}' BEGIN SELECT RAISE(ABORT,'synthetic grant activation failure'); END`).run();
 assert.equal((await call('grant',failed.body,nativeSession(c.sid))).status,503);
 assert.equal((await activity.feed(c.owner)).connection.version,ack.version);
 assert.equal((await db.prepare('SELECT token_hash FROM activity_background_grants WHERE owner_id=?').bind(c.owner.userId).first()).token_hash,winner.body.tokenHash);
 await db.prepare('DROP TRIGGER synthetic_fail_issue').run();
 assert.equal((await call('snapshot',first,bearer(failed.token))).status,401);
 assert.equal((await call('snapshot',first,bearer(c.grant.token))).status,401);
 assert.equal((await call('snapshot',{...first,ownerId:b.owner.userId},bearer(grant.token))).status,400);
 assert.equal((await call('snapshot',first,{...bearer(grant.token),cookie:sessionCookie+'='+b.sid})).status,400);
 assert.equal((await call('snapshot',first,bearer(grant.token))).status,200);
 const beforeHttp=await activity.feed(c.owner);
 assert.equal((await call('snapshot',first,bearer(grant.token))).status,200);
 assert.deepEqual(await activity.feed(c.owner),beforeHttp);
 const androidNext={revision:2,timezone:'UTC',days:[day(300,'2026-10-24',true)]};
 const androidClaim=await claim(b);
 assert.equal((await call('grant',androidClaim.body,nativeSession(b.sid))).status,200);
 assert.equal((await call('snapshot',androidNext,bearer(b.grant.token))).status,401);
 const androidGrant=androidClaim.token;
 assert.equal((await call('snapshot',androidNext,bearer(androidGrant))).status,200);
 assert.equal((await activity.feed(b.owner)).days[0].steps,300);
 assert.equal((await call('revoke',{connectionId:c.c.id,generation:c.c.generation},session(b.sid))).status,409);
 assert.equal((await call('revoke',{connectionId:c.c.id,generation:c.c.generation},session(c.sid))).status,200);
 assert.equal((await call('snapshot',lower,bearer(grant.token))).status,401);
 assert.deepEqual(await activity.feed(c.owner),beforeHttp);
 // Status is a terminal warning for this grant, not a numerical observation.
 const bBefore=await activity.feed(b.owner);
 assert.equal((await call('status',{revision:1,status:'permission-required'},bearer(androidGrant))).status,409);
 assert.deepEqual(await activity.feed(b.owner),bBefore);
 const bStatus=await call('status',{revision:2,status:'permission-required'},bearer(androidGrant));
 assert.equal(bStatus.status,200);assert.deepEqual(await bStatus.json(),{revoked:true});
 const bAfter=await activity.feed(b.owner);
 assert.deepEqual(bAfter.days,bBefore.days);assert.deepEqual(bAfter.summary,bBefore.summary);
 assert.deepEqual(bAfter.connection,{...bBefore.connection,status:'permission-required',version:bBefore.connection.version+1});
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(b.owner.userId).first()).n,0);
 assert.equal((await call('snapshot',androidNext,bearer(androidGrant))).status,401);
 const d=await fixture('healthkit');await enroll(d);const dClaim=await claim(d);
 assert.equal((await call('grant',dClaim.body,nativeSession(d.sid))).status,200);
 const dBefore=await activity.feed(d.owner);
 assert.equal((await call('status',{revision:0,status:'permission-required'},bearer(dClaim.token))).status,400);
 const dStatus=await call('status',{revision:0,status:'no-readable-data'},bearer(dClaim.token));
 assert.equal(dStatus.status,200);assert.deepEqual(await dStatus.json(),{revoked:true});
 const dAfter=await activity.feed(d.owner);
 assert.deepEqual(dAfter.connection,{...dBefore.connection,status:'no-readable-data',version:dBefore.connection.version+1});
 assert.deepEqual(dAfter.days,[]);assert.equal(dAfter.summary.today,null);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(d.owner.userId).first()).n,0);
 // Release is intentionally idempotent and works even during provider outage.
 const eSigned=await claim(e),rotated=await call('grant',eSigned.body,nativeSession(e.sid));
 assert.equal(rotated.status,200);const newest={...await rotated.json(),token:eSigned.token},eBefore=await activity.feed(e.owner);
 const authenticate=provider.authenticate;provider.authenticate=async()=>{throw Error('synthetic outage');};
 for(const token of [e.grant.token,e.grant.token,'dcsteps_'+'0'.repeat(64)]){
  const r=await call('release',{},bearer(token));assert.equal(r.status,200);assert.deepEqual(await r.json(),{revoked:true});
 }
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(e.owner.userId).first()).n,1);
 const r=await call('release',{},bearer(newest.token));assert.equal(r.status,200);assert.deepEqual(await r.json(),{revoked:true});
 provider.authenticate=authenticate;
 assert.equal((await call('grant',eSigned.body,nativeSession(e.sid))).status,409);
 assert.equal((await call('snapshot',first,bearer(newest.token))).status,401);
 assert.deepEqual(await activity.feed(e.owner),eBefore);
 // Pin revocation between live authorization and the D1 mutation must deny
 // the queued update without changing the previous daily observations.
 const rAccount=await fixture('healthkit'),rPin=await enroll(rAccount),rClaim=await claim(rAccount);
 assert.equal((await call('grant',rClaim.body,nativeSession(rAccount.sid))).status,200);
 const rBefore=await activity.feed(rAccount.owner),rSession=await auth.bindStepsSession(rAccount.sid);
 const raceStore=stepsGrantStore({...db,prepare:db.prepare.bind(db),async batch(statements){
  await enrollment.revoke(rSession,rPin.id);
  return db.batch(statements);
 }},auth);
 await assert.rejects(raceStore.syncSnapshot(rClaim.token,first));
 assert.deepEqual(await activity.feed(rAccount.owner),rBefore);
 assert.equal((await call('snapshot',first,bearer(rClaim.token))).status,401);
 const stalePinClaim=await claim(rAccount);
 await enroll(rAccount);
 assert.equal((await call('grant',stalePinClaim.body,nativeSession(rAccount.sid))).status,401);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(rAccount.owner.userId).first()).n,0);
 // Real D1 supervised internal ceremony: independently signed operator and
 // participant proofs, with both sessions guarded at the atomic insert.
 const {stepsOperatorReview}=await import('../standalone/steps-operator-review.ts');
 const operatorEmail='supervised-operator@example.test',operatorChallenge=await auth.send(operatorEmail,operatorEmail);
 const operatorLogin=await auth.verify(operatorChallenge.challenge,'123456'),operatorUser=await auth.register(operatorLogin.sid);
 const independentOperatorProof=await auth.bindStepsSession(operatorLogin.sid);
 const reviewSettings={isolatedLab:true,enabled:true,operatorOwnerId:operatorUser.userId,trust:operator.trust};
 const reviewedAccount=await fixture('healthkit'),reviewParticipant=await auth.bindStepsSession(reviewedAccount.sid);
 const reviewKey=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const reviewSource=(await activity.feed(reviewedAccount.owner)).connection;
 const reviewInput={connectionId:reviewSource.id,generation:reviewSource.generation,platform:reviewSource.platform,
  version:reviewSource.version,revision:reviewSource.revision,publicKey:await crypto.subtle.exportKey('jwk',reviewKey.publicKey),expiresAt:Date.now()+120000};
 const liveDisplay={platform:reviewSource.platform,handoff:operator.handoff(reviewParticipant,reviewInput),
  observedFingerprint:(await operator.approve(reviewParticipant,reviewInput)).fingerprint,confirmedLive:true};
 const ceremony=stepsOperatorReview(db,auth,reviewSettings);
 await assert.rejects(ceremony.prepare(reviewedAccount.sid,reviewParticipant,liveDisplay));
 await assert.rejects(ceremony.prepare(operatorLogin.sid,{...reviewParticipant},liveDisplay));
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments WHERE owner_id=?').bind(reviewedAccount.owner.userId).first()).n,0);
 const untouched=await activity.feed(b.owner);
 let armed=false;
 const racedReview=stepsOperatorReview({...db,prepare(sql){
  const statement=db.prepare(sql);
  if(!sql.includes('INSERT INTO activity_steps_enrollments'))return statement;
  return {bind(...args){const bound=statement.bind(...args);return {async first(){
   if(armed){armed=false;await db.prepare('UPDATE dc_auth_sessions SET revoked_at=? WHERE id_hash=?').bind(Date.now(),independentOperatorProof.sessionHash).run();}
   return bound.first();
  }};}};
 }},auth,reviewSettings);
 const goodTicket=await ceremony.prepare(operatorLogin.sid,reviewParticipant,liveDisplay);
 const raceTicket=await racedReview.prepare(operatorLogin.sid,reviewParticipant,liveDisplay);
 const raceSignature=await operator.signBytes(raceTicket.signingBytes);
 armed=true;
 await assert.rejects(racedReview.complete(operatorLogin.sid,raceTicket,raceSignature),err=>err.status===409);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments WHERE owner_id=?').bind(reviewedAccount.owner.userId).first()).n,0);
 await assert.rejects(ceremony.complete(operatorLogin.sid,goodTicket,await operator.signBytes(goodTicket.signingBytes)));
 // Independently configure a second synthetic operator after the first
 // is revoked. The fixture provider creates unique subjects.
 const opEmail='supervised-operator-2@example.test',opChallenge=await auth.send(opEmail,opEmail);
 const opLogin=await auth.verify(opChallenge.challenge,'123456'),opUser=await auth.register(opLogin.sid);
 // New process-local participant rendezvous drives the same real D1
 // atomic registration through the private signer adapter and real
 // non-extractable synthetic P-256 key. This binding is in-process only;
 // it is NOT a deployed service or independently operated trust key.
 const privateSigner=await operator.privateSigner();
 const signerSettings={isolatedLab:true,enabled:true,...operator.trust};
 const brokenSigner=await createStepsOperatorSigner({...signerSettings,binding:{async signApproval(){return '0'.repeat(128);}}});
 const deniedReview=stepsOperatorReview(db,auth,{...reviewSettings,operatorOwnerId:opUser.userId,signer:brokenSigner});
 const priorGrantCount=(await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(reviewedAccount.owner.userId).first()).n;
 const deniedInvite=await deniedReview.openRendezvous(reviewedAccount.sid,'healthkit');
 await assert.rejects(deniedReview.approveRendezvous(opLogin.sid,deniedInvite.code,liveDisplay));
 await assert.rejects(deniedReview.approveRendezvous(opLogin.sid,deniedInvite.code,liveDisplay));
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments WHERE owner_id=?').bind(reviewedAccount.owner.userId).first()).n,0);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(reviewedAccount.owner.userId).first()).n,priorGrantCount);
 let signerCalls=0;
 const sign=await createStepsOperatorSigner({...signerSettings,binding:{async signApproval(bytes){
  signerCalls++;return privateSigner.signApproval(bytes);
 }}});
 const freshReview=stepsOperatorReview(db,auth,{...reviewSettings,operatorOwnerId:opUser.userId,signer:sign});
 const withdrawn=await freshReview.openRendezvous(reviewedAccount.sid,'healthkit');
 await assert.rejects(freshReview.cancelRendezvous(b.sid,withdrawn.code));
 await freshReview.cancelRendezvous(reviewedAccount.sid,withdrawn.code);
 await assert.rejects(freshReview.approveRendezvous(opLogin.sid,withdrawn.code,liveDisplay));
 const invite=await freshReview.openRendezvous(reviewedAccount.sid,'healthkit');
 assert.deepEqual(Object.keys(invite).sort(),['code','expiresAt']);
 await assert.rejects(freshReview.approveRendezvous(b.sid,invite.code,liveDisplay));
 const supervisedResults=await Promise.allSettled([freshReview.approveRendezvous(opLogin.sid,invite.code,liveDisplay),freshReview.approveRendezvous(opLogin.sid,invite.code,liveDisplay)]);
 assert.equal(signerCalls,1);
 assert.equal(supervisedResults.filter(x=>x.status==='fulfilled').length,1);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_enrollments WHERE owner_id=?').bind(reviewedAccount.owner.userId).first()).n,1);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(reviewedAccount.owner.userId).first()).n,0);
 assert.deepEqual(await activity.feed(b.owner),untouched);
 // Only a further valid device-key signature can activate the scoped grant.
 // These are synthetic cryptographic/HTTP operations, never actual OS reads.
 keyPairs.set(reviewedAccount.owner.userId,reviewKey.privateKey);
 const supervisedClaim=await claim(reviewedAccount);
 const syntheticReviewIP=headers=>({...headers,'cf-connecting-ip':'192.0.2.42'}); // separate synthetic rate bucket
 assert.equal((await call('grant',supervisedClaim.body,syntheticReviewIP(nativeSession(b.sid)))).status,401);
 assert.equal((await call('grant',supervisedClaim.body,syntheticReviewIP(nativeSession(reviewedAccount.sid)))).status,200);
 const reviewFeed=await activity.feed(reviewedAccount.owner);
 assert.deepEqual(reviewFeed.days,[]);
 assert.equal((await call('release',{},syntheticReviewIP(bearer(supervisedClaim.token)))).status,200);
 assert.equal((await call('snapshot',first,syntheticReviewIP(bearer(supervisedClaim.token)))).status,401);
 assert.deepEqual(await activity.feed(b.owner),untouched);
 // Actual D1 race: exact digest cancellation before, during, and after
 // issuance. Each request goes through the real HTTP gateway except the
 // instrumented issue call, whose transaction is deliberately delayed.
 const cancelAccount=await fixture('healthkit');await enroll(cancelAccount);
 const cancelHeaders=headers=>({...headers,'cf-connecting-ip':'192.0.2.58'});
 const cancel=token=>call('release',{},cancelHeaders(bearer(token)));
 const submit=body=>call('grant',body,cancelHeaders(nativeSession(cancelAccount.sid)));
 const upload=token=>call('snapshot',first,cancelHeaders(bearer(token)));
 const cancelBefore=await activity.feed(cancelAccount.owner),unrelatedBefore=await activity.feed(reviewedAccount.owner);
 const pending=await claim(cancelAccount);
 const early=await cancel(pending.token);assert.equal(early.status,200);assert.deepEqual(await early.json(),{revoked:true});
 assert.equal((await submit(pending.body)).status,409);
 assert.equal((await upload(pending.token)).status,401);
 assert.deepEqual(await activity.feed(cancelAccount.owner),cancelBefore);
 const row=await db.prepare('SELECT * FROM activity_steps_release_cancellations WHERE token_hash=?').bind(pending.body.tokenHash).first();
 assert.deepEqual(Object.keys(row).sort(),['expires_at','token_hash']);
 assert.ok(row.expires_at>Date.now()+3500000&&row.expires_at<=Date.now()+3600000);
 const delayedClaim=await claim(cancelAccount);
 let injected=false;
 const cancellationRace=stepsGrantStore({...db,prepare:db.prepare.bind(db),async batch(statements){
  const response=await cancel(delayedClaim.token);assert.equal(response.status,200);injected=true;
  return db.batch(statements);
 }},auth);
 await assert.rejects(cancellationRace.issueNative(cancelAccount.sid,delayedClaim.body,settings.origin,Date.now),e=>e.status===409);
 assert.equal(injected,true);
 assert.deepEqual(await activity.feed(cancelAccount.owner),cancelBefore);
 const parallelClaim=await claim(cancelAccount);
 const parallel=await Promise.all([submit(parallelClaim.body),cancel(parallelClaim.token)]);
 assert.ok([200,409].includes(parallel[0].status));assert.equal(parallel[1].status,200);
 assert.equal((await upload(parallelClaim.token)).status,401);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(cancelAccount.owner.userId).first()).n,0);
 // Verify the reverse ordering explicitly; also force the final deletion to
 // fail and require rollback of the cancellation receipt.
 const reverse=await claim(cancelAccount);
 assert.equal((await submit(reverse.body)).status,200);
 await db.prepare(`CREATE TRIGGER synthetic_release_failure BEFORE DELETE ON activity_background_grants WHEN OLD.token_hash='${reverse.body.tokenHash}' BEGIN SELECT RAISE(ABORT,'synthetic release failure'); END`).run();
 assert.equal((await cancel(reverse.token)).status,503);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations WHERE token_hash=?').bind(reverse.body.tokenHash).first()).n,0);
 await db.prepare('DROP TRIGGER synthetic_release_failure').run();
 assert.equal((await cancel(reverse.token)).status,200);
 assert.equal((await submit(reverse.body)).status,409);
 assert.equal((await upload(reverse.token)).status,401);
 assert.deepEqual((await activity.feed(cancelAccount.owner)).days,[]);
 assert.deepEqual(await activity.feed(reviewedAccount.owner),unrelatedBefore);
 // New issuance transactions must also respect concurrent parent invalidation.
 for(const transition of ['logout','permission','consent']){
  const account=await fixture('healthkit');await enroll(account);const signed=await claim(account);
  const before=await activity.feed(account.owner);
  const invalidated=stepsGrantStore({...db,prepare:db.prepare.bind(db),async batch(statements){
   if(transition==='logout')await auth.logout(account.sid);
   else if(transition==='permission')for(const status of ['permission-required','connected'])await db.prepare('UPDATE activity_connections SET status=? WHERE id=?').bind(status,account.c.id).run();
   else for(const value of [0,1])await db.prepare("UPDATE user_consents SET accepted=? WHERE user_id=? AND consent_id='health'").bind(value,account.owner.userId).run();
   return db.batch(statements);
  }},auth);
  await assert.rejects(invalidated.issueNative(account.sid,signed.body,settings.origin,Date.now));
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(account.owner.userId).first()).n,0);
  assert.deepEqual((await activity.feed(account.owner)).days,before.days);
 }
 // Exercise the bound on the actual D1 SQL engine (no real bearer values).
 const capped=await claim(cancelAccount);
 assert.equal((await submit(capped.body)).status,200);
 const count=(await db.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').first()).n;
 const available=8192-count;assert.ok(available>0);
 await db.prepare(`WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n<?)
  INSERT INTO activity_steps_release_cancellations SELECT printf('%064x',n),? FROM seq`)
  .bind(available,Date.now()+3600000).run();
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').first()).n,8192);
 const releaseCapped=token=>call('release',{}, {...bearer(token),'cf-connecting-ip':'192.0.2.59'});
 assert.equal((await releaseCapped(pending.token)).status,200);
 assert.equal((await releaseCapped(capped.token)).status,503);
 assert.equal((await upload(capped.token)).status,401);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').first()).n,8192);
 await db.prepare('UPDATE activity_steps_release_cancellations SET expires_at=? WHERE token_hash=?').bind(Date.now()-1,'0'.repeat(63)+'1').run();
 assert.equal((await releaseCapped(capped.token)).status,200);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_steps_release_cancellations').first()).n,8192);
 console.log('PASS actual local D1 cancellation capacity: safe retry at capacity, no false acknowledgement or live eviction, exact active grant deleted, expiry reclaimed.');
 console.log('PASS actual local D1 digest cancellation: release-before-issue, release after signature before transaction, concurrent issue/release, issue-before-release, failed deletion rollback, exact token denial, independent owner isolation, logout/permission/consent changes at issuance.');
 console.log('PASS actual local D1 supervised operator ceremony: separate authenticated account, forged proof denial, operator logout at atomic insert, participant-issued rendezvous with wrong-account/cancel denial and one-use independent signer, no grant at pin registration, separate device-key activation and release, no unrelated owner mutation.');
 console.log('PASS actual local D1 enrollment: runtime denies unregistered grant, reviewed key provisioning, atomic revocation during upload, rotation denies old proof, no observation mutation.');
 console.log('PASS actual local D1 read status and release: stale revision denial, Android permission loss, HealthKit privacy, atomic grant removal, previous totals preserved, rotated-token isolation and provider-outage release.');
 console.log('PASS actual local D1 HTTP: gated gateway, browser denial, signed digest-only handoff, concurrent single-use issuance, atomic failed rotation rollback, replay denial after release, exact Bearer upload on both platforms, owner injection/cookie denial, idempotency, isolated revoke.');
 console.log('PASS actual local D1: both platform aggregates; idempotent retry; conflicting revision; cross-owner denial; zero and null; rollback; disconnect race; independent owner.');
 const {stepsOperatorServiceSmoke}=await import('./steps-operator-service-d1.mjs');
 await stepsOperatorServiceSmoke(db,async()=>{await mf.dispose();mf=undefined;},databaseId,join(persist,'v3','d1'));
}finally{try{await mf?.dispose();}finally{rmSync(root,{recursive:true,force:true});}}
