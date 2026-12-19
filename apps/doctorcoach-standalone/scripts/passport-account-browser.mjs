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
   const save=(user,version,allergies)=>user.json('/api/passport',{expectedOwnerId:user.id,version,details:{allergies}});
   await save(a,0,'Synthetic A');
   await save(b,0,'Synthetic B');
   const records=async()=> (await r.db.prepare('SELECT client_id,version,content_json FROM passport_details ORDER BY client_id').all()).results;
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
   const form=page.locator('[data-passport-panel=patient] form');
   const input=form.locator('textarea'),blocked=page.locator('[data-care-account-changed]');
   const click=async(method,button)=>{
    const [res]=await Promise.all([page.waitForResponse(res=>res.request().method()===method&&new URL(res.url()).pathname==='/api/passport'),button.click()]);
    return res.status();
   };
   const submit=()=>click('POST',form.locator('button'));
   const refresh=()=>click('GET',page.locator('.medical-passport-heading button'));
   await switchTo(a);
   await page.goto(origin+'/?lang='+lang+'#care?medical=patient');
   assert.equal(await input.inputValue(),'Synthetic A');
   await input.fill('Synthetic outdated draft');
   await save(a,1,'Synthetic newer record');
   assert.equal(await refresh(),200);
   await page.locator('.medical-background-grid').getByText('Synthetic newer record',{exact:true}).waitFor();
   assert.equal(await input.inputValue(),'Synthetic outdated draft');
   const submitButton=form.locator('button[type=submit]');
   assert.equal((await a.json('/api/passport')).details.allergies,'Synthetic newer record');
   assert.ok(await submitButton.isDisabled());
   await form.locator('button[type=button]').click();
   assert.equal(await input.inputValue(),'Synthetic newer record');
   await save(b,1,'Synthetic B');
   const before=await records();
   await input.fill('Synthetic A draft');
   await switchTo(b);
   const stale=await submit();
   assert.deepEqual(await records(),before,'A draft must never overwrite B');
   assert.equal(stale,403);
   await blocked.waitFor();
   assert.equal(await input.count(),0);
   await switchTo(a);
   await page.reload();
   await input.fill('Synthetic A draft');
   await switchTo(b);
   assert.equal(await refresh(),403);
   await blocked.waitFor();
   assert.equal(await input.count(),0);
   await page.reload();
   assert.equal(await input.inputValue(),'Synthetic B');
   await input.fill('Synthetic B draft');
   assert.equal(await refresh(),200);
   await page.locator('.medical-passport-heading button:enabled').waitFor();
   assert.equal(await input.inputValue(),'Synthetic B draft');
   assert.equal(await submit(),200);
   assert.equal((await a.json('/api/passport')).details.allergies,'Synthetic newer record');
   assert.equal((await b.json('/api/passport')).details.allergies,'Synthetic B draft');
   await page.locator('.medical-background-grid').getByText('Synthetic B draft',{exact:true}).waitFor();
   await input.fill('Synthetic conflicting draft');
   await save(b,3,'Synthetic current');
   assert.equal(await submit(),409);
   await form.locator('button[type=button]').waitFor();
   assert.ok(await submitButton.isDisabled());
   assert.equal(await input.inputValue(),'Synthetic conflicting draft');
   assert.equal((await b.json('/api/passport')).details.allergies,'Synthetic current');
   assert.deepEqual(errors,[]);
   console.log('PASS',engine,lang,'passport save and refresh isolate equal-version allergy records');
  }finally{await context?.close();await transport?.close();await r.close();}
 }
}finally{await browser?.close();}
