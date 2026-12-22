// Synthetic-only browser/React + disposable D1 integration. The native bridge
// is simulated; this is not evidence of an OS permission or physical-device read.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {chromium,webkit,expect} from '@playwright/test';
import {activityStore} from '../lib/activity-store.ts';

const require=createRequire(import.meta.url),workerRequire=createRequire(require.resolve('wrangler/package.json'));
const {build}=workerRequire('esbuild'),{Miniflare}=workerRequire('miniflare');
const root=fileURLToPath(new URL('../',import.meta.url));
const bundle=await build({stdin:{contents:`import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {LanguageProvider} from './components/language-provider';
 import {ActivityDashboard} from './components/activity-dashboard';
 createRoot(document.getElementById('root')).render(<LanguageProvider><ActivityDashboard expanded/></LanguageProvider>);`,resolveDir:root,loader:'tsx'},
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
    const detail={requestId:request.requestId,accountScope:request.accountScope,platform,status:request.command==='bind'?'available':status,...(request.command!=='bind'&&days?{days}:{})};
    queueMicrotask(()=>window.dispatchEvent(new CustomEvent('doctorcoach:native-result',{detail})));
   };
   if(platform==='healthkit')window.webkit={messageHandlers:{doctorcoach:{postMessage:send}}};else window.doctorcoach={postMessage:send};
  },{platform,status,days});
  await page.route('**/*',route=>{if(new URL(route.request().url()).origin!==origin){external.push(route.request().url());return route.abort();}return route.fallback();});
  await page.route(origin+'/api/activity',async route=>{
   let result,code=200;try{if(route.request().method()==='POST'){const body=route.request().postDataJSON();posts.push(body);
    if(offlineRetry&&body.action==='sync'&&!failedSync){failedSync=true;code=503;result={error:'Synthetic connection interruption'};}
    else result=await store.mutate(user,body);
   }else result=await store.feed(user);}catch(e){code=e.status??500;result={error:e.message};}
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
}finally{await browser?.close();await mf.dispose();if(server.listening)await new Promise(resolve=>server.close(resolve));}
