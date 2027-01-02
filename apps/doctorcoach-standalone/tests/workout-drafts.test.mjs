import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../lib/workout-drafts.ts';
const saved={done:false,amount:10,weight:20,actualRpe:null,targetRpe:8};
const context={ownerId:'owner-a',sessionId:'session-a',exerciseId:'bench',occurrenceId:'slot-a',setIndex:0};
const record=()=>({...context,key:api.cachedSetKey(context),revision:'revision-a',base:{...saved,painDuring:null},fields:{...saved,weight:35.5,weightSource:'manual'},updatedAt:1});
test('cache keys separate owners, sessions, repeated exercises and set positions without delimiter collisions',()=>{
 assert.equal(typeof api.cachedSetKey,'function');
 const key=api.cachedSetKey(context);
 for(const patch of [{ownerId:'other'},{sessionId:'other'},{exerciseId:'goblet'},{occurrenceId:'slot-b'},{setIndex:1}])assert.notEqual(api.cachedSetKey({...context,...patch}),key);
 assert.notEqual(api.cachedSetKey({...context,ownerId:'a|b',sessionId:'c'}),api.cachedSetKey({...context,ownerId:'a',sessionId:'b|c'}));
});
test('only editable numeric fields are retained; performed state, names and arbitrary payload are excluded',()=>{
 assert.equal(typeof api.setDraftFields,'function');
 assert.deepEqual(api.setDraftFields({...saved,weight:33.125,painDuring:0,name:'private',done:true,token:'secret'}),{amount:10,weight:33.125,actualRpe:null,targetRpe:8,painDuring:0});
});
test('unchanged server values permit recovery; a concurrent saved edit requires explicit review',()=>{
 assert.equal(typeof api.draftRecovery,'function');
 assert.equal(api.draftRecovery(record(),context,saved),'restore');
 assert.equal(api.draftRecovery(record(),context,{...saved,weight:25}),'conflict');
 assert.equal(api.draftRecovery(record(),context,{...saved,done:true}),'conflict');
 assert.equal(api.draftRecovery(record(),context,{...saved,targetRpe:9}),'conflict');
});
test('a lost response already acknowledged by server clears only matching values; other identities never recover',()=>{
 assert.equal(typeof api.draftRecovery,'function');
 assert.equal(api.draftRecovery(record(),context,{...saved,weight:35.5,weightSource:'manual',done:true}),'synced');
 for(const patch of [{ownerId:'other'},{sessionId:'other'},{exerciseId:'goblet'},{occurrenceId:'other'},{setIndex:1}])assert.equal(api.draftRecovery(record(),{...context,...patch},saved),'ignore');
});
test('corrupt persisted fields are ignored without weakening server validation',()=>{
 assert.equal(typeof api.draftRecovery,'function');
 for(const weight of [Infinity,NaN,'35',-1,1001])assert.equal(api.draftRecovery({...record(),fields:{...record().fields,weight}},context,saved),'ignore');
 assert.equal(api.draftRecovery({...record(),revision:''},context,saved),'ignore');
});
test('editing a recovered conflict retains its original server base until explicit resolution',()=>{
 assert.equal(typeof api.makeWorkoutDraft,'function');
 const old=record(),current={...saved,weight:40},desired={...saved,weight:35.5,amount:8};
 const pending=api.makeWorkoutDraft(context,current,desired,old,true);
 assert.equal(pending.base.weight,20);
 assert.equal(pending.fields.amount,8);
 assert.equal(api.draftRecovery(pending,context,current),'conflict');
 assert.equal(api.makeWorkoutDraft(context,current,desired,old,false).base.weight,40);
});
test('unavailable device storage rejects explicitly and can be retried without caching credentials or claiming persistence',async()=>{
 const cache=await import('../lib/workout-draft-cache.ts');
 await assert.rejects(()=>cache.loadWorkoutDrafts(context.ownerId,context.sessionId),/Device draft storage unavailable/);
 await assert.rejects(()=>cache.rememberWorkoutDraft(record()),/Device draft storage unavailable/);
 await assert.rejects(()=>cache.loadWorkoutDrafts(context.ownerId,context.sessionId),/Device draft storage unavailable/);
});

test('a forced draft connection close reopens on the next edit and stale close events leave the replacement usable',async t=>{
 const connections=[],writes=[];
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB;});
 Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){
  const db={
   closed:false,close(){this.closed=true;},
   transaction(){
    if(this.closed)throw new Error('transaction on closed connection');
    const tx={objectStore:()=>({
     get(){const request={};queueMicrotask(()=>{request.onsuccess();tx.oncomplete();});return request;},
     put:d=>writes.push(d.revision)
    })};
    return tx;
   }
  };
  connections.push(db);
  const request={result:db};
  queueMicrotask(()=>request.onsuccess());
  return request;
 }}});
 const cache=await import('../lib/workout-draft-cache.ts?closed');
 await cache.rememberWorkoutDraft(record());
 const first=connections[0];
 first.close();first.onclose?.();
 await cache.rememberWorkoutDraft({...record(),revision:'b'});
 assert.equal(connections.length,2);
 first.onclose?.();
 await cache.rememberWorkoutDraft({...record(),revision:'c'});
 assert.equal(connections.length,2);
 connections[1].onversionchange();
 assert.ok(connections[1].closed);
 await cache.rememberWorkoutDraft({...record(),revision:'d'});
 assert.equal(connections.length,3);
 assert.deepEqual(writes,['revision-a','b','c','d']);
});

test('interrupted effort edits retain other fields without replaying intermediate digits',()=>{
 const initial={...saved,actualRpe:6};
 for(const [marker,expected] of [['actual',[6,7]],['target',[9,8]],['both',[6,8]]]){
  const draft=api.makeWorkoutDraft(context,initial,{...initial,actualRpe:9,targetRpe:7,weight:97.125,weightSource:'manual'},undefined,false,marker);
  assert.deepEqual([draft.fields.actualRpe,draft.fields.targetRpe],expected);
  assert.equal(draft.fields.weight,97.125);
  assert.equal(draft.fields.weightSource,'manual');
  assert.equal(api.draftRecovery(draft,context,initial),'restore');
  assert.equal(api.draftRecovery(draft,context,{...initial,actualRpe:8}),'conflict');
  assert.equal(api.draftRecovery(draft,{...context,ownerId:'another'},initial),'ignore');
  assert.equal(api.draftRecovery({...draft,incompleteEffort:'bad'},context,initial),'ignore');
 }
 const same=api.makeWorkoutDraft(context,initial,{...initial,actualRpe:9},undefined,false,'actual');
 assert.equal(api.draftRecovery(same,context,initial),'restore');
 assert.equal(api.draftRecovery(api.makeWorkoutDraft(context,initial,initial,same),context,initial),'synced');
});

test('interrupted completed weight and amount edits retain independent review flags',()=>{
 const base={...saved,done:true},both={reviewWeight:true,reviewAmount:true};
 const make=(fields,review)=>api.makeWorkoutDraft(context,base,{...base,...fields},undefined,false,undefined,review);
 const draft=make({weight:2,amount:1},both);
 assert.equal(draft.reviewAmount,true);
 assert.equal(draft.reviewWeight,true);
 assert.equal(api.draftRecovery(draft,context,base),'restore');
 assert.equal(api.draftRecovery({...draft,reviewAmount:'yes'},context,base),'ignore');
 assert.equal(api.draftRecovery(draft,context,{...base,amount:8}),'conflict');
 assert.equal(make({amount:1},both).reviewWeight,undefined);
 assert.equal(make({weight:2},both).reviewAmount,undefined);
 assert.equal(api.draftRecovery(make({},both),context,base),'synced');
});

for(const done of [false,true])test('actual effort on '+(done?'completed':'open')+' sets distinguishes a paused prefix, an invalid decimal and an intentional blank',()=>{
 const base={...saved,done,actualRpe:6};
 const cache=(actualRpe,incomplete)=>api.makeWorkoutDraft(context,base,{...base,actualRpe},undefined,false,incomplete,{reviewActual:true});
 for(const value of [null,9]){
  const draft=cache(value);
  assert.equal(draft.reviewActual,true);
  assert.equal(draft.fields.actualRpe,value);
  assert.equal(api.draftRecovery(draft,context,base),'restore');
  assert.equal(api.draftRecovery({...draft,reviewActual:'bad'},context,base),'ignore');
 }
 const invalid=cache(9,'actual');
 assert.equal(invalid.reviewActual,undefined);
 assert.equal(invalid.fields.actualRpe,6);
 assert.equal(api.draftRecovery(invalid,context,base),'restore');
 assert.equal(api.draftRecovery(cache(6),context,base),'synced');
});
test('a pending target survives recovery only for changed and complete target values on unfinished sets',()=>{
 const make=(base,targetRpe,incomplete)=>api.makeWorkoutDraft(context,base,{...base,targetRpe},undefined,false,incomplete,{reviewTarget:true});
 const draft=make(saved,7);
 assert.equal(draft.reviewTarget,true);
 assert.equal(api.draftRecovery(draft,context,saved),'restore');
 assert.equal(api.draftRecovery({...draft,reviewTarget:'yes'},context,saved),'ignore');
 assert.equal(make(saved,null).reviewTarget,true);
 assert.equal(make(saved,8).reviewTarget,undefined);
 assert.equal(make({...saved,done:true},7).reviewTarget,undefined);
 assert.equal(make(saved,7,'target').reviewTarget,undefined);
 assert.equal(make(saved,7,'actual').reviewTarget,true);
});

test('unperformed weight review includes a manual choice matching the automatic value',()=>{
 const base={...saved,weight:105,weightSource:'automatic'};
 const make=(fields,typing)=>api.makeWorkoutDraft(context,base,{...base,...fields},undefined,false,undefined,{reviewWeight:typing});
 for(const weight of [9,105,96.375]){
  const fields={weight,weightSource:'manual'};
  const draft=make(fields,true);
  assert.equal(draft.reviewWeight,true);
  assert.equal(api.draftRecovery(draft,context,base),'restore');
  assert.equal(make(fields,false).reviewWeight,undefined);
 }
 assert.equal(make({},true).reviewWeight,undefined);
});

test('interrupted reps on a pending set need review until confirmation or revert',()=>{
 const make=(amount,reviewAmount)=>api.makeWorkoutDraft(context,saved,{...saved,amount},undefined,false,undefined,{reviewAmount});
 const pending=make(1,true);
 assert.equal(pending.reviewAmount,true);
 assert.equal(api.draftRecovery(pending,context,saved),'restore');
 assert.equal(make(1,false).reviewAmount,undefined);
 const reverted=make(saved.amount,true);
 assert.equal(reverted.reviewAmount,undefined);
 assert.equal(api.draftRecovery(reverted,context,saved),'synced');
});

for(const queue of [true,false])for(const failure of ['timeout','blocked','error']){
 test((queue?'sync queue':'drafts')+' shares a bounded open and ignores late success after '+failure,async t=>{
  const requests=[],writes=[];
  const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB;});
  Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){
   const request={result:{
    closed:false,close(){this.closed=true;},
    transaction(){
     assert.equal(this.closed,false);
     const tx={objectStore:()=>({
      get(){const r={};queueMicrotask(()=>{r.onsuccess();tx.oncomplete();});return r;},
      index(name){
       assert.equal(name,'owner');
       return {getAll(ownerId){
        assert.equal(ownerId,context.ownerId);
        const r={result:[]};
        queueMicrotask(()=>{r.onsuccess();tx.oncomplete();});
        return r;
       }};
      },
      put:d=>writes.push(d.revision),add:d=>writes.push(d.revision)
     })};
     return tx;
    }
   }};
   requests.push(request);
   return request;
  }}});
  const cache=queue?await import('../lib/workout-sync-cache.ts?'+failure):await import('../lib/workout-draft-cache.ts?'+failure);
  const write=revision=>queue?cache.queueWorkoutSet({...context,key:api.cachedSetKey(context),revision,fingerprint:'test',createdAt:1,
   base:record().base,desired:{...record().fields,painDuring:null,done:true}}):cache.rememberWorkoutDraft({...record(),revision});
  t.mock.timers.enable({apis:['setTimeout']});
  const first=write('a'),second=write('b');
  assert.equal(requests.length,1);
  if(failure==='timeout')t.mock.timers.tick(5000);
  else requests[0]['on'+failure]();
  const results=await Promise.race([Promise.allSettled([first,second]),new Promise(resolve=>setImmediate(()=>resolve(null)))]);
  assert.ok(results,'both callers must settle after the open deadline');
  assert.ok(results.every(r=>r.status==='rejected'));
  if(failure==='timeout')assert.ok(results.every(r=>r.reason.name==='TimeoutError'));
  const retry=write('c');
  assert.equal(requests.length,2);
  requests[1].onsuccess();
  assert.ok(await retry);
  requests[0].onsuccess();
  assert.ok(requests[0].result.closed);
  t.mock.timers.tick(10000);
  assert.ok(await write('d'));
  assert.equal(requests.length,2);
  assert.deepEqual(writes,['c','d']);
 });
}

for(const queue of [true,false])test((queue?'sync queue':'drafts')+' abandons a stalled read and waits for transaction completion on retry',async t=>{
 const previous=Object.getOwnPropertyDescriptor(globalThis,'indexedDB');
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'indexedDB',previous);else delete globalThis.indexedDB;});
 const transactions=[];
 const db={transaction(table,mode){
  assert.equal(mode,'readonly');
  const request={result:[]};
  const tx={aborts:0,abort(){this.aborts++;},objectStore:()=>({index:()=>({getAll:()=>request})})};
  transactions.push(tx);
  return tx;
 }};
 Object.defineProperty(globalThis,'indexedDB',{configurable:true,value:{open(){
  const req={result:db};queueMicrotask(()=>req.onsuccess());return req;
 }}});
 const cache=queue?await import('../lib/workout-sync-cache.ts?read'):await import('../lib/workout-draft-cache.ts?read');
 const read=()=>queue?cache.queuedWorkoutSets(context.ownerId):cache.loadWorkoutDrafts(context.ownerId,context.sessionId);
 t.mock.timers.enable({apis:['setTimeout']});
 const first=Promise.allSettled([read()]);
 await new Promise(resolve=>setImmediate(resolve));
 t.mock.timers.tick(5000);
 const result=await Promise.race([first,new Promise(resolve=>setImmediate(()=>resolve(null)))]);
 assert.equal(result?.[0]?.reason?.name,'TimeoutError');
 assert.equal(transactions[0].aborts,1);
 const retry=read();
 await new Promise(resolve=>setImmediate(resolve));
 transactions[0].onabort();
 transactions[1].oncomplete();
 assert.deepEqual(await retry,[]);
 t.mock.timers.tick(5000);
 assert.equal(transactions[1].aborts,0);
});

test('restoring one load input does not confirm an automatic weight based on another input',()=>{
 const base={...saved,weight:100,weightSource:'automatic'};
 for(const [flag,edit] of [['reviewTarget',{amount:6}],['reviewAmount',{targetRpe:9}]]){
  const fields={...base,...edit,weight:105};
  const make=values=>api.makeWorkoutDraft(context,base,values,undefined,false,undefined,{[flag]:true});
  const cached=make(fields);
  assert.equal(cached[flag],true);
  assert.equal(api.draftRecovery(cached,context,base),'restore');
  assert.equal(make({...fields,weightSource:'manual'})[flag],undefined);
  assert.equal(make({...fields,actualRpe:7})[flag],undefined);
  assert.equal(make(base)[flag],undefined);
 }
});

test('completion elsewhere resolves matching reps without replaying a superseded preview',()=>{
 const base={...saved,weightSource:'automatic'};
 const draft=api.makeWorkoutDraft(context,base,{...base,amount:8,weight:22.5});
 const completed={...base,amount:8,weight:19,weightSource:'manual',actualRpe:9,painDuring:2,done:true};
 assert.equal(api.draftRecovery(draft,context,completed),'synced');
 assert.equal(api.draftRecovery(draft,context,{...completed,amount:7}),'conflict');
 assert.equal(api.draftRecovery({...draft,incompleteEffort:'actual'},context,completed),'conflict');
 assert.equal(api.draftRecovery(draft,{...context,ownerId:'another'},completed),'ignore');
});

test('a locally reported effort stays paired with its original weight even when only effort changed',()=>{
 const base={...saved,weightSource:'automatic'};
 const draft=api.makeWorkoutDraft(context,base,{...base,actualRpe:7});
 const completed={...base,weight:19,weightSource:'manual',actualRpe:9,painDuring:2,done:true};
 assert.deepEqual(api.recoveredSetFields(draft,completed),{...draft.fields,painDuring:2});
});

test('recovering a rep edit keeps the latest pain for open and completed sets',()=>{
 for(const done of [false,true])for(const [oldPain,newPain] of [[null,4],[0,4],[3,5],[2,0],[4,null]]){
  const base={...saved,done,painDuring:oldPain};
  const draft=api.makeWorkoutDraft(context,base,{...base,amount:8});
  const newer={...base,painDuring:newPain};
  assert.equal(api.draftRecovery(draft,context,newer),'conflict');
  assert.deepEqual(api.recoveredSetFields(draft,newer),{...draft.fields,painDuring:newPain});
  assert.equal(api.draftRecovery(draft,context,{...newer,amount:8}),'synced');
 }
});

test('another device can update pain again while the recovered count is edited',()=>{
 const base={...saved,painDuring:null};
 const draft=api.makeWorkoutDraft(context,base,{...base,amount:8});
 const newer={...base,painDuring:4};
 const edited=api.makeWorkoutDraft(context,newer,{...newer,amount:9},draft,true);
 assert.deepEqual(edited.base,draft.base);
 assert.equal(api.draftRecovery(edited,context,newer),'conflict');
 for(const done of [false,true]){
  const latest={...newer,done,painDuring:6};
  assert.equal(api.recoveredSetFields(edited,latest).painDuring,6);
  assert.equal(api.draftRecovery(edited,context,{...latest,amount:9}),'synced');
 }
});

test('deliberately changing or clearing pain in a conflict remains a local edit',()=>{
 const base={...saved,painDuring:null};
 const draft=api.makeWorkoutDraft(context,base,{...base,amount:8});
 const newer={...base,painDuring:4};
 for(const painDuring of [0,null,5]){
  const edited=api.makeWorkoutDraft(context,newer,{...newer,amount:8,painDuring},draft,true);
  for(const done of [false,true]){
   const remote={...newer,amount:8,done};
   assert.equal(api.draftRecovery(edited,context,remote),'conflict');
   assert.equal(api.recoveredSetFields(edited,remote).painDuring,painDuring);
   assert.equal(api.draftRecovery(edited,context,{...remote,painDuring}),'synced');
  }
 }
});

test('rep drafts preserve newer effort, target and reported load, including an acknowledged count',()=>{
 for(const done of [false,true]){
  const base={...saved,done,weightSource:'automatic'};
  const draft=api.makeWorkoutDraft(context,base,{...base,amount:8,weight:22.5});
  const newer={...base,weight:19,actualRpe:9.5,targetRpe:7.5};
  assert.deepEqual(api.recoveredSetFields(draft,newer),api.setDraftFields({...newer,amount:8}));
  assert.equal(api.draftRecovery(draft,context,newer),'conflict');
  assert.equal(api.draftRecovery(draft,context,{...newer,amount:8}),'synced');
 }
});

test('reviewing a rep conflict does not claim effort and manual load copied from the server',()=>{
 const draft=api.makeWorkoutDraft(context,saved,{...saved,amount:8});
 const newer={...saved,weight:19,weightSource:'manual',actualRpe:9.5,targetRpe:7.5};
 const edited=api.makeWorkoutDraft(context,newer,{...newer,amount:9},draft,true);
 const latest={...newer,weight:18,actualRpe:8.5,targetRpe:7};
 assert.deepEqual(api.recoveredSetFields(edited,latest),api.setDraftFields({...latest,amount:9}));
 assert.equal(api.draftRecovery(edited,context,{...latest,amount:9}),'synced');
 const cleared=api.makeWorkoutDraft(context,newer,{...newer,actualRpe:null,targetRpe:8},draft,true);
 assert.deepEqual(api.recoveredSetFields(cleared,latest),api.setDraftFields({...latest,actualRpe:null,targetRpe:8}));
 assert.equal(api.recoveredSetFields(cleared,{...latest,done:true}).targetRpe,7);
});

test('a mounted form and cached draft discard the same provisional weight on receipt of effort',async()=>{
 const {mergeSetDraft}=await import('../lib/set-load.ts');
 const base={...saved,weightSource:'automatic'};
 const edit={...base,amount:8,weight:22.5};
 const draft=api.makeWorkoutDraft(context,base,edit);
 const fresh={...base,amount:8,actualRpe:9,targetRpe:7,weight:21};
 assert.equal(mergeSetDraft(base,fresh,edit).weight,21);
 assert.deepEqual(api.recoveredSetFields(draft,base),draft.fields);
 assert.equal(api.recoveredSetFields(draft,{...fresh,actualRpe:null,weightSource:'manual'}).weight,21);
});

test('interrupted effort does not claim the suggested load or reps on another device',async()=>{
 const {mergeSetDraft}=await import('../lib/set-load.ts');
 const base={...saved,amount:8,weight:105,weightSource:'automatic'};
 const edit={...base,actualRpe:9};
 const draft=api.makeWorkoutDraft(context,base,edit,undefined,false,undefined,{reviewActual:true});
 for(const done of [false,true])for(const actualRpe of [9,9.5]){
  const fresh={...base,amount:7,weight:96.375,weightSource:'manual',actualRpe,painDuring:3,done};
  const expected={...fresh,actualRpe:9};
  assert.deepEqual(api.recoveredSetFields(draft,fresh),api.setDraftFields(expected));
  assert.deepEqual(mergeSetDraft(base,fresh,edit,true),expected);
  assert.equal(api.draftRecovery(draft,context,fresh),actualRpe===9?'synced':'conflict');
 }
});

test('independent rep and manual edits survive effort review but an estimate yields to a recorded weight',()=>{
 const base={...saved,weightSource:'automatic'};
 for(const weightSource of ['manual','automatic']){
  const edit={...base,weightSource,amount:8,weight:22.5,actualRpe:9};
  const draft=api.makeWorkoutDraft(context,base,edit,undefined,false,undefined,{reviewActual:true});
  assert.deepEqual(api.recoveredSetFields(draft,base),draft.fields);
  for(const remote of [{weightSource:'manual'},{done:true},{actualRpe:9.5}]){
   const fresh={...base,weight:19,...remote};
   const expected=weightSource==='manual'?edit:{...fresh,actualRpe:9,amount:8};
   assert.deepEqual(api.recoveredSetFields(draft,fresh),api.setDraftFields(expected));
  }
 }
});

for(const done of [false,true])test('restored reps cannot clear a later pain report on refresh, completed: '+done,async()=>{
 const {mergeSetDraft,nextSetLoad}=await import('../lib/set-load.ts');
 const {setAutosaveAction}=await import('../lib/set-autosave.ts');
 const {updateSet,defaultPrescription}=await import('../lib/training.ts');
 // New rows omit painDuring. Device recovery materializes the empty field as null.
 const base={done,amount:10,weight:100,targetRpe:8,...(done?{actualRpe:6}:{})};
 const cache=api.makeWorkoutDraft(context,base,{...base,amount:8});
 assert.equal(api.draftRecovery(cache,context,base),'restore');
 const form={...base,...api.recoveredSetFields(cache,base)};
 assert.equal(form.painDuring,null);
 for(const painDuring of [4,0]){
  const fresh={...base,amount:8,painDuring,weight:96.375,weightSource:'manual'};
  assert.equal(api.draftRecovery(cache,context,fresh),'synced');
  const merged=mergeSetDraft(base,fresh,form);
  assert.equal(api.sameDraftFields(merged,fresh),true,'matching reps must not arm autosave');
  // A subsequent independent correction must also carry the new report.
  const item={...defaultPrescription('bench'),occurrenceId:context.occurrenceId,sets:2,targetRpe:8,
   results:[fresh,{done:false,amount:8,weight:100}]};
  const action=setAutosaveAction(item,0,{...merged,amount:9},{enabled:true,step:0});
  const [updated]=updateSet([item],action);
  assert.deepEqual([updated.results[0].painDuring,updated.results[0].weight,updated.results[0].weightSource],[painDuring,96.375,'manual']);
  if(done)assert.equal(nextSetLoad(updated,0,{before:0,after:null},0).weight===null,painDuring>0);
 }
});

test('missing scores in a restored row are distinct from deliberate corrections',async()=>{
 const {mergeSetDraft}=await import('../lib/set-load.ts');
 const base={done:true,amount:8,weight:100,targetRpe:8};
 const fresh={...base,painDuring:4,actualRpe:7.5};
 const merged=mergeSetDraft(base,fresh,{...base,amount:9,painDuring:null,actualRpe:null});
 assert.deepEqual(api.setDraftFields(merged),api.setDraftFields({...fresh,amount:9}));
 for(const painDuring of [null,0,2]){
  const corrected=mergeSetDraft(fresh,{...fresh,amount:9},{...fresh,painDuring,actualRpe:null});
  assert.deepEqual([corrected.painDuring,corrected.actualRpe,corrected.amount],[painDuring,null,9]);
 }
});

for(const done of [false,true])test('repeated refresh keeps a restored effort with the performed load and reps, completed: '+done,async()=>{
 const {mergeSetDraft,previewNextSetLoad}=await import('../lib/set-load.ts');
 const {defaultPrescription}=await import('../lib/training.ts');
 const base={...saved,done,amount:8,weight:100,weightSource:'manual',actualRpe:done?8:null};
 const record=api.makeWorkoutDraft(context,base,{...base,actualRpe:6});
 const restored={...base,...api.recoveredSetFields(record,base)};
 const fresh={...base,amount:10,weight:120};
 assert.equal(api.draftRecovery(record,context,fresh),'conflict');
 const form=mergeSetDraft(base,fresh,restored,false,{record,context});
 const item={...defaultPrescription('bench'),occurrenceId:context.occurrenceId,sets:2,targetRpe:8,
  results:[fresh,{done:false,amount:8,weight:101.25,weightSource:'manual'}]};
 const preview=previewNextSetLoad(item,0,{before:0,after:null},form,0);
 assert.equal(preview.weight,105);
 assert.deepEqual(api.setDraftFields(form),api.recoveredSetFields(record,fresh));
 assert.equal(item.results[1].weight,101.25);
 const newer={...fresh,weight:90,amount:7,painDuring:4};
 const again=mergeSetDraft(fresh,newer,form,false,{record,context});
 assert.deepEqual(api.setDraftFields(again),api.recoveredSetFields(record,newer));
 assert.equal(previewNextSetLoad(item,0,{before:0,after:null},again,0).weight,null);
 assert.equal(newer.weight,90);
});

test('a stale, unrelated or unfinished draft cannot replace the current set on refresh',async()=>{
 const {mergeSetDraft}=await import('../lib/set-load.ts');
 const base={...saved,weight:100,amount:8};
 const fresh={...base,amount:10,weight:120,weightSource:'manual'};
 const edit={...base,actualRpe:6};
 const record=api.makeWorkoutDraft(context,base,edit);
 for(const key of ['ownerId','sessionId','exerciseId','occurrenceId','setIndex']){
  const other={...context,[key]:key==='setIndex'?1:'other'};
  assert.deepEqual(mergeSetDraft(base,fresh,edit,false,{record,context:other}),mergeSetDraft(base,fresh,edit));
 }
 const typed=api.makeWorkoutDraft(context,base,edit,undefined,false,undefined,{reviewActual:true});
 assert.equal(mergeSetDraft(base,fresh,edit,true,{record:typed,context}).weight,120);
 const changed=mergeSetDraft(base,fresh,{...edit,weight:98.75,weightSource:'manual'},false,{record,context});
 assert.equal(changed.weight,98.75);
 const synced={...fresh,weight:100,amount:8,actualRpe:6,weightSource:undefined};
 assert.equal(api.draftRecovery(record,context,synced),'synced');
 assert.ok(api.sameDraftFields(mergeSetDraft(base,synced,edit,false,{record,context}),synced));
});

for(const done of [false,true])test('partial acknowledgement cannot discard a manual load during conflict review, completed: '+done,async()=>{
 const {mergeSetDraft,automaticSetDraft}=await import('../lib/set-load.ts');
 const {defaultPrescription}=await import('../lib/training.ts');
 const slot={...context,setIndex:1};
 const base={...saved,done,weight:105,weightSource:'manual'};
 const local={...base,amount:8,weight:101.25,weightSource:'manual'};
 const record=api.makeWorkoutDraft(slot,base,local);
 const recovery={record,context:slot};
 // The other device agrees on the weight but still has ten reps.
 const partial={...base,weight:101.25,weightSource:'manual'};
 assert.equal(api.draftRecovery(record,slot,partial),'conflict');
 const form=mergeSetDraft(base,partial,local,false,recovery);
 for(const fresh of [{...base,weight:95},base,{...base,weight:98.5,painDuring:3}]){
  const merged=mergeSetDraft(partial,fresh,form,false,recovery);
  assert.deepEqual([merged.weight,merged.weightSource,merged.amount],[101.25,'manual',8]);
  assert.deepEqual(api.setDraftFields(merged),api.recoveredSetFields(record,fresh));
  const item={...defaultPrescription('bench'),sets:2,targetRpe:8,
   results:[{done:true,weight:100,amount:8,actualRpe:6},fresh]};
  assert.equal(automaticSetDraft(item,1,{before:0,after:null},merged,true,0).weight,101.25);
 }
 // An acknowledgement of the whole draft retires the device choice.
 assert.equal(api.draftRecovery(record,slot,local),'synced');
 assert.ok(api.sameDraftFields(mergeSetDraft(local,base,local,false,recovery),base));
 const newer={...form,weight:99.75};
 assert.equal(mergeSetDraft(partial,base,newer,false,recovery).weight,99.75);
});

test('partial acknowledgement cannot drop a local pain report while reps still conflict',async()=>{
 const {mergeSetDraft,previewNextSetLoad}=await import('../lib/set-load.ts');
 const {defaultPrescription}=await import('../lib/training.ts');
 const base={...saved,done:true,weight:100,actualRpe:6,painDuring:0};
 const local={...base,amount:8,painDuring:4};
 const record=api.makeWorkoutDraft(context,base,local);
 const partial={...base,painDuring:4};
 const fresh={...base,weight:95};
 const recovery={record,context};
 const form=mergeSetDraft(base,partial,local,false,recovery);
 assert.equal(api.draftRecovery(record,context,partial),'conflict');
 assert.equal(api.draftRecovery(record,context,fresh),'conflict');
 const merged=mergeSetDraft(partial,fresh,form,false,recovery);
 const item={...defaultPrescription('bench'),sets:2,targetRpe:8,
  results:[fresh,{done:false,amount:8,weight:100}]};
 assert.equal(previewNextSetLoad(item,0,{before:0,after:null},merged,0).weight,null);
 assert.deepEqual([merged.amount,merged.weight,merged.painDuring],[8,95,4]);
 assert.deepEqual(api.setDraftFields(merged),api.recoveredSetFields(record,fresh));
});

test('a pending pain clearance cannot hide a newer positive score from the load preview',async()=>{
 const {mergeSetDraft,previewNextSetLoad,automaticSetDraft,pendingSetLoadStatus}=await import('../lib/set-load.ts');
 const {defaultPrescription}=await import('../lib/training.ts');
 const session={before:0,after:null};
 for(const painDuring of [0,null]){
  const base={...saved,done:true,weight:100,actualRpe:6,painDuring:2};
  const local={...base,amount:8,painDuring};
  const record=api.makeWorkoutDraft(context,base,local);
  const partial={...base,painDuring};
  const fresh={...base,painDuring:4};
  const recovery={record,context};
  const form=mergeSetDraft(base,partial,local,false,recovery);
  const merged=mergeSetDraft(partial,fresh,form,false,recovery);
  assert.equal(merged.painDuring,painDuring,'explicit edit remains available for review');
  const next={done:false,amount:8,weight:100,weightSource:'automatic',targetRpe:8};
  const item={...defaultPrescription('bench'),sets:2,targetRpe:8,results:[fresh,next]};
  assert.equal(previewNextSetLoad(item,0,session,merged,0).weight,null);
  item.results=[merged,{...next,painDuring:4}];
  assert.equal(automaticSetDraft(item,1,session,next,true,0).weight,100);
  assert.equal(pendingSetLoadStatus(item,1,session,next).recommendation,null);
  item.results=[merged,next];
  assert.equal(previewNextSetLoad(item,0,session,merged,0).weight,105);
  assert.equal(automaticSetDraft(item,1,session,next,true,0).weight,105);
 }
});

for(const done of [false,true])test('editing reps after partial acknowledgement retains the local manual weight and pain, done='+done,async()=>{
 const {mergeSetDraft,previewNextSetLoad}=await import('../lib/set-load.ts');
 const {defaultPrescription}=await import('../lib/training.ts');
 const base={...saved,done,weight:105,weightSource:'manual',painDuring:0,actualRpe:6};
 const local={...base,amount:8,weight:101.25,painDuring:4};
 const first=api.makeWorkoutDraft(context,base,local);
 const partial={...base,weight:101.25,painDuring:4};
 assert.equal(api.draftRecovery(first,context,partial),'conflict');
 let record=first;
 for(const amount of [7,9]){
  const edited={...local,amount};
  record=api.makeWorkoutDraft(context,partial,edited,record,true);
  const fresh={...base,weight:95};
  const restored=api.recoveredSetFields(record,fresh);
  const open=mergeSetDraft(partial,fresh,edited,false,{record,context});
  const item={...defaultPrescription('bench'),sets:2,targetRpe:8,
   results:[fresh,{done:false,amount:8,weight:100}]};
  assert.equal(previewNextSetLoad(item,0,{before:0,after:null},open,0).weight,null);
  assert.deepEqual(restored,api.setDraftFields(edited));
  assert.deepEqual(api.setDraftFields(open),restored);
  assert.equal(api.draftRecovery(record,context,{...fresh,amount}),'conflict');
  assert.equal(api.draftRecovery(record,context,edited),'synced');
 }
});

test('a personal effort correction and target survive another edit after partial agreement',()=>{
 const base={...saved,weight:100,actualRpe:8,targetRpe:7};
 const local={...base,actualRpe:6,targetRpe:8,painDuring:3};
 const first=api.makeWorkoutDraft(context,base,local);
 const partial={...base,actualRpe:6,targetRpe:8};
 const edited=api.makeWorkoutDraft(context,partial,{...local,painDuring:2},first,true);
 const fresh={...base,weight:90,amount:6,actualRpe:9,targetRpe:9.5};
 assert.ok(api.sameDraftFields(api.recoveredSetFields(edited,fresh),{...local,painDuring:2}));
 assert.equal(api.recoveredSetFields(edited,{...fresh,done:true}).targetRpe,9.5);
});

test('partial agreement keeps locally edited reps but not server fields copied during review',()=>{
 const local={...saved,amount:8,weight:21,weightSource:'manual'};
 const first=api.makeWorkoutDraft(context,saved,local);
 const partial={...saved,amount:8,painDuring:4};
 const edited=api.makeWorkoutDraft(context,partial,{...local,painDuring:4,weight:22},first,true);
 const fresh={...saved,amount:7,painDuring:5};
 assert.deepEqual(api.recoveredSetFields(edited,fresh),api.setDraftFields({...fresh,amount:8,weight:22,weightSource:'manual'}));
 const synced={...local,painDuring:4};
 const later=api.makeWorkoutDraft(context,synced,{...synced,weight:22},first,true);
 assert.equal(api.recoveredSetFields(later,fresh).amount,7);
});

test('editing a conflict cannot promote a paused or incomplete effort to a confirmed report',()=>{
 const base={...saved,actualRpe:7};
 const local={...base,actualRpe:6,amount:8};
 const partial={...base,actualRpe:6};
 const fresh={...base,weight:19,actualRpe:9};
 for(const paused of [true,false]){
  const first=api.makeWorkoutDraft(context,base,local,undefined,false,undefined,{reviewActual:paused});
  const edited=api.makeWorkoutDraft(context,partial,{...local,amount:9},first,true,paused?undefined:'actual');
  assert.deepEqual(api.recoveredSetFields(edited,fresh),api.setDraftFields({...fresh,amount:9}));
 }
});

test('returning a local choice to the current server value releases it during conflict review',()=>{
 const local={...saved,amount:8,weight:22,weightSource:'manual',painDuring:3};
 const first=api.makeWorkoutDraft(context,saved,local);
 const partial={...saved,weight:21,weightSource:'manual',painDuring:4};
 const edited=api.makeWorkoutDraft(context,partial,{...partial,amount:8},first,true);
 const fresh={...partial,weight:19,painDuring:5};
 assert.deepEqual(api.recoveredSetFields(edited,fresh),api.setDraftFields({...fresh,amount:8}));
});

for(const done of [false,true])test('reviewing effort across reconnects retains manual weight, reps and pain after partial agreement, done='+done,async()=>{
 const {mergeSetDraft,previewNextSetLoad}=await import('../lib/set-load.ts');
 const {defaultPrescription}=await import('../lib/training.ts');
 const base={...saved,done,amount:10,weight:105,weightSource:'automatic',painDuring:0,actualRpe:done?8:null};
 const local={...base,weight:101.25,weightSource:'manual',amount:8,painDuring:4,actualRpe:6};
 const record=api.makeWorkoutDraft(context,base,local,undefined,false,undefined,{reviewActual:true});
 const recovery={record,context};
 const partial={...local,actualRpe:base.actualRpe};
 assert.equal(api.draftRecovery(record,context,partial),'conflict');
 const form=mergeSetDraft(base,partial,local,true,recovery);
 for(const fresh of [{...base,weight:95,amount:7},{...base,done:true,weight:97.5,actualRpe:9}]){
  const before=structuredClone({record,form,fresh});
  const merged=mergeSetDraft(partial,fresh,form,true,recovery);
  assert.deepEqual(api.setDraftFields(merged),api.recoveredSetFields(record,fresh));
  assert.deepEqual([merged.done,merged.weight,merged.weightSource,merged.amount,merged.painDuring],[fresh.done,101.25,'manual',8,4]);
  const item={...defaultPrescription('bench'),sets:2,targetRpe:8,
   results:[fresh,{done:false,amount:8,weight:100}]};
  assert.equal(previewNextSetLoad(item,0,{before:0,after:null},merged,0).weight,null);
  assert.deepEqual({record,form,fresh},before);
 }
});

test('a paused RPE keeps independent edits without taking ownership of a newer reported load',async()=>{
 const {mergeSetDraft}=await import('../lib/set-load.ts');
 const base={...saved,weight:105,weightSource:'automatic'};
 const local={...base,painDuring:4,actualRpe:6};
 const record=api.makeWorkoutDraft(context,base,local,undefined,false,undefined,{reviewActual:true});
 const partial={...base,painDuring:4};
 const fresh={...base,done:true,amount:7,weight:95,weightSource:'manual',actualRpe:9,painDuring:0};
 const merged=mergeSetDraft(partial,fresh,local,true,{record,context});
 assert.deepEqual(merged,{...fresh,painDuring:4,actualRpe:6});
 // Full acknowledgement, unrelated records, newer edits and a change of review state retire the snapshot.
 assert.deepEqual(mergeSetDraft(local,fresh,local,true,{record,context}),fresh);
 for(const recovery of [{record,context:{...context,ownerId:'other'}},{record:{...record,reviewActual:undefined},context},
   {record:{...record,incompleteEffort:'target'},context}]){
  assert.deepEqual(mergeSetDraft(partial,fresh,local,true,recovery),mergeSetDraft(partial,fresh,local,true));
 }
 assert.equal(mergeSetDraft(partial,fresh,{...local,painDuring:2},true,{record,context}).painDuring,2);
});

for(const incompleteEffort of ['actual','target','both'])test('an unfinished '+incompleteEffort+' retains independent edits across consecutive refreshes',async()=>{
 const {mergeSetDraft}=await import('../lib/set-load.ts');
 const base={...saved,weight:105,weightSource:'automatic',painDuring:0};
 const local={...base,weight:101.25,weightSource:'manual',amount:8,painDuring:4};
 const record=api.makeWorkoutDraft(context,base,local,undefined,false,incompleteEffort);
 const recovery={record,context,incompleteEffort};
 const partial={...local,amount:base.amount};
 const fresh={...base,amount:7,weight:95,actualRpe:9,targetRpe:7};
 const first=mergeSetDraft(base,partial,local,false,recovery);
 const merged=mergeSetDraft(partial,fresh,first,false,recovery);
 assert.deepEqual(api.setDraftFields(merged),api.recoveredSetFields(record,fresh));
 assert.deepEqual([merged.weight,merged.weightSource,merged.amount,merged.painDuring,merged.actualRpe,merged.targetRpe],[101.25,'manual',8,4,9,7]);
 assert.equal(api.draftRecovery(record,context,merged),'conflict');
 // An unrelated record, a newer edit or an already resolved input cannot reclaim the old fields.
 for(const other of [{...recovery,context:{...context,sessionId:'other'}},{record,context}]){
  assert.deepEqual(mergeSetDraft(partial,fresh,first,false,other),mergeSetDraft(partial,fresh,first));
 }
 assert.equal(mergeSetDraft(partial,fresh,{...first,weight:98},false,recovery).weight,98);
});

for(const done of [false,true])test('an effort edit without a device snapshot stays paired with its set on refresh, done='+done,async()=>{
 const {mergeSetDraft,previewNextSetLoad}=await import('../lib/set-load.ts');
 const base={...saved,done,weight:100,amount:8,weightSource:'automatic',actualRpe:done?8:null};
 const edit={...base,actualRpe:6};
 const fresh={...base,weight:120,weightSource:'manual',amount:10};
 const form=mergeSetDraft(base,fresh,edit);
 assert.deepEqual(api.setDraftFields(form),api.setDraftFields(edit));
 const exercise={exerciseId:'bench',unit:'reps',sets:2,targetRpe:8,results:[fresh,{done:false,amount:8,weight:101.25,weightSource:'manual'}]};
 assert.equal(previewNextSetLoad(exercise,0,{before:0,after:null},form,0).weight,105);
 assert.equal(exercise.results[1].weight,101.25);
 assert.equal(fresh.weight,120);
 const reported=mergeSetDraft(base,{...fresh,painDuring:4},edit);
 assert.equal(reported.painDuring,4);
 assert.equal(previewNextSetLoad(exercise,0,{before:0,after:null},reported,0).weight,null);
});

test('conflicting weight or count requires review even when the server already matches the edited RPE',async()=>{
 const {effortReportConflict,mergeSetDraft}=await import('../lib/set-load.ts');
 const base={...saved,done:true,weight:100,amount:8,weightSource:'manual',actualRpe:8};
 const edit={...base,actualRpe:6};
 for(const patch of [{weight:120},{amount:10}]){
  const fresh={...edit,...patch};
  const conflict=effortReportConflict(base,fresh,edit);
  assert.equal(conflict,true);
  const local=mergeSetDraft(base,fresh,edit);
  const again=mergeSetDraft(fresh,{...fresh,weight:90,amount:7,actualRpe:9,painDuring:3},local,false,undefined,conflict);
  assert.deepEqual(api.setDraftFields(again),api.setDraftFields({...edit,painDuring:3}));
  assert.equal(effortReportConflict(base,fresh,edit,true),false);
  assert.equal(effortReportConflict(base,fresh,{...edit,actualRpe:null}),false);
  assert.equal(effortReportConflict(base,fresh,base),false);
  assert.equal(effortReportConflict(base,fresh,fresh),false);
 }
 assert.equal(effortReportConflict(base,edit,edit),false);
 assert.equal(effortReportConflict(base,{...base,painDuring:3},edit),false);
});

for(const change of [{actualRpe:6},{weight:96.375,weightSource:'manual'},{painDuring:3}]){
 test('a previous workout snapshot cannot clear a restored draft for '+Object.keys(change)[0],()=>{
  const base={...saved,weight:100,weightSource:'manual',actualRpe:9,painDuring:0};
  const fields={...base,...change};
  const at=sessionVersion=>({...context,sessionVersion});
  const draft=api.makeWorkoutDraft(at(4),base,fields);
  assert.equal(api.draftRecovery(draft,at(3),fields),'conflict');
  assert.equal(api.draftRecovery(draft,at(3),base),'conflict');
  assert.equal(api.draftRecovery(draft,context,fields),'conflict');
  assert.equal(api.draftRecovery(draft,at(4),base),'restore');
  assert.equal(api.draftRecovery(draft,at(5),fields),'synced');
  // Editing while reviewing an older response must not lower the revision.
  const revised=api.makeWorkoutDraft(at(3),fields,{...fields,amount:7},draft,true);
  assert.equal(api.draftRecovery(revised,at(3),revised.fields),'conflict');
  assert.equal(api.draftRecovery(revised,at(5),revised.fields),'synced');
  assert.equal(api.draftRecovery(draft,{...at(3),ownerId:'another'},fields),'ignore');
  assert.equal(api.draftRecovery(api.makeWorkoutDraft(context,base,fields),at(5),fields),'synced');
 });
}

for(const done of [false,true])for(const origin of ['automatic','planned']){
 test('an RPE correction keeps an identical manual load after refresh and reload, '+origin+', done='+done,async()=>{
  const {mergeSetDraft}=await import('../lib/set-load.ts');
  const {updateSet}=await import('../lib/training.ts');
  const base={...saved,done,amount:8,weight:96.375,actualRpe:done?8:null,
   ...(origin==='automatic'?{weightSource:'automatic'}:{})};
  const local={...base,actualRpe:6};
  const record=api.makeWorkoutDraft(context,base,local);
  const item={exerciseId:context.exerciseId,occurrenceId:context.occurrenceId,unit:'reps',results:[base]};
  const write=(exercise,fields)=>updateSet([exercise],{...context,...fields})[0];
  // The other device explicitly chose the same number. Only the RPE is outstanding.
  const selected=write(item,{...base,weightSource:'manual'});
  const fresh={...selected.results[0],targetRpe:8};
  const expected=api.setDraftFields({...fresh,actualRpe:6});
  assert.equal(api.draftRecovery(record,context,fresh),'conflict');
  assert.deepEqual(api.recoveredSetFields(record,fresh),expected);
  assert.deepEqual(api.setDraftFields(mergeSetDraft(base,fresh,local,false,{record,context})),expected);
  // A lost save response must not leave the same correction pending indefinitely.
  const confirmed={...write(selected,local).results[0],targetRpe:8};
  assert.equal(confirmed.weightSource,'manual');
  assert.equal(api.draftRecovery(record,context,confirmed),'synced');
  const changed={...confirmed,weight:97.5};
  assert.equal(api.draftRecovery(record,context,changed),'conflict');
  assert.ok(api.sameDraftFields(api.recoveredSetFields(record,changed),local));
 });
}
