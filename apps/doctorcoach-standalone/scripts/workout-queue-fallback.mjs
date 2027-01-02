import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

// Use a fresh browser context with the synthetic workout API and real IndexedDB.
export async function checkQueueFallback({browser,origin,language,training,owner,program,prescription,writeCount}){
 const prior=(await training.feed(owner)).active;
 if(prior)await training.patch(owner,{id:prior.id,version:prior.version,action:'cancel'});
 program.items=[prescription];
 await training.savePlan(owner,prescription);
 const workout=await training.start(owner,{requestId:randomUUID(),before:0});
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
 const errors=[];
 const openTab=async()=>{
  const tab=await context.newPage();tab.on('pageerror',e=>errors.push(e.message));
  await tab.goto(origin+'/?lang='+language);
  await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
  return tab;
 };
 const submit=(tab,effort)=>tab.evaluate(async actualRpe=>{
  const c=window.__sync,item=c.feed.active.items[0];
  return !!await c.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:0,
   amount:8,weight:100,weightSource:'manual',targetRpe:8,actualRpe,done:true,autoNextLoad:true,step:2.5});
 },effort);
 try{
  const editor=await openTab();
  assert.ok(await submit(editor,8));
  await editor.waitForFunction(()=>window.__sync.feed.active.completedSets===1&&!window.__sync.busy);
  const stale=await openTab(),before=writeCount();
  await editor.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await editor.waitForFunction(()=>window.__sync.offline);
  assert.ok(await submit(editor,9));
  await editor.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
  const revision=await editor.evaluate(()=>window.__sync.queuedSets[0].revision);
  await stale.evaluate(()=>{
   const transaction=IDBDatabase.prototype.transaction;
   IDBDatabase.prototype.transaction=function(...args){
    const tx=transaction.apply(this,args);
    if(this.name==='doctorcoach-workout-sync'&&args[1]==='readwrite'){
     IDBDatabase.prototype.transaction=transaction;
     tx.abort();
     window.abortedQueueWrite=true;
    }
    return tx;
   };
  });
  const accepted=await submit(stale,6);
  assert.equal(await stale.evaluate(()=>window.abortedQueueWrite),true);
  assert.equal(writeCount(),before,'stale tab submitted after its queue write failed');
  assert.equal(accepted,false);
  await stale.waitForFunction(id=>window.__sync.queuedSets[0]?.revision===id&&!window.__sync.busy,revision);
  assert.match(await stale.locator('[data-sync-notice]').innerText(),language==='he'?/בחלון אחר/:/Another tab/);
  await editor.close();
  await stale.reload();
  await stale.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.queuedSets.length&&!window.__sync.busy,workout.id);
  const saved=(await training.feed(owner)).active;
  assert.deepEqual([writeCount()-before,saved.completedSets,saved.items[0].results[0].actualRpe,saved.items[0].results[1].weight],[1,1,9,97.5]);
  assert.deepEqual(errors,[]);
  console.log('PASS: aborted IndexedDB transaction preserved the offline RPE correction exactly once.',language);

  // The insert commits, then reading the rest of the queue fails. Keep the
  // calculation with the correction until the whole queue can be verified.
  await stale.evaluate(()=>{
   const getAll=IDBIndex.prototype.getAll;
   IDBIndex.prototype.getAll=function(...args){
    const request=getAll.apply(this,args),tx=this.objectStore.transaction;
    if(tx.db.name==='doctorcoach-workout-sync'&&tx.mode==='readonly'){
     IDBIndex.prototype.getAll=getAll;
     tx.abort();
     window.abortedQueueRead=true;
    }
    return request;
   };
  });
  const correctedBefore=writeCount();
  assert.ok(await submit(stale,6));
  assert.equal(await stale.evaluate(()=>window.abortedQueueRead),true);
  const snapshot=async()=>{
   const [first,second]=(await training.feed(owner)).active.items[0].results;
   return [first.actualRpe,second.weight,writeCount()-correctedBefore];
  };
  assert.deepEqual(await snapshot(),[9,97.5,0]);
  const retry=stale.locator('[data-storage-retry]');
  await retry.tap({timeout:5000});
  await stale.waitForFunction(()=>!window.__sync.busy&&!window.__sync.storageRetry&&!window.__sync.queuedSets.length);
  assert.deepEqual(await snapshot(),[6,105,1]);
  assert.equal(await stale.evaluate(()=>window.__sync.feed.active.items[0].results[1].weight),105);
  assert.equal(await stale.evaluate(async owner=>(await window.__cache.queuedWorkoutSets(owner)).length,owner),0);
  assert.deepEqual(errors,[]);
  console.log('PASS: interrupted queue read retained the RPE correction and next load until retry.',language);

  // A second tab changes the next weight after the first tab has loaded.
  // Interrupt only the destination check during a live correction.
  const manual=await openTab();
  assert.ok(await manual.evaluate(async()=>{
   const c=window.__sync,item=c.feed.active.items[0],next={...item.results[1],targetRpe:8};
   return c.rememberSetDraft(item,1,{...next,weight:91.375,weightSource:'manual'},next,false,undefined,{reviewWeight:true});
  }));
  await stale.evaluate(()=>{
   let reads=0;
   const getAll=IDBIndex.prototype.getAll;
   IDBIndex.prototype.getAll=function(...args){
    const request=getAll.apply(this,args),tx=this.objectStore.transaction;
    if(tx.db.name==='doctorcoach-pending-workouts'&&tx.mode==='readonly'&&++reads===2){
     IDBIndex.prototype.getAll=getAll;
     request.addEventListener('success',()=>{tx.abort();window.abortedLoadCheck=true;},{once:true});
    }
    return request;
   };
  });
  assert.ok(await submit(stale,9));
  await stale.waitForFunction(()=>window.abortedLoadCheck&&!window.__sync.busy,undefined,{timeout:5000});
  assert.deepEqual(await snapshot(),[9,105,2]);
  const nextRow=stale.locator('.set-line').nth(1);
  assert.equal(await stale.locator('[data-save-state]').getAttribute('data-save-state'),'pending');
  assert.equal(await nextRow.locator('[data-load-state="review"]').count(),1);
  assert.equal(await nextRow.locator('[data-load-detail="practical"]').count(),0);
  await retry.tap({timeout:5000});
  await retry.waitFor({state:'detached',timeout:6000});
  await nextRow.locator('[data-load-state="manual"]').waitFor({timeout:5000});
  assert.equal(await nextRow.locator('.smart-set-fields input:not([type=range])').first().inputValue(),'91.375');
  assert.deepEqual(await snapshot(),[9,105,2]);
  assert.deepEqual(errors,[]);
  console.log('PASS: interrupted live load check recovered manual weight without another write.',language);
 }finally{await context.close();}
}

// Interrupt the first open or abort the first read after getAll succeeds.
// Retry against the same real, populated IndexedDB.
export async function checkWorkoutStorageRetry({browser,origin,language,training,owner,program,prescription,writeCount}){
 for(const [fault,queue,paused,estimate] of [
  ['abort',true],['abort',false],['open',true],['open',false],['abort',true,true],
  ['abort',true,false,true],['abort',false,false,true],['replace',false,false,true]
 ]){
  const prior=(await training.feed(owner)).active;
  if(prior)await training.patch(owner,{id:prior.id,version:prior.version,action:'cancel'});
  program.items=[prescription];
  await training.savePlan(owner,prescription);
  const workout=await training.start(owner,{requestId:randomUUID(),before:0});
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const before=writeCount(),errors=[];
  try{
   if(estimate){
    await training.patch(owner,{id:workout.id,version:workout.version,action:'set',
     exerciseId:prescription.exerciseId,occurrenceId:prescription.occurrenceId,setIndex:0,
     weight:100,weightSource:'manual',amount:8,targetRpe:8,actualRpe:6,done:true,autoNextLoad:true,step:0});
    assert.equal((await training.feed(owner)).active.items[0].results[1].weight,105);
   }
   const url=origin+'/?lang='+language+(estimate?'&guide=1':'');
   const editor=await context.newPage();
   editor.on('pageerror',e=>errors.push(e.message));
   await editor.goto(url);
   await editor.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
   await context.setOffline(true);
   await editor.waitForFunction(()=>window.__sync.offline);
   await editor.evaluate(async({queue,estimate})=>{
    const c=window.__sync,item=c.feed.active.items[0],base={...item.results[0],targetRpe:8};
    if(estimate){
     if(queue){
      const correction={...base,actualRpe:9};
      await c.rememberSetDraft(item,0,correction,base);
      await c.patch({...correction,action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:0,done:true,autoNextLoad:true,step:0});
     }else{
      const next={...item.results[1],targetRpe:8};
      await c.rememberSetDraft(item,1,{...next,weight:91.375,weightSource:'manual'},next,false,undefined,{reviewWeight:true});
     }
     return;
    }
    const edit={...base,weight:91.375,weightSource:'manual'};
    if(queue){
     const completed={...edit,actualRpe:7};
     await c.rememberSetDraft(item,0,completed,base);
     await c.patch({...completed,action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:0,done:true});
    }else await c.rememberSetDraft(item,0,edit,base,false,undefined,{reviewWeight:true});
   },{queue,estimate});
   // Leave a matching receipt, then queue a new manual edit between the
   // reader's snapshot and the compare-and-delete transaction.
   const replacement=fault==='replace'?await editor.evaluate(async()=>{
    const {ownerId,active}=window.__sync.feed;
    const [manual]=await window.__drafts(ownerId,active.id);
    await new Promise((resolve,reject)=>{
     const open=indexedDB.open('doctorcoach-pending-workouts');
     open.onerror=()=>reject(open.error);
     open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('set-edits','readwrite');
      tx.oncomplete=()=>{db.close();resolve();};
      tx.onabort=()=>reject(tx.error);
      const receipt={...manual,revision:crypto.randomUUID(),fields:manual.base};
      delete receipt.reviewWeight;
      tx.objectStore('set-edits').put(receipt);
     };
    });
    return {...manual,revision:crypto.randomUUID(),updatedAt:Date.now()};
   }):null;
   await editor.close();
   await context.setOffline(false);
   const tab=await context.newPage();
   tab.on('pageerror',e=>errors.push(e.message));
   await tab.addInitScript(({name,fault,replacement})=>{
    if(fault==='abort'||fault==='replace'){
     const getAll=IDBIndex.prototype.getAll;
     IDBIndex.prototype.getAll=function(...args){
      const request=getAll.apply(this,args),tx=this.objectStore.transaction;
      if(tx.db.name===name&&tx.mode==='readonly'){
       IDBIndex.prototype.getAll=getAll;
       request.addEventListener('success',()=>{
        if(replacement){
         const write=tx.db.transaction('set-edits','readwrite');
         write.objectStore('set-edits').put(replacement);
         write.oncomplete=()=>{window.storageFault=true;};
        }else{tx.abort();window.storageFault=true;}
       },{once:true});
      }
      return request;
     };
     return;
    }
    const open=IDBFactory.prototype.open;
    IDBFactory.prototype.open=function(...args){
     if(args[0]!==name)return open.apply(this,args);
     IDBFactory.prototype.open=open;
     window.storageFault=true;
     return {};
    };
   },{fault,replacement,name:queue&&!paused?'doctorcoach-workout-sync':'doctorcoach-pending-workouts'});
   if(paused)await tab.route('**/api/training/bootstrap',async route=>route.fulfill({json:{
    program:{...program,access:{...program.access,canStart:false,canBuild:false}},
    feed:await training.feed(owner),logs:[],favorites:[]
   }}),{times:1});
   await tab.goto(url);
   await tab.waitForFunction(()=>window.storageFault);
   await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id,{timeout:8500});
   if(paused){
    assert.ok(await tab.evaluate(()=>window.__sync.workoutAccessPaused&&window.__sync.storageRetry));
    const counts=()=>tab.evaluate(async owner=>{
     const c=window.__sync;
     return [(await window.__cache.queuedWorkoutSets(owner)).length,(await window.__drafts(owner,c.feed.active.id)).length];
    },owner);
    assert.deepEqual(await counts(),[1,1]);
    tab.once('dialog',d=>d.accept());
    await tab.locator('.dc-workout-sync-entry button').tap({timeout:5000});
    await tab.waitForFunction(()=>!window.__sync.busy&&!window.__sync.queuedSets.length);
    assert.deepEqual(await counts(),[0,0]);
    await tab.locator('[data-access-paused] button').tap();
    await tab.waitForFunction(()=>!window.__sync.workoutAccessPaused&&!window.__sync.busy);
    assert.equal(await tab.evaluate(()=>{const c=window.__sync;return !!c.recoverSetDraft(c.feed.active.items[0],0);}),false);
    assert.equal(writeCount(),before);
    assert.equal((await training.feed(owner)).active.completedSets,0);
    assert.deepEqual(errors,[]);
    console.log('PASS: discard after interrupted draft read and paused access left no autosave on return.',language);
    continue;
   }
   const indicator=tab.locator('[data-save-state]');
   assert.equal(await indicator.getAttribute('data-save-state'),'pending');
   assert.match(await indicator.innerText(),language==='he'?/טרם נבדקו/:/not verified/);
   const next=tab.locator('.set-line').nth(1);
   const weight=next.locator('.smart-set-fields input:not([type=range])').first();
   if(estimate){
    assert.equal(await weight.inputValue(),'105');
    assert.equal(await weight.isEnabled(),true);
    assert.equal(await next.locator('[data-load-state="review"]').count(),1);
    assert.equal(await tab.locator('[data-load-detail="practical"],[data-workout-reference]').count(),0);
   }
   const retry=tab.locator('[data-storage-retry]');
   assert.equal(await tab.evaluate(()=>{const c=window.__sync;return !!c.recoverSetDraft(c.feed.active.items[0],0);}),false);
   assert.equal(await retry.innerText(),language==='he'?'בדיקה חוזרת במכשיר':'Retry device storage');
   assert.equal(writeCount(),before);
   await retry.tap();
   await retry.waitFor({state:'detached',timeout:6000});
   await tab.waitForFunction(()=>!window.__sync.busy);
   if(estimate){
    await tab.waitForFunction(value=>document.querySelectorAll('.set-line')[1]?.querySelector('.smart-set-fields input:not([type=range])')?.value===value,queue?'97.5':'91.375',{timeout:5000});
    await next.locator(queue?'[data-load-state="automatic"]':'[data-load-state="manual"]').waitFor({timeout:5000});
    assert.equal(await indicator.getAttribute('data-save-state'),queue?'saved':'pending');
    const [first,second]=(await training.feed(owner)).active.items[0].results;
    assert.deepEqual([writeCount()-before,first.actualRpe,second.weight],queue?[1,9,97.5]:[0,6,105]);
    assert.deepEqual(errors,[]);
    console.log('PASS: unverified load held until device retry',fault,queue?'effort correction':'manual choice',language);
    continue;
   }
   const row=tab.locator('.set-line').first();
   if(queue){
    assert.equal(await tab.evaluate(async()=>{const {ownerId,active}=window.__sync.feed;return (await window.__drafts(ownerId,active.id)).length;}),0);
    assert.match(await row.locator('[data-completed-summary]').innerText(),/91\.375 kg/);
    assert.equal(await tab.evaluate(async owner=>(await window.__cache.queuedWorkoutSets(owner)).length,owner),0);
   }else{
    await tab.waitForFunction(()=>document.querySelector('.set-line .smart-set-fields input:not([type=range])')?.value==='91.375');
    assert.equal(await tab.evaluate(async()=>{const {ownerId,active}=window.__sync.feed;return (await window.__drafts(ownerId,active.id))[0].fields.weight;}),91.375);
   }
   const saved=(await training.feed(owner)).active;
   assert.deepEqual([writeCount()-before,saved.completedSets,saved.items[0].results[0].weight],queue?[1,1,91.375]:[0,0,20]);
   assert.deepEqual(errors,[]);
   console.log('PASS: workout recovered after storage fault',fault,queue?'queue':'drafts',language);
  }finally{await context.close();}
 }
}

// A device-only completion and its editable fields live in separate databases.
export async function checkQueueDiscard({browser,origin,language,training,owner,program,prescription,writeCount}){
 const prior=(await training.feed(owner)).active;
 if(prior)await training.patch(owner,{id:prior.id,version:prior.version,action:'cancel'});
 const timed={...prescription,unit:'seconds',effortScale:'rir',
  load:{sourceUnit:'kg',sourceValue:prescription.weight,basis:'per-side'}};
 program.items=[timed];
 await training.savePlan(owner,timed);
 const workout=await training.start(owner,{requestId:randomUUID(),before:0});
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
 const before=writeCount(),errors=[];
 try{
  const tab=await context.newPage();
  tab.on('pageerror',e=>errors.push(e.message));
  await tab.goto(origin+'/?lang='+language);
  await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
  await context.setOffline(true);
  await tab.waitForFunction(()=>window.__sync.offline);
  const local=await tab.evaluate(async()=>{
   const c=window.__sync,item=c.feed.active.items[0],base={...item.results[0],targetRpe:8};
   const fields={...base,weight:57.125,weightSource:'manual',actualRpe:7};
   if(!await c.rememberSetDraft(item,0,fields,base))throw Error('missing test draft');
   const change={...fields,action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:0,done:true};
   await c.patch(change);
   return change;
  });
  await training.patch(owner,{...local,id:workout.id,version:workout.version,weight:56,actualRpe:9.5});
  await context.setOffline(false);
  const ready=()=>tab.waitForFunction(()=>window.__sync?.syncIssue&&!window.__sync.busy,{},{timeout:6000});
  await ready();
  const panel=tab.locator('.dc-workout-sync-entry');
  const checkComparison=async(deviceWeight,serverWeight)=>{
   await tab.addStyleTag({path:'app/workout-experience.css'});
   for(const [side,weight,actual] of [['device',deviceWeight,3],['server',serverWeight,0.5]]){
    const comparison=panel.locator('[data-sync-value='+side+']');
    const label=(await comparison.innerText()).replace(/\s+/g,' ');
    assert.ok(label.includes(weight+(language==='he'?' לכל צד × 8 שניות':' per side × 8 seconds')),label);
    assert.ok(label.includes((language==='he'?'יעד':'Target')+' RIR 2'),label);
    assert.ok(label.includes((language==='he'?'בפועל':'Actual')+' RIR '+actual),label);
    assert.ok(!label.includes('RPE'),label);
   }
   assert.equal(await tab.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  };
  await checkComparison('57.125 kg','56 kg');
  const discard=async()=>{
   tab.once('dialog',d=>d.accept());
   await panel.getByRole('button').tap({timeout:5000});
  };
  const counts=()=>tab.evaluate(async owner=>{
   const c=window.__sync;
   return [(await window.__cache.queuedWorkoutSets(owner)).length,(await window.__drafts(owner,c.feed.active.id)).length,
    c.queuedSets.length,!!c.recoverSetDraft(c.feed.active.items[0],0)];
  },owner);
  assert.deepEqual(await counts(),[1,1,1,false]);
  await tab.evaluate(()=>{
   const remove=IDBObjectStore.prototype.delete;
   IDBObjectStore.prototype.delete=function(...args){
    const req=remove.apply(this,args);
    if(this.transaction.db.name==='doctorcoach-pending-workouts'){
     IDBObjectStore.prototype.delete=remove;
     this.transaction.abort();
     window.abortedDiscard=true;
    }
    return req;
   };
  });
  await discard();
  await tab.waitForFunction(()=>window.abortedDiscard&&!window.__sync.busy,null,{timeout:5000});
  assert.deepEqual(await counts(),[1,1,1,false]);
  await tab.locator('[data-sync-notice]').filter({hasText:language==='he'?'לא ניתן למחוק כרגע':'could not be discarded'}).waitFor({timeout:4000});
  await tab.evaluate(()=>localStorage.setItem('doctorcoach:display-load-unit','lb'));
  await tab.reload();
  await ready();
  await checkComparison('125.9391 lb','123.4589 lb');
  const deviceSet=await tab.evaluate(()=>window.__sync.queuedSets[0].desired);
  assert.deepEqual([deviceSet.weight,deviceSet.actualRpe,deviceSet.targetRpe],[57.125,7,8]);
  await discard();
  await tab.waitForFunction(()=>!window.__sync.busy&&!window.__sync.queuedSets.length);
  assert.deepEqual(await counts(),[0,0,0,false]);
  assert.equal(writeCount(),before);
  const saved=(await training.feed(owner)).active.items[0].results[0];
  assert.deepEqual([saved.weight,saved.actualRpe],[56,9.5]);
  console.log('PASS: sync conflict retained seconds, per-side loads and RIR in kg and lb.',language);
  assert.deepEqual(errors,[]);
  console.log('PASS: interrupted discard retained the conflict for retry without changing the server.',language);
 }finally{await context.close();}
}

// A gateway returns HTTP 200 after commit but omits the saved set from its snapshot.
export async function checkSetReceipt({browser,origin,language,training,owner,program,prescription,writeCount}){
 const prior=(await training.feed(owner)).active;
 if(prior)await training.patch(owner,{id:prior.id,version:prior.version,action:'cancel'});
 program.items=[prescription];
 await training.savePlan(owner,prescription);
 const workout=await training.start(owner,{requestId:randomUUID(),before:0});
 const tab=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 try{
  await tab.goto(origin+'/?lang='+language);
  await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
  const before=writeCount();
  await tab.route('**/api/training',async route=>{
   if(route.request().method()!=='PATCH')return route.continue();
   const response=await route.fetch();
   assert.ok(response.ok());
   await route.fulfill({response,json:{session:{...workout,version:workout.version+1}}});
  });
  const result=await tab.evaluate(async()=>{
   const c=window.__sync,item=c.feed.active.items[0];
   return !!await c.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:0,weight:100,weightSource:'manual',amount:8,actualRpe:6,targetRpe:8,done:true,autoNextLoad:true,step:2.5});
  });
  assert.equal(result,false);
  await tab.waitForFunction(()=>window.__sync.syncIssue&&window.__sync.queuedSets.length===1&&!window.__sync.busy);
  assert.equal(writeCount()-before,1);
  await tab.unroute('**/api/training');
  await tab.reload();
  await tab.waitForFunction(()=>window.__sync?.feed.active?.completedSets===1&&!window.__sync.queuedSets.length&&!window.__sync.busy);
  const saved=(await training.feed(owner)).active;
  assert.deepEqual([writeCount()-before,saved.items[0].targetRpe,saved.items[0].results[0].actualRpe,saved.items[0].results[1].weight],[1,8,6,105]);
  // Correcting RPE must never replace the displayed prescription. The
  // store succeeds, but the reply is malformed or changes a valid bound.
  const errors=[];
  tab.on('pageerror',error=>errors.push(error.message));
  const set={action:'set',exerciseId:'bench',occurrenceId:saved.items[0].occurrenceId,amount:8,weightSource:'manual',targetRpe:8};
  assert.ok(await tab.evaluate(edit=>window.__sync.patch(edit),{...set,setIndex:1,done:false,weight:103.125,actualRpe:null}));
  await tab.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active.items[0].results[1].weightSource==='manual');
  for(const actualRpe of [9,6]){
   const priorWrites=writeCount();
   await tab.route('**/api/training',async route=>{
    const response=await route.fetch(),body=await response.json();
    const plan=body.session.items[0].prescription;
    if(actualRpe===9)plan.setReps=[{min:8,max:8},null,{min:8,max:8}];
    else plan.repsMax=12;
    await route.fulfill({response,json:body});
   },{times:1});
   const correction={...set,setIndex:0,done:true,weight:100,actualRpe,autoNextLoad:true,step:0};
   assert.equal(await tab.evaluate(edit=>window.__sync.patch(edit),correction),null);
   await tab.waitForFunction(()=>window.__sync.syncIssue&&window.__sync.queuedSets.length===1&&!window.__sync.busy);
   assert.deepEqual(await tab.evaluate(()=>window.__sync.feed.active.items[0].prescription),JSON.parse(JSON.stringify(saved.items[0].prescription)));
   await tab.reload();
   await tab.waitForFunction(value=>window.__sync?.feed.active?.items[0].results[0].actualRpe===value&&!window.__sync.queuedSets.length&&!window.__sync.busy,actualRpe);
   const item=(await training.feed(owner)).active.items[0];
   assert.deepEqual([writeCount()-priorWrites,item.targetRpe,item.results[0].actualRpe,item.results[1].weight,item.results[1].weightSource],
    [1,8,actualRpe,103.125,'manual']);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: rejected broken and changed rep ranges, recovered both RPE corrections once with manual next load',language);
 }finally{await tab.close();}
}

// A valid first set in a truncated response must not authorize the next write.
export async function checkPartialReplay({browser,origin,language,training,owner,program,prescription,writeCount}){
 const prior=(await training.feed(owner)).active;
 if(prior)await training.patch(owner,{id:prior.id,version:prior.version,action:'cancel'});
 program.items=[prescription];
 await training.savePlan(owner,prescription);
 const workout=await training.start(owner,{requestId:randomUUID(),before:0});
 const tab=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 const errors=[];
 tab.on('pageerror',error=>errors.push(error.message));
 try{
  await tab.goto(origin+'/?lang='+language);
  await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
  const before=writeCount();
  await tab.context().setOffline(true);
  await tab.waitForFunction(()=>window.__sync.offline);
  for(const [index,weight] of [100,97.5].entries()){
   await tab.evaluate(async({index,weight})=>{
    const c=window.__sync,item=c.feed.active.items[0];
    await c.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:index,weight,weightSource:'manual',amount:8,actualRpe:index?8:9,targetRpe:8,done:true});
   },{index,weight});
   await tab.waitForFunction(n=>window.__sync.queuedSets.length===n&&!window.__sync.busy,index+1);
  }
  assert.equal(writeCount(),before);
  await tab.route('**/api/training',async route=>{
   if(route.request().method()!=='PATCH')return route.continue();
   const response=await route.fetch(),data=await response.json();
   data.session.items[0].results.pop();
   await route.fulfill({response,json:data});
  });
  await tab.context().setOffline(false);
  await tab.waitForFunction(()=>!window.__sync.offline&&!window.__sync.busy);
  assert.deepEqual([writeCount()-before,...await tab.evaluate(async()=>[
   (await window.__cache.queuedWorkoutSets(window.__sync.feed.ownerId)).length,
   window.__sync.feed.active.items[0].results.length,window.__sync.syncIssue])],[1,2,3,true]);
  await tab.unroute('**/api/training');
  await tab.reload();
  await tab.waitForFunction(()=>window.__sync?.feed.active?.completedSets===2&&!window.__sync.queuedSets.length&&!window.__sync.busy);
  const saved=(await training.feed(owner)).active;
  assert.equal(writeCount()-before,2);
  assert.deepEqual(saved.items[0].results.map(row=>[row.weight,row.actualRpe,row.weightSource,row.done]),
   [[100,9,'manual',true],[97.5,8,'manual',true],[20,undefined,undefined,false]]);
  assert.deepEqual(errors,[]);
 }finally{await tab.close();}
}
