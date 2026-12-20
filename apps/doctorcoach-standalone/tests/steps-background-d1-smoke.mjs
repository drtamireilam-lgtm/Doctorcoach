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
import {activityStore} from '../lib/activity-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';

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
 const activity=activityStore(db),grants=stepsGrantStore(db,auth);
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
 }},auth);
 await assert.rejects(raced.syncSnapshot(a.grant.token,next));assert.equal((await db.prepare('SELECT revision FROM activity_connections WHERE id=?').bind(a.c.id).first()).revision,2);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_step_days WHERE owner_id=?').bind(a.owner.userId).first()).n,2);
 assert.equal((await activity.feed(b.owner)).days[0].steps,200);
 // Route through the real gateway into actual local D1, with the opt-in
 // enabled only for this in-process synthetic isolated LAB fixture.
 const gateway=authGateway(db,provider,{...settings,isolatedStaging:true,stepsBackgroundApiEnabled:true});
 const call=(op,body,headers)=>gateway.handle(new Request(settings.origin+'/api/native-steps/'+op,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)}),async()=>{throw Error('Steps request escaped the dedicated gateway');});
 const session=sid=>({origin:settings.origin,'sec-fetch-site':'same-origin',cookie:sessionCookie+'='+sid});
 const bearer=token=>({authorization:'Bearer '+token});
 const c=await fixture('healthkit');
 const issue=await call('grant',c.req,session(c.sid));
 assert.equal(issue.status,200);assert.equal(issue.headers.get('cache-control'),'no-store');assert.equal(issue.headers.get('access-control-allow-origin'),null);
 const grant=await issue.json();
 assert.equal((await call('snapshot',first,bearer(c.grant.token))).status,401);
 assert.equal((await call('snapshot',{...first,ownerId:b.owner.userId},bearer(grant.token))).status,400);
 assert.equal((await call('snapshot',first,{...bearer(grant.token),cookie:sessionCookie+'='+b.sid})).status,400);
 assert.equal((await call('snapshot',first,bearer(grant.token))).status,200);
 const beforeHttp=await activity.feed(c.owner);
 assert.equal((await call('snapshot',first,bearer(grant.token))).status,200);
 assert.deepEqual(await activity.feed(c.owner),beforeHttp);
 const androidNext={revision:2,timezone:'UTC',days:[day(300,'2026-10-24',true)]};
 assert.equal((await call('snapshot',androidNext,bearer(b.grant.token))).status,200);
 assert.equal((await activity.feed(b.owner)).days[0].steps,300);
 assert.equal((await call('revoke',{connectionId:c.c.id,generation:c.c.generation},session(b.sid))).status,409);
 assert.equal((await call('revoke',{connectionId:c.c.id,generation:c.c.generation},session(c.sid))).status,200);
 assert.equal((await call('snapshot',lower,bearer(grant.token))).status,401);
 assert.deepEqual(await activity.feed(c.owner),beforeHttp);
 // Status is a terminal warning for this grant, not a numerical observation.
 const bBefore=await activity.feed(b.owner);
 assert.equal((await call('status',{revision:1,status:'permission-required'},bearer(b.grant.token))).status,409);
 assert.deepEqual(await activity.feed(b.owner),bBefore);
 const bStatus=await call('status',{revision:2,status:'permission-required'},bearer(b.grant.token));
 assert.equal(bStatus.status,200);assert.deepEqual(await bStatus.json(),{revoked:true});
 const bAfter=await activity.feed(b.owner);
 assert.deepEqual(bAfter.days,bBefore.days);assert.deepEqual(bAfter.summary,bBefore.summary);
 assert.deepEqual(bAfter.connection,{...bBefore.connection,status:'permission-required',version:bBefore.connection.version+1});
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(b.owner.userId).first()).n,0);
 assert.equal((await call('snapshot',androidNext,bearer(b.grant.token))).status,401);
 const d=await fixture('healthkit'),dBefore=await activity.feed(d.owner);
 assert.equal((await call('status',{revision:0,status:'permission-required'},bearer(d.grant.token))).status,400);
 const dStatus=await call('status',{revision:0,status:'no-readable-data'},bearer(d.grant.token));
 assert.equal(dStatus.status,200);assert.deepEqual(await dStatus.json(),{revoked:true});
 const dAfter=await activity.feed(d.owner);
 assert.deepEqual(dAfter.connection,{...dBefore.connection,status:'no-readable-data',version:dBefore.connection.version+1});
 assert.deepEqual(dAfter.days,[]);assert.equal(dAfter.summary.today,null);
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(d.owner.userId).first()).n,0);
 // Release is intentionally idempotent and works even during provider outage.
 const e=await fixture('healthkit'),rotated=await call('grant',e.req,session(e.sid));
 assert.equal(rotated.status,200);const newest=await rotated.json(),eBefore=await activity.feed(e.owner);
 const authenticate=provider.authenticate;provider.authenticate=async()=>{throw Error('synthetic outage');};
 for(const token of [e.grant.token,e.grant.token,'dcsteps_'+'0'.repeat(64)]){
  const r=await call('release',{},bearer(token));assert.equal(r.status,200);assert.deepEqual(await r.json(),{revoked:true});
 }
 assert.equal((await db.prepare('SELECT COUNT(*) n FROM activity_background_grants WHERE owner_id=?').bind(e.owner.userId).first()).n,1);
 const r=await call('release',{},bearer(newest.token));assert.equal(r.status,200);assert.deepEqual(await r.json(),{revoked:true});
 provider.authenticate=authenticate;
 assert.equal((await call('snapshot',first,bearer(newest.token))).status,401);
 assert.deepEqual(await activity.feed(e.owner),eBefore);
 console.log('PASS actual local D1 read status and release: stale revision denial, Android permission loss, HealthKit privacy, atomic grant removal, previous totals preserved, rotated-token isolation and provider-outage release.');
 console.log('PASS actual local D1 HTTP: gated gateway, issue/rotation, exact Bearer upload on both platforms, owner injection/cookie denial, idempotency, isolated revoke.');
 console.log('PASS actual local D1: both platform aggregates; idempotent retry; conflicting revision; cross-owner denial; zero and null; rollback; disconnect race; independent owner.');
}finally{try{await mf?.dispose();}finally{rmSync(root,{recursive:true,force:true});}}
