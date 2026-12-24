import test from 'node:test';
import assert from 'node:assert/strict';
import {platform,client,coach,stranger} from './platform-db.mjs';
import {activityStore} from '../lib/activity-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const day=(steps=10)=>({date:'2026-10-24',timezone:'UTC',startAt:'2026-10-24T00:00:00.000Z',endAt:'2026-10-25T00:00:00.000Z',steps,observedAt:'2026-10-25T00:00:00.000Z',partial:false,method:'healthkit_cumulative',provenance:['apple-health']});
async function connected(t){const f=platform(t);for(const user of [client,stranger])for(const id of ['terms','privacy','health','team'])f.sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run(user.userId===client.userId?'fixture-'+id:user.userId+'-'+id,user.userId,id,CONSENT_REVISION,'2026-01-01');const s=activityStore(f.db);const feed=await s.mutate(client,{accountScope:client.userId,action:'connect',platform:'healthkit',timezone:'UTC',consent:true});return {...f,s,c:feed.connection};}
test('explicit consent, missing and observed zero, lower replacement and revision retries',async t=>{const {s,c}=await connected(t);let p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day(100)]};assert.equal((await s.mutate(client,p)).days[0].steps,100);await s.mutate(client,p);await assert.rejects(()=>s.mutate(client,{accountScope:client.userId,...p,days:[day(101)]}),/revision/i);await assert.rejects(()=>s.mutate(client,{accountScope:client.userId,...p,revision:0}),/revision/i);assert.equal((await s.mutate(client,{accountScope:client.userId,...p,revision:2,days:[day(0)]})).days[0].steps,0);const missing={...day(null),date:'2026-10-23',startAt:'2026-10-23T00:00:00.000Z',endAt:'2026-10-24T00:00:00.000Z'};const mixed=await s.mutate(client,{...p,revision:3,days:[day(0),missing]});assert.equal(mixed.days.find(d=>d.date===missing.date).steps,null);assert.equal(mixed.days.find(d=>d.date==='2026-10-24').steps,0);});
test('owner isolation, revocation and source replacement reject queued data',async t=>{const {s,c}=await connected(t);const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day()]};await assert.rejects(()=>s.mutate(stranger,{...p,accountScope:stranger.userId}));await s.mutate(client,{accountScope:client.userId,action:'disconnect',connectionId:c.id,generation:c.generation});await assert.rejects(()=>s.mutate(client,p));await s.mutate(client,{accountScope:client.userId,action:'connect',platform:'health_connect',timezone:'UTC',consent:true});await assert.rejects(()=>s.mutate(client,p));assert.equal((await s.feed(client)).days.length,0);});
test('coach needs current specific scope and relationship, grants versioned',async t=>{const {s,connect,sql}=await connected(t);await connect();await assert.rejects(()=>s.feed(coach,'client'));await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:true,cardio:false,heartRate:false,version:0});assert.ok(await s.feed(coach,'client'));await assert.rejects(()=>s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:true,cardio:true,heartRate:false,version:0}));sql.prepare('UPDATE care_connections SET active=0 WHERE staff_email=?').run(coach.email);await assert.rejects(()=>s.feed(coach,'client'));});
test('consent, goals, platform provenance and exact DST boundaries validated',async t=>{const {s,c}=await connected(t);await assert.rejects(()=>s.mutate(client,{accountScope:client.userId,action:'connect',platform:'healthkit',timezone:'UTC',consent:false}));await s.mutate(client,{accountScope:client.userId,action:'goal',dailyTarget:7000,weeklyTarget:null,version:0});await assert.rejects(()=>s.mutate(client,{accountScope:client.userId,action:'goal',dailyTarget:8000,weeklyTarget:null,version:0}));const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[{...day(),date:'2026-03-08',timezone:'America/New_York',startAt:'2026-03-08T05:00:00.000Z',endAt:'2026-03-09T04:00:00.000Z',observedAt:'2026-03-09T04:00:00.000Z'}]};await s.mutate(client,p);await assert.rejects(()=>s.mutate(client,{accountScope:client.userId,...p,revision:2,days:[{...p.days[0],endAt:'2026-03-09T05:00:00.000Z'}]}));await assert.rejects(()=>s.mutate(client,{accountScope:client.userId,...p,revision:2,days:[{...p.days[0],method:'health_connect_aggregate'}]}));});

test('account binding rejects delayed connection and sync after account switch',async t=>{const {s,c}=await connected(t);await assert.rejects(()=>s.mutate(stranger,{accountScope:client.userId,action:'connect',platform:'healthkit',timezone:'UTC',consent:true}),/account/i);await assert.rejects(()=>s.mutate(client,{action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day()]}),/account/i);});
test('ingestion atomically rechecks revocation between read and write',async t=>{const {s,c,db,sql}=await connected(t);const raced=activityStore({...db,async batch(statements){sql.prepare('UPDATE activity_connections SET enabled=0 WHERE id=?').run(c.id);return db.batch(statements);}});await assert.rejects(()=>raced.mutate(client,{accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day()]}),/consent changed/i);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM activity_step_days').get().n,0);});
test('coach read rechecks grant after assembly and coach goal author is preserved',async t=>{const {s,connect,db,sql}=await connected(t);await connect();await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:true,cardio:false,heartRate:false,version:0});await s.mutate(coach,{accountScope:coach.userId,action:'goal',clientId:client.userId,dailyTarget:5000,weeklyTarget:5000,version:0});assert.equal(sql.prepare('SELECT author_role FROM activity_step_goals').get().author_role,'coach');const raced=activityStore({...db,prepare(query){const st=db.prepare(query);if(query.startsWith('SELECT * FROM activity_step_goals')){return {bind(...args){const bound=st.bind(...args);return {...bound,async all(){const rows=await bound.all();sql.prepare('UPDATE activity_shares SET steps=0').run();return rows;}};}};}return st;}});await assert.rejects(()=>raced.feed(coach,'client'),/denied/i);});
test('25 hour DST day valid; future observation and duplicate dates rejected',async t=>{const {s,c}=await connected(t);const d={...day(),date:'2025-11-02',timezone:'America/New_York',startAt:'2025-11-02T04:00:00.000Z',endAt:'2025-11-03T05:00:00.000Z',observedAt:'2025-11-03T05:00:00.000Z'};const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[d]};await s.mutate(client,p);await assert.rejects(()=>s.mutate(client,{...p,revision:2,days:[d,d]}),/Duplicate/i);await assert.rejects(()=>s.mutate(client,{...p,revision:2,days:[{...d,observedAt:'2099-01-01T00:00:00.000Z'}]}),/coverage/i);});
test('granular coach scopes stay independent and revocation is immediate',async t=>{const {s,connect}=await connected(t);await connect();await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:false,cardio:true,heartRate:false,version:0});assert.deepEqual(await s.sharedScopes(coach,'client'),{steps:false,cardio:true,heartRate:false});await assert.rejects(()=>s.feed(coach,'client'));await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:false,cardio:false,heartRate:false,version:1});assert.deepEqual(await s.sharedScopes(coach,'client'),{steps:false,cardio:false,heartRate:false});});
test('workspace coach requires active licensed membership and consent',async t=>{const {s,connect,sql}=await connected(t);await connect();const external={userId:'external',email:'external@example.test'};sql.prepare("INSERT INTO coach_workspaces(id,owner_id,owner_email,profile_json,state,plan,capacity,license_until,created_at,updated_at) VALUES('w',?,?,'{}','active','pilot',10,'2099-01-01','2026-01-01','2026-01-01')").run(external.userId,external.email);sql.prepare("INSERT INTO workspace_clients(workspace_id,client_id,state,profile_json,joined_at,updated_at) VALUES('w','client','active','{}','2026-01-01','2026-01-01')").run();await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:external.email,steps:true,cardio:false,heartRate:false,version:0});assert.ok(await s.feed(external,'client'));sql.prepare("UPDATE coach_workspaces SET state='paused'").run();await assert.rejects(()=>s.feed(external,'client'));});
test('general health/team consent revocation also blocks coach activity',async t=>{const {s,connect,sql}=await connected(t);await connect();await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:true,cardio:false,heartRate:false,version:0});sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id='client' AND consent_id='team'").run();await assert.rejects(()=>s.feed(coach,'client'));});
test('raw health fields, malformed provenance and invalid partial coverage rejected',async t=>{const {s,c}=await connected(t);const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[{...day(),heartRate:90}]};await assert.rejects(()=>s.mutate(client,p),/fields/i);await assert.rejects(()=>s.mutate(client,{...p,days:[{...day(),provenance:[]}]}),/provenance/i);await assert.rejects(()=>s.mutate(client,{...p,days:[{...day(),partial:true}]}),/coverage/i);});
import {randomUUID} from 'node:crypto';
import {defaultPrescription} from '../lib/training.ts';
import {staffReviewQueueStore} from '../lib/staff-review-queue.ts';
import {weeklyProgressStore} from '../lib/weekly-progress-store.ts';
async function privateFixture(t){const f=platform(t);await f.connect();await f.training.savePlan(client.userId,defaultPrescription('goblet'));const session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});const cardio={...defaultPrescription('goblet'),exerciseId:'cardio:walking',cardio:{activityId:'walking',mode:'steady',targets:{durationSeconds:60,heartRate:120}},results:[],cardioResult:{status:'completed',elapsedSeconds:60,metrics:{heartRate:120,maxHeartRate:150}}};f.sql.prepare('UPDATE training_sessions SET items_json=?,status=\'completed\',finished_at=? WHERE id=?').run(JSON.stringify([session.items[0],cardio]),new Date().toISOString(),session.id);return {...f,session};}
test('existing care and review APIs enforce explicit cardio and heart-rate privacy',async t=>{const f=await privateFixture(t);const queue=staffReviewQueueStore(f.db,{clinicianEmails:'doctor@example.test'});assert.equal((await f.care.bundle(coach,'client')).training.history[0].items.length,1);assert.equal((await queue.session(coach,f.session.id)).session.items.length,1);const s=activityStore(f.db);await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:false,cardio:true,heartRate:false,version:0});const visible=(await f.care.bundle(coach,'client')).training.history[0];assert.equal(visible.items.length,2);assert.equal(JSON.stringify(visible).includes('heartRate'),false);assert.equal((await f.care.bundle(client,'client')).training.history[0].items.length,2);});
test('weekly calculations apply cardio scopes before deriving minutes',async t=>{const f=await privateFixture(t);const reports=weeklyProgressStore(f.db,{clinicianEmails:'doctor@example.test'});assert.equal((await reports.report(coach,'client')).current.cardio.sessions,0);const s=activityStore(f.db);await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:false,cardio:true,heartRate:false,version:0});assert.equal((await reports.report(coach,'client')).current.cardio.minutes,1);});
test('care feed refuses cardio after share revocation during report assembly',async t=>{const f=await privateFixture(t);const s=activityStore(f.db);await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:false,cardio:true,heartRate:false,version:0});const raced={...f.db,prepare(query){const st=f.db.prepare(query);if(query.includes('FROM care_checkins WHERE client_id=? ORDER BY week'))return {bind(...args){const bound=st.bind(...args);return {...bound,async all(){const rows=await bound.all();f.sql.prepare('UPDATE activity_shares SET cardio=0').run();return rows;}};}};return st;}};const {careStore}=await import('../lib/care-store.ts');await assert.rejects(()=>careStore(raced,{clinicianEmails:'doctor@example.test'}).bundle(coach,'client'),/sharing changed/i);});
test('workspace session and prescription privacy follows independent explicit scope',async t=>{const f=await privateFixture(t);const external={userId:'external',email:'external@example.test'};f.sql.prepare("INSERT INTO coach_workspaces(id,owner_id,owner_email,profile_json,state,plan,capacity,license_until,created_at,updated_at) VALUES('w',?,?,'{}','active','pilot',10,'2099-01-01','2026-01-01','2026-01-01')").run(external.userId,external.email);f.sql.prepare("INSERT INTO workspace_clients(workspace_id,client_id,state,profile_json,joined_at,updated_at) VALUES('w','client','active','{}','2026-01-01','2026-01-01')").run();const items=f.sql.prepare('SELECT items_json FROM training_sessions WHERE id=?').get(f.session.id).items_json;f.sql.prepare("INSERT INTO workspace_programs(id,workspace_id,client_id,author_name,title,items_json,created_at) VALUES('workspace-test','w','client','test','test',?,'2026-01-01')").run(items);f.sql.prepare("INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) VALUES('workspace-program-assigned:workspace-test','external','client','workspace_program_assigned','2026-01-01')").run();f.sql.prepare("UPDATE training_sessions SET program_id='workspace-test' WHERE id=?").run(f.session.id);const {coachWorkspacesStore}=await import('../lib/coach-workspaces.ts');const store=coachWorkspacesStore(f.db);assert.equal((await store.bundle(external,'w','client')).training.history[0].items.length,1);await activityStore(f.db).mutate(client,{accountScope:client.userId,action:'share',coachEmail:external.email,steps:false,cardio:true,heartRate:false,version:0});const bundle=await store.bundle(external,'w','client');assert.equal(bundle.training.history[0].items.length,2);assert.equal(JSON.stringify(bundle).includes('heartRate'),false);});
test('timezone boundary overlaps are retained and labelled but never averaged twice',async t=>{
 // This fixture describes the week containing 24 October, not the runner's current week.
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-10-30T12:00:00Z')});const {s,c}=await connected(t);const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[{...day(1000),date:'2026-10-23',timezone:'America/New_York',startAt:'2026-10-23T04:00:00.000Z',endAt:'2026-10-24T04:00:00.000Z'},day(100)]};const feed=await s.mutate(client,p);assert.equal(feed.days.length,2);assert.equal(feed.days[0].boundaryChange,true);assert.equal(feed.summary.observedDays,1);assert.equal(feed.summary.weeklyAverage,100);});
test('review detail rechecks relationship after fetching completed session',async t=>{const f=await privateFixture(t);const raced={...f.db,prepare(query){const st=f.db.prepare(query);if(query.includes('SELECT s.* FROM training_sessions s JOIN eligible'))return {bind(...args){const bound=st.bind(...args);return {...bound,async first(){const row=await bound.first();f.sql.prepare('UPDATE care_connections SET active=0 WHERE staff_email=?').run(coach.email);return row;}};}};return st;}};await assert.rejects(()=>staffReviewQueueStore(raced).session(coach,f.session.id));});
import {staffActivity} from '../lib/staff-activity-store.ts';
test('cardio-only private notes and counts never enter unshared coach queue or staff summary',async t=>{const f=await privateFixture(t);const items=JSON.parse(f.sql.prepare('SELECT items_json FROM training_sessions WHERE id=?').get(f.session.id).items_json);f.sql.prepare('UPDATE training_sessions SET items_json=?,finish_feedback_json=? WHERE id=?').run(JSON.stringify([items[1]]),JSON.stringify({note:'PRIVATE-CARDIO-NOTE'}),f.session.id);const queue=staffReviewQueueStore(f.db);assert.equal(JSON.stringify(await queue.list(coach)).includes('PRIVATE-CARDIO-NOTE'),false);assert.equal((await staffActivity(f.db,'client',{},new Date(),coach)).completedTotal,0);await activityStore(f.db).mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:false,cardio:true,heartRate:false,version:0});assert.equal((await staffActivity(f.db,'client',{},new Date(),coach)).completedTotal,1);assert.equal(JSON.stringify(await queue.list(coach)).includes('PRIVATE-CARDIO-NOTE'),true);});
test('historical window correction preserves current zone; explicit current zone updates it',async t=>{const {s,c}=await connected(t);const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[{...day(),date:'2025-11-02',timezone:'America/New_York',startAt:'2025-11-02T04:00:00.000Z',endAt:'2025-11-03T05:00:00.000Z',observedAt:'2025-11-03T05:00:00.000Z'}]};assert.equal((await s.mutate(client,p)).connection.timezone,'UTC');assert.equal((await s.mutate(client,{...p,revision:2,timezone:'America/New_York'})).connection.timezone,'America/New_York');});
test('queue and staff summary refuse revoked cardio grant during assembly',async t=>{for(const target of ['queue','summary']){const f=await privateFixture(t);await activityStore(f.db).mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:false,cardio:true,heartRate:false,version:0});const raced={...f.db,prepare(query){const st=f.db.prepare(query);if(target==='queue'&&query.includes('SELECT * FROM events'))return {bind(...args){const b=st.bind(...args);return {...b,async all(){const rows=await b.all();f.sql.prepare('UPDATE activity_shares SET cardio=0').run();return rows;}};}};if(target==='summary'&&query.includes('FROM training_sessions training'))return {bind(...args){const b=st.bind(...args);return {...b,async first(){const row=await b.first();f.sql.prepare('UPDATE activity_shares SET cardio=0').run();return row;}};}};return st;}};await assert.rejects(()=>target==='queue'?staffReviewQueueStore(raced).list(coach):staffActivity(raced,'client',{},new Date(),coach),/sharing changed/i);}});
test('goal history preserves effective time and targets without historical default',async t=>{const {s}=await connected(t);assert.deepEqual((await s.feed(client)).goals,[]);await s.mutate(client,{accountScope:'client',action:'goal',dailyTarget:7000,weeklyTarget:null,version:0});const feed=await s.mutate(client,{accountScope:'client',action:'goal',dailyTarget:6000,weeklyTarget:null,version:1});assert.deepEqual(feed.goals.map(g=>g.dailyTarget),[7000,6000]);assert.ok(feed.goals.every(g=>Number.isFinite(Date.parse(g.effectiveAt))));});

test('staff projections remove replay fingerprints and mixed cardio feedback',async t=>{const f=await privateFixture(t);const r=f.sql.prepare('SELECT items_json FROM training_sessions WHERE id=?').get(f.session.id);const items=JSON.parse(r.items_json);items[1].cardioResult.actionPayloads={finish:JSON.stringify({heartRate:173,maxHeartRate:191})};items[1].cardioResult.actionIds=['finish'];f.sql.prepare('UPDATE training_sessions SET items_json=?,finish_feedback_json=? WHERE id=?').run(JSON.stringify(items),JSON.stringify({note:'PRIVATE-MIXED-CARDIO-NOTE'}),f.session.id);assert.equal(JSON.stringify(await f.care.bundle(coach,'client')).includes('PRIVATE-MIXED-CARDIO-NOTE'),false);assert.equal(JSON.stringify(await staffReviewQueueStore(f.db).list(coach)).includes('PRIVATE-MIXED-CARDIO-NOTE'),false);await activityStore(f.db).mutate(client,{accountScope:'client',action:'share',coachEmail:coach.email,steps:false,cardio:true,heartRate:false,version:0});const visible=JSON.stringify(await f.care.bundle(coach,'client'));assert.equal(visible.includes('actionPayloads'),false);assert.equal(visible.includes('actionIds'),false);assert.equal(/"(?:heartRate|maxHeartRate)"\s*:/.test(visible),false);});

test('read failure status persists for authorized coach without overwriting observations',async t=>{
 const {s,c,connect}=await connected(t);await connect();
 const synced=await s.mutate(client,{accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day(120)]});
 await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:true,cardio:false,heartRate:false,version:0});
 const status={accountScope:client.userId,action:'read-status',connectionId:c.id,generation:c.generation,version:synced.connection.version,status:'permission-required'};
 const failed=await s.mutate(client,status);
 assert.equal(failed.connection.status,'permission-required');assert.equal(failed.days[0].steps,120);
 assert.equal(failed.connection.lastSyncAt,synced.connection.lastSyncAt);assert.equal(failed.connection.revision,1);
 assert.equal((await s.feed(coach,'client')).connection.status,'permission-required');
 await assert.rejects(()=>s.mutate(client,status),/changed/i);
 await assert.rejects(()=>s.mutate(stranger,{...status,accountScope:stranger.userId}),/changed/i);
 await assert.rejects(()=>s.mutate(client,{...status,version:failed.connection.version,status:'connected'}),/status/i);
 await s.mutate(client,{accountScope:client.userId,action:'disconnect',connectionId:c.id,generation:c.generation});
 await assert.rejects(()=>s.mutate(client,{...status,version:failed.connection.version}),/changed/i);
});
test('unreadable/provider/error statuses retain historical values until a successful replacement',async t=>{
 const {s,c}=await connected(t);
 let feed=await s.mutate(client,{accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day(320)]});
 const lastSuccess=feed.connection.lastSyncAt;
 for(const status of ['no-readable-data','provider-required','unavailable','error']){
  feed=await s.mutate(client,{accountScope:client.userId,action:'read-status',connectionId:c.id,generation:c.generation,version:feed.connection.version,status});
  assert.equal(feed.connection.status,status);assert.equal(feed.days[0].steps,320);
  assert.equal(feed.connection.lastSyncAt,lastSuccess);assert.equal(feed.connection.revision,1);
 }
 feed=await s.mutate(client,{accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:2,days:[day(0)]});
 assert.equal(feed.connection.status,'connected');assert.equal(feed.days[0].steps,0);
});

// Synthetic delayed foreground reads must obey the same observed-time
// ordering as direct native background uploads. A new revision isn't a new read.
test('foreground sync rejects stale same-date and zone-changing snapshots without mutation',async t=>{
 const {s,c}=await connected(t);
 const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,timezone:'UTC'};
 const latest={...day(300),observedAt:'2026-10-26T12:00:00.000Z'};
 await s.mutate(client,{...p,days:[latest]});
 const otherConnection=(await s.mutate(stranger,{accountScope:stranger.userId,action:'connect',platform:'healthkit',timezone:'UTC',consent:true})).connection;
 const other=await s.mutate(stranger,{...p,accountScope:stranger.userId,connectionId:otherConnection.id,generation:otherConnection.generation,days:[{...latest,observedAt:'2026-10-28T12:00:00.000Z'}]});
 const before=await s.feed(client);
 const ny=(date)=>({...day(999),date,timezone:'America/New_York',startAt:date+'T04:00:00.000Z',endAt:new Date(Date.parse(date+'T04:00:00.000Z')+86400000).toISOString(),observedAt:'2026-10-26T11:59:59.999Z'});
 for(const stale of [
  {...p,revision:2,days:[{...latest,steps:999,observedAt:'2026-10-26T11:59:59.999Z'}]},
  {...p,revision:2,timezone:'America/New_York',days:[ny('2026-10-24')]},
  {...p,revision:2,timezone:'America/New_York',days:[ny('2026-10-23')]},
 ]){
  await assert.rejects(s.mutate(client,stale),e=>e.status===409);
  assert.deepEqual(await s.feed(client),before);assert.deepEqual(await s.feed(stranger),other);
 }
 const correction={...p,revision:2,days:[{...latest,steps:250,observedAt:'2026-10-26T12:00:00.001Z'}]};
 const updated=await s.mutate(client,correction);assert.equal(updated.days[0].steps,250);
 assert.deepEqual(await s.mutate(client,correction),updated);
 assert.equal((await s.mutate(client,{...p,revision:3,timezone:'America/New_York',days:[{...ny('2026-10-24'),steps:245,observedAt:'2026-10-26T12:00:01.000Z'}]})).connection.timezone,'America/New_York');
 assert.deepEqual(await s.feed(stranger),other);
});
test('foreground freshness check is atomic against a newer concurrent snapshot',async t=>{
 const {s,c,db}=await connected(t);
 const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,timezone:'UTC'};
 const first={...day(100),observedAt:'2026-10-26T10:00:00.000Z'};
 await s.mutate(client,{...p,revision:1,days:[first]});
 let winner;const raced=activityStore({...db,async batch(statements){
  // Winning write occurs after the delayed request read its connection,
  // but before that request's guarded transaction. The delayed revision is higher.
  winner=await s.mutate(client,{...p,revision:2,days:[{...first,steps:200,observedAt:'2026-10-26T12:00:00.000Z'}]});
  return db.batch(statements);
 }});
 await assert.rejects(raced.mutate(client,{...p,revision:3,days:[{...first,steps:150,observedAt:'2026-10-26T11:00:00.000Z'}]}),e=>e.status===409);
 assert.deepEqual(await s.feed(client),winner);
});

// Synthetic frontend envelopes must not stamp a newly evaluated browser
// timezone onto already measured OS-local windows, even on a fresh revision.
test('explicit foreground reporting timezone must match all uploaded windows, with no mutation on mismatch',async t=>{
 const {s,c}=await connected(t);
 const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,timezone:'UTC',days:[day(100)]};
 const before=await s.mutate(client,p),other=await s.feed(stranger);
 const ny={...day(200),date:'2026-10-25',timezone:'America/New_York',startAt:'2026-10-25T04:00:00.000Z',endAt:'2026-10-26T04:00:00.000Z',observedAt:'2026-10-26T04:00:00.000Z'};
 for(const mismatch of [
  {...p,revision:2,timezone:'UTC',days:[ny]},
  {...p,revision:2,timezone:ny.timezone,days:[day(100),ny]},
  {...p,revision:2,days:Array.from({length:8},(_,i)=>{const d='2026-10-'+(18+i);return {...day(i),date:d,startAt:d+'T00:00:00.000Z',endAt:new Date(Date.parse(d+'T00:00:00.000Z')+86400000).toISOString(),observedAt:'2026-10-27T00:00:00.000Z'};})},
 ]){
  await assert.rejects(s.mutate(client,mismatch),e=>e.status===400);
  assert.deepEqual(await s.feed(client),before);assert.deepEqual(await s.feed(stranger),other);
 }
 const accepted=await s.mutate(client,{...p,revision:2,timezone:ny.timezone,days:[ny]});
 assert.equal(accepted.connection.timezone,ny.timezone);assert.equal(accepted.days[0].steps,200);
});

// Synthetic only: foreground and native background must honor the same
// current app consent for collecting/persisting observations. A read failure
// is status-only and must not look like a successful snapshot.
test('foreground sync refuses an all-unreadable snapshot without changing history or the last successful sync',async t=>{
 const {s,c}=await connected(t);
 const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,timezone:'UTC',days:[day(null)]};
 const empty=await s.feed(client);
 await assert.rejects(s.mutate(client,p),e=>e.status===409);assert.deepEqual(await s.feed(client),empty);
 const saved=await s.mutate(client,{...p,days:[day(123)]});
 await assert.rejects(s.mutate(client,{...p,revision:2}),e=>e.status===409);assert.deepEqual(await s.feed(client),saved);
 const {timezone,...legacy}=p;await assert.rejects(s.mutate(client,{...legacy,revision:2}),e=>e.status===409);
 assert.deepEqual(await s.feed(client),saved);
});
test('foreground connect and sync deny withdrawn app consent; owner can still disconnect and retain history',async t=>{
 const {s,c,sql,connect}=await connected(t);await connect();
 const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day(123)]};
 await s.mutate(client,p);
 sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
 const before=await s.feed(client),other=await s.feed(stranger);
 await assert.rejects(s.mutate(client,{...p,revision:2,days:[day(999)]}),e=>e.status===403);
 await assert.rejects(s.mutate(client,p),e=>e.status===403);
 await assert.rejects(s.mutate(client,{action:'connect',accountScope:client.userId,consent:true,platform:'health_connect',timezone:'UTC'}),e=>e.status===403);
 assert.deepEqual(await s.feed(client),before);assert.deepEqual(await s.feed(stranger),other);
 const disconnected=await s.mutate(client,{action:'disconnect',accountScope:client.userId,connectionId:c.id,generation:c.generation});
 assert.equal(disconnected.connection.status,'disconnected');assert.equal(sql.prepare('SELECT COUNT(*) n FROM activity_step_days WHERE owner_id=?').get(client.userId).n,1);
});
test('foreground collection rechecks app consent at the actual connection and snapshot write boundary',async t=>{
 for(const operation of ['connect','sync']){
  const {s,c,sql,db,connect}=await connected(t);await connect();
  const before=await s.mutate(client,{accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day(123)]});
  const raced=activityStore({...db,async batch(statements){
   sql.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").run(client.userId);
   return db.batch(statements);
  }});
  const request=operation==='connect'?{action:'connect',accountScope:client.userId,consent:true,platform:'health_connect',timezone:'UTC'}:
   {action:'sync',accountScope:client.userId,connectionId:c.id,generation:c.generation,revision:2,days:[day(456)]};
  await assert.rejects(raced.mutate(client,request),e=>e.status===403);
  const final=await s.feed(client);assert.equal(final.connection.id,c.id);assert.equal(final.connection.status,before.connection.status);
  assert.equal(final.connection.revision,before.connection.revision);assert.equal(final.connection.lastSyncAt,before.connection.lastSyncAt);
  assert.deepEqual(final.days,before.days);assert.equal(sql.prepare('SELECT COUNT(*) n FROM activity_connections WHERE owner_id=?').get(client.userId).n,1);
 }
});
test('foreground delayed snapshot cannot restore access after a newer permission or consent transition during the write',async t=>{
 for(const transition of ['permission-loss','withdraw-and-reaccept']){
  const {s,c,db,sql}=await connected(t);
  const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day(123)]};
  const before=await s.mutate(client,p);
  const raced=activityStore({...db,async batch(statements){
   if(transition==='permission-loss')await s.mutate(client,{action:'read-status',accountScope:client.userId,connectionId:c.id,generation:c.generation,version:before.connection.version,status:'no-readable-data'});
   else for(const accepted of [0,1])sql.prepare("UPDATE user_consents SET accepted=? WHERE user_id=? AND consent_id='health'").run(accepted,client.userId);
   return db.batch(statements);
  }});
  await assert.rejects(raced.mutate(client,{...p,revision:2,days:[day(999)]}),e=>e.status===409);
  const after=await s.feed(client);assert.equal(after.connection.status,transition==='permission-loss'?'no-readable-data':'connected');
  assert.equal(after.connection.revision,before.connection.revision);assert.equal(after.connection.lastSyncAt,before.connection.lastSyncAt);
  assert.deepEqual(after.days,before.days);assert.ok(after.connection.version>before.connection.version);
  const fresh=await s.mutate(client,{...p,revision:2,days:[day(0)]});
  assert.equal(fresh.connection.status,'connected');assert.equal(fresh.days[0].steps,0);
 }
});

// The public activity endpoint must bind mutations to the pre-OS-read source
// version, not the newer version first seen when a delayed POST arrives.
test('public foreground stale pre-read version is rejected after completed consent or permission transitions',async t=>{
 for(const transition of ['permission-loss','withdraw-and-reaccept']){
  const {s,c,sql}=await connected(t);
  const mutate=(u,p)=>s.mutateForeground(u,p);
  const feed=await s.mutate(client,{action:'sync',accountScope:client.userId,connectionId:c.id,generation:c.generation,revision:1,days:[day(123)]});
  const request={action:'sync',accountScope:client.userId,connectionId:c.id,generation:c.generation,version:feed.connection.version,revision:2,timezone:'UTC',days:[day(999)]};
  if(transition==='permission-loss')await s.mutate(client,{action:'read-status',accountScope:client.userId,connectionId:c.id,generation:c.generation,version:feed.connection.version,status:'no-readable-data'});
  else for(const accepted of [0,1])sql.prepare("UPDATE user_consents SET accepted=? WHERE user_id=? AND consent_id='health'").run(accepted,client.userId);
  const before=await s.feed(client),other=await s.feed(stranger);
  await assert.rejects(mutate(client,request),e=>e.status===409);
  assert.deepEqual(await s.feed(client),before);assert.deepEqual(await s.feed(stranger),other);
  const fresh=await mutate(client,{...request,version:before.connection.version,days:[day(0)]});
  assert.equal(fresh.days[0].steps,0);assert.equal(fresh.connection.revision,2);
 }
});
test('public foreground unversioned sync is denied; exact ACK retries do not advance or write',async t=>{
 const {s,c}=await connected(t);
 const mutate=(u,p)=>s.mutateForeground(u,p);
 const p={action:'sync',accountScope:client.userId,connectionId:c.id,generation:c.generation,revision:1,timezone:'UTC',days:[day(123)]};
 await assert.rejects(mutate(client,p),e=>e.status===400);
 const request={...p,version:c.version},saved=await mutate(client,request);
 const replay=await mutate(client,request);assert.deepEqual(replay,saved);
 await s.mutate(client,{action:'read-status',accountScope:client.userId,connectionId:c.id,generation:c.generation,version:saved.connection.version,status:'no-readable-data'});
 await assert.rejects(mutate(client,request),e=>e.status===409);
});
test('public foreground stale connect cannot rotate a concurrently disconnected source',async t=>{
 const {s,c}=await connected(t);
 const mutate=(u,p)=>s.mutateForeground(u,p);
 const request={action:'connect',accountScope:client.userId,consent:true,platform:'health_connect',timezone:'UTC',expectedSource:{id:c.id,generation:c.generation,version:c.version}};
 await s.mutate(client,{action:'disconnect',accountScope:client.userId,connectionId:c.id,generation:c.generation});
 const before=await s.feed(client);
 await assert.rejects(mutate(client,request),e=>e.status===409);
 assert.deepEqual(await s.feed(client),before);
 const after=await mutate(client,{...request,expectedSource:{id:c.id,generation:c.generation,version:before.connection.version}});
 assert.equal(after.connection.platform,'health_connect');assert.notEqual(after.connection.id,c.id);
});

// Alternate rule versions are not compatible observations. A rejected
// snapshot must leave every authorized value and revision unchanged; a new
// native read using matching boundaries can then use the same next revision.
test('Havana rule-version mismatch is atomic, then a fresh aligned window succeeds',async t=>{
 t.mock.timers.enable({apis:['Date'],now:new Date('2026-12-22T12:00:00Z')});
 const {s,c}=await connected(t);
 const mutate=p=>s.mutateForeground(client,p);
 const source={action:'sync',accountScope:client.userId,connectionId:c.id,generation:c.generation,version:c.version,revision:1,timezone:'UTC'};
 const stored=await mutate({...source,days:[{...day(123),date:'2026-12-14',startAt:'2026-12-14T00:00:00.000Z',endAt:'2026-12-15T00:00:00.000Z',observedAt:'2026-12-15T06:00:00.000Z',provenance:['healthkit:platform-aggregate']}]});
 const zone='America/Havana',date='2026-12-15';
 const windows=[4,5].map(hour=>({...day(3456),date,timezone:zone,
  startAt:`2026-12-15T0${hour}:00:00.000Z`,endAt:`2026-12-16T0${hour}:00:00.000Z`,
  observedAt:'2026-12-16T06:00:00.000Z',provenance:['healthkit:platform-aggregate']}));
 // The current runtime chooses the local date on each side of midnight.
 // Derive fixture orientation independently of the production parser.
 const format=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});
 const aligned=windows.find(w=>format.format(Date.parse(w.startAt))===date&&format.format(Date.parse(w.startAt)-1)!==date);
 assert.ok(aligned);const divergent=windows.find(w=>w!==aligned);
 const next={...source,version:stored.connection.version,revision:2,timezone:zone};
 await assert.rejects(()=>mutate({...next,days:[divergent]}),e=>e.status===400&&e.message==='Invalid local day window');
 assert.deepEqual(await s.foregroundFeed(client),stored);
 const recovered=await mutate({...next,days:[aligned]});
 assert.equal(recovered.connection.revision,2);assert.equal(recovered.connection.timezone,zone);
 assert.equal(recovered.days.find(d=>d.date===date).steps,3456);
 assert.equal(recovered.days.find(d=>d.date==='2026-12-14').steps,123);
});

// Synthetic database race: the feed may have read the old connection and day
// rows before an independent request changes which source is authorized.
test('feed does not return a retired source to its owner or shared coach after disconnect during assembly',async t=>{
 for(const viewer of [client,coach]){
  const {s,c,db,connect}=await connected(t);await connect();
  await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:true,cardio:false,heartRate:false,version:0});
  const saved=await s.mutate(client,{accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day(123)]});
  assert.equal(saved.days[0].steps,123);
  let fired=false;const raced=activityStore({...db,prepare(query){
   const st=db.prepare(query);
   if(query.startsWith('SELECT * FROM activity_step_goals'))return {bind(...args){const b=st.bind(...args);return {...b,async all(){
    const rows=await b.all();if(!fired){fired=true;await s.mutate(client,{accountScope:client.userId,action:'disconnect',connectionId:c.id,generation:c.generation});}
    return rows;
   }};}};
   return st;
  }});
  await assert.rejects(raced.foregroundFeed(viewer,client.userId),e=>e.status===409&&e.message==='Activity source changed during read');
  assert.equal(fired,true);
  const fresh=await s.foregroundFeed(viewer,client.userId);
  assert.equal(fresh.connection.status,'disconnected');assert.deepEqual(fresh.days,[]);
 }
});
test('feed rejects mismatched connection revision and day rows after a concurrent sync',async t=>{
 const {s,c,db}=await connected(t);
 const p={accountScope:client.userId,action:'sync',connectionId:c.id,generation:c.generation,revision:1,days:[day(123)]};
 await s.mutate(client,p);
 let fired=false;const raced=activityStore({...db,prepare(query){
  const st=db.prepare(query);
  if(query.startsWith('SELECT payload_json FROM activity_step_days'))return {bind(...args){const b=st.bind(...args);return {...b,async all(){
   const rows=await b.all();if(!fired){fired=true;await s.mutate(client,{...p,revision:2,days:[day(321)]});}return rows;
  }};}};
  return st;
 }});
 await assert.rejects(raced.foregroundFeed(client),e=>e.status===409&&e.message==='Activity source changed during read');
 assert.equal(fired,true);
 const fresh=await s.foregroundFeed(client);assert.equal(fresh.connection.revision,2);assert.equal(fresh.days[0].steps,321);
});
test('feed rejects newly created source during an initially empty read, and access denial has priority',async t=>{
 const {s,c,db,connect,sql}=await connected(t);await connect();
 const raceAfterGoals=(action)=>activityStore({...db,prepare(query){
  const st=db.prepare(query);
  if(query.startsWith('SELECT * FROM activity_step_goals'))return {bind(...args){const b=st.bind(...args);return {...b,async all(){const rows=await b.all();await action();return rows;}};}};
  return st;
 }});
 const freshConnect={accountScope:stranger.userId,action:'connect',platform:'healthkit',timezone:'UTC',consent:true};
 await assert.rejects(raceAfterGoals(()=>s.mutate(stranger,freshConnect)).foregroundFeed(stranger),e=>e.status===409&&e.message==='Activity source changed during read');
 assert.ok((await s.foregroundFeed(stranger)).connection);
 await s.mutate(client,{accountScope:client.userId,action:'share',coachEmail:coach.email,steps:true,cardio:false,heartRate:false,version:0});
 const raced=raceAfterGoals(async()=>{
  await s.mutate(client,{accountScope:client.userId,action:'disconnect',connectionId:c.id,generation:c.generation});
  sql.prepare('UPDATE activity_shares SET steps=0 WHERE owner_id=? AND coach_email=?').run(client.userId,coach.email);
 });
 await assert.rejects(raced.foregroundFeed(coach,client.userId),e=>e.status===403);
});
