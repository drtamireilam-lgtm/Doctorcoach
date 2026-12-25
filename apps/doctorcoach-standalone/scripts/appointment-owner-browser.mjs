// Bundle the real workspace. All requests stay in Playwright and use fictional accounts.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';
import {defaultServices} from '../lib/services.ts';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('wrangler/package.json'))('esbuild');
const {outputFiles}=await build({entryPoints:['tests/fixtures/consultation-browser.tsx'],outfile:'fixture.js',
 bundle:true,write:false,conditions:['style'],platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const origin='https://synthetic.example.test';
for(const engine of (process.env.DC_ENGINES??'chromium,webkit').split(',')){
 const browser=await ({chromium,webkit})[engine].launch({executablePath:process.env['DC_'+engine.toUpperCase()]||undefined});
 try{
  for(const lang of ['he','en'])for(const width of [320,390,430]){
   const page=await browser.newPage({viewport:{width,height:900},isMobile:true,hasTouch:true});
   const errors=[],writes=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(5000);
   let ownerId='synthetic-A';
   await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin!==origin)return r.abort();
    if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>'});
    const asset=outputFiles.find(f=>f.path.endsWith(url.pathname));
    if(asset)return r.fulfill({contentType:url.pathname.endsWith('.js')?'application/javascript':'text/css',body:asset.text});
    if(url.pathname==='/api/services')return r.fulfill({json:{services:defaultServices}});
    if(url.pathname!=='/api/appointments')return r.abort();
    if(r.request().method()==='POST'){
     writes.push(r.request().postDataJSON());
     return r.fulfill({status:401,json:{error:'Sign-in changed'}});
    }
    return r.fulfill({json:{ownerId,appointments:[],nextOffset:url.searchParams.has('offset')?null:50}});
   });
   const open=()=>page.goto(origin+'/?trainee=1&lang='+lang);
   const form=page.locator('.appointment-request-toggle form'),name=form.locator('input').first(),time=form.locator('textarea');
   const fill=async()=>{await name.fill('Synthetic A');await time.fill('Private time A');};
   const next=page.getByRole('button',{name:lang==='he'?'העמוד הבא':'Next page',exact:true});
   const blocked=page.locator('[data-appointment-account-changed]');
   await open();await fill();await next.click();
   await page.getByRole('button',{name:lang==='he'?'העמוד הקודם':'Previous page',exact:true}).waitFor();
   assert.equal(await name.inputValue(),'Synthetic A');
   assert.equal(await time.inputValue(),'Private time A');
   ownerId='synthetic-B';
   const refreshed=page.waitForResponse(r=>r.url().includes('/api/appointments?offset=50'));
   await page.locator('.care-row .text-button').first().click();
   assert.equal((await (await refreshed).json()).ownerId,'synthetic-B');
   await page.locator('.care-row .text-button:enabled, [data-appointment-account-changed]').first().waitFor();
   assert.equal(await form.count(),0,'The old request form must be gone after loading account B');
   await blocked.waitFor();
   assert.equal(await form.count(),0);
   assert.equal(writes.length,0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await blocked.getByRole('button').click();
   await name.waitFor();
   assert.equal(await name.inputValue(),'');
   assert.equal(await time.inputValue(),'');
   await fill();ownerId='synthetic-C';
   await form.locator('button.primary').click();
   await blocked.waitFor();
   assert.equal(await form.count(),0);
   assert.equal(writes.length,1);
   assert.equal(writes[0].expectedOwnerId,'synthetic-B');
   assert.equal(writes[0].action,'create');
   assert.equal(/[א-ת]/.test(await blocked.innerText()),lang==='he');
   assert.deepEqual(errors,[]);
   console.log('PASS',engine,lang,width,'same-account paging, account change on refresh and rejected stale submit');
   // Serve synthetic cards, then deny a refresh or a feedback action. A
   // stalled response body must not leave the old account visible.
   const visit={id:'synthetic-visit',clientId:'synthetic-C',clientName:'Private client',
    serviceId:'synthetic-service',title:'Private consultation',provider:'lior',state:'followup',
    endsAt:'2000-01-01T10:00:00Z',paymentState:'unpaid',priceAgorot:0,duration:30,version:1};
   let denyRead=false,viewerId='staff-A';
   await page.route('**/api/appointments*',r=>{
    if(r.request().method()==='POST'){
     writes.push(r.request().postDataJSON());
     denyRead=true;
     return r.fulfill({status:403,json:{error:'Access changed'}});
    }
    if(denyRead)return r.fulfill({status:503,json:{error:'Unavailable'}});
    const staff=new URL(r.request().url()).searchParams.has('manage');
    const card=staff?visit:{...visit,feedbackRequestedAt:'2000-01-02T10:00:00Z',feedbackMessage:'Private prompt'};
    return r.fulfill({json:{ownerId:staff?undefined:ownerId,viewerId:staff?viewerId:undefined,appointments:[card],canComplete:true,canConfigureCalendar:false}});
   });
   const card=page.locator('.appointment-card'),feedback=card.locator('.appointment-feedback');
   await page.goto(origin+'/?lang='+lang);
   await feedback.locator('summary').click();
   await feedback.locator('textarea').fill('Private draft by staff A');
   viewerId='staff-B';
   await page.locator('.care-row .text-button').first().click();
   await blocked.waitFor({timeout:2000});
   assert.equal(await card.count(),0);
   assert.equal(writes.length,1);
   await blocked.getByRole('button').click();
   await feedback.locator('summary').click();
   assert.notEqual(await feedback.locator('textarea').inputValue(),'Private draft by staff A');
   viewerId='staff-C';
   await page.getByRole('button',{name:lang==='en'?'Consultation history':'היסטוריית ייעוצים',exact:true}).click();
   await blocked.waitFor({timeout:2000});
   assert.equal(await card.count(),0);
   await blocked.getByRole('button').click();
   await feedback.locator('summary').click();
   await feedback.locator('button.primary').click();
   await card.waitFor({state:'detached',timeout:2000});
   await page.locator('.care-gate [role="alert"]').waitFor();
   assert.equal(writes.at(-1).action,'requestFeedback');
   assert.equal(writes.at(-1).expectedViewerId,'staff-C');
   denyRead=false;
   await open();
   await feedback.locator('textarea').fill('Private response');
   await feedback.locator('button.primary').click();
   await blocked.waitFor({timeout:2000});
   assert.equal(await card.count(),0);
   assert.equal(await form.count(),0);
   assert.equal(writes.at(-1).expectedViewerId,ownerId);
   assert.deepEqual(writes.map(w=>w.action),['create','requestFeedback','submitFeedback']);

   denyRead=false;
   await page.goto(origin+'/?lang='+lang);
   await card.waitFor();
   await page.evaluate(()=>{
    const realFetch=window.fetch;
    window.fetch=(url,init)=>String(url).startsWith('/api/appointments?')
     ?Promise.resolve(new Response(new ReadableStream({start(){}}),{status:403}))
     :realFetch(url,init);
   });
   await page.locator('.care-row .text-button').first().click();
   await card.waitFor({state:'detached',timeout:2000});
   assert.equal(await page.getByText('Private client').count(),0);
   assert.deepEqual(errors,[]);
   console.log('PASS',engine,lang,width,'staff and trainee feedback denial, stalled refresh');
   await page.close();
  }
 }finally{await browser.close();}
}
