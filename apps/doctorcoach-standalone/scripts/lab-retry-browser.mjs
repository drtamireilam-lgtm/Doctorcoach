import assert from 'node:assert/strict';
import {chromium,webkit,devices} from '@playwright/test';
import {pilotRuntime} from '../standalone/scripts/fixtures/pilot-runtime.mjs';
import {localPilotTransport} from '../standalone/scripts/fixtures/pilot-browser-transport.mjs';

const engine=process.env.DC_PILOT_ENGINE??'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const errors=[];
let browser;
try{
 browser=engine==='webkit'?await webkit.launch({executablePath:process.env.DC_WEBKIT}):await chromium.launch({executablePath:process.env.DC_CHROMIUM});
 for(const lang of ['he','en']){
  const r=await pilotRuntime();
  let context,transport;
  try{
   const a=r.actor('a'),b=r.actor('b');
   await a.login();
   await b.login();
   transport=await localPilotTransport(r,e=>errors.push(e));
   const {origin}=transport;
   const {defaultBrowserType,...device}=devices[engine==='webkit'?'iPhone 13':'Pixel 7'];
   context=await browser.newContext({...device,ignoreHTTPSErrors:true,serviceWorkers:'block'});
   await context.route('**/*',route=>{
    if(new URL(route.request().url()).origin!==origin){errors.push('External request');return route.abort();}
    return route.continue();
   });
   const page=await context.newPage();
   page.on('pageerror',e=>errors.push(e.message));
   const switchTo=async user=>{
    const name='__Host-dc_session',cookie=user.cookies.split('; ').find(v=>v.startsWith(name+'='));
    assert.ok(cookie);
    await context.addCookies([{name,value:cookie.slice(name.length+1),url:origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
   };
   await switchTo(a);
   const posts=[];
   let committed;
   await page.route('**/api/medical-labs*',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    posts.push(route.request().postDataJSON());
    if(posts.length===1){
     // The Worker commits. Only the response is lost on its way back to the phone.
     const response=await route.fetch();
     committed=response.status();
     return route.abort('failed');
    }
    return route.continue();
   });
   await page.goto(origin+'/?lang='+lang+'#care?medical=labs');
   const form=page.locator('[data-lab-entry-form]'),submit=form.locator('button[type=submit]');
   const value=form.locator('input[type=number]'),ack=form.locator('input[type=checkbox]');
   const records=page.locator('[data-lab-record]');
   const save=async()=>{
    const [response]=await Promise.all([page.waitForResponse(res=>res.request().method()==='POST'&&new URL(res.url()).pathname==='/api/medical-labs'),submit.click()]);
    return response.status();
   };
   await form.getByLabel(lang==='he'?'שם הבדיקה כפי שמופיע בדוח':'Test name as reported',{exact:true}).fill('Synthetic result');
   await form.getByLabel(lang==='he'?'יחידה מהדוח':'Reported unit',{exact:true}).fill('synthetic-unit');
   await value.fill('0');
   await ack.check();
   await submit.click();
   await page.locator('[data-medical-labs] .care-error').waitFor();
   assert.equal(committed,200);
   await records.first().waitFor();
   assert.equal(await value.inputValue(),'0');
   assert.equal(await save(),200);
   const saved=await a.json('/api/medical-labs');
   assert.equal(saved.items.length,1,'Retry after a lost response duplicated the lab result');
   assert.deepEqual(posts[1],posts[0]);
   assert.equal(saved.items[0].numericValue,0);
   await page.locator('[data-medical-labs] .care-success').waitFor();
   assert.equal(await value.inputValue(),'');
   assert.equal(await ack.isChecked(),false);
   assert.equal(await records.count(),1);
   // A separately confirmed observation may legitimately contain identical data.
   await value.fill('0');
   await ack.check();
   assert.equal(await save(),200);
   assert.notEqual(posts[2].id,posts[0].id);
   await records.nth(1).waitFor();
   assert.equal((await a.json('/api/medical-labs')).items.length,2);
   assert.equal((await b.json('/api/medical-labs')).items.length,0);
   const owner=r.actor('owner');
   await owner.login();
   const path='/api/medical-labs?client='+encodeURIComponent(a.id);
   const review={action:'review',id:saved.items[0].id,version:1,note:'Synthetic review',confirmed:true};
   for(const expectedViewerId of [undefined,a.id,[owner.id],'']){
    assert.equal((await owner.request(path,{...review,expectedViewerId})).status,403);
   }
   assert.ok((await owner.json(path)).items.every(x=>x.state==='pending'));
   assert.equal((await owner.request('/api/passport?client='+encodeURIComponent(a.id)+'&expectedViewerId='+encodeURIComponent(a.id))).status,403);
   const patientBlocked=page.locator('[data-care-account-changed]');
   const staffBlocked=page.locator('[data-staff-access-denied]');
   const refreshLabs=async()=>{
    const [response]=await Promise.all([
     page.waitForResponse(res=>new URL(res.url()).pathname==='/api/medical-labs'&&res.request().method()==='GET'&&!res.url().includes('queue=')),
     page.locator('[data-medical-labs] .care-row button').first().click(),
    ]);
    return response.status();
   };
   // Both accounts can read this patient. Neither tab may inherit the other role.
   await switchTo(owner);
   assert.equal(await refreshLabs(),403,'The patient tab must not become a clinician review panel');
   await patientBlocked.waitFor({timeout:5000});
   assert.equal(await page.locator('.medical-passport').count(),0);
   await page.goto('about:blank');
   await page.goto(origin+'/?lang='+lang+'#team?client='+encodeURIComponent(a.id)+'&tab=documents&focus=medical-labs');
   await records.nth(1).waitFor();
   await switchTo(a);
   assert.equal(await refreshLabs(),403,'The clinician tab must not become a patient entry form');
   await staffBlocked.waitFor({timeout:5000});
   assert.equal(await page.locator('.medical-passport').count(),0);
   await page.goto('about:blank');
   await page.goto(origin+'/?lang='+lang+'#care?medical=labs');
   await form.locator('input').first().fill('Synthetic unsaved');
   await form.getByLabel(lang==='he'?'יחידה מהדוח':'Reported unit',{exact:true}).fill('synthetic-unit');
   await value.fill('7');
   await ack.check();
   await switchTo(b);
   assert.equal(await save(),403);
   await patientBlocked.waitFor({timeout:5000});
   assert.equal(await records.count(),0);
   assert.equal((await a.json('/api/medical-labs')).items.length,2);
   assert.equal((await b.json('/api/medical-labs')).items.length,0);
   const after=await owner.json(path,{...review,expectedViewerId:owner.id});
   assert.equal(after.items.filter(x=>x.state==='reviewed').length,1);
   console.log('PASS',engine,lang,'lab role switches and denied save close the entire file');
   assert.deepEqual(errors,[]);
   console.log('PASS',engine,lang,'one row after lost acknowledgement, two after intentional second entry');
  }finally{await context?.close();await transport?.close();await r.close();}
 }
}finally{await browser?.close();}
