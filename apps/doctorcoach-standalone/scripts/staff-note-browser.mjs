// Built local Worker, disposable D1, two synthetic coaches assigned to the same trainee.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium,webkit,devices} from '@playwright/test';
import {pilotRuntime} from '../standalone/scripts/fixtures/pilot-runtime.mjs';
import {localPilotTransport} from '../standalone/scripts/fixtures/pilot-browser-transport.mjs';

let r,browser,transport;
try{
 r=await pilotRuntime();
 const a=r.actor('coach'),b=r.actor('coachB'),clientId=r.identities.a.id;
 for(const staff of [a,b]){
  await staff.login();
  await r.db.prepare("INSERT INTO care_connections(id,client_id,staff_email,medical_access,nutrition_access,active,created_at,scope) VALUES(?,?,?,0,0,1,?,'care')").bind(randomUUID(),clientId,staff.email,new Date().toISOString()).run();
  assert.equal((await staff.json('/api/care/team?client='+clientId)).viewerRole,'coach');
 }
 const trainee=r.actor('a');
 await trainee.login();
 const notes=content=>r.db.prepare('SELECT author_id FROM care_notes WHERE client_id=? AND content=?').bind(clientId,content).all();
 const engine=process.env.DC_PILOT_ENGINE??'chromium';
 assert.ok(['chromium','webkit'].includes(engine));
 browser=engine==='webkit'?await webkit.launch({executablePath:process.env.DC_WEBKIT}):await chromium.launch({executablePath:process.env.DC_CHROMIUM,headless:true,args:['--no-sandbox']});
 const transportErrors=[];
 transport=await localPilotTransport(r,e=>transportErrors.push(e));
 const {origin}=transport;
 for(const lang of ['he','en']){
  const {defaultBrowserType,...device}=devices[engine==='webkit'?'iPhone 13':'Pixel 7'];
  const context=await browser.newContext({...device,ignoreHTTPSErrors:true,serviceWorkers:'block'}),page=await context.newPage(),errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await context.route('**/*',async route=>{
   if(new URL(route.request().url()).origin!==origin){errors.push('External request');return route.abort();}
   await route.continue();
  });
  const switchTo=async staff=>{
   const name='__Host-dc_session',cookie=staff.cookies.split('; ').find(v=>v.startsWith(name+'='));
   assert.ok(cookie);
   await context.addCookies([{name,value:cookie.slice(name.length+1),url:origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
  };
  const draft=page.locator('#staff-file-notes textarea'),blocked=page.locator('[data-staff-access-denied]');
  const submit=async(panel='#staff-file-notes')=>{
   const [res]=await Promise.all([page.waitForResponse(res=>res.request().method()==='POST'&&new URL(res.url()).pathname==='/api/care/team'),page.locator(panel+' form button.primary').click()]);
   return res.status();
  };
  const id=randomUUID(),panel='#staff-file-tab-checkins',reply=page.locator(panel+' textarea');
  await trainee.json('/api/care',{action:'checkin',id,sessions:2,pain:0,functionScore:8,effort:6,content:'SYNTHETIC week '+lang});
  const review=()=>r.db.prepare('SELECT reviewer,response,reviewed_at FROM care_checkins WHERE id=?').bind(id).first();
  await switchTo(a);
  await page.goto(origin+'/?lang='+lang+'#team?client='+clientId+'&tab=checkins');
  await reply.fill('SYNTHETIC first coach draft '+lang);
  await switchTo(b);
  const reviewStatus=await submit(panel);
  assert.deepEqual(await review(),{reviewer:null,response:'',reviewed_at:null},'A stale reply must leave the report pending');
  assert.equal(reviewStatus,403);
  await blocked.waitFor();
  assert.equal(await reply.count(),0);
  assert.equal((await b.request('/api/care/team',{action:'reviewCheckin',clientId,id,response:'Missing viewer'})).status,403);
  await page.reload();
  const response='SYNTHETIC second coach reply '+lang;
  assert.equal(await reply.inputValue(),'');
  await reply.fill(response);
  assert.equal(await submit(panel),200);
  await page.locator(panel+' .care-response').getByText(response,{exact:true}).waitFor();
  const saved=await review();
  assert.equal(saved.reviewer,'Synthetic coachB');
  assert.equal(saved.response,response);
  assert.ok(saved.reviewed_at);
  assert.equal((await a.request('/api/care/team',{action:'reviewCheckin',expectedViewerId:a.id,clientId,id,response:'Late reply'})).status,409);
  assert.deepEqual(await review(),saved);
  const report=(await trainee.json('/api/care')).checkins.find(c=>c.id===id);
  assert.equal(report.response,response);
  assert.equal(report.reviewer,saved.reviewer);
  // Free the fixture's single weekly slot for the next locale.
  await r.db.prepare('DELETE FROM care_checkins WHERE id=?').bind(id).run();
  console.log('PASS',engine,lang,'weekly reply blocked across accounts, correct reviewer after reload, duplicate rejected');

  // A hash-only navigation would keep coach B's already loaded staff file.
  await page.goto('about:blank');
  await switchTo(a);
  await page.goto(origin+'/?lang='+lang+'#team?client='+clientId+'&tab=summary');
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
  console.log('PASS',engine,lang,'same-role account switch on save and refresh, correct author after reload');
 }
 assert.deepEqual(transportErrors,[]);
 const legacy={action:'note',clientId,id:randomUUID(),kind:'training',content:'SYNTHETIC missing author',shared:false};
 assert.equal((await a.request('/api/care/team',legacy)).status,403);
 assert.deepEqual((await notes(legacy.content)).results,[]);
}finally{await browser?.close();await transport?.close();await r?.close();}
