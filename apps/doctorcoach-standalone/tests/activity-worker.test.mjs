import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import {CONSENT_REVISION} from '../lib/intake.ts';
const require=createRequire(import.meta.url),workerRequire=createRequire(require.resolve('wrangler/package.json'));
const {Miniflare}=workerRequire('miniflare'),{build}=workerRequire('esbuild');
const root=fileURLToPath(new URL('../',import.meta.url));

test('activity sync runs in a real local Worker with disposable D1 and owner isolation',async t=>{
 const bundle=await build({stdin:{contents:`
  import {activityStore} from './lib/activity-store.ts';
  export default {async fetch(request,env){
   const user=new URL(request.url).searchParams.has('other')?{userId:'synthetic-other',email:'other@example.test'}:{userId:'synthetic-owner',email:'owner@example.test'};
   try {const store=activityStore(env.DB);return Response.json(request.method==='POST'?await store.mutateForeground(user,await request.json()):await store.foregroundFeed(user));}
   catch(error){return Response.json({error:error.message},{status:error.status??500});}
  }};`,resolveDir:root},bundle:true,write:false,format:'esm',platform:'browser'});
 // Installed local workerd supports dates through 2026-05-22. This does not change LAB configuration.
 const mf=new Miniflare({modules:true,script:bundle.outputFiles[0].text,compatibilityDate:'2026-05-22',cf:false,outboundService:()=>new Response('External requests disabled in local test',{status:502}),d1Databases:{DB:'synthetic-activity-db'}});t.after(()=>mf.dispose());
 const db=await mf.getD1Database('DB');
 // This smoke needs only the new activity schema; no remote or real-user database is opened.
 const migration=await readFile(new URL('../drizzle/0056_activity.sql',import.meta.url),'utf8');
 for(const statement of migration.split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
 // Minimum actual consent table and synthetic account consent; no remote data.
 await db.prepare('CREATE TABLE user_consents(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,consent_id TEXT NOT NULL,revision TEXT NOT NULL,accepted INTEGER NOT NULL,created_at TEXT NOT NULL)').run();
 for(const owner of ['synthetic-owner','synthetic-other'])for(const id of ['terms','privacy','health','team'])await db.prepare('INSERT INTO user_consents VALUES(?,?,?,?,1,?)').bind(owner+'-'+id,owner,id,CONSENT_REVISION,'2026-01-01').run();
 const post=(payload,other=false)=>mf.dispatchFetch('https://fixture.local/'+(other?'?other=1':''),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
 let response=await post({action:'connect',accountScope:'synthetic-owner',consent:true,expectedSource:null,platform:'healthkit',timezone:'UTC'});assert.equal(response.status,200);const feed=await response.json();
 const end=new Date();end.setUTCHours(0,0,0,0);const start=new Date(end.valueOf()-86400000),observedAt=new Date().toISOString();
 const sync={action:'sync',accountScope:'synthetic-owner',connectionId:feed.connection.id,generation:feed.connection.generation,version:feed.connection.version,revision:1,timezone:'UTC',days:[{date:start.toISOString().slice(0,10),timezone:'UTC',startAt:start.toISOString(),endAt:end.toISOString(),observedAt,steps:0,partial:false,method:'healthkit_cumulative',provenance:['synthetic-test-platform-aggregate']}]};
 response=await post(sync);assert.equal(response.status,200);const synced=await response.json();assert.equal(synced.days[0].steps,0);
 response=await post({...sync,accountScope:'synthetic-other'},true);assert.equal(response.status,409);
 response=await post(sync);assert.equal(response.status,200);assert.equal((await response.json()).days.length,1);
 // Workerd's own ICU date rules, not just the host Node parser.
 const civil=(date,timezone,startAt,endAt)=>({...sync.days[0],date,timezone,startAt,endAt,observedAt:endAt,steps:120});
 const gap=civil('2025-09-07','America/Santiago','2025-09-07T04:00:00.000Z','2025-09-08T03:00:00.000Z');
 const staleGap={...sync,version:synced.connection.version,revision:2,timezone:gap.timezone,days:[gap]};
 response=await post(staleGap);assert.equal(response.status,409);
 // A newly read historical day in a different timezone is not itself stale.
 const gapSync={...staleGap,days:[{...gap,observedAt:new Date(Date.parse(observedAt)+1).toISOString()}]};
 response=await post(gapSync);assert.equal(response.status,200,await response.clone().text());
 const saved=await response.json();assert.equal(saved.days.find(d=>d.date===gap.date).steps,120);
 response=await post({...gapSync,revision:3,days:[{...gap,startAt:'2025-09-07T05:00:00.000Z'}]});assert.equal(response.status,400);
 response=await mf.dispatchFetch('https://fixture.local/');assert.deepEqual(await response.json(),saved);
 // No readable samples or withdrawn app consent may mutate actual D1.
 response=await post({...gapSync,revision:3,days:[{...gapSync.days[0],steps:null}]});assert.equal(response.status,409);
 response=await mf.dispatchFetch('https://fixture.local/');assert.deepEqual(await response.json(),saved);
 await db.prepare("UPDATE user_consents SET accepted=0 WHERE user_id='synthetic-owner' AND consent_id='health'").run();
 response=await post({...gapSync,revision:3});assert.equal(response.status,403);
 response=await post({action:'connect',accountScope:'synthetic-owner',consent:true,platform:'health_connect',timezone:'UTC'});assert.equal(response.status,403);
 response=await mf.dispatchFetch('https://fixture.local/');assert.deepEqual(await response.json(),{...saved,collectionAllowed:false});
 response=await post({action:'disconnect',accountScope:'synthetic-owner',connectionId:feed.connection.id,generation:feed.connection.generation});assert.equal(response.status,200);
 response=await post({...sync,revision:3});assert.equal(response.status,403);
 await db.prepare("UPDATE user_consents SET accepted=1 WHERE user_id='synthetic-owner' AND consent_id='health'").run();
 response=await post({...sync,revision:3});assert.equal(response.status,409);
});
