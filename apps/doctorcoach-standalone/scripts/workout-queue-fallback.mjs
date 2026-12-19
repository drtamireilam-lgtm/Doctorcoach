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
 }finally{await context.close();}
}
