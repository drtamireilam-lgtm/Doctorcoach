// Built standalone Worker, disposable D1 and synthetic email provider only.
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';
import {pilotRuntime} from './fixtures/pilot-runtime.mjs';
import {localPilotTransport} from './fixtures/pilot-browser-transport.mjs';

const engine=process.env.DC_PILOT_ENGINE??'chromium';
assert.ok(['chromium','webkit'].includes(engine));
const runtime=await pilotRuntime(),errors=[];
let transport,browser;
try{
 // Simulate a lost receipt after the Worker has actually committed registration.
 let committed=0;
 transport=await localPilotTransport({origin:runtime.origin,async fetch(req){
  const res=await runtime.fetch(req);
  if(new URL(req.url).pathname!=='/auth/register')return res;
  assert.equal(res.status,200);
  assert.equal((await res.json()).linked,true);
  committed++;
  return new Response('',{status:502});
 }},error=>errors.push(error));
 const {origin}=transport;
 browser=await (engine==='webkit'?webkit:chromium).launch({
  executablePath:engine==='webkit'?process.env.DC_WEBKIT:process.env.DC_CHROMIUM
 });
 for(const lang of ['he','en']){
  const width=lang==='he'?320:390;
  const context=await browser.newContext({ignoreHTTPSErrors:true,isMobile:true,hasTouch:true,viewport:{width,height:width===320?568:844},serviceWorkers:'block'});
  const writes=[];
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin){errors.push(url.origin);return route.abort();}
   if(['/auth/send','/auth/verify','/auth/register','/auth/logout'].includes(url.pathname))writes.push(url.pathname);
   if(url.pathname==='/auth/register'&&writes.filter(p=>p==='/auth/register').length===1){
    // First attempt fails before reaching the Worker.
    return route.fulfill({status:503,body:''});
   }
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<main>Local destination</main>'});
   return route.continue();
  });
  const a=await context.newPage(),b=await context.newPage();
  const url=origin+'/auth/signin?lang='+lang+'&return_to=%2F%23program';
  for(const page of [a,b]){
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(15000);
   await page.goto(url);
   await page.locator('#email-form button:enabled').waitFor();
  }
  const first='first-'+lang+'@example.test',second='second-'+lang+'@example.test';
  for(const [page,address] of [[a,first],[b,second]]){
   await page.locator('[name=email]').fill(address);
   await page.locator('#email-form button').tap();
   await page.locator('[name=code]').waitFor();
  }
  // Simulate mobile autofill from the latest message into the older tab.
  const code=await runtime.provider.codeFor(second);
  const submit=async(page,status)=>{
   await page.bringToFront();
   await page.locator('[name=code]').fill(code);
   const response=page.waitForResponse(origin+'/auth/verify');
   await page.locator('#code-form button').first().tap();
   assert.equal((await response).status(),status);
  };
  await submit(a,412);
  const retry=a.locator('#retry-signin');
  await retry.waitFor();
  assert.equal(await a.locator('[name=code]').inputValue(),'');
  assert.match(await a.locator('#message').innerText(),lang==='he'?/בקשת הקוד השתנתה/:/code request changed/i);
  assert.ok(await retry.evaluate(el=>el.getBoundingClientRect().top>=-1&&el.getBoundingClientRect().bottom<=innerHeight+1));
  assert.equal((await runtime.db.prepare('SELECT attempts FROM dc_auth_challenges WHERE email=?').bind(second).first()).attempts,0);
  await retry.tap();
  await a.locator('#email-form button:enabled').waitFor();
  assert.equal(await a.locator('[name=email]').inputValue(),first);
  assert.equal(await a.locator('[name=code]').isVisible(),false);
  assert.ok(!(await a.locator('body').innerText()).includes(second));
  await b.reload();
  await b.locator('[name=code]').waitFor();
  await submit(b,200);
  await b.locator('#account-title').waitFor();
  if(await b.locator('#account details:not([open])').count())await b.locator('#account summary').tap();
  await b.locator('#registration-email').waitFor();
  assert.equal(await b.locator('#registration-email').innerText(),second);
  assert.deepEqual(writes,['/auth/send','/auth/send','/auth/verify','/auth/verify']);
  const consent=b.locator('#new-form [name=confirmed]'),check=b.locator('#retry-signin');
  const before=committed;
  for(const attempt of [1,2]){
   assert.equal(await consent.isChecked(),false);
   await consent.check();
   await b.locator('#new-form button').tap();
   await check.waitFor();
   assert.equal(await b.locator('#account').isVisible(),false);
   assert.equal(await b.locator('#registration-email').textContent(),'');
   assert.match(await check.innerText(),lang==='he'?/בדיקת מצב ההרשמה/:/Check registration status/);
   assert.ok(await check.evaluate(el=>el.getBoundingClientRect().top>=-1&&el.getBoundingClientRect().bottom<=innerHeight+1));
   assert.equal(committed,before+attempt-1);
   await check.tap();
   if(attempt===1){
    await b.locator('#registration-email').waitFor();
    assert.equal(await b.locator('#registration-email').innerText(),second);
   }else await b.waitForURL(origin+'/?lang='+lang+'#program');
  }
  assert.deepEqual(writes.slice(4),['/auth/register','/auth/register']);
  assert.equal(committed,before+1);
  assert.equal((await runtime.db.prepare('SELECT COUNT(*) AS n FROM dc_identity_details WHERE email=?').bind(second).first()).n,1);
  console.log('PASS registration recovery before and after commit, single identity, original route',engine,lang);
  await context.close();
  console.log('PASS stale form refused, pending request restored once',engine,lang,width);
 }
 assert.deepEqual(errors,[]);
}finally{
 await browser?.close();
 await transport?.close();
 await runtime.close();
}
