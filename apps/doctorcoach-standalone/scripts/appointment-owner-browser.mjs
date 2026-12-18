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
   await page.close();
  }
 }finally{await browser.close();}
}
