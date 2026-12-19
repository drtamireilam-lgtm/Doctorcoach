// Built local Worker, disposable D1, two synthetic coaches assigned to the same trainee.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,devices} from '@playwright/test';
import {pilotRuntime} from '../standalone/scripts/fixtures/pilot-runtime.mjs';

let r,browser;
try{
 r=await pilotRuntime();
 const a=r.actor('coach'),b=r.actor('coachB'),clientId=r.identities.a.id;
 for(const staff of [a,b]){
  await staff.login();
  await r.db.prepare("INSERT INTO care_connections(id,client_id,staff_email,medical_access,nutrition_access,active,created_at,scope) VALUES(?,?,?,0,0,1,?,'care')").bind(randomUUID(),clientId,staff.email,new Date().toISOString()).run();
  assert.equal((await staff.json('/api/care/team?client='+clientId)).viewerRole,'coach');
 }
 const notes=content=>r.db.prepare('SELECT author_id FROM care_notes WHERE client_id=? AND content=?').bind(clientId,content).all();
 browser=await chromium.launch({executablePath:process.env.DC_CHROMIUM,headless:true,args:['--no-sandbox']});
 for(const lang of ['he','en']){
  const {defaultBrowserType,...device}=devices['Pixel 7'];
  const context=await browser.newContext({...device,serviceWorkers:'block'}),page=await context.newPage(),errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await context.route('**/*',async route=>{
   const q=route.request();
   if(new URL(q.url()).origin!==r.origin){errors.push('External request');return route.abort();}
   const response=await r.fetch(new Request(q.url(),{method:q.method(),headers:await q.allHeaders(),...(['GET','HEAD'].includes(q.method())?{}:{body:q.postDataBuffer()})}));
   const headers=Object.fromEntries([...response.headers].filter(([k])=>!['set-cookie','content-length','content-encoding','transfer-encoding'].includes(k)));
   if(response.headers.getSetCookie().length)headers['set-cookie']=response.headers.getSetCookie().join('\n');
   await route.fulfill({status:response.status,headers,body:Buffer.from(await response.arrayBuffer())});
  });
  const switchTo=async staff=>{
   const name='__Host-dc_session',cookie=staff.cookies.split('; ').find(v=>v.startsWith(name+'='));
   assert.ok(cookie);
   await context.addCookies([{name,value:cookie.slice(name.length+1),url:r.origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
  };
  const draft=page.locator('#staff-file-notes textarea'),blocked=page.locator('[data-staff-access-denied]');
  const submit=async()=>{
   const [res]=await Promise.all([page.waitForResponse(res=>res.request().method()==='POST'&&new URL(res.url()).pathname==='/api/care/team'),page.locator('#staff-file-notes form button.primary').click()]);
   return res.status();
  };
  await switchTo(a);
  await page.goto(r.origin+'/?lang='+lang+'#team?client='+clientId+'&tab=summary');
  const content='SYNTHETIC note '+lang;
  await draft.fill(content);
  await switchTo(b);
  const status=await submit();
  assert.deepEqual((await notes(content)).results,[],'The second coach must not author the first coach’s draft');
  assert.equal(status,403);
  await blocked.waitFor();
  assert.equal(await draft.count(),0);
  await page.reload();
  await draft.fill(content);
  assert.equal(await submit(),200);
  assert.deepEqual((await notes(content)).results,[{author_id:b.id}]);
  await page.locator('#staff-file-notes article').getByText(content,{exact:true}).waitFor();
  await draft.fill('SYNTHETIC unsaved');
  await switchTo(a);
  await page.locator('.workspace-heading > button.secondary').first().click();
  await blocked.waitFor();
  assert.equal(await draft.count(),0);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS',lang,'same-role account switch on save and refresh, correct author after reload');
 }
 const legacy={action:'note',clientId,id:randomUUID(),kind:'training',content:'SYNTHETIC missing author',shared:false};
 assert.equal((await a.request('/api/care/team',legacy)).status,403);
 assert.deepEqual((await notes(legacy.content)).results,[]);
}finally{await browser?.close();await r?.close();}
