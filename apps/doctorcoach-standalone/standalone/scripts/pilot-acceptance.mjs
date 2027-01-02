// Browser simulation + real built handlers + disposable local D1/R2 only.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium,webkit,devices,expect} from '@playwright/test';
import {pilotRuntime} from './fixtures/pilot-runtime.mjs';
import {localPilotTransport} from './fixtures/pilot-browser-transport.mjs';
import {importFile} from './fixtures/pilot-import-files.mjs';
import {CONSENT_REVISION} from '../../lib/intake.ts';
import {defaultPrescription} from '../../lib/training.ts';
import {nextSetLoad} from '../../lib/set-load.ts';

const evidence=resolve(process.env.DC_PILOT_EVIDENCE??'.sites-runtime/pilot-evidence');await mkdir(evidence,{recursive:true});
const report={testedAt:new Date().toISOString(),checkoutSha:process.env.DC_PILOT_CHECKOUT_SHA??null,prHeadSha:process.env.DC_PILOT_PR_HEAD_SHA??null,scope:'Local synthetic browser simulation; real built Worker handlers and disposable D1/R2; no live account/provider/device acceptance',checks:[],failures:[],browserErrors:[],externalRequests:[],transportErrors:[]};
const he=JSON.parse(await readFile(new URL('../../lib/locales/he.json',import.meta.url))),en=JSON.parse(await readFile(new URL('../../lib/locales/en.json',import.meta.url)));
// Labels implemented directly in bilingual components or the extended dictionary.
const bilingualLabels={
 'השוויתי למקור ובדקתי שהשורות והעמודות בטבלה נכונות':'I compared the extracted rows and columns with the source',
 'קריאה ובדיקת שורות התוכנית':'Read and review program rows',
 'אני מאשר החלפת הטיוטה שבעורך בתוכנית המיובאת':'I approve replacing the editor draft with the imported program',
 'בדקתי את התצוגה המקדימה: ימי האימון, התרגילים וכל ערכי התוכנית נכונים':'I reviewed the workout days, exercises and all program values',
 'שמור תוכנית אימון':'Save workout program',
 'תיאום מועד':'Schedule consultation',
 'בדיקת כל ימי התוכנית לפני פרסום':'Review all program days before publishing',
 'הייעוץ אושר, אך הסנכרון ל-Google Calendar נכשל.':'The consultation was approved, but Google Calendar synchronization failed.',
};
const label=(s,lang)=>lang==='he'?s:bilingualLabels[s]??en[he.indexOf(s)]??s;
const selectedLanguage=process.env.DC_PILOT_LANGUAGE;assert.ok(!selectedLanguage||['he','en'].includes(selectedLanguage),'DC_PILOT_LANGUAGE must be he or en');
const engine=process.env.DC_PILOT_ENGINE??'chromium';assert.ok(['chromium','webkit'].includes(engine),'DC_PILOT_ENGINE must be chromium or webkit');
const iphone=devices['iPhone 13'];const {defaultBrowserType,...iphoneContext}=iphone;
const mobileTouch=process.env.DC_PILOT_MOBILE_TOUCH==='1';
const android=process.env.DC_PILOT_ANDROID==='1';
assert.ok(!android||engine==='chromium'&&mobileTouch,'Android emulation requires Chromium mobile touch');
const touchDevice=android?devices['Pixel 7']:iphone;
const {defaultBrowserType:_touchBrowser,...touchContext}=touchDevice;
const workoutOnly=process.env.DC_PILOT_WORKOUT_ONLY==='1';
const highRepScenario=process.env.DC_PILOT_HIGH_REPS==='1';
const openingTrendScenario=process.env.DC_PILOT_OPENING_TREND==='1';
const deloadScenario=process.env.DC_PILOT_DELOAD==='1';
const decisionsScenario=process.env.DC_PILOT_DECISIONS==='1';
assert.ok(!decisionsScenario||deloadScenario,'coach decisions use the completed deload history fixture');
assert.ok(!deloadScenario||workoutOnly&&highRepScenario&&!openingTrendScenario,'deload uses its own high-rep workout-only fixture');
assert.ok(!openingTrendScenario||highRepScenario&&workoutOnly,'opening trend uses high-rep workout-only fixture');
assert.ok(!highRepScenario||workoutOnly,'high-rep scenario uses workout-only fixture');
const holdThirdSet=(lang,width)=>lang==='en'&&width===390&&!highRepScenario;
const isDraft=(body,index)=>body.action==='set'&&body.setIndex===index&&body.done===false&&body.actualRpe===6;
const workoutReps=highRepScenario?15:10;const expectedNext=highRepScenario?61.5:62.857142857;
assert.ok(!mobileTouch||engine==='chromium','mobile touch CDP checks require Chromium');
const matrix=(engine==='webkit'||mobileTouch?[{lang:'he',width:touchDevice.viewport.width},{lang:'en',width:touchDevice.viewport.width}]:[{lang:'he',width:390},{lang:'en',width:1440}]).filter(value=>!selectedLanguage||value.lang===selectedLanguage);report.matrix=matrix;report.engine=engine;report.device=engine==='webkit'?'Playwright iPhone 13 / touch viewport on Linux (not physical iOS)':mobileTouch?(android?'Playwright Pixel 7 / Chromium touch emulation on Linux (not physical Android)':'Chromium iPhone 13 viewport and emulated touch (not Safari or physical iOS)'):'Desktop Chromium with responsive viewport';
let stage='startup',browser;
const check=(name,details={})=>{report.checks.push({name,...details});console.log('PASS',name);};
const saveReport=()=>writeFile(resolve(evidence,'results.json'),JSON.stringify(report,null,2));
async function api(page,path,body,method=body===undefined?'GET':'POST'){
 return page.evaluate(async({path,body,method})=>{const r=await fetch(path,{method,cache:'no-store',headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,value:await r.json()};},{path,body,method});
}
async function json(page,path,body,method){const r=await api(page,path,body,method);assert.equal(r.status,200,path+': '+JSON.stringify(r.value));return r.value;}
// Serialize real authenticated reads in the runner rather than scheduling async
// fetches in the page's animation-frame polling loop. A navigation cannot leave
// another polling fetch behind, and a real HTTP/authentication failure still fails.
async function waitForTraining(page,predicate,label){
 const deadline=Date.now()+20000;
 do{if(predicate(await json(page,'/api/training')))return;await new Promise(resolve=>setTimeout(resolve,100));}while(Date.now()<deadline);
 assert.fail('Timed out verifying persisted training: '+label);
}

async function touchQuickValues(page,row,fields,ranges,lang,width){
 const cdp=await page.context().newCDPSession(page);
 async function drag(range,to){
  await range.evaluate(el=>el.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"}));
  // Wait for a stable layout after the weight field gains focus. Measure
  // and hit-test the thumb in the same frame before dispatching real touches.
  await range.scrollIntoViewIfNeeded();
  const {box,dir,start,end,y,hit,cover}=await range.evaluate((el,to)=>{
   const {x,y,width,height}=el.getBoundingClientRect();
   const min=Number(el.min),max=Number(el.max),inset=9;
   const point=value=>x+inset+(width-2*inset)*(value-min)/(max-min);
   const start=point(Number(el.value)),center=y+height/2;
   const target=document.elementFromPoint(start,center);
   return {box:{x,y,width,height},dir:getComputedStyle(el).direction,start,end:point(to),y:center,
    hit:target===el,cover:target?.tagName??'outside viewport'};
  },to);
  assert.ok(box.height>=44,'range must have a 44 CSS px touch target');
  assert.ok(box.x>=-1&&box.x+box.width<=width+1,'range must fit the viewport');assert.ok(box.width>=width*.55,'touch slider should use full card width');
  assert.equal(dir,'ltr');
  assert.equal(hit,true,'range must not be obscured by sticky navigation '+JSON.stringify({box,start,y,cover}));
  const send=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points});
  await send('touchStart',[{x:start,y}]);
  for(let i=1;i<=12;i++)await send('touchMove',[{x:start+(end-start)*i/12,y}]);
  await send('touchEnd',[]);
 }
 try{
  await drag(ranges.nth(0),35);assert.equal(await fields.nth(1).inputValue(),'35');
  await drag(ranges.nth(0),1);assert.equal(await fields.nth(1).inputValue(),'1');
  await drag(ranges.nth(0),workoutReps);assert.equal(await fields.nth(1).inputValue(),String(workoutReps));
  await drag(ranges.nth(2),6);assert.equal(await fields.nth(3).inputValue(),'6');
  await drag(ranges.nth(2),8.5);assert.equal(await fields.nth(3).inputValue(),'8.5');
  await drag(ranges.nth(2),6.5);assert.equal(await fields.nth(3).inputValue(),'6.5');
  await ranges.nth(2).press('ArrowLeft');assert.equal(await fields.nth(3).inputValue(),'6');
  assert.equal(await fields.nth(2).inputValue(),'8');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await row.screenshot({path:resolve(evidence,`${lang}-${width}-touch-sliders.png`)});
  check(`${lang}/${width} touch sliders`,{repetitions:[35,1,workoutReps],actualRpe:[6,8.5,6.5,6],targetRpe:8,targetLocked:true,minimumTouchHeight:44,noHorizontalOverflow:true});
 }finally{await cdp.detach();}
}
// In the WebKit TLS fixture, do not tear down a document while its real
// background GETs are still in flight. The journey checks below still assert
// every UI/API result, and browser/transport errors remain fatal.
async function settleDocument(page){
 if(engine==='webkit'&&page.url().startsWith('https://127.0.0.1:'))await page.waitForLoadState('networkidle');
}
async function settledGoto(page,url){await settleDocument(page);return page.goto(url);}
async function settledReload(page){await settleDocument(page);return page.reload();}
async function languageWithoutStorage(context,r,lang,width){
 stage=lang+'/'+width+' storage-restricted entry';
 const entry=await context.newPage();
 const errors=[];
 entry.on('pageerror',error=>errors.push(error.message));
 // A previous networkidle event can predate the server component reads
 // started by same-document history changes. Track them through body delivery.
 const routeReads=new Set();
 if(engine==='webkit'){
  entry.on('request',request=>{
   if(new URL(request.url()).searchParams.has('_rsc'))routeReads.add(request);
  });
  entry.on('requestfinished',request=>routeReads.delete(request));
  entry.on('requestfailed',request=>routeReads.delete(request));
 }
 try{
  await entry.addInitScript(mode=>{
   if(mode==='blocked')Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage blocked','SecurityError');}});
   else{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
     if(key==='doctorcoach-language')throw new DOMException('Storage full','QuotaExceededError');
     return write.call(this,key,value);
    };
   }
  },lang==='en'?'blocked':'full');
  await entry.goto(r.origin+'/?lang='+lang+'&entry=pilot#plan');
  const planLink=entry.locator('main.view-plan a[href^="/signin-with-chatgpt"]:visible').first();
  await planLink.waitFor({timeout:12000});
  const toggle=entry.locator('.header-language-toggle');
  const direction=code=>entry.locator('html[lang="'+code+'"][dir="'+(code==='he'?'rtl':'ltr')+'"]');
  await direction(lang).waitFor({timeout:5000});
  const opposite=lang==='he'?'en':'he';
  // The mobile header exposes the language switch on Home.
  await entry.evaluate(()=>{location.hash='home';});
  await toggle.click();
  await direction(opposite).waitFor({timeout:5000});
  // Back reaches an entry made before the toggle. Reload must still use
  // the chosen language even if the storage write failed.
  const depth=await entry.evaluate(()=>history.length);
  for(const [action,section] of [['back','plan'],['forward','home'],['back','plan']]){
   await entry.evaluate(action=>history[action](),action);
   await entry.locator('main.view-'+section).waitFor({timeout:5000});
   await direction(opposite).waitFor({timeout:5000});
   const current=new URL(entry.url());
   assert.equal(current.hash,'#'+section);
   assert.equal(current.searchParams.get('entry'),'pilot');
   assert.equal(current.searchParams.get('lang'),opposite);
   assert.equal(await entry.evaluate(()=>history.length),depth);
  }
  // Keep the rapid Back/Forward sequence intact. Only the full document
  // reload should wait for the translated plan and pending route responses.
  await planLink.waitFor({timeout:12000});
  assert.equal(new URL(await planLink.getAttribute('href'),r.origin).searchParams.get('lang'),opposite);
  if(engine==='webkit')await expect.poll(()=>routeReads.size,{timeout:10000}).toBe(0);
  await settledReload(entry);
  await planLink.waitFor({timeout:12000});
  await direction(opposite).waitFor({timeout:5000});
  const target=new URL(entry.url());
  assert.equal(target.hash,'#plan');
  assert.equal(target.searchParams.get('lang'),opposite);
  // Open the canonical plan URL in a fresh document with only the language hint.
  target.searchParams.delete('entry');
  target.hash='plan';
  await settledGoto(entry,target.href);
  await direction(opposite).waitFor({timeout:5000});
  const signIn=entry.locator('main a[href^="/signin-with-chatgpt"][href*="lang='+opposite+'"]:visible').first();
  await signIn.waitFor({timeout:12000});
  const href=new URL(await signIn.getAttribute('href'),r.origin);
  assert.equal(href.searchParams.get('lang'),opposite);
  assert.equal(href.searchParams.get('return_to'),'/?lang='+opposite+'#plan');
  await settleDocument(entry);
  assert.deepEqual(errors,[]);
  console.log('PASS',stage,opposite);
 }finally{await entry.close();}
}
// Simulate mobile autofill between a valid form submit and cookie-lock
// acquisition, without manufacturing a second submit or logging the value.
async function changedSignInField(page,lang,name){
 const input=page.locator('#'+name+'-form input');
 const submit=page.locator('#'+name+'-form button:enabled').first();
 await submit.waitFor();
 const attempts=[];
 const observe=request=>{
  const path=new URL(request.url()).pathname;
  if(path==='/auth/send'||path==='/auth/verify')attempts.push(path);
 };
 page.on('request',observe);
 try{
  await input.fill(name==='email'?'initial@example.test':'012345');
  const replacement=name==='email'?'edited@example.test':'000987';
  await input.evaluate((field,value)=>{
   field.form.requestSubmit();
   field.value=value;
   field.dispatchEvent(new Event('input',{bubbles:true}));
  },replacement);
  const notice=page.locator(name==='email'?'#message':'#code-message');
  await notice.filter({hasText:lang==='he'?/השתנ/:/changed/}).waitFor({timeout:5000});
  await submit.waitFor();
  assert.deepEqual(attempts,[]);
  assert.equal(await input.inputValue(),replacement);
  assert.ok(await input.isEditable());
  console.log('PASS changed sign-in field requires resubmission',name,lang);
 }finally{page.off('request',observe);}
}
async function login(page,r,key,lang,section,beforeEmail){
 // Simulate one incomplete availability reply. The explicit retry goes to the local Worker.
 if(section==='history')await page.route('**/auth/providers',route=>route.fulfill({json:{}}),{times:1});
 // The history journey starts with a different tab's pending challenge.
 // Enter another address before that read resolves, keeping the Worker response.
 if(section==='history')await page.addInitScript(()=>{
  if(location.pathname!=='/auth/signin'||!new URLSearchParams(location.search).get('return_to')?.endsWith('#history'))return;
  const original=window.fetch;
  window.fetch=async(...args)=>{
   if(args[0]!=='/auth/pending')return original(...args);
   window.fetch=original;
   const pending=original(...args);
   const input=document.querySelector('#email-form input');
   input.value='begin@example.test';
   input.dispatchEvent(new Event('input',{bubbles:true}));
   return pending;
  };
 });
 // Stall only the startup read. Send and verify still use the local Worker.
 if(section==='plan')await page.addInitScript(()=>{
  if(location.pathname!=='/auth/signin'||!new URLSearchParams(location.search).get('return_to')?.endsWith('#plan'))return;
  const original=window.fetch;
  window.fetch=(url,options)=>{
   if(url!=='/auth/status')return original(url,options);
   window.fetch=original;
   window.startupSignal=options.signal;
   return new Promise((_,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}));
  };
 });
 await settledGoto(page,r.origin+'/auth/signin?lang='+lang+'&return_to='+encodeURIComponent('/?lang='+lang+'#'+section));
 // The explicit local resend check can leave a pending code challenge. Wait
 // for sign-in initialization, then use the existing switch-email UI.
 if(section==='plan'){
  assert.equal(await page.evaluate(()=>window.startupSignal?.aborted),false);
  assert.ok(await page.locator('#email-form button').isEnabled());
 }else await page.waitForFunction(()=>!document.querySelector('#switch-email').disabled);
 if(section==='history'){
  assert.ok(await page.locator('#email-form').isVisible());
  assert.equal(await page.locator('#email-form input').inputValue(),'begin@example.test');
  assert.ok(await page.locator('#code-form').isHidden());
  await page.locator('#message').filter({hasText:lang==='he'?/כתובת אחרת/:/another email/}).waitFor({timeout:5000});
  console.log('PASS late pending code preserves entered address',lang);
 }else if(await page.locator('#code-form').isVisible())await page.locator('#switch-email').click();
 if(beforeEmail)await beforeEmail();
 if(section==='history')await changedSignInField(page,lang,'email');
 await page.locator('#email-form input').fill(r.identities[key].email);await page.locator('#email-form button').click();await page.locator('#code-form:visible').waitFor();
 if(section==='plan'){
  assert.equal(await page.evaluate(()=>window.startupSignal.aborted),true);
  assert.ok(await page.locator('#retry-signin').isHidden());
  console.log('PASS email submit during stalled startup check',lang);
  // Return to the same address during the local Worker's resend cooldown.
  // Keep the original synthetic code and require an explicit scoped lookup.
  await page.locator('#switch-email').click();
  await page.locator('#email-form input').fill(r.identities[key].email);
  const [limited]=await Promise.all([
   page.waitForResponse(response=>new URL(response.url()).pathname==='/auth/send'),
   page.locator('#send-code').click()
  ]);
  assert.equal(limited.status(),429);
  await page.locator('#existing-code').click();
  await page.locator('#code-form:visible').waitFor();
  assert.ok(await page.locator('#resend').isDisabled());
  console.log('PASS recovered pending code during resend cooldown',lang);
 }
 const challengePresent=(await page.context().cookies(r.origin)).some(c=>c.name==='__Host-dc_challenge'&&c.secure&&c.httpOnly);assert.ok(challengePresent,'browser must retain the real secure challenge cookie');
 if(section==='history'){
  await changedSignInField(page,lang,'code');
  const retry=page.locator('#retry-providers'),field=page.locator('#code-form input');
  const entered=await field.inputValue();
  const requests=[];
  const observe=req=>{
   const path=new URL(req.url()).pathname;
   if(path.startsWith('/auth/'))requests.push(path);
  };
  page.on('request',observe);
  try{
   await retry.click({timeout:5000});
   await page.locator('#oauth-status').filter({hasText:lang==='he'?'בחרו אפשרות':'Choose an available'}).waitFor({timeout:5000});
   assert.deepEqual(requests,['/auth/providers']);
   assert.ok(await retry.isHidden());
   assert.equal(await field.inputValue(),entered);
   console.log('PASS provider retry preserves email code',lang);
  }finally{page.off('request',observe);}
 }
 const code=await r.provider.codeFor(r.identities[key].email);
 const field=page.locator('#code-form input');
 if(section==='plan'||section==='history'){
  // Exercise native pattern validation before the explicit verify click.
  const event=section==='plan'?'change':'compositionend';
  const accepted=await field.evaluate((input,{code,event})=>{
   // Simulate copied RTL mail and localized keyboard digits on both engines.
   input.value='\u2066'+code+'123\u2069';
   input.dispatchEvent(new Event('input',{bubbles:true}));
   if(input.checkValidity())return false;
   const digits=event==='change'?code:code.replace(/[0-9]/g,d=>'٠١٢٣٤٥٦٧٨٩'[Number(d)]);
   const formatted='\u2066'+digits.slice(0,3)+'\u2011'+digits.slice(3)+'\u2069';
   input.value=formatted;
   if(event==='compositionend'){
    input.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:true}));
    if(input.value!==formatted)return false;
   }
   input.dispatchEvent(new Event(event,{bubbles:true}));
   return input.value===code&&input.checkValidity();
  },{code,event});
  assert.ok(accepted,'formatted OTP must pass native validation after '+event);
  console.log('PASS formatted OTP',event,lang);
 }else await field.fill(code);
 assert.equal(await field.inputValue(),code,'browser must retain entered synthetic OTP');
 await page.locator('#code-form button').first().click();
 await page.waitForURL(url=>url.pathname==='/'&&url.hash==='#'+section);assert.equal(new URL(page.url()).searchParams.get('lang'),lang);
 await page.locator('.topbar').waitFor();await page.locator(`html[lang="${lang}"][dir="${lang==='he'?'rtl':'ltr'}"]`).waitFor();assert.equal(await page.locator('html').getAttribute('dir'),lang==='he'?'rtl':'ltr');assert.equal((await json(page,'/api/account')).signedIn,true);
 console.log('PILOT authenticated',key,lang);
}
async function logout(page,r,lang){
 const cookies=(await page.context().cookies()).map(c=>c.name+'='+c.value).join('; ');
 await settledGoto(page,r.origin+'/auth/signout?lang='+lang+'&return_to=%2F');await page.locator('#logout').click();
 await page.waitForURL(url=>url.pathname==='/');assert.equal((await json(page,'/api/account')).signedIn,false);
 const replay=r.actor('a');replay.cookies=cookies;assert.equal((await replay.request('/auth/status',{})).status,401);
 return cookies;
}
async function localFreshLoginWindow(r,key,request){
 // A complete workout may outlast the real resend interval. Establish a fresh
 // local window explicitly, then prove throttling instead of assuming time.
 const email=r.identities[key].email;await r.resetLocalResendWindow(email);
 assert.equal((await request('/auth/send',{email})).status,200);
 assert.equal((await request('/auth/send',{email})).status,429);
 await r.resetLocalResendWindow(email);
}
async function setFixtureSession(page,r,actor){
 await page.context().clearCookies();
 const pair=actor.cookies.split('; ').find(value=>value.startsWith('__Host-dc_session='));assert.ok(pair);
 await page.context().addCookies([{name:'__Host-dc_session',value:pair.slice('__Host-dc_session='.length),url:r.origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
}
async function viewAs(page,r,actor,lang){
 await settledGoto(page,'about:blank');await setFixtureSession(page,r,actor);
 await settledGoto(page,r.origin+'/?lang='+lang+'#appointments');
}

async function staleSignout(page,r,a,b,lang){
 const tab=await page.context().newPage();
 try{
  await setFixtureSession(tab,r,a);
  await settledGoto(tab,r.origin+'/auth/signout?lang='+lang+'&return_to=%2F');
  // Simulate another tab finishing sign-in before the old confirmation is clicked.
  await setFixtureSession(tab,r,b);
  const receipt=tab.waitForResponse(res=>new URL(res.url()).pathname==='/auth/logout');
  await tab.locator('#logout').click();
  assert.equal((await receipt).status(),412,'stale sign-out must leave the new account signed in');
  await tab.locator('#logout').waitFor({state:'hidden',timeout:5000});
  assert.match(await tab.locator('#message').innerText(),lang==='en'?/No one was signed out/:/לא בוצעה יציאה/);
  assert.equal(new URL(tab.url()).pathname,'/auth/signout');
  assert.equal((await json(tab,'/auth/status',{})).email,b.email);
 }finally{await tab.close();}
}

async function hiddenWorkout(page,r,b,lang){
 // A workout first loaded in the background has never been verified on screen.
 for(const boundary of ['during read','hidden start']){
  stage=lang+' hidden workout '+boundary;
  const tab=await page.context().newPage();
  const gate=Promise.withResolvers();
  tab.on('pageerror',e=>report.browserErrors.push(e.message));
  try{
   await setFixtureSession(tab,r,b);
   const hide=()=>{Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});};
   if(boundary==='hidden start')await tab.addInitScript(hide);
   const started=tab.waitForRequest('**/api/training/bootstrap');
   r.bootstrapGate=gate.promise;
   await tab.goto(r.origin+'/?lang='+lang+'#workout',{waitUntil:'domcontentloaded'});
   await started;
   if(boundary==='during read'){
    await tab.evaluate(hide);
    await tab.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
   }
   gate.resolve();delete r.bootstrapGate;
   const exercise=tab.locator('.session-exercise .exercise-disclosure-toggle').first();
   await exercise.waitFor({state:'attached',timeout:12000});
   assert.ok(await tab.locator('#dc-session-check').isVisible(),'cover the first hidden workout');
   assert.equal(await exercise.isVisible(),false);
   await settleDocument(tab);
   await tab.context().clearCookies();
   const failed=tab.waitForEvent('requestfailed',{predicate:req=>new URL(req.url()).pathname==='/api/training/bootstrap'});
   await tab.route('**/api/training/bootstrap',route=>route.abort(),{times:1});
   await tab.evaluate(()=>{
    delete document.visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
   });
   await failed;
   const retry=tab.locator('#dc-session-check button');
   await retry.waitFor({timeout:8000});
   assert.equal(await exercise.isVisible(),false,'a hidden start must not unlock an offline workout');
   const denied=tab.waitForResponse('**/api/training/bootstrap');
   await retry.click();
   assert.equal((await denied).status(),401);
   await exercise.waitFor({state:'detached'});
   await settleDocument(tab);
   console.log('PASS',stage);
  }finally{gate.resolve();delete r.bootstrapGate;await tab.close();}
 }
}

async function resumedAccount(page,r,a,b,secretary,lang,width){
 stage=lang+'/'+width+' account change on mobile resume';
 const markerA='FIXTURE-REVIEW-A',markerB='FIXTURE-REVIEW-B',now=new Date().toISOString();
 // A local, scheduled appointment exercises the real notification feed and its
 // portaled popover without sending anything to Calendar or a user.
 await r.db.prepare("INSERT INTO user_consents(id,user_id,consent_id,revision,accepted,created_at) VALUES(?,?,'notifications',?,1,?)")
  .bind(randomUUID(),b.id,CONSENT_REVISION,now).run();
 await r.db.prepare(`INSERT INTO care_appointments(id,client_id,client_name,service_id,title,provider,duration,price_agorot,preference,state,starts_at,ends_at,created_at,updated_at)
  VALUES(?,?,'Synthetic B','medical-video','Fixture','Fixture',30,0,'','scheduled',?,?,?,?)`)
  .bind(randomUUID(),b.id,new Date(Date.now()+3600000).toISOString(),new Date(Date.now()+5400000).toISOString(),now,now).run();
 for(const [actor,response] of [[a,markerA],[b,markerB]]){
  await r.db.prepare("INSERT INTO medical_reviews(id,client_id,flags_json,urgency,state,response,reviewer,created_at,updated_at) VALUES(?,?,'[]','routine','cleared',?,'Fixture',?,?)")
   .bind(randomUUID(),actor.id,response,now,now).run();
 }
 await settledGoto(page,'about:blank');
 await hiddenWorkout(page,r,b,lang);
 stage=lang+'/'+width+' account change on mobile resume';
 await staleSignout(page,r,a,b,lang);
 await setFixtureSession(page,r,a);
 await settledGoto(page,r.origin+'/?lang='+lang+'#messages');
 const oldReview=page.getByText(markerA,{exact:false}).first(),newReview=page.getByText(markerB,{exact:false}).first();
 const search=page.locator('.message-inbox-tools input[type=search]');
 await oldReview.waitFor();await search.fill('fixture-private-search');
 async function resume(actor,status=200,hold=false,focusOnly=false){
  const gate=Promise.withResolvers();
  if(hold)r.bootstrapGate=gate.promise;
  const bootstrap=message=>new URL(message.url()).pathname==='/api/training/bootstrap';
  const read=page.waitForResponse(bootstrap);
  const started=page.waitForRequest(bootstrap);
  let snapshot;
  try{
   const hiddenImmediately=await page.evaluate(focusOnly=>{
    if(focusOnly)window.dispatchEvent(new Event('focus'));
    else window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    return getComputedStyle(document.querySelector('.message-inbox-tools input')??document.body).visibility==='hidden';
   },focusOnly);
   await started;
   if(hold)snapshot={hiddenImmediately,review:await oldReview.isVisible(),search:await search.isVisible(),
    checking:await page.locator('#dc-session-check').isVisible()};
  }finally{gate.resolve();delete r.bootstrapGate;}
  const response=await read;
  if(hold)assert.deepEqual(snapshot,{hiddenImmediately:true,review:false,search:false,checking:true},
   'hide the previous account before painting and throughout the session read');
  assert.equal(response.status(),status);
  if(actor)assert.equal((await response.json()).feed.ownerId,actor.id);
  // A cancelled Chromium response can leave finished() pending indefinitely.
  let timer;
  try{
   await Promise.race([response.finished(),new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(new Error('Resume bootstrap did not finish, HTTP '+status)),20000);
   })]);
  }finally{clearTimeout(timer);}
 }
 await page.waitForLoadState('networkidle');
 await resume(a,200,true);
 await oldReview.waitFor();
 assert.equal(await search.inputValue(),'fixture-private-search','same account must retain local input');
 // A transient error is not proof of identity. Preserve the form behind the
 // retry screen, even for an account with an active offline workout.
 const retry=page.locator('#dc-session-check button');
 for(const focusOnly of [false,true]){
  r.bootstrapUnavailable=true;
  if(focusOnly)await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await resume(null,503,true,focusOnly);
  await retry.waitFor();assert.equal(await search.isVisible(),false);
  await retry.click();await oldReview.waitFor();
  assert.equal(await search.inputValue(),'fixture-private-search');
 }
 await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
 assert.equal(await oldReview.isVisible(),false,'cover before the page is cached');
 await setFixtureSession(page,r,b);await resume(b,200,true);await newReview.waitFor();
 assert.equal(await oldReview.count(),0,'previous medical response still mounted after account switch');
 assert.equal(await search.inputValue(),'','previous inbox search must be cleared');
 await setFixtureSession(page,r,secretary);await resume(null,403);
 await newReview.waitFor({state:'detached'});
 await search.waitFor({state:'detached'});
 await setFixtureSession(page,r,b);await resume(b);await newReview.waitFor();await search.waitFor();
 // A genuine network failure permits only an already-open workout.
 const exercise=page.locator('.session-exercise .exercise-disclosure-toggle').first();
 async function disconnectedRestore(){
  const failed=page.waitForEvent('requestfailed',{predicate:req=>new URL(req.url()).pathname==='/api/training/bootstrap'});
  await page.route('**/api/training/bootstrap',route=>route.abort(),{times:1});
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await failed;
 }
 await disconnectedRestore();await retry.waitFor();
 await page.evaluate(()=>location.hash='#workout');
 await exercise.waitFor({state:'attached'});
 assert.equal(await exercise.isVisible(),false,'cannot open a different workspace before verification');
 await retry.click();await exercise.waitFor();await newReview.waitFor();
 const bell=page.locator('.dc-notification-trigger');
 const appointment=page.locator('[data-notification-kind="appointment"]');
 await bell.click();await appointment.waitFor();
 await page.waitForLoadState('networkidle');
 await disconnectedRestore();
 await page.locator('#dc-session-check').waitFor({state:'detached'});
 assert.equal(await exercise.isVisible(),true,'keep the open workout available offline');
 assert.equal(await newReview.count(),0,'no medical review in offline workout');
 assert.equal(await appointment.count(),0,'appointment details retained during offline workout');
 assert.equal(await bell.count(),0,'notification center accessible before identity check');
 const refreshed=page.waitForResponse(res=>new URL(res.url()).pathname==='/api/notifications'&&res.status()===200);
 await page.locator('.dc-workout-sync > button').click();
 assert.equal((await (await refreshed).json()).ownerId,b.id);
 await bell.waitFor();
 assert.equal(await appointment.count(),0,'previously open notification must stay closed');
 await bell.click();await appointment.waitFor();
 // Switch synthetic cookies while the popover is open, then lose the
 // session check. A can only open its own notification feed after retry.
 await setFixtureSession(page,r,a);
 await disconnectedRestore();
 await page.locator('#dc-session-check').waitFor({state:'detached'});
 assert.equal(await page.locator('.dc-notification-center').count(),0);
 assert.equal(await bell.count(),0);
 await page.evaluate(()=>location.hash='#messages');
 await retry.waitFor();await retry.click();await oldReview.waitFor();await search.waitFor();
 const feedA=page.waitForResponse(res=>new URL(res.url()).pathname==='/api/notifications'&&res.status()===200);
 await bell.click();
 assert.equal((await (await feedA).json()).ownerId,a.id);
 await page.locator('.dc-notification-center').waitFor();
 assert.equal(await appointment.count(),0,'B appointment visible to A');
 // A visible split-screen window can lose focus without ever being hidden.
 await page.waitForLoadState('networkidle');
 await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
 await setFixtureSession(page,r,b);await resume(b,200,true,true);
 await newReview.waitFor();await search.waitFor();
 assert.equal(await oldReview.count(),0,'previous response retained after focus-only switch');
 await page.context().clearCookies();await resume(null,401);
 await newReview.waitFor({state:'detached'});
 assert.equal(await newReview.count(),0,'medical response still mounted after sign-out');
 assert.equal(await search.count(),0,'previous inbox still mounted after sign-out');
 assert.equal(new URL(page.url()).hash,'#messages');
 // Leave the first page open and signed in. Do not focus it to trigger a refresh.
 await setFixtureSession(page,r,b);await resume(b);await newReview.waitFor();await search.waitFor();
 await search.fill('fixture-private-after-relogin');
 await page.waitForLoadState('networkidle');
 const accountTab=await page.context().newPage();
 try{
  await settledGoto(accountTab,r.origin+'/auth/signout?lang='+lang+'&return_to=%2F');
  assert.equal(await newReview.count(),1);
  // Simulate a delayed successful read from before sign-out. Ensure it cannot
  // restore the old session, even with no focus or page transition on this tab.
  await page.evaluate(()=>{
   const fetchNow=window.fetch,release=Promise.withResolvers();
   window.releaseOldBootstrap=release.resolve;
   window.fetch=async(...args)=>{
    const response=await fetchNow(...args);
    if(new URL(response.url).pathname==='/api/training/bootstrap'){
     window.fetch=fetchNow;
     window.oldBootstrapStatus=response.status;
     await release.promise;
    }
    return response;
   };
   window.dispatchEvent(new Event('online'));
  });
  await page.waitForFunction(()=>window.oldBootstrapStatus!==undefined);
  assert.equal(await page.evaluate(()=>window.oldBootstrapStatus),200);
  if(lang==='en')await accountTab.evaluate(()=>Object.defineProperty(window,'BroadcastChannel',{value:undefined}));
  const signedOut=accountTab.waitForResponse(response=>new URL(response.url()).pathname==='/auth/logout');
  await accountTab.locator('#logout').click();
  assert.equal((await signedOut).status(),200);
  await accountTab.waitForURL(url=>url.pathname==='/');
  assert.equal((await json(accountTab,'/api/account')).signedIn,false);
  await newReview.waitFor({state:'detached',timeout:5000});
  await page.evaluate(()=>window.releaseOldBootstrap());
  await page.waitForLoadState('networkidle');
  assert.equal(await newReview.count(),0,'old response returned after sign-out in another tab');
  assert.equal(await search.count(),0,'previous inbox retained after sign-out in another tab');
  assert.equal(new URL(page.url()).hash,'#messages');
  // A sign-in form opened before A's session can still verify B in another
  // window. The inbox must switch without waiting for focus in the first one.
  await r.resetLocalResendWindow(r.identities.b.email);
  await login(accountTab,r,'b',lang,'messages',async()=>{
   await setFixtureSession(page,r,a);await resume(a);await oldReview.waitFor();await search.waitFor();
   await search.fill('fixture-account-a-private');
   await page.waitForLoadState('networkidle');
   if(lang==='en')await accountTab.evaluate(()=>Object.defineProperty(window,'BroadcastChannel',{value:undefined}));
  });
  await accountTab.getByText(markerB,{exact:false}).first().waitFor();
  await oldReview.waitFor({state:'detached',timeout:5000});
  await newReview.waitFor();await search.waitFor();
  assert.equal(await search.inputValue(),'','previous search retained after sign-in in another tab');
  assert.equal(new URL(page.url()).hash,'#messages');
  await settleDocument(accountTab);
  // The provider and authorization grant are synthetic. The Worker exchanges the
  // one-use grant locally and sets its own session cookie on the callback.
  await search.fill('fixture-account-b-private');
  await r.provider.enableSocial();
  const provider=lang==='he'?'google':'apple';
  const start=await json(accountTab,'/auth/oauth/start',{provider,english:lang==='en',returnTo:'/?lang='+lang+'#messages'});
  const auth=new URL(start.url);
  assert.equal(auth.searchParams.get('provider'),provider);
  const callback=new URL(auth.searchParams.get('redirect_to'));
  assert.equal(callback.href,(r.workerOrigin??r.origin)+'/auth/oauth/callback');
  callback.searchParams.set('code',await r.provider.authorize(a.email,auth.searchParams.get('code_challenge')));
  if(lang==='en')await accountTab.addInitScript(()=>Object.defineProperty(window,'BroadcastChannel',{value:undefined}));
  await accountTab.goto(r.origin+callback.pathname+callback.search,{waitUntil:'commit'});
  await accountTab.waitForURL(u=>u.pathname==='/'&&u.hash==='#messages'&&u.search==='?lang='+lang);
  await accountTab.getByText(markerA,{exact:false}).first().waitFor();
  await newReview.waitFor({state:'detached',timeout:5000});
  await oldReview.waitFor();await search.waitFor();
  assert.equal(await search.inputValue(),'','previous search retained after OAuth in another tab');
  assert.equal(new URL(page.url()).hash,'#messages');
  await settleDocument(accountTab);
 }finally{await accountTab.close();}
 check(stage,{syntheticOAuth:lang==='he'?'google':'apple',otherTabSignin:true,otherTabSignout:true,hiddenDuringVerification:true,focusOnlySwitch:true,hiddenWorkoutNeedsVerification:true,offlineWorkoutPreserved:true,offlineAppointmentsHidden:true,retryAfterUnavailable:true,previousReviewCleared:true,inboxReset:true,sameAccountPreserved:true,simulatedPageRestore:true});
}
async function manage(r,owner,key,coachKey){
 const users=await owner.json('/api/user-management');const user=users.users.find(u=>u.user_id===r.identities[key].id);
 return owner.json('/api/user-management',{action:'update',userId:user.user_id,version:user.version,role:'trainee',approval:'approved',status:'active',coachId:coachKey?r.identities[coachKey].id:null,guidanceMode:coachKey?'coached':'awaiting_assignment',confirmed:true,operationId:randomUUID()});
}

async function cancelExerciseBack(page,lang,width){
 const nav=page.locator('.dc-task-nav');
 await nav.locator('[data-nav-target="library"]').click();
 await page.locator('.exercise-card .card-bottom .text-button').first().click();
 const details=page.locator('main .detail-grid');
 await details.waitFor();
 assert.equal(new URL(page.url()).hash,'#library');
 // The LAB pain map is optional in standalone builds. Publish its dirty
 // event and verify the actual detail subtree survives browser traversal.
 const panel=await details.elementHandle();
 const token=await page.evaluateHandle(()=>({}));
 const dirty=value=>page.evaluate(({token,value})=>{
  window.dispatchEvent(new CustomEvent('dc-pain-draft',{detail:{token,dirty:value}}));
 },{token,value});
 const prompts=[];
 const dismiss=async dialog=>{prompts.push(dialog.message());await dialog.dismiss();};
 page.on('dialog',dismiss);
 try{
  await dirty(true);
  await page.evaluate(()=>{
   window.addEventListener('popstate',()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{window.backSettled=true;})),{once:true});
   history.back();
  });
  await page.waitForFunction(()=>window.backSettled);
  assert.equal(prompts.length,1);
  assert.match(prompts[0],lang==='en'?/unsaved workout changes/:/שינויים שטרם נשמרו/);
  assert.equal(new URL(page.url()).hash,'#library');
  assert.ok(await panel.evaluate(el=>el.isConnected),'cancel must keep the original exercise and its draft mounted');
 }finally{
  page.off('dialog',dismiss);
  await dirty(false);
  await token.dispose();
  await panel.dispose();
 }
 await nav.locator('[data-nav-target="plan"]').click();
 await page.locator('.plan-workspace').waitFor();
 check('canceled browser back keeps exercise details and uses active language',{lang,width,syntheticPainDraftEvent:true});
}

// WebKit uses the built app and a disposable Worker over loopback HTTPS.
// Force a new document before reconnect so only the IndexedDB entry can replay.
// A crashed renderer cannot supply extra diagnostics. Preserve the original
// failing action and stack even when a secondary DOM read rejects.
const crashedPages=new WeakSet();
async function diagnostic(read){
 try{return await read();}
 catch(error){return {unavailable:String(error)};}
}

// Replace both speech constructors only for this check. No real microphone
// permission, network provider or audio is involved.
async function deniedSpeechFallback(page,row,disclosure,session,lang){
 const he=lang==='he',voice=key=>row.locator('[data-set-voice-'+key+']');
 const writes=[];
 const observe=req=>{
  if(req.method()==='PATCH'&&new URL(req.url()).pathname==='/api/training')writes.push(req.method());
 };
 await page.evaluate(()=>{
  const names=['SpeechRecognition','webkitSpeechRecognition'];
  const original=names.map(key=>Object.getOwnPropertyDescriptor(window,key));
  const starts=[];
  class DeniedSpeech{
   start(){starts.push(this.lang);this.onerror({error:'not-allowed'});}
   stop(){}
   abort(){}
  }
  window.__pilotSpeech={starts,restore(){
   names.forEach((key,i)=>{
    if(original[i])Object.defineProperty(window,key,original[i]);
    else delete window[key];
   });
   delete window.__pilotSpeech;
  }};
  for(const key of names)Object.defineProperty(window,key,{configurable:true,value:DeniedSpeech});
 });
 page.on('request',observe);
 try{
  await voice('open').click();
  const consent=voice('provider-consent'),start=voice('provider-start'),input=voice('transcript');
  await expect(start).toBeDisabled();
  const prefix=he?'60 קילו':'60 kg';
  await input.fill(prefix);
  await consent.check();
  await expect(start).toBeEnabled();
  await disclosure.click();
  await expect(input).toBeHidden();
  await disclosure.click();
  await expect(input).toHaveValue(prefix);
  await expect(consent).not.toBeChecked();
  await expect(start).toBeDisabled();
  await consent.check();
  await voice('keyboard').click();
  await expect(input).toBeFocused();
  await expect(consent).not.toBeChecked();
  assert.deepEqual(await page.evaluate(()=>window.__pilotSpeech.starts),[]);
  await consent.check();
  await start.click();
  await expect(voice('input').getByRole('status')).toContainText(he?'נחסמה':'was blocked');
  await expect(start).toBeDisabled();
  await expect(input).toHaveValue(prefix);
  await voice('keyboard').click();
  await expect(input).toBeEditable();
  await input.fill(prefix+(he?' 10 חזרות RPE 6':' 10 reps RPE 6'));
  await consent.check();
  await voice('review').click();
  await expect(voice('values').locator('strong')).toHaveText(['60 kg','10','6']);
  await expect(voice('apply')).toBeEnabled();
  await expect(page.locator('.finish-card .button.primary')).toBeDisabled();
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).click();
  await expect(consent).not.toBeChecked();
  await input.fill('');
  await voice('input').getByRole('button',{name:he?'סגירה':'Close',exact:true}).click();
  await expect(voice('input')).toHaveCount(0);
  assert.deepEqual(await page.evaluate(()=>window.__pilotSpeech.starts),[he?'he-IL':'en-US']);
  const saved=(await json(page,'/api/training')).active;
  assert.deepEqual([saved.id,saved.version,saved.items[0].results],[session.id,session.version,session.items[0].results]);
  assert.deepEqual(writes,[]);
  console.log('PASS simulated speech denial, fresh consent after collapse, manual review without writes',engine,lang);
 }finally{
  page.off('request',observe);
  if(!page.isClosed())await page.evaluate(()=>window.__pilotSpeech.restore()).catch(error=>{if(!crashedPages.has(page))throw error;});
 }
}

async function offlineCorrection(page,lang,session,disclosure){
 const context=page.context(),url=page.url(),row=page.locator('.set-line').nth(2);
 const queued=()=>page.evaluate(async id=>{
  const db=await new Promise((resolve,reject)=>{
   const open=indexedDB.open('doctorcoach-workout-sync');
   open.onsuccess=()=>resolve(open.result);
   open.onerror=()=>reject(open.error);
  });
  try{
   return await new Promise((resolve,reject)=>{
    const read=db.transaction('pending-sets').objectStore('pending-sets').getAll();
    read.onsuccess=()=>resolve(read.result.filter(q=>q.sessionId===id).map(q=>
     [q.setIndex,q.desired.actualRpe,q.desired.targetRpe,q.desired.weight]));
    read.onerror=()=>reject(read.error);
   });
  }finally{db.close();}
 },session.id);
 const writes=[];
 const observe=req=>{
  if(req.method()==='PATCH'&&new URL(req.url()).pathname==='/api/training'){
   const body=req.postDataJSON();
   writes.push([body.id,body.action,body.setIndex,body.actualRpe]);
  }
 };
 await settleDocument(page);
 page.on('request',observe);
 try{
  await context.setOffline(true);
  try{
   // Network emulation and delivery of the browser event are separate.
   await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
   await row.locator('.completed-set-summary .set-edit:enabled').click();
   await row.locator('.smart-set-fields input[type=range]').nth(2).fill('9');
   await expect(row.locator('.unsaved-note')).toContainText(lang==='he'?'שמירת שינוי':'Save the change');
   await row.locator('.set-save').click();
   await expect(row.locator('[data-completed-summary] strong')).toContainText(lang==='he'?'ממתין לסנכרון':'pending sync');
   await expect(page.locator('.finish-card .button.primary')).toBeDisabled();
   assert.deepEqual(await queued(),[[2,9,8,58]]);
   assert.deepEqual(writes,[]);
   await page.goto('about:blank');
  }finally{await context.setOffline(false);}
  await page.goto(url);
  await disclosure.waitFor();
  if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();
  await waitForTraining(page,d=>d.active?.id===session.id&&d.active.items[0].results[2].actualRpe===9,'offline RPE replay');
  await expect.poll(queued,{timeout:10000}).toEqual([]);
  await expect(page.locator('.finish-card .button.primary')).toBeEnabled();
  const saved=(await json(page,'/api/training')).active;
  const [,,corrected,next]=saved.items[0].results;
  assert.deepEqual([saved.version,saved.completedSets,corrected.weight,corrected.actualRpe,next.weight,next.weightSource],
   [session.version+1,4,58,9,57.125,'manual']);
  assert.deepEqual(writes,[[session.id,'set',2,9]]);
  (report.offlineCorrections??=[]).push({lang,engine,indexedDB:true,reopened:true,writes:writes.length,manualNext:next.weight});
  console.log('PASS WebKit IndexedDB correction persisted through reopen with one write and manual next load',lang);
 }finally{page.off('request',observe);}
}

async function workoutJourney(r,page,lang,width,owner,draftGate){
 stage=`${lang}/${width} workout`;const a=r.identities.a.id,coach=r.actor('coach');
 await manage(r,owner,'a','coach');await manage(r,owner,'b','coachB');
 await login(page,r,'coach',lang,'team?client='+a+'&tab=programs');
 assert.equal((await json(page,'/api/account')).careRole,'coach');assert.equal((await api(page,'/api/user-management')).status,403);
 const title='SYNTHETIC Pilot '+lang,items=[{...defaultPrescription('goblet'),sets:4,reps:workoutReps,weight:60,targetRpe:8,notes:'Synthetic complete journey'}];
 const payload={action:'save',clientId:a,requestId:randomUUID(),title,items,version:0,revisionOf:null};
 await r.db.exec("CREATE TRIGGER pilot_fail_save BEFORE INSERT ON coach_program_drafts BEGIN SELECT RAISE(ABORT,'synthetic storage failure'); END;");
 try{assert.notEqual((await api(page,'/api/care/draft',payload)).status,200);assert.equal((await r.db.prepare('SELECT COUNT(*) n FROM coach_program_drafts').first()).n,0);}finally{await r.db.exec('DROP TRIGGER pilot_fail_save;');}
 const draft=await json(page,'/api/care/draft',payload);assert.equal((await api(page,'/api/care/draft',payload)).status,409,'stale repeated draft cannot overwrite');
 assert.deepEqual((await json(page,'/api/care/draft?client='+a)).draft.items,draft.draft.items);
 await settledReload(page);await page.getByRole('button',{name:lang==='he'?'טעינת הטיוטה השמורה':en[he.indexOf('טעינת הטיוטה השמורה')],exact:true}).waitFor();
 const assignment={action:'assign',clientId:a,id:payload.requestId,title,items,draftVersion:draft.version};
 await json(page,'/api/care/team',assignment);await json(page,'/api/care/team',assignment);
 assert.equal((await r.db.prepare('SELECT COUNT(*) n FROM care_programs WHERE id=?').bind(payload.requestId).first()).n,1);
 coach.cookies=(await page.context().cookies()).map(c=>c.name+'='+c.value).join('; ');
 await logout(page,r,lang);await login(page,r,'a',lang,'plan');
 const plan=await json(page,'/api/program');assert.equal(plan.access.programTitle,title);assert.equal(plan.items[0].weight,60);
 if(width<=760&&!workoutOnly)await cancelExerciseBack(page,lang,width);
 await page.locator('.plan-workspace').waitFor();await page.waitForFunction(()=>/60/.test(document.querySelector('.plan-workspace')?.innerText??''));assert.match(await page.locator('.plan-workspace').innerText(),/60/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 if(deloadScenario){
  for(const offset of [28,21,14,7]){
   let h=(await json(page,'/api/training',{requestId:randomUUID(),before:0})).session;
   for(let j=0;j<4;j++){const written=await json(page,'/api/training',{action:'set',id:h.id,version:h.version,exerciseId:'goblet',setIndex:j,done:true,amount:workoutReps,weight:60,actualRpe:9},'PATCH');h=written.session??written;}
   await json(page,'/api/training',{action:'finish',id:h.id,version:h.version,after:0},'PATCH');
   const day=new Date(Date.now()-offset*86400000).toISOString().slice(0,10);
   await r.db.prepare('UPDATE training_sessions SET started_at=?,finished_at=? WHERE id=?').bind(day+'T08:00:00.000Z',day+'T09:00:00.000Z',h.id).run();
  }
  await settledReload(page);await page.locator('.plan-workspace').waitFor();
 }
 if(openingTrendScenario){
  for(let n=0;n<2;n++){
   let h=(await json(page,'/api/training',{requestId:randomUUID(),before:0})).session;
   for(let j=0;j<4;j++){const written=await json(page,'/api/training',{action:'set',id:h.id,version:h.version,exerciseId:'goblet',setIndex:j,done:true,amount:workoutReps,weight:60,actualRpe:6},'PATCH');h=written.session??written;}
   await json(page,'/api/training',{action:'finish',id:h.id,version:h.version,after:0},'PATCH');
  }
  await settledReload(page);await page.locator('.plan-workspace').waitFor();
 }
 await page.getByRole('button',{name:lang==='he'?'התחלת אימון':'Start workout',exact:true}).click();
 await page.getByRole('dialog').locator('button.button.primary.wide').click();
 await page.waitForURL(url=>url.hash==='#workout');let session=(await json(page,'/api/training')).active;assert.ok(session);
 assert.equal((await json(page,'/api/training',{requestId:session.id,before:session.before})).session.id,session.id);
 const disclosure=page.locator('.session-exercise .exercise-disclosure-toggle').first();await disclosure.waitFor();if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();await page.locator('.set-line').first().waitFor();
 const row=page.locator('.set-line').first(),fields=row.locator('.smart-set-fields input:not([type=range])');
 if(deloadScenario){
  const panel=row.locator('[data-deload=plateau]');await panel.waitFor();
  assert.equal(await fields.nth(0).inputValue(),'60');
  const before=await json(page,'/api/training'),program=await json(page,'/api/program'),mutations=[];
  const watch=req=>{if(!['GET','HEAD'].includes(req.method())&&['/api/training','/api/program'].includes(new URL(req.url()).pathname))mutations.push(req.method());};
  page.on('request',watch);
  try{
   await panel.locator('summary').click();assert.equal(await panel.locator('li:visible').count(),4);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await panel.screenshot({path:resolve(evidence,`${lang}-${width}-deload-opening.png`)});
   assert.deepEqual(await json(page,'/api/training'),before);assert.deepEqual(await json(page,'/api/program'),program);assert.deepEqual(mutations,[]);
  }finally{page.off('request',watch);}
  for(let j=0;j<4;j++){const written=await json(page,'/api/training',{action:'set',id:session.id,version:session.version,exerciseId:'goblet',setIndex:j,done:true,amount:workoutReps,weight:60,actualRpe:9},'PATCH');session=written.session??written;}
  await settledReload(page);await page.locator('.finish-card .button.primary').click();const dialog=page.getByRole('dialog');await dialog.locator('input').first().fill('0');await dialog.locator('button[type=submit]').click();await page.locator('.workout-saved').waitFor();
  const summary=page.locator('.dc-post-workout [data-deload=plateau]');await summary.waitFor();await summary.locator('summary').click();assert.equal(await summary.locator('li:visible').count(),4);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await summary.screenshot({path:resolve(evidence,`${lang}-${width}-deload-finish.png`)});
  const feed=await json(page,'/api/training');assert.equal(feed.active,null);assert.equal(feed.history[0].id,session.id);assert.equal(feed.stats.total,5);assert.equal(feed.history[0].items[0].results[0].weight,60);
  assert.deepEqual(await json(page,'/api/program'),program);
  if(decisionsScenario){
   const url='/api/care/team?trainingDecisions=1';
   assert.equal((await api(page,url)).status,403,'trainee cannot access coach decisions');
   const trainee=r.actor('a');trainee.cookies=(await page.context().cookies()).map(c=>c.name+'='+c.value).join('; ');
   const other=r.actor('coachB');await other.login();const otherBoard=await other.json(url);assert.ok(!otherBoard.clients.some(c=>c.clientId===a));
   // Recheck the read-only view using the coach's real browser session.
   await page.context().clearCookies();await r.resetLocalResendWindow(r.identities.coach.email);await login(page,r,'coach',lang,'team');
   const boardResult=await json(page,url);assert.equal(boardResult.clients.length,1);assert.equal(boardResult.clients[0].clientId,a);assert.equal(boardResult.clients[0].kind,'plateau');
   const requestWrites=[],watch=req=>{if(!['GET','HEAD'].includes(req.method())&&['/api/training','/api/program','/api/care/team','/api/care/draft'].includes(new URL(req.url()).pathname))requestWrites.push(req.method());};
   page.on('request',watch);
   try{
    await page.getByRole('tab',{name:lang==='he'?'החלטות אימון':'Training decisions',exact:true}).click();
    const board=page.locator('[data-coach-decisions]'),card=board.locator('[data-client-status=plateau]');await card.waitFor();
    await board.locator('[data-decision-filter=plateau]').click();assert.equal(await board.locator('[data-client-status]').count(),1);
    await card.locator('summary').first().click();const exercise=card.locator('[data-exercise-status=plateau]');await exercise.locator('summary').click();assert.equal(await exercise.locator('li:visible').count(),4);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await board.screenshot({path:resolve(evidence,`${lang}-${width}-coach-decisions.png`)});
    await card.getByRole('button',{name:lang==='he'?'פתיחת תיק המתאמן':'Open trainee file',exact:true}).click();
    await page.waitForURL(u=>u.hash.includes('client=')&&u.hash.includes('tab=progress'));
    assert.deepEqual(requestWrites,[]);
   }finally{page.off('request',watch);}
   assert.deepEqual(await trainee.json('/api/program'),program);
   assert.deepEqual(await trainee.json('/api/training'),feed);
   // The standalone external workspace uses the same decision component but a
   // separate scope guard, assigned program table and real API path.
   const workspaceId=randomUUID(),b=r.identities.b.id,externalUrl='/api/coach-workspaces?trainingDecisions=1&workspace='+workspaceId;
   await other.json('/api/coach-workspaces',{action:'profile',id:workspaceId,version:0,profile:{name:'Synthetic Coach B',businessName:'Synthetic Gym',specialties:'Strength',bio:''}});
   await owner.json('/api/coach-workspaces',{action:'license',workspaceId,version:1,plan:'pilot',state:'active',licenseUntil:new Date(Date.now()+30*86400000).toISOString()});
   const invite=await other.json('/api/coach-workspaces',{action:'invite',workspaceId,email:r.identities.b.email});
   const bActor=r.actor('b');await bActor.login();await bActor.json('/api/coach-workspaces',{action:'accept',code:invite.code,consent:true,profile:{name:'Synthetic trainee B',goal:'Strength',experience:'Beginner',equipment:'Weights',days:3}});
   const programId=randomUUID();await other.json('/api/coach-workspaces/programs',{action:'assign',workspaceId,clientId:b,id:programId,title:'Synthetic external plan',items});
   for(const offset of [28,21,14,7]){
    let h=(await bActor.json('/api/training',{requestId:randomUUID(),before:0})).session;
    for(let j=0;j<4;j++){const saved=await bActor.json('/api/training',{action:'set',id:h.id,version:h.version,exerciseId:'goblet',setIndex:j,done:true,amount:workoutReps,weight:60,actualRpe:8},'PATCH');h=saved.session??saved;}
    await bActor.json('/api/training',{action:'finish',id:h.id,version:h.version,after:0},'PATCH');
    const day=new Date(Date.now()-offset*86400000).toISOString().slice(0,10);
    await r.db.prepare('UPDATE training_sessions SET started_at=?,finished_at=? WHERE id=?').bind(day+'T08:00:00.000Z',day+'T09:00:00.000Z',h.id).run();
   }
   assert.equal((await other.json(externalUrl)).clients[0].kind,'stable');
   assert.equal((await api(page,externalUrl)).status,404,'different coach cannot read external workspace');
   assert.equal((await other.json(url)).clients[0].reason,'no-program','clinic board does not expose workspace program history');
   const externalBefore=await bActor.json('/api/training'),externalPlan=await bActor.json('/api/program');
   await settledGoto(page,'about:blank');await page.context().clearCookies();
   const pair=other.cookies.split('; ').find(v=>v.startsWith('__Host-dc_session='));assert.ok(pair);
   await page.context().addCookies([{name:'__Host-dc_session',value:pair.slice('__Host-dc_session='.length),url:r.origin,secure:true,httpOnly:true,sameSite:'Strict'}]);
   await settledGoto(page,r.origin+'/coaching?lang='+lang);
   await page.getByRole('button',{name:lang==='he'?'החלטות אימון':'Training decisions',exact:true}).click();
   const externalBoard=page.locator('[data-coach-decisions]'),externalCard=externalBoard.locator('[data-client-status=stable]');await externalCard.waitFor();assert.equal(await externalBoard.locator('[data-client-status]').count(),1);
   await externalCard.locator('summary').first().click();const externalExercise=externalCard.locator('[data-exercise-status=stable]');await externalExercise.locator('summary').click();assert.equal(await externalExercise.locator('li:visible').count(),3);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await externalBoard.screenshot({path:resolve(evidence,`${lang}-${width}-external-coach-decisions.png`)});
   await externalCard.getByRole('button',{name:lang==='he'?'פתיחת תיק המתאמן':'Open trainee file',exact:true}).click();
   await page.getByRole('heading',{name:'Synthetic trainee B',exact:true}).waitFor();
   assert.deepEqual(await bActor.json('/api/training'),externalBefore);assert.deepEqual(await bActor.json('/api/program'),externalPlan);
   (report.smartTraining55??=[]).push({language:lang,width,plateau:true,isolatedOtherCoach:true,traineeDenied:true,planUnchanged:true,historyUnchanged:true,readOnly:true,externalStable:true,externalPlanUnchanged:true,externalHistoryUnchanged:true});
  }
  check(stage,{deload:true,priorWorkouts:4,openingEvidence:4,finishEvidence:4,planUnchanged:true,readOnly:true,realPersistence:true});
  return {sessionId:session.id,coach};
 }
 if(openingTrendScenario){
  const panel=row.locator('[data-opening-reason=increase]');await panel.waitFor();assert.equal(await fields.nth(0).inputValue(),'60');
  await panel.screenshot({path:resolve(evidence,`${lang}-${width}-opening-history.png`)});
  await panel.getByRole('button',{name:lang==='he'?'בחירת האומדן לסט הראשון':'Use estimate for first set'}).click();
  await waitForTraining(page,d=>{const s=d.active?.items?.[0]?.results?.[0];return s?.weight===61.5&&s.weightSource==='manual'&&!s.done;},'manual opening load');
  assert.equal(await fields.nth(0).inputValue(),'61.5');assert.equal((await json(page,'/api/program')).items[0].weight,60);
  (report.smartTraining53??=[]).push({language:lang,width,priorWorkouts:2,initial:60,applied:61.5,manual:true,planUnchanged:true});console.log('PASS Smart Training 5.3 opening estimate persisted',lang,width);
 }

 if(!workoutOnly)await deniedSpeechFallback(page,row,disclosure,session,lang);
 // Coached target is a separate, immutable prescription; fill actual effort only.
 assert.equal(await fields.nth(2).isDisabled(),true);assert.equal(await fields.nth(2).inputValue(),'8');
 await fields.nth(0).fill('60');const ranges=row.locator('.smart-set-fields input[type=range]');assert.equal(await ranges.count(),3);assert.equal(await ranges.nth(1).isDisabled(),true);if(mobileTouch)await touchQuickValues(page,row,fields,ranges,lang,width);else{await ranges.nth(0).fill(String(workoutReps));await ranges.nth(2).fill('6');}assert.equal(await fields.nth(1).inputValue(),String(workoutReps));assert.equal(await fields.nth(3).inputValue(),'6');
 await row.getByText(lang==='he'?'קל מהיעד':'Easier than target',{exact:false}).waitFor();
 assert.match(await row.locator('.workout-recommendation').innerText(),highRepScenario?/61[.,]5/:/62[.,]8571/);
 if(highRepScenario){assert.match(await row.locator('.workout-recommendation').innerText(),lang==='he'?/ללא אומדן e1RM/:/no e1RM estimate/);assert.match(await row.locator('.smart-set-metrics').innerText(),/e1RM:\s*—/);}
 const firstSave=row.locator('.set-save');
 const firstWrites=[];
 const observeFirst=req=>{
  if(req.method()!=='PATCH'||new URL(req.url()).pathname!=='/api/training')return;
  const body=req.postDataJSON();
  if(body.action==='set'&&body.id===session.id&&body.setIndex===0)firstWrites.push(body.done);
 };
 page.on('request',observeFirst);
 try{
  if(engine==='webkit'){
   // Keep the tap away from the sticky footer. Exercise one real touch
   // gesture in the iPhone viewport, including the browser-generated click.
   await firstSave.evaluate(el=>{
    el.scrollIntoView({block:'center',behavior:'instant'});
    el.addEventListener('pointerdown',e=>{el.dataset.pilotPointer=e.pointerType;},{once:true});
    for(const event of ['pointerup','pointercancel']){
     el.addEventListener(event,()=>{el.dataset.pilotRelease=event;},{once:true});
    }
    el.addEventListener('click',()=>{el.dataset.pilotClick='yes';},{once:true});
   });
   const button=await firstSave.elementHandle();
   await firstSave.tap();
   await row.locator('.completed-set-summary').waitFor();
   assert.equal(await button.getAttribute('data-pilot-pointer'),'touch');
   assert.equal(await button.getAttribute('data-pilot-click'),'yes');
  }else{
   await firstSave.click();
   await row.locator('.completed-set-summary').waitFor();
  }
  // The optimistic summary can appear before the queued PATCH is even sent.
  // Keep observing through the persisted result, including the precise next load.
  await waitForTraining(page,data=>{
   const results=data.active?.items?.[0]?.results;
   return results?.[0]?.done===true&&results[0].actualRpe===6&&results[0].amount===workoutReps&&results[0].weight===60&&results[1].weightSource==='automatic'&&Math.abs(results[1].weight-expectedNext)<0.0001;
  },'automatic next-set load');
  assert.deepEqual(firstWrites.filter(Boolean),[true],'exactly one first-set completion');
  if(engine==='webkit')console.log('PASS first set completed with one WebKit tap',lang,width);
  else console.log('PASS first set persisted with one completion request',lang,width);
 }catch(error){
  const active=(await json(page,'/api/training').catch(()=>null))?.active;
  console.error('PILOT first set diagnostic',{firstWrites,done:active?.items[0]?.results[0]?.done,
   gesture:await diagnostic(()=>firstSave.evaluateAll(nodes=>nodes.map(el=>[el.dataset.pilotPointer,el.dataset.pilotClick,el.disabled,el.dataset.pilotRelease])))});
  throw error;
 }finally{page.off('request',observeFirst);}
 session=(await json(page,'/api/training')).active;assert.equal(session.items[0].results[0].actualRpe,6);assert.equal(session.items[0].results[0].amount,workoutReps);assert.equal(session.items[0].results[0].weight,60);
 assert.equal(session.items[0].results[1].weightSource,'automatic');
 assert.ok(Math.abs(session.items[0].results[1].weight-expectedNext)<0.0001,'continuous recommendation must not be rounded to equipment increments: actual '+session.items[0].results[1].weight);
 const firstNextLoad=session.items[0].results[1].weight;
 if(!highRepScenario){
  await row.locator('.completed-set-summary .set-edit:enabled').click();
  const corrected=fields.first();
  await corrected.fill('6');
  await page.waitForTimeout(1450); // Longer than the 900 ms autosave delay.
  const interim=(await json(page,'/api/training')).active;
  assert.deepEqual([interim.version,interim.items[0].results[0].weight,interim.items[0].results[1].weight],
   [session.version,60,firstNextLoad],'typing a correction must not commit a prefix or change the next load');
  assert.ok(await corrected.evaluate(el=>el===document.activeElement));
  await corrected.pressSequentially('5');
  await corrected.blur();
  await waitForTraining(page,d=>d.active?.items[0].results[0].weight===65&&Math.abs(d.active.items[0].results[1].weight-68.095238)<0.0001,'corrected weight and automatic next set');
  await row.locator('.set-save.saved:enabled').waitFor();
  await corrected.fill('60');
  await row.locator('.set-save').click();
  await waitForTraining(page,d=>d.active?.items[0].results[0].weight===60&&d.active.items[0].results[1].weight===firstNextLoad,'explicit correction and restored next set');
  session=(await json(page,'/api/training')).active;
  assert.equal(session.version,interim.version+2,'exactly one write per correction');
  (report.weightCorrections??=[]).push({lang,width,paused:true,blur:true,explicitSave:true,writes:2});console.log('PASS paused weight correction and explicit save',lang,width);
  await row.locator('.set-save.saved:enabled').waitFor();
  await ranges.first().fill('8');
  await waitForTraining(page,d=>d.active?.items[0].results[0].amount===8&&d.active.items[0].results[1].weight===60,'reps slider adjusts next load');
  await row.locator('.set-save.saved:enabled').waitFor();
  const reps=fields.nth(1);
  await reps.fill('1');
  await page.waitForTimeout(1450);
  const paused=(await json(page,'/api/training')).active;
  assert.deepEqual([paused.version,paused.items[0].results[0].amount,paused.items[0].results[1].weight],
   [session.version+1,8,60],'a pause while correcting reps must not change the workout or recommendation');
  assert.ok(await reps.evaluate(el=>el===document.activeElement));
  await reps.pressSequentially('0');
  await reps.blur();
  await waitForTraining(page,d=>d.active?.items[0].results[0].amount===10&&d.active.items[0].results[1].weight===firstNextLoad,'corrected reps and next load');
  session=(await json(page,'/api/training')).active;
  assert.equal(session.version,paused.version+1,'exactly one write for the completed correction');
  console.log('PASS paused repetition correction and slider',lang,width);
  await row.locator('.set-save.saved:enabled').waitFor();
  const actual=fields.nth(3);
  await actual.fill('9');
  await page.waitForTimeout(1450);
  const midEffort=(await json(page,'/api/training')).active;
  assert.deepEqual([midEffort.version,midEffort.items[0].results[0].actualRpe,midEffort.items[0].results[1].weight],
   [session.version,6,firstNextLoad],'typing a decimal effort must not save its integer prefix');
  assert.ok(await actual.evaluate(el=>el===document.activeElement));
  await actual.pressSequentially(lang==='he'?',5':'.5');
  await actual.press('Enter');
  await waitForTraining(page,d=>d.active?.items[0].results[0].actualRpe===9.5&&d.active.items[0].results[1].weight===57.8571,'decimal actual and recalculated load');
  await row.locator('.set-save.saved:enabled').waitFor();
  assert.equal(await fields.nth(2).inputValue(),'8');
  await ranges.nth(2).fill('6');
  await waitForTraining(page,d=>d.active?.items[0].results[0].actualRpe===6&&d.active.items[0].results[1].weight===firstNextLoad,'actual slider restores estimate');
  session=(await json(page,'/api/training')).active;
  assert.equal(session.version,midEffort.version+2,'exactly one save each for keyboard and slider');
  console.log('PASS paused decimal effort and slider',lang,width);
 }
 // Smart Training 5.2 actual set-row proof: correction without opt-in retains
 // the old number but the UI warns that it is not a current recommendation.
 if(highRepScenario){
  const nextRow=page.locator('.set-line').nth(1);
  await nextRow.locator('[data-load-state=automatic]').waitFor();
  const changed=await json(page,'/api/training',{action:'set',id:session.id,version:session.version,exerciseId:'goblet',setIndex:0,done:true,amount:workoutReps,weight:60,actualRpe:9,autoNextLoad:false,step:0},'PATCH');
  session=changed.session??changed;
  assert.equal(session.items[0].results[1].weight,firstNextLoad);
  const freshEstimate=nextSetLoad(session.items[0],0,session,0).weight;
  assert.ok(freshEstimate<60);
  await settledReload(page);await disclosure.waitFor();if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();
  await nextRow.locator('[data-load-state=review]').waitFor();
  await nextRow.screenshot({path:resolve(evidence,`${lang}-${width}-stale-auto-load.png`)});
  await nextRow.getByRole('button',{name:lang==='he'?/השתמשו באומדן המעודכן/:/Use updated estimate/}).click();
  await nextRow.locator('[data-load-state=automatic]').waitFor();
  await waitForTraining(page,data=>Math.abs(data.active?.items?.[0]?.results?.[1]?.weight-freshEstimate)<1e-6,'refreshed next-set load');
  session=(await json(page,'/api/training')).active;
  const restored=await json(page,'/api/training',{action:'set',id:session.id,version:session.version,exerciseId:'goblet',setIndex:0,done:true,amount:workoutReps,weight:60,actualRpe:6,autoNextLoad:true,step:0},'PATCH');
  session=restored.session??restored;assert.ok(Math.abs(session.items[0].results[1].weight-firstNextLoad)<1e-6);
  (report.smartTraining52??=[]).push({language:lang,width,stale:firstNextLoad,refreshed:freshEstimate,persisted:true});console.log('PASS Smart Training 5.2 stale refresh persisted',lang,width);
 }

 const stale=await api(page,'/api/training',{action:'set',id:session.id,version:session.version-1,exerciseId:'goblet',setIndex:0,done:true,amount:workoutReps,weight:1,actualRpe:6},'PATCH');assert.equal(stale.status,409);
 await settledReload(page);await disclosure.waitFor();if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();await page.locator('.set-line').first().waitFor();
 assert.equal((await json(page,'/api/training')).active.items[0].results[0].weight,60);
 for(const [index,weight] of [[1,59],[2,58]]){
  const set=page.locator('.set-line').nth(index),inputs=set.locator('.smart-set-fields input:not([type=range])');
  const duringDraft=index===1&&!!draftGate;
  const hold=index===2&&!!draftGate;
  const writes=[];
  const observe=req=>{
   if(req.method()!=='PATCH'||new URL(req.url()).pathname!=='/api/training')return;
   const body=req.postDataJSON();
   if(body.action==='set'&&body.setIndex===index)writes.push({done:body.done,weight:body.weight,amount:body.amount,actualRpe:body.actualRpe});
  };
  page.on('request',observe);
  try{
   await inputs.nth(0).fill(String(weight));await inputs.nth(1).fill(String(workoutReps));
   // The second click precedes its receipt. The third receipt must arrive
   // between native pointerdown and pointerup, independent of scrolling time.
   const button=set.locator('.set-save');
   const actual=inputs.nth(3);
   await actual.fill('6');
   if(duringDraft||hold){
    await page.waitForTimeout(1250);
    assert.ok(await actual.evaluate(el=>el===document.activeElement));
    assert.equal(writes.length,0,'typing effort must stay local until confirmation');
   }
   const confirmDraft=async()=>{
    const [request]=await Promise.all([
     page.waitForRequest(req=>req.method()==='PATCH'&&new URL(req.url()).pathname==='/api/training'&&isDraft(req.postDataJSON(),index)),
     actual.blur()
    ]);
    return request;
   };
   if(duringDraft){
    try{
     await confirmDraft();
     await set.locator('.set-save[aria-busy=true]').waitFor();
     assert.ok(await button.isEnabled(),'completion must remain available during this set’s draft');
     await button.click();
     assert.ok(await button.isDisabled(),'one completion queued');
     assert.equal(writes.filter(w=>w.done).length,0);
    }finally{draftGate.second.resolve();}
   }else if(hold){
    try{
     const draft=await confirmDraft();
     await set.locator('.set-save[aria-busy=true]').waitFor();
     await button.hover();
     await button.evaluate(b=>b.addEventListener('pointerdown',()=>{b.dataset.pressed='yes';},{once:true}));
     await page.mouse.down();
     try{
      assert.equal(await button.getAttribute('data-pressed'),'yes','press must land on the draft button');
      draftGate.third.resolve();
      const [response]=await Promise.all([draft.response(),page.waitForTimeout(1150)]);
      assert.equal(response?.status(),200);
      assert.equal(await response.finished(),null);
      assert.ok(await button.isEnabled(),'keep the button enabled through the draft receipt');
      assert.equal(writes.filter(w=>w.done).length,0,'a hold alone must not finish the set');
     }finally{await page.mouse.up();}
    }finally{draftGate.third.resolve();}
   }else{
    await button.click();
   }
   await set.locator('.completed-set-summary').waitFor();
   await waitForTraining(page,data=>{
    const result=data.active?.items[0]?.results[index];
    return data.active?.id===session.id&&result?.done===true&&result.weight===weight&&result.amount===workoutReps&&result.actualRpe===6;
   },'manual set '+(index+1));
   assert.deepEqual(writes.filter(w=>w.done),[{done:true,weight,amount:workoutReps,actualRpe:6}]);
   if(duringDraft)console.log('PASS second set clicked during paused draft, confirmed one completion',lang,width);
   if(hold)console.log('PASS third set held across autosave, confirmed one completion',lang,width);
  }catch(error){
   const active=(await json(page,'/api/training').catch(()=>null))?.active;
   const stored=active?.items[0]?.results[index];
   console.error('PILOT set diagnostic',{index,writes,completed:active?.completedSets,done:stored?.done,weight:stored?.weight,actualRpe:stored?.actualRpe,summary:await diagnostic(()=>set.locator('.completed-set-summary').isVisible())});
   throw error;
  }finally{page.off('request',observe);}
 }
 await page.locator('.set-line').nth(2).locator('.completed-set-summary').getByText(lang==='he'?'ירידה בביצוע בשלושה סטים: לא מוצעת עלייה במשקל.':'Declining performance across three sets: no increase suggested.',{exact:true}).waitFor();
 session=(await json(page,'/api/training')).active;assert.equal(session.items[0].results[3].weight,58);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 await page.screenshot({path:resolve(evidence,`${lang}-${width}-fatigue-ceiling.png`),fullPage:true});
 const last=page.locator('.set-line').nth(3),lastFields=last.locator('.smart-set-fields input:not([type=range])');
 const weightField=lastFields.nth(0);
 await weightField.fill('');
 await weightField.blur();
 await expect(weightField).toHaveAttribute('aria-invalid','true');
 const weightError=last.locator('[id$="-weight-error"]');
 await expect(weightError).toContainText(lang==='he'?'הזינו 0':'Use 0');
 assert.equal(await weightField.getAttribute('aria-describedby'),await weightError.getAttribute('id'));
 await expect(last.locator('.set-save')).toBeDisabled();
 await weightField.fill('57.125');
 await expect(weightError).toHaveCount(0);
 await expect(weightField).toHaveAttribute('aria-invalid','false');
 await lastFields.nth(1).fill(String(workoutReps));await lastFields.nth(3).fill('8');
 // A pending IndexedDB summary is visible before the PATCH completes.
 // Confirm the exact server receipt and local queue cleanup before reloading.
 const [receipt]=await Promise.all([
  page.waitForResponse(response=>{
   const request=response.request();
   if(request.method()!=='PATCH'||new URL(request.url()).pathname!=='/api/training')return false;
   const body=request.postDataJSON();
   return body.id===session.id&&body.action==='set'&&body.exerciseId==='goblet'&&body.setIndex===3&&body.done===true;
  }),
  last.locator('.set-save').click(),
 ]);
 assert.equal(receipt.status(),200);
 const confirmed=(await receipt.json()).session;
 assert.equal(confirmed.id,session.id);assert.equal(confirmed.completedSets,4);
 const finalSet=confirmed.items[0].results[3];
 assert.equal(finalSet.done,true);assert.equal(finalSet.weight,57.125);assert.equal(finalSet.weightSource,'manual');
 assert.equal(finalSet.amount,workoutReps);assert.equal(finalSet.actualRpe,8);
 await last.locator('.completed-set-summary .set-edit:enabled').waitFor();
 console.log('PASS fourth set confirmed before reload',lang,width);
 await settledReload(page);await disclosure.waitFor();if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();
 session=(await json(page,'/api/training')).active;assert.equal(session.completedSets,4);assert.equal(session.items[0].results[3].weight,57.125);assert.equal(session.items[0].results[3].weightSource,'manual');
 const checkOffline=engine==='webkit'&&!workoutOnly;
 if(checkOffline)await offlineCorrection(page,lang,session,disclosure);
 await page.locator('.finish-card .button.primary').click();const dialog=page.getByRole('dialog');await dialog.locator('input').first().fill('0');await dialog.locator('button[type=submit]').click();await page.locator('.workout-saved').waitFor();
 // Weekly aggregate intentionally rounds to one decimal; stored set loads above
 // and history below must retain the exact manually entered 57.125 kg.
 const feed=await json(page,'/api/training');assert.equal(feed.active,null);assert.equal(feed.history[0].id,session.id);assert.equal(feed.stats.total,openingTrendScenario?3:1);const progress=await json(page,'/api/progress');assert.equal(progress.current.completed,openingTrendScenario?3:1);assert.equal(progress.current.sets,openingTrendScenario?12:4);assert.equal(progress.current.volume,openingTrendScenario?10711.9:highRepScenario?3511.9:2341.3);
 await page.screenshot({path:resolve(evidence,`${lang}-${width}-workout-saved.png`),fullPage:true});
 const oldSession=await logout(page,r,lang);await localFreshLoginWindow(r,'a',(p,b)=>api(page,p,b));
 // The throttle check left a real synthetic challenge. Keep its form open
 // while the same address signs in from the workout tab with a newer code.
 const oldCodeTab=await page.context().newPage();
 oldCodeTab.setDefaultTimeout(12000);
 oldCodeTab.on('pageerror',e=>report.browserErrors.push(e.message));
 try{
  await oldCodeTab.addInitScript(offset=>{
   const now=Date.now;
   Date.now=()=>now()+offset;
  },lang==='en'?3600000:-3600000);
  await oldCodeTab.goto(r.origin+'/auth/signin?lang='+lang+'&return_to='+encodeURIComponent('/?lang='+lang+'#plan'));
  await oldCodeTab.locator('#code-form button:enabled').first().waitFor();
  const countdown=await oldCodeTab.locator('#resend-state').innerText();
  const seconds=countdown.endsWith('שנייה אחת')?1:Number(countdown.match(/\d+/)?.[0]);
  assert.ok(seconds>=1&&seconds<=60,countdown);
  assert.ok(await oldCodeTab.locator('#resend').isDisabled());
  await page.bringToFront();
  await login(page,r,'a',lang,'history');
  await oldCodeTab.bringToFront();
  await oldCodeTab.locator('#code-form input').fill('012345');
  const rejected=oldCodeTab.waitForResponse(r.origin+'/auth/verify');
  await oldCodeTab.locator('#code-form button').first().click();
  assert.equal((await rejected).status(),412);
  const reads=[];
  oldCodeTab.on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(path.startsWith('/auth/')&&req.method()==='POST')reads.push([path,req.postDataJSON()]);
  });
  await oldCodeTab.locator('#retry-signin').click();
  await oldCodeTab.locator('#email-form button:enabled').waitFor();
  assert.deepEqual(reads,[['/auth/pending',{email:r.identities.a.email}]]);
  assert.equal(await oldCodeTab.locator('#email-form input').inputValue(),r.identities.a.email);
  assert.equal(await oldCodeTab.locator('#code-form input').inputValue(),'');
  assert.equal(new URL(oldCodeTab.url()).pathname,'/auth/signin');
  console.log('PASS rejected OTP stayed separate from same-email history login',lang,width);
 }finally{await oldCodeTab.close();await page.bringToFront();}
 const freshCookies=(await page.context().cookies()).map(c=>c.name+'='+c.value).join('; ');assert.notEqual(freshCookies,oldSession);
 const history=(await json(page,'/api/training')).history;assert.equal(history[0].id,session.id);assert.equal(history[0].items[0].results[0].weight,60);assert.equal(history[0].items[0].results[0].actualRpe,6);assert.equal((await json(page,'/api/program')).access.programTitle,title);
 // The history widget starts its activity and cardio reads after authentication.
 // A prior networkidle event can precede both. Wait for their rendered result before reload.
 if(engine==='webkit')await page.locator('.weekly-activity-summary dl').waitFor({state:'attached'});
 await settledReload(page);await page.locator('[data-progress-topic="overview"]').waitFor();
 // Measure actual component work, not a machine-dependent wall-clock limit.
 assert.equal(await page.locator('#workout-history-list').count(),0,'unvisited strength panel must not mount its history');
 assert.equal(await page.locator('#medical-progress-timeline').getAttribute('data-deferred-mounted'),'false');
 await page.locator('[data-progress-topic="strength"]').click();await page.locator('#workout-history-list').waitFor();assert.equal((await json(page,'/api/training')).history[0].id,session.id);
 const historyEntry=page.locator('details.history-session').first();
 assert.equal(await historyEntry.getAttribute('data-deferred-mounted'),'false');
 assert.equal(await historyEntry.locator('.session-details').count(),0);
 await page.locator('#workout-history-list').click();await historyEntry.locator(':scope > summary').click();
 await historyEntry.locator('.session-details').waitFor();assert.equal(await historyEntry.getAttribute('data-deferred-mounted'),'true');
 await historyEntry.locator(':scope > summary').click();assert.equal(await historyEntry.locator('.session-details').count(),1);
 console.log('PERFORMANCE verified lazy progress topics, timeline and native session disclosure',lang,width);
 assert.equal(history[0].items[0].results[3].weight,57.125);
 if(checkOffline){
  assert.equal(history.filter(row=>row.id===session.id).length,1);
  assert.equal(history[0].items[0].results[2].actualRpe,9);
  assert.equal(history[0].items[0].results[3].weightSource,'manual');
 }
 const techReviewFile=process.env.DC_PILOT_TECH_REVIEW_FILE;
 if(techReviewFile){
  const technique=page.locator('.dc-progress-technique');if(await technique.getAttribute('open')===null)await technique.locator(':scope > summary').click();
  const panel=page.locator('[data-technique-review="local-only"]');await panel.waitFor();const before=(await json(page,'/api/training')).history[0],mutations=[];
  const listener=req=>{if(!['GET','HEAD'].includes(req.method())&&['/api/training','/api/program'].includes(new URL(req.url()).pathname))mutations.push(req.method());};page.on('request',listener);
  try{await panel.locator('input[type=file]').setInputFiles(resolve(techReviewFile));await panel.locator('tbody tr').first().waitFor();assert.ok(await panel.locator('tbody tr').count()>0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual((await json(page,'/api/training')).history[0],before);assert.deepEqual(mutations,[]);
   await panel.getByRole('button',{name:lang==='he'?'נקה סקירה':'Clear review'}).click();assert.equal(await panel.locator('tbody tr').count(),0);await panel.locator('input[type=file]').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({automaticLoadAdjustment:true}))});await panel.getByRole('alert').waitFor();assert.deepEqual((await json(page,'/api/training')).history[0],before);assert.deepEqual(mutations,[]);
  }finally{page.off('request',listener);}
 }

 const seriesFile=process.env.DC_PILOT_TECH_SERIES_FILE;
 if(seriesFile){
  const technique=page.locator('.dc-progress-technique');if(await technique.getAttribute('open')===null)await technique.locator(':scope > summary').click();
  const panel=page.locator('[data-technique-intelligence="local-only"]');await panel.waitFor();const prior=(await json(page,'/api/training')).history[0],mutations=[];
  const observe=req=>{if(!['GET','HEAD'].includes(req.method())&&['/api/training','/api/program'].includes(new URL(req.url()).pathname))mutations.push(req.method());};page.on('request',observe);
  try{const original=JSON.parse(await readFile(resolve(seriesFile),'utf8')),second=structuredClone(original);for(const r of second.groups.flat())r.angleExcursion-=1;
   const a=panel.locator('[data-series-slot="0"]'),b=panel.locator('[data-series-slot="1"]');await a.locator('input[type=file]').setInputFiles(resolve(seriesFile));await a.locator('tbody tr').first().waitFor();await b.locator('input[type=file]').setInputFiles({name:'synthetic-second-set.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(second))});await b.locator('tbody tr').first().waitFor();
   for(const [slot,rpe] of [[a,7],[b,8]]){await slot.locator('[data-series-context="weight"]').fill('100');await slot.locator('[data-series-context="reps"]').fill(String(original.groups.flat().length));await slot.locator('[data-series-context="rpe"]').fill(String(rpe));}
   await panel.locator('input[type=checkbox]').check();await panel.locator('[data-series-comparison]').getByText(/RPE \+1\.0/).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await b.locator('[data-series-context="weight"]').fill('101');await panel.locator('[data-series-comparison]').getByText(lang==='he'?'להשוואה זו נדרשים משקל ומספר חזרות זהים':'This comparison requires matching load and reps').waitFor();
   await b.getByRole('button',{name:lang==='he'?'נקה סט 2':'Clear set 2'}).click();assert.equal(await panel.locator('[data-series-comparison]').count(),0);await b.locator('input[type=file]').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...second,automaticLoadAdjustment:true}))});await b.getByRole('alert').waitFor();assert.deepEqual((await json(page,'/api/training')).history[0],prior);assert.deepEqual(mutations,[]);
  }finally{page.off('request',observe);}
 }

 const profileFile=process.env.DC_PILOT_MOVEMENT_PROFILE_FILE;let feedbackPayload=null;
 if(profileFile){
  const technique=page.locator('.dc-progress-technique');if(await technique.getAttribute('open')===null)await technique.locator(':scope > summary').click();
  const panel=page.locator('[data-movement-profile="local-only"]');await panel.waitFor();const before=(await json(page,'/api/training')).history[0],mutations=[];
  const observe=req=>{if(!['GET','HEAD'].includes(req.method())&&['/api/training','/api/program'].includes(new URL(req.url()).pathname))mutations.push(req.method());};page.on('request',observe);
  try{const original=JSON.parse(await readFile(resolve(profileFile),'utf8'));const add=async(day,series,rpe,weight=100)=>{await panel.locator('[data-profile-series]').setInputFiles({name:'synthetic-session.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(series))});await panel.locator('[data-profile-date]').waitFor();await panel.locator('[data-profile-date]').fill('2026-10-0'+day);await panel.locator('[data-profile-weight]').fill(String(weight));await panel.locator('[data-profile-reps]').fill(String(series.groups.flat().length));await panel.locator('[data-profile-rpe]').fill(String(rpe));await panel.locator('[data-profile-attest]').check();await panel.locator('[data-profile-add]').click();};
   for(let i=1;i<=4;i++){const x=structuredClone(original);for(const r of x.groups.flat())r.angleExcursion-=i-1;await add(i,x,i===4?8:7);await panel.locator('tbody tr').nth(i-1).waitFor();}
   await panel.locator('[data-profile-comparison]').getByText(/RPE \+1\.0/).waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await add(5,original,7);await panel.getByRole('alert').waitFor();assert.equal(await panel.locator('tbody tr').count(),4);
   const downloadPromise=page.waitForEvent('download');await panel.locator('[data-profile-download]').click();const dl=await downloadPromise,content=await readFile(await dl.path());const payload=JSON.parse(content);assert.equal(payload.sessions.length,4);assert.equal(payload.automaticLoadAdjustment,false);assert.equal(payload.ownerId,undefined);
   await settledReload(page);await page.locator('[data-progress-topic="strength"]').click();await page.locator('.dc-progress-technique > summary').click();await panel.waitFor();assert.equal(await panel.locator('tbody tr').count(),0);await panel.locator('[data-profile-import-confirm]').check();await panel.locator('[data-profile-import]').setInputFiles({name:'profile.json',mimeType:'application/json',buffer:content});await panel.locator('tbody tr').nth(3).waitFor();await panel.locator('[data-profile-comparison]').getByText(/RPE \+1\.0/).waitFor();
   if(process.env.DC_PILOT_TECH_FEEDBACK==='1'){const draft=panel.locator('[data-technique-feedback-draft]');await draft.getByText(/RPE \+1\.0/).waitFor();await draft.locator('[data-feedback-date]').selectOption('2026-10-01');const p=page.waitForEvent('download');await draft.locator('[data-feedback-download]').click();const d=await p;assert.equal(JSON.parse(await readFile(await d.path())).profile.sessions.length,1);await draft.locator('[data-feedback-date]').selectOption('2026-10-04');const q=page.waitForEvent('download');await draft.locator('[data-feedback-download]').click();const f=await q;feedbackPayload=await readFile(await f.path());assert.equal(JSON.parse(feedbackPayload).profile.sessions.length,4);}
   await panel.locator('[data-profile-import-confirm]').check();await panel.locator('[data-profile-import]').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...payload,independentlyValidated:true}))});await panel.getByRole('alert').waitFor();assert.equal(await panel.locator('tbody tr').count(),4);await panel.locator('[data-profile-clear]').click();assert.equal(await panel.locator('tbody tr').count(),0);assert.deepEqual((await json(page,'/api/training')).history[0],before);assert.deepEqual(mutations,[]);
  }finally{page.off('request',observe);}
 }

 if(feedbackPayload){
  const trainee=r.actor('a');trainee.cookies=(await page.context().cookies()).map(c=>c.name+'='+c.value).join('; ');const before=(await trainee.json('/api/training')).history[0],program=await trainee.json('/api/program');
  await r.resetLocalResendWindow(r.identities.coach.email);await coach.login();await viewAs(page,r,coach,lang);await settledGoto(page,r.origin+'/?lang='+lang+'#team?client='+a+'&tab=progress');
  const panel=page.locator('[data-coach-technique-feedback="review"]');await panel.waitFor();assert.equal((await json(page,'/api/account')).careRole,'coach');const posts=[];const watch=req=>{if(req.method()==='POST'&&new URL(req.url()).pathname==='/api/messages')posts.push(req.postDataJSON());};page.on('request',watch);
  try{await panel.locator('[data-coach-feedback-file]').setInputFiles({name:'feedback.json',mimeType:'application/json',buffer:feedbackPayload});await panel.locator('[data-coach-feedback-decision]').waitFor();await panel.locator('[data-coach-feedback-decision]').selectOption('reviewed-for-discussion');await panel.locator('[data-coach-feedback-note]').fill('SYNTHETIC coach reviewed for discussion');assert.equal(await panel.locator('[data-coach-feedback-send]').count(),0);
   await panel.locator('[data-coach-feedback-source]').check();await panel.locator('[data-coach-feedback-preview]').waitFor();assert.equal(await panel.locator('[data-coach-feedback-send]').isEnabled(),false);assert.equal(posts.length,0);await panel.locator('[data-coach-feedback-confirm]').check();await panel.locator('[data-coach-feedback-send]').click();await panel.getByText(lang==='he'?'המשוב נשלח בהודעה למתאמן.':'Feedback sent to the trainee’s messages.',{exact:true}).waitFor();assert.equal(posts.length,1);assert.equal(posts[0].clientId,a);assert.equal(posts[0].channel,'training');
   const messages=await trainee.json('/api/messages?client='+encodeURIComponent(a)+'&channel=training'),m=messages.messages.find(x=>x.id===posts[0].id);assert.equal(m.authorRole,'coach');assert.equal(m.content,posts[0].content);assert.ok(m.content.includes('SYNTHETIC coach reviewed for discussion'));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   assert.deepEqual((await trainee.json('/api/training')).history[0],before);assert.deepEqual(await trainee.json('/api/program'),program);
  }finally{page.off('request',watch);}
  await viewAs(page,r,trainee,lang);await settledGoto(page,r.origin+'/?lang='+lang+'#history');await page.locator('[data-progress-topic="strength"]').click();await page.locator('#workout-history-list').waitFor();assert.equal(await page.locator('[data-coach-technique-feedback]').count(),0);
 }

 const medicalTimeline=await json(page,'/api/medical-timeline');assert.equal(medicalTimeline.clientId,a);assert.ok(Array.isArray(medicalTimeline.events));
 check(stage,{savedWorkout:session.id,actualRpe:6,repetitions:workoutReps,weight:60,nextLoad:firstNextLoad,completedSets:4,fatigueCeiling:58,manualFinalLoad:57.125,realPersistence:true,techniqueReviewReadOnly:!!techReviewFile,techniqueSeriesReadOnly:!!seriesFile,movementProfileReadOnly:!!profileFile,coachFeedbackSentSynthetic:!!feedbackPayload});
 return {sessionId:session.id,coach};
}

async function importsJourney(r,page,lang,width){
 const t=s=>label(s,lang),a=r.identities.a.id;
 const otherTrainee=r.actor('b');await otherTrainee.login();
 await logout(page,r,lang);await localFreshLoginWindow(r,'coach',(p,b)=>api(page,p,b));await login(page,r,'coach',lang,'team?client='+a+'&tab=programs');
 for(const format of ['csv','xlsx','pdf']){
  stage=`${lang}/${width} import ${format}`;console.log('PILOT',stage);
  const old=await json(page,'/api/care/draft?client='+a);if(old.draft)await json(page,'/api/care/draft',{action:'discard',clientId:a,version:old.version});
  await settledGoto(page,r.origin+'/?lang='+lang+'#team?client='+a+'&tab=programs');
  // Loading the draft changes the editor height above the import controls.
  // Wait for the clean editor and keep both clicks clear of the mobile toolbar.
  const clean=lang==='he'?'אין שינויים לשמירה.':'There are no changes to save.';
  await page.locator('.care-form > .program-draft-status.saved').filter({hasText:clean}).waitFor();
  for(const selector of ['.program-builder-tools','.excel-import']){
   const summary=page.locator(selector+' > summary');
   await summary.waitFor();
   await summary.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   await summary.click();
   await page.locator(selector+'[open] > summary').waitFor();
  }
  await page.locator('.excel-import input[type=file]').setInputFiles(importFile(format));
  if(format==='pdf')await page.getByRole('checkbox',{name:t('השוויתי למקור ובדקתי שהשורות והעמודות בטבלה נכונות'),exact:true}).check();
  await page.getByRole('button',{name:t('קריאה ובדיקת שורות התוכנית'),exact:true}).click();
  // A previously published draft can contain the same name in a collapsed
  // details element. Wait specifically for the newly imported visible row.
  await page.locator('.import-preview-card > summary').getByText('SYNTHETIC unknown lift',{exact:true}).waitFor();
  assert.equal(await page.locator('.import-preview-card').count(),3);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const ambiguous=page.locator('.import-row-editor').filter({hasText:'leg curl machine'});await ambiguous.locator(':scope > summary').click();await ambiguous.locator('[data-recognition-review="ambiguous-variant"]').waitFor();
  await ambiguous.getByRole('button',{name:/Seated Leg Curl/}).click();
  const replaced=page.getByRole('checkbox',{name:t('אני מאשר החלפת הטיוטה שבעורך בתוכנית המיובאת'),exact:true});if(await replaced.count())await replaced.check();
  await page.getByRole('checkbox',{name:t('בדקתי את התצוגה המקדימה: ימי האימון, התרגילים וכל ערכי התוכנית נכונים'),exact:true}).check();
  const savedResponse=page.waitForResponse(response=>response.url().endsWith('/api/care/draft')&&response.request().method()==='POST');await page.getByRole('button',{name:t('שמור תוכנית אימון'),exact:true}).click();assert.equal((await savedResponse).status(),200);
  console.log('PILOT imported draft saved',format);
  const draft=await json(page,'/api/care/draft?client='+a);assert.equal(draft.draft.items.length,3);
  const [known,curl,unknown]=draft.draft.items;assert.equal(known.exerciseId,'barbell-bench');assert.equal(curl.exerciseId,'seated-curl');assert.equal(unknown.customExercise.name,'SYNTHETIC unknown lift');assert.equal(unknown.importSource.matchingStatus,'CUSTOM_EXERCISE');assert.match(unknown.exerciseId,/^import-[a-f0-9]{16}$/);assert.equal(unknown.importSource.matchedLibraryId,null);
  assert.deepEqual(known.setReps,[{min:8,max:8},{min:10,max:10}]);assert.deepEqual(known.targetRpes,[7,8]);assert.equal(known.weight,33.125);assert.match(known.importSource.fileSha256,/^[a-f0-9]{64}$/);
  assert.equal((await r.db.prepare('SELECT COUNT(*) n FROM custom_exercises').first()).n,0,'unmatched import does not create a catalog entry');
  await settledReload(page);await page.getByRole('button',{name:t('טעינת הטיוטה השמורה'),exact:true}).click();await page.getByRole('alertdialog').getByRole('button',{name:t('טעינת הטיוטה'),exact:true}).click();
  assert.deepEqual((await json(page,'/api/care/draft?client='+a)).draft.items,draft.draft.items);
  const review=page.getByRole('button',{name:new RegExp(t('בדיקת כל ימי התוכנית לפני פרסום').replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))});
  // Draft data can be available before the editor mounts. evaluateAll takes an
  // immediate snapshot, and the equipment fields may be inside collapsed details.
  const equipmentInputs=review.locator('xpath=ancestor::form').locator('input[type=number][min=\"0.01\"][max=\"50\"]');
  await equipmentInputs.first().waitFor({state:'attached'});
  if(format==='csv'){
   const target=page.getByRole('textbox',{name:lang==='he'?'RPE יעד לסט 1':'RPE target for set 1',exact:true}).first();
   const ancestors=await page.locator('input[data-program-decimal="0"]').first().locator('xpath=ancestor::details').all();
   for(const details of ancestors)if(!await details.evaluate(node=>node.open))await details.locator(':scope > summary').click();
   // Changing only the count must not turn the second set of 10 into 8.
   const count=page.locator('input[data-program-decimal="sets"]').first();
   assert.equal(await count.inputValue(),'2');
   await count.fill('3');await count.blur();
   await count.fill('2');await count.blur();
   await target.fill('');await target.blur();
   assert.equal(await review.locator('xpath=ancestor::form').evaluate(form=>form.checkValidity()),false,'a missing per-set effort target must still block publication');
   await review.click();assert.equal(await page.getByRole('button',{name:t('אישור ופרסום התוכנית למתאמן'),exact:true}).count(),0);
   await target.fill('7,0');await target.blur();
   assert.equal(await target.inputValue(),'7');
  }
  const equipment=await equipmentInputs.evaluateAll(inputs=>inputs.map(input=>{const value=input.value;const checks=[0.25,1.25,2.5,5,50,0,51].map(n=>{input.value=String(n);return input.checkValidity()});input.value=value;return checks}));
  assert.ok(equipment.length>0,'equipment increments are present');
  assert.ok(equipment.every(checks=>JSON.stringify(checks)===JSON.stringify([true,true,true,true,true,false,false])),'standard fractional equipment increments are valid while out-of-range values remain blocked');
  const invalid=await review.locator('xpath=ancestor::form').locator('input:invalid').evaluateAll(inputs=>inputs.map(input=>({label:input.closest('label')?.textContent,value:input.value,required:input.required})));
  assert.deepEqual(invalid,[],'a restored program with complete per-set RPE targets must pass native form validation');
  await review.click();
  const publish=page.getByRole('button',{name:t('אישור ופרסום התוכנית למתאמן'),exact:true});await publish.waitFor();
  const preview=publish.locator('xpath=ancestor::section[1]'),setRows=await preview.locator('article').first().getByRole('listitem').allTextContents();
  assert.match(await preview.innerText(),/33\.125 kg/,'publication preserves the imported decimal opening load');
  assert.equal(setRows.length,2,'publication preview must show both imported set prescriptions');assert.match(setRows[0],/8.*RPE.*7/);assert.match(setRows[1],/10.*RPE.*8/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.ok(!(await preview.innerText()).includes(t('לא הוגדר יעד מאמץ לתרגיל הזה.')),'complete per-set targets are not missing effort');
  await page.screenshot({path:resolve(evidence,`${lang}-${width}-${format}-publication.png`),fullPage:true});
  await page.getByRole('button',{name:t('אישור ופרסום התוכנית למתאמן'),exact:true}).click();
  const trainee=r.actor('a');await r.resetLocalResendWindow(trainee.email);await trainee.login();const program=await trainee.json('/api/program');assert.deepEqual(program.items.map(i=>({id:i.exerciseId,reps:i.setReps,rpe:i.targetRpes,weight:i.weight})),draft.draft.items.map(i=>({id:i.exerciseId,reps:i.setReps,rpe:i.targetRpes,weight:i.weight})));
  assert.equal((await otherTrainee.json('/api/care')).programs.length,0,'authenticated trainee B cannot see A imported program');
  assert.equal((await r.db.prepare('SELECT COUNT(*) n FROM custom_exercises').first()).n,0,'assignment does not promote unknown exercises to the catalog');
  await page.screenshot({path:resolve(evidence,`${lang}-${width}-${format}-assigned.png`),fullPage:true});
  if(format==='pdf'){
   // Check the final assignment in the trainee's own program, including the collapsed card.
   await settledGoto(page,'about:blank');await setFixtureSession(page,r,trainee);
   await settledGoto(page,r.origin+'/?lang='+lang+'#plan');
   const card=page.locator('.program-rows .exercise-disclosure').first();
   const reps=card.locator('.workout-prescription-summary dd').nth(1);
   await reps.waitFor();
   assert.equal(await reps.innerText(),'8 / 10');
   assert.equal(await card.locator('.workout-prescription-summary dd').nth(3).innerText(),'RPE 7 / 8');
   assert.equal(await reps.evaluate(el=>getComputedStyle(el).direction),'ltr');
   await card.locator('.exercise-disclosure-toggle').click();
   const details=await card.locator('.program-dose').innerText();
   assert.match(details,/8 \/ 10/);
   assert.match(details,lang==='he'?/חזרות/:/reps/i);
   assert.match(details,/RPE.*7 \/ 8/);
   assert.match(details,lang==='he'?/יעד/:/target/i);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await settledGoto(page,'about:blank');
  }
  await trainee.json('/auth/logout',{});check(stage,{items:3,realDraftAndAssignment:true,freshTraineeSession:true});
 }
 await otherTrainee.json('/auth/logout',{});
}

async function rolesAndCalendar(r,page,owner,sessionId,lang,width){
 const t=s=>label(s,lang);
 stage=`${lang}/${width} roles and isolation`;const a=r.actor('a'),b=r.actor('b'),coach=r.actor('coach'),other=r.actor('coachB'),secretary=r.actor('secretary');
 for(const actor of [a,b,coach,other,secretary]){await r.resetLocalResendWindow(actor.email);await actor.login();}
 for(const [actor,target] of [[a,b],[b,a]]){assert.equal((await actor.request('/api/progress?client='+target.id)).status,403);assert.equal((await actor.request('/api/care/team',{action:'note',clientId:target.id,id:randomUUID(),kind:'training',content:'Forbidden',shared:true})).status,403);}
 const bProgram=randomUUID();await other.json('/api/care/team',{action:'assign',clientId:b.id,id:bProgram,title:'Synthetic B only',items:[{...defaultPrescription('goblet'),sets:2,reps:8,weight:25,targetRpe:8}]});
 const bSession=(await b.json('/api/training',{requestId:randomUUID(),before:0})).session;
 assert.equal((await a.request('/api/training',{action:'set',id:bSession.id,version:bSession.version,exerciseId:'goblet',setIndex:0,done:true,amount:8,weight:1,actualRpe:6},'PATCH')).status,404,'session IDs are scoped to their owner');
 assert.equal((await b.json('/api/training')).active.version,bSession.version);
 assert.equal((await b.json('/api/training')).active.items[0].results[0].done,false);
 assert.equal((await coach.json('/api/care/team')).clients.length,1);assert.equal((await other.json('/api/care/team')).clients[0].userId,b.id);
 for(const actor of [b,other]){assert.equal((await actor.request('/api/progress?client='+a.id)).status,403);assert.equal((await actor.request('/api/training',{action:'finish',id:sessionId,version:1,after:0},'PATCH')).status,404,'cross-owner sessions are not disclosed');}
 assert.equal((await coach.request('/api/care/team?client='+b.id)).status,403);
 await r.db.prepare("INSERT INTO care_notes(id,client_id,author_id,author_name,kind,content,shared,created_at) VALUES(?,?,?,'Synthetic owner','medical','SYNTHETIC PRIVATE CLINICAL NOTE',0,?)").bind(randomUUID(),a.id,owner.id,new Date().toISOString()).run();
 const view=await coach.json('/api/care/team?client='+a.id);assert.equal(view.canViewMedical,false);assert.ok(!JSON.stringify(view).includes('SYNTHETIC MEDICAL SECRET'));assert.ok(!JSON.stringify(view).includes('SYNTHETIC PRIVATE CLINICAL'));
 assert.equal((await secretary.request('/api/care/team')).status,403);assert.equal((await secretary.request('/api/google-calendar')).status,403);
 assert.equal((await owner.json('/api/user-management')).permission,'owner');assert.equal((await owner.json('/api/account')).careRole,'clinician');
 // Owner coaches through its connected clinician/owner-program capability,
 // while retaining a single physician role; it is not a second coach role.
 const ownerDraft=await owner.json('/api/care/draft?client='+a.id);assert.equal(ownerDraft.draft,null);
 const ownerPayload={action:'save',clientId:a.id,requestId:randomUUID(),version:ownerDraft.version,title:'Synthetic owner coaching',revisionOf:null,items:[{...defaultPrescription('goblet'),sets:2,reps:10,weight:50.5,targetRpe:8}]};
 const savedOwnerDraft=await owner.json('/api/care/draft',ownerPayload);await owner.json('/api/care/team',{action:'assign',clientId:a.id,id:ownerPayload.requestId,title:ownerPayload.title,items:ownerPayload.items,draftVersion:savedOwnerDraft.version});assert.equal((await a.json('/api/program')).access.programTitle,ownerPayload.title);
 const privateDraft=await coach.json('/api/care/draft?client='+a.id);await coach.json('/api/care/draft',{...ownerPayload,title:'SYNTHETIC OLD COACH PRIVATE DRAFT',requestId:randomUUID(),version:privateDraft.version});
 assert.equal(view.viewerId,coach.id);
 const teamNote={action:'note',expectedViewerId:view.viewerId,clientId:a.id,id:randomUUID(),kind:'training',content:'SYNTHETIC TEAM INTERNAL TRAINING NOTE',shared:false};
 await coach.json('/api/care/team',teamNote);
 const weeklyId=randomUUID();
 const weeklyReport={action:'checkin',expectedOwnerId:a.id,id:weeklyId,sessions:2,pain:0,functionScore:8,effort:6,content:'SYNTHETIC weekly report'};
 assert.equal((await b.request('/api/care',weeklyReport)).status,403);
 assert.equal(await r.db.prepare('SELECT id FROM care_checkins WHERE id=?').bind(weeklyId).first(),null);
 await a.json('/api/care',weeklyReport);
 const weeklyReply={action:'reviewCheckin',expectedViewerId:view.viewerId,clientId:a.id,id:weeklyId,response:'SYNTHETIC first coach reply'};
 await manage(r,owner,'a','coachB');assert.equal((await other.json('/api/care/draft?client='+a.id)).draft,null,'new coach cannot read previous coach private draft');
 assert.equal((await coach.request('/api/care/draft?client='+a.id)).status,403,'old logged-in coach is revoked immediately');
 const staleNote={...teamNote,id:randomUUID(),content:'SYNTHETIC UNCOMMITTED COACH NOTE'};
 assert.equal((await other.request('/api/care/team',staleNote)).status,403);
 assert.equal(await r.db.prepare('SELECT id FROM care_notes WHERE id=?').bind(staleNote.id).first(),null);
 assert.equal((await other.request('/api/care/team',weeklyReply)).status,403);
 assert.deepEqual(await r.db.prepare('SELECT reviewer,response,reviewed_at FROM care_checkins WHERE id=?').bind(weeklyId).first(),{reviewer:null,response:'',reviewed_at:null});
 const after=await other.json('/api/care/team?client='+a.id);assert.ok(!JSON.stringify(after).includes('SYNTHETIC PRIVATE CLINICAL'));assert.ok(!JSON.stringify(after).includes('SYNTHETIC OLD COACH PRIVATE DRAFT'));assert.ok(JSON.stringify(after).includes('SYNTHETIC TEAM INTERNAL TRAINING NOTE'),'internal training notes belong to the assigned care team');assert.ok(!JSON.stringify(await a.json('/api/care')).includes('SYNTHETIC TEAM INTERNAL TRAINING NOTE'));
 check(stage,{ownerProfessionalRole:'physician',separateOwnerGrant:true});

 stage=`${lang}/${width} consultations and Calendar`;await r.enableCalendar();
 const create=()=>a.json('/api/appointments',{action:'create',expectedOwnerId:a.id,id:randomUUID(),serviceId:'medical-video',expectedPrice:30000,clientName:'SYNTHETIC Pilot',preference:'SYNTHETIC PRIVATE PREFERENCE'});
 let appointment=(await create()).appointment;assert.equal(appointment.state,'requested');assert.ok((await secretary.json('/api/appointments?manage=1&view=active')).appointments.some(x=>x.id===appointment.id));
 await viewAs(page,r,owner,lang);await page.getByRole('heading',{name:t('ניהול בקשות ותורים'),exact:true}).waitFor();
 const ownerCard=page.locator('.appointment-card:visible').filter({hasText:'SYNTHETIC Pilot'}).first();await ownerCard.getByText(t('תיאום מועד'),{exact:true}).click();
 assert.equal(await ownerCard.getByRole('textbox',{name:t('הנחיות למתאמן'),exact:true}).count(),1,'clinical owner retains guidance editing');
 await viewAs(page,r,secretary,lang);await page.getByRole('heading',{name:t('ניהול בקשות ותורים'),exact:true}).waitFor();
 const card=page.locator('.appointment-card:visible').filter({hasText:'SYNTHETIC Pilot'}).first();await card.waitFor();
 await card.getByText(t('תיאום מועד'),{exact:true}).click();
 assert.equal(await card.getByRole('textbox',{name:t('הנחיות למתאמן'),exact:true}).count(),0,'secretary must not be offered an editable clinical field that the server discards');
 const rejected=await create();assert.equal((await owner.json('/api/appointments',{expectedViewerId:owner.id,action:'cancel',id:rejected.appointment.id,version:rejected.appointment.version})).appointment.state,'cancelled');
 await r.setCalendarFailure(true);let result=await secretary.json('/api/appointments',{expectedViewerId:secretary.id,action:'schedule',id:appointment.id,version:appointment.version,startsAt:new Date(Date.now()+20*86400000).toISOString(),staffNote:'SYNTHETIC SECRETARY MUST NOT WRITE'});appointment=result.appointment;assert.equal((await r.db.prepare('SELECT staff_note FROM care_appointments WHERE id=?').bind(appointment.id).first()).staff_note,'','existing server ignores unauthorized clinical edits');assert.equal(appointment.state,'scheduled');assert.equal(result.calendarSync.status,'error');assert.equal((await r.calendarState()).creates,0);
 const listing=await secretary.json('/api/appointments?manage=1&view=active');assert.ok(!JSON.stringify(listing).includes('SYNTHETIC PRIVATE PREFERENCE'));assert.ok(JSON.stringify(listing).includes('error'));
 await settledReload(page);await page.getByRole('alert').filter({hasText:t('הייעוץ אושר, אך הסנכרון ל-Google Calendar נכשל.')}).first().waitFor();
 assert.ok(!(await page.locator('main').innerText()).includes('SYNTHETIC PRIVATE PREFERENCE'));await page.screenshot({path:resolve(evidence,`${lang}-${width}-calendar-failure.png`),fullPage:true});
 for(const actor of [a,b,coach])assert.equal((await actor.request('/api/appointments',{expectedViewerId:actor.id,action:'retryCalendar',id:appointment.id,version:appointment.version})).status,403);
 for(const action of ['complete','noShow','followup','requestFeedback'])assert.equal((await secretary.request('/api/appointments',{expectedViewerId:secretary.id,action,id:appointment.id,version:appointment.version})).status,403);
 await r.setCalendarFailure(false);result=await secretary.json('/api/appointments',{expectedViewerId:secretary.id,action:'retryCalendar',id:appointment.id,version:appointment.version});assert.equal(result.calendarSync.status,'synced');assert.equal((await r.calendarState()).creates,1);
 await secretary.json('/api/appointments',{expectedViewerId:secretary.id,action:'retryCalendar',id:appointment.id,version:appointment.version});assert.equal((await r.calendarState()).creates,1);assert.equal((await r.calendarState()).events.length,1);
 const receipt=await r.db.prepare('SELECT * FROM google_calendar_sync WHERE appointment_id=?').bind(appointment.id).first();assert.ok(receipt.last_synced_at);assert.ok(receipt.last_attempt_at);assert.ok(receipt.event_id);
 result=await secretary.json('/api/appointments',{expectedViewerId:secretary.id,action:'schedule',id:appointment.id,version:appointment.version,startsAt:new Date(Date.now()+21*86400000).toISOString()});appointment=result.appointment;assert.equal(result.calendarSync.status,'synced');assert.equal((await r.calendarState()).creates,1);assert.equal(new Map((await r.calendarState()).events).get(receipt.event_id).start.dateTime,appointment.startsAt);
 result=await secretary.json('/api/appointments',{expectedViewerId:secretary.id,action:'cancel',id:appointment.id,version:appointment.version});assert.equal(result.appointment.state,'cancelled');assert.equal((await r.calendarState()).events.length,0);
 assert.ok((await a.json('/api/appointments')).appointments.some(x=>x.id===appointment.id&&x.state==='cancelled'));
 await viewAs(page,r,a,lang);await page.locator('details.browse-advanced > summary').click();await page.locator('details.browse-advanced .appointment-card').first().waitFor();assert.equal(await page.locator('details.browse-advanced .appointment-card').count(),2);assert.ok((await page.locator('main').innerText()).includes(t('בוטל')));assert.equal(await page.getByText(t('תיאום מועד'),{exact:true}).count(),0);
 await resumedAccount(page,r,a,b,secretary,lang,width);
 stage=lang+'/'+width+' consultations and Calendar';
 const secretaryRow=(await owner.json('/api/user-management')).users.find(u=>u.user_id===secretary.id);
 await owner.json('/api/user-management',{action:'secretary',userId:secretary.id,version:secretaryRow.version,secretary:false,confirmed:true,operationId:randomUUID()});assert.equal((await secretary.request('/api/appointments?manage=1')).status,403);
 check(stage,{language:lang,width,requestedCancellationIsExistingRejection:true,syntheticCalendarCreates:1,noLiveEvents:true});
}

try{
 browser=engine==='webkit'?await webkit.launch({headless:true}):await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined});report.browser=browser.version();
 for(const {lang,width} of matrix){
  stage=`${lang}/${width} fixture startup`;const runtime=await pilotRuntime();let transport,context,page,closing=false;
  let r=runtime;
  const draftGate=holdThirdSet(lang,width)?{second:Promise.withResolvers(),third:Promise.withResolvers()}:null;
  try{
   if(engine==='webkit'){transport=await localPilotTransport(runtime,error=>{if(!closing)report.transportErrors.push(error);},cancelled=>{(report.cancelledTransportReads??=[]).push(cancelled);console.log('PILOT confirmed disconnected read',cancelled.method,cancelled.path,cancelled.phase);});r={...runtime,origin:transport.origin,workerOrigin:runtime.origin};}
   context=await browser.newContext({...(engine==='webkit'?{...iphoneContext,ignoreHTTPSErrors:true}:mobileTouch?{...touchContext}:{viewport:{width,height:900}}),serviceWorkers:'block'});
   report.transport=engine==='webkit'?'HTTPS loopback; native WebKit cookies; only local self-signed certificate':'Intercepted local Worker responses';
   await context.route('**/*',async route=>{try{
    const request=route.request(),u=new URL(request.url());if(u.origin!==r.origin){report.externalRequests.push(u.origin);return route.abort();}
    if(u.pathname==='/api/training/bootstrap'){
     if(r.bootstrapGate)await r.bootstrapGate;
     if(r.bootstrapUnavailable){
      delete r.bootstrapUnavailable;
      return route.fulfill({status:503,json:{error:'fixture unavailable'}});
     }
    }
    if(u.pathname==='/api/training'&&request.method()==='PATCH'){
     const body=request.postDataJSON();
     if(draftGate&&isDraft(body,1))await draftGate.second.promise;
     if(draftGate&&isDraft(body,2))await draftGate.third.promise;
     // Keep the pending summary visible long enough to expose premature reloads.
     if(lang==='he'&&!highRepScenario&&body.action==='set'&&body.setIndex===3&&body.done===true)await new Promise(resolve=>setTimeout(resolve,1000));
    }
    if(transport)return route.continue();
    // Transport only: every response comes from built assets or the real Worker.
    const response=await r.fetch(new Request(request.url(),{method:request.method(),headers:await request.allHeaders(),...(['GET','HEAD'].includes(request.method())?{}:{body:request.postDataBuffer()})}));
    const body=Buffer.from(await response.arrayBuffer()),headers=Object.fromEntries([...response.headers].filter(([k])=>!['set-cookie','content-length','content-encoding','transfer-encoding'].includes(k)));
    if(response.headers.getSetCookie().length)headers['set-cookie']=response.headers.getSetCookie().join('\n');
    await route.fulfill({status:response.status,headers,body});
   }catch(error){if(!closing){report.transportErrors.push(String(error));await route.abort().catch(()=>{});}}});
   page=await context.newPage();
   page.once('crash',()=>{
    crashedPages.add(page);
    (report.crashes??=[]).push({stage,engine,lang,width});
    console.error('PILOT renderer crash',stage,engine,lang,width);
   });
   page.setDefaultTimeout(20000);page.on('pageerror',e=>{report.browserErrors.push(e.message);console.error('PILOT pageerror',stage,page.url(),e.message);});page.on('console',message=>{if(message.type()==='error'&&!message.text().includes('status of'))console.error('PILOT browser console',message.text());});page.on('response',response=>{if(response.status()>=400)console.error('PILOT HTTP',response.status(),new URL(response.url()).pathname);});
   if(!workoutOnly)await languageWithoutStorage(context,r,lang,width);
   const owner=r.actor('owner');await owner.login();const {sessionId}=await workoutJourney(r,page,lang,width,owner,draftGate);if(!workoutOnly){await importsJourney(r,page,lang,width);
   await rolesAndCalendar(r,page,owner,sessionId,lang,width);}
   await settleDocument(page);assert.deepEqual((await r.calendarState()).blocked,[]);await saveReport();
  }catch(e){report.failures.push({stage,message:String(e),classification:'UNCLASSIFIED: inspect failure and real handler evidence before assigning cause'});await saveReport();console.error('PILOT FAILED',stage,String(e));if(page)console.error('PILOT alerts',await diagnostic(()=>page.getByRole('alert').allTextContents()));if(page)await page.screenshot({path:resolve(evidence,'failure-'+lang+'.png'),fullPage:true}).catch(()=>{});throw e;}
  finally{closing=true;draftGate?.second.resolve();draftGate?.third.resolve();await page?.close();await context?.unrouteAll({behavior:'wait'});await context?.close();await transport?.close();await runtime.close();}
 }
 const mobileBackChecks=workoutOnly?0:matrix.filter(({width})=>width<=760).length;
 assert.equal(report.checks.length,((workoutOnly?1:7)+(mobileTouch&&!deloadScenario?1:0))*matrix.length+mobileBackChecks,'every selected journey must complete');assert.deepEqual(report.crashes??[],[]);assert.deepEqual(report.transportErrors,[]);assert.deepEqual(report.browserErrors,[]);assert.deepEqual(report.externalRequests,[]);check('all browser requests local; no browser JavaScript errors');await saveReport();
}catch(error){if(!report.failures.length)report.failures.push({stage,message:String(error),classification:'UNCLASSIFIED: inspect failure and real handler evidence before assigning cause'});await saveReport();throw error;}
finally{await browser?.close();}
