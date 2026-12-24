// Actual React weekly progress and print path, local Chromium only.
// All accounts, steps and API responses below are synthetic. No external egress.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {weeklyProgress} from '../lib/weekly-progress.ts';
const root=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('wrangler/package.json'))('esbuild');
const result=await build({stdin:{resolveDir:root,sourcefile:'synthetic-weekly.tsx',loader:'tsx',contents:`
 import React,{useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {LanguageProvider} from './components/language-provider';
 import {WeeklyProgressCard} from './components/weekly-progress';
 function Fixture(){const [trainee,setTrainee]=useState('synthetic-a');return <LanguageProvider><button id="a" onClick={()=>setTrainee('synthetic-a')}>Synthetic A</button><button id="b" onClick={()=>setTrainee('synthetic-b')}>Synthetic B</button><WeeklyProgressCard clientId={trainee}/></LanguageProvider>}
 // Capture only the output of the actual printReport implementation. No popup,
 // operating-system printing, persistent files or health data.
 window.open=()=>({opener:null,document:{open(){},write(html){window.__printed=html;},close(){}},focus(){}});
 createRoot(document.getElementById('root')).render(<Fixture/>);
 `},bundle:true,write:false,platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const server=createServer((request,response)=>{
 if(request.url==='/fixture.js'){response.setHeader('Content-Type','text/javascript');response.end(result.outputFiles[0].text);}
 else if(request.url?.startsWith('/?')){response.setHeader('Content-Type','text/html;charset=utf-8');response.end('<!doctype html><meta charset="utf-8"><div id="root"></div><script src="/fixture.js"></script>');}
 else{response.statusCode=404;response.end();}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const executablePath=process.env.CARDIO_CHROMIUM_PATH;
const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
const day=(date,steps)=>({date,steps,partial:false,timezone:'UTC',startAt:date+'T00:00:00.000Z',endAt:new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString(),observedAt:new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString()});
try{
 for(const lang of ['he','en']){
  const page=await browser.newPage({viewport:{width:390,height:844}});page.setDefaultTimeout(15000);
  const errors=[],external=[];page.on('pageerror',e=>errors.push(e.message));
  let week='',blockedB=true,releaseB,allowB=new Promise(resolve=>{releaseB=resolve;}),revoked=false,progressCalls=0,activityCalls=0;
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.origin!==origin){external.push(url.origin);return route.abort();}
   const send=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
   if(url.pathname==='/api/progress'){progressCalls++;week=url.searchParams.get('week');return send({...weeklyProgress([],[],week),self:false,goalVersion:0,activityScopes:{steps:!revoked,cardio:false,heartRate:false}});}
   if(url.pathname==='/api/activity'){
    activityCalls++;const client=url.searchParams.get('clientId');
    if(client==='synthetic-b'&&blockedB)await allowB;
    if(client==='synthetic-b'&&revoked)return send({error:'Synthetic share revoked'},403);
    const steps=client==='synthetic-a'?11111:22222;
    return send({accountScope:'synthetic-viewer',connection:null,days:[day(week,steps)],goal:null,shares:[],goals:[],summary:{today:steps,weeklyAverage:steps,observedDays:1}});
   }
   if(url.pathname==='/api/cardio-plan')return send({error:'Synthetic cardio not shared'},403);
   return route.fallback();
  });
  await page.goto(origin+'/?lang='+lang);
  await page.waitForFunction(lang=>document.documentElement.lang===lang,lang);
  const print=page.locator('.weekly-progress button').filter({hasText:/PDF|הדפסה/}).first();
  const summary=page.locator('.weekly-activity-summary dl');
  await summary.waitFor({state:'attached'});
  await page.waitForFunction(()=>document.querySelector('.weekly-activity-summary dl')?.textContent.includes('11,111'));
  await print.click();
  assert.match(await page.evaluate(()=>window.__printed),/11,111/);
  const next=page.waitForRequest(r=>r.url().includes('/api/activity?clientId=synthetic-b'));
  await page.locator('#b').click();await next;
  // B's overall report has arrived, but B's step authorization/read is still
  // pending. On the previous implementation, printing at this point exported
  // A's 11,111-step summary under B's report because cache identity was week-only.
  await print.waitFor({state:'visible'});
  await page.evaluate(()=>{window.__printed='';});
  if(await print.isEnabled())await print.click();
  assert.doesNotMatch(await page.evaluate(()=>window.__printed),/11,111/,'Previous trainee must never appear in the selected report');
  assert.equal(await print.isDisabled(),true,'Printing must wait for current activity requests to settle');
  blockedB=false;releaseB();
  await page.waitForFunction(()=>document.querySelector('.weekly-activity-summary dl')?.textContent.includes('22,222'));
  await print.click();
  let html=await page.evaluate(()=>window.__printed);
  assert.match(html,/22,222/);assert.doesNotMatch(html,/11,111/);
  assert.match(html,new RegExp('dir="'+(lang==='he'?'rtl':'ltr')+'"'));
  // Offline and hidden coach report must not keep cached activity printable.
  // Model the browser lifecycle deterministically, then require a fresh read.
  await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:false});window.dispatchEvent(new Event('offline'));});
  await summary.waitFor({state:'detached'});assert.equal(await print.isDisabled(),true);
  const afterOffline=activityCalls;
  await page.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,value:true});window.dispatchEvent(new Event('online'));});
  await page.waitForFunction(()=>document.querySelector('.weekly-activity-summary dl')?.textContent.includes('22,222'));
  assert.ok(activityCalls>afterOffline);await print.click();assert.match(await page.evaluate(()=>window.__printed),/22,222/);
  await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});document.dispatchEvent(new Event('visibilitychange'));});
  await summary.waitFor({state:'detached'});assert.equal(await print.isDisabled(),true);
  const afterHidden=activityCalls;
  await page.evaluate(()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});document.dispatchEvent(new Event('visibilitychange'));});
  await page.waitForFunction(()=>document.querySelector('.weekly-activity-summary dl')?.textContent.includes('22,222'));
  assert.ok(activityCalls>afterHidden);
  // Revocation after B has been loaded: explicit refresh must invalidate the
  // cached activity section and ask the server again, not only reload progress.
  revoked=true;const previous=activityCalls;
  await page.locator('.weekly-progress .section-heading button').click();
  await page.waitForFunction(()=>document.querySelector('.weekly-activity-summary dl')&&!document.querySelector('.weekly-activity-summary dl').textContent.includes('22,222'));
  assert.ok(activityCalls>previous,'Explicit refresh must re-read activity sharing');
  await print.click();html=await page.evaluate(()=>window.__printed);
  assert.doesNotMatch(html,/11,111|22,222/);
  // A visible return/online signal revalidates access even if there is no UI
  // click. This is event-driven synthetic browser evidence, not OS scheduling.
  const prevProgress=progressCalls,prevActivity=activityCalls;
  const refreshed=page.waitForResponse(r=>r.url().includes('/api/activity?clientId=synthetic-b'));
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));await refreshed;
  assert.ok(progressCalls>prevProgress);assert.ok(activityCalls>prevActivity);
  assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
  await page.close();
 }
 console.log('PASS: real React weekly report / print in Hebrew and English, pending trainee switch, current share revocation, explicit refresh and visible online recovery; synthetic local API only.');
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
