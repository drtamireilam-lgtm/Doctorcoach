// Synthetic-only browser/React + disposable D1 integration. The native bridge
// is simulated; this is not evidence of an OS permission or physical-device read.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {chromium,webkit,expect} from '@playwright/test';
import {activityStore} from '../lib/activity-store.ts';
import {CONSENT_REVISION} from '../lib/intake.ts';

const require=createRequire(import.meta.url),workerRequire=createRequire(require.resolve('wrangler/package.json'));
const {build}=workerRequire('esbuild'),{Miniflare}=workerRequire('miniflare');
const root=fileURLToPath(new URL('../',import.meta.url));
const bundle=await build({stdin:{contents:`import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {LanguageProvider} from './components/language-provider';
 import {ActivityDashboard} from './components/activity-dashboard';
 const fixtureRoot=createRoot(document.getElementById('root'));
 fixtureRoot.render(<LanguageProvider><ActivityDashboard clientId={new URLSearchParams(location.search).get('clientId')??undefined} expanded/></LanguageProvider>);
 window.addEventListener('synthetic-unmount',()=>fixtureRoot.unmount(),{once:true});`,resolveDir:root,loader:'tsx'},
 bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const server=createServer((req,res)=>{
 if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].text);}
 else if(req.url?.startsWith('/?')){res.setHeader('Content-Type','text/html;charset=utf-8');res.end('<!doctype html><html><body><p>Synthetic steps browser fixture only</p><div id="root"></div><script src="/fixture.js"></script></body></html>');}
 else {res.statusCode=404;res.end();}
});
const mf=new Miniflare({modules:true,script:'export default {fetch(){return new Response("synthetic local D1 only")}}',compatibilityDate:'2026-05-22',d1Databases:{DB:'synthetic-foreground-browser'}});
let browser;
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port,db=await mf.getD1Database('DB');
 // Only the synthetic activity schema is opened, never a remote database.
 for(const statement of (await readFile(new URL('../drizzle/0056_activity.sql',import.meta.url),'utf8')).split(';').map(s=>s.trim()).filter(Boolean))await db.prepare(statement).run();
 await db.prepare('CREATE TABLE user_consents(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,consent_id TEXT NOT NULL,revision TEXT NOT NULL,accepted INTEGER NOT NULL,created_at TEXT NOT NULL)').run();
 const grantConsent=async user=>{for(const id of ['terms','privacy','health','team'])await db.prepare('INSERT INTO user_consents VALUES(?,?,?,?,1,?)').bind(user.userId+'-'+id,user.userId,id,CONSENT_REVISION,'2026-01-01').run();};
 const store=activityStore(db),executablePath=process.env.CARDIO_CHROMIUM_PATH;
 const browserType=process.env.STEPS_FOREGROUND_BROWSER==='webkit'?webkit:chromium;
 browser=await browserType.launch({headless:true,...(executablePath?{executablePath}:{})});
 const osDay=(platform,steps)=>({date:'2026-10-25',timezone:'Asia/Jerusalem',startAt:'2026-10-24T21:00:00.000Z',endAt:'2026-10-25T22:00:00.000Z',observedAt:'2026-10-26T00:00:00.000Z',steps,partial:false,method:platform==='healthkit'?'healthkit_cumulative':'health_connect_aggregate',provenance:[platform==='healthkit'?'healthkit:platform-aggregate':'health-connect:platform-aggregate']});
 const scenarios=[
  {id:'apple-explicit-zero',platform:'healthkit',language:'en',status:'ok',days:[osDay('healthkit',0)]},
  {id:'android-explicit-zero',platform:'health_connect',language:'he',status:'ok',days:[osDay('health_connect',0)]},
  {id:'apple-unreadable',platform:'healthkit',language:'en',status:'no-readable-data',days:[osDay('healthkit',null)]},
  {id:'mixed-zone',platform:'healthkit',language:'he',status:'ok',days:[osDay('healthkit',0),{...osDay('healthkit',123),date:'2026-10-24',timezone:'UTC',startAt:'2026-10-24T00:00:00.000Z',endAt:'2026-10-25T00:00:00.000Z'}]},
  {id:'other-platform-failed',platform:'health_connect',language:'en',status:'permission-required',existing:true},
  {id:'online-retry',platform:'healthkit',language:'en',status:'ok',days:[osDay('healthkit',80)],existing:true,offlineRetry:true},
 ];
 for(const scenario of scenarios){
  const user={userId:'synthetic-'+scenario.id,email:scenario.id+'@example.test'},posts=[],errors=[],external=[];
  const {platform,language,status,days,existing,offlineRetry}=scenario;let failedSync=false;
  await grantConsent(user);
  if(existing){
   const c=(await store.mutate(user,{action:'connect',accountScope:user.userId,consent:true,platform:'healthkit',timezone:'Asia/Jerusalem'})).connection;
   await store.mutate(user,{action:'sync',accountScope:user.userId,connectionId:c.id,generation:c.generation,revision:1,timezone:'Asia/Jerusalem',days:[osDay('healthkit',123)]});
  }
  const before=await store.feed(user);
  const context=await browser.newContext({timezoneId:'America/Los_Angeles',viewport:{width:390,height:844}}),page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
  await page.addInitScript(({platform,status,days})=>{
   const send=raw=>{const request=typeof raw==='string'?JSON.parse(raw):raw;
    if(!['bind','connect','sync'].includes(request.command))return;
    const detail={requestId:request.requestId,accountScope:request.accountScope,platform,status:request.command==='bind'?'available':status,...(request.command!=='bind'&&days?{days:request.command==='connect'&&status==='ok'?days.map(d=>({...d,steps:d.steps===null?null:999})):days}:{})};
    queueMicrotask(()=>window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail})));
   };
   if(platform==='healthkit')window.webkit={messageHandlers:{doctorcoach:{postMessage:send}}};else window.doctorcoach={postMessage:send};
  },{platform,status,days});
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort();}return route.fallback();});
  await page.route(origin+'/api/activity',async route=>{
   let result,code=200;try{if(route.request().method()==='POST'){const body=route.request().postDataJSON();posts.push(body);
    if(offlineRetry&&body.action==='sync'&&!failedSync){failedSync=true;code=503;result={error:'Synthetic connection interruption'};}
    else result=await store.mutateForeground(user,body);
   }else result=await store.foregroundFeed(user);}catch(e){code=e.status??500;result={error:e.message};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(origin+'/?lang='+language);
  await page.waitForFunction(lang=>document.documentElement.lang===lang,language);
  assert.equal(await page.locator('.activity-card').getAttribute('dir'),language==='en'?'ltr':'rtl');
  assert.equal(await page.evaluate(()=>Intl.DateTimeFormat().resolvedOptions().timeZone),'America/Los_Angeles');
  if(existing)await page.getByRole('alert').waitFor(); // wrong-source or synthetic failed automatic read
  if(offlineRetry){
   assert.equal(posts.length,1);assert.deepEqual(await store.feed(user),before);
   // Wait for the rejected request's UI lock to clear before simulating the OS
   // online event; this is a fresh read, not persisted health payload replay.
   await page.locator('.activity-settings summary').click();
   await expect(page.getByRole('button',{name:'Sync now',exact:true})).toBeEnabled({timeout:12000});
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   await expect.poll(async()=> (await store.feed(user)).connection.revision,{timeout:12000}).toBe(before.connection.revision+1);
   await expect(page.getByRole('alert')).toHaveCount(0,{timeout:12000});
   const after=await store.feed(user);assert.equal(after.days.length,1);assert.equal(after.days[0].steps,80);
   assert.equal(posts.length,2);assert.deepEqual(posts[1],posts[0]);
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();
   console.log('Synthetic foreground browser + D1 passed: '+scenario.id);continue;
  }
  await page.locator('.activity-settings summary').click();
  await page.locator('.activity-consent input').check();
  const connect=page.getByRole('button',{name:language==='en'?'Connect health platform':'חיבור פלטפורמת הבריאות',exact:true});
  await connect.click();
  if(scenario.id==='mixed-zone')await page.getByRole('alert').waitFor();
  else if(existing)await page.getByText('Health permission required',{exact:true}).waitFor();
  else if(status==='ok')await page.getByText((platform==='healthkit'?'Apple Health':'Health Connect')+' · Asia/Jerusalem',{exact:true}).waitFor();
  else await page.getByText('No readable data; check permissions and sources',{exact:true}).waitFor();
  // Wait until the POST/read-status or sync has settled, including the
  // app-open effect triggered by the newly created connection id.
  if(!existing&&scenario.id!=='mixed-zone'){
   const operation=status==='ok'?'sync':'read-status';
   await expect.poll(()=>posts.some(p=>p.action===operation),{timeout:12000}).toBe(true);
  }
  await expect(connect).toBeEnabled({timeout:12000});
  const after=await store.feed(user);
  if(existing||scenario.id==='mixed-zone'){
   assert.deepEqual(posts,[],scenario.id+' must not change the old source');assert.deepEqual(after,before);
  }else{
   assert.equal(posts.filter(p=>p.action==='connect').length,1);
   assert.equal(posts.find(p=>p.action==='connect').timezone,'Asia/Jerusalem');assert.equal(after.connection.timezone,'Asia/Jerusalem');
   if(status==='ok'){
    assert.ok(posts.filter(p=>p.action==='sync').every(p=>p.timezone==='Asia/Jerusalem'&&p.days[0].steps===0));
    assert.equal(after.days.length,1);assert.equal(after.days[0].steps,0);
   }else{assert.ok(!posts.some(p=>p.action==='sync'));assert.equal(after.days.length,0);assert.equal(after.connection.lastSyncAt,null);}
  }
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();
  console.log('Synthetic foreground browser + D1 passed: '+scenario.id);
 }
 // Recovery can arrive *before* an interrupted sync settles. Hold the first
 // POST open while sending several visibility/online events. The app must
 // subsequently read again, not replay the captured payload or increment a
 // revision twice. Withdrawal of collection consent must stop the fresh read.
 for(const platform of ['healthkit','health_connect'])for(const revoked of [false,true]){
  const label=platform+'-'+(revoked?'revoked':'retry');
  const user={userId:'synthetic-inflight-online-'+label,email:label+'@example.test'};
  const day=osDay(platform,123);await grantConsent(user);
  const c=(await store.mutate(user,{action:'connect',accountScope:user.userId,consent:true,platform,timezone:day.timezone})).connection;
  const before=await store.mutate(user,{action:'sync',accountScope:user.userId,connectionId:c.id,generation:c.generation,revision:1,timezone:day.timezone,days:[day]});
  const context=await browser.newContext(),page=await context.newPage(),posts=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
  let arrived,release;const firstPost=new Promise(resolve=>{arrived=resolve;}),hold=new Promise(resolve=>{release=resolve;});
  await page.addInitScript(({platform,day})=>{
   window.syntheticReads=0;
   const send=raw=>{const request=typeof raw==='string'?JSON.parse(raw):raw;
    if(!['bind','sync'].includes(request.command))return;
    const reads=request.command==='sync'?++window.syntheticReads:0;
    const detail={requestId:request.requestId,accountScope:request.accountScope,platform,status:reads?'ok':'available',...(reads?{days:[{...day,steps:reads===1?80:93,observedAt:'2026-10-26T00:0'+Math.min(reads,9)+':00.000Z'}]}:{})};
    queueMicrotask(()=>window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail})));
   };
   if(platform==='healthkit')window.webkit={messageHandlers:{doctorcoach:{postMessage:send}}};else window.doctorcoach={postMessage:send};
  },{platform,day});
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.fallback():route.abort());
  await page.route(origin+'/api/activity',async route=>{
   let result,code=200;
   try{
    if(route.request().method()==='POST'){
     const body=route.request().postDataJSON();posts.push(body);
     if(posts.length===1){arrived();await hold;code=503;result={error:'Synthetic in-flight connection interruption'};}
     else result=await store.mutateForeground(user,body);
    }else result=await store.foregroundFeed(user);
   }catch(e){code=e.status??500;result={error:e.message};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(result)});
  });
  try{
   await page.goto(origin+'/?lang=en');
   await expect.poll(()=>posts.length,{timeout:12000}).toBe(1);await firstPost;
   await page.evaluate(()=>{for(let i=0;i<4;i++){window.dispatchEvent(new Event('online'));document.dispatchEvent(new Event('visibilitychange'));}});
   assert.equal(await page.evaluate(()=>window.syntheticReads),1);
   if(revoked)await db.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").bind(user.userId).run();
   release();
   if(revoked){
    await expect(page.getByText('Step collection paused. Update the app consents in My File. Previous data is retained.')).toBeVisible({timeout:12000});
    assert.equal(await page.evaluate(()=>window.syntheticReads),1);assert.equal(posts.length,1);
    assert.deepEqual(await store.feed(user),before);
   }else{
    await expect.poll(async()=> (await store.feed(user)).connection.revision,{timeout:12000}).toBe(before.connection.revision+1);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page.locator('.activity-settings summary').click();
    await expect(page.getByRole('button',{name:'Sync now',exact:true})).toBeEnabled();
    const after=await store.feed(user);
    assert.equal(await page.evaluate(()=>window.syntheticReads),2);assert.equal(posts.length,2);
    assert.equal(posts[0].days[0].steps,80);assert.equal(posts[1].days[0].steps,93);
    assert.equal(posts[0].revision,posts[1].revision);
    assert.equal(after.days.length,1);assert.equal(after.days[0].steps,93);
   }
   assert.deepEqual(errors,[]);
   console.log('Synthetic in-flight recovery browser + D1 passed: '+label);
  }finally{release();await context.close();}
 }
 // The same mounted page can observe a different authenticated account or
 // an expired session. Consent, draft preferences and prior private data
 // must not carry over, even when both goals have the same version.
 for(const transition of ['account-switch','session-expiry','permission-loss','stale-account-post']){
  const first={userId:'synthetic-first-'+transition,email:'first-'+transition+'@example.test'};
  const second={userId:'synthetic-second-'+transition,email:'second-'+transition+'@example.test'};
  for(const [u,target] of [[first,1234],[second,5678]]){await grantConsent(u);await store.mutate(u,{action:'goal',accountScope:u.userId,dailyTarget:target,weeklyTarget:null,version:0});}
  const historical=osDay('healthkit',4321);
  const c=(await store.mutate(first,{action:'connect',accountScope:first.userId,consent:true,platform:'healthkit',timezone:historical.timezone})).connection;
  await store.mutate(first,{action:'sync',accountScope:first.userId,connectionId:c.id,generation:c.generation,revision:1,timezone:historical.timezone,days:[historical]});
  let user=first,denied=0;const posts=[],errors=[],native=[];
  const context=await browser.newContext(),page=await context.newPage();
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
  await page.addInitScript(day=>{window.webkit={messageHandlers:{doctorcoach:{postMessage(request){
   window.dispatchEvent(new CustomEvent('synthetic-native-command',{detail:request}));
   if(['bind','sync'].includes(request.command))queueMicrotask(()=>window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:{
    requestId:request.requestId,accountScope:request.accountScope,platform:'healthkit',status:request.command==='bind'?'available':'ok',...(request.command==='sync'?{days:[day]}:{})
   }})));
  }}}};},historical);
  await page.exposeFunction('syntheticRecordNative',request=>native.push(request));
  await page.addInitScript(()=>window.addEventListener('synthetic-native-command',event=>window.syntheticRecordNative(event.detail)));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.fallback():route.abort());
  await page.route(origin+'/api/activity',async route=>{
   let result,code=200;
   if(denied){code=denied;result={error:'Synthetic access ended'};}
   else try{if(route.request().method()==='POST'){const body=route.request().postDataJSON();posts.push(body);result=await store.mutateForeground(user,body);}else result=await store.foregroundFeed(user);}
   catch(e){code=e.status??500;result={error:e.message};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(origin+'/?lang=en');await page.locator('.activity-settings summary').click();
  const consent=page.locator('.activity-consent input'),goal=page.getByLabel('Daily steps target (optional)'),connect=page.getByRole('button',{name:'Connect health platform',exact:true});
  await expect(goal).toHaveValue('1234');
  await expect(page.getByRole('cell',{name:'4,321',exact:true})).toBeVisible();
  await expect.poll(()=>posts.filter(p=>p.action==='sync').length).toBe(1);
  await expect(consent).toBeEnabled();
  const before=await store.feed(first),beforePosts=posts.length,beforeNative=native.filter(n=>n.command==='sync'||n.command==='connect').length;
  await consent.check();await goal.fill('9999');
  await page.getByLabel('Coach account email').fill('synthetic-draft@example.test');
  await expect(connect).toBeEnabled();
  if(transition!=='account-switch'){
   if(transition==='stale-account-post'){
    user=second;await page.getByRole('button',{name:'Save goal',exact:true}).click();
   }else{
    if(transition==='permission-loss'){
     // Actual backend consent withdrawal, not a mocked HTTP denial. The
     // next visible refresh must stop before requesting any native read.
     await db.prepare("UPDATE user_consents SET accepted=0 WHERE user_id=? AND consent_id='health'").bind(first.userId).run();
     await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    }else{denied=401;await page.getByRole('button',{name:'Refresh data'}).click();}
   }
   if(transition==='permission-loss'){
    await expect(page.getByText('Step collection paused. Update the app consents in My File. Previous data is retained.')).toBeVisible();
    await expect(goal).toBeVisible();
    await expect(page.getByRole('cell',{name:'4,321',exact:true})).toBeVisible();
    await expect(consent).not.toBeChecked();await expect(connect).toBeDisabled();
    assert.equal(native.filter(n=>n.command==='sync'||n.command==='connect').length,beforeNative);
   }else{
   await page.getByRole('alert').waitFor();
   await expect(goal).toHaveCount(0);
   await expect(page.getByRole('cell',{name:'4,321',exact:true})).toHaveCount(0);
   await expect(page.getByLabel('Coach account email')).toHaveCount(0);
   await expect(consent).not.toBeChecked();
   await expect(connect).toBeDisabled();
   }
  }
  user=second;denied=0;
  await page.getByRole('button',{name:'Refresh data'}).click();
  await expect(goal).toHaveValue('5678');
  await expect(page.getByRole('cell',{name:'4,321',exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Coach account email')).toHaveValue('');
  await expect(consent).not.toBeChecked();await expect(connect).toBeDisabled();
  await expect.poll(()=>native.some(n=>n.command==='invalidate'&&n.accountScope===first.userId)).toBe(true);
  assert.equal(posts.length,beforePosts+(transition==='stale-account-post'?1:0));
  if(transition==='stale-account-post'){assert.equal(posts.at(-1).accountScope,first.userId);assert.equal(posts.at(-1).dailyTarget,9999);}
  assert.deepEqual(await store.feed(first),before);assert.equal((await store.feed(second)).goal.dailyTarget,5678);
  assert.deepEqual(errors,[]);await context.close();
  console.log('Synthetic account isolation browser + D1 passed: '+transition);
 }
 // Simulate a status change while the native reader is awaiting its result.
 // The real public store must reject the captured old version; the UI must
 // not rebase that measurement or overwrite the separately persisted state.
 {
  const user={userId:'synthetic-delayed-observation',email:'delayed@example.test'},day=osDay('healthkit',123);
  await grantConsent(user);
  const c=(await store.mutate(user,{action:'connect',accountScope:user.userId,consent:true,platform:'healthkit',timezone:day.timezone})).connection;
  const saved=await store.mutate(user,{action:'sync',accountScope:user.userId,connectionId:c.id,generation:c.generation,revision:1,timezone:day.timezone,days:[day]});
  const context=await browser.newContext(),page=await context.newPage(),posts=[];
  let transitioned=false;
  await page.exposeFunction('syntheticBeforeReadReply',async()=>{
   if(transitioned)return;transitioned=true;
   await store.mutateForeground(user,{action:'read-status',accountScope:user.userId,connectionId:c.id,generation:c.generation,version:saved.connection.version,status:'no-readable-data'});
  });
  await page.addInitScript(day=>{window.webkit={messageHandlers:{doctorcoach:{async postMessage(request){
   if(!['bind','sync'].includes(request.command))return;
   if(request.command==='sync')await window.syntheticBeforeReadReply();
   window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:{requestId:request.requestId,accountScope:request.accountScope,platform:'healthkit',status:request.command==='bind'?'available':'ok',...(request.command==='sync'?{days:[{...day,steps:999}]}:{})}}));
  }}}};},day);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.fallback():route.abort());
  await page.route(origin+'/api/activity',async route=>{
   let result,code=200;
   try{if(route.request().method()==='POST'){const body=route.request().postDataJSON();posts.push(body);result=await store.mutateForeground(user,body);}else result=await store.foregroundFeed(user);}
   catch(e){code=e.status??500;result={error:e.message};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(origin+'/?lang=en');
  await expect(page.getByRole('alert')).toContainText('Activity read version changed');
  assert.equal(posts.length,1);assert.equal(posts[0].version,saved.connection.version);
  const changed=await store.feed(user);assert.equal(changed.connection.status,'no-readable-data');
  assert.equal(changed.connection.revision,1);assert.deepEqual(changed.days,saved.days);
  await page.locator('.activity-settings summary').click();
  await expect(page.getByRole('button',{name:'Sync now',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Sync now',exact:true}).click();
  await expect.poll(async()=> (await store.feed(user)).connection.revision).toBe(2);
  assert.equal(posts[1].version,changed.connection.version);assert.equal((await store.feed(user)).days[0].steps,999);
  await context.close();console.log('Synthetic foreground browser + D1 passed: delayed read version, fresh explicit retry');
 }
 // Actual React cleanup aborts an in-progress bridge request. Both
 // synthetic wrapper surfaces must get only its exact cancellation tuple;
 // a late reply cannot result in an activity POST or a new revision.
 for(const platform of ['healthkit','health_connect']){
  const user={userId:'synthetic-abort-'+platform,email:'abort-'+platform+'@example.test'},day=osDay(platform,2345);
  await grantConsent(user);
  const c=(await store.mutate(user,{action:'connect',accountScope:user.userId,consent:true,platform,timezone:day.timezone})).connection;
  await store.mutate(user,{action:'sync',accountScope:user.userId,connectionId:c.id,generation:c.generation,revision:1,timezone:day.timezone,days:[day]});
  const before=await store.feed(user),context=await browser.newContext(),page=await context.newPage(),posts=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({platform,day})=>{
   window.syntheticCommands=[];
   const send=raw=>{
    const request=typeof raw==='string'?JSON.parse(raw):raw;
    window.syntheticCommands.push(request);
    const reply=()=>window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:{
     requestId:request.requestId,accountScope:request.accountScope,platform,status:request.command==='bind'?'available':'ok',
     ...(request.command==='sync'?{days:[{...day,steps:9876}]}:{})
    }}));
    if(request.command==='bind')queueMicrotask(reply);
    if(request.command==='sync')window.syntheticLateReply=reply;
   };
   if(platform==='healthkit')window.webkit={messageHandlers:{doctorcoach:{postMessage:send}}};else window.doctorcoach={postMessage:send};
  },{platform,day});
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.fallback():route.abort());
  await page.route(origin+'/api/activity',async route=>{
   let result,code=200;
   try{if(route.request().method()==='POST'){const body=route.request().postDataJSON();posts.push(body);result=await store.mutateForeground(user,body);}else result=await store.foregroundFeed(user);}
   catch(e){code=e.status??500;result={error:e.message};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(origin+'/?lang=en');
  await page.waitForFunction(()=>window.syntheticCommands.some(x=>x.command==='sync'));
  const read=await page.evaluate(()=>window.syntheticCommands.find(x=>x.command==='sync'));
  await page.evaluate(()=>window.dispatchEvent(new Event('synthetic-unmount')));
  await page.waitForFunction(()=>window.syntheticCommands.some(x=>x.command==='invalidate'));
  const commands=await page.evaluate(()=>window.syntheticCommands);
  assert.deepEqual(commands.filter(x=>x.command==='cancel'),[{command:'cancel',requestId:read.requestId,accountScope:user.userId}]);
  assert.equal(commands.filter(x=>x.command==='sync').length,1);
  await page.evaluate(()=>window.syntheticLateReply());
  await expect(page.locator('.activity-card')).toHaveCount(0);
  assert.deepEqual(posts,[]);assert.deepEqual(await store.feed(user),before);assert.deepEqual(errors,[]);
  await context.close();console.log('Synthetic foreground exact abort + late reply + D1 passed: '+platform);
 }

 // A foreground browser read is not a background grant. Model both native
 // message surfaces with a held reply, then hide/offline the page. Even a
 // synthetic late success must not dispatch a POST. Real D1 is unchanged
 // until recovery obtains a fresh, independently authenticated observation.
 for(const platform of ['healthkit','health_connect'])for(const interruption of ['hidden','offline','missed-event']){
  const label=platform+'-'+interruption,user={userId:'synthetic-pause-'+label,email:label+'@example.test'},day=osDay(platform,2345);
  await grantConsent(user);
  const c=(await store.mutate(user,{action:'connect',accountScope:user.userId,consent:true,platform,timezone:day.timezone})).connection;
  await store.mutate(user,{action:'sync',accountScope:user.userId,connectionId:c.id,generation:c.generation,revision:1,timezone:day.timezone,days:[day]});
  const before=await store.feed(user),context=await browser.newContext(),page=await context.newPage(),posts=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
  await page.addInitScript(({platform,day})=>{
   window.syntheticVisible=true;window.syntheticOnline=true;window.syntheticCommands=[];window.syntheticReads=[];
   Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.syntheticVisible?'visible':'hidden'});
   Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.syntheticOnline});
   const send=raw=>{
    const request=typeof raw==='string'?JSON.parse(raw):raw;
    window.syntheticCommands.push(request);
    const reply=steps=>window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:{
     requestId:request.requestId,accountScope:request.accountScope,platform,status:request.command==='bind'?'available':'ok',
     ...(request.command==='sync'?{days:[{...day,steps}]}:{})
    }}));
    if(request.command==='bind')queueMicrotask(()=>reply());
    if(request.command==='sync')window.syntheticReads.push(reply);
   };
   if(platform==='healthkit')window.webkit={messageHandlers:{doctorcoach:{postMessage:send}}};else window.doctorcoach={postMessage:send};
  },{platform,day});
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.fallback():route.abort());
  await page.route(origin+'/api/activity',async route=>{
   let result,code=200;
   try{if(route.request().method()==='POST'){const body=route.request().postDataJSON();posts.push(body);result=await store.mutateForeground(user,body);}else result=await store.foregroundFeed(user);}
   catch(e){code=e.status??500;result={error:e.message};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(result)});
  });
  try{
   await page.goto(origin+'/?lang=en');
   await page.waitForFunction(()=>window.syntheticReads.length===1);
   const read=await page.evaluate(()=>window.syntheticCommands.find(x=>x.command==='sync'));
   await page.evaluate(kind=>{
    if(kind==='offline'){window.syntheticOnline=false;window.dispatchEvent(new Event('offline'));}
    else{window.syntheticVisible=false;if(kind==='hidden')document.dispatchEvent(new Event('visibilitychange'));}
   },interruption);
   if(interruption!=='missed-event'){
    await page.waitForFunction(()=>window.syntheticCommands.some(x=>x.command==='cancel'));
    assert.deepEqual(await page.evaluate(()=>window.syntheticCommands.filter(x=>x.command==='cancel')),[{command:'cancel',requestId:read.requestId,accountScope:user.userId}]);
   }
   await page.evaluate(()=>window.syntheticReads[0](9876));
   await expect(page.getByRole('button',{name:'Refresh data'})).toBeEnabled();
   assert.deepEqual(posts,[]);assert.deepEqual(await store.feed(user),before);
   await page.evaluate(kind=>{
    window.syntheticOnline=true;window.syntheticVisible=true;
    if(kind==='offline')window.dispatchEvent(new Event('online'));else document.dispatchEvent(new Event('visibilitychange'));
   },interruption);
   await page.waitForFunction(()=>window.syntheticReads.length>=2);
   const resumed=await page.evaluate(()=>window.syntheticCommands.filter(x=>x.command==='sync')[1]);
   assert.notEqual(resumed.requestId,read.requestId);
   await page.evaluate(()=>window.syntheticReads[1](2468));
   // Wait for the actual acknowledged UI result before reading the store:
   // its source fence correctly rejects a read concurrent with a revision.
   await expect(page.getByRole('cell',{name:'2,468',exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'Refresh data'})).toBeEnabled();
   await expect(page.getByRole('alert')).toHaveCount(0);
   assert.equal(posts.length,1);assert.equal(posts[0].days[0].steps,2468);
   const after=await store.feed(user);assert.equal(after.connection.revision,before.connection.revision+1);
   assert.equal(after.days.length,1);assert.equal(after.days[0].steps,2468);
   assert.deepEqual(errors,[]);
   console.log('Synthetic hidden/offline foreground fence + fresh D1 observation passed: '+label);
  }finally{await context.close();}
 }
 // OS permission UI may hide the page without invalidating an explicit
 // connect. A reply received while hidden is still unusable for consent,
 // source creation or data upload. An explicit visible retry can succeed.
 for(const platform of ['healthkit','health_connect']){
  const user={userId:'synthetic-connect-pause-'+platform,email:'connect-pause-'+platform+'@example.test'},day=osDay(platform,1234);
  await grantConsent(user);
  const context=await browser.newContext(),page=await context.newPage(),posts=[],errors=[];
  let gets=0;page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
  await page.addInitScript(({platform,day})=>{
   window.syntheticVisible=true;window.syntheticCommands=[];window.syntheticPrompts=[];
   Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.syntheticVisible?'visible':'hidden'});
   const send=raw=>{
    const request=typeof raw==='string'?JSON.parse(raw):raw;
    window.syntheticCommands.push(request);
    const reply=()=>window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:{
     requestId:request.requestId,accountScope:request.accountScope,platform,status:request.command==='bind'?'available':'ok',
     ...(request.command==='connect'||request.command==='sync'?{days:[day]}:{})
    }}));
    if(request.command==='connect')window.syntheticPrompts.push(reply);
    else if(request.command==='bind'||request.command==='sync')queueMicrotask(reply);
   };
   if(platform==='healthkit')window.webkit={messageHandlers:{doctorcoach:{postMessage:send}}};else window.doctorcoach={postMessage:send};
  },{platform,day});
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.fallback():route.abort());
  await page.route(origin+'/api/activity',async route=>{
   let result,code=200;
   try{if(route.request().method()==='POST'){const body=route.request().postDataJSON();posts.push(body);result=await store.mutateForeground(user,body);}else{gets++;result=await store.foregroundFeed(user);}}
   catch(e){code=e.status??500;result={error:e.message};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(result)});
  });
  try{
   await page.goto(origin+'/?lang=en');await page.locator('.activity-settings summary').click();
   const consent=page.locator('.activity-consent input'),connect=page.getByRole('button',{name:'Connect health platform',exact:true});
   await expect(consent).toBeEnabled();await consent.check();await connect.click();
   await page.waitForFunction(()=>window.syntheticPrompts.length===1);
   await page.evaluate(()=>{window.syntheticVisible=false;document.dispatchEvent(new Event('visibilitychange'));});
   assert.equal(await page.evaluate(()=>window.syntheticCommands.some(x=>x.command==='cancel')),false);
   await page.evaluate(()=>window.syntheticPrompts[0]());
   await expect(page.getByRole('button',{name:'Refresh data'})).toBeEnabled();
   assert.deepEqual(posts,[]);assert.equal((await store.feed(user)).connection,null);
   const priorGets=gets;await page.evaluate(()=>{window.syntheticVisible=true;document.dispatchEvent(new Event('visibilitychange'));});
   await expect.poll(()=>gets).toBeGreaterThan(priorGets);await expect(connect).toBeEnabled();await connect.click();
   await page.waitForFunction(()=>window.syntheticPrompts.length===2);
   await page.evaluate(()=>window.syntheticPrompts[1]());
   await expect(page.getByRole('cell',{name:'1,234',exact:true})).toBeVisible();
   await expect(page.getByRole('button',{name:'Refresh data'})).toBeEnabled();
   await expect(page.getByRole('alert')).toHaveCount(0);
   assert.deepEqual(posts.map(p=>p.action),['connect','sync']);
   const after=await store.feed(user);assert.equal(after.connection.revision,1);assert.equal(after.days[0].steps,1234);assert.deepEqual(errors,[]);
   console.log('Synthetic explicit permission UI hidden-result rejection + fresh connect passed: '+platform);
  }finally{await context.close();}
 }

 // Real browser parsing and local D1 recovery for contradictory day windows.
 // The first read is deliberately shifted; the second models a runtime
 // whose server tzdb rejects a browser-valid window (synthetic HTTP 400).
 // Only the third fresh read is committed; no relabelling or replay.
 for(const [platform,language] of [['healthkit','en'],['health_connect','he']]){
  const user={userId:'synthetic-window-'+platform,email:'window-'+platform+'@example.test'};
  const savedDay=osDay(platform,123),valid=osDay(platform,3456);
  const shifted={...valid, startAt:'2026-10-24T22:00:00.000Z',endAt:'2026-10-25T23:00:00.000Z',steps:9999};
  await grantConsent(user);
  const c=(await store.mutate(user,{action:'connect',accountScope:user.userId,consent:true,platform,timezone:savedDay.timezone})).connection;
  await store.mutate(user,{action:'sync',accountScope:user.userId,connectionId:c.id,generation:c.generation,revision:1,timezone:savedDay.timezone,days:[savedDay]});
  const before=await store.feed(user),context=await browser.newContext(),page=await context.newPage(),posts=[],errors=[];
  let rejectServer=true;page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({platform,shifted,valid})=>{
   window.syntheticRead=shifted;
   const send=raw=>{
    const request=typeof raw==='string'?JSON.parse(raw):raw;
    if(!['bind','sync'].includes(request.command))return;
    const reply={requestId:request.requestId,accountScope:request.accountScope,platform,status:request.command==='bind'?'available':'ok',
      ...(request.command==='sync'?{days:[window.syntheticRead]}:{})};
    queueMicrotask(()=>window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail:reply})));
   };
   window.syntheticAlign=()=>{window.syntheticRead=valid;};
   if(platform==='healthkit')window.webkit={messageHandlers:{doctorcoach:{postMessage:send}}};else window.doctorcoach={postMessage:send};
  },{platform,shifted,valid});
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.fallback():route.abort());
  await page.route(origin+'/api/activity',async route=>{
   let result,code=200;
   try{if(route.request().method()==='POST'){
    const body=route.request().postDataJSON();posts.push(body);
    if(rejectServer){code=400;result={error:'Invalid local day window'};}
    else result=await store.mutateForeground(user,body);
   }else result=await store.foregroundFeed(user);}catch(e){code=e.status??500;result={error:e.message};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(origin+'/?lang='+language);
  await page.waitForFunction(lang=>document.documentElement.lang===lang,language);
  await page.locator('.activity-settings summary').click();
  const sync=page.getByRole('button',{name:language==='en'?'Sync now':'סנכרון עכשיו',exact:true});
  const errorText=language==='en'?'The device and app may use different timezone rules. No new steps were saved. Update the system and try syncing again.':'ייתכן שכללי אזור הזמן במכשיר ובאפליקציה שונים. צעדים חדשים לא נשמרו. עדכנו את המערכת ונסו לסנכרן שוב.';
  const statusText=language==='en'?'Day boundaries could not be verified':'לא ניתן לאמת את גבולות היום';
  await expect(page.getByRole('alert')).toHaveText(errorText);
  const previousSync=await page.locator('.activity-card small').textContent();
  await expect(page.locator('.activity-card .care-pill')).toHaveText(statusText);
  await expect(sync).toBeEnabled();
  assert.deepEqual(posts,[]);assert.deepEqual(await store.feed(user),before);
  await expect(page.getByRole('cell',{name:'123',exact:true})).toBeVisible();
  await expect(page.getByRole('cell',{name:'9,999',exact:true})).toHaveCount(0);
  await page.evaluate(()=>window.syntheticAlign());
  await sync.click();
  await expect(page.getByRole('alert')).toHaveText(errorText);await expect(sync).toBeEnabled();
  assert.equal(posts.length,1);assert.deepEqual(await store.feed(user),before);
  assert.equal(await page.locator('.activity-card small').textContent(),previousSync);
  rejectServer=false;
  await sync.click();
  await expect.poll(async()=> (await store.feed(user)).connection.revision).toBe(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('cell',{name:'3,456',exact:true})).toBeVisible();
  assert.equal(posts.length,2);assert.deepEqual(posts[1],posts[0]);assert.deepEqual(errors,[]);
  assert.equal((await store.feed(user)).days[0].steps,3456);
  await context.close();console.log('Synthetic foreground timezone rejection + fresh recovery browser + D1 passed: '+platform);
 }
 // Browser-only mode must keep its native control disabled and revalidate
 // private historical data even though no native sync can run.
 {
  const user={userId:'synthetic-pwa',email:'pwa@example.test'},day=osDay('health_connect',2222);
  await grantConsent(user);
  const c=(await store.mutate(user,{action:'connect',accountScope:user.userId,consent:true,platform:'health_connect',timezone:day.timezone})).connection;
  await store.mutate(user,{action:'sync',accountScope:user.userId,connectionId:c.id,generation:c.generation,revision:1,timezone:day.timezone,days:[day]});
  const before=await store.feed(user),context=await browser.newContext(),page=await context.newPage();
  let denied=false,posts=0,race=false;
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.fallback():route.abort());
  await page.route(origin+'/api/activity',async route=>{
   if(route.request().method()==='POST')++posts;
   let code=200,result;
   try{
    if(denied){code=401;result={error:'Synthetic expired browser session'};}
    else if(race){
     race=false;
     const raced=activityStore({prepare(query){
      const st=db.prepare(query);
      if(query.startsWith('SELECT payload_json FROM activity_step_days'))return {bind(...args){const bound=st.bind(...args);return {async all(){
       const rows=await bound.all();
       await store.mutateForeground(user,{action:'sync',accountScope:user.userId,connectionId:c.id,generation:c.generation,version:before.connection.version,revision:2,timezone:day.timezone,days:[{...day,steps:3333}]});
       return rows;
      }};}};
      return st;
     }});
     result=await raced.foregroundFeed(user);
    }else result=await store.foregroundFeed(user);
   }catch(e){code=e.status??500;result={error:e.message};}
   await route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(result)});
  });
  await page.goto(origin+'/?lang=en');await page.locator('.activity-settings summary').click();
  await expect(page.getByRole('cell',{name:'2,222',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Connect health platform',exact:true})).toBeDisabled();
  await expect(page.getByText('Automatic sync requires the DoctorCoach mobile app on a supported device. The browser cannot read Apple Health or Health Connect.')).toBeVisible();
  // Source changes during the actual D1 read: stale owner data and consent
  // must disappear on the exact conflict, then recover from a fresh GET.
  race=true;await page.getByRole('button',{name:'Refresh data'}).click();
  await expect(page.getByRole('alert')).toHaveText('The steps source changed while loading. Refresh the data before continuing.');
  await expect(page.getByRole('cell',{name:'2,222',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Refresh data'}).click();await expect(page.getByRole('cell',{name:'3,333',exact:true})).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const after=await store.feed(user);assert.equal(after.connection.revision,2);
  denied=true;await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.getByRole('alert').waitFor();await expect(page.getByRole('cell',{name:'3,333',exact:true})).toHaveCount(0);
  assert.equal(posts,0);assert.deepEqual(await store.feed(user),after);await context.close();
  console.log('Synthetic PWA exact-source conflict and session access revalidation browser + D1 passed');
 }
 // A coach cannot use stale shared totals as an offline cache. This isolated
 // synthetic API fixture intentionally delays a response and then models 503,
 // offline, hidden and revoked access; no native bridge or actual trainee.
 for(const language of ['he','en']){
  const context=await browser.newContext(),page=await context.newPage(),errors=[],external=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   window.syntheticOnline=true;window.syntheticVisible=true;
   Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.syntheticOnline});
   Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.syntheticVisible?'visible':'hidden'});
   window.setSyntheticOnline=value=>{window.syntheticOnline=value;window.dispatchEvent(new Event(value?'online':'offline'));};
   window.setSyntheticVisible=value=>{window.syntheticVisible=value;document.dispatchEvent(new Event('visibilitychange'));};
  });
  const day=osDay('healthkit',4321),fixture={accountScope:'synthetic-coach',connection:null,days:[day],goal:{dailyTarget:9999,weeklyTarget:null,version:1},goals:[],shares:[],summary:{today:4321,weeklyAverage:4321,observedDays:1}};
  let code=200,gate=null,gets=0,posts=0;
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort();}return route.fallback();});
  await page.route(url=>url.origin===origin&&url.pathname==='/api/activity',async route=>{
   const request=route.request();
   if(request.method()==='POST'){posts++;assert.equal(request.postDataJSON().clientId,'synthetic-trainee');}
   else{gets++;assert.equal(new URL(request.url()).searchParams.get('clientId'),'synthetic-trainee');}
   const reply=code;if(gate)await gate;
   // The browser may have aborted this exact request while the server was
   // pending. A late successful response must not rehydrate private state.
   try{await route.fulfill({status:reply,contentType:'application/json',body:JSON.stringify(reply===200?fixture:{error:'Synthetic authorization unavailable'})});}
   catch(e){if(!/closed|cancel|abort/i.test(String(e)))throw e;}
  });
  await page.goto(origin+'/?lang='+language+'&clientId=synthetic-trainee');
  const cell=page.getByRole('cell',{name:'4,321',exact:true});
  const refresh=page.getByRole('button',{name:language==='en'?'Refresh data':'רענון נתונים',exact:true});
  const shareStatus=page.getByText(language==='en'?'Shared step access is not currently verified':'גישה לצעדים משותפים אינה מאומתת כרגע',{exact:true});
  await expect(cell).toBeVisible();await expect(refresh).toBeEnabled();
  const assertHidden=async()=>{await expect(cell).toHaveCount(0);await expect(shareStatus).toBeVisible();await expect(page.locator('.activity-step-total strong')).toHaveText('—');await expect(page.locator('.activity-goals')).toHaveCount(0);};
  let release;code=503;gate=new Promise(resolve=>{release=resolve;});
  const pending=page.waitForRequest(r=>r.url().includes('/api/activity?clientId='));
  await refresh.click();await pending;await assertHidden();
  gate=null;release();await expect(page.getByRole('alert')).toBeVisible();await assertHidden();await expect(refresh).toBeEnabled();
  code=200;await page.evaluate(()=>window.setSyntheticOnline(true));await expect(cell).toBeVisible();
  // A pending successful GET belongs to the retired view after going offline.
  gate=new Promise(resolve=>{release=resolve;});
  const late=page.waitForRequest(r=>r.url().includes('/api/activity?clientId='));
  await refresh.click();await late;await page.evaluate(()=>window.setSyntheticOnline(false));await assertHidden();
  gate=null;release();await expect(refresh).toBeEnabled();await assertHidden();
  code=403;await page.evaluate(()=>window.setSyntheticOnline(true));
  await expect(page.getByRole('alert')).toBeVisible();await assertHidden();
  code=200;await refresh.click();await expect(cell).toBeVisible();
  await page.evaluate(()=>window.setSyntheticVisible(false));await assertHidden();
  const prior=gets;await page.evaluate(()=>window.setSyntheticVisible(true));await expect(cell).toBeVisible();assert.ok(gets>prior);
  // A goal write racing with permission revocation must also discard totals.
  code=409;
  const save=page.getByRole('button',{name:language==='en'?'Save goal':'שמירת יעד',exact:true});
  await save.click();await expect(page.getByRole('alert')).toBeVisible();await assertHidden();assert.equal(posts,1);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);await context.close();
  console.log('Synthetic shared steps browser privacy lifecycle passed: '+language);
 }
}finally{await browser?.close();await mf.dispose();if(server.listening)await new Promise(resolve=>server.close(resolve));}
