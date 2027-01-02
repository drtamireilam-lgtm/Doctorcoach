import {checkLocalPackRecovery,checkSpokenEffort} from './local-dictation-recovery.mjs';
import {checkQueueFallback,checkWorkoutStorageRetry,checkSetReceipt,checkPartialReplay,checkQueueDiscard} from './workout-queue-fallback.mjs';
// Synthetic isolated React + real Chromium IndexedDB + SQLite training store.
// Never accesses any real account or live application.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,realpath} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium,expect} from '@playwright/test';
import {platform,client,coach} from '../tests/platform-db.mjs';
import {completedWorkoutCorrectionStore} from '../lib/completed-workout-correction-store.ts';
import {defaultPrescription,updateSet} from '../lib/training.ts';
import {prepareQueuedSet,matchQueuedSet} from '../lib/workout-sync.ts';
// Wait for the result of the IndexedDB read, not the Promise returned by
// an async browser predicate. Leaving the page early can abort the draft put.
async function waitForDraft(page,read,arg,{timeout=30000}={}){
 let value;
 await expect.poll(async()=>{
  value=await page.evaluate(read,arg);
  return value;
 },{timeout,intervals:[25,50,100]}).toBeTruthy();
 return value;
}
const language=process.env.DC_SYNC_LANGUAGE??'he';assert.ok(['he','en'].includes(language));
const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});
const dir=await mkdtemp(join(runtime,'smart-sync-')),cleanup=[];
const freshFixture=async()=>{
 const fixture=platform({after:fn=>cleanup.push(fn)});
 await fixture.connect();
 return fixture;
};
let f=await freshFixture();
const prescription={...defaultPrescription('bench'),occurrenceId:'synthetic-slot',sets:3,reps:8,weight:20,targetRpe:8};
await f.training.savePlan(client.userId,prescription);
const started=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
await writeFile(join(dir,'index.html'),'<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
await writeFile(join(dir,'main.tsx'),`import React from 'react';import {createRoot} from 'react-dom/client';import {useTraining} from '../../hooks/use-training';import {WorkoutSyncStatus} from '../../components/workout-sync-status';import {TrainingDashboard,WorkoutWorkspace} from '../../components/training-workspace';import {LanguageProvider,Localize} from '../../components/language-provider';import * as cache from '../../lib/workout-sync-cache';import {loadWorkoutDrafts} from '../../lib/workout-draft-cache';
import {CompletedWorkoutCorrection} from '../../components/completed-workout-correction';
import {WorkoutFollowupForm} from '../../components/workout-context';
import {HomeWorkoutFollowup} from '../../components/home-workout-followup';
const checkinId=new URLSearchParams(location.search).get('checkin');
const correctId=new URLSearchParams(location.search).get('correct');
const onDraftChange=dirty=>{window.__workoutDirty=dirty;};
function App(){const c=useTraining();window.__sync=c;window.__cache=cache;window.__drafts=loadWorkoutDrafts;
 if(new URLSearchParams(location.search).has('dashboard'))return c.auth==='ready'?<TrainingDashboard controller={c} go={()=>false}/>:null;
 if(checkinId==='home'){
  return c.auth==='ready'&&c.feed.ownerId&&!c.feed.active?<HomeWorkoutFollowup key={'home-followup:'+c.feed.ownerId} controller={c} go={()=>false}/>:null;
 }
 if(checkinId){
  const session=c.feed.history.find(s=>s.id===checkinId);
  return session?<><WorkoutFollowupForm session={session} controller={c}/><Localize><div data-sync-notice>{c.notice}</div></Localize></>:null;
 }
 if(correctId){
  const session=c.feed.history.find(s=>s.id===correctId);
  return session?<CompletedWorkoutCorrection session={session} controller={c}/>:null;
 }
 return <><WorkoutWorkspace onDraftChange={onDraftChange} guideAvailable={new URLSearchParams(location.search).has('guide')} controller={c} go={()=>{}}/><Localize><div data-sync-notice role="status">{c.notice}</div></Localize></>}
createRoot(document.getElementById('root')).render(<LanguageProvider><App/></LanguageProvider>);`);
const program={items:[prescription],split:null,access:{canStart:true,canBuild:true,mode:'self',programId:null},workoutPreference:{mode:'fixed',version:0}};
let holdSignOut=false;
const signOutBody=Promise.withResolvers();
let reads=0,writes=0,committedWrites=0,denied=false,server,browser;
try{
 server=await createServer({configFile:false,root:dir,cacheDir:join(dir,'cache'),define:{'process.env.NEXT_PUBLIC_DC_ANATOMY_TARGET':JSON.stringify('local-development')},publicDir:resolve('public'),plugins:[react(),{name:'synthetic-workout-api',configureServer(vite){
 vite.middlewares.use(async(req,res,next)=>{
  const url=new URL(req.url,'http://localhost');if(!url.pathname.startsWith('/api/'))return next();
  const respond=(code,data)=>{res.statusCode=code;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(data));};
  try{
   if(url.pathname==='/api/training/bootstrap'&&req.method==='GET')reads++;
   if(holdSignOut&&url.pathname==='/api/training'&&req.method==='PATCH'){
    holdSignOut=false;
    res.writeHead(401,{'Content-Type':'application/json'});
    res.write('{"error":');
    await signOutBody.promise;
    return res.end('"synthetic account changed"}');
   }
   if(denied&&['/api/training','/api/training/bootstrap'].includes(url.pathname))return respond(401,{error:'signed out'});
   if(url.pathname==='/api/training/bootstrap'&&req.method==='GET')return respond(200,{program,feed:await f.training.feed(client.userId),logs:[],favorites:[]});
   if(url.pathname==='/api/program')return respond(200,program);
   if(url.pathname==='/api/logs')return respond(200,{logs:[]});
   if(url.pathname==='/api/favorites')return respond(200,{favorites:[]});
   if(url.pathname==='/api/training'){
    if(req.method==='GET')return respond(200,await f.training.feed(client.userId));
    let body='';for await(const bytes of req)body+=bytes;const payload=JSON.parse(body);writes++;
    const session=await f.training.patch(client.userId,payload);committedWrites++;return respond(200,{session});
   }
   return respond(200,{});
  }catch(e){return respond(e.status??500,{error:e.message,session:e.session});}
 });
 }}],resolve:{alias:{'@':resolve('.')}},server:{watch:null,host:'127.0.0.1',port:37894,strictPort:false,fs:{allow:[resolve('.'),await realpath('node_modules')]}}});
 await server.listen();const address=server.httpServer?.address();assert.ok(address&&typeof address==='object');const origin='http://127.0.0.1:'+address.port;browser=await chromium.launch({executablePath:process.env.DC_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 // A connection can return while the first workout read is still failing.
 // Only the interrupted GET may retry, once per refresh, even on duplicate events.
 for(const outcome of ['interrupted','twice','no reconnect','suspended','success','denied','restricted']){
  const tab=await context.newPage();
  tab.on('pageerror',e=>errors.push(e.message));
  let attempts=0;
  const arrived=tab.waitForRequest('**/api/training/bootstrap'),release=Promise.withResolvers();
  await tab.route('**/api/training/bootstrap',async route=>{
   if(++attempts===1){
    await release.promise;
    if(outcome==='denied'||outcome==='restricted')return route.fulfill({status:outcome==='denied'?401:403,json:{error:'synthetic denial'}});
    if(outcome!=='success')return route.abort('internetdisconnected');
   }
   if(outcome==='twice')return route.abort('internetdisconnected');
   return route.continue();
  });
  await tab.goto(origin+'/?lang='+language,{waitUntil:'domcontentloaded'});
  await arrived;
  await tab.evaluate(outcome=>{
   window.dispatchEvent(new Event('offline'));
   if(outcome==='no reconnect')return;
   window.dispatchEvent(new Event('online'));
   window.dispatchEvent(new Event('online'));
   if(outcome==='suspended')window.dispatchEvent(new Event('pagehide'));
  },outcome);
  release.resolve();
  await tab.waitForFunction(()=>window.__sync&&window.__sync.auth!=='loading'&&!window.__sync.busy,null,{timeout:8000});
  const ready=outcome==='success'||outcome==='interrupted';
  const state=await tab.evaluate(()=>[window.__sync.auth,window.__sync.feed.active?.id??null,window.__sync.offline]);
  assert.deepEqual(state,[ready?'ready':outcome==='denied'?'required':'error',ready?started.id:null,false],outcome);
  assert.equal(attempts,outcome==='interrupted'||outcome==='twice'?2:1,outcome);
  if(ready)await tab.locator('.set-save').first().waitFor();
  assert.equal(writes,0);
  await tab.close();
  console.log('PASS: reconnect during initial workout read',language,outcome,attempts);
 }
 await page.goto(origin+'/?lang='+language);await page.waitForFunction(()=>window.__sync?.auth==='ready'&&window.__sync.feed.active?.id);
 const patch=async(index,weight)=>page.evaluate(async({index,weight})=>{const c=window.__sync,item=c.feed.active.items[0];return !!await c.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:index,done:true,amount:8,weight,actualRpe:7,weightSource:'manual',targetRpe:8,autoNextLoad:false});},{index,weight});
 await context.setOffline(true);await page.waitForFunction(()=>window.__sync.offline);
 // Delay delivery of a single lock before an offline save. A late callback
 // must not enqueue the old weight after the user regains control.
 await page.evaluate(()=>{
  const request=navigator.locks.request.bind(navigator.locks);
  navigator.locks.request=(name,options,run)=>{
   if(!name.startsWith('dc-workout:'))return request(name,options,run);
   navigator.locks.request=request;
   return new Promise(resolve=>{
    window.grantLateWorkoutLock=async()=>resolve(await run({name}));
   });
  };
 });
 const firstAttempt=patch(0,30);
 await page.waitForFunction(()=>window.grantLateWorkoutLock&&window.__sync.busy,null,{timeout:5000});
 await page.waitForFunction(()=>!window.__sync.busy,null,{timeout:6000});
 assert.equal(await firstAttempt,false);
 await page.evaluate(()=>window.grantLateWorkoutLock());
 assert.equal(await page.evaluate(async()=>(await window.__cache.queuedWorkoutSets('client')).length),0);
 assert.equal(writes,0);
 assert.equal(await patch(0,31.25),true);await page.waitForFunction(()=>window.__sync.queuedSets.length===1);
 assert.equal(await page.evaluate(()=>window.__sync.queuedSets[0].desired.weight),31.25);
 console.log('PASS: delayed workout lock ignored the stale 30 kg attempt and queued only the manual 31.25 kg retry.',language);
 assert.equal(await patch(1,32.5),true);await page.waitForFunction(()=>window.__sync.queuedSets.length===2);
 assert.equal(writes,0);assert.equal((await f.training.feed(client.userId)).active.completedSets,0);
 assert.equal(await page.locator('[data-completed-summary]').count(),2);
 const labels=await page.locator('[data-completed-summary] strong').allTextContents();assert.equal(labels.filter(label=>label.includes(language==='he'?'נשמר במכשיר — ממתין לסנכרון':'Saved on device — pending sync')).length,2);
 assert.equal(await page.getByRole('button',{name:language==='he'?'סיום ושמירת אימון':'Finish and save workout'}).isDisabled(),true);
 const queue=await page.evaluate(async()=>({own:(await window.__cache.queuedWorkoutSets('client')).length,other:(await window.__cache.queuedWorkoutSets('other')).length}));assert.deepEqual(queue,{own:2,other:0});
 // A shared device receives the new account's headers just before losing
 // connectivity. Simulate a broken response stream while both sets are local.
 assert.equal(await page.evaluate(async()=>{
  const original=window.fetch;
  window.fetch=async(url,init)=>{
   if(url!=='/api/training/bootstrap')return original(url,init);
   const broken=new ReadableStream({pull(controller){controller.error(new TypeError('connection lost'));}});
   return new Response(broken,{headers:{'Content-Type':'application/json','X-DC-Training-Owner':'other'}});
  };
  try{return await window.__sync.refresh();}finally{window.fetch=original;}
 }),false);
 await page.waitForFunction(()=>window.__sync.auth==='required'&&!window.__sync.busy);
 assert.equal(await page.locator('.dc-workout-sync-entry,.set-save,[data-completed-summary]').count(),0);
 assert.deepEqual(await page.evaluate(async()=>[
  window.__sync.feed.active,window.__sync.queuedSets.length,
  (await window.__cache.queuedWorkoutSets('client')).length,(await window.__cache.queuedWorkoutSets('other')).length
 ]),[null,0,2,0]);
 assert.equal(writes,0);
 console.log('PASS: changed owner with interrupted body hid the workout and retained both offline sets.');
 // Close the page without reconnecting. Fresh authenticated load replays the durable queue.
 await page.close();await context.setOffline(false);const reload=await context.newPage();
 // The owner returns after access expired. Only confirmed sets count.
 await reload.route('**/api/training/bootstrap',async route=>route.fulfill({json:{
  program:{...program,access:{...program.access,canStart:false,canBuild:false}},
  feed:await f.training.feed(client.userId),logs:[],favorites:[]
 }}),{times:2});
 await reload.goto(origin+'/?lang='+language);
 await reload.waitForFunction(()=>window.__sync?.workoutAccessPaused&&!window.__sync.busy);
 assert.equal(writes,0);
 assert.equal(await reload.locator('.set-save').count(),0);
 assert.match(await reload.locator('.workout-summary').innerText(),/0\s*\/\s*3/);
 assert.equal(await reload.locator('.dc-workout-sync-entry').count(),2);
 assert.equal(await reload.evaluate(async()=>(await window.__cache.queuedWorkoutSets('client')).length),2);
 // The first recheck returns a successful response without an access decision.
 await reload.route('**/api/training/bootstrap',async route=>route.fulfill({json:{
  program:{...program,access:undefined},feed:await f.training.feed(client.userId),logs:[],favorites:[]
 }}),{times:1});
 await reload.locator('[data-access-paused]').getByRole('button',{name:language==='he'?'בדיקת גישה מחדש':'Recheck access'}).click();
 await reload.waitForFunction(()=>window.__sync.auth==='error'&&!window.__sync.busy);
 assert.equal(await reload.evaluate(()=>window.__sync.workoutAccessPaused),true);
 assert.equal(await reload.locator('.set-save').count(),0);
 assert.equal(await reload.evaluate(async()=>(await window.__cache.queuedWorkoutSets('client')).length),2);
 assert.equal(writes,0);
 console.log('PASS: incomplete access recheck kept both paused sets in IndexedDB without replay.',language);
 // A complete read still shows the pause until access is restored.
 assert.ok(await reload.evaluate(()=>window.__sync.refresh()));
 await reload.waitForFunction(()=>window.__sync.auth==='ready'&&window.__sync.workoutAccessPaused&&!window.__sync.busy);
 // On recheck access is restored, then the cookie switches before the first queued PATCH.
 // Simulate a network stall after the sign-out status has already arrived.
 holdSignOut=true;
 const signOut=reload.waitForResponse(r=>r.url()===origin+'/api/training'&&r.request().method()==='PATCH');
 try{
  await reload.locator('[data-access-paused]').getByRole('button',{name:language==='he'?'בדיקת גישה מחדש':'Recheck access'}).click();
  const response=await signOut;
  assert.equal(response.status(),401);
  assert.equal(response.request().headers()['x-dc-training-owner'],encodeURIComponent(client.userId));
  await reload.waitForFunction(()=>window.__sync?.auth==='required'&&!window.__sync.busy,null,{timeout:4000});
  assert.equal(writes,0);
  assert.equal(await reload.evaluate(()=>window.__sync.feed.active),null);
  assert.equal(await reload.locator('.dc-workout-sync-entry,.set-save,[data-completed-summary]').count(),0);
  console.log('PASS: sign-out hid pending sets before the stalled 401 body finished.');
 }finally{signOutBody.resolve();}
 await reload.route('**/api/training/bootstrap',route=>route.fulfill({json:{
  program:{items:[],split:null,access:{canStart:false,canBuild:true},workoutPreference:{mode:'fixed',version:0}},
  feed:{ownerId:'other',active:null,history:[],stats:{total:0,week:0,sets:0}},logs:[],favorites:[]
 }}),{times:1});
 await reload.evaluate(()=>window.__sync.refresh());
 await reload.waitForFunction(()=>window.__sync.feed.ownerId==='other'&&!window.__sync.busy);
 assert.deepEqual(await reload.evaluate(async()=>[
  window.__sync.queuedSets.length,window.__sync.plan.length,window.__sync.feed.active,
  (await window.__cache.queuedWorkoutSets('client')).length
 ]),[0,0,null,2]);
 assert.equal(await reload.locator('[data-completed-summary]').count(),0);
 assert.equal(writes,0);
 // The normal bootstrap is temporarily missing. A different account supplied
 // one of the four fallback responses. No partial data or replay is allowed.
 await reload.route('**/api/training/bootstrap',route=>route.fulfill({status:405,json:{error:'unavailable'}}),{times:1});
 for(const name of ['program','logs','favorites']){
  await reload.route('**/api/'+name,route=>route.fulfill({
   headers:{'X-DC-Training-Owner':name==='favorites'?'other':encodeURIComponent(client.userId)},
   json:name==='favorites'?{favorites:['bench']}:name==='logs'?{logs:[]}:{items:[prescription],access:{canStart:true},split:null,workoutPreference:{mode:'fixed',version:0}}
  }),{times:1});
 }
 assert.equal(await reload.evaluate(()=>window.__sync.refresh()),false);
 await reload.waitForFunction(()=>window.__sync.auth==='required'&&!window.__sync.busy);
 assert.deepEqual(await reload.evaluate(async()=>[
  window.__sync.feed.active,window.__sync.plan.length,window.__sync.favorites.length,
  window.__sync.queuedSets.length,(await window.__cache.queuedWorkoutSets('client')).length
 ]),[null,0,0,0,2]);
 assert.equal(writes,0);
 console.log('PASS: mixed fallback responses cleared the view before replay and retained both offline sets.');
 // The owner passed bootstrap, then lost workspace access before replay.
 let restrictedAttempts=0;
 await reload.route('**/api/training',async route=>{
  restrictedAttempts++;
  assert.equal(route.request().method(),'PATCH');
  await route.fulfill({status:403,headers:{'X-DC-Workspace-Restricted':'1'},json:{error:'restricted workspace'}});
 },{times:1});
 await reload.evaluate(()=>window.__sync.refresh());
 await reload.waitForFunction(()=>window.__sync.auth==='error'&&!window.__sync.busy);
 assert.equal(restrictedAttempts,1);
 assert.equal(writes,0);
 assert.deepEqual(await reload.evaluate(async()=>[
  window.__sync.auth,window.__sync.feed.active?.id??null,window.__sync.plan.length,
  window.__sync.queuedSets.length,(await window.__cache.queuedWorkoutSets('client')).length
 ]),['error',null,0,0,2]);
 assert.equal(await reload.locator('[data-completed-summary],.dc-workout-sync-entry,.set-save').count(),0);
 console.log('PASS: restricted workspace stayed hidden after a successful bootstrap and denied replay. Both sets remain on device.');
 // A second network change may finish before a queued PATCH reports failure.
 const reconnectDuringReplay=()=>reload.evaluate(()=>{
  window.dispatchEvent(new Event('offline'));
  window.dispatchEvent(new Event('online'));
  window.dispatchEvent(new Event('online'));
 });
 // Even if each failed request sees another reconnect, stop after one recheck.
 const beforeReplay=reads;
 let interruptions=0;
 await reload.route('**/api/training',async route=>{
  interruptions++;
  await reconnectDuringReplay();
  await route.abort('failed');
 },{times:2});
 await reload.evaluate(()=>window.__sync.refresh());
 await reload.waitForFunction(()=>window.__sync.offline&&!window.__sync.busy,null,{timeout:8000});
 assert.deepEqual([interruptions,reads-beforeReplay,writes],[2,2,0]);
 assert.equal(await reload.evaluate(()=>window.__sync.queuedSets.length),2);
 // Never resend directly. The returning connection can belong to a signed-out tab.
 await reload.route('**/api/training',async route=>{
  await reconnectDuringReplay();
  await reload.route('**/api/training/bootstrap',r=>r.fulfill({status:401,json:{error:'signed out'}}),{times:1});
  await route.abort('failed');
 },{times:1});
 await reload.evaluate(()=>window.__sync.refresh());
 await reload.waitForFunction(()=>window.__sync.auth==='required'&&!window.__sync.busy,null,{timeout:8000});
 assert.deepEqual(await reload.evaluate(async()=>[
  window.__sync.feed.active,window.__sync.queuedSets.length,(await window.__cache.queuedWorkoutSets('client')).length
 ]),[null,0,2]);
 assert.equal(writes,0);
 console.log('PASS: reconnect during replay rechecked sign-in before retrying either queued set.',language);
 // Start a second signed-in tab while the first replay is still in flight.
 // A competing replay must not submit or discard the first tab's queue.
 let resumeReplay;
 const replayHeld=new Promise(resolve=>{resumeReplay=resolve;});
 const replayStarted=reload.waitForRequest(r=>r.url()===origin+'/api/training'&&r.method()==='PATCH');
 await reload.route('**/api/training',async route=>{
  await replayHeld;
  // The server received the first set but its reply never reached the tab.
  const response=await route.fetch();
  assert.equal(response.status(),200);
  await reconnectDuringReplay();
  await route.abort('failed');
 },{times:1});
 await reload.evaluate(()=>{window.replaying=window.__sync.refresh();});
 await replayStarted;
 const competing=await context.newPage();
 competing.on('pageerror',e=>errors.push(e.message));
 try{
  await competing.goto(origin+'/?lang='+language);
  await competing.waitForFunction(()=>window.__sync?.auth==='ready'&&!window.__sync.busy);
  assert.equal(writes,0,'a concurrent tab replayed the same pending request');
  assert.equal(await competing.evaluate(()=>window.__sync.queuedSets.length),2);
  assert.equal(await competing.evaluate(()=>window.__sync.discardQueuedSet(window.__sync.queuedSets[0])),false);
  assert.equal(await competing.evaluate(async()=>(await window.__cache.queuedWorkoutSets('client')).length),2);
 }finally{
  resumeReplay();
 }
 await reload.evaluate(()=>window.replaying);
 // Require recovery by the original tab before the competing tab can help.
 await reload.waitForFunction(()=>!window.__sync.busy&&!window.__sync.offline&&
  window.__sync.queuedSets.length===0&&window.__sync.feed.active?.completedSets===2,null,{timeout:8000});
 assert.equal(writes,2);
 assert.equal(committedWrites,2);
 await competing.evaluate(()=>window.__sync.refresh());
 await competing.waitForFunction(()=>window.__sync.queuedSets.length===0&&window.__sync.feed.active.completedSets===2);
 await competing.close();
 console.log('PASS: overlapping replay and discard deferred while two offline sets synced exactly once.');
 await reload.waitForFunction(()=>window.__sync?.auth==='ready'&&window.__sync.queuedSets.length===0&&window.__sync.feed.active.completedSets===2);
 assert.equal(writes,2);assert.equal((await f.training.feed(client.userId)).active.items[0].results[1].weight,32.5);
 console.log('PASS: changed account during reconnect, two pending sets hidden and restored only to the original owner.');
 // Simulate a dropped response AFTER the server committed; the next read must not replay it.
 let dropResponse=true;
 await reload.route('**/api/training',async route=>{
  if(dropResponse&&route.request().method()==='PATCH'){
   dropResponse=false;const response=await route.fetch();assert.equal(response.status(),200);await route.abort('failed');
  }else await route.continue();
 });
 await reload.evaluate(async()=>{const c=window.__sync,item=c.feed.active.items[0];await c.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:2,done:true,amount:8,weight:33,actualRpe:8,weightSource:'manual',targetRpe:8,autoNextLoad:false});});
 await reload.waitForFunction(()=>window.__sync.queuedSets.length===1);assert.equal(writes,3);
 await reload.evaluate(async()=>window.__sync.refresh());await reload.waitForFunction(()=>window.__sync.queuedSets.length===0&&window.__sync.feed.active.completedSets===3);assert.equal(writes,3);assert.equal(committedWrites,3);assert.equal((await f.training.feed(client.userId)).active.version,started.version+3);
 // Interrupt the real transaction after put, then correct the manual load
 // without refreshing. Only the matching device revision may be discarded.
 const checkDraftRetry=rapid=>reload.evaluate(async rapid=>{
  const c=window.__sync,{ownerId,active}=c.feed,item=active.items[0];
  const base={...item.results[2],targetRpe:8};
  const edit=weight=>c.rememberSetDraft(item,2,{...base,weight,weightSource:'manual'},base);
  const local=async()=> (await window.__drafts(ownerId,active.id)).find(d=>d.setIndex===2&&d.occurrenceId===item.occurrenceId)?.fields.weight??null;
  const first=await edit(97);
  const put=IDBObjectStore.prototype.put;
  let interrupted=false,failed;
  try{
   IDBObjectStore.prototype.put=function(...args){
    const request=put.apply(this,args);
    if(this.name==='set-edits'&&args[0]?.fields?.weight===98){
     interrupted=true;
     this.transaction.abort();
    }
    return request;
   };
   if(rapid){
    const results=await Promise.all([edit(98),edit(98.5),edit(98.55)]);
    return {first,interrupted,results,latest:await local(),discarded:await c.discardSetDraft(item,2),remaining:await local()};
   }
   failed=await edit(98);
  }finally{IDBObjectStore.prototype.put=put;}
  const original=await local(),corrected=await edit(98.5),latest=await local();
  const discarded=await c.discardSetDraft(item,2);
  return {first,interrupted,failed,original,corrected,latest,discarded,remaining:await local()};
 },rapid);
 assert.deepEqual(await checkDraftRetry(false),{first:true,interrupted:true,failed:false,original:97,corrected:true,latest:98.5,discarded:true,remaining:null});
 assert.deepEqual(await checkDraftRetry(true),{first:true,interrupted:true,results:[false,true,true],latest:98.55,discarded:true,remaining:null});
 assert.equal(writes,3);
 console.log('PASS: a manual weight correction survived an aborted IndexedDB draft transaction.');
 console.log('PASS: rapid edits retained the last manual weight after an IndexedDB abort.');
 // CAS prevents a late ack from deleting a different revision, real IndexedDB.
 const cas=await reload.evaluate(async()=>{const cache=window.__cache,context={ownerId:'cas',sessionId:'demo',exerciseId:'bench',occurrenceId:'slot',setIndex:0};const base={done:false,amount:8,weight:20,actualRpe:null,targetRpe:8,painDuring:null},entry={...context,key:JSON.stringify(['cas','demo','slot','bench',0]),revision:'a',fingerprint:'sample',createdAt:1,base,desired:{...base,done:true}};const first=await cache.queueWorkoutSet(entry),duplicate=await cache.queueWorkoutSet({...entry,revision:'b'}),wrongAck=await cache.acknowledgeQueuedSet({...entry,revision:'b'}),remaining=(await cache.queuedWorkoutSets('cas')).length;await cache.acknowledgeQueuedSet(entry);return {first,duplicate,wrongAck,remaining};});assert.deepEqual(cas,{first:true,duplicate:false,wrongAck:false,remaining:1});
 const replayTimes=await reload.evaluate(async()=>{
  const cache=window.__cache,ownerId='order-fixture',sessionId='demo',occurrenceId='slot',exerciseId='bench';
  const base={done:false,amount:8,weight:20,actualRpe:null,targetRpe:8,painDuring:null};
  const entry=(setIndex,createdAt)=>({ownerId,sessionId,occurrenceId,exerciseId,setIndex,key:JSON.stringify([ownerId,sessionId,occurrenceId,exerciseId,setIndex]),revision:String(setIndex),fingerprint:'sample',createdAt,base,desired:{...base,done:true}});
  // Both prepared before either write, like tabs with stale in-memory queues.
  const a=entry(0,2000),b=entry(1,1000);
  await cache.queueWorkoutSet(a);
  await cache.queueWorkoutSet(b);
  const records=await cache.queuedWorkoutSets(ownerId);
  const revision=async(owner)=> (await cache.queuedWorkoutSets(owner,'required',b.key)).map(q=>q.revision);
  const before=await revision(ownerId),other=await revision('other-owner');
  await cache.acknowledgeQueuedSet(b);
  const discarded=await revision(ownerId);
  const replacement={...b,revision:'updated'};
  await cache.queueWorkoutSet(replacement);
  const replaced=await revision(ownerId);
  await cache.acknowledgeQueuedSet(replacement);
  await cache.acknowledgeQueuedSet(a);
  return {times:records.sort((x,y)=>x.setIndex-y.setIndex).map(q=>q.createdAt),before,other,discarded,replaced};
 });
 assert.deepEqual(replayTimes,{times:[2000,2001],before:['1'],other:[],discarded:[],replaced:['updated']});
 // Simulate mobile lifecycle events without a window focus event.
 reload.on('pageerror',e=>errors.push(e.message));
 const beforeResume=reads;
 await reload.evaluate(()=>{
  Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:false}));
 });
 assert.equal(await reload.evaluate(()=>window.__sync.busy),false);
 denied=true;
 await reload.evaluate(()=>{
  delete document.visibilityState;
  if(document.visibilityState!=='visible')throw Error('Expected foreground document');
  document.dispatchEvent(new Event('visibilitychange'));
 });
 await reload.waitForFunction(()=>window.__sync.auth==='required',null,{timeout:5000});
 assert.equal(reads,beforeResume+1);
 assert.equal(await reload.locator('.set-line').count(),0);
 assert.equal(await reload.evaluate(()=>window.__sync.feed.active),null);
 // A restored page can be shown without another visibilitychange. Read the
 // session again and coalesce the simultaneous focus event into that read.
 denied=false;
 await reload.evaluate(()=>{
  window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
 });
 await reload.waitForFunction(()=>window.__sync.auth==='ready'&&window.__sync.feed.active?.completedSets===3,null,{timeout:5000});
 assert.equal(reads,beforeResume+2);
 denied=true;
 await reload.evaluate(()=>{
  window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  window.dispatchEvent(new Event('focus'));
 });
 await reload.waitForFunction(()=>window.__sync.auth==='required',null,{timeout:5000});
 assert.equal(reads,beforeResume+3);
 assert.equal(writes,3);
 assert.equal(await reload.locator('.set-line').count(),0);
 // Hold a valid read across suspension, with and without session expiry.
 // The pre-suspension read must not repopulate the signed-out workout.
 for(const boundary of ['same account','visibility','pagehide','pageshow','focus','refocus','ignores abort']){
  const initialReads=reads;
  denied=false;
  assert.equal(await reload.evaluate(()=>window.__sync.refresh()),true);
  let release,arrived;
  const held=new Promise(resolve=>{release=resolve;});
  const intercepted=new Promise(resolve=>{arrived=resolve;});
  await reload.route('**/api/training/bootstrap',async route=>{
   const response=await route.fetch();
   arrived(response.status());
   await held;
   await route.fulfill({response});
  },{times:1});
  await reload.evaluate(boundary=>{
   if(boundary==='ignores abort'){
    // Keep the first transport alive on the old connection, even after
    // pageshow aborts it. The next GET must check the current session.
    const original=window.fetch;
    window.fetch=(url,init)=>{
     if(url!=='/api/training/bootstrap')return original(url,init);
     window.fetch=original;
     window.__lateRead=original(url,{...init,signal:null});
     return window.__lateRead;
    };
   }
   if(boundary==='refocus')window.dispatchEvent(new Event('focus'));
   else window.__oldRead=window.__sync.refresh();
  },boundary);
  assert.equal(await intercepted,200);
  denied=boundary!=='same account';
  // A stale request can stay stuck on the previous mobile connection.
  // Require a new session check while that response is still withheld.
  const revalidated=reload.waitForResponse(r=>new URL(r.url()).pathname==='/api/training/bootstrap'&&r.status()===(denied?401:200),{timeout:5000});
  const covered=await reload.evaluate(boundary=>{
   if(boundary==='visibility'||boundary==='same account'){
    for(const value of ['hidden','visible']){
     Object.defineProperty(document,'visibilityState',{configurable:true,value});
     document.dispatchEvent(new Event('visibilitychange'));
    }
    delete document.visibilityState;
    return window.__sync.resumeStatus;
   }
   if(boundary==='focus'||boundary==='refocus'){
    if(boundary==='refocus')window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('focus'));
    return window.__sync.resumeStatus;
   }
   if(boundary==='pagehide')window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
   window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
   return window.__sync.resumeStatus;
  },boundary);
  try{await revalidated;}finally{release();}
  if(boundary==='ignores abort'){
   assert.equal(await reload.evaluate(async()=> (await window.__lateRead).status),200);
  }
  assert.equal(covered,'checking');
  if(boundary!=='refocus')assert.equal(await reload.evaluate(()=>window.__oldRead),false,'stale response accepted after '+boundary);
  await reload.waitForFunction(auth=>window.__sync.auth===auth&&!window.__sync.busy,denied?'required':'ready',{timeout:5000});
  assert.equal(reads,initialReads+3);
  console.log('PASS: revalidated before the stale workout read finished',boundary,language);
  assert.equal(await reload.evaluate(()=>window.__sync.resumeStatus),null);
  assert.equal(writes,3);
  assert.equal(await reload.evaluate(()=>window.__sync.feed.active?.id??null),denied?null:started.id);
  assert.equal(await reload.evaluate(()=>window.__sync.offline),false);
 }
 // Start a separate workout on the same disposable store. No audio or provider.
 const old=(await f.training.feed(client.userId)).active;
 await f.training.patch(client.userId,{id:old.id,version:old.version,action:'finish',after:0});
 const voiceSession=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 denied=false;
 await reload.addInitScript(()=>{
  // Keep the actual IndexedDB implementation. Simulate an unexpected
  // connection close before finish, as can happen on mobile resume.
  const open=indexedDB.open.bind(indexedDB);
  indexedDB.open=(...args)=>{
   const request=open(...args);
   if(args[0]==='doctorcoach-workout-sync'){
    request.addEventListener('success',()=>{window.queueDb=request.result;});
   }
   return request;
  };
  window.SpeechRecognition=class {
   start(){
    if(!window.syntheticTranscript){this.onerror({error:'not-allowed'});return;}
    this.onstart();
    const result={isFinal:true,0:{transcript:window.syntheticTranscript}};
    this.onresult({resultIndex:0,results:[result]});
    this.onend();
   }
   stop(){}
   abort(){}
  };
 });
 await reload.reload();
 await reload.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,voiceSession.id);
 const voice=key=>reload.locator('[data-set-voice-'+key+']');
 const he=language==='he';
 const reserveReport=he?'שמונה חזרות במאה עשרים וחמש נקודה שתיים חמש קילו עם שלוש וחצי חזרות ברזרבה':'eight reps at one hundred and twenty-five point two five kilos with three and a half reps in reserve';
 const reports=[
  [he?'8 חזרות ב־.5 קילו באר אי אר 2':'8 reps with .5 kg at RIR 2',0.5,8],
  [reserveReport,125.25,6.5],
  [he?'80 וחצי קילו 8 חזרות אר פי אי שבע וחצי':'80 and a half kg 8 reps RPE seven and a half',80.5,7.5],
 ];
 for(const [index,[transcript,weight,actualRpe]] of reports.entries()){
  await voice('open').click();
  assert.ok(await voice('provider-start').isDisabled());
  if(!index){
   await checkLocalPackRecovery(reload,'set-voice',language);
   assert.equal(writes,3);
   // A hung capability check must not start the mic when it resolves late.
   // A retry can itself stall before the browser signals that audio started.
   const status=voice('input').getByRole('status');
   await reload.evaluate(()=>{
    window.savedSpeech=window.SpeechRecognition;
    window.localStarts=window.localAborts=0;
    window.SpeechRecognition=class {
     processLocally=false;
     static available(){
      if(window.releaseLocal)return Promise.resolve('available');
      return new Promise(resolve=>{window.releaseLocal=()=>resolve('available');});
     }
     start(){
      window.localStarts++;
      const start=this.onstart,result=this.onresult;
      window.lateStart=()=>{
       start();
       result({resultIndex:0,results:[{isFinal:true,0:{transcript:'stale'}}]});
      };
     }
     abort(){window.localAborts++;}
    };
   });
   await voice('transcript').fill(transcript);
   await voice('provider-consent').check();
   await voice('start').click();
   assert.equal(await status.innerText(),he?'בודק תמיכה מקומית…':'Checking local support…');
   assert.ok(await voice('keyboard').isDisabled());
   await reload.waitForFunction(()=>!document.querySelector('[data-set-voice-keyboard]').disabled,null,{timeout:8500});
   assert.match(await status.innerText(),he?/מקלדת/:/keyboard/);
   assert.equal(await voice('transcript').inputValue(),transcript);
   assert.ok(await voice('provider-start').isDisabled());
   assert.ok(await voice('review').isEnabled());
   await voice('start').click();
   await reload.waitForFunction(()=>window.localStarts===1);
   await reload.evaluate(()=>window.releaseLocal());
   assert.equal(await status.innerText(),he?'מתחיל הכתבה…':'Starting dictation…');
   await reload.waitForFunction(()=>!document.querySelector('[data-set-voice-keyboard]').disabled,null,{timeout:16500});
   assert.match(await status.innerText(),he?/מקלדת/:/keyboard/);
   assert.deepEqual(await reload.evaluate(()=>[window.localStarts,window.localAborts]),[1,1]);
   assert.equal(await voice('transcript').inputValue(),transcript);
   await voice('keyboard').click();
   await voice('transcript').fill(reports[1][0]);
   await reload.evaluate(()=>{window.lateStart();window.SpeechRecognition=window.savedSpeech;});
   assert.equal(await voice('transcript').inputValue(),reports[1][0]);
   assert.ok(await voice('review').isEnabled());
   assert.ok(await voice('provider-start').isDisabled());
   assert.equal(writes,3);
   await voice('transcript').fill('');
   console.log('PASS: stalled local speech check and startup, late callbacks and manual recovery.',language);

   // Some recognition engines deliver a final chunk during stop(), then
   // never signal end. Keep final text and make manual editing available.
   await reload.evaluate(text=>{
    window.savedSpeech=window.SpeechRecognition;
    window.abortCount=0;
    window.SpeechRecognition=class {
     processLocally=false;
     static async available(){return 'available';}
     start(){
      this.onstart();
      const result=this.onresult;
      window.lateResult=()=>result({resultIndex:0,results:[{isFinal:true,0:{transcript:'stale'}}]});
     }
     stop(){
      const result=this.onresult,end=this.onend;
      result({resultIndex:0,results:[{isFinal:true,0:{transcript:text}},{isFinal:false,0:{transcript:'interim'}}]});
      window.finishSpeech=end;
      window.lateSpeech=()=>{
       result({resultIndex:1,results:[{}, {isFinal:true,0:{transcript:'stale'}}]});
       end();
      };
     }
     abort(){window.abortCount++;}
    };
   },he?'8 חזרות':'8 reps');
   // A slow reconnect must never disable Stop. A session check, on the
   // other hand, covers the workout and must interrupt speech immediately.
   const duringRefresh=async(event,check)=>{
    const gate=Promise.withResolvers();
    const read=reload.waitForRequest('**/api/training/bootstrap',{timeout:5000});
    await reload.route('**/api/training/bootstrap',async route=>{
     await gate.promise;
     await route.continue();
    },{times:1});
    try{
     await reload.evaluate(type=>{window.dispatchEvent(new Event(type));},event);
     await read;
     await reload.waitForFunction(()=>window.__sync.busy,null,{timeout:3000});
     await check();
     assert.equal(writes,3);
    }finally{gate.resolve();}
    await reload.waitForFunction(()=>!window.__sync.busy&&!window.__sync.resumeStatus,null,{timeout:5000});
   };
   await voice('start').click();
   await duringRefresh('online',async()=>{
    assert.ok(await voice('start').isEnabled());
    await voice('start').click({timeout:2000});
    assert.equal(await status.innerText(),he?'מסיים תמלול…':'Finishing…');
    await reload.evaluate(()=>window.finishSpeech());
    await reload.waitForFunction(()=>document.querySelector('[data-set-voice-start]')?.disabled,null,{timeout:2000});
    assert.ok(await voice('review').isDisabled());
    assert.equal(await voice('transcript').isEditable(),false);
   });
   await voice('keyboard').click();
   assert.equal(await voice('transcript').inputValue(),he?'8 חזרות':'8 reps');
   assert.equal(await reload.evaluate(()=>window.abortCount),0);
   await voice('transcript').fill('');
   await voice('provider-consent').check();
   await voice('provider-start').click();
   await voice('start').click();
   assert.equal(await status.innerText(),he?'מסיים תמלול…':'Finishing…');
   await reload.waitForFunction(()=>!document.querySelector('[data-set-voice-keyboard]').disabled,null,{timeout:8500});
   assert.equal(await reload.evaluate(()=>window.abortCount),1);
   assert.match(await status.innerText(),he?/מקלדת/:/keyboard/);
   assert.ok(await voice('provider-start').isDisabled());
   assert.equal(await voice('transcript').inputValue(),he?'8 חזרות':'8 reps');
   await voice('keyboard').click();
   await voice('transcript').fill(transcript);
   await reload.evaluate(()=>window.lateSpeech());
   await voice('provider-consent').check();
   await voice('provider-start').click();
   await reload.evaluate(()=>window.lateSpeech());
   await duringRefresh('focus',async()=>{
    assert.equal(await reload.evaluate(()=>window.__sync.resumeStatus),'checking');
    assert.equal(await reload.evaluate(()=>window.abortCount),2);
    assert.ok(await voice('provider-start').isDisabled());
    await reload.evaluate(()=>window.lateResult());
   });
   assert.equal(await voice('transcript').inputValue(),transcript);
   assert.ok(await voice('transcript').isEditable());
   assert.ok(await voice('provider-start').isDisabled());
   assert.ok(await voice('review').isEnabled());
   console.log('PASS: speech stop during reconnect and automatic interruption during session check.',language);
   await reload.evaluate(()=>{window.SpeechRecognition=window.savedSpeech;});
   assert.equal(writes,3);
   console.log('PASS: late final during stop, missing speech end, manual recovery and stale callback isolation.',language);
  }
  const halfReport=he?'80 קילו ל־8 חזרות עם חצי חזרה ברזרבה':'80 kg for 8 reps with half a rep in reserve';
  await reload.evaluate(text=>{window.syntheticTranscript=text;},index===1?halfReport:index?transcript:'');
  await voice('provider-consent').check();
  await voice('provider-start').click();
  if(!index){
   assert.ok(await voice('transcript').isEditable());
   await voice('keyboard').click();
   const grouped=he?'1,000 פאונד 8 חזרות RPE 6':'1,000 lb 8 reps RPE 6';
   await voice('transcript').fill(grouped);
   await voice('review').click();
   assert.equal(await voice('apply').count(),0);
   assert.match(await voice('input').getByRole('alert').innerText(),/1000/);
   assert.equal(await voice('transcript').inputValue(),grouped);
   await voice('transcript').fill(grouped.replace('1,000','1000'));
   await voice('review').click();
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),['453.5924 kg','8','6']);
   assert.equal(writes,3);
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).click();
   for(const unclear of [
    he?'עשיתי ,5 קילו 8 חזרות אר אי אר 2':'I did ,5 kg 8 reps RIR 2',
    he?'עשיתי ،75 קילו 8 חזרות אר אי אר 2':'I did ،75 kg 8 reps RIR 2',
    he?'100 קילו 8 חזרות . 5 אר אי אר':'100 kg 8 reps . 5 RIR',
    he?'100 קילו 8 חזרות ב־RIR. 5':'100kgx8 @ RIR. 5',
    he?'עשיתי , 75 קילו 8 חזרות RPE 7':'I did , 75 kg 8 reps RPE 7',
    he?'80 קילו 8 חזרות ،5 אר אי אר':'80 kg 8 reps ،5 RIR',
   ]){
    await voice('transcript').fill(unclear);
    await voice('review').click();
    assert.equal(await voice('apply').count(),0);
    assert.match(await voice('input').getByRole('alert').innerText(),/0\.5/);
    assert.equal(await voice('transcript').inputValue(),unclear);
    assert.equal(writes,3);
   }
   await voice('transcript').fill(he?'80 קילו،8 חזרות،0,5 אר אי אר':'80 kg،8 reps،0.5 RIR');
   await voice('review').click();
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),['80 kg','8','9.5']);
   assert.equal(writes,3);
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).click();
   console.log('PASS: ambiguous commas block confirmation and corrected reserve reaches preview without writes.',language);
   await voice('transcript').fill(he?'8 חזרות ב-80 קילו ביעד RPE 7':'8 reps with 80 kg at target RPE 7');
   await voice('review').click();
   await voice('input').getByRole('alert').waitFor();
   assert.equal(await voice('apply').count(),0);
   assert.equal(writes,3);
   await voice('transcript').fill(transcript);
  }
  if(index===1){
   assert.equal(await voice('transcript').inputValue(),halfReport);
   await voice('review').click();
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),['80 kg','8','9.5']);
   assert.equal(writes,3+index);
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).click();
   await voice('transcript').fill(transcript);
   // Editing a reviewed report must not relabel the same number in another unit.
   const settings=reload.locator('.workout-exercise-settings').first();
   if(!await settings.evaluate(d=>d.open))await settings.locator('summary').first().click();
   const picker=settings.locator('.load-unit-picker select');
   const bare=he?'משקל 125 חזרות 8 אר אי אר 3.5':'weight 125 reps 8 RIR 3.5';
   assert.equal(await voice('transcript').inputValue(),transcript);
   await voice('review').click();
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),['125.25 kg','8','6.5']);
   assert.equal(writes,3+index);
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).click();
   await voice('transcript').fill(transcript+' RPE 8');
   await voice('review').click();
   await voice('input').getByRole('alert').waitFor();
   assert.equal(await voice('apply').count(),0);
   assert.equal(writes,3+index);
   await voice('transcript').fill(bare);
   await voice('review').click();
   const weightLabel=voice('values').locator('strong').first();
   assert.equal(await weightLabel.innerText(),'125 kg');
   await picker.selectOption('lb');
   assert.equal(await weightLabel.innerText(),'275.5778 lb');
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).click();
   await voice('review').click();
   assert.equal(await voice('apply').count(),0,'a change of unit requires clarification');
   assert.match(await voice('input').getByRole('alert').innerText(),he?/קילו.*פאונד/:/kg.*lb/);
   assert.equal(await voice('transcript').inputValue(),bare);
   assert.equal(writes,3+index);
   await voice('transcript').fill(he?'שמונה חזרות במאה עשרים וחמש נקודה שתיים חמש קילו באר אי אר שלוש וחצי':'eight reps at one hundred and twenty-five point two five kilos at RIR three and a half');
   await voice('review').click();
   assert.equal(await weightLabel.innerText(),'276.129 lb');
   await picker.selectOption('kg');
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).click();
   await voice('transcript').fill(transcript);
   console.log('PASS: changed display unit requires explicit mass on transcript edit.',language);
  }
  assert.equal(await voice('transcript').inputValue(),transcript);
  await voice('review').click();
  await voice('values').waitFor();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),[weight+' kg','8',String(actualRpe)]);
  assert.equal(writes,3+index);
  if(index===2){
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).click();
   await voice('keyboard').click();
   await voice('transcript').fill(he?'80½ קילו 8 חזרות אר פי אי 7½':'80½ kg 8 reps RPE 7½');
   await voice('review').click();
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),['80.5 kg','8','7.5']);
   assert.equal(writes,3+index);
   console.log('PASS: spoken half reserve and compact keyboard halves reviewed before saving.',language);
  }
  await voice('apply').click();
  await reload.waitForFunction(n=>window.__sync.feed.active?.completedSets===n&&!window.__sync.busy&&window.__sync.queuedSets.length===0,index+1);
  const item=(await f.training.feed(client.userId)).active.items[0];
  const saved=item.results[index];
  assert.deepEqual([saved.weight,saved.amount,saved.actualRpe,saved.weightSource],[weight,8,actualRpe,'manual']);
  assert.equal(item.targetRpe,8);
  if(index===1)assert.ok(item.results[2].weight>weight&&item.results[2].weightSource==='automatic');
  assert.equal(committedWrites,4+index);
 }
 await reload.getByRole('button',{name:he?'סיום ושמירת אימון':'Finish and save workout',exact:true}).click();
 const dialog=reload.getByRole('dialog');
 await dialog.locator('input[type=number][required]').fill('0');
 // A second tab corrects the final set after this summary was opened.
 const second=await context.newPage();
 second.on('pageerror',e=>errors.push(e.message));
 await second.goto(origin+'/?lang='+language);
 await second.waitForFunction(()=>window.__sync?.feed.active?.completedSets===3&&!window.__sync.busy);
 await second.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await second.waitForFunction(()=>window.__sync.offline);
 assert.ok(await second.evaluate(async()=>{
  const c=window.__sync,item=c.feed.active.items[0];
  return !!await c.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:2,done:true,amount:8,weight:81.25,actualRpe:8,weightSource:'manual',targetRpe:8,autoNextLoad:false});
 }));
 await second.waitForFunction(()=>window.__sync.queuedSets.length===1);
 await second.close();
 await reload.evaluate(()=>{
  window.queueDb.close();
  window.queueDb.dispatchEvent(new Event('close'));
 });
 assert.equal(await reload.evaluate(()=>window.__sync.queuedSets.length),0);
 await dialog.locator('button[type=submit]').click();
 await reload.waitForFunction(()=>!window.__sync.busy&&(!window.__sync.feed.active||window.__sync.queuedSets.length===1));
 assert.equal(writes,6,'stale summary must not close over an offline correction');
 assert.equal((await f.training.feed(client.userId)).active.items[0].results[2].weight,80.5);
 await dialog.getByRole('alert').filter({hasText:he?'לסנכרון':'sync'}).waitFor();
 await dialog.locator('.install-close').click();
 await reload.getByRole('button',{name:he?'בדוק חיבור וסנכרן':'Check connection and sync'}).click();
 await reload.waitForFunction(()=>!window.__sync.busy&&window.__sync.queuedSets.length===0&&window.__sync.feed.active?.items[0].results[2].weight===81.25);
 assert.equal(committedWrites,7);
 await reload.getByRole('button',{name:he?'סיום ושמירת אימון':'Finish and save workout',exact:true}).click();
 assert.equal(await dialog.locator('input[type=number][required]').inputValue(),'0');
 // A manual correction in another offline tab is a draft, not a queued set.
 // Finish must detect it even with a clean queue and an already open summary.
 const editing=await context.newPage();
 editing.on('pageerror',e=>errors.push(e.message));
 await editing.goto(origin+'/?lang='+language);
 await editing.waitForFunction(()=>window.__sync?.feed.active?.completedSets===3&&!window.__sync.busy);
 await editing.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await editing.waitForFunction(()=>window.__sync.offline);
 const disclosure=editing.locator('.session-exercise .exercise-disclosure-toggle').first();
 if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();
 const edited=editing.locator('.set-line').nth(2);
 await edited.locator('.completed-set-summary .set-edit').click();
 const offlineWeight=edited.locator('.smart-set-fields input:not([type=range])').first();
 await offlineWeight.fill('82.125');
 await offlineWeight.blur();
 const draftsOnDevice=()=>editing.evaluate(async()=>{
  const {ownerId,active}=window.__sync.feed;
  return (await window.__drafts(ownerId,active.id)).map(d=>d.fields.weight);
 });
 await waitForDraft(editing,async()=>{const {ownerId,active}=window.__sync.feed;return (await window.__drafts(ownerId,active.id)).some(d=>d.fields.weight===82.125&&!d.reviewWeight);},null,{timeout:5000});
 assert.equal(await editing.evaluate(()=>window.__sync.queuedSets.length),0);
 await dialog.locator('button[type=submit]').click();
 await reload.waitForFunction(()=>!window.__sync.busy&&(!window.__sync.feed.active||window.__sync.finishDrafts?.length));
 assert.deepEqual(await draftsOnDevice(),[82.125],'finish deleted a correction stored only in the other tab');
 assert.equal(writes,7,'stale summary must not be submitted over an offline draft');
 await dialog.getByRole('alert').filter({hasText:he?'עריכת סט':'set edit'}).waitFor();
 await editing.close();
 await dialog.locator('[data-review-set-edits]').click();
 await reload.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active?.items[0].results[2].weight===82.125,null,{timeout:8000});
 assert.equal(writes,8);
 await reload.getByRole('button',{name:he?'סיום ושמירת אימון':'Finish and save workout',exact:true}).click();
 assert.equal(await dialog.locator('input[type=number][required]').inputValue(),'0');
 console.log('PASS: stale finish protected the other tab’s manual draft, restored 82.125 kg and retained summary input.',language);
 // The terminal request has passed its final queue read, but has not reached
 // the server. An offline edit in another tab must not be reported saved.
 const late=await context.newPage();
 late.on('pageerror',e=>errors.push(e.message));
 await late.goto(origin+'/?lang='+language);
 await late.waitForFunction(()=>window.__sync?.feed.active?.completedSets===3&&!window.__sync.busy);
 await late.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await late.waitForFunction(()=>window.__sync.offline);
 const lateBase=await late.evaluate(()=>window.__sync.feed.active);
 let resumeFinish;
 const finishHeld=new Promise(resolve=>{resumeFinish=resolve;});
 const finishStarted=reload.waitForRequest(r=>r.url()===origin+'/api/training'&&r.method()==='PATCH');
 await reload.route('**/api/training',async route=>{
  await finishHeld;
  await route.continue();
 },{times:1});
 await dialog.locator('button[type=submit]').click();
 try{
  assert.equal((await finishStarted).postDataJSON().action,'finish');
  const lateDraft=await late.evaluate(async()=>{
   const c=window.__sync,item=c.feed.active.items[0],base={...item.results[2],targetRpe:8};
   return c.rememberSetDraft(item,2,{...base,weight:92.125},base);
  });
  assert.equal(lateDraft,false,'a draft was accepted while finish held the workout');
  const accepted=await late.evaluate(async()=>{
   const c=window.__sync,item=c.feed.active.items[0];
   return !!await c.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:2,done:true,amount:8,weight:90,actualRpe:9,weightSource:'manual',targetRpe:8,autoNextLoad:false});
  });
  assert.equal(accepted,false,'late offline edit was marked saved during finish');
  assert.equal(await late.evaluate(async()=>(await window.__cache.queuedWorkoutSets('client')).length),0);
  await late.locator('[data-sync-notice]').filter({hasText:he?'השינוי לא נשמר':'Your change was not saved'}).waitFor({timeout:4000});
 }finally{
  resumeFinish();
 }
 await late.close();
 console.log('PASS: offline edit after the last finish check did not enter the queue.');
 await reload.waitForFunction(()=>window.__sync.feed.active===null&&!window.__sync.busy);
 await reload.reload();
 await reload.waitForFunction(()=>window.__sync?.auth==='ready'&&!window.__sync.busy);
 const history=await reload.evaluate(id=>window.__sync.feed.history.filter(s=>s.id===id),voiceSession.id);
 assert.equal(history.length,1);
 assert.deepEqual(history[0].items[0].results.map(r=>[r.weight,r.actualRpe]),[...reports.slice(0,2).map(([,w,e])=>[w,e]),[82.125,8]]);
 assert.equal(writes,9);assert.equal(committedWrites,9);
 console.log('PASS: stale finish blocked, cross-tab correction synced once, summary draft retained and corrected history verified.');
 console.log('PASS: simulated microphone denial, manual transcript, two simulated results, confirmed RIR conversion, next load and reloaded history.');
 // A second tab's queued correction appears after we saw the finish.
 // A same-version reply exactly matching it cannot serve as a receipt
 // when the already displayed manual weight and effort were different.
 {
  const prior=history[0],item=prior.items[0];
  const edit={action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:2,done:true,
   amount:8,weight:90,actualRpe:9,weightSource:'manual',targetRpe:8,autoNextLoad:false};
  const entry=prepareQueuedSet(client.userId,lateBase,edit);
  const changed={...prior,items:updateSet(prior.items,edit)};
  assert.equal(matchQueuedSet(entry,client.userId,changed),'acknowledged');
  assert.ok(await reload.evaluate(q=>window.__cache.queueWorkoutSet(q),entry));
  await reload.route('**/api/training/bootstrap',async route=>{
   const response=await route.fetch(),data=await response.json();
   data.feed.history=data.feed.history.map(row=>row.id===changed.id?changed:row);
   await route.fulfill({response,json:data});
  },{times:1});
  assert.ok(await reload.evaluate(()=>window.__sync.refresh()));
  await reload.waitForFunction(id=>window.__sync.syncIssue&&!window.__sync.feed.history.some(row=>row.id===id),prior.id,{timeout:5000});
  assert.deepEqual(await reload.evaluate(async owner=>(await window.__cache.queuedWorkoutSets(owner)).map(q=>q.revision),client.userId),[entry.revision]);
  // Clean up just the injected fixture and verify a clean response restores the row.
  assert.ok(await reload.evaluate(q=>window.__cache.acknowledgeQueuedSet(q),entry));
  assert.ok(await reload.evaluate(()=>window.__sync.refresh()));
  await reload.waitForFunction(id=>!window.__sync.syncIssue&&window.__sync.feed.history.find(row=>row.id===id)?.items[0].results[2].weight===82.125,prior.id,{timeout:5000});
  assert.equal(writes,9);
  console.log('PASS: conflicting history did not retire the late IndexedDB set.',language);
 }
 // Race a second device's save after bootstrap, just before offline replay.
 const raced=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const isolated=await browser.newContext({viewport:{width:390,height:844}});
 // Exercise both the shared bootstrap deadline and live writes with only
 // AbortController available. Leave the other contexts on native timeouts.
 await isolated.addInitScript(()=>Object.defineProperty(AbortSignal,'timeout',{value:undefined,configurable:true}));
 const review=await isolated.newPage();
 review.on('pageerror',e=>errors.push(e.message));
 await review.goto(origin+'/?lang='+language);
 assert.equal(await review.evaluate(()=>typeof AbortSignal.timeout),'undefined');
 await review.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,raced.id);
 await review.addStyleTag({path:'app/workout-experience.css'});
 await isolated.setOffline(true);
 await review.waitForFunction(()=>window.__sync.offline);
 const row=review.locator('.set-line').first(),fields=row.locator('.smart-set-fields input:not([type=range])');
 await fields.nth(0).fill('57.125');await fields.nth(1).fill('8');await fields.nth(3).fill('7');
 await row.locator('.smart-set-options > summary').click();
 await row.locator('.smart-set-options [role=combobox]').first().click();
 await review.getByRole('option',{name:'4',exact:true}).click();
 await row.locator('.set-save').click();
 await review.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
 await review.route('**/api/training',async route=>{
  const body=route.request().postDataJSON();
  await f.training.patch(client.userId,{...body,weight:56,actualRpe:8,painDuring:0});
  await route.continue();
 },{times:1});
 const rejected=review.waitForResponse(r=>r.request().method()==='PATCH'&&r.status()===409);
 await isolated.setOffline(false);await rejected;
 await review.waitForFunction(()=>window.__sync.syncIssue&&!window.__sync.busy);
 assert.equal(await review.evaluate(()=>window.__sync.feed.active.items[0].results[0].weight),56);
 const panel=review.locator('.dc-workout-sync-entry');
 const local=panel.locator('[data-sync-value=device]'),remote=panel.locator('[data-sync-value=server]');
 assert.match(await local.innerText(),/57\.125 kg/);
 assert.match(await remote.innerText(),/56 kg/);
 assert.ok((await local.innerText()).includes(he?'במכשיר':'On device'));
 assert.ok((await remote.innerText()).includes(he?'בשרת':'On server'));
 assert.equal(await review.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 const summary=row.locator('[data-completed-summary]');
 assert.match(await summary.innerText(),/56 kg/);
 assert.ok((await summary.innerText()).includes(he?'בשרת':'On server'));
 // Retain a copy for a separate context that still has this conflict after finish.
 const historicalEdit=await review.evaluate(()=>window.__sync.queuedSets[0]);
 assert.equal(historicalEdit.desired.painDuring,4);
 assert.equal(await review.evaluate(()=>window.__sync.feed.active.items[0].results[0].painDuring),0);
 // A conflicting row displays server data, but its local pain report must
 // still prevent a load increase from the second set to the third.
 const conflictSecond=review.locator('.set-line').nth(1);
 const conflictEffort=conflictSecond.locator('.smart-set-fields input:not([type=range])').nth(3);
 await conflictEffort.fill('6');
 const conflictPreview=conflictSecond.locator('.workout-recommendation:visible');
 await conflictPreview.waitFor({timeout:5000});
 assert.match(await conflictPreview.innerText(),he?/דווח כאב/:/Pain reported/);
 assert.equal(await conflictPreview.locator('[data-load-detail=practical]').count(),0);
 await conflictEffort.fill('');
 await conflictEffort.blur();
 assert.equal(await review.locator('.finish-card .button.primary').isDisabled(),true);
 review.once('dialog',dialog=>dialog.accept());
 await panel.getByRole('button').click();
 await review.waitForFunction(()=>!window.__sync.queuedSets.length&&!window.__sync.busy);
 assert.match(await summary.innerText(),/56 kg/);
 await review.locator('.finish-card .button.primary:enabled').waitFor({timeout:4000});
 assert.equal(await review.evaluate(async()=>(await window.__cache.queuedWorkoutSets('client')).length),0);
 const stored=(await f.training.feed(client.userId)).active;
 assert.equal(stored.items[0].results[0].weight,56);assert.equal(stored.version,raced.version+1);
 assert.equal(stored.items[0].results[0].painDuring,0);
 assert.equal(stored.items[0].results[1].actualRpe??null,null);
 console.log('PASS: conflicting device pain held the preview without overwriting server results.',language);
 assert.equal(writes,10);assert.equal(committedWrites,9);
 await review.locator('.finish-card .button.primary').click();
 const finalDialog=review.getByRole('dialog');
 await finalDialog.locator('input[type=number][required]').fill('0');
 await finalDialog.locator('button[type=submit]').click();
 await review.waitForFunction(()=>window.__sync.feed.active===null&&!window.__sync.busy);
 await review.reload();
 await review.waitForFunction(()=>window.__sync?.auth==='ready'&&!window.__sync.busy);
 const saved=await review.evaluate(id=>window.__sync.feed.history.filter(s=>s.id===id),raced.id);
 assert.equal(saved.length,1);assert.equal(saved[0].completedSets,1);
 assert.equal(saved[0].items[0].results[0].weight,56);assert.equal(saved[0].items[0].results[0].actualRpe,8);
 assert.equal(writes,11);assert.equal(committedWrites,10);
 console.log('PASS: workout load, offline replay, conflict, finish and history without AbortSignal.timeout');
 await isolated.close();
 console.log('PASS: late conflict kept 56 kg on server, showed 57.125 kg on device and discarded only the local copy.',language);
 // Save an RPE correction offline, then reopen with real IndexedDB and a fresh server read.
 const effortSession=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const effortContext=await browser.newContext({viewport:{width:390,height:844}});
 const effortPage=await effortContext.newPage();
 await effortPage.addInitScript(()=>{
  const open=IDBFactory.prototype.open;
  IDBFactory.prototype.open=function(...args){
   const request=open.apply(this,args);
   if(args[0]==='doctorcoach-pending-workouts'){
    request.addEventListener('success',()=>{window.draftDb=request.result;});
   }
   return request;
  };
 });
 effortPage.on('pageerror',e=>errors.push(e.message));
 await effortPage.goto(origin+'/?guide=1&lang='+language);
 const ready=()=>effortPage.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy&&!window.__sync.queuedSets.length,effortSession.id);
 await ready();
 const firstRow=effortPage.locator('.set-line').first(),nextRow=effortPage.locator('.set-line').nth(1);
 const firstFields=firstRow.locator('.smart-set-fields input:not([type=range])');
 const nextWeight=nextRow.locator('.smart-set-fields input:not([type=range])').first();
 await firstFields.nth(0).fill('100');await firstFields.nth(1).fill('8');await firstFields.nth(3).fill('6');
 await firstRow.locator('.set-save').click();
 await firstRow.locator('.completed-set-summary .set-edit:enabled').waitFor();
 assert.equal(await nextWeight.inputValue(),'105');
 // Reverting the effort writes and then retires a matching snapshot.
 // Abort the following manual correction while that cleanup is in flight.
 {
  const before=writes;
  const outcome=await effortPage.evaluate(async()=>{
   const c=window.__sync,item=c.feed.active.items[0],base={...item.results[1],targetRpe:8};
   const first=await c.rememberSetDraft(item,1,{...base,actualRpe:7},base);
   const put=IDBObjectStore.prototype.put;
   let interrupted=false;
   try{
    IDBObjectStore.prototype.put=function(...args){
     const request=put.apply(this,args);
     if(this.name==='set-edits'&&args[0]?.fields?.weight===96.375){
      interrupted=true;
      this.transaction.abort();
     }
     return request;
    };
    const reverting=c.rememberSetDraft(item,1,base,base);
    const manual=c.rememberSetDraft(item,1,{...base,weight:96.375,weightSource:'manual',actualRpe:7.5},base,false,undefined,{reviewActual:true,reviewWeight:true});
    await reverting;
    const saved=await manual;
    const remaining=(await window.__drafts(c.feed.ownerId,c.feed.active.id)).some(d=>d.setIndex===1);
    return {first,interrupted,saved,remaining};
   }finally{IDBObjectStore.prototype.put=put;}
  });
  assert.deepEqual(outcome,{first:true,interrupted:true,saved:false,remaining:false});
  assert.ok(await effortPage.evaluate(()=>window.__sync.refresh()));
  await ready();
  await nextRow.locator('[data-unstored-draft]').waitFor({timeout:5000});
  assert.equal(await nextWeight.inputValue(),'96.375');
  assert.equal(await nextRow.locator('.smart-set-fields input:not([type=range])').nth(3).inputValue(),'7.5');
  await nextRow.locator('.set-entry-body > button.secondary').click({timeout:5000});
  await nextRow.locator('[data-load-state="automatic"]').waitFor({timeout:5000});
  assert.equal(await nextWeight.inputValue(),'105');
  assert.equal(writes,before);
  console.log('PASS: manual weight and effort survived local revert cleanup and an aborted put.',language);
 }
 // Interrupt the device transaction or the lock request before it starts.
 for(const [prefix,abortLock] of [[false,false],[true,false],[true,true]]){
  const before=writes,input=nextRow.locator('.smart-set-fields input:not([type=range])').nth(3);
  await effortPage.evaluate(()=>window.__sync.notify(''));
  await effortPage.waitForFunction(()=>!window.__sync.notice);
  if(prefix){
   await input.fill('7');
   await waitForDraft(effortPage,async()=> (await window.__drafts('client',window.__sync.feed.active.id))
    .some(d=>d.setIndex===1&&d.reviewActual&&d.fields.actualRpe===7));
  }
  if(abortLock)await effortPage.evaluate(()=>{
   const request=navigator.locks.request.bind(navigator.locks);
   navigator.locks.request=(name,options,run)=>{
    if(!name.startsWith('dc-workout-drafts:')||options.mode!=='shared')return request(name,options,run);
    navigator.locks.request=request;
    return Promise.reject(new DOMException('Draft lock interrupted','AbortError'));
   };
  });
  else await effortPage.evaluate(()=>{
   const put=IDBObjectStore.prototype.put;
   IDBObjectStore.prototype.put=function(...args){
    const req=put.apply(this,args);
    if(this.name==='set-edits'&&args[0]?.fields?.actualRpe===7.5){
     IDBObjectStore.prototype.put=put;
     this.transaction.abort();
    }
    return req;
   };
  });
  await input.fill('7.5');
  await effortPage.waitForFunction(()=>window.__sync.notice.includes('לא נשמרה במכשיר'),null,{timeout:5000});
  await input.evaluate(el=>{el.blur();window.dispatchEvent(new Event('blur'));});
  const refreshed=effortPage.waitForResponse('**/api/training/bootstrap');
  await effortPage.evaluate(()=>window.dispatchEvent(new Event('online')));
  await refreshed;
  await ready();
  await nextRow.locator('[data-unstored-draft]').waitFor({timeout:5000});
  await effortPage.waitForTimeout(1200);
  assert.equal(await input.inputValue(),'7.5');
  assert.equal(await nextWeight.inputValue(),'105');
  assert.equal(await effortPage.evaluate(async()=> (await window.__drafts('client',window.__sync.feed.active.id))
   .find(d=>d.setIndex===1)?.fields.actualRpe),prefix?7:undefined);
  assert.equal(writes,before);
  if(abortLock){
   // A partial success followed by a good read must not restore the older 7.
   await effortPage.route('**/api/training/bootstrap',async route=>{
    const feed=await f.training.feed(client.userId);
    delete feed.active;
    await route.fulfill({json:{program,feed,logs:[],favorites:[]}});
   },{times:1});
   assert.equal(await effortPage.evaluate(()=>window.__sync.refresh()),false);
   await effortPage.waitForFunction(()=>window.__sync.auth==='error'&&!window.__sync.busy);
   assert.ok(await effortPage.evaluate(()=>window.__sync.refresh()));
   await ready();
   await nextRow.locator('[data-unstored-draft]').waitFor({timeout:5000});
   assert.equal(await input.inputValue(),'7.5');
   assert.equal(await nextWeight.inputValue(),'105');
   assert.equal(writes,before);
   console.log('PASS: incomplete workout read preserved unsaved 7.5 RPE over stored 7 after retry.',language);
  }
  if(!prefix){
   // The only copy of this effort is in the open form.
   await effortPage.locator('.finish-card .danger-text').click();
   const prompt=effortPage.getByRole('alertdialog');
   await prompt.locator('.button.danger').click();
   await prompt.getByRole('alert').filter({hasText:language==='he'?'עריכת סט':'set edit'}).waitFor({timeout:5000});
   assert.equal(writes,before);
   const recheck=effortPage.waitForResponse('**/api/training/bootstrap');
   await prompt.locator('[data-review-set-edits]').click();
   await recheck;
   await ready();
   await nextRow.locator('[data-unstored-draft]').waitFor({timeout:5000});
   assert.equal(await input.inputValue(),'7.5');
   assert.equal(writes,before);
   console.log('PASS: cancellation protected the only copy of the unsaved effort.',language);
  }
  await nextRow.locator('.set-entry-body > button.secondary').click({timeout:5000});
  await nextRow.locator('[data-load-state="automatic"]').waitFor({timeout:5000});
  await waitForDraft(effortPage,async()=>!(await window.__drafts('client',window.__sync.feed.active.id)).some(d=>d.setIndex===1));
  assert.equal(writes,before);
  console.log('PASS: reconnect kept unsaved 7.5 RPE under review',prefix?'over stored 7':'without prior draft',abortLock?'lock abort':'transaction abort',language);
 }
 // A phone can dismiss the keyboard while the private screen is covered.
 // In split view the input can blur first and the document can stay visible.
 for(const boundary of ['hidden','window'])
 for(const [field,index,marker] of [['weight',0,'reviewWeight'],['amount',1,'reviewAmount'],['targetRpe',2,'reviewTarget'],['actualRpe',3,'reviewActual']]){
  const before=writes;
  const input=nextRow.locator('.smart-set-fields input:not([type=range])').nth(index);
  await input.fill('9');
  await waitForDraft(effortPage,async flag=>(await window.__drafts('client',window.__sync.feed.active.id)).some(d=>d.setIndex===1&&d[flag]),marker,{timeout:5000});
  if(boundary==='window'){
   await input.evaluate(el=>{
    el.blur();
    window.dispatchEvent(new Event('blur'));
   });
  }else{
   await input.evaluate(el=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
    el.blur();
   });
   assert.equal(await effortPage.evaluate(()=>window.__sync.resumeStatus),'checking');
  }
  await effortPage.waitForTimeout(1250);
  assert.equal(writes,before,boundary+' blur confirmed '+field);
  const resumed=effortPage.waitForResponse('**/api/training/bootstrap');
  if(boundary==='window')await effortPage.evaluate(()=>window.dispatchEvent(new Event('focus')));
  else await effortPage.evaluate(()=>{
   delete document.visibilityState;
   document.dispatchEvent(new Event('visibilitychange'));
  });
  await resumed;
  await effortPage.waitForFunction(()=>window.__sync.resumeStatus===null);
  await ready();
  await effortPage.waitForTimeout(1200);
  assert.equal(writes,before,boundary+' resume confirmed '+field);
  assert.equal(await input.inputValue(),'9');
  assert.equal(await effortPage.evaluate(async flag=>(await window.__drafts('client',window.__sync.feed.active.id)).some(d=>d.setIndex===1&&d[flag]),marker),true);
  await nextRow.locator('.set-entry-body > button.secondary').click({timeout:5000});
  await nextRow.locator('[data-load-state="automatic"]').waitFor({timeout:5000});
  assert.equal(await nextWeight.inputValue(),'105');
  console.log('PASS: '+boundary+' blur preserved pending '+field,language);
 }
 // Pain can interrupt a load preview before it reaches the server.
 {
  const priorWrites=writes,save=nextRow.locator('.set-save');
  await nextRow.locator('.repetition-entry input[type=range]').fill('10');
  assert.equal(await nextWeight.inputValue(),'100');
  await effortContext.setOffline(true);
  await effortPage.waitForFunction(()=>window.__sync.offline);
  await nextRow.locator('.smart-set-options > summary').click();
  await nextRow.locator('.smart-set-options [role=combobox]').first().click();
  await effortPage.getByRole('option',{name:'4',exact:true}).click();
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.fields.painDuring===4&&d.fields.weight===100);
  },null,{timeout:5000});
  await effortContext.setOffline(false);
  await effortPage.reload();await ready();
  await nextRow.locator('.set-entry-body > button.secondary').waitFor({timeout:5000});
  await effortPage.waitForTimeout(1400);
  assert.deepEqual([writes-priorWrites,await nextWeight.inputValue(),await save.isDisabled()],[0,'100',true],
   'A pain draft needs weight review before autosave can replace the provisional load');
  await effortContext.setOffline(true);
  await effortPage.waitForFunction(()=>window.__sync.offline);
  const confirm=nextRow.getByRole('button',{name:he?'ביצעתי עם 100 kg':'I used 100 kg',exact:true});
  await confirm.click({timeout:5000});
  assert.ok(await save.isEnabled());
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.fields.weightSource==='manual'&&
    d.fields.painDuring===4&&d.fields.weight===100&&d.fields.amount===10);
  },null,{timeout:5000});
  await nextRow.locator('.set-entry-body > button.secondary').click();
  await effortContext.setOffline(false);await ready();
  await nextRow.locator('[data-load-state="automatic"]').waitFor({timeout:5000});
  assert.equal(writes,priorWrites);
  assert.equal(await nextWeight.inputValue(),'105');
  console.log('PASS: pain draft kept the provisional load through reload and offline manual confirmation.',language);
 }
 // A reload mid-edit must allow an intentional blank without dropping the other fields.
 {
  const priorWrites=writes,fields=nextRow.locator('.smart-set-fields input:not([type=range])');
  const actual=fields.nth(3),save=nextRow.locator('.set-save');
  await effortContext.setOffline(true);
  await effortPage.waitForFunction(()=>window.__sync.offline);
  await nextWeight.fill('99');await fields.nth(1).fill('9');
  await actual.fill('7,');
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.incompleteEffort==='actual'&&d.fields.weight===99);
  },null,{timeout:5000});
  await effortContext.setOffline(false);
  await effortPage.reload();await ready();
  await nextRow.locator('.unsaved-note').filter({hasText:he?'יש להשלים את ערך המאמץ':'Complete the effort entry'}).waitFor({timeout:5000});
  const values=()=>fields.evaluateAll(inputs=>inputs.map(input=>input.value));
  assert.deepEqual(await values(),['99','9','8','']);
  await actual.focus();await actual.blur();
  assert.ok(await save.isDisabled());
  const skip=nextRow.getByRole('button',{name:he?'המשך בלי RPE בפועל':'Leave actual RPE blank',exact:true});
  assert.equal(await skip.count(),1,'Cannot leave a recovered actual effort blank without discarding the set draft');
  await effortContext.setOffline(true);
  await effortPage.waitForFunction(()=>window.__sync.offline);
  await skip.click();
  assert.ok(await save.isEnabled());
  assert.deepEqual(await values(),['99','9','8','']);
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&!d.incompleteEffort&&
    d.fields.actualRpe===null&&d.fields.weight===99&&d.fields.weightSource==='manual'&&d.fields.amount===9);
  },null,{timeout:5000});
  await nextRow.locator('.set-entry-body > button.secondary').click();
  await effortContext.setOffline(false);
  // A click can return before the device deletion and online event settle.
  // Verify that both the controller and IndexedDB dropped the old manual
  // entry before typing a new partial effort on the same row.
  await waitForDraft(effortPage,async()=>{
   const c=window.__sync,{active,ownerId}=c.feed;
   if(c.offline||c.busy||!active||c.queuedSets.length||c.recoverSetDraft(active.items[0],1))return false;
   return !(await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1);
  },null,{timeout:8000});
  await ready();
  await nextRow.locator('[data-load-state="automatic"]').waitFor({timeout:5000});
  assert.equal(writes,priorWrites);
  assert.equal(await nextWeight.inputValue(),'105');
  console.log('PASS: interrupted actual effort can stay blank while preserving manual load and reps offline.',language);
 }
 // A partial effort can be the only indication the trainee already lifted this load.
 for(const provisional of [false,true]){
  const priorWrites=writes,fields=nextRow.locator('.smart-set-fields input:not([type=range])');
  const actual=fields.nth(3),reps=fields.nth(1),save=nextRow.locator('.set-save');
  if(provisional)await nextRow.locator('.repetition-entry input[type=range]').fill('10');
  const load=provisional?100:105;
  assert.equal(await nextWeight.inputValue(),String(load));
  await actual.focus();await actual.pressSequentially('7,');await actual.blur();
  await waitForDraft(effortPage,async weight=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.incompleteEffort==='actual'&&d.fields.weight===weight);
  },load);
  await effortPage.reload();await ready();
  const restoredEffort=await effortPage.evaluate(async()=>{
   const c=window.__sync,{active,ownerId}=c.feed;
   const disk=(await window.__drafts(ownerId,active.id)).find(d=>d.setIndex===1);
   const recovered=c.recoverSetDraft(active.items[0],1);
   return [disk?.incompleteEffort,disk?.fields.weight,recovered?.incompleteEffort,recovered?.fields.weight];
  });
  assert.deepEqual(restoredEffort,['actual',load,'actual',load]);
  await nextRow.locator('[data-restore-effort="actual"]').waitFor();
  await reps.fill(provisional?'8':'10');await reps.blur();
  assert.ok(await save.isDisabled());
  assert.equal(await nextWeight.inputValue(),String(load),'correcting reps during interrupted effort changed the performed weight');
  assert.equal(await nextRow.locator('[data-load-state="review"] button').count(),0);
  await waitForDraft(effortPage,async ([weight,amount])=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.incompleteEffort==='actual'&&
    d.fields.weight===weight&&d.fields.amount===amount&&!d.reviewAmount);
  },[load,provisional?8:10]);
  await effortPage.reload();await ready();
  await nextRow.locator('[data-restore-effort="actual"]').waitFor();
  assert.equal(await nextWeight.inputValue(),String(load));
  await nextRow.locator('.set-entry-body > button.secondary').click();
  await nextRow.locator('[data-load-state="automatic"]').waitFor();
  assert.equal(await nextWeight.inputValue(),'105');
  assert.equal(writes,priorWrites);
  console.log('PASS: correcting reps during recovered effort held the performed load.',language,load);
 }
 // An actual effort holds the displayed load until the effort itself is undone.
 {
  const priorWrites=writes,reps=nextRow.locator('.repetition-entry input:not([type=range])');
  const actual=nextRow.locator('.smart-set-fields input:not([type=range])').nth(3);
  await nextRow.locator('.repetition-entry input[type=range]').fill('10');
  assert.equal(await nextWeight.inputValue(),'100');
  await effortContext.setOffline(true);
  await effortPage.waitForFunction(()=>window.__sync.offline);
  await actual.fill('7');await actual.blur();
  await reps.fill('8');await reps.blur();
  assert.equal(await nextWeight.inputValue(),'100');
  await actual.fill('');
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.incompleteEffort==='actual');
  },null,{timeout:5000});
  assert.equal(await nextWeight.inputValue(),'100');
  await actual.blur();
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return !window.__workoutDirty&&!(await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1);
  },null,{timeout:5000});
  assert.equal(await nextWeight.inputValue(),'105','undoing the last effort left an obsolete load');
  await effortContext.setOffline(false);await ready();
  await effortPage.waitForFunction(()=>!window.__sync.offline);
  await effortPage.waitForTimeout(1100);
  assert.equal(writes,priorWrites);
  await effortPage.reload();await ready();
  assert.deepEqual([await reps.inputValue(),await nextWeight.inputValue(),await actual.inputValue()],['8','105','']);
  console.log('PASS: clearing actual effort after reverting reps offline left no phantom weight edit.',language);
 }
 // Returning to the original count cancels the slider's provisional load.
 {
  const priorWrites=writes,reps=nextRow.locator('.repetition-entry input:not([type=range])');
  await nextRow.locator('.repetition-entry input[type=range]').fill('10');
  assert.equal(await nextWeight.inputValue(),'100');
  // A range change without an estimate must not keep the slider's load.
  await reps.fill('12');
  await reps.blur();
  // Blur without a focus destination confirms on the next browser task.
  await nextRow.locator('[data-load-state="review"]').waitFor({timeout:4000});
  assert.equal(await nextWeight.inputValue(),'105');
  assert.equal(await nextRow.locator('[data-load-state="review"]').count(),1);
  await nextRow.locator('.repetition-entry input[type=range]').fill('10');
  assert.equal(await nextWeight.inputValue(),'100');
  await reps.fill('8');
  await reps.blur();
  await nextRow.locator('[data-load-state="automatic"]').waitFor({timeout:4000});
  assert.equal(await nextWeight.inputValue(),'105');
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return !window.__workoutDirty&&!(await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1);
  },null,{timeout:5000});
  await effortPage.waitForTimeout(1100);
  assert.equal(writes,priorWrites);
  await effortPage.reload();await ready();
  assert.equal(await reps.inputValue(),'8');
  assert.equal(await nextWeight.inputValue(),'105');
  console.log('PASS: reverting the rep slider by keyboard restored the saved load without a write.',language);
 }
 // Losing the network between two edits must not freeze the first estimate.
 {
  const priorWrites=writes,reps=nextRow.locator('.repetition-entry input:not([type=range])');
  await nextRow.locator('.repetition-entry input[type=range]').fill('10');
  assert.equal(await nextWeight.inputValue(),'100');
  await effortContext.setOffline(true);
  await effortPage.waitForFunction(()=>window.__sync.offline);
  await reps.fill('12');await reps.blur();
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.fields.amount===12&&!d.reviewAmount);
  });
  const local=await effortPage.evaluate(async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).find(d=>d.setIndex===1).fields.weight;
  });
  assert.deepEqual([await nextWeight.inputValue(),local],['105',105]);
  const notice=nextRow.locator('[data-local-estimate][data-load-state="review"]');
  assert.match(await notice.innerText({timeout:3000}),language==='he'?/אין אומדן עדכני/:/No current estimate/);
  await reps.fill('8');await reps.blur();
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return !window.__workoutDirty&&!(await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1);
  });
  await effortContext.setOffline(false);await ready();
  await effortPage.waitForFunction(()=>!window.__sync.offline);
  assert.equal(writes,priorWrites);
  console.log('PASS: offline edit discarded the provisional load in the field and IndexedDB.',language);
 }
 // A target prefix must not replace the load in the editor or its recovery draft.
 {
  const priorWrites=writes,target=nextRow.locator('.smart-set-fields input:not([type=range])').nth(2);
  const checkPending=async()=>{
   assert.equal(await nextWeight.inputValue(),'105');
   assert.equal(await nextRow.locator('[data-load-state]').getAttribute('data-load-state'),'editing');
   assert.equal(writes,priorWrites);
  };
  await target.fill('7');
  await checkPending();
  await target.fill(he?'7,':'7.');
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.incompleteEffort==='target');
  });
  await checkPending();
  await effortPage.reload();await ready();
  await nextRow.locator('.unsaved-note').filter({hasText:he?'יש להשלים את ערך המאמץ':'Complete the effort entry'}).waitFor({timeout:5000});
  await checkPending();
  assert.ok(await nextRow.locator('.set-save').isDisabled());
  await nextRow.locator('.set-entry-body > button.secondary').click();
  await nextRow.locator('[data-load-state="automatic"]').waitFor({timeout:5000});
  assert.equal(await target.inputValue(),'8');
  assert.equal(await nextWeight.inputValue(),'105');
  assert.equal(writes,priorWrites);
  console.log('PASS: incomplete target kept the prior automatic load through reload and discard.',language);
 }
 // A partial effort on an open set would block the previous set's load correction.
 {
  const priorWrites=writes,actual=nextRow.locator('.smart-set-fields input:not([type=range])').nth(3);
  const summary=firstRow.locator('[data-completed-summary]');
  const estimate=summary.locator('[data-load-detail="practical"]');
  assert.match(await estimate.innerText(),/105 kg/);
  const unchanged=async()=>{
   const item=(await f.training.feed(client.userId)).active.items[0],r=item.results[1];
   assert.deepEqual([writes-priorWrites,item.targetRpe,r.actualRpe,r.weight,r.weightSource,r.done],[0,8,null,105,'automatic',false]);
  };
  const held=async()=>{
   await unchanged();
   assert.equal(await estimate.count(),0,await summary.innerText());
   assert.match(await summary.innerText(),he?/השינויים בסט הבא/:/changes to the next set/);
  };
  await actual.fill('9');
  await effortPage.waitForTimeout(1400);await held();
  assert.ok(await actual.evaluate(el=>el===document.activeElement));
  await waitForDraft(effortPage,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.reviewActual&&d.fields.actualRpe===9);
  });
  await effortPage.reload();await ready();
  await nextRow.locator('.unsaved-note').filter({hasText:he?'בדקו את המאמץ בפועל':'Check the actual effort'}).waitFor();
  await actual.focus();await actual.blur();await effortPage.waitForTimeout(1200);
  assert.equal(await actual.inputValue(),'9');await held();
  await nextRow.locator('.set-entry-body > button.secondary').click();
  await nextRow.locator('[data-load-state="automatic"]').waitFor();
  assert.equal(await actual.inputValue(),'');
  await estimate.filter({hasText:'105 kg'}).waitFor();
  await unchanged();
  console.log('PASS: interrupted actual effort on an open set stayed local through reload and discard.',language);
 }
 // An interrupted manual choice must not lock a prefix over the automatic load.
 {
  const priorWrites=writes;
  await nextWeight.fill('9');
  await effortPage.waitForTimeout(1400);
  const automatic=async()=>{
   const next=(await f.training.feed(client.userId)).active.items[0].results[1];
   assert.deepEqual([writes-priorWrites,next.weight,next.weightSource,next.done],[0,105,'automatic',false]);
  };
  await automatic();
  assert.ok(await nextWeight.evaluate(el=>el===document.activeElement));
  await waitForDraft(effortPage,async()=> (await window.__drafts('client',window.__sync.feed.active.id)).some(d=>d.setIndex===1&&d.fields.weight===9&&d.reviewWeight));
  await effortPage.reload();await ready();
  await nextRow.locator('.unsaved-note').filter({hasText:he?'בדקו את המשקל':'Check the weight'}).waitFor();
  await nextWeight.focus();await nextWeight.blur();
  await effortPage.waitForTimeout(1200);
  assert.equal(await nextWeight.inputValue(),'9');
  await automatic();
  await nextRow.locator('.set-entry-body > button.secondary').click();
  await nextRow.locator('[data-load-state="automatic"]').waitFor();
  assert.equal(await nextWeight.inputValue(),'105');
  await automatic();
  console.log('PASS: paused override recovered without replacing the automatic next load.',language);
 }
 // Closing mid-number must preserve the draft without changing the saved set or successor.
 for(const [field,index,marker,originalValue,message] of [
  ['weight',0,'reviewWeight','100',he?'בדקו את המשקל':'Check the weight'],
  ['amount',1,'reviewAmount','8',he?'בדקו את הכמות':'Check the recorded amount'],
  ['actualRpe',3,'reviewActual','6',he?'בדקו את המאמץ בפועל':'Check the actual effort']
 ]){
  const priorWrites=writes,input=firstFields.nth(index);
  await firstRow.locator('.completed-set-summary .set-edit').click();
  await input.fill('1');
  const pendingCorrection=async([key,flag])=>
   (await window.__drafts('client',window.__sync.feed.active.id)).some(d=>d.setIndex===0&&d.fields[key]===1&&d[flag]);
  await waitForDraft(effortPage,pendingCorrection,[field,marker]);
  // Explicitly exercise keyboard dismissal just before a canceled reload,
  // while the window retains focus. Let the blur task run before inspecting storage.
  await input.evaluate(async el=>{
   el.blur();
   window.dispatchEvent(new Event('beforeunload',{cancelable:true}));
   await new Promise(resolve=>setTimeout(resolve,0));
  });
  const held=firstRow.locator('.unsaved-note').filter({hasText:message});
  await held.waitFor({timeout:5000});
  assert.equal(await effortPage.evaluate(pendingCorrection,[field,marker]),true,field+' lost review before reload');
  await input.focus(); // Keep the real reload coverage with the keyboard field focused.
  await effortPage.reload();await ready();
  assert.equal(await effortPage.evaluate(pendingCorrection,[field,marker]),true,field+' lost review on reload');
  await held.waitFor();
  await input.focus();await input.blur(); // Looking at the recovered draft is not confirmation.
  await effortPage.waitForTimeout(1250);
  assert.equal(await input.inputValue(),'1');
  const [original,following]=(await f.training.feed(client.userId)).active.items[0].results;
  assert.deepEqual([writes-priorWrites,original.weight,original.amount,original.actualRpe,following.weight],[0,100,8,6,105]);
  if(he)await firstRow.locator('.set-entry-body > button.secondary').click();
  else await input.fill(originalValue);
  await firstRow.locator('.completed-set-summary .set-edit:enabled').waitFor();
  assert.equal(writes,priorWrites);
  console.log('PASS: interrupted '+field+' correction requires review on reload.',language);
 }
 // An interrupted correction must not replay the valid first digit on reopen.
 {
  const priorWrites=writes;
  await firstRow.locator('.completed-set-summary .set-edit').click();
  await firstFields.nth(3).fill('9');
  // The saved 105 kg used RPE 6. With RPE 9 in progress it cannot be endorsed or applied.
  const checkHeld=async()=>{
   const status=nextRow.locator('[data-load-state="review"]');
   await status.waitFor();
   assert.match(await status.innerText(),he?/אינו המלצה עדכנית/:/not a current recommendation/);
   assert.equal(await status.locator('button,bdi').count(),0);
   assert.equal(await nextWeight.inputValue(),'105');
  };
  await checkHeld();
  await firstFields.nth(3).pressSequentially(',');
  await firstFields.nth(3).blur();
  assert.ok(await firstRow.locator('.set-save').isDisabled());
  await waitForDraft(effortPage,async()=> (await window.__drafts('client',window.__sync.feed.active.id)).some(d=>d.setIndex===0));
  await effortPage.waitForTimeout(1150);
  assert.equal(writes,priorWrites);
  await effortPage.reload();await ready();
  await effortPage.waitForTimeout(1400);
  const [original,following]=(await f.training.feed(client.userId)).active.items[0].results;
  assert.deepEqual([writes-priorWrites,original.actualRpe,following.weight],[0,6,105],'unfinished correction was committed on reload');
  assert.ok(await firstRow.locator('.set-save').isDisabled());
  assert.equal(await firstFields.nth(3).getAttribute('aria-invalid'),'true');
  await checkHeld();
  if(language==='he')await firstRow.locator('.set-entry-body > button.secondary').click();
  else await firstFields.nth(3).fill('6');
  await firstRow.locator('.completed-set-summary .set-edit:enabled').waitFor();
  await nextRow.locator('[data-load-state="automatic"]').waitFor();
  assert.equal(await nextWeight.inputValue(),'105');
  assert.equal(await firstFields.nth(3).inputValue(),'6');
  assert.equal(writes,priorWrites);
  console.log('PASS: unfinished RPE correction survived reload without changing the saved effort or next load.',language);
 }
 async function offlineCorrection(actual,expected,source){
  const beforeWrites=writes;
  // Simulate denied lock access with real IndexedDB. Deny only during
  // offline editing for the automatic case and during replay for manual.
  await effortPage.evaluate(automatic=>{
   const request=navigator.locks.request.bind(navigator.locks);
   window.deniedWorkoutLocks=[];
   navigator.locks.request=(name,...args)=>{
    const denied=automatic?!navigator.onLine:navigator.onLine;
    if(denied&&name.startsWith('dc-workout')){
     window.deniedWorkoutLocks.push(name.split(':')[0]);
     return Promise.reject(new DOMException('Locks unavailable','SecurityError'));
    }
    return request(name,...args);
   };
  },source==='automatic');
  await effortContext.setOffline(true);
  await effortPage.waitForFunction(()=>window.__sync.offline);
  if(source==='automatic'){
   // An effort typed on the wrong row and erased before save must not
   // leave a phantom draft blocking the correction on reconnect.
   const effort=nextRow.locator('.smart-set-fields input:not([type=range])').nth(3);
   await effort.fill('9');
   await waitForDraft(effortPage,async()=>{
    const {ownerId,active}=window.__sync.feed;
    return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.reviewActual);
   });
   await effort.fill('');await effort.blur();
   await waitForDraft(effortPage,async()=>{
    const {ownerId,active}=window.__sync.feed;
    return !(await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1);
   },null,{timeout:5000});
   assert.equal(writes,beforeWrites);
  }
  await firstRow.locator('.completed-set-summary .set-edit').click();
  assert.equal(await firstFields.nth(2).inputValue(),'8');
  await firstFields.nth(3).fill(String(actual));
  await firstRow.locator('.set-save').click();
  await effortPage.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
  assert.equal(writes,beforeWrites);
  // The earlier automatic value is still in the input. Show the corrected
  // estimate separately until sync, without offering a second write.
  const pendingLoad=nextRow.locator('[data-load-state]');
  await pendingLoad.waitFor();
  assert.equal(await pendingLoad.getAttribute('data-load-state'),source==='automatic'?'review':'manual');
  assert.equal(await pendingLoad.locator('button').count(),0);
  assert.equal(await nextWeight.inputValue(),source==='automatic'?'105':String(expected));
  if(source==='automatic'){
   assert.equal(await pendingLoad.locator('bdi').innerText(),expected+' kg');
   assert.match(await pendingLoad.innerText(),he?/אומדן מקומי לפני סנכרון/:/Local estimate pending sync/);
  }else assert.equal(await nextRow.locator('[data-local-estimate]').count(),0);
  assert.equal(writes,beforeWrites);
  await effortContext.setOffline(false);
  await ready();
  const active=(await f.training.feed(client.userId)).active;
  const [first,second]=active.items[0].results;
  assert.equal(first.actualRpe,actual);assert.equal(active.items[0].targetRpe,8);
  assert.equal(second.weight,expected);assert.equal(second.weightSource,source);
  assert.equal(second.actualRpe,null);assert.equal(second.done,false);
  assert.equal(active.completedSets,1);assert.equal(writes,beforeWrites+1);
  const denied=await effortPage.evaluate(()=>window.deniedWorkoutLocks);
  assert.ok(denied.includes('dc-workout'));
  if(source==='automatic')assert.ok(denied.includes('dc-workout-drafts'));
  await effortPage.reload();await ready();
  assert.equal(await nextWeight.inputValue(),String(expected));
  assert.equal(await nextRow.locator('[data-load-state]').getAttribute('data-load-state'),source);
  assert.equal(writes,beforeWrites+1);
  console.log('PASS: offline RPE correction with restricted Web Locks',language,source,expected);
 }
 // Set 1's options control the estimate into set 2. Set 2's own options only affect set 3.
 {
  const options=firstRow.locator('.smart-set-options');
  await firstRow.locator('.set-edit').click();
  await options.locator('summary').click();
  await options.getByRole('combobox').last().click();
  await effortPage.getByRole('option',{name:'2.5',exact:true}).click();
  const inputs=nextRow.locator('.smart-set-fields input:not([type=range])');
  const checkDraft=async(amount,targetRpe,weight)=>{
   assert.equal(await nextWeight.inputValue(),String(weight));
   await effortPage.waitForFunction(([amount,targetRpe,weight])=>{
    const c=window.__sync,item=c.feed.active.items[0],set=item.results[1];
    return !c.busy&&set.amount===amount&&(item.targetRpes?.[1]??item.targetRpe)===targetRpe&&set.weight===weight;
   },[amount,targetRpe,weight],{timeout:8000});
   const item=(await f.training.feed(client.userId)).active.items[0];
   assert.equal(item.results[1].weight,weight);
   assert.equal(item.results[1].weightSource,'automatic');
   assert.equal(item.results[1].actualRpe,null);
   assert.equal(item.results[2].weight,20);
  };
  const reopen=async()=>{
   const before=writes;
   await effortPage.reload();await ready();
   await firstRow.locator('.set-edit').click();
   await options.locator('summary').click();
   assert.equal(writes,before,'restoring preferences must not submit an edit');
  };
  const settings=effortPage.locator('.workout-exercise-settings').first();
  const changeUnit=async unit=>{
   if(!await settings.evaluate(d=>d.open))await settings.locator('summary').first().click();
   await settings.locator('.load-unit-picker select').selectOption(unit);
  };
  await changeUnit('lb');
  assert.equal(await options.getByRole('combobox').last().innerText(),'2.5 kg');
  await reopen();
  await inputs.nth(1).fill('9');await inputs.nth(1).blur();
  await effortPage.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active.items[0].results[1].amount===9);
  assert.equal((await f.training.feed(client.userId)).active.items[0].results[1].weight,100,'a display switch must not reinterpret a 2.5 kg increment as pounds');
  assert.equal(await options.getByRole('combobox').last().innerText(),'2.5 kg');
  await changeUnit('kg');
  await checkDraft(9,8,100);
  await options.getByRole('checkbox').click();
  await reopen();
  await inputs.nth(2).fill('9');
  await inputs.nth(2).blur();
  await checkDraft(9,9,100);
  assert.equal(await options.getByRole('checkbox').isChecked(),false);
  assert.equal(await options.getByRole('combobox').last().innerText(),'2.5');
  // A full tab store must neither revert the toggle nor leave stale preferences behind.
  await effortPage.evaluate(()=>{
   const write=Storage.prototype.setItem;
   Storage.prototype.setItem=function(key,value){
    if(this===sessionStorage&&key==='doctorcoach:set-load-options:v2'){
     Storage.prototype.setItem=write;
     throw new DOMException('Full','QuotaExceededError');
    }
    return write.call(this,key,value);
   };
  });
  const warning=effortPage.getByRole('status').filter({hasText:language==='en'?'Load settings':'הגדרות המשקל'});
  await options.getByRole('checkbox').click();
  await warning.waitFor();
  assert.equal(await options.getByRole('checkbox').isChecked(),true);
  assert.equal(await effortPage.evaluate(()=>sessionStorage.getItem('doctorcoach:set-load-options:v2')),null);
  await options.getByRole('checkbox').click();
  await warning.waitFor({state:'detached'});
  await options.getByRole('checkbox').click();
  await nextRow.locator('.effort-entry input[type=range]').first().fill('8');
  await checkDraft(9,8,100);
  await nextRow.locator('.repetition-entry input[type=range]').fill('8');
  await checkDraft(8,8,105);
  await effortPage.reload();await ready();
  assert.equal(await nextWeight.inputValue(),'105');
  console.log('PASS: same-tab reload retained equipment across kg/lb and restored autofill, and quota failure kept the current choice.',language);
 }
 await offlineCorrection(9,97.5,'automatic');
 {
  const priorWrites=writes,reps=nextRow.locator('.repetition-entry input:not([type=range])');
  const checkSaved=async(typing=false)=>{
   const r=(await f.training.feed(client.userId)).active.items[0].results[1];
   assert.deepEqual([writes-priorWrites,r.amount,r.weight,r.weightSource,r.done],[0,8,97.5,'automatic',false]);
   assert.equal(await nextWeight.inputValue(),'97.5');
   const notice=nextRow.locator('[data-load-state]');
   assert.equal(await notice.count(),typing?1:0);
   if(typing){
    assert.equal(await notice.getAttribute('data-load-state'),'editing');
    assert.equal(await notice.locator('button,bdi').count(),0);
   }
  };
  // A native numeric field can turn 8,5 into 85 before the app sees it.
  const saveAmount=nextRow.locator('.set-save');
  await reps.fill('');await reps.pressSequentially('8,5');await reps.blur();
  assert.equal(await reps.inputValue(),'8,5');
  for(const raw of ['8,5','8.5','1e1','0','101','']){
   if(raw!=='8,5')await reps.fill(raw);
   assert.equal(await reps.getAttribute('aria-invalid'),'true',raw);
   assert.ok(await saveAmount.isDisabled(),raw);
  }
  await reps.blur();await effortPage.waitForTimeout(1200);await checkSaved();
  await effortContext.setOffline(true);await effortPage.waitForFunction(()=>window.__sync.offline);
  await reps.fill('7');
  await waitForDraft(effortPage,async()=> (await window.__drafts('client',window.__sync.feed.active.id)).some(d=>d.setIndex===1&&d.fields.amount===7));
  await reps.fill('9000');await reps.blur();
  await waitForDraft(effortPage,async()=> (await window.__drafts('client',window.__sync.feed.active.id)).some(d=>d.setIndex===1&&d.reviewAmount&&d.fields.amount===null));
  assert.ok(await saveAmount.isDisabled());
  await effortContext.setOffline(false);await effortPage.reload();await ready();
  await nextRow.locator('.repetition-entry [role=alert]').filter({hasText:he?'מספר שלם':'whole number'}).waitFor();
  assert.equal(await reps.inputValue(),'');assert.ok(await saveAmount.isDisabled());await checkSaved();
  console.log('PASS: invalid amounts stayed out of sync and required re-entry after reload.',language);
  await reps.fill('1');
  await effortPage.waitForTimeout(1400);await checkSaved(true);
  assert.ok(await reps.evaluate(el=>el===document.activeElement));
  await waitForDraft(effortPage,async()=> (await window.__drafts('client',window.__sync.feed.active.id)).some(d=>d.setIndex===1&&d.fields.amount===1&&d.reviewAmount));
  await effortPage.reload();await ready();
  await nextRow.locator('.unsaved-note').filter({hasText:he?'בדקו את הכמות':'Check the recorded amount'}).waitFor();
  await reps.focus();await reps.blur();await effortPage.waitForTimeout(1200);
  assert.equal(await reps.inputValue(),'1');await checkSaved();
  await reps.fill('10');await reps.press('Enter');
  const settled=async(amount,weight)=>{
   await effortPage.waitForFunction(([n,kg])=>{const c=window.__sync,r=c.feed.active.items[0].results[1];return !c.busy&&r.amount===n&&r.weight===kg&&!r.done;},[amount,weight],{timeout:8000});
   assert.equal(await nextWeight.inputValue(),String(weight));
  };
  await settled(10,95);
  assert.equal(writes,priorWrites+1);
  await nextRow.locator('.repetition-entry input[type=range]').fill('8');
  await settled(8,97.5);
  assert.equal(writes,priorWrites+2);
  console.log('PASS: paused rep count recovered without increasing the automatic load.',language);
 }
 // A different equipment grid changes the estimate, never the saved weight without confirmation.
 {
  const before=writes;
  const options=firstRow.locator('.smart-set-options');
  await firstRow.locator('.set-edit').click();
  await options.locator('summary').click();
  await options.getByRole('combobox').last().click();
  await effortPage.getByRole('option',{name:'5',exact:true}).click();
  const guide=effortPage.locator('.dc-workout-action-snapshot');
  const reference=guide.locator('[data-workout-reference]');
  const review=guide.locator('[data-workout-load-review]');
  const status=nextRow.locator('[data-load-state]');
  assert.equal(await status.getAttribute('data-load-state'),'review');
  await review.waitFor({timeout:4000});
  assert.equal(await reference.count(),0);
  assert.equal(await nextWeight.inputValue(),'97.5');
  await effortPage.reload();await ready();
  assert.equal(await status.getAttribute('data-load-state'),'review');
  await review.waitFor({timeout:4000});
  assert.equal(await reference.count(),0);
  const apply=status.getByRole('button');
  assert.match(await apply.innerText(),/100 kg/);
  assert.equal(await nextWeight.inputValue(),'97.5');
  assert.equal(writes,before);
  await apply.click();
  await effortPage.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active.items[0].results[1].weight===100);
  assert.equal(await status.getAttribute('data-load-state'),'automatic');
  await reference.waitFor({timeout:4000});
  assert.match(await reference.innerText(),/100 kg/);
  assert.equal(await review.count(),0);
  const adjusted=(await f.training.feed(client.userId)).active.items[0].results[1];
  assert.deepEqual([adjusted.weight,adjusted.weightSource,adjusted.done,adjusted.actualRpe],[100,'automatic',false,null]);
  assert.equal(writes,before+1);
  console.log('PASS: new equipment estimate required confirmation and saved exactly once.',language);
  // A new tab has no equipment choice. The saved 5 kg grid must still
  // agree with the guide and field even though a continuous estimate differs.
  const fresh=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  fresh.on('pageerror',e=>errors.push(e.message));
  await fresh.goto(origin+'/?guide=1&lang='+language);
  const rows=fresh.locator('.set-line');
  const savedLabel=he?'משקל אוטומטי שנשמר לסט הבא':'Saved automatic load for next set';
  await fresh.locator('[data-workout-reference]').filter({hasText:'100 kg'}).waitFor({timeout:5000});
  assert.equal(await rows.nth(1).locator('.smart-set-fields input:not([type=range])').first().inputValue(),'100');
  const practical=rows.first().locator('[data-load-detail="practical"]:visible');
  await practical.filter({hasText:savedLabel}).waitFor({timeout:4000});
  assert.equal(await practical.locator('strong').innerText(),'100 kg ↔');
  // A disconnect must not turn a saved hold into an unrounded decrease.
  await fresh.context().setOffline(true);
  await fresh.waitForFunction(()=>window.__sync.offline);
  await practical.filter({hasText:he?'אחרון שנשמר':'Last saved automatic load'}).waitFor({timeout:4000});
  assert.equal(await practical.locator('strong').innerText(),'100 kg ↔');
  await rows.first().locator('.set-edit').click();
  assert.equal(await practical.locator('strong').innerText(),'100 kg ↔');
  await fresh.context().setOffline(false);
  await fresh.locator('[data-workout-reference]').filter({hasText:'100 kg'}).waitFor({timeout:5000});
  assert.ok((await practical.innerText()).includes(savedLabel));
  assert.equal(await practical.locator('strong').innerText(),'100 kg ↔');
  await fresh.close();
  assert.equal(writes,before+1);
  console.log('PASS: fresh tab kept the saved automatic weight in both views without writing.',language);
 }
 // Simulate the draft connection being terminated while the page is offline.
 // Keep the real IndexedDB and leave the page before any server autosave.
 const beforeDraft=writes;
 await effortContext.setOffline(true);
 await effortPage.waitForFunction(()=>window.__sync.offline);
 await effortPage.evaluate(()=>{
  window.draftDb.close();
  window.draftDb.dispatchEvent(new Event('close'));
 });
 // A number input can silently drop a comma and turn 82,5 kg into 825 kg.
 await nextWeight.fill('1,000');
 await nextWeight.press('Enter');
 assert.equal(await nextWeight.inputValue(),'1,000');
 assert.equal(await nextWeight.getAttribute('aria-invalid'),'true');
 assert.ok(await nextRow.locator('.set-save').isDisabled());
 assert.match(await nextRow.locator('.smart-set-fields [role=alert]').first().innerText(),/1000/);
 assert.equal(writes,beforeDraft);
 await nextWeight.fill('');
 await nextWeight.pressSequentially('82,5');
 await nextWeight.press('Enter');
 assert.equal(await nextWeight.inputValue(),'82.5');
 await nextWeight.fill('');
 await effortPage.keyboard.insertText('96,375');
 await nextWeight.press('Enter');
 assert.equal(await nextWeight.inputValue(),'96.375');
 await waitForDraft(effortPage,async()=>{
  const {ownerId,active}=window.__sync.feed;
  const records=await window.__drafts(ownerId,active.id);
  return records.some(d=>d.setIndex===1&&d.fields.weight===96.375&&!d.reviewWeight);
 },null,{timeout:5000});
 assert.equal(writes,beforeDraft);
 await effortPage.goto('about:blank');
 await effortContext.setOffline(false);
 await effortPage.goto(origin+'/?lang='+language);
 await ready();
 await effortPage.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active.items[0].results[1].weightSource==='manual',null,{timeout:8000});
 const recovered=(await f.training.feed(client.userId)).active.items[0].results[1];
 assert.deepEqual([recovered.weight,recovered.weightSource,recovered.actualRpe,recovered.done],[96.375,'manual',null,false]);
 assert.equal(writes,beforeDraft+1);
 console.log('PASS: offline manual draft survived a simulated IndexedDB close and reopened once without completing the set.',language);
 await offlineCorrection(6,96.375,'manual');
 // The first queued correction must not overwrite the second set the user actually did.
 // Only the second queued set should update the as-yet untouched third set.
 const beforePair=writes;
 await effortContext.setOffline(true);
 await effortPage.waitForFunction(()=>window.__sync.offline);
 await firstRow.locator('.completed-set-summary .set-edit').click();
 await firstFields.nth(3).fill('9');
 await firstRow.locator('.set-save').click();
 await effortPage.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
 await nextWeight.fill('100');
 await nextRow.locator('.smart-set-fields input:not([type=range])').nth(3).fill('6');
 // Reconnect after the queue insert but before the workout lock is released.
 await effortPage.evaluate(()=>{
  const request=navigator.locks.request.bind(navigator.locks);
  const hold=new Promise(resolve=>{window.releaseInsert=resolve;});
  window.addEventListener('online',()=>{window.backOnline=true;},{once:true});
  navigator.locks.request=(name,options,work)=>{
   if(!name.startsWith('dc-workout:'))return request(name,options,work);
   navigator.locks.request=request;
   return request(name,options,async lock=>{
    const result=await work(lock);
    window.inserted=true;
    await hold;
    return result;
   });
  };
 });
 await nextRow.locator('.set-save').click();
 await effortPage.waitForFunction(()=>window.inserted&&window.__sync.busy&&window.__sync.queuedSets.length===2);
 assert.equal(writes,beforePair);
 await effortContext.setOffline(false);
 await effortPage.waitForFunction(()=>window.backOnline);
 await effortPage.evaluate(()=>window.releaseInsert());
 await effortPage.waitForFunction(()=>!window.__sync.offline&&!window.__sync.busy&&!window.__sync.queuedSets.length,null,{timeout:8000});
 await effortPage.reload();await ready();
 const synced=(await f.training.feed(client.userId)).active;
 const [corrected,performed,upcoming]=synced.items[0].results;
 assert.equal(writes,beforePair+2);
 assert.equal(synced.completedSets,2);
 assert.deepEqual([corrected.actualRpe,performed.weight,performed.actualRpe,synced.items[0].targetRpe],[9,100,6,8]);
 assert.equal(upcoming.weight,105);
 assert.equal(upcoming.weightSource,'automatic');
 assert.equal(upcoming.done,false);assert.equal(upcoming.actualRpe,null);
 assert.equal(await effortPage.locator('.set-line').nth(2).locator('.smart-set-fields input:not([type=range])').first().inputValue(),'105');
 console.log('PASS: offline correction plus second set retained the performed weight and updated set three once.',language);
 // A live correction can see an older server value than a manual draft on this device.
 const manualTab=await effortContext.newPage();
 manualTab.on('pageerror',e=>errors.push(e.message));
 await manualTab.goto(origin+'/?lang='+language);
 await manualTab.waitForFunction(()=>window.__sync?.feed.active?.completedSets===2&&!window.__sync.busy);
 await manualTab.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await manualTab.waitForFunction(()=>window.__sync.offline);
 const beforeLive=writes;
 const manualWeight=manualTab.locator('.set-line').nth(2).locator('.smart-set-fields input:not([type=range])').first();
 await manualWeight.fill('103.125');await manualWeight.blur();
 await waitForDraft(manualTab,async()=>{
  const {ownerId,active}=window.__sync.feed;
  return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===2&&d.fields.weight===103.125&&!d.reviewWeight);
 },null,{timeout:5000});
 assert.equal(writes,beforeLive);
 // Reverting an effort edit in the stale tab must not discard the manual tab's revision.
 const thirdDraft=()=>effortPage.evaluate(async()=>{
  const {ownerId,active}=window.__sync.feed;
  return (await window.__drafts(ownerId,active.id)).find(d=>d.setIndex===2);
 });
 const protectedDraft=await thirdDraft();
 assert.equal(protectedDraft.fields.weight,103.125);
 const staleEffort=effortPage.locator('.set-line').nth(2).locator('.smart-set-fields input:not([type=range])').nth(3);
 await staleEffort.fill('9');await staleEffort.fill('');await staleEffort.blur();
 await effortPage.locator('[data-sync-notice]').filter({hasText:language==='he'?'רעננו ובדקו את הסט':'Reload and review the set'}).waitFor({timeout:4000});
 assert.deepEqual(await thirdDraft(),protectedDraft);
 assert.equal(writes,beforeLive);
 await nextRow.locator('.completed-set-summary .set-edit').click();
 await nextRow.locator('.smart-set-fields input:not([type=range])').nth(3).fill('9');
 await nextRow.locator('.set-save').click();
 await effortPage.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active.items[0].results[1].actualRpe===9);
 const live=(await f.training.feed(client.userId)).active.items[0];
 assert.equal(live.targetRpe,8);
 assert.equal(live.results[2].weight,105,'autofill changed the base of another tab’s manual draft');
 assert.equal(writes,beforeLive+1);
 await manualTab.close();
 await effortPage.reload();await ready();
 await effortPage.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active.items[0].results[2].weightSource==='manual',null,{timeout:8000});
 const restoredThird=(await f.training.feed(client.userId)).active.items[0].results[2];
 assert.deepEqual([restoredThird.weight,restoredThird.actualRpe,restoredThird.done],[103.125,null,false]);
 assert.equal(writes,beforeLive+2);
 console.log('PASS: online RPE correction protected the other tab’s offline 103.125 kg draft through reload.',language);
 await effortContext.close();
 console.log('PASS: offline RPE correction updated 105 to 97.5 and retained manual 96.375 after reload.',language);
 // A cancellation dialog can predate an offline edit in a different tab.
 {
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true});
  const [viewer,editor]=await Promise.all([tabs.newPage(),tabs.newPage()]);
  for(const tab of [viewer,editor]){
   tab.on('pageerror',e=>errors.push(e.message));
   await tab.goto(origin+'/?lang='+language);
   await tab.waitForFunction(()=>window.__sync?.feed.active?.completedSets===2&&!window.__sync.busy);
  }
  const beforeCancel=writes;
  const cancelButton=viewer.locator('.finish-card .danger-text');
  await cancelButton.click();
  const prompt=viewer.getByRole('alertdialog');
  await prompt.waitFor();
  await editor.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await editor.waitForFunction(()=>window.__sync.offline);
  const override=editor.locator('.set-line').nth(2).locator('.smart-set-fields input:not([type=range])').first();
  await override.fill('101.625');await override.blur();
  await waitForDraft(editor,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===2&&d.fields.weight===101.625&&!d.reviewWeight);
  },null,{timeout:5000});
  await prompt.locator('.button.danger').click();
  await viewer.waitForFunction(()=>!window.__sync.busy&&(!window.__sync.feed.active||window.__sync.finishDrafts.length),null,{timeout:5000});
  assert.equal(writes,beforeCancel,'stale cancellation sent a write over an offline draft');
  await prompt.getByRole('alert').filter({hasText:language==='he'?'עריכת סט':'set edit'}).waitFor({timeout:4000});
  let confirmation;
  viewer.once('dialog',async dialog=>{confirmation=dialog.message();await dialog.dismiss();});
  await prompt.locator('.button.danger').click();
  assert.match(confirmation,language==='he'?/למחוק את עריכות הסט/:/Discard the local set edits/);
  assert.equal(writes,beforeCancel);
  await editor.close();
  await prompt.locator('[data-review-set-edits]').click();
  await viewer.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active?.items[0].results[2].weight===101.625,null,{timeout:8000});
  assert.equal(writes,beforeCancel+1);
  const resumed=(await f.training.feed(client.userId)).active;
  assert.equal(resumed.completedSets,2);
  assert.equal(resumed.items[0].results[2].weightSource,'manual');
  assert.equal(resumed.items[0].results[2].weight,101.625);
  await cancelButton.click();
  await prompt.locator('.button.danger').click();
  await viewer.waitForFunction(()=>!window.__sync.busy&&!window.__sync.feed.active,null,{timeout:5000});
  assert.equal(writes,beforeCancel+2);
  assert.equal((await f.training.feed(client.userId)).active,null);
  await tabs.close();
  console.log('PASS: stale cancellation protected a 101.625 kg offline edit, resumed the workout and allowed a fresh cancellation.',language);
 }
 // Completing an untouched suggestion queues the set without a draft record.
 // A stale autosave must see the queue even when the draft cache was empty.
 {
  const active=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  const prepared=await f.training.patch(client.userId,{
   id:active.id,version:active.version,action:'set',exerciseId:'bench',occurrenceId:active.items[0].occurrenceId,
   setIndex:0,done:true,weight:60,amount:8,weightSource:'manual',targetRpe:8,actualRpe:6,autoNextLoad:true,step:5
  });
  assert.equal(prepared.items[0].results[1].weight,60);
  const tabs=await browser.newContext({viewport:{width:390,height:824},hasTouch:true});
  const [viewer,editor]=await Promise.all([tabs.newPage(),tabs.newPage()]);
  for(const tab of [viewer,editor]){
   tab.on('pageerror',e=>errors.push(e.message));
   await tab.goto(origin+'/?lang='+language);
   await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,active.id);
  }
  const before=writes;
  await editor.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await editor.waitForFunction(()=>window.__sync.offline);
  await editor.locator('.set-line').nth(1).locator('.set-save').tap();
  await editor.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
  const pending=await editor.evaluate(()=>window.__sync.queuedSets[0].revision);
  const row=viewer.locator('.set-line').nth(1),weight=row.locator('.smart-set-fields input:not([type=range])').first();
  await weight.fill('59.125');await weight.blur();
  await viewer.locator('[data-sync-notice]').filter({hasText:he?'סנכרנו לפני עריכה':'Sync before editing'}).waitFor({timeout:5000});
  assert.equal(await viewer.evaluate(()=>window.__sync.queuedSets[0].revision),pending);
  assert.equal(writes,before);
  await editor.close();
  await viewer.evaluate(()=>window.__sync.refresh());
  const discard=row.getByRole('button',{name:he?'ביטול השחזור וטעינת הערכים מהשרת':'Discard recovery and load server values',exact:true});
  await discard.waitFor({timeout:5000});
  assert.equal(await weight.inputValue(),'59.125');
  await viewer.waitForTimeout(1200);
  assert.equal(writes,before+1);
  await discard.tap();await discard.waitFor({state:'hidden'});
  await viewer.reload();
  await viewer.waitForFunction(()=>window.__sync?.feed.active?.completedSets===2&&!window.__sync.busy);
  assert.equal(await viewer.evaluate(()=>window.__sync.queuedSets.length),0);
  const synced=(await f.training.feed(client.userId)).active,result=synced.items[0].results[1];
  assert.deepEqual([result.weight,result.actualRpe,result.done],[60,null,true]);
  assert.equal(writes,before+1);
  await tabs.close();
  await f.training.patch(client.userId,{id:synced.id,version:synced.version,action:'cancel'});
  console.log('PASS: stale autosave preserved the queued 60 kg completion and kept 59.125 kg for manual review.',language);
 }
 // A stale tab still sees an untouched last set while another tab edits it.
 {
  let active=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  for(const setIndex of [0,1])active=await f.training.patch(client.userId,{
   id:active.id,version:active.version,action:'set',exerciseId:'bench',occurrenceId:active.items[0].occurrenceId,
   setIndex,done:true,weight:100,amount:8,weightSource:'manual',targetRpe:8,actualRpe:8
  });
  const tabs=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const [viewer,editor]=await Promise.all([tabs.newPage(),tabs.newPage()]);
  for(const tab of [viewer,editor]){
   tab.on('pageerror',e=>errors.push(e.message));
   await tab.goto(origin+'/?lang='+language);
   await tab.waitForFunction(()=>window.__sync?.feed.active?.completedSets===2&&!window.__sync.busy);
  }
  const beforeRemove=writes;
  await editor.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await editor.waitForFunction(()=>window.__sync.offline);
  const override=editor.locator('.set-line').nth(2).locator('.smart-set-fields input:not([type=range])').first();
  await override.fill('87.625');await override.blur();
  await waitForDraft(editor,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===2&&d.fields.weight===87.625&&!d.reviewWeight);
  },null,{timeout:5000});
  await editor.close();
  const remove=viewer.getByRole('button',{name:language==='he'?'הסרת הסט האחרון שטרם תועד':'Remove last untouched set'});
  await remove.click({timeout:5000});
  await viewer.waitForFunction(()=>!window.__sync.busy&&(window.__sync.feed.active.items[0].sets===2||document.querySelector('[data-review-exercise]')),null,{timeout:5000});
  assert.equal(writes,beforeRemove,'a stale tab removed the set holding the offline edit');
  const reviewEdit=viewer.locator('.session-flexibility [data-review-exercise]');
  assert.match(await reviewEdit.innerText(),language==='he'?/בדיקת העריכות/:/Review edits/);
  await reviewEdit.click();
  const restored=()=>viewer.waitForFunction(()=>!window.__sync?.busy&&window.__sync?.feed.active?.items[0].results[2]?.weight===87.625,null,{timeout:8000});
  await restored();await viewer.reload();await restored();
  assert.equal(writes,beforeRemove+1);
  const resumed=(await f.training.feed(client.userId)).active;
  assert.equal(resumed.completedSets,2);
  assert.equal(resumed.items[0].sets,3);
  assert.equal(resumed.items[0].results[2].weightSource,'manual');
  assert.equal(await remove.isDisabled(),true);
  await tabs.close();
  console.log('PASS: stale removal protected the offline third set and restored 87.625 kg exactly once.',language);
 }
 // A foreground refresh can replace the workout before a summary is submitted.
 for(const outcome of ['finish','cancel','signout']){
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  let active=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  active=await f.training.patch(client.userId,{id:active.id,version:active.version,action:'set',
   exerciseId:'bench',occurrenceId:active.items[0].occurrenceId,setIndex:0,done:true,weight:100,amount:8,weightSource:'manual',targetRpe:8,actualRpe:7});
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true});
  const viewer=await tabs.newPage();
  viewer.on('pageerror',e=>errors.push(e.message));
  await viewer.goto(origin+'/?lang='+language);
  await viewer.waitForFunction(()=>window.__sync?.feed.active?.completedSets===1&&!window.__sync.busy);
  const initial=writes;
  await viewer.locator('.finish-card .button.primary').click();
  const dialog=viewer.getByRole('dialog'),note=dialog.locator('textarea').first();
  const leaveBlocked=()=>viewer.evaluate(()=>!window.dispatchEvent(new Event('beforeunload',{cancelable:true})));
  if(outcome==='finish'){
   // The first character activates the leave guard. Subsequent edits
   // should not revisit the existing workout history in memory.
   await note.fill('x');
   await viewer.evaluate(()=>{
    const {feed}=window.__sync,original=Object.getOwnPropertyDescriptor(feed,'history');
    let reads=0;
    Object.defineProperty(feed,'history',{configurable:true,get(){reads++;return original.value;}});
    window.endHistoryProbe=()=>{Object.defineProperty(feed,'history',original);return reads;};
   });
   const text=language==='he'?'אבגדהוזחטיאבגדהוזחטי':'abcdefghijklmnopqrst';
   const start=Date.now();
   await note.pressSequentially(text);
   const count=await viewer.evaluate(()=>window.endHistoryProbe());
   console.log('Finish input, 20 characters',language,count,'history reads',Date.now()-start,'ms');
   assert.equal(await note.inputValue(),'x'+text);
   assert.equal(count,0,'typing repeatedly read unchanged history');
   // A real set change must still update the visible summary without
   // overwriting the unsent note or silently marking it as saved.
   active=await f.training.patch(client.userId,{id:active.id,version:active.version,action:'set',
    exerciseId:'bench',occurrenceId:active.items[0].occurrenceId,setIndex:1,done:true,weight:90,amount:8,weightSource:'manual',targetRpe:8,actualRpe:7});
   await viewer.evaluate(()=>window.__sync.refresh());
   await viewer.waitForFunction(()=>window.__sync.feed.active.completedSets===2&&!window.__sync.busy);
   assert.equal(await dialog.locator('.workout-finish-stats bdi').textContent(),'2 / '+active.plannedSets);
   assert.equal(await note.inputValue(),'x'+text);
   await dialog.locator('.install-close').click();
   const indicator=viewer.locator('[data-save-state]');
   assert.equal(await indicator.getAttribute('data-save-state'),'pending','the workout showed saved with an unsent summary');
   assert.match(await indicator.innerText(),language==='he'?/סיכום האימון טרם נשלח/:/Workout summary not sent/);
   await viewer.locator('.finish-card .button.primary').click();
   assert.equal(await note.inputValue(),'x'+text);
  }
  await note.fill('test draft only');
  const protectedNote=await leaveBlocked();
  await note.fill('');
  assert.equal(await leaveBlocked(),false);
  assert.equal(await viewer.locator('[data-save-state]').getAttribute('data-save-state'),'saved');
  if(outcome==='finish'){
   await dialog.locator('input[type=number][required]').fill('0');
   await dialog.locator('input[type=number]:not([required])').first().fill('7.5');
  }
  await note.fill('private draft '+outcome);
  if(outcome==='cancel')await dialog.locator('.install-close').click();
  if(outcome==='signout')denied=true;
  else{
   await f.training.patch(client.userId,{id:active.id,version:active.version,action:outcome,after:2,feedback:{effort:6,note:'other test note'}});
   await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  }
  await viewer.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await viewer.waitForFunction(id=>!window.__sync.busy&&window.__sync.feed.active?.id!==id,active.id);
  if(outcome==='signout'){
   assert.equal(await viewer.evaluate(()=>window.__sync.auth),'required');
   denied=false;
   await viewer.evaluate(()=>window.__sync.refresh());
  }else{
   const recovery=viewer.locator('[data-unsent-summary]');
   assert.match(await viewer.locator('body').innerText(),/private draft/,'foreground refresh erased the unsent summary');
   assert.equal(await recovery.getAttribute('data-unsent-summary'),outcome==='finish'?'completed':'unavailable');
   if(outcome==='finish')assert.deepEqual(await recovery.locator('bdi').allTextContents(),['0','7.5']);
   assert.equal(await leaveBlocked(),true);
   await recovery.locator('button').click();
  }
  assert.equal(protectedNote,true,'note-only draft must guard navigation');
  await viewer.locator('.finish-card').waitFor();
  assert.equal(await leaveBlocked(),false);
  assert.equal(await dialog.count(),0);
  assert.doesNotMatch(await viewer.locator('body').innerText(),/private draft/);
  assert.equal(writes,initial);
  const completed=(await f.training.feed(client.userId)).history.find(x=>x.id===active.id);
  assert.equal(completed?.finishFeedback?.note,outcome==='finish'?'other test note':undefined);
  await tabs.close();
  console.log('PASS: unsubmitted summary on foreground return.',outcome,language);
 }
 // A finish may return a previous summary or lose its response after commit.
 for(const lost of [false,true]){
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  let active=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  active=await f.training.patch(client.userId,{id:active.id,version:active.version,action:'set',
   exerciseId:'bench',occurrenceId:active.items[0].occurrenceId,setIndex:0,done:true,weight:100,amount:8,weightSource:'manual',targetRpe:8,actualRpe:7});
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true});
  const viewer=await tabs.newPage();
  viewer.on('pageerror',e=>errors.push(e.message));
  await viewer.goto(origin+'/?lang='+language);
  await viewer.waitForFunction(()=>window.__sync?.feed.active?.completedSets===1&&!window.__sync.busy);
  const beforeFinish=writes;
  await viewer.locator('.finish-card .button.primary').click();
  const summary=viewer.getByRole('dialog');
  await summary.locator('input[type=number][required]').fill('4');
  await summary.locator('input[type=number]:not([required])').first().fill('7.5');
  await summary.locator('textarea').first().fill('local test note');
  if(lost)await viewer.route('**/api/training',async route=>{
   if(route.request().method()!=='PATCH')return route.continue();
   const response=await route.fetch();
   assert.equal(response.status(),200);
   await route.abort('failed');
  });
  else await f.training.patch(client.userId,{id:active.id,version:active.version,action:'finish',after:1,feedback:{effort:6,note:'earlier test note'}});
  await summary.locator('button[type=submit]').click();
  if(lost){
   await viewer.waitForFunction(()=>window.__sync.offline&&!window.__sync.busy,null,{timeout:5000});
   assert.equal(await summary.locator('textarea').first().inputValue(),'local test note');
   assert.match(await viewer.locator('[data-save-state]').textContent(),language==='he'?/שמירת הסיכום לא אושרה/:/Summary not confirmed/);
   await summary.locator('[data-check-finish]').click({timeout:5000});
  }
  await viewer.waitForFunction(()=>!window.__sync.busy&&!window.__sync.feed.active,null,{timeout:5000});
  assert.equal(await viewer.locator('.workout-saved').count(),0,'a different summary was reported as saved');
  const review=viewer.locator('[data-finish-review]');
  await review.waitFor({timeout:5000});
  assert.equal(await review.getAttribute('data-finish-review'),lost?'confirmed':'different');
  assert.match(await review.innerText(),/local test note/);
  if(!lost)assert.match(await review.innerText(),/earlier test note/);
  await review.locator('[data-dismiss-finish]').click();
  const next=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  await viewer.evaluate(()=>window.__sync.refresh());
  await viewer.waitForFunction(id=>window.__sync.feed.active?.id===id&&!window.__sync.busy,next.id);
  await viewer.locator('.finish-card').waitFor();
  assert.equal(await viewer.getByRole('dialog').count(),0,'the next workout reopened the previous finish dialog');
  await viewer.reload();
  await viewer.waitForFunction(()=>window.__sync?.auth==='ready'&&!window.__sync.busy);
  const history=await viewer.evaluate(id=>window.__sync.feed.history.filter(s=>s.id===id),active.id);
  assert.equal(history.length,1);assert.equal(writes,beforeFinish+1);
  assert.deepEqual([history[0].after,history[0].finishFeedback.effort,history[0].finishFeedback.note],lost?[4,7.5,'local test note']:[1,6,'earlier test note']);
  await tabs.close();
  console.log('PASS: finish receipt verified without a second write.',lost?'lost':'different',language);
 }
 // A scale switch commits, but the reply contradicts the manual next load.
 // Keep the prior confirmation until an independent read resolves the change.
 {
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  let active=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  const set={id:active.id,action:'set',exerciseId:'bench',occurrenceId:active.items[0].occurrenceId,amount:8,weightSource:'manual',targetRpe:8};
  active=await f.training.patch(client.userId,{...set,version:active.version,setIndex:0,done:true,weight:100,actualRpe:6});
  active=await f.training.patch(client.userId,{...set,version:active.version,setIndex:1,done:false,weight:103.125,actualRpe:null});
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true});
  const viewer=await tabs.newPage();
  viewer.on('pageerror',e=>errors.push(e.message));
  await viewer.goto(origin+'/?lang='+language);
  await viewer.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,active.id);
  const settings=viewer.locator('.workout-exercise-settings').first();
  const selectScale=async name=>{
   if(!await settings.evaluate(d=>d.open))await settings.locator('summary').first().click();
   await settings.locator('button.service-select').filter({hasText:/RPE|RIR/}).click({timeout:5000});
   await viewer.getByRole('option',{name}).click({timeout:5000});
  };
  const initialWrites=writes;
  await viewer.route('**/api/training',async route=>{
   const response=await route.fetch();
   const body=await response.json();
   body.session.items[0].results[1].weight=105;
   await route.fulfill({response,json:body});
  },{times:1});
  await selectScale(/RIR/);
  await viewer.waitForFunction(()=>!window.__sync.busy&&window.__sync.notice?.includes('לא התקבל אישור'),null,{timeout:5000});
  assert.deepEqual(await viewer.evaluate(()=>window.__sync.feed.active.items),JSON.parse(JSON.stringify(active.items)));
  await viewer.reload();
  await viewer.waitForFunction(v=>window.__sync?.feed.active?.version===v&&!window.__sync.busy,active.version+1);
  assert.equal(await viewer.evaluate(()=>window.__sync.feed.active.items[0].effortScale),'rir');
  assert.equal(writes,initialWrites+1,'refresh must not resend the scale switch');
  await selectScale(/RPE/);
  await viewer.waitForFunction(()=>window.__sync.feed.active.items[0].effortScale==='rpe'&&!window.__sync.busy,null,{timeout:5000});
  const saved=await viewer.evaluate(()=>window.__sync.feed.active);
  assert.equal(saved.version,active.version+2);
  assert.deepEqual(saved.items[0].results,JSON.parse(JSON.stringify(active.items[0].results)));
  assert.equal(writes,initialWrites+2);
  console.log('PASS: effort scale switch preserves manual load and actual effort after a conflicting response.',language);
  // A set was added in the store. A contradictory reply must not convert
  // the existing manual choice to an automatic suggestion.
  await viewer.route('**/api/training',async route=>{
   const response=await route.fetch();
   const body=await response.json();
   body.session.items[0].results[1].weightSource='automatic';
   await route.fulfill({response,json:body});
  },{times:1});
  await viewer.getByRole('button',{name:language==='he'?'הוספת סט לאימון':'Add workout set',exact:true}).click({timeout:5000});
  await viewer.waitForFunction(()=>!window.__sync.busy&&window.__sync.notice?.includes('לא התקבל אישור'),null,{timeout:5000});
  assert.equal(writes,initialWrites+3);
  assert.deepEqual(await viewer.evaluate(()=>window.__sync.feed.active),saved);
  await viewer.reload();
  await viewer.waitForFunction(v=>window.__sync?.feed.active?.version===v&&!window.__sync.busy,saved.version+1);
  const added=await viewer.evaluate(()=>window.__sync.feed.active);
  assert.equal(added.plannedSets,saved.plannedSets+1);
  assert.deepEqual(added.items[0].results.slice(0,-1),saved.items[0].results);
  await viewer.getByRole('button',{name:language==='he'?'הסרת הסט האחרון שטרם תועד':'Remove last untouched set',exact:true}).click({timeout:5000});
  await viewer.waitForFunction(v=>window.__sync.feed.active.version===v&&!window.__sync.busy,added.version+1,{timeout:5000});
  const restored=await viewer.evaluate(()=>window.__sync.feed.active);
  assert.equal(restored.plannedSets,saved.plannedSets);
  assert.deepEqual(restored.items[0].results,saved.items[0].results);
  assert.equal(writes,initialWrites+4,'refresh must not resend the addition');
  await tabs.close();
  console.log('PASS: preserved the manual next load through a conflicting add-set reply, reload and removal.',language);
 }
 // A historical correction can commit before the connection drops. A retry
 // returns the latest workout, which may contain a newer edit to the same set.
 {
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  let past=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  past=await f.training.patch(client.userId,{id:past.id,version:past.version,action:'set',
   exerciseId:'bench',occurrenceId:past.items[0].occurrenceId,setIndex:0,done:true,weight:100,amount:8,weightSource:'manual',targetRpe:8,actualRpe:7});
  past=await f.training.patch(client.userId,{id:past.id,version:past.version,action:'finish',after:0});
  const ongoing=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true});
  const viewer=await tabs.newPage(),store=completedWorkoutCorrectionStore(f.db),requests=[];
  viewer.on('pageerror',e=>errors.push(e.message));
  await viewer.route('**/api/training/corrections',async route=>{
   const payload=route.request().postDataJSON();
   requests.push(payload);
   const saved=await store.correct(client.userId,payload);
   if(requests.length%2===1)return route.abort('failed');
   // Only the last synthetic response contradicts the refreshed version.
   if(requests.length===6)saved.items[0].results[0].weight=payload.weight;
   await route.fulfill({json:saved});
  });
  await viewer.goto(origin+'/?lang='+language+'&correct='+past.id);
  const editor=viewer.locator('.completed-workout-correction'),weight=editor.getByLabel(language==='he'?'משקל (kg)':'Weight (kg)',{exact:true});
  const save=editor.locator('button[type="submit"]');
  for(const overwritten of [true,false]){
   await editor.locator('button').first().click();
   assert.equal(await weight.inputValue(),overwritten?'100':'105');
   const count=editor.getByLabel(language==='he'?'חזרות':'Repetitions',{exact:true});
   await count.fill('');await count.pressSequentially('8,5');
   assert.equal(await count.inputValue(),'8,5');await save.click();
   await editor.getByRole('alert').waitFor();
   assert.equal(requests.length,overwritten?0:2);
   await count.fill('8');
   await weight.fill('');
   await weight.pressSequentially('102,375');
   const effort=editor.getByLabel('RPE',{exact:true});
   await effort.fill('8,');
   await save.click();
   await editor.getByRole('alert').waitFor();
   assert.equal(requests.length,overwritten?0:2);
   await effort.fill('8,5');
   await save.click();
   await editor.getByRole('alert').waitFor();
   const first=requests.at(-1);
   assert.equal(first.weight,102.375);
   assert.equal(first.actualRpe,8.5);
   if(overwritten)await store.correct(client.userId,{...first,version:first.version+1,requestId:randomUUID(),weight:105});
   await save.click();
   const reload=editor.getByRole('button',{name:language==='he'?'טעינה מחדש וביטול העריכה':'Reload and discard changes'});
   await editor.getByRole('status').or(reload).waitFor({timeout:5000});
   assert.deepEqual(requests.at(-1),first);
   assert.equal(await editor.getByRole('status').count(),overwritten?0:1,'a replaced correction must not be announced as saved');
   if(overwritten){
    assert.equal(await weight.inputValue(),'102,375');
    assert.equal(await save.isDisabled(),true);
    await reload.click();
    await editor.getByRole('status').waitFor();
   }
   const expected=overwritten?105:102.375;
   assert.equal(await viewer.evaluate(id=>window.__sync.feed.history.find(s=>s.id===id).items[0].results[0].weight,past.id),expected);
   assert.equal(f.sql.prepare('SELECT count(*) AS n FROM retrospective_workout_revisions WHERE session_id=?').get(past.id).n,overwritten?2:3);
  }
  assert.equal(requests.length,4);
  // A second device corrects the set before the lost request is retried.
  // Refresh while the editor is open, then simulate a response carrying
  // the old weight under the version that already confirmed 106 kg.
  await editor.locator('button').first().click();
  await weight.fill('104');
  await save.click();
  await editor.getByRole('alert').waitFor();
  const lostEdit=requests.at(-1);
  assert.equal(lostEdit.weight,104);
  const updated=await store.correct(client.userId,{...lostEdit,version:lostEdit.version+1,requestId:randomUUID(),weight:106});
  await viewer.evaluate(()=>window.__sync.refresh());
  const current=()=>viewer.evaluate(id=>window.__sync.feed.history.find(s=>s.id===id),past.id);
  assert.equal((await current()).items[0].results[0].weight,106);
  assert.equal(await weight.inputValue(),'104');
  await save.click();
  await editor.getByRole('button',{name:language==='he'?'טעינה מחדש וביטול העריכה':'Reload and discard changes'}).waitFor({timeout:5000});
  assert.equal(requests.length,6);
  assert.deepEqual(requests.at(-1),lostEdit);
  assert.equal((await current()).version,updated.version);
  assert.equal((await current()).items[0].results[0].weight,106);
  assert.equal(await weight.inputValue(),'104');
  assert.ok(await save.isDisabled());
  assert.equal(await editor.getByRole('status').count(),0);
  assert.equal(f.sql.prepare('SELECT count(*) AS n FROM retrospective_workout_revisions WHERE session_id=?').get(past.id).n,5);
  console.log('PASS: conflicting history retry preserved 106 kg and kept 104 kg in the editor without an extra revision.',language);
  assert.deepEqual((await f.training.feed(client.userId)).active,ongoing);
  await tabs.close();
  console.log('PASS: history correction retry distinguishes a superseded set from a confirmed edit without duplicate revisions.',language);
 }
 // A next-day pain report can commit before the response is lost. A stale
 // retry must recognize zero as recorded and protect a different device's edit.
 {
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  let past=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  past=await f.training.patch(client.userId,{id:past.id,version:past.version,action:'set',
   exerciseId:'bench',occurrenceId:past.items[0].occurrenceId,setIndex:0,done:true,weight:100,amount:8,weightSource:'manual',targetRpe:8,actualRpe:7});
  past=await f.training.patch(client.userId,{id:past.id,version:past.version,action:'finish',after:0});
  const end=Date.now()-2*86400000;
  f.sql.prepare('UPDATE training_sessions SET started_at=?,finished_at=? WHERE id=? AND owner_id=?')
   .run(new Date(end-1800000).toISOString(),new Date(end).toISOString(),past.id,client.userId);
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true}),viewer=await tabs.newPage();
  viewer.on('pageerror',e=>errors.push(e.message));
  await viewer.goto(origin+'/?lang='+language+'&checkin='+past.id);
  const form=viewer.locator('[data-workout-followup]'),save=form.locator('[data-followup-save]');
  const select=form.locator('[data-slot=select-trigger]');
  const choose=async score=>{
   await select.click();
   await viewer.getByRole('option',{name:String(score),exact:true}).click();
  };
  const submit=async()=>{
   const reply=viewer.waitForResponse(r=>r.url()===origin+'/api/training'&&r.request().method()==='PATCH');
   await save.click();
   assert.equal((await reply).status(),409);
   await viewer.waitForFunction(()=>!window.__sync.busy);
  };
  const before=committedWrites;
  await choose(0);
  await viewer.route('**/api/training',async route=>{
   assert.equal((await route.fetch()).status(),200);
   await route.abort('failed');
  },{times:1});
  await save.click();
  await form.getByRole('alert').waitFor();
  assert.equal(await select.textContent(),'0');
  await submit();
  assert.equal(committedWrites,before+1);
  assert.equal(await viewer.locator('[data-sync-notice]').textContent(),language==='he'?'הדיווח ליום שאחרי נשמר באימון.':'Next-day report saved to the workout.');
  assert.equal(await form.getByRole('alert').count(),0);
  assert.equal(await save.isDisabled(),true);
  await choose(8);
  const other=await f.training.patch(client.userId,{action:'followup',id:past.id,version:past.version+1,pain:3});
  await submit();
  assert.equal(await select.textContent(),'8','retain the unconfirmed score while reviewing a concurrent change');
  assert.equal(await save.isDisabled(),true);
  assert.match(await form.getByRole('alert').textContent(),/3\/10/);
  await form.locator('[data-followup-discard]').click();
  assert.equal(await select.textContent(),'3');
  await choose(7);
  const latest=await f.training.patch(client.userId,{action:'followup',id:past.id,version:other.version,pain:0});
  await viewer.evaluate(()=>window.__sync.refresh());
  await form.locator('[data-followup-discard]').waitFor();
  assert.equal(await select.textContent(),'7');
  assert.equal(await save.isDisabled(),true);
  await form.locator('[data-followup-discard]').click();
  assert.equal(await select.textContent(),'0');
  assert.equal(committedWrites,before+1);
  const history=(await f.training.feed(client.userId)).history.filter(s=>s.id===past.id);
  assert.deepEqual(history,[latest]);
  assert.deepEqual(latest.items,past.items);
  await tabs.close();
  console.log('PASS: next-day check-in confirmed zero after a lost response and retained conflicting drafts on retry and refresh.',language);
 }
 // Home must not switch an open draft to another due workout or drop the
 // final card before a competing score has been reviewed.
 {
  // Crossing midnight in Israel makes previous scenarios eligible too.
  // Give the home card its own history, including for the HTTP handlers.
  const previous=f;
  f=await freshFixture();
  await f.training.savePlan(client.userId,prescription);
  const due=async days=>{
   let past=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
   past=await f.training.patch(client.userId,{id:past.id,version:past.version,action:'set',
    exerciseId:'bench',occurrenceId:past.items[0].occurrenceId,setIndex:0,done:true,weight:100,amount:8,weightSource:'manual',targetRpe:8,actualRpe:7});
   past=await f.training.patch(client.userId,{id:past.id,version:past.version,action:'finish',after:0});
   const end=Date.now()-days*86400000;
   f.sql.prepare('UPDATE training_sessions SET started_at=?,finished_at=? WHERE id=? AND owner_id=?')
    .run(new Date(end-1800000).toISOString(),new Date(end).toISOString(),past.id,client.userId);
   return past;
  };
  const older=await due(3),newer=await due(2);
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true}),viewer=await tabs.newPage();
  viewer.on('pageerror',e=>errors.push(e.message));
  await viewer.goto(origin+'/?lang='+language+'&checkin=home');
  const card=viewer.locator('[data-home-followup]'),open=card.locator('button[aria-expanded]');
  const select=card.locator('[data-slot=select-trigger]'),save=card.locator('[data-followup-save]');
  const before=committedWrites;
  for(const [past,local,remote] of [[newer,8,0],[older,0,3]]){
   await open.waitFor();
   assert.equal(await card.getAttribute('data-home-followup'),past.id);
   assert.equal(await open.getAttribute('aria-expanded'),'false');
   await open.click();
   await select.waitFor();
   assert.equal(await card.locator('h3').count(),0,'home already labels the check-in');
   await select.click();
   await viewer.getByRole('option',{name:String(local),exact:true}).click();
   await f.training.patch(client.userId,{action:'followup',id:past.id,version:past.version,pain:remote});
   if(past===newer)await viewer.evaluate(()=>window.__sync.refresh());
   else await save.click();
   await viewer.waitForFunction(id=>!window.__sync.busy&&window.__sync.feed.history.find(s=>s.id===id)?.followup!=null,past.id);
   assert.equal(await card.count(),1,'the last conflicting home check-in disappeared');
   assert.equal(await card.getAttribute('data-home-followup'),past.id,'the home check-in moved to another workout');
   assert.equal(await select.textContent(),String(local));
   assert.ok((await card.getByRole('alert').textContent()).includes(remote+'/10'));
   assert.equal(await save.isDisabled(),true);
   await card.locator('[data-followup-discard]').click();
  }
  await card.waitFor({state:'detached'});
  assert.equal(committedWrites,before);
  const next=await due(1);
  await viewer.evaluate(()=>window.__sync.refresh());
  await open.click();
  await select.click();
  await viewer.getByRole('option',{name:'0',exact:true}).click();
  await save.click();
  await card.waitFor({state:'detached'});
  assert.equal(committedWrites,before+1);
  const {history}=await f.training.feed(client.userId);
  for(const [past,pain] of [[newer,0],[older,3],[next,0]]){
   const recorded=history.find(s=>s.id===past.id);
   assert.equal(recorded.followup.pain,pain);
   assert.equal(recorded.version,past.version+1);
  }
  await tabs.close();
  f=previous;
  console.log('PASS: home check-in retained competing scores on refresh and stale save, then advanced without carrying over the draft.',language);
 }
 await checkQueueFallback({browser,origin,language,training:f.training,owner:client.userId,program,prescription,writeCount:()=>writes});
 await checkWorkoutStorageRetry({browser,origin,language,training:f.training,owner:client.userId,program,prescription,writeCount:()=>writes});
 await checkSpokenEffort({browser,origin,language,training:f.training,owner:client.userId,program,prescription,writeCount:()=>writes});
 await checkSetReceipt({browser,origin,language,training:f.training,owner:client.userId,program,prescription,writeCount:()=>writes});
 await checkPartialReplay({browser,origin,language,training:f.training,owner:client.userId,program,prescription,writeCount:()=>writes});
 {
  // A plan edit can retain the previous load basis. Isolate the timed,
  // per-side conflict so later total-load workouts keep their own plan.
  const previous=f,items=program.items;
  f=await freshFixture();
  try{
   await checkQueueDiscard({browser,origin,language,training:f.training,owner:client.userId,program,prescription,writeCount:()=>writes});
  }finally{f=previous;program.items=items;}
 }
 // A mobile network switch can report online before the in-flight save
 // fails. Exercise both sides of the server commit without an offline event.
 for(const stage of ['before commit','after commit','stalled body']){
  const committed=stage!=='before commit';
  const previous=f,items=program.items;
  const tab=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  tab.on('pageerror',e=>errors.push(e.message));
  try{
   f=await freshFixture();
   program.items=[prescription];
   await f.training.savePlan(client.userId,prescription);
   const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
   await tab.goto(origin+'/?lang='+language);
   await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
   const before=writes,trace=[];
   tab.on('request',req=>{
    const path=new URL(req.url()).pathname;
    if(path==='/api/training/bootstrap'||path==='/api/training')trace.push(req.method());
   });
   if(stage==='stalled body')await tab.evaluate(()=>{
    // Let the real server commit and the browser receive headers, then
    // hold the parsed receipt past the simulated mobile deadline.
    const timeout=AbortSignal.timeout.bind(AbortSignal),deadline=new AbortController();
    AbortSignal.timeout=ms=>ms===15000?deadline.signal:timeout(ms);
    const read=Response.prototype.json;
    Response.prototype.json=async function(){
     const result=await read.call(this);
     if(new URL(this.url).pathname!=='/api/training')return result;
     Response.prototype.json=read;
     AbortSignal.timeout=timeout;
     window.dispatchEvent(new Event('online'));
     deadline.abort();
     return new Promise(resolve=>{window.releaseSetReceipt=()=>resolve(result);});
    };
   });
   else await tab.route('**/api/training',async route=>{
    if(committed)assert.equal((await route.fetch()).status(),200);
    await tab.evaluate(()=>{
     window.dispatchEvent(new Event('online'));
     window.dispatchEvent(new Event('online'));
    });
    await route.abort('internetdisconnected');
   },{times:1});
   await tab.evaluate(()=>{
    const c=window.__sync,item=c.feed.active.items[0];
    window.setSave=c.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:0,
     done:true,weight:96.375,amount:8,weightSource:'manual',targetRpe:8,actualRpe:6,autoNextLoad:false});
   });
   // Finish before the 30 second background retry could hide a missed event.
   await tab.waitForFunction(()=>{
    const c=window.__sync;
    return !c.offline&&!c.busy&&!c.queuedSets.length&&c.feed.active?.completedSets===1;
   },null,{timeout:8000});
   await tab.evaluate(async()=>{
    await window.setSave;
    window.releaseSetReceipt?.();
    await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
   });
   if(stage==='stalled body')assert.equal(await tab.evaluate(()=>typeof window.releaseSetReceipt),'function');
   assert.deepEqual(trace,committed?['PATCH','GET']:['PATCH','GET','PATCH']);
   assert.equal(writes,before+1);
   const saved=(await f.training.feed(client.userId)).active,row=saved.items[0].results[0];
   assert.deepEqual([saved.version,row.weight,row.weightSource,row.actualRpe],[workout.version+1,96.375,'manual',6]);
   assert.equal(await tab.evaluate(async()=> (await window.__cache.queuedWorkoutSets(window.__sync.feed.ownerId)).length),0);
   console.log('PASS: reconnect before a failed live save reconciled exactly once.',language,stage);
  }finally{await tab.close();f=previous;program.items=items;}
 }
 // The page is already offline before reconnect. Observe the failed PATCH
 // before checking the post-replay state, even if the queue size is unchanged.
 const reconnectWithLostReceipt=async(entry,remaining)=>{
  const failed=entry.waitForEvent('requestfailed',{predicate:req=>req.method()==='PATCH'&&new URL(req.url()).pathname==='/api/training',timeout:10000});
  await entry.context().setOffline(false);
  await failed;
  await entry.waitForFunction(()=>window.__sync.offline&&!window.__sync.busy,null,{timeout:10000});
  assert.equal(await entry.evaluate(()=>window.__sync.queuedSets.length),remaining);
  assert.equal(await entry.evaluate(()=>window.__sync.syncIssue),false);
  assert.equal(await entry.locator('.dc-workout-sync [role=alert]').count(),0);
 };
 // Continue training in a new exercise while two overrides from the first
 // are waiting on a partial replay. Drop the reply to the new first target.
 {
  const previous=f,items=program.items;
  const tab=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  tab.on('pageerror',e=>errors.push(e.message));
  try{
   f=await freshFixture();
   program.items=[{...prescription,targetRpe:null},{...defaultPrescription('goblet'),occurrenceId:'extra',sets:3,reps:8,weight:12,targetRpe:null}];
   for(const item of program.items)await f.training.savePlan(client.userId,item);
   const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
   const settled=()=>tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy&&!window.__sync.queuedSets.length,workout.id,{timeout:10000});
   await tab.goto(origin+'/?lang='+language);
   await settled();
   const before=writes;
   const offline=async()=>{
    await tab.context().setOffline(true);
    await tab.waitForFunction(()=>window.__sync.offline&&!window.__sync.busy);
   };
   const queue=async(exerciseId,setIndex,targetRpe,weight,actualRpe,painDuring,count)=>{
    await tab.evaluate(async payload=>{
     const c=window.__sync,item=c.feed.active.items.find(i=>i.exerciseId===payload.exerciseId);
     await c.patch({...payload,occurrenceId:item.occurrenceId,action:'set',done:true,weightSource:'manual',amount:8});
    },{exerciseId,setIndex,targetRpe,weight,actualRpe,painDuring});
    await tab.waitForFunction(n=>window.__sync.queuedSets.length===n&&!window.__sync.busy,count,{timeout:8000});
   };
   await offline();
   await queue('bench',0,8,100,6,null,1);
   await queue('bench',1,7.5,102,7,null,2);
   await queue('bench',2,9,97,8,null,3);
   await tab.route('**/api/training',async route=>{
    if(route.request().method()!=='PATCH')return route.continue();
    if(writes===before+1)return route.abort('failed');
    return route.continue();
   });
   await reconnectWithLostReceipt(tab,2);
   assert.equal(writes-before,1);
   await tab.unroute('**/api/training');
   await offline();
   await queue('goblet',0,8,35,7,null,3);
   await queue('goblet',1,7,36.125,8.5,3,4);
   await tab.route('**/api/training',async route=>{
    if(route.request().method()!=='PATCH'||writes!==before+3)return route.continue();
    const response=await route.fetch();
    assert.equal(response.status(),200);
    await route.abort('failed');
   });
   await reconnectWithLostReceipt(tab,2);
   assert.equal(writes-before,4);
   await tab.unroute('**/api/training');
   await tab.reload();await settled();
   await tab.reload();await settled();
   const saved=(await f.training.feed(client.userId)).active;
   assert.deepEqual([writes-before,saved.completedSets],[5,5]);
   assert.deepEqual(saved.items.find(i=>i.exerciseId==='bench').targetRpes,[8,7.5,9]);
   const second=saved.items.find(i=>i.exerciseId==='goblet'),manual=second.results[1];
   assert.deepEqual(second.targetRpes,[8,7,8]);
   assert.deepEqual([manual.weight,manual.weightSource,manual.actualRpe,manual.painDuring],[36.125,'manual',8.5,3]);
   console.log('PASS: new exercise during interrupted replay retained manual load, effort and pain with five writes.',language);
  }finally{await tab.close();f=previous;program.items=items;}
 }
 // Each tab starts with no target. Interrupt sync after the first commit
 // so only durable evidence can explain the new shared target on reload.
 {
  const previous=f,items=program.items;
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true});
  try{
   f=await freshFixture();
   program.items=[{...prescription,targetRpe:null}];
   await f.training.savePlan(client.userId,program.items[0]);
   const active=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
   const first=await tabs.newPage(),second=await tabs.newPage();
   for(const tab of [first,second]){
    tab.on('pageerror',e=>errors.push(e.message));
    await tab.goto(origin+'/?lang='+language);
    await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,active.id);
   }
   const before=writes;
   await tabs.setOffline(true);
   const report={action:'set',exerciseId:'bench',occurrenceId:active.items[0].occurrenceId,done:true,amount:8,
    actualRpe:6,weightSource:'manual',autoNextLoad:true,step:2.5};
   for(const [tab,setIndex,weight,targetRpe] of [[first,0,100,8],[second,1,96.375,7.5]]){
    await tab.waitForFunction(()=>window.__sync.offline&&!window.__sync.busy);
    assert.equal(await tab.evaluate(()=>window.__sync.queuedSets.length),0);
    await tab.evaluate(edit=>window.__sync.patch(edit),{...report,setIndex,weight,targetRpe});
    await tab.waitForFunction(n=>!window.__sync.busy&&window.__sync.queuedSets.length===n,setIndex+1,{timeout:5000});
   }
   await first.close();
   assert.equal(writes,before);
   await second.route('**/api/training',async route=>{
    const response=await route.fetch();
    assert.equal(response.status(),200);
    await route.abort('failed');
   },{times:1});
   await reconnectWithLostReceipt(second,2);
   assert.equal(writes,before+1);
   await second.reload();
   await second.waitForFunction(()=>window.__sync?.feed.active?.completedSets===2&&!window.__sync.busy&&!window.__sync.queuedSets.length,null,{timeout:10000});
   const saved=(await f.training.feed(client.userId)).active,item=saved.items[0];
   assert.deepEqual([writes-before,saved.version,saved.completedSets],[2,active.version+2,2]);
   assert.deepEqual(item.targetRpes,[8,7.5,8]);
   assert.deepEqual([item.results[1].weight,item.results[1].weightSource,item.results[1].actualRpe,item.results[2].weight],
    [96.375,'manual',6,100]);
   assert.equal(await second.evaluate(async()=> (await window.__cache.queuedWorkoutSets(window.__sync.feed.ownerId)).length),0);
   console.log('PASS: independent offline tabs recovered distinct RPE targets after a lost reply with exactly two writes.',language);
  }finally{await tabs.close();f=previous;program.items=items;}
 }
 // Swap another movement to the same exercise as a recorded bench press.
 // A broken reply must not silently change the original manual load.
 {
  const previous=f,items=program.items;
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true});
  try{
   f=await freshFixture();
   program.items=[prescription,{...defaultPrescription('goblet'),occurrenceId:'extra',sets:2,reps:8,weight:12,targetRpe:8}];
   for(const item of program.items)await f.training.savePlan(client.userId,item);
   let active=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
   const set={id:active.id,action:'set',exerciseId:'bench',occurrenceId:prescription.occurrenceId,amount:8,weightSource:'manual',targetRpe:8};
   active=await f.training.patch(client.userId,{...set,version:active.version,setIndex:0,done:true,weight:100,actualRpe:6});
   active=await f.training.patch(client.userId,{...set,version:active.version,setIndex:1,done:false,weight:103.125,actualRpe:null});
   const viewer=await tabs.newPage();
   viewer.on('pageerror',e=>errors.push(e.message));
   await viewer.goto(origin+'/?lang='+language);
   await viewer.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,active.id);
   const before=writes;
   await viewer.route('**/api/training',async route=>{
    const response=await route.fetch();
    const body=await response.json();
    body.session.items.find(i=>i.occurrenceId===prescription.occurrenceId).results[1].weightSource='automatic';
    await route.fulfill({response,json:body});
   },{times:1});
   const swap={action:'swap',exerciseId:'goblet',occurrenceId:'extra',replacementId:'bench',confirmed:true,reason:'preference'};
   assert.equal(await viewer.evaluate(edit=>window.__sync.patch(edit),swap),null);
   await viewer.waitForFunction(()=>!window.__sync.busy&&window.__sync.notice?.includes('לא התקבל אישור'),null,{timeout:5000});
   assert.deepEqual(await viewer.evaluate(()=>window.__sync.feed.active.items),JSON.parse(JSON.stringify(active.items)));
   await viewer.reload();
   await viewer.waitForFunction(v=>window.__sync?.feed.active?.version===v&&!window.__sync.busy,active.version+1);
   const restored=await viewer.evaluate(()=>window.__sync.feed.active);
   assert.equal(writes,before+1);
   assert.equal(restored.items.filter(i=>i.exerciseId==='bench').length,2);
   const extra=restored.items.find(i=>i.occurrenceId==='extra');
   assert.ok(extra.results.every(row=>row.weight===null&&!row.done));
   assert.equal(extra.targetRpe,8);
   const reverted=await viewer.evaluate(edit=>window.__sync.patch(edit),{...swap,exerciseId:'bench',replacementId:'goblet'});
   assert.equal(reverted.items.find(i=>i.occurrenceId==='extra').exerciseId,'goblet');
   const original=session=>session.items.find(i=>i.occurrenceId===prescription.occurrenceId).results;
   for(const session of [restored,reverted])assert.deepEqual(original(session),JSON.parse(JSON.stringify(original(active))));
   assert.equal(writes,before+2);
   console.log('PASS: exercise swap and reload preserved manual load and actual effort on the original occurrence.',language);
  }finally{await tabs.close();f=previous;program.items=items;}
 }
 // A cardio save can commit while its response loses a manual strength
 // load. A fresh read must recover both reports without replaying the save.
 {
  const previous=f,items=program.items;
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true});
  try{
   f=await freshFixture();
   const walk={...defaultPrescription('cardio:walking'),occurrenceId:'walk'};
   program.items=[prescription,walk];
   for(const item of program.items)await f.training.savePlan(client.userId,item);
   let active=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
   const save=async edit=>{active=await f.training.patch(client.userId,{id:active.id,version:active.version,...edit});};
   const set={action:'set',exerciseId:'bench',occurrenceId:prescription.occurrenceId,amount:8,weightSource:'manual',targetRpe:8};
   await save({...set,setIndex:0,done:true,weight:100,actualRpe:6});
   await save({...set,setIndex:1,done:false,weight:103.125,actualRpe:null});
   const cardio=command=>({action:'cardio',command,actionId:randomUUID(),exerciseId:walk.exerciseId,occurrenceId:walk.occurrenceId});
   await save(cardio('start'));
   await save(cardio('pause'));
   const viewer=await tabs.newPage();
   viewer.on('pageerror',e=>errors.push(e.message));
   await viewer.goto(origin+'/?lang='+language);
   await viewer.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,active.id);
   const before=writes;
   await viewer.route('**/api/training',async route=>{
    const response=await route.fetch();
    const body=await response.json();
    body.session.items.find(i=>i.exerciseId==='bench').results[1].weightSource='automatic';
    await route.fulfill({response,json:body});
   },{times:1});
   const finish={...cardio('finish'),metrics:{durationSeconds:600,rpe:6.5}};
   assert.equal(await viewer.evaluate(edit=>window.__sync.patch(edit),finish),null);
   await viewer.waitForFunction(()=>!window.__sync.busy&&window.__sync.notice?.includes('לא התקבל אישור'),null,{timeout:5000});
   assert.deepEqual(await viewer.evaluate(()=>window.__sync.feed.active.items),JSON.parse(JSON.stringify(active.items)));
   await viewer.reload();
   await viewer.waitForFunction(v=>window.__sync?.feed.active?.version===v&&!window.__sync.busy,active.version+1);
   const restored=await viewer.evaluate(()=>window.__sync.feed.active);
   const report=restored.items.find(i=>i.occurrenceId==='walk').cardioResult;
   assert.equal(report.status,'completed');
   assert.equal(report.metrics.rpe,6.5);
   assert.equal(report.actionIds.filter(id=>id===finish.actionId).length,1);
   assert.equal(writes,before+1);
   const corrected=await viewer.evaluate(edit=>window.__sync.patch(edit),{...cardio('edit-results'),metrics:{durationSeconds:600,rpe:7}});
   assert.equal(corrected.items.find(i=>i.occurrenceId==='walk').cardioResult.metrics.rpe,7);
   const strength=corrected.items.find(i=>i.exerciseId==='bench');
   assert.deepEqual([strength.results[0].actualRpe,strength.results[1].weight,strength.results[1].weightSource],[6,103.125,'manual']);
   assert.equal(writes,before+2);
   console.log('PASS: mixed workout recovered cardio once and retained manual strength load through a results edit.',language);
  }finally{await tabs.close();f=previous;program.items=items;}
 }
 // A broken optional readiness read must leave the start dialog intact.
 // Server-confirmed account changes still require a reload.
 {
  const previous=f,items=program.items;
  const tab=await browser.newPage({viewport:{width:320,height:740},hasTouch:true});
  tab.on('pageerror',e=>errors.push(e.message));
  tab.setDefaultTimeout(8000);
  try{
   f=await freshFixture();
   program.items=[prescription];
   await f.training.savePlan(client.userId,prescription);
   const scope={viewerId:client.userId,ownerId:client.userId,self:true,today:'2027-01-02'};
   const report={kind:'readiness',day:scope.today,id:'synthetic-report',version:1,data:{sleep:7.5,energy:6,stress:3,note:''}};
   const valid={...scope,records:[report]};
   const before=writes,methods=[];
   let reply=scope;
   await tab.route('**/api/activity*',route=>route.fulfill({status:503,json:{error:'synthetic only'}}));
   await tab.route('**/api/wellness',route=>{
    methods.push(route.request().method());
    return route.fulfill({json:reply});
   });
   const open=async()=>{
    await tab.goto(origin+'/?lang='+language+'&dashboard');
    await tab.locator('.training-dashboard .workspace-heading button.primary').click();
   };
   await open();
   const dialog=tab.getByRole('dialog'),retry=dialog.locator('[data-readiness-retry] button');
   const start=dialog.locator('button.primary.wide'),pain=dialog.locator('.score-input [role=slider]');
   assert.equal(await retry.innerText(),language==='en'?'Reload report':'טעינת הדיווח מחדש');
   assert.equal(await start.isEnabled(),true);
   await pain.press('End');
   await expect.poll(()=>pain.getAttribute('aria-valuenow')).toBe('10');
   reply={...scope,records:[{...report,data:null}]};
   await retry.click();
   await expect.poll(()=>methods.length).toBe(2);
   await retry.waitFor();
   assert.equal(await dialog.locator('[data-readiness-saved]').count(),0);
   reply=valid;
   await retry.click();
   const saved=dialog.locator('[data-readiness-saved]');
   assert.equal(await saved.innerText(),language==='en'?'Saved today · 7.5 h sleep · Energy 6/10 · Stress 3/10':'נשמר היום · 7.5 שעות שינה · אנרגיה 6/10 · עומס מורגש 3/10');
   assert.equal(await pain.getAttribute('aria-valuenow'),'10');
   for(reply of [{},{...valid,ownerId:'another-synthetic-owner'}]){
    await open();
    await dialog.locator('[data-wellness-account-changed]').waitFor();
    await expect.poll(()=>start.isDisabled()).toBe(true);
    assert.equal(await saved.count(),0);
    assert.equal(await retry.count(),0);
   }
   assert.deepEqual(methods,Array(5).fill('GET'));
   assert.equal(writes,before);
   console.log('PASS: start dialog retained pain during readiness retries and blocked unverified accounts',language);
   // The server might have committed before the response was lost. A
   // successful but stale response must not dismiss the edited report.
   for(const outcome of ['lost','stale','denied']){
    const calls=[];
    let current=valid;
    const intercept=route=>{
     const request=route.request();
     calls.push(request.method());
     if(request.method()==='GET')return route.fulfill({json:current});
     const body=request.postDataJSON();
     if(outcome==='lost'){
      current={...valid,records:[{...report,version:2,data:body.data}]};
      return route.abort('internetdisconnected');
     }
     if(outcome==='denied')current={...valid,ownerId:'another-synthetic-owner'};
     return route.fulfill({json:valid});
    };
    await tab.route('**/api/wellness',intercept);
    await open();
    await dialog.locator('[data-readiness-saved] + button').click();
    const editor=dialog.locator('form.care-form').filter({has:tab.locator('input[type=number]')});
    const energy=editor.locator('input[type=number]').nth(1);
    await energy.fill('9');
    await editor.locator('button[type=submit]').click();
    if(outcome==='lost'){
     await saved.waitFor();
     assert.ok((await saved.innerText()).includes(language==='en'?'Energy 9/10':'אנרגיה 9/10'));
     assert.equal(await editor.count(),0);
     await expect.poll(()=>start.isEnabled()).toBe(true);
    }else if(outcome==='stale'){
     const alert=await editor.getByRole('alert').innerText();
     assert.ok(alert.includes(language==='en'?'couldn’t confirm':'לא ניתן לאשר'));
     assert.equal(await energy.inputValue(),'9');
     assert.equal(await start.isDisabled(),true);
    }else{
     await dialog.locator('[data-wellness-account-changed]').waitFor();
     assert.equal(await editor.count(),0);
     await expect.poll(()=>start.isDisabled()).toBe(true);
    }
    assert.deepEqual(calls,['GET','POST','GET']);
    assert.equal(writes,before);
    await tab.unroute('**/api/wellness',intercept);
    console.log('PASS: pre-workout readiness save checked once',outcome,language);
   }
  }finally{await tab.close();f=previous;program.items=items;}
 }
 // Count real sets and cardio activities consistently on both sides of a save.
 for(const mixed of [false,true]){
  const previous=f,items=program.items;
  const tab=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  tab.on('pageerror',e=>errors.push(e.message));
  try{
   f=await freshFixture();
   const walk={...defaultPrescription('cardio:walking'),occurrenceId:'walk'};
   program.items=mixed?[prescription,walk]:[walk];
   for(const item of program.items)await f.training.savePlan(client.userId,item);
   const dashboard=origin+'/?lang='+language+'&dashboard';
   // StartDialog loads the optional readiness panel. The default empty
   // JSON response lacks its required records array and account scope.
   await tab.route('**/api/wellness',route=>route.fulfill({json:{
    viewerId:client.userId,ownerId:client.userId,self:true,today:'2027-01-02',records:[],
    canNutrition:false,canPlan:false,canReturn:false,summary:null,nutritionShared:false,
   }}));
   await tab.route('**/api/activity*',route=>route.fulfill({status:503,json:{error:'synthetic only'}}));
   await tab.goto(dashboard);
   await tab.locator('.training-dashboard .workspace-heading button.primary').click({timeout:8000});
   const plan=tab.locator('[data-cardio-plan]');
   assert.equal(await plan.innerText({timeout:8000}),language==='he'?(mixed?'3 סטים · פעילות אירובית אחת':'פעילות אירובית אחת'):(mixed?'3 sets · 1 cardio activity':'1 cardio activity'));
   await tab.goto('about:blank');
   let active=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
   const save=async edit=>{active=await f.training.patch(client.userId,{id:active.id,version:active.version,...edit});};
   if(mixed)for(let setIndex=0;setIndex<3;setIndex++)await save({action:'set',exerciseId:'bench',occurrenceId:prescription.occurrenceId,setIndex,amount:8,weight:100,weightSource:'manual',targetRpe:8,actualRpe:6,done:true});
   const cardio=command=>({action:'cardio',command,actionId:randomUUID(),exerciseId:walk.exerciseId,occurrenceId:walk.occurrenceId});
   await save(cardio('start'));
   if(mixed)await save(cardio('pause'));else await save({...cardio('finish'),metrics:{durationSeconds:600,rpe:6.5}});
   assert.equal(active.plannedSets,mixed?3:0);
   const label=(language==='he'?'פעילויות אירובי שהושלמו':'Cardio completed')+' · '+(mixed?'0/1':'1/1');
   await tab.goto(dashboard);
   assert.ok((await tab.locator('.resume-banner p').innerText({timeout:8000})).includes(label));
   await tab.goto(origin+'/?lang='+language);
   await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,active.id);
   assert.ok((await tab.locator('.workout-summary').innerText({timeout:8000})).includes(label));
   await tab.locator('#workout-finish-card .primary').click({timeout:8000});
   const summary=tab.getByRole('dialog').locator('.finish-summary');
   assert.ok((await summary.locator('[data-cardio-progress]').innerText({timeout:5000})).includes(label));
   assert.equal(await summary.locator('[data-incomplete-cardio]').count(),Number(mixed));
   assert.equal(await summary.locator('.workout-finish-stats bdi').count(),Number(mixed));
   assert.equal(await summary.locator('.finish-set-details').count(),Number(mixed));
   await tab.goto('about:blank');
   await save({action:'finish',after:0});
   await tab.goto(dashboard);
   await tab.waitForFunction(id=>window.__sync?.feed.history[0]?.id===id,active.id);
   if(mixed)assert.ok((await tab.locator('.dashboard-last').innerText({timeout:8000})).includes(label));
   else assert.equal((await tab.locator('.last-session-number').textContent({timeout:8000})).trim(),language==='he'?'1פעילויות אירובי שהושלמו':'1Cardio activities completed');
   console.log('PASS: cardio counts from plan through resume, finish and dashboard',mixed?'mixed':'cardio only',language);
  }catch(error){
   console.error('Synthetic cardio screen',language,mixed,errors,await tab.locator('body').innerText({timeout:2000}).catch(()=>''));throw error;
  }finally{await tab.close();f=previous;program.items=items;}
 }
 // A stale tab can advance the workout revision before a queued RPE
 // correction, even when it only edits a different exercise.
 for(const change of ['reorder','autosave']){
  const previous=f,items=program.items;
  const tabs=await browser.newContext({viewport:{width:320,height:680},hasTouch:true});
  try{
   f=await freshFixture();
   program.items=[prescription,{...defaultPrescription('goblet'),occurrenceId:'extra',sets:2,reps:8,weight:12,targetRpe:8}];
   for(const item of program.items)await f.training.savePlan(client.userId,item);
   const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
   const first={action:'set',exerciseId:'bench',occurrenceId:prescription.occurrenceId,setIndex:0,done:true,
    amount:8,weight:100,weightSource:'manual',targetRpe:8,actualRpe:6,autoNextLoad:true,step:0};
   const active=await f.training.patch(client.userId,{...first,id:workout.id,version:workout.version});
   assert.equal(active.items[0].results[1].weight,105);
   const editor=await tabs.newPage(),viewer=await tabs.newPage();
   for(const tab of [editor,viewer]){
    tab.on('pageerror',e=>errors.push(e.message));
    await tab.goto(origin+'/?lang='+language);
    await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,active.id);
   }
   const before=writes;
   await editor.evaluate(()=>window.dispatchEvent(new Event('offline')));
   await editor.waitForFunction(()=>window.__sync.offline);
   await editor.evaluate(edit=>window.__sync.patch(edit),{...first,actualRpe:9});
   await editor.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
   await editor.close();
   assert.equal(await viewer.evaluate(()=>window.__sync.queuedSets.length),0);
   if(change==='autosave'){
    const other=viewer.locator('.session-exercise').nth(1);
    const toggle=other.locator('.exercise-disclosure-toggle');
    if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
    const weight=other.locator('.set-line .smart-set-fields input:not([type=range])').first();
    await weight.fill('32.625');await weight.blur();
    await viewer.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy,null,{timeout:8000});
    assert.equal(writes,before);
    await viewer.evaluate(()=>window.__sync.refresh());
    await viewer.waitForFunction(()=>!window.__sync.busy&&!window.__sync.queuedSets.length&&
     window.__sync.feed.active.items[1].results[0].weight===32.625,null,{timeout:10000});
    await viewer.reload();
    await viewer.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,active.id);
    const saved=await viewer.evaluate(()=>window.__sync.feed.active);
    const [source,next]=saved.items[0].results,edited=saved.items[1].results[0];
    assert.deepEqual([writes-before,saved.version,saved.completedSets,source.actualRpe,next.weight,next.weightSource,
     edited.weight,edited.weightSource,edited.done],[2,active.version+2,1,9,97.5,'automatic',32.625,'manual',false]);
    console.log('PASS: stale autosave resumed after offline RPE correction and preserved both loads after reload.',language);
    continue;
   }
   const move=viewer.getByRole('button',{name:language==='he'?'דחיית התרגיל':'Move later',exact:true}).first();
   await move.click({timeout:5000});
   const review=viewer.locator('.session-flexibility [data-review-exercise]');
   await review.waitFor({timeout:5000});
   assert.equal(writes,before);
   await review.click();
   await viewer.waitForFunction(()=>!window.__sync.busy&&!window.__sync.queuedSets.length&&
    window.__sync.feed.active.items[0].results[0].actualRpe===9,null,{timeout:8000});
   assert.equal(await viewer.evaluate(()=>window.__sync.feed.active.items[0].results[1].weight),97.5);
   assert.equal(writes,before+1);
   await move.click({timeout:5000});
   await viewer.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active.items[1].exerciseId==='bench',null,{timeout:5000});
   await viewer.reload();
   await viewer.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,active.id);
   const saved=await viewer.evaluate(()=>window.__sync.feed.active);
   const [source,next]=saved.items[1].results;
   assert.deepEqual([writes-before,saved.version,saved.completedSets,source.actualRpe,next.weight,next.weightSource],
    [2,active.version+2,1,9,97.5,'automatic']);
   console.log('PASS: stale reorder waited for the offline RPE correction and preserved 97.5 kg after reload.',language);
  }finally{await tabs.close();f=previous;program.items=items;}
 }
 // Lose the second response with one or both exercises still pending.
 for(const total of [3,4]){
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  program.items=[prescription,{...defaultPrescription('goblet'),occurrenceId:'extra',sets:3,reps:8,weight:12,targetRpe:8}];
  for(const item of program.items)await f.training.savePlan(client.userId,item);
  const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  const settled=()=>page.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy&&!window.__sync.queuedSets.length,workout.id);
  await page.goto(origin+'/?lang='+language);
  await settled();
  const before=writes;
  await context.setOffline(true);
  await page.waitForFunction(()=>window.__sync.offline);
  let count=0;
  for(const [position,index,weight,effort] of [[0,0,100,8],[1,0,20,9],[0,1,100,6],[1,1,100,9]].slice(0,total)){
   const toggle=page.locator('.session-exercise .exercise-disclosure-toggle').nth(position);
   if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
   const row=page.locator('.set-line').nth(position*3+index),inputs=row.locator('.smart-set-fields input:not([type=range])');
   await inputs.first().fill(String(weight));
   await inputs.nth(3).fill(String(effort));
   await row.locator('.set-save').click();
   await page.waitForFunction(n=>window.__sync.queuedSets.length===n&&!window.__sync.busy,++count);
  }
  const next=page.locator('.set-line').nth(2);
  assert.equal(await next.locator('[data-local-estimate] bdi').innerText(),'105 kg');
  const other=page.locator('.set-line').nth(5);
  if(total===4)assert.equal(await other.locator('[data-local-estimate] bdi').innerText(),'97.5 kg');
  assert.equal(writes,before);
  await page.route('**/api/training',async route=>{
   if(route.request().method()!=='PATCH'||writes!==before+1)return route.continue();
   const response=await route.fetch();
   assert.equal(response.status(),200);
   await route.abort('failed');
  });
  await reconnectWithLostReceipt(page,total-1);
  assert.equal(writes,before+2);
  await page.reload();await settled();
  await page.reload();await settled();
  const saved=(await f.training.feed(client.userId)).active;
  const [opening,second,following]=saved.items[0].results;
  assert.deepEqual([writes-before,saved.completedSets,opening.actualRpe,second.actualRpe,following.weight,following.weightSource,following.done,following.actualRpe],
   [total,total,8,6,105,'automatic',false,null]);
  assert.equal(await next.locator('.smart-set-fields input').first().inputValue(),'105');
  if(total===4){
   const third=saved.items[1].results[2];
   assert.deepEqual([third.weight,third.weightSource,third.done,third.actualRpe],[97.5,'automatic',false,null]);
   assert.equal(await other.locator('.smart-set-fields input').first().inputValue(),'97.5');
  }
  await context.close();
  await f.training.removePlan(client.userId,program.items[1]);
  console.log('PASS: alternating offline sets retained previewed loads after a lost response and two reloads.',total,language);
 }
 // An unrelated weight draft must survive without freezing a corrected automatic load.
 for(const later of [false,true]){
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  program.items=[prescription,{...defaultPrescription('goblet'),occurrenceId:'extra',sets:3,reps:8,weight:12,targetRpe:8}];
  for(const item of program.items)await f.training.savePlan(client.userId,item);
  const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/?guide=1&lang='+language);
  await page.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
  const rows=page.locator('.set-line'),first=rows.first(),next=rows.nth(1);
  const fields=row=>row.locator('.smart-set-fields input:not([type=range])');
  await fields(first).first().fill('100');await fields(first).nth(3).fill('6');
  await first.locator('.set-save').tap();
  await first.locator('.set-edit:enabled').waitFor();
  assert.equal(await fields(next).first().inputValue(),'105');
  const before=writes;
  await context.setOffline(true);await page.waitForFunction(()=>window.__sync.offline);
  const position=later?0:1,index=later?2:0,manualKg=later?91.125:21.125;
  const draftRow=rows.nth(later?2:3);
  const toggle=later?draftRow.locator('.dc-upcoming-set button'):page.locator('.session-exercise .exercise-disclosure-toggle').nth(1);
  if(later?await toggle.isVisible():await toggle.getAttribute('aria-expanded')==='false')await toggle.tap();
  const other=fields(draftRow).first();
  await other.fill(String(manualKg));await other.blur();
  await waitForDraft(page,async({position,index,manualKg})=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.occurrenceId===active.items[position].occurrenceId&&d.setIndex===index&&d.fields.weight===manualKg);
  },{position,index,manualKg});
  await first.locator('.set-edit').tap();
  await fields(first).nth(3).fill('9.5');
  await first.locator('.set-save').tap();
  await page.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
  assert.deepEqual(await next.locator('[data-local-estimate] bdi').allTextContents(),['96.25 kg']);
  assert.equal(await fields(next).first().inputValue(),'105');
  assert.equal(await other.inputValue(),String(manualKg));
  assert.equal(writes,before);
  await context.setOffline(false);
  await page.waitForFunction(({position,index,manualKg})=>!window.__sync.busy&&!window.__sync.queuedSets.length&&window.__sync.feed.active.items[position].results[index].weight===manualKg,{position,index,manualKg});
  await page.reload();await first.locator('.set-edit:enabled').waitFor();
  const session=(await f.training.feed(client.userId)).active;
  const [corrected,following]=session.items[0].results,manual=session.items[position].results[index];
  assert.deepEqual([writes-before,session.completedSets,corrected.actualRpe,following.weight,following.weightSource,manual.weight,manual.weightSource,manual.done],
   [2,1,9.5,96.25,'automatic',manualKg,'manual',false]);
  assert.equal(await fields(next).first().inputValue(),'96.25');
  await context.close();
  await f.training.removePlan(client.userId,program.items[1]);
  console.log('PASS: offline RPE correction and independent manual draft survived reconnect and reload.',later?'later set':'other exercise',language);
 }
 // Alternate two exercises offline. Either reconnect between rounds or
 // lose a receipt during the first round or while syncing all four sets.
 for(const scenario of ['midway','lost-first','lost-second','pain']){
 // Compare a positive pain report with an explicit zero before either set reaches the server.
 const pain=scenario==='pain',checkPain=pain||scenario==='midway';
 const reconnectMidway=scenario!=='lost-second';
 const prior=(await f.training.feed(client.userId)).active;
 if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
 program.items=[{...prescription,sets:2,targetRpe:null},{...defaultPrescription('goblet'),occurrenceId:'second-slot',sets:2,reps:8,weight:12,targetRpe:null,effortScale:scenario==='lost-first'?'rir':'rpe'}];
 for(const item of program.items)await f.training.savePlan(client.userId,item);
 const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 assert.equal(workout.items.length,2);
 const newContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
 const entry=await newContext.newPage();entry.on('pageerror',e=>errors.push(e.message));
 await entry.goto(origin+'/?lang='+language);
 await entry.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
 const before=writes;
 await newContext.setOffline(true);
 await entry.waitForFunction(()=>window.__sync.offline);
 const expected={bench:[[100,8,6],[96.375,7.5,8]],goblet:[[20,7,scenario==='lost-first'?9.5:reconnectMidway?9:6.5],[21.125,8.5,9]]};
 const estimates=new Map();
 let count=0;
 const loseReceipt=offset=>entry.route('**/api/training',async route=>{
  if(route.request().method()!=='PATCH'||writes!==before+offset)return route.continue();
  const response=await route.fetch();
  assert.equal(response.status(),200);
  await route.abort('failed');
 });
 const settled=()=>entry.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy&&!window.__sync.queuedSets.length,workout.id,{timeout:10000});
 for(const index of [0,1]){
  if(index===1&&reconnectMidway){
   assert.equal(writes,before);
   if(scenario==='lost-first'){
    await loseReceipt(0);
    await reconnectWithLostReceipt(entry,2);
    assert.equal(writes,before+1);
    await entry.reload();
   }else await newContext.setOffline(false);
   await settled();
   await entry.reload();await settled();
   assert.equal(writes,before+2);
   const mid=(await f.training.feed(client.userId)).active;
   for(const item of mid.items){
    const [first,next]=item.results;
    if(pain){
     const original=workout.items.find(p=>p.occurrenceId===item.occurrenceId);
     assert.deepEqual(next,original.results[1]);
     continue;
    }
    assert.equal(next.done,false);assert.equal(next.actualRpe,null);
    assert.equal(next.weightSource,'automatic',item.exerciseId);
    assert.equal(estimates.get(item.occurrenceId),next.weight+' kg');
    assert.ok(item.exerciseId==='bench'?next.weight>first.weight:next.weight<first.weight);
   }
   await newContext.setOffline(true);
   await entry.waitForFunction(()=>window.__sync.offline);
   if(scenario==='midway'){
    // A pain change is local until the next set is submitted. The saved
    // recommendation in the other exercise must react before any queue write.
    for(const toggle of await entry.locator('.session-exercise .exercise-disclosure-toggle').all()){
     if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
    }
    const rows=entry.locator('.set-line');
    const summary=rows.nth(0).locator('[data-completed-summary]');
    const estimate=summary.locator('[data-load-detail=practical]');
    await estimate.waitFor();
    const previous=await estimate.innerText();
    const editPain=async(row,value)=>{
     if(value===4)await row.locator('.smart-set-options > summary').click();
     await row.locator('[role=combobox]:visible').first().click();
     await entry.getByRole('option',{name:String(value),exact:true}).click();
    };
    await editPain(rows.nth(3),4);
    await entry.locator('.session-exercise .exercise-disclosure-toggle').nth(1).click();
    await estimate.waitFor({state:'detached'});
    assert.equal(await estimate.count(),0,await summary.innerText());
    assert.match(await summary.innerText(),language==='en'?/Pain reported/:/דווח כאב/);
    await editPain(rows.nth(1),4);
    await entry.locator('.session-exercise .exercise-disclosure-toggle').nth(1).click();
    await editPain(rows.nth(3),0);
    assert.equal(await estimate.count(),0,'a second pain draft is still open');
    await editPain(rows.nth(1),0);
    assert.equal(await estimate.innerText(),previous);
    assert.equal(await rows.nth(1).locator('.smart-set-fields input:not([type=range])').first().inputValue(),'105');
    assert.equal(await entry.evaluate(()=>window.__sync.queuedSets.length),0);
    assert.equal(writes,before+2);
    console.log('PASS: unsubmitted pain held the saved estimate until both draft reports returned to zero.',language);
   }
   count=0;
  }
  for(const [position,item] of workout.items.entries()){
   const toggle=entry.locator('.session-exercise .exercise-disclosure-toggle').nth(position);
   if(await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
   const row=entry.locator('.set-line').nth(position*2+index),inputs=row.locator('.smart-set-fields input:not([type=range])');
   const [weight,target,effort]=expected[item.exerciseId][index];
   await inputs.first().fill(String(weight));
   if(scenario==='midway'&&index===1&&position===0){
    // Keep an unsaved manual load while changing display units offline.
    const settings=entry.locator('.workout-exercise-settings').first();
    await settings.locator('summary').first().click();
    const picker=settings.locator('.load-unit-picker select');
    await entry.evaluate(blocked=>{
     const write=Storage.prototype.setItem,storage=Object.getOwnPropertyDescriptor(window,'localStorage');
     if(blocked)Object.defineProperty(window,'localStorage',{configurable:true,get(){throw new DOMException('Blocked','SecurityError');}});
     else Storage.prototype.setItem=function(key,value){
      if(key==='doctorcoach:display-load-unit')throw new DOMException('Full','QuotaExceededError');
      return write.call(this,key,value);
     };
     window.restoreUnitStorage=()=>{
      if(!blocked)Storage.prototype.setItem=write;
      else if(storage)Object.defineProperty(window,'localStorage',storage);
      else delete window.localStorage;
     };
    },language==='en');
    await picker.selectOption('lb');
    assert.equal(await picker.inputValue(),'lb');
    const notice=settings.locator('.load-unit-picker [role=status]');
    assert.match(await notice.innerText(),language==='en'?/reload/:/רענון/);
    assert.equal(await inputs.first().inputValue(),String(Number((weight/0.45359237).toFixed(4))));
    assert.equal(await entry.locator('.load-unit-picker select').nth(1).inputValue(),'lb');
    assert.match(await entry.locator('[data-load-detail=practical]').first().innerText(),/231\.4854 lb/);
    await entry.evaluate(()=>window.restoreUnitStorage());
    await picker.selectOption('kg');
    assert.equal(await notice.count(),0);
    assert.equal(await inputs.first().inputValue(),String(weight));
    assert.equal(await entry.evaluate(()=>localStorage.getItem('doctorcoach:display-load-unit')),'kg');
    assert.equal(writes,before+2);
    assert.equal(await entry.evaluate(()=>window.__sync.queuedSets.length),0);
    await settings.locator('summary').first().click();
    console.log('PASS: offline display units, manual draft and storage recovery.',language);
   }
   if(scenario==='lost-first'&&item.exerciseId==='goblet'){
    // An empty RIR slider already has a native value of zero. Focus alone
    // must not log maximum effort, but selecting the minimum must work.
    const actualSlider=row.locator('.effort-entry input[type=range]').last();
    await row.locator('.effort-entry .dc-set-range-label label').last().tap();
    await actualSlider.focus();
    assert.equal(await inputs.nth(3).inputValue(),'','the label only focuses the slider');
    assert.equal(await actualSlider.inputValue(),'0');
    if(index)await actualSlider.press('Home');
    else{
     // The isolated sync fixture uses the browser's native range height.
     const y=await actualSlider.evaluate(el=>el.clientHeight/2);
     await actualSlider.tap({position:{x:5,y}});
    }
    await row.locator('.effort-entry input[type=range][aria-valuetext="0"]').last().waitFor({timeout:3000});
    assert.equal(await inputs.nth(3).inputValue(),'0','explicit RIR zero must reach the actual effort field');
    assert.equal(await actualSlider.getAttribute('aria-valuetext'),'0');
    await actualSlider.press('ArrowRight');
    assert.equal(await inputs.nth(3).inputValue(),'0.5');
    assert.equal(writes,before+(index?2:0));
    console.log('PASS: blank actual RIR accepts zero via',index?'Home':'tap',language);
    // Losing the comma in 0,5 RIR would silently persist an RPE of 5.
    await inputs.nth(2).fill('');
    await entry.keyboard.insertText(index?'1,5':'3');
    await inputs.nth(3).fill('');
    if(!index){
     await inputs.nth(3).pressSequentially('0,');
     assert.equal(await inputs.nth(3).getAttribute('aria-invalid'),'false');
     assert.equal(await row.locator('.set-save').isDisabled(),true);
     await inputs.nth(3).press('Enter');
     assert.equal(await inputs.nth(3).getAttribute('aria-invalid'),'true');
     assert.equal(await inputs.nth(3).evaluate(el=>document.activeElement===el),true);
    }
    await inputs.nth(3).pressSequentially(index?'1':'5');
    await inputs.nth(3).press('Enter');
    assert.equal(await inputs.nth(3).inputValue(),String(10-effort));
    assert.equal(await inputs.nth(2).inputValue(),String(10-target));
   }else{
    await inputs.nth(2).fill(String(target));
    await inputs.nth(3).fill(String(effort));
   }
   if(checkPain&&index===0&&position===0){
    await row.locator('.smart-set-options > summary').click();
    await row.locator('.smart-set-options [role=combobox]').first().click();
    await entry.getByRole('option',{name:pain?'4':'0',exact:true}).click();
   }
   if(checkPain&&index===0&&position===1){
    const preview=row.locator('.workout-recommendation:visible');
    await preview.waitFor();
    assert.equal(await preview.locator('[data-load-detail=practical]').count(),pain?0:1,await preview.innerText());
    if(pain)assert.match(await preview.innerText(),language==='en'?/Pain reported/:/דווח כאב/);
   }
   await row.locator('.set-save').click();
   await entry.waitForFunction(n=>window.__sync.queuedSets.length===n&&!window.__sync.busy,++count);
  }
  if(index===0){
   // Both estimates must survive switching exercises without replacing
   // either field. A pain report in either exercise suppresses both.
   for(const [position,item] of workout.items.entries()){
    const next=entry.locator('.set-line').nth(position*2+1);
    const estimate=next.locator('[data-local-estimate] bdi');
    assert.equal(await next.locator('.smart-set-fields input').first().inputValue(),String(item.results[1].weight));
    if(pain)assert.equal(await estimate.count(),0);
    else{
     assert.equal(await estimate.count(),1,item.exerciseId);
     estimates.set(item.occurrenceId,await estimate.innerText());
    }
   }
   if(!pain)assert.equal(estimates.get(workout.items[0].occurrenceId),'105 kg');
  }
 }
 assert.equal(writes,before+(reconnectMidway?2:0));
 if(!reconnectMidway){
  await loseReceipt(1);
  await reconnectWithLostReceipt(entry,3);
  assert.equal((await f.training.feed(client.userId)).active.completedSets,2);
  await entry.reload();
 }else await newContext.setOffline(false);
 await settled();
 assert.equal(writes,before+4);
 await entry.locator('.finish-card .button.primary').click();
 const dialog=entry.getByRole('dialog');
 await dialog.locator('input[type=number][required]').fill('0');
 await dialog.locator('button[type=submit]').click();
 await entry.waitForFunction(()=>window.__sync.feed.active===null&&!window.__sync.busy);
 await entry.reload();
 await entry.waitForFunction(()=>window.__sync?.auth==='ready'&&!window.__sync.busy);
 const saved=await entry.evaluate(id=>window.__sync.feed.history.filter(s=>s.id===id),workout.id);
 assert.equal(saved.length,1);assert.equal(saved[0].completedSets,4);assert.equal(writes,before+5);
 for(const item of saved[0].items)assert.deepEqual(item.results.map((r,i)=>[r.weight,item.targetRpes[i],r.actualRpe]),expected[item.exerciseId]);
 if(checkPain)assert.equal(saved[0].items[0].results[0].painDuring,pain?4:0);
 await newContext.close();
 await f.training.removePlan(client.userId,program.items[1]);
 if(pain)console.log('PASS: offline pain blocked cross-exercise recommendations and persisted through sync.',language);
 else console.log(reconnectMidway?'PASS: independent next loads after reconnect and manual overrides in history.':'PASS: alternating offline exercises recovered four sets and one history entry after a lost receipt.',scenario,language);
 }
 // A correction to set one can veto the increase from set three to four.
 {
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  program.items=[{...prescription,sets:4,weight:96}];
  await f.training.savePlan(client.userId,program.items[0]);
  let seed=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  for(const [setIndex,weight] of [100,98,96].entries()){
   seed=await f.training.patch(client.userId,{id:seed.id,version:seed.version,action:'set',exerciseId:'bench',occurrenceId:'synthetic-slot',setIndex,weight,amount:8,actualRpe:setIndex?6:9,done:true,weightSource:'manual',autoNextLoad:true,step:0});
  }
  assert.equal(seed.items[0].results[3].weight,100.8);
  const before=writes,mobile=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const entry=await mobile.newPage();
  entry.on('pageerror',e=>errors.push(e.message));
  await entry.goto(origin+'/?guide&lang='+language);
  await entry.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,seed.id);
  const rows=entry.locator('.set-line'),first=rows.first();
  await first.locator('.completed-set-summary .set-edit').tap();
  const effort=first.locator('.smart-set-fields input:not([type=range])').nth(3);
  await effort.fill('6');
  await effort.blur();
  await entry.waitForFunction(()=>window.__sync.feed.active.items[0].results[0].actualRpe===6&&!window.__sync.busy);
  const saved=(await f.training.feed(client.userId)).active,open=saved.items[0].results[3];
  assert.deepEqual([writes-before,saved.completedSets,open.done,open.weight,open.weightSource],[1,3,false,96,'automatic']);
  assert.equal(await rows.nth(3).locator('.smart-set-fields input:not([type=range])').first().inputValue(),'96');
  await mobile.close();
  console.log('PASS: autosaved first-set correction withdrew the stale increase on set four.',language);
 }
 // Earlier offline sets also have IndexedDB drafts until the full batch settles.
 // Once their writes are confirmed, the last set should use the current trend.
 {
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  program.items=[{...prescription,sets:4}];
  await f.training.savePlan(client.userId,program.items[0]);
  const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  const before=writes,device=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const entry=await device.newPage();
  entry.on('pageerror',e=>errors.push(e.message));
  await entry.goto(origin+'/?lang='+language);
  const settled=()=>entry.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy&&!window.__sync.queuedSets.length,workout.id,{timeout:10000});
  await settled();
  await device.setOffline(true);
  await entry.waitForFunction(()=>window.__sync.offline);
  const rows=entry.locator('.set-line');
  for(const [index,effort] of [8,8,6].entries()){
   const row=rows.nth(index),inputs=row.locator('.smart-set-fields input:not([type=range])');
   await inputs.first().fill('100');
   await inputs.nth(3).fill(String(effort));
   await row.locator('.set-save').tap();
   await entry.waitForFunction(count=>window.__sync.queuedSets.length===count&&!window.__sync.busy,index+1);
  }
  const drafts=()=>entry.evaluate(async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).map(d=>d.setIndex).sort();
  });
  assert.deepEqual(await drafts(),[0,1,2]);
  assert.equal(writes,before);
  assert.equal(await rows.nth(3).locator('[data-local-estimate] bdi').innerText(),'105 kg');
  await device.setOffline(false);await settled();
  await entry.reload();await settled();
  const saved=(await f.training.feed(client.userId)).active,open=saved.items[0].results[3];
  assert.deepEqual([writes-before,saved.completedSets,open.weight,open.weightSource,open.done],[3,3,105,'automatic',false]);
  assert.deepEqual(await drafts(),[]);
  assert.equal(await rows.nth(3).locator('.smart-set-fields input:not([type=range])').first().inputValue(),'105');
  await device.close();
  console.log('PASS: three offline sets synced once with the fourth load intact after reload.',language);
 }
 // A correction on the preceding set can invalidate an unsaved preview.
 for(const correction of ['effort','offline','pain','alternating','remote manual','remote pain','remote effort','remote refresh','remote confirm','remote equal','typed reps','typed target','tap reps','tap manual','tap offline reps','tap offline target','tap offline manual','reconnect weight','reconnect reps','reconnect target','review weight','review reps','review actual','review manual','review open','prefix reload','prefix mounted','prefix same reload','prefix same mounted','local reps','local target','local manual','remote completion','matching completion']){
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  program.items=[{...prescription,weight:100}];
  // The guide stays on bench when the trainee alternates with a second lift.
  const position=correction==='alternating'?1:0;
  if(position)program.items.push({...defaultPrescription('goblet'),occurrenceId:'extra',sets:3,reps:8,weight:100,targetRpe:8});
  for(const item of program.items)await f.training.savePlan(client.userId,item);
  const {exerciseId,occurrenceId}=program.items[position];
  const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  await f.training.patch(client.userId,{id:workout.id,version:workout.version,action:'set',exerciseId,occurrenceId,setIndex:0,weight:100,amount:8,actualRpe:6,done:true,autoNextLoad:true,step:2.5});
  const tapOffline=correction.startsWith('tap offline ');
  const tapManual=correction==='tap manual'||correction==='tap offline manual';
  if(tapManual||correction==='review manual'){
   const active=(await f.training.feed(client.userId)).active;
   await f.training.patch(client.userId,{id:active.id,version:active.version,action:'set',exerciseId,occurrenceId,setIndex:1,
    weight:96.375,weightSource:'manual',amount:8,done:false});
  }
  const before=writes,device=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const entry=await device.newPage();
  entry.on('pageerror',e=>errors.push(e.message));
  await entry.goto(origin+'/?guide&lang='+language);
  const settled=()=>entry.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy&&!window.__sync.queuedSets.length,workout.id);
  await settled();
  const exercise=entry.locator('.session-exercise').nth(position);
  const expand=async()=>{
   const toggle=exercise.locator('.exercise-disclosure-toggle');
   if(position&&await toggle.getAttribute('aria-expanded')==='false')await toggle.tap();
  };
  await expand();
  const first=exercise.locator('.set-line').first(),second=exercise.locator('.set-line').nth(1);
  if(position)assert.equal(await second.locator('.next-set-badge').count(),0);
  const weight=second.locator('.smart-set-fields input:not([type=range])').first();
  if(correction.startsWith('review ')){
   const open=correction==='review open',manual=correction==='review manual';
   const row=open?second:first;
   if(!open)await first.locator('.set-edit').tap({timeout:5000});
   const index=correction==='review weight'?0:correction==='review reps'?1:3;
   const field=row.locator('.smart-set-fields input:not([type=range])').nth(index);
   const prefix=index===3?'9':'1',value=index===3?'9.5':index===0?'102.5':'10';
   const estimate=row.locator('[data-load-detail="practical"]:visible');
   const strength=row.locator('.smart-set-metrics:visible strong');
   const held=async()=>{
    assert.equal(await strength.innerText({timeout:5000}),'—');
    assert.equal(await estimate.count(),0);
    assert.equal(await weight.inputValue(),manual?'96.375':'105');
    assert.equal(writes,before);
   };
   await field.fill(prefix);
   await waitForDraft(entry,async({setIndex,flag})=>{
    const {ownerId,active}=window.__sync.feed;
    return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===setIndex&&d[flag]);
   },{setIndex:open?1:0,flag:index===0?'reviewWeight':index===1?'reviewAmount':'reviewActual'},{timeout:5000});
   if(open)await estimate.waitFor({timeout:5000});
   else await held();
   await entry.reload();await settled();
   await entry.waitForTimeout(1300);
   assert.equal(await field.inputValue(),prefix);
   await held();
   await field.fill(value);await field.blur();
   await estimate.waitFor({timeout:5000});
   await entry.waitForFunction(()=>!window.__workoutDirty&&!window.__sync.busy,null,{timeout:6000});
   await entry.reload();await settled();
   const item=(await f.training.feed(client.userId)).active.items[0];
   const source=item.results[open?1:0],next=item.results[1];
   assert.deepEqual([writes-before,source.amount,source.weight,source.actualRpe,source.done],
    [1,index===1?10:8,open?105:index===0?102.5:100,index===3?9.5:6,!open]);
   assert.deepEqual([next.weight,next.weightSource],
    [manual?96.375:open||index===1?105:index===0?107.625:96.25,manual?'manual':'automatic']);
   assert.equal(await weight.inputValue(),String(next.weight));
   await device.close();
   console.log('PASS: interrupted digits withheld estimates until confirmed.',correction,language);
   continue;
  }
  if(correction.startsWith('tap ')){
   // A blur between mousedown and click must not shift Finish out from under the finger.
   await entry.addStyleTag({path:'app/workout-experience.css'});
   if(tapOffline){
    await device.setOffline(true);
    await entry.waitForFunction(()=>window.__sync.offline);
   }
   const target=correction==='tap offline target',amount=target?8:10,goal=target?6:8;
   const field=second.locator('.smart-set-fields input:not([type=range])').nth(target?2:1);
   await field.fill(String(target?goal:amount));
   await second.evaluate(row=>row.scrollIntoView({block:'start',behavior:'instant'}));
   assert.ok(await field.evaluate(el=>el===document.activeElement));
   assert.equal(await weight.inputValue(),tapManual?'96.375':'105');
   const notice=second.locator('[data-load-state]');
   if(!tapOffline)assert.equal(await notice.getAttribute('data-load-state'),tapManual?'manual':'editing');
   else if(!tapManual){
    assert.equal(await notice.count(),1,'Show the offline load warning before blur');
    assert.equal(await notice.getAttribute('data-load-state'),'review');
    assert.equal(await notice.locator('button,bdi').count(),0);
   }
   assert.equal(writes,before);
   const finish=second.locator('.set-save');
   await finish.evaluate(button=>{
    const top=()=>button.getBoundingClientRect().top;
    button.addEventListener('mousedown',()=>{window.finishTop=top();},{once:true});
    button.addEventListener('click',()=>{window.finishShift=top()-window.finishTop;},{once:true});
   });
   await finish.tap({timeout:5000});
   assert.ok(await entry.evaluate(()=>Math.abs(window.finishShift)<1),'Finish moved during the tap');
   // Offline the field retains the last confirmed weight. Reconnect must
   // replay the performed set exactly once, without applying a new estimate.
   const kg=tapManual?96.375:tapOffline?105:100;
   if(tapOffline){
    await entry.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy,null,{timeout:5000});
    const queued=await entry.evaluate(async()=> (await window.__cache.queuedWorkoutSets('client'))
     .map(q=>[q.setIndex,q.desired.amount,q.desired.weight,q.desired.targetRpe,q.desired.done]));
    assert.deepEqual(queued,[[1,amount,kg,goal,true]]);
    assert.equal(writes,before);
    assert.equal((await f.training.feed(client.userId)).active.completedSets,1);
    await device.setOffline(false);
    await settled();
   }
   await entry.waitForFunction(()=>window.__sync.feed.active.completedSets===2&&!window.__sync.busy,null,{timeout:5000});
   await entry.reload();await settled();
   const item=(await f.training.feed(client.userId)).active.items[0],result=item.results[1];
   assert.deepEqual([writes-before,result.amount,result.weight,result.weightSource,result.done,item.targetRpes?.[1]??item.targetRpe],
    [1,amount,kg,tapManual?'manual':'automatic',true,goal]);
   if(tapOffline)assert.deepEqual(await entry.evaluate(()=>window.__cache.queuedWorkoutSets('client')),[]);
   await device.close();
   console.log('PASS: one tap finished the set directly from the active input.',correction,language);
   continue;
  }
  assert.equal(await weight.inputValue(),'105');
  if(correction.startsWith('reconnect ')){
   // The busy state disables the focused input as connectivity returns.
   const manual=correction==='reconnect weight',target=correction==='reconnect target';
   const flag=manual?'reviewWeight':target?'reviewTarget':'reviewAmount';
   const field=second.locator('.smart-set-fields input:not([type=range])').nth(manual?0:target?2:1);
   const prefix=target?'6':'1';
   await device.setOffline(true);
   await entry.waitForFunction(()=>window.__sync.offline);
   await field.fill(prefix);
   const pending=async key=>{
    const {ownerId,active}=window.__sync.feed;
    return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d[key]);
   };
   await waitForDraft(entry,pending,flag,{timeout:5000});
   assert.ok(await field.evaluate(el=>el===document.activeElement));
   await device.setOffline(false);
   await entry.waitForFunction(()=>!window.__sync.offline&&!window.__sync.busy,null,{timeout:5000});
   await entry.waitForTimeout(1500);
   assert.equal(writes,before,'reconnect must not save the first digit');
   assert.equal(await field.inputValue(),prefix);
   assert.ok(await entry.evaluate(pending,flag));
   await field.fill(manual?'102.5':target?'6.5':'10');
   await field.blur();
   await entry.waitForFunction(()=>!window.__workoutDirty&&!window.__sync.busy,null,{timeout:6000});
   await entry.reload();await settled();
   const item=(await f.training.feed(client.userId)).active.items[0],result=item.results[1];
   assert.deepEqual([writes-before,result.amount,result.weightSource,item.targetRpes?.[1]??item.targetRpe,result.done],
    [1,manual||target?8:10,manual?'manual':'automatic',target?6.5:8,false]);
   assert.equal(await weight.inputValue(),String(result.weight));
   // With no equipment step selected, 100 × 42 / 41.5 rounds to 101.2048.
   assert.equal(result.weight,manual?102.5:target?101.2048:100);
   assert.ok(!await entry.evaluate(pending,flag));
   await device.close();
   console.log('PASS: reconnect kept the first digit local until the edit was finished.',correction,language,result.weight);
   continue;
  }
  if(correction.startsWith('prefix ')){
   // Leave the actual effort focused offline. The 9 could still become 9.5.
   const inputs=second.locator('.smart-set-fields input:not([type=range])'),actual=inputs.nth(3);
   const mounted=correction.includes('mounted'),same=correction.includes('same');
   await device.setOffline(true);
   await entry.waitForFunction(()=>window.__sync.offline);
   await actual.fill('9');
   const prefixRevision=await waitForDraft(entry,async()=>{
    const {ownerId,active}=window.__sync.feed;
    const prefix=(await window.__drafts(ownerId,active.id)).find(d=>d.setIndex===1&&d.reviewActual&&d.fields.actualRpe===9);
    return prefix?.revision;
   },null,{timeout:5000});
   assert.ok(await actual.evaluate(el=>el===document.activeElement),correction);
   if(!mounted)await entry.goto('about:blank');
   const current=(await f.training.feed(client.userId)).active;
   await f.training.patch(client.userId,{id:current.id,version:current.version,action:'set',exerciseId,occurrenceId,
    setIndex:1,amount:7,weight:96.375,weightSource:'manual',actualRpe:same?9:9.5,done:true,painDuring:3});
   await device.setOffline(false);
   if(!mounted)await entry.goto(origin+'/?guide&lang='+language);
   await entry.waitForFunction(id=>window.__sync?.feed.active?.id===id&&window.__sync.feed.active.completedSets===2&&!window.__sync.busy,workout.id,{timeout:6000});
   // The feed can render the server value before SetLine applies the local
   // revision. Check recovery separately, then observe a full debounce window.
   const revisions=await entry.evaluate(async()=>{
    const c=window.__sync,{active,ownerId}=c.feed;
    const disk=(await window.__drafts(ownerId,active.id)).find(d=>d.setIndex===1);
    return [disk?.revision,c.recoverSetDraft(active.items[0],1)?.revision];
   });
   assert.deepEqual(revisions,same?[undefined,undefined]:[prefixRevision,prefixRevision],correction+' draft on disk and in controller');
   if(!same)await second.locator('.unsaved-note').waitFor({state:'visible',timeout:5000});
   await entry.waitForTimeout(1400);
   assert.equal(writes,before);
   assert.deepEqual(await inputs.evaluateAll(els=>els.map(el=>el.value)),['96.375','7','8','9']);
   if(same){
    assert.ok(await second.locator('.set-edit').isEnabled());
    assert.ok(!await second.locator('.set-save').isVisible());
   }else{
    await actual.fill('8.5');await actual.blur();
    await entry.waitForTimeout(1200);
    assert.equal(writes,before);
    await second.locator('.set-save').tap({timeout:5000});
    await entry.waitForFunction(()=>window.__sync?.feed.active?.items[0].results[1].actualRpe===8.5&&!window.__sync.busy,null,{timeout:5000});
   }
   await waitForDraft(entry,async()=>{
    const {ownerId,active}=window.__sync.feed;
    return !window.__workoutDirty&&!(await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1);
   },null,{timeout:5000});
   await entry.reload();await settled();
   const result=(await f.training.feed(client.userId)).active.items[0].results[1];
   assert.deepEqual([writes-before,result.amount,result.weight,result.weightSource,result.actualRpe,result.painDuring,result.done],
    [same?0:1,7,96.375,'manual',same?9:8.5,3,true]);
   await device.close();
   console.log('PASS interrupted effort keeps the manual result',correction);
   continue;
  }
  if(correction.startsWith('local ')){
   // Leave before blur, with no change from another device.
   const target=correction==='local target',manual=correction==='local manual';
   const field=second.locator('.smart-set-fields input:not([type=range])').nth(target?2:1);
   await field.fill(target?'6':'10');
   await waitForDraft(entry,async flag=>{
    const {ownerId,active}=window.__sync.feed;
    return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d[flag]);
   },target?'reviewTarget':'reviewAmount');
   await entry.reload();await settled();
   await entry.waitForFunction(({index,value})=>document.querySelectorAll('.set-line')[1]
    ?.querySelectorAll('.smart-set-fields input:not([type=range])')[index]?.value===value,
    {index:target?2:1,value:target?'6':'10'});
   await field.focus();await field.blur();
   await entry.waitForTimeout(1400);
   const save=second.locator('.set-save');
   assert.deepEqual([writes-before,await weight.inputValue(),await save.isDisabled()],[0,'105',true]);
   assert.equal(await second.locator('[data-load-state="review"] button').count(),0);
   await second.locator('[data-check-load-inputs]').tap({timeout:5000});
   assert.ok(await save.isDisabled());
   assert.match(await second.locator('[data-load-state="review"] button').innerText({timeout:5000}),/100 kg/);
   assert.equal(writes,before);
   if(manual)await second.locator('[data-confirm-performed-load]').tap({timeout:5000});
   else await second.locator('[data-load-state="review"] button').tap({timeout:5000});
   await save.tap({timeout:5000});
   await entry.waitForFunction(()=>window.__sync.feed.active.completedSets===2&&!window.__sync.busy,null,{timeout:5000});
   await entry.reload();await settled();
   const item=(await f.training.feed(client.userId)).active.items[0],result=item.results[1];
   assert.deepEqual([writes-before,result.amount,result.weight,result.weightSource,result.done,item.targetRpes?.[1]??item.targetRpe],
    [1,target?8:10,manual?105:100,manual?'manual':'automatic',true,target?6:8]);
   assert.ok(await second.locator('.set-edit').isEnabled());
   await device.close();
   console.log('PASS: interrupted keyboard input required load review without another device.',correction,language);
   continue;
  }
  const typedReps=correction==='typed reps',typedTarget=correction==='typed target';
  if(typedReps)await second.locator('.repetition-entry input:not([type=range])').fill('10');
  else{
   await second.locator('.repetition-entry input[type=range]').fill('10');
   if(typedTarget)await second.locator('.smart-set-fields input:not([type=range])').nth(2).fill('7');
  }
  assert.equal(await weight.inputValue(),typedReps?'105':'100');
  await device.setOffline(true);
  await entry.waitForFunction(()=>window.__sync.offline);
  const matching=correction==='matching completion';
  const completed=matching||correction==='remote completion';
  const remotePain=correction==='remote pain';
  const remoteEffort=correction==='remote effort';
  const sameWeight=correction==='remote equal';
  const autoConflict=typedReps||typedTarget||sameWeight||correction==='remote refresh'||correction==='remote confirm';
  if(correction==='remote manual'||remotePain||remoteEffort||completed||autoConflict){
   // An independent device corrects the source, optionally choosing a manual load,
   // while this browser holds an unreported preview in IndexedDB.
   await waitForDraft(entry,async flag=>{
    const {ownerId,active}=window.__sync.feed;
    return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1&&d.fields.amount===10&&d.fields.weightSource==='automatic'&&(!flag||d[flag]));
   },typedReps?'reviewAmount':typedTarget?'reviewTarget':null);
   if(!matching)await entry.goto('about:blank');
   const patch=async fields=>{
    const {id,version}=(await f.training.feed(client.userId)).active;
    return f.training.patch(client.userId,{id,version,action:'set',exerciseId,occurrenceId,amount:8,...fields});
   };
   if(autoConflict){
    const effort=sameWeight?8.5:9;
    const changed=await patch({setIndex:0,weight:100,actualRpe:effort,done:true,autoNextLoad:true,step:2.5});
    assert.equal(changed.items[0].results[1].weight,sameWeight?100:97.5);
    await device.setOffline(false);
    await entry.goto(origin+'/?guide&lang='+language);
    await settled();
    await entry.waitForFunction(()=>document.querySelectorAll('.set-line .repetition-entry input[type=range]')[1]?.value==='10');
    assert.equal(await weight.inputValue(),typedReps?'97.5':'100');
    const save=second.locator('.set-save'),refresh=second.locator('[data-load-state="review"] button');
    const estimate=95;
    if(typedReps||typedTarget){
     await entry.waitForTimeout(1400);
     assert.equal(writes,before);
     assert.ok(await save.isDisabled(),'A keyboard edit interrupted by reconnect must not bypass load review');
    }
    assert.ok((await refresh.innerText({timeout:5000})).includes(estimate+' kg'));
    assert.ok(await save.isDisabled(),'Restoring a conflicting automatic load must require review');
    const manual=correction==='remote confirm';
    if(manual)await second.locator('[data-confirm-performed-load]').tap({timeout:5000});
    else await refresh.tap({timeout:5000});
    await entry.waitForTimeout(1400);
    assert.deepEqual([writes-before,await weight.inputValue(),await save.isEnabled()],[0,manual?'100':String(estimate),true]);
    await save.tap();
    await entry.waitForFunction(()=>window.__sync.feed.active.completedSets===2&&!window.__sync.busy,null,{timeout:5000});
    await entry.reload();await settled();
    const [source,result]=(await f.training.feed(client.userId)).active.items[0].results;
    assert.deepEqual([writes-before,source.actualRpe,result.amount,result.weight,result.weightSource,result.done],
     [1,effort,10,manual?100:estimate,manual?'manual':'automatic',true]);
    if(typedTarget)assert.equal((await f.training.feed(client.userId)).active.items[0].targetRpes?.[1],7);
    assert.ok(await second.locator('.set-edit').isEnabled());
    await device.close();
    console.log('PASS: conflicting restored estimate required a choice and one explicit save.',correction,language);
    continue;
   }
   const updated=await patch({setIndex:1,amount:matching?10:8,weight:96.375,weightSource:'manual',done:completed,
    ...(completed?{actualRpe:9.5,painDuring:3}:remotePain?{painDuring:4}:remoteEffort?{actualRpe:9.5,targetRpe:7.5}:{})});
   if(remoteEffort)assert.deepEqual([updated.items[0].results[1].actualRpe,updated.items[0].targetRpes?.[1]],[9.5,7.5]);
   await patch({setIndex:0,weight:100,actualRpe:10,done:true,autoNextLoad:true,step:2.5});
   await device.setOffline(false);
   if(matching){
    // Leave the form mounted. The completed report already has the desired
    // reps, so the superseded load preview must never trigger autosave.
    await entry.waitForFunction(()=>!window.__sync.offline&&window.__sync.feed.active.completedSets===2);
    await entry.waitForTimeout(1400);
    const result=(await f.training.feed(client.userId)).active.items[0].results[1];
    assert.deepEqual([writes-before,result.amount,result.weight,result.weightSource,result.actualRpe,result.painDuring],
     [0,10,96.375,'manual',9.5,3]);
    assert.equal(await weight.inputValue(),'96.375');
    assert.ok(await second.locator('.set-edit').isEnabled());
    await device.close();
    console.log('PASS: reconnect with matching reps left the completed report untouched.',language);
    continue;
   }
   await entry.goto(origin+'/?guide&lang='+language);
   await settled();
   await entry.waitForFunction(()=>document.querySelectorAll('.set-line .repetition-entry input[type=range]')[1]?.value==='10');
   assert.equal(await weight.inputValue(),'96.375');
   if(remoteEffort){
    const inputs=second.locator('.smart-set-fields input:not([type=range])');
    assert.deepEqual([await inputs.nth(2).inputValue(),await inputs.nth(3).inputValue()],['7.5','9.5']);
   }
   if(remotePain)assert.equal((await second.locator('.service-select:visible').first().innerText()).trim(),'4');
   if(completed)assert.equal(await second.locator('.smart-set-fields input:not([type=range])').nth(3).inputValue(),'9.5');
   assert.equal(writes,before);
   await second.locator('.set-save').tap();
   await entry.waitForFunction(()=>window.__sync.feed.active.items[0].results[1].amount===10&&
    window.__sync.feed.active.completedSets===2&&!window.__sync.busy);
   if(completed)await waitForDraft(entry,async()=>{
    const {ownerId,active}=window.__sync.feed;
    return !window.__workoutDirty&&!(await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===1);
   },null,{timeout:5000});
   await entry.reload();await settled();
   const [source,result]=(await f.training.feed(client.userId)).active.items[0].results;
   assert.deepEqual([writes-before,source.actualRpe,result.amount,result.weight,result.weightSource,result.done],
    [1,10,10,96.375,'manual',true]);
   if(remoteEffort){
    const item=(await f.training.feed(client.userId)).active.items[0];
    assert.deepEqual([result.actualRpe,item.targetRpes?.[1]],[9.5,7.5]);
    assert.ok(await second.locator('.set-edit').isEnabled());
   }
   if(remotePain){
    assert.equal(result.painDuring,4,'Restoring a repetition edit must not erase pain reported on another device');
    await second.locator('[data-completed-summary]').getByText('4/10',{exact:true}).waitFor();
    assert.ok(await second.locator('.set-edit').isEnabled());
   }
   if(completed){
    assert.deepEqual([result.actualRpe,result.painDuring],[9.5,3]);
    assert.ok(await second.locator('.set-edit').isEnabled());
   }
   await device.close();
   console.log('PASS: restored rep edit retained the other device’s saved data.',correction,language);
   continue;
  }
  await first.locator('.set-edit').tap();
  if(correction!=='pain'){
   const actual=first.locator('.smart-set-fields input:not([type=range])').nth(3);
   await actual.fill('10');await actual.blur();
  }else{
   await first.locator('.smart-set-options > summary').tap();
   await first.locator('.smart-set-options [role=combobox]').first().tap();
   await entry.getByRole('option',{name:'4',exact:true}).tap();
  }
  await first.locator('.set-save').tap();
  await entry.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
  assert.equal(writes,before);
  assert.ok(await second.locator('.set-save').isDisabled(),'a queued correction must not allow stale completion');
  await device.setOffline(false);
  await entry.waitForFunction(({kind,position})=>{
   const row=window.__sync.feed.active.items[position].results[0];
   return kind!=='pain'?row.actualRpe===10:row.painDuring===4;
  },{kind:correction,position});
  await settled();
  await entry.reload();await settled();
  await expand();
  await entry.waitForTimeout(1400);
  assert.deepEqual([writes-before,await weight.inputValue(),await second.locator('.set-save').isDisabled()],
   [1,'100',true],'syncing the correction must not replace the weight in the other set');
  if(correction!=='pain'){
   const refresh=second.locator('[data-load-state="review"] button');
   assert.match(await refresh.innerText({timeout:5000}),/95 kg/);
   assert.ok(await refresh.isEnabled());
   await device.setOffline(true);
   await entry.waitForFunction(()=>window.__sync.offline);
   assert.ok(await second.locator('.set-save').isDisabled(),'a second disconnect must not bypass review');
   assert.equal(await weight.inputValue(),'100');
   assert.equal(await second.locator('[data-load-state] button').count(),0);
   const confirm=second.getByRole('button',{name:he?'ביצעתי עם 100 kg':'I used 100 kg',exact:true});
   assert.ok(await confirm.isEnabled());
   if(correction==='offline')await confirm.tap();
   else{
    await device.setOffline(false);
    await entry.waitForFunction(()=>!window.__sync.offline);
    await settled();
    await refresh.tap();
    assert.equal(await weight.inputValue(),'95');
   }
  }else await second.getByRole('button',{name:he?'ביצעתי עם 100 kg':'I used 100 kg',exact:true}).tap({timeout:5000});
  await second.locator('.set-save').tap();
  if(correction==='offline'){
   await entry.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
   assert.equal(writes-before,1);
   await device.setOffline(false);
   await settled();
  }
  await entry.waitForFunction(()=>window.__sync.feed.active.completedSets===2&&!window.__sync.busy);
  await entry.reload();await settled();
  const [corrected,performed,next]=(await f.training.feed(client.userId)).active.items[position].results;
  if(correction!=='pain'){
   assert.deepEqual([writes-before,corrected.actualRpe,performed.weight,performed.weightSource,performed.amount,
    performed.actualRpe??null],correction==='offline'?[2,10,100,'manual',10,null]:[2,10,95,'automatic',10,null]);
  }else assert.deepEqual([writes-before,corrected.painDuring,performed.weight,performed.weightSource,performed.amount,
   performed.painDuring??null,next.weightSource],[2,4,100,'manual',10,null,undefined]);
  if(position){
   assert.deepEqual((await f.training.feed(client.userId)).active.items[0].results,workout.items[0].results);
   await f.training.removePlan(client.userId,program.items[1]);
  }
  await device.close();
  console.log('PASS: offline correction kept the other set pending until confirmation and wrote each set once.',correction,language);
 }
 // A stale tab editing reps must not autosave a load based on a superseded effort.
 {
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  program.items=[{...prescription,weight:100}];
  await f.training.savePlan(client.userId,program.items[0]);
  const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  await f.training.patch(client.userId,{id:workout.id,version:workout.version,action:'set',exerciseId:'bench',occurrenceId:'synthetic-slot',setIndex:0,weight:100,amount:8,actualRpe:8,done:true,autoNextLoad:true,step:0});
  const before=writes,shared=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const live=await shared.newPage(),editor=await shared.newPage();
  for(const tab of [live,editor]){
   tab.on('pageerror',e=>errors.push(e.message));
   await tab.goto(origin+'/?guide&lang='+language);
   await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
  }
  await editor.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await editor.waitForFunction(()=>window.__sync.offline);
  await editor.evaluate(async()=>{
   const c=window.__sync,item=c.feed.active.items[0],base={...item.results[0],targetRpe:8};
   await c.rememberSetDraft(item,0,{...base,actualRpe:10},base);
  });
  await live.bringToFront();
  const inputs=live.locator('.set-line').nth(1).locator('.smart-set-fields input:not([type=range])');
  await inputs.nth(1).fill('7');await inputs.nth(1).blur();
  await live.waitForFunction(()=>window.__sync.feed.active.items[0].results[1].amount===7&&!window.__sync.busy);
  const open=(await f.training.feed(client.userId)).active.items[0].results[1];
  assert.deepEqual([writes-before,open.amount,open.weight,open.done],[1,7,100,false]);
  assert.equal(await inputs.first().inputValue(),'100');
  assert.equal(await live.locator('[data-load-detail=practical]:visible,[data-workout-reference]:visible').count(),0);
  assert.deepEqual(await live.evaluate(async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).map(d=>[d.setIndex,d.fields.actualRpe]);
  }),[[0,10]]);
  await shared.close();
  console.log('PASS: changed reps saved once, with the original load and the other tab’s effort intact.',language);
 }
 // A different tab can change the next prescription or report pain.
 // After saving a correction, neither load preview may offer 105 kg.
 for(const change of ['pain','reps','target']){
  const prior=(await f.training.feed(client.userId)).active;
  if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
  program.items=[{...prescription,weight:100}];
  await f.training.savePlan(client.userId,program.items[0]);
  const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
  await f.training.patch(client.userId,{id:workout.id,version:workout.version,action:'set',exerciseId:'bench',occurrenceId:'synthetic-slot',setIndex:0,weight:100,amount:8,actualRpe:8,done:true,autoNextLoad:true,step:0});
  const before=writes,shared=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const live=await shared.newPage(),editor=await shared.newPage();
  for(const tab of [live,editor]){
   tab.on('pageerror',e=>errors.push(e.message));
   await tab.goto(origin+'/?guide&lang='+language);
   await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
  }
  await editor.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await editor.waitForFunction(()=>window.__sync.offline);
  await editor.evaluate(async change=>{
   const index=change==='pain'?2:1, c=window.__sync,item=c.feed.active.items[0],base={...item.results[index],targetRpe:8};
   const edit=change==='pain'?{painDuring:4}:change==='reps'?{amount:10}:{targetRpe:7};
   await c.rememberSetDraft(item,index,{...base,...edit},base);
  },change);
  await live.bringToFront();
  const first=live.locator('.set-line').first();
  await first.locator('.completed-set-summary .set-edit').tap();
  await first.locator('.smart-set-fields input:not([type=range])').nth(3).fill('6');
  await first.locator('.set-save').tap();
  await live.waitForFunction(()=>window.__sync.feed.active.items[0].results[0].actualRpe===6&&!window.__sync.busy);
  const [saved,next]=(await f.training.feed(client.userId)).active.items[0].results;
  assert.deepEqual([writes-before,saved.actualRpe,next.weight,next.done],[1,6,100,false]);
  const message=change==='pain'?(language==='he'?'במכשיר יש דיווח כאב':'A pain report is pending')
    :(language==='he'?'בסט הבא יש עריכה':'The next set has a pending edit');
  assert.equal(await live.locator('[data-load-detail=practical]:visible,[data-workout-reference]:visible').count(),0);
  await live.getByText(message,{exact:false}).first().waitFor();
  assert.deepEqual(await live.evaluate(async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).map(d=>[d.setIndex,d.fields.amount,d.fields.targetRpe,d.fields.painDuring??0]);
  }),[change==='pain'?[2,8,8,4]:change==='reps'?[1,10,8,0]:[1,8,7,0]]);
  await shared.close();
  console.log('PASS: cross-tab edit held both load previews after the RPE correction.',change,language);
 }
 for(const scenario of ['decimal-target','independent','retry','third','resized','pending-pain','coached']){
 const thirdQueued=scenario==='third';
 const coached=scenario==='coached',interrupt=scenario!=='independent';
 // Compare a new independent target with coach-prescribed per-set targets.
 // The next queued set must keep the manually entered load in both modes.
 const prior=(await f.training.feed(client.userId)).active;
 if(prior)await f.training.patch(client.userId,{id:prior.id,version:prior.version,action:'cancel'});
 if(coached){
  const id=randomUUID();
  program.items=[{...prescription,targetRpes:[8,7.5,8]}];
  await f.care.assign(coach,client.userId,{id,title:'Synthetic plan',items:program.items});
  program.access={canStart:true,canBuild:false,mode:'coached',programId:id};
 }else{
  program.items=[{...prescription,targetRpe:null}];
  await f.training.savePlan(client.userId,program.items[0]);
 }
 const workout=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 assert.equal(workout.planMode,coached?'coached':'self');
 assert.equal(workout.items[0].targetRpe??null,coached?8:null);
 const newContext=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
 const entry=await newContext.newPage();entry.on('pageerror',e=>errors.push(e.message));
 await entry.goto(origin+'/?lang='+language);
 const settled=()=>entry.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy&&!window.__sync.queuedSets.length,workout.id,{timeout:10000});
 await settled();
 if(scenario==='pending-pain'){
  // The queued set replays before the pain edit in another row can autosave.
  const before=writes,rows=entry.locator('.set-line'),third=rows.nth(2);
  const fields=rows.first().locator('.smart-set-fields input:not([type=range])');
  await newContext.setOffline(true);
  await entry.waitForFunction(()=>window.__sync.offline);
  await fields.first().fill('100');await fields.nth(2).fill('8');await fields.nth(3).fill('6');
  await rows.first().locator('.set-save').tap();
  await entry.waitForFunction(()=>window.__sync.queuedSets.length===1&&!window.__sync.busy);
  const estimate=rows.nth(1).locator('[data-local-estimate] bdi');
  assert.equal(await estimate.innerText(),'105 kg');
  if(await third.locator('.dc-upcoming-set button').isVisible())await third.locator('.dc-upcoming-set button').tap();
  await third.locator('.smart-set-options > summary').tap();
  await third.locator('.smart-set-options [role=combobox]').first().tap();
  await entry.getByRole('option',{name:'4',exact:true}).tap();
  await waitForDraft(entry,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===2&&d.fields.painDuring===4);
  });
  await estimate.waitFor({state:'detached'});
  assert.equal(writes,before);
  await newContext.setOffline(false);await settled();
  await entry.waitForFunction(()=>window.__sync.feed.active.items[0].results[2].painDuring===4&&!window.__sync.busy,null,{timeout:8000});
  await entry.reload();await settled();
  const saved=(await f.training.feed(client.userId)).active;
  const [first,open,report]=saved.items[0].results;
  assert.deepEqual([writes-before,saved.completedSets,first.actualRpe,open.weight,open.weightSource,open.done,report.painDuring,report.done],
   [2,1,6,20,undefined,false,4,false]);
  assert.equal(await rows.nth(1).locator('.smart-set-fields input:not([type=range])').first().inputValue(),'20');
  await newContext.close();
  console.log('PASS: an offline pain draft held the next load through replay, autosave and reload.',language);
  continue;
 }
 if(scenario==='decimal-target'){
  const before=writes;
  const target=entry.locator('.set-line').first().locator('.smart-set-fields input:not([type=range])').nth(2);
  await target.fill('7');
  await entry.waitForTimeout(1400);
  assert.equal(writes,before,'first digit must stay local');
  assert.ok(await target.evaluate(el=>el===document.activeElement));
  await waitForDraft(entry,async()=>{
   const {ownerId,active}=window.__sync.feed;
   return (await window.__drafts(ownerId,active.id)).some(d=>d.setIndex===0&&d.reviewTarget&&d.fields.targetRpe===7);
  });
  await entry.reload();await settled();
  await entry.locator('.unsaved-note').filter({hasText:he?'בדקו את יעד המאמץ':'Check the effort target'}).waitFor();
  await target.focus();await target.blur();await entry.waitForTimeout(1200);
  assert.equal(writes,before,'focus alone cannot confirm a recovered target');
  assert.equal(await target.inputValue(),'7');
  await target.fill(he?'7,5':'7.5');await target.press('Enter');
  await entry.waitForFunction(()=>!window.__sync.busy&&window.__sync.feed.active?.items[0].targetRpe===7.5,null,{timeout:8000});
  const assigned=(await f.training.feed(client.userId)).active.items[0];
  assert.deepEqual(assigned.results.map((r,j)=>[assigned.targetRpes?.[j]??assigned.targetRpe,r.actualRpe??null,r.done]),Array(3).fill([7.5,null,false]));
  assert.equal(writes,before+1);
  await newContext.close();
  console.log('PASS: interrupted first target recovered locally and assigned one confirmed decimal to all sets.',language);
  continue;
 }
 if(scenario==='resized'){
  // An untouched set-count edit must not switch a shared target to per-set mode.
  for(const [count,name] of [[2,he?'הסרת הסט האחרון שטרם תועד':'Remove last untouched set'],[3,he?'הוספת סט לאימון':'Add workout set']]){
   await entry.getByRole('button',{name,exact:true}).click();
   await entry.waitForFunction(n=>!window.__sync.busy&&window.__sync.feed.active.items[0].sets===n,count);
  }
  await entry.reload();await settled();
 }
 const beforeEntry=writes;
 let thirdEstimate;
 await newContext.setOffline(true);
 await entry.waitForFunction(()=>window.__sync.offline);
 for(const index of thirdQueued?[0,1,2]:[0,1]){
  const row=entry.locator('.set-line').nth(index),inputs=row.locator('.smart-set-fields input:not([type=range])');
  await inputs.first().fill(['100','96.375','95.125'][index]);
  if(!coached&&!index)await inputs.nth(2).fill('8');
  assert.equal(await inputs.nth(2).inputValue(),coached&&index?'7.5':'8');
  if(!coached&&interrupt&&index===1)await inputs.nth(2).fill('7.5');
  if(index===2)await inputs.nth(2).fill('9');
  await inputs.nth(3).fill(index===2?'8.5':'6');
  await row.locator('.set-save').click();
  await entry.waitForFunction(n=>window.__sync.queuedSets.length===n&&!window.__sync.busy,index+1);
  if(index<2&&(scenario==='independent'||coached)){
   const next=entry.locator('.set-line').nth(index+1);
   const preview=next.locator('[data-local-estimate][data-load-state="planned"]');
   await preview.waitFor({timeout:5000});
   assert.match(await preview.innerText(),he?/אומדן מקומי לפני סנכרון/:/Local estimate pending sync/);
   assert.equal(await preview.locator('button').count(),0);
   assert.equal(await next.locator('.smart-set-fields input:not([type=range])').first().inputValue(),'20');
   const estimate=await preview.locator('bdi').innerText();
   if(index===0)assert.equal(estimate,coached?'103.7037 kg':'105 kg');
   else thirdEstimate=estimate;
   assert.equal(writes,beforeEntry);
  }
 }
 assert.equal(writes,beforeEntry);
 if(interrupt){
  // Drop the penultimate receipt after the server commits the set.
  const committed=thirdQueued?2:1;
  let dropped=false;
  await entry.route('**/api/training',async route=>{
   if(dropped||route.request().method()!=='PATCH'||route.request().postDataJSON().setIndex!==committed-1)return route.continue();
   dropped=true;
   const response=await route.fetch();
   assert.equal(response.status(),200);
   await route.abort('failed');
  });
  await reconnectWithLostReceipt(entry,2);
  assert.equal(writes,beforeEntry+committed);
  assert.equal((await f.training.feed(client.userId)).active.completedSets,committed);
  await entry.reload();
 }else await newContext.setOffline(false);
 await settled();
 await entry.reload();await settled();
 const restored=(await f.training.feed(client.userId)).active;
 const [opening,manual,third]=restored.items[0].results;
 assert.equal(restored.completedSets,thirdQueued?3:2);assert.equal(restored.items[0].targetRpe,8);
 if(interrupt)assert.deepEqual(restored.items[0].targetRpes,[8,7.5,thirdQueued?9:8]);
 assert.deepEqual([opening.actualRpe,manual.weight,manual.weightSource,manual.actualRpe],[6,96.375,'manual',6]);
 if(thirdQueued)assert.deepEqual([third.weight,third.weightSource,third.actualRpe],[95.125,'manual',8.5]);
 else {assert.equal(third.weightSource,'automatic');assert.ok(third.weight>96.375);assert.equal(third.actualRpe,null);}
 if(scenario==='independent'||coached){
  const confirmed=new Intl.NumberFormat(he?'he-IL':'en-GB',{maximumFractionDigits:4}).format(third.weight);
  assert.equal(thirdEstimate,confirmed+' kg');
 }
 assert.equal(writes,beforeEntry+restored.completedSets);
 if(scenario==='retry'){
  // Keep the older workout unresolved while correcting the active set.
  assert.equal(await entry.evaluate(q=>window.__cache.queueWorkoutSet(q),historicalEdit),true);
  await entry.reload();
  await entry.waitForFunction(()=>window.__sync?.syncIssue&&!window.__sync.busy);
  const old=entry.locator('.dc-workout-sync-entry');
  assert.match(await old.innerText(),/57\.125 kg/);
  const second=entry.locator('.set-line').nth(1),next=entry.locator('.set-line').nth(2);
  const correct=async rpe=>{
   if(await second.locator('.set-entry-body').isHidden())await second.locator('.set-edit').click();
   const actual=second.locator('.smart-set-fields input:not([type=range])').nth(3);
   await actual.fill(String(rpe));
   await actual.blur();
   await entry.waitForFunction(n=>window.__sync.feed.active.items[0].results[1].actualRpe===n&&!window.__sync.busy,rpe,{timeout:10000});
  };
  await correct(9);
  assert.equal(await next.locator('[data-load-state]').getAttribute('data-load-state'),'automatic');
  assert.ok((await f.training.feed(client.userId)).active.items[0].results[2].weight<96.375);
  const override=next.locator('.smart-set-fields input:not([type=range])').first();
  await override.fill('94.375');await override.blur();
  await entry.waitForFunction(()=>window.__sync.feed.active.items[0].results[2].weight===94.375&&!window.__sync.busy,null,{timeout:10000});
  await correct(6);
  assert.equal(await next.locator('[data-load-state]').getAttribute('data-load-state'),'manual');
  const current=(await f.training.feed(client.userId)).active;
  assert.equal(current.items[0].results[2].weight,94.375);
  assert.equal(current.completedSets,2);
  assert.deepEqual(await entry.evaluate(()=>window.__cache.queuedWorkoutSets('client')),[historicalEdit]);
  assert.equal(writes,beforeEntry+restored.completedSets+3);
  console.log('PASS: an older conflict preserved active RPE autosave, automatic recalculation and manual override.',language);
 }
 await newContext.close();
 console.log(scenario,thirdQueued?'PASS: lost second receipt recovered three distinct targets and manual loads exactly once.':interrupt?'PASS: lost first receipt recovered distinct RPE targets, manual weight and next load without duplicates.':'PASS: new offline target inherited, manual second set saved once and third load recalculated.',language);
 }
 assert.deepEqual(errors,[]);console.log('PASS: actual workout UI + real IndexedDB, offline two sets, separate pending status, finish blocked, close/reopen + sequential sync, lost-response deduplication, CAS, synthetic visibility and persisted page restore with logout isolation.');
}finally{await browser?.close();await server?.close();for(const fn of cleanup)fn();}
