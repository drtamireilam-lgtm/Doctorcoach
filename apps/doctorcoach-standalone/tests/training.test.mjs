import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile,readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { trainingStore } from '../lib/training-store.ts';
import { defaultPrescription, parsePlanItem } from '../lib/training.ts';
import { privateJson } from '../lib/private-json.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';
const oldMigration=await readFile(new URL('../drizzle/0000_friendly_jocasta.sql',import.meta.url),'utf8');
const newMigration=await readFile(new URL('../drizzle/0001_many_abomination.sql',import.meta.url),'utf8');
const laterMigrations=await Promise.all((await readdir(new URL('../drizzle/',import.meta.url))).filter(n=>/^\d{4}.*\.sql$/.test(n)&&!n.startsWith('0000_')&&!n.startsWith('0001_')).sort().map(n=>readFile(new URL('../drizzle/'+n,import.meta.url),'utf8')));
function database(seedOld=false,afterRead){
  const sql=new DatabaseSync(':memory:');sql.exec(oldMigration);
  if(seedOld){sql.prepare('INSERT INTO program_items(owner_id,exercise_id,sets,reps) VALUES (?,?,?,?)').run('old-user','goblet',3,8);sql.prepare('INSERT INTO workout_logs(owner_id,exercise_count,pain_before,pain_after) VALUES (?,?,?,?)').run('old-user',1,2,1)}
  sql.exec(newMigration);for(const migration of laterMigrations)sql.exec(migration);
  for(const owner of ['a','b','old-user'])sql.prepare("INSERT INTO user_intakes(user_id,answers_json,completed,created_at,updated_at) VALUES(?,'{}',1,'2026-01-01','2026-01-01')").run(owner);
  for(const owner of ['a','b','old-user'])sql.prepare("INSERT INTO training_access(user_id,mode,self_until,updated_at) VALUES(?,'self',?,'2026-01-01')").run(owner,new Date(Date.now()+365*86400000).toISOString());
  for(const owner of ['a','b','old-user'])for(const consent of ['terms','privacy','health','team'])sql.prepare('INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,?,?,1,?)').run(owner+'-'+consent,owner,consent,CONSENT_REVISION,'2026-01-01');
  const adapter={
    prepare(query) {
      return {
        bind(...values) {
          return {
            async first() { const row=sql.prepare(query).get(...values); afterRead?.(); return row ?? null; },
            async all() { const results=sql.prepare(query).all(...values); afterRead?.(); return {results}; },
            async run() { return sql.prepare(query).run(...values); },
          };
        },
      };
    },
    async batch(statements){sql.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sql.exec('COMMIT');return results}catch(error){sql.exec('ROLLBACK');throw error}},
  };
  return{sql,store:trainingStore(adapter)};
}

test('migration retains old programs and logs with non-destructive defaults',async()=>{
  const {store,sql}=database(true);const items=await store.getPlan('old-user');
  assert.equal(items.length,1);assert.equal(items[0].sets,3);assert.equal(items[0].reps,8);assert.equal(items[0].unit,'reps');assert.equal(items[0].notes,'');
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM workout_logs').get().n,1);
});

test('plan and template operations stay account-scoped and preserve personal edits',async()=>{
  const {store}=database();await store.savePlan('a',{...defaultPrescription('goblet'),sets:4,weight:12.5,notes:'טווח אישי'});
  await store.addTemplate('a',{templateId:'lower'});await store.addTemplate('a',{templateId:'lower'});
  const a=await store.getPlan('a');assert.equal(a.length,4);assert.equal(a.find(i=>i.exerciseId==='goblet').weight,12.5);assert.equal(a.find(i=>i.exerciseId==='balance').unit,'seconds');
  assert.equal((await store.getPlan('b')).length,0);await store.removePlan('b',{exerciseId:'goblet'});assert.equal((await store.getPlan('a')).length,4);
});

test('session resumes from persisted sets, snapshots the plan, and completes once',async()=>{
  const {store}=database();await store.savePlan('a',defaultPrescription('goblet'));
  const requestId=randomUUID();const session=await store.start('a',{requestId,before:3});
  assert.equal(session.plannedSets,2);assert.equal(session.completedSets,0);
  await store.savePlan('a',{...defaultPrescription('goblet'),sets:5,weight:40});
  const saved=await store.patch('a',{id:session.id,version:session.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:8,weight:20});
  const resumed=(await store.feed('a')).active;assert.equal(resumed.id,session.id);assert.equal(resumed.items[0].sets,2);assert.equal(resumed.items[0].results[0].weight,20);assert.equal(resumed.completedSets,1);
  const done=await store.patch('a',{id:session.id,version:saved.version,action:'finish',after:2});
  assert.equal(done.status,'completed');assert.equal(done.after,2);assert.equal(done.completedSets,1);
  const retry=await store.patch('a',{id:session.id,version:saved.version,action:'finish',after:2});assert.equal(retry.version,done.version);
  const feed=await store.feed('a');assert.equal(feed.active,null);assert.equal(feed.history.length,1);assert.equal(feed.stats.total,1);assert.equal(feed.stats.sets,1);
  assert.equal((await store.start('a',{requestId,before:3})).status,'completed');
});

test('unknown owner cannot read or mutate another account session',async()=>{
  const {store}=database();await store.savePlan('a',defaultPrescription('wall-slide'));const s=await store.start('a',{requestId:randomUUID(),before:0});
  await assert.rejects(()=>store.patch('b',{id:s.id,version:s.version,action:'cancel'}),e=>e.status===404);
  const feed=await store.feed('b');assert.equal(feed.active,null);assert.equal(feed.history.length,0);
});

test('concurrent start requests produce a single active session and stale writes conflict',async()=>{
  const {store}=database();await store.savePlan('a',defaultPrescription('walk'));
  const sessions=await Promise.all(Array.from({length:5},()=>store.start('a',{requestId:randomUUID(),before:1})));
  assert.equal(new Set(sessions.map(s=>s.id)).size,1);
  const s=sessions[0];const saved=await store.patch('a',{id:s.id,version:s.version,action:'set',exerciseId:'walk',setIndex:0,done:true,amount:15,weight:0});
  await assert.rejects(()=>store.patch('a',{id:s.id,version:s.version,action:'cancel'}),e=>e.status===409&&e.session.version===saved.version);
  assert.equal((await store.feed('a')).active.completedSets,1);
});

test('invalid inputs and empty finishes do not create fabricated performance',async()=>{
  const {store}=database();await assert.rejects(()=>store.savePlan('a',null));assert.throws(()=>parsePlanItem({...defaultPrescription('goblet'),weight:-1}));
  await store.savePlan('a',defaultPrescription('balance'));const s=await store.start('a',{requestId:randomUUID(),before:0});
  await assert.rejects(()=>store.patch('a',{id:s.id,version:s.version,action:'finish',after:0}));
  await assert.rejects(()=>store.patch('a',{id:s.id,version:s.version,action:'set',exerciseId:'balance',setIndex:90,done:true,amount:20,weight:0}));
  await assert.rejects(()=>store.patch('a',{id:s.id,version:s.version,action:'set',exerciseId:'balance',setIndex:0,done:true,amount:50000,weight:0}));
  const cancelled=await store.patch('a',{id:s.id,version:s.version,action:'cancel'});assert.equal(cancelled.status,'cancelled');
  assert.equal((await store.feed('a')).stats.total,0);assert.equal((await store.feed('a')).active,null);
});

test('private JSON responses cannot be stored by HTTP caches',()=>{
  assert.equal(privateJson({anything:'test'}).headers.get('cache-control'),'private, no-store');
});

test('embedded warmups and side roundtrip independently of repeated work occurrences',async()=>{
 const {store}=database();const warmupSets=[{amount:5,weight:10},{amount:3,weight:20}];
 await store.savePlan('a',{...defaultPrescription('goblet'),occurrenceId:'first',warmupSets,side:'left'});
 await store.savePlan('a',{...defaultPrescription('goblet'),occurrenceId:'second',warmupSets:[{amount:2,weight:5}],side:'right'});
 const plan=await store.getPlan('a');assert.deepEqual(plan[0].warmupSets,warmupSets);assert.equal(plan[0].side,'left');
 const s=await store.start('a',{requestId:randomUUID(),before:0});assert.equal(s.plannedSets,4);assert.equal(s.items[0].warmupResults.length,2);
 const saved=await store.patch('a',{id:s.id,version:s.version,action:'warmupSet',exerciseId:'goblet',occurrenceId:'second',setIndex:0,done:true,amount:4,weight:6});
 assert.equal(saved.completedSets,0);assert.equal(saved.items[0].warmupResults[0].done,false);assert.equal(saved.items[1].warmupResults[0].weight,6);assert.equal(saved.items[1].results[0].weight,0);
 assert.deepEqual((await store.feed('a')).active.items,saved.items);
 await assert.rejects(()=>store.patch('a',{id:s.id,version:s.version,action:'warmupSet',exerciseId:'goblet',occurrenceId:'second',setIndex:0,done:false,amount:4,weight:6}),e=>e.status===409);
 await assert.rejects(()=>store.patch('b',{id:s.id,version:saved.version,action:'warmupSet',exerciseId:'goblet',occurrenceId:'second',setIndex:0,done:false,amount:4,weight:6}),e=>e.status===404);
 await assert.rejects(()=>store.patch('a',{id:s.id,version:saved.version,action:'warmupSet',exerciseId:'goblet',setIndex:0,done:true,amount:4,weight:6}));
 await assert.rejects(()=>store.patch('a',{id:s.id,version:saved.version,action:'finish',after:0}));
 const work=await store.patch('a',{id:s.id,version:saved.version,action:'set',exerciseId:'goblet',occurrenceId:'first',setIndex:0,done:true,amount:8,weight:30});
 await store.patch('a',{id:s.id,version:work.version,action:'finish',after:0});assert.deepEqual((await store.feed('a')).history[0].items[1].warmupResults,saved.items[1].warmupResults);
});

test('warmup and side validation rejects invalid prescriptions and preserves omission fallback',()=>{
 const p={...defaultPrescription('goblet'),warmupSets:[{amount:4,weight:5}],side:'both'};
 assert.deepEqual(parsePlanItem({exerciseId:'goblet'},p).warmupSets,p.warmupSets);
 for(const warmupSets of [null,{},Array.from({length:21},()=>({amount:2,weight:1})),[{amount:0,weight:0}],[{amount:2,weight:Infinity}],[{amount:2,weight:-1}]])assert.throws(()=>parsePlanItem({...p,warmupSets}));
 assert.throws(()=>parsePlanItem({...p,side:'up'}));assert.deepEqual(parsePlanItem({...p,warmupSets:[]}).warmupSets,[]);
});

test('swapping before work cannot discard completed warmups and resets incompatible warmup units',async()=>{
 const {store}=database();await store.savePlan('a',{...defaultPrescription('goblet'),warmupSets:[{amount:5,weight:10}]});
 const s=await store.start('a',{requestId:randomUUID(),before:0});
 const saved=await store.patch('a',{id:s.id,version:s.version,action:'warmupSet',exerciseId:'goblet',setIndex:0,done:true,amount:5,weight:10});
 await assert.rejects(()=>store.patch('a',{id:s.id,version:saved.version,action:'swap',exerciseId:'goblet',replacementId:'walk',confirmed:true}));
 const undone=await store.patch('a',{id:s.id,version:saved.version,action:'warmupSet',exerciseId:'goblet',setIndex:0,done:false,amount:5,weight:10});
 const swapped=await store.patch('a',{id:s.id,version:undone.version,action:'swap',exerciseId:'goblet',replacementId:'walk',confirmed:true});
 assert.equal(swapped.items[0].unit,'minutes');assert.deepEqual(swapped.items[0].warmupSets,[]);assert.deepEqual(swapped.items[0].warmupResults,[]);
});

test('lifetime work-set statistics exclude preparation while session completion remains compatible',async()=>{
 const {store}=database();await store.savePlan('a',{...defaultPrescription('goblet'),sets:1});await store.savePlan('a',{...defaultPrescription('wall-slide'),sets:1,workoutSection:'warmup'});
 let s=await store.start('a',{requestId:randomUUID(),before:0});
 for(const exerciseId of ['goblet','wall-slide'])s=await store.patch('a',{id:s.id,version:s.version,action:'set',exerciseId,setIndex:0,done:true,amount:8,weight:0});
 s=await store.patch('a',{id:s.id,version:s.version,action:'finish',after:0});assert.equal(s.completedSets,2);assert.equal((await store.feed('a')).stats.sets,1);
});

test('explicit null clears self-plan side while omission preserves existing prescription',async()=>{
 const {store}=database();const p={...defaultPrescription('goblet'),side:'left'};await store.savePlan('a',p);
 await store.savePlan('a',{exerciseId:'goblet',weight:5});assert.equal((await store.getPlan('a'))[0].side,'left');
 const wire=JSON.parse(JSON.stringify({...p,side:null}));const parsed=parsePlanItem(wire,p);assert.equal('side' in parsed,false);
 const saved=await store.savePlan('a',wire);assert.equal('side' in saved,false);assert.equal('side' in (await store.getPlan('a'))[0],false);
 assert.equal('side' in (await store.start('a',{requestId:randomUUID(),before:0})).items[0],false);
});

test('partial workout export keeps targets but never reports a pending or undone set as performed',async()=>{
 const {workoutExportRows}=await import('../lib/workout-export.ts');
 const {store}=database();
 await store.savePlan('a',{...defaultPrescription('goblet'),sets:3,reps:8,weight:80,targetRpe:8,warmupSets:[{amount:5,weight:20}]});
 let session=await store.start('a',{requestId:randomUUID(),before:0});
 const patch=async data=>{session=await store.patch('a',{id:session.id,version:session.version,...data});};
 const report={action:'set',exerciseId:'goblet',amount:8,weight:80,done:true,actualRpe:6};
 await patch({...report,setIndex:0,autoNextLoad:true,step:2.5});
 await patch({...report,setIndex:2,actualRpe:9,painDuring:2});
 await patch({...report,setIndex:2,actualRpe:9,done:false});
 await patch({action:'finish',after:0});
 const {history}=await store.feed('a');
 const sets=history[0].items[0].results;
 assert.equal(sets[1].weightSource,'automatic');
 assert.ok(sets[1].weight>80);
 assert.equal(sets[2].actualRpe,9);
 const [headers,warmup,done,pending,undone]=workoutExportRows(history);
 assert.deepEqual(done.slice(3,10),['כן',8,'חזרות',80,'RPE',8,6]);
 assert.equal(done[26],80);
 for(const row of [pending,undone,warmup]){
  assert.equal(row.length,headers.length);
  assert.equal(row[3],'לא');
  assert.equal(row[8],row===warmup?'':8);
  assert.deepEqual([4,6,9,10,11,14,26].map(i=>row[i]),Array(7).fill(''));
 }
});

test('a concurrent finish cannot appear in both the active workout and history on reconnect',async t=>{
  let finish;
  const {store,sql}=database(false,()=>finish?.());
  t.after(()=>sql.close());
  await store.savePlan('a',{...defaultPrescription('goblet'),targetRpe:8});
  const session=await store.start('a',{requestId:randomUUID(),before:0});
  const saved=await store.patch('a',{id:session.id,version:session.version,action:'set',
    exerciseId:'goblet',setIndex:0,done:true,amount:8,weight:97.5,actualRpe:6,weightSource:'manual'});
  // A second device commits immediately after the first read has materialized.
  finish=()=>{
    finish=undefined;
    sql.prepare("UPDATE training_sessions SET status='completed',finished_at=?,pain_after=0,version=version+1 WHERE id=?")
      .run(new Date().toISOString(),saved.id);
  };
  const during=await store.feed('a');
  assert.equal(during.active?.id,saved.id);
  assert.deepEqual(during.history.map(s=>s.id),[]);
  assert.deepEqual({...during.stats},{total:0,week:0,sets:0});
  const after=await store.feed('a');
  assert.equal(after.active,null);
  assert.deepEqual(after.history.map(s=>s.id),[saved.id]);
  assert.deepEqual({...after.stats},{total:1,week:1,sets:1});
  assert.deepEqual(after.history[0].items,saved.items);
});

test('feed limits only history, even with tied dates, another owner and an older active workout',async t=>{
  const {store,sql}=database();
  t.after(()=>sql.close());
  const insert=sql.prepare(`INSERT INTO training_sessions
    (id,owner_id,status,items_json,started_at,finished_at,pain_before,planned_sets)
    VALUES(?,?,?,'[]',?,?,0,0)`);
  const now=new Date().toISOString();
  insert.run('open','a','active','2025-01-01',null);
  insert.run('other','b','completed',now,now);
  insert.run('cancel','a','cancelled',now,now);
  const ids=Array.from({length:51},(_,i)=>'workout-'+(100+i));
  for(const id of ids)insert.run(id,'a','completed',now,id===ids[0]?'2025-01-01':now);
  const feed=await store.feed('a');
  assert.equal(feed.active?.id,'open');
  assert.deepEqual(feed.history.map(s=>s.id),ids.slice(1).reverse());
  assert.deepEqual({...feed.stats},{total:51,week:50,sets:0});
});

test('retrying a start cannot silently drop a changed pre-workout pain report',async t=>{
  const {store,sql}=database();
  t.after(()=>sql.close());
  await store.savePlan('a',{...defaultPrescription('goblet'),targetRpe:8,weight:100});
  const requestId=randomUUID();
  const original=await store.start('a',{requestId,before:0});
  for(const id of [requestId,randomUUID()]){
    await assert.rejects(()=>store.start('a',{requestId:id,before:4}),
      e=>e.status===409&&!e.session&&/כאב/.test(e.message)&&/לא נשמר/.test(e.message));
    assert.deepEqual((await store.feed('a')).active,original);
  }
  assert.deepEqual(await store.start('a',{requestId,before:0}),original);
});

test('simultaneous starts with different pain scores confirm only the stored score',async t=>{
  const {store,sql}=database();
  t.after(()=>sql.close());
  await store.savePlan('a',defaultPrescription('goblet'));
  for(const sharedId of [false,true]){
    const id=randomUUID(),scores=sharedId?[0,5]:[5,0];
    const results=await Promise.allSettled(scores.map((before,i)=>
      store.start('a',{requestId:sharedId||i===0?id:randomUUID(),before})));
    const {active,history}=await store.feed('a');
    assert.equal(history.length,0);
    assert.ok(scores.includes(active.before));
    assert.equal(active.version,1);
    for(const [i,result] of results.entries()){
      if(scores[i]===active.before){
        assert.equal(result.status,'fulfilled');
        assert.equal(result.value.id,active.id);
      }else{
        assert.equal(result.status,'rejected');
        assert.equal(result.reason.status,409);
        assert.equal(result.reason.session,undefined);
      }
    }
    await store.patch('a',{id:active.id,version:active.version,action:'cancel'});
  }
});
