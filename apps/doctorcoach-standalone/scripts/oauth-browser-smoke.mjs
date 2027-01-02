import {createServer} from 'node:http';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from '@playwright/test';
import {authPage,oauthCompletion} from '../standalone/page.ts';
import assert from 'node:assert/strict';
const evidence=resolve(process.env.DC_OAUTH_EVIDENCE??'../../../../outputs/oauth-local');await mkdir(evidence,{recursive:true});
let available={google:false,apple:false},starts=[],stallStart=false;
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/auth/signin'){
   const response=authPage({signout:false,returnTo:'/#learn?section=physiology',english:url.searchParams.get('lang')==='en',isolatedStaging:true});
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(await response.text());return;
  }
  res.setHeader('content-type','application/json');res.setHeader('cache-control','no-store');
  if(url.pathname==='/auth/providers'){res.end(JSON.stringify(available));return;}
  if(url.pathname==='/auth/status'){res.statusCode=401;res.end('{}');return;}
  if(url.pathname==='/auth/pending'){res.end('{"pending":false}');return;}
  if(url.pathname==='/auth/oauth/start'){
   let raw='';for await(const part of req)raw+=part;starts.push(JSON.parse(raw));
   if(stallStart){
    res.write('{"url":"');
    return;
   }
   // Simulate a provider outage: the real UI must unlock and preserve email OTP.
   res.statusCode=503;res.end('{"error":"Provider unavailable"}');return;
  }
  res.statusCode=404;res.end('{}');
 }catch{res.statusCode=500;res.end('{}');}
});
console.error(JSON.stringify({stage:'oauth-fixture-start',node:process.version,platform:process.platform}));
// Keep startup observable even if no active handle remains to settle the await.
// Port 0 gives each fixture its own socket, including concurrent invocations.
await new Promise((resolve,reject)=>{
 const finish=error=>{clearTimeout(timer);server.off('error',failed);server.off('listening',ready);error?reject(error):resolve();};
 const failed=error=>finish(error),ready=()=>finish();
 const timer=setTimeout(()=>{server.close();finish(new Error('OAuth fixture did not start listening within 10000ms'));},10000);
 server.once('error',failed);server.once('listening',ready);
 try{server.listen(0,'127.0.0.1');}catch(error){finish(error);}
});
const origin='http://127.0.0.1:'+server.address().port;
console.error(JSON.stringify({stage:'oauth-fixture-listening',origin}));
let browser;
const checks=[],errors=[];
try{
 browser=await chromium.launch({executablePath:process.env.DC_OAUTH_CHROMIUM||undefined,headless:true});
 console.error(JSON.stringify({stage:'oauth-browser-ready',browser:browser.version()}));
 const page=await browser.newPage({viewport:{width:390,height:900}});page.on('pageerror',e=>errors.push(e.message));
 // Failure feedback renders before the IndexedDB lease is released in finally.
 // Wait for that separate UI transition before checking the fallback.
 const waitForEmailUnlock=()=>page.locator('#send-code:enabled').waitFor({timeout:3000});
 for(const lang of ['he','en']){
  await page.goto(origin+'/auth/signin?lang='+lang);
  await page.locator('#oauth-google-state').filter({hasText:lang==='he'?'ממתין להגדרת הספק':'Awaiting provider setup'}).waitFor();
  assert.equal(await page.locator('#oauth-google').isEnabled(),false);assert.equal(await page.locator('#oauth-apple').isEnabled(),false);
  assert.equal(await page.locator('#email-form button').isEnabled(),true);
  assert.equal(await page.locator('html').getAttribute('dir'),lang==='he'?'rtl':'ltr');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:resolve(evidence,lang+'-mobile-awaiting-setup.png'),fullPage:true});
 }
 checks.push('HE/EN RTL/LTR mobile layout; disabled providers honest; email sign-in remains enabled');
 available={google:true,apple:false};await page.reload();await page.locator('#oauth-google:not([disabled])').waitFor();
 assert.equal(await page.locator('#oauth-apple').isEnabled(),false);
 await page.locator('#oauth-google').focus();await page.keyboard.press('Enter');
 await page.getByRole('status').filter({hasText:'The sign-in service is temporarily unavailable.'}).waitFor();
 assert.deepEqual(starts,[{provider:'google',returnTo:'/#learn?section=physiology',english:true}]);
 await waitForEmailUnlock();
 assert.equal(await page.locator('#oauth-google').isEnabled(),true);
 checks.push('keyboard activates only configured provider; server outage unlocks controls and retains OTP');
 available={google:true,apple:true};await page.setViewportSize({width:1440,height:1000});await page.reload();
 await page.locator('#oauth-google:not([disabled])').waitFor();await page.locator('#oauth-apple:not([disabled])').waitFor();
 await page.screenshot({path:resolve(evidence,'en-desktop-enabled-fixture.png'),fullPage:true});
 checks.push('both provider buttons enable only with positive server availability (isolated fixture)');
 await page.goto(origin+'/auth/signin?lang=en&oauth_error=cancelled');
 await page.getByRole('status').filter({hasText:'Sign-in was canceled.'}).waitFor();
 checks.push('canceled callback provides localized feedback without provider error details');
 // A brief outage during discovery must not force a reload or erase a partially typed code.
 await page.setViewportSize({width:320,height:568});
 for(const [lang,provider] of [['he','google'],['en','apple']]){
  let reads=0,sends=0;
  const before=starts.length;
  const other=provider==='google'?'apple':'google';
  await page.route('**/auth/providers',route=>{
   reads++;
   if(reads===1)return route.fulfill({status:503,json:{}});
   if(reads===2)return route.fulfill({json:{[provider]:true}});
   return route.fulfill({json:{[provider]:true,[other]:true}});
  });
  await page.route('**/auth/send',route=>{sends++;return route.fulfill({json:{sent:true,challengeContext:'test-form'}});});
  await page.goto(origin+'/auth/signin?lang='+lang);
  await page.locator('#oauth-status').filter({hasText:lang==='he'?'לא ניתן':'Could not'}).waitFor();
  await page.locator('[name=email]').fill('retry@example.test');
  await page.locator('#send-code').click();
  const code=page.locator('[name=code]');
  await code.fill('012');
  const retry=page.locator('#retry-providers');
  assert.ok(await retry.isVisible(),lang+' can recheck provider availability without reloading');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await retry.click();
  await page.locator('#oauth-'+provider+':not([disabled])').waitFor();
  assert.ok(await retry.isVisible(),lang+' can recheck the missing provider');
  assert.equal(await page.locator('#oauth-'+other).isEnabled(),false);
  await retry.click();
  await page.locator('#oauth-'+other+':not([disabled])').waitFor();
  assert.ok(await retry.isHidden());
  assert.equal(await code.inputValue(),'012');
  assert.deepEqual([reads,sends,starts.length],[3,1,before]);
  await page.unroute('**/auth/providers');
  await page.unroute('**/auth/send');
 }
 checks.push('HE/EN retry after discovery outage and partial availability preserves the code and starts no sign-in');
 // Exercise the real form with local replies only, including the smallest supported screen.
 await page.setViewportSize({width:320,height:568});
 for(const lang of ['he','en']){
  const requests=[];
  await page.route('**/auth/send',route=>{requests.push('send');return route.fulfill({json:{sent:true,challengeContext:'test-form'}});});
  await page.route('**/auth/verify',route=>{requests.push(route.request().postDataJSON());return route.fulfill({status:401,json:{}});});
  await page.goto(origin+'/auth/signin?lang='+lang);
  await page.locator('[name=email]').fill('mobile@example.test');
  await page.locator('#email-form button').click();
  const code=page.locator('[name=code]');
  const feedback=page.getByRole('status').filter({hasText:lang==='he'?/הקוד נשלח|הקוד שגוי/:/A code was sent|The code is incorrect/});
  const inView=async locator=>locator.evaluate(el=>{
   const rect=el.getBoundingClientRect();
   return rect.top>=-1&&rect.bottom<=innerHeight+1;
  });
  await code.waitFor();
  assert.ok(await inView(feedback)&&await inView(code),lang+' sent notice and code field in view');
  // Single insertions exercise native maxlength before the input event.
  const insertCode=async value=>{
   await code.fill('');
   await page.keyboard.insertText(value);
  };
  await insertCode('012345678');
  assert.equal(await code.evaluate(el=>el.validity.valid),false,lang+' must not submit an eight-digit prefix');
  for(const invalid of ['012X3456','01234','12345678 extra']){
   await insertCode(invalid);
   assert.equal(await code.evaluate(el=>el.validity.valid),false);
  }
  for(const [formatted,expected] of [[' 012-345 ','012345'],['0123456','0123456'],['\u200f0123\u202f4567\u200e','01234567']]){
   await insertCode(formatted);
   assert.equal(await code.inputValue(),expected);
   assert.equal(await code.evaluate(el=>el.validity.valid),true);
  }
  // Simulate a password manager setting .value without any edit events.
  const silentFill=value=>code.evaluate((field,text)=>{field.value=text;return field.validity.patternMismatch;},value);
  assert.equal(await silentFill('０１２-３４５６７８'),true);
  await page.locator('#verify-code').click();
  assert.equal(await code.inputValue(),'０１２-３４５６７８');
  assert.equal(await code.evaluate(field=>field.validity.patternMismatch),true);
  assert.equal(await silentFill(lang==='he'?'\u2067٠٩٨ ٧٦٥\u2069':'０９８\u2011７６５'),true);
  assert.deepEqual(requests,['send']);
  if(lang==='he')await page.locator('#verify-code').click();
  else await code.press('Enter');
  await feedback.filter({hasText:lang==='he'?'הקוד שגוי':'incorrect'}).waitFor();
  assert.ok(await inView(feedback)&&await inView(code),lang+' rejection and code field in view');
  await page.locator('#switch-email').click();
  assert.equal(await feedback.count(),0);
  assert.equal(await code.inputValue(),'');
  assert.equal(await page.locator('[name=email]').evaluate(el=>el===document.activeElement),true);
  assert.deepEqual(requests,['send',{code:'098765',challengeContext:'test-form'}]);
  await page.unroute('**/auth/send');
  await page.unroute('**/auth/verify');
 }
 checks.push('HE/EN email codes retain leading zeros, reject overlength input and confirm silent autofill by button or Enter. Feedback stays in view at 320 × 568 and clears on email switch');
 for(const lang of ['he','en']){
  let statuses=0,pending=0;
  const actions=[],email='mobile@example.test';
  const record=request=>{
   const path=new URL(request.url()).pathname;
   if(request.method()==='POST'&&!['/auth/providers','/auth/status','/auth/pending'].includes(path))actions.push(path);
  };
  page.on('request',record);
  await page.route('**/auth/status',route=>route.fulfill(++statuses===1?{json:{authenticated:true,email}}:{status:401,json:{}}));
  await page.route('**/auth/pending',route=>route.fulfill({json:{pending:true,email,challengeContext:'test-form',
   ...(++pending===1?{}:{resendAt:Date.now()+60000})}}));
  await page.goto(origin+'/auth/signin?lang='+lang);
  const retry=page.locator('#retry-signin:enabled');
  for(let attempt=0;attempt<2;attempt++){
   await retry.waitFor({timeout:5000});
   assert.equal(await page.locator('#account').isHidden(),true);
   assert.equal(await page.locator('#code-form').isHidden(),true);
   await retry.click();
  }
  await page.locator('#code-form').waitFor({timeout:5000});
  assert.equal(await page.locator('#resend').isDisabled(),true);
  assert.deepEqual([statuses,pending,actions],[3,2,[]]);
  page.off('request',record);
  await page.unroute('**/auth/status');
  await page.unroute('**/auth/pending');
 }
 checks.push('HE/EN startup retries incomplete session and pending code replies without sending a new code');
 for(const lang of ['he','en']){
  const ready=page.waitForResponse(origin+'/auth/pending');
  await page.goto(origin+'/auth/signin?lang='+lang);
  await ready;
  await page.locator('#oauth-google:enabled').waitFor();
  const email='local-autofill@example.test';
  // Simulate a password manager writing only the DOM value. Follow the
  // actual anchor so a late update to its destination cannot pass.
  await page.locator('[name=email]').evaluate((field,value)=>{field.value=value;},email);
  const paths=[];
  const record=request=>{
   if(request.method()==='POST')paths.push(new URL(request.url()).pathname);
  };
  page.on('request',record);
  const providers=page.waitForResponse(origin+'/auth/providers');
  await page.locator('#signin-language').click();
  await providers;
  await page.locator('[name=email]').waitFor();
  const destination=new URL(page.url());
  assert.equal(destination.searchParams.get('lang'),lang==='he'?'en':'he');
  assert.equal(destination.searchParams.get('fresh'),'1');
  assert.equal(destination.searchParams.get('return_to'),'/#learn?section=physiology');
  assert.ok(!decodeURIComponent(destination.href).includes(email));
  assert.deepEqual(paths,['/auth/providers']);
  page.off('request',record);
 }
 checks.push('HE/EN language navigation after simulated silent autofill preserves the route and avoids a shared session lookup');
 for(const lang of ['he','en']){
  const ready=page.waitForResponse(origin+'/auth/pending');
  await page.goto(origin+'/auth/signin?lang='+lang+'&return_to=%2F%23program');
  await ready;
  const paths=[];
  const record=request=>{
   if(request.method()==='POST')paths.push(new URL(request.url()).pathname);
  };
  page.on('request',record);
  // An untouched form still checks the session on a normal reload.
  const pending=page.waitForResponse(origin+'/auth/pending',{timeout:5000});
  await page.reload();
  await pending;
  assert.deepEqual(paths.sort(),['/auth/pending','/auth/providers','/auth/status']);
  paths.length=0;
  const email='local-reload@example.test';
  await page.locator('[name=email]').evaluate((field,value)=>{field.value=value;},email);
  await page.reload();
  await page.locator('#oauth-google:enabled').waitFor();
  const destination=new URL(page.url());
  assert.equal(destination.searchParams.get('fresh'),'1');
  assert.equal(destination.searchParams.get('return_to'),'/#program');
  assert.ok(!decodeURIComponent(destination.href).includes(email));
  assert.deepEqual(paths,['/auth/providers']);
  assert.ok(await page.locator('[name=email]').isVisible());
  page.off('request',record);
 }
 checks.push('HE/EN browser reload after simulated silent autofill avoids shared account and code reads');
 // Chromium drives actual history transitions. Limit timing only on
 // fixture URLs so later browser checks keep their normal environment.
 await page.addInitScript(()=>{
  const timing=new URLSearchParams(location.search).get('fixture_timing');
  if(!timing)return;
  const entries=performance.getEntriesByType.bind(performance);
  Object.defineProperty(performance,'getEntriesByType',{value:kind=>kind==='navigation'?[]:entries(kind)});
  if(timing==='absent')Object.defineProperty(performance,'navigation',{value:undefined});
  if(new URLSearchParams(location.search).has('fixture_history_blocked')){
   history.replaceState=()=>{throw new DOMException('History unavailable','SecurityError');};
  }
 });
 const assertTiming=async timing=>{
  const actual=await page.evaluate(()=>[performance.getEntriesByType('navigation')[0]?.type??null,performance.navigation?.type??null]);
  if(timing==='modern')assert.equal(actual[0],'back_forward');
  else assert.deepEqual(actual,[null,timing==='legacy'?2:null]);
 };
 // Simulate a constrained webview that cannot mark a history entry or
 // identify navigation type. A real Back must not discover a shared login.
 for(const lang of ['he','en']){
  const older=origin+'/auth/signin?lang='+lang+'&fixture_timing=absent&fixture_history_blocked=1&return_to=%2F%23program';
  await page.goto(older);
  await page.locator('#oauth-google:enabled').waitFor();
  await page.locator('[name=email]').evaluate(field=>{field.value='local-history@example.test';});
  const pending=page.waitForResponse(origin+'/auth/pending',{timeout:5000});
  await page.goto(origin+'/auth/signin?lang='+lang+'&return_to=%2F%23care');
  await pending;
  const paths=[];
  const record=request=>{
   if(request.method()==='POST')paths.push(new URL(request.url()).pathname);
  };
  page.on('request',record);
  await page.goBack();
  await page.locator('#oauth-google:enabled').waitFor();
  await assertTiming('absent');
  assert.equal(page.url(),older);
  assert.deepEqual(paths,['/auth/providers']);
  assert.ok(await page.locator('[name=email]').isVisible());
  const link=new URL(await page.locator('#signin-language').getAttribute('href'),origin);
  assert.equal(link.searchParams.get('fresh'),'1');
  page.off('request',record);
 }
 checks.push('HE/EN Back with blocked history writes and absent timing keeps email sign-in separate');
 for(const lang of ['he','en'])for(const scenario of ['empty','later code','two codes','expired panel','provider error'])
 for(const timing of scenario==='empty'?['modern']:scenario==='provider error'?['absent']:['modern','absent']){
  const withCode=scenario!=='empty';
  const url=origin+'/auth/signin?lang='+lang+(timing==='absent'?'&fixture_timing=absent':'');
  const visit=async returnTo=>{
   const pending=page.waitForResponse(origin+'/auth/pending',{timeout:5000});
   await page.goto(url+'&return_to='+encodeURIComponent(returnTo));
   await pending;
  };
  const providerError=scenario==='provider error';
  const expired=scenario==='expired panel',accountViewId='c'.repeat(64);
  const email='local-history@example.test';
  if(providerError){
   // A restricted browser can leave the error on the older URL.
   await page.goto(url+'&fixture_history_blocked=1&oauth_error=cancelled&return_to=%2F%23program');
   await page.locator('#oauth-google:enabled').waitFor();
  }else if(expired){
   await page.route('**/auth/status',route=>route.fulfill({json:{authenticated:true,linked:false,
    accountViewId,email,canRegister:true,registrationContext:'old-panel'}}));
   await page.goto(url+'&return_to=%2F%23program');
   await page.locator('#registration-email').filter({hasText:email}).waitFor({timeout:5000});
   await page.unroute('**/auth/status');
  }else await visit('/#program');
  if(scenario==='two codes'){
   await page.route('**/auth/send',route=>route.fulfill({json:{sent:true,resumeId:'b'.repeat(64),challengeContext:'previous'}}));
   await page.locator('[name=email]').fill(email);
   await page.locator('#send-code').click();
   await page.locator('#code-form button:enabled').first().waitFor();
   await page.unroute('**/auth/send');
  }else if(!expired&&!providerError)await page.locator('[name=email]').evaluate((field,value)=>{field.value=value;},email);
  // Rebuild the previous entry after a second sign-in visit.
  await visit('/#care');
  const resumeId='a'.repeat(64),later='later@example.test',reads=[];
  if(withCode){
   await page.route('**/auth/send',route=>route.fulfill({json:{sent:true,resumeId,challengeContext:'later'}}));
   await page.locator('[name=email]').fill(later);
   await page.locator('#send-code').click();
   await page.locator('#code-form button:enabled').first().waitFor();
   const state=await page.evaluate(()=>JSON.stringify(history.state));
   assert.ok(!state.includes(resumeId)&&!state.includes(later)&&!state.includes('later'));
   await page.route('**/auth/pending',route=>{
    reads.push(route.request().postDataJSON());
    return route.fulfill({json:{pending:true,resumeId,email:later,challengeContext:'confirmed',resendAt:0}});
   });
  }
  const paths=[],statuses=[];
  const record=request=>{
   if(request.method()!=='POST')return;
   const path=new URL(request.url()).pathname;
   paths.push(path);
   if(path==='/auth/status')statuses.push(request.postDataJSON());
  };
  page.on('request',record);
  await page.goBack();
  if(expired){
   await page.locator('#return-signin').click({timeout:5000});
   assert.deepEqual(statuses,[{accountViewId}]);
  }
  await page.locator('#oauth-google:enabled').waitFor();
  await assertTiming(timing);
  const destination=new URL(page.url());
  const recovery=providerError?new URL(await page.locator('#signin-language').getAttribute('href'),origin):destination;
  assert.equal(recovery.searchParams.get('fresh'),'1');
  assert.equal(destination.searchParams.get('return_to'),'/#program');
  assert.ok(!decodeURIComponent(destination.href).includes(email));
  assert.deepEqual(paths.sort(),expired?['/auth/providers','/auth/status']:['/auth/providers']);
  assert.ok(await page.locator('[name=email]').isVisible());
  if(withCode){
   assert.equal(recovery.searchParams.get('entry'),'1');
   assert.ok(!destination.href.includes(resumeId));
   paths.length=0;
   await page.goForward();
   await page.locator('[name=code]').waitFor({timeout:5000});
   assert.equal(new URL(page.url()).searchParams.get('return_to'),'/#care');
   assert.equal(await page.locator('[name=code]').inputValue(),'');
   assert.deepEqual(paths.sort(),['/auth/pending','/auth/providers']);
   assert.deepEqual(reads,[{resumeId}]);
   await page.unroute('**/auth/send');
   await page.unroute('**/auth/pending');
   await page.evaluate(()=>sessionStorage.removeItem('dc-email-resume-v1'));
  }
  page.off('request',record);
 }
 checks.push('HE/EN browser history isolates retained provider errors, expired panels and older email and code forms and resumes only the newer request on Forward');
 for(const lang of ['he','en'])for(const timing of ['modern','legacy','absent']){
  const reads=[];
  let panel;
  await page.route('**/auth/status',route=>{
   reads.push(route.request().postDataJSON());
   return route.fulfill({json:panel});
  });
  const visit=async (returnTo,tag)=>{
   panel={authenticated:true,linked:false,canRegister:true,email:tag+'@example.test',
    accountViewId:tag.repeat(64),registrationContext:'registration-'+tag};
   await page.goto(origin+'/auth/signin?lang='+lang+'&return_to='+encodeURIComponent(returnTo)+(timing==='modern'?'':'&fixture_timing='+timing));
   await page.locator('#registration-email').filter({hasText:panel.email}).waitFor({timeout:5000});
  };
  await visit('/#program','a');
  await visit('/#care','b');
  assert.deepEqual(reads,[{},{}]);
  reads.length=0;
  await page.goBack();
  await page.locator('#oauth-google:enabled').waitFor({timeout:5000});
  await assertTiming(timing);
  assert.deepEqual(reads,[],lang+' older panel must not look up the later account');
  assert.equal(await page.locator('#registration-email').textContent(),'');
  assert.ok(await page.locator('[name=email]').isVisible());
  assert.equal(new URL(page.url()).searchParams.get('return_to'),'/#program');
  await page.goForward();
  await page.locator('#registration-email').filter({hasText:panel.email}).waitFor({timeout:5000});
  assert.deepEqual(reads,[{accountViewId:panel.accountViewId}]);
  assert.equal(new URL(page.url()).searchParams.get('return_to'),'/#care');
  assert.equal(await page.locator('#new-form [name=confirmed]').isChecked(),false);
  await page.unroute('**/auth/status');
 }
 checks.push('HE/EN Back to a different registration panel avoids a session read and Forward checks the correct panel with modern, legacy and absent timing');
 // Exercise the real DOM with simulated lifecycle events. Chrome may
 // evict a no-store page instead of putting it into the back/forward cache.
 for(const lang of ['he','en']){
  const requests=[];
  await page.route('**/auth/send',route=>{
   requests.push('send');
   return route.fulfill({json:{sent:true,challengeContext:'test-form'}});
  });
  await page.goto(origin+'/auth/signin?lang='+lang+'&fresh=1');
  const email=page.locator('[name=email]'),code=page.locator('[name=code]');
  await email.fill('cached@example.test');
  await page.locator('#send-code').click();
  await page.locator('#code-form button:enabled').first().waitFor();
  await code.fill('001234');
  const record=request=>{
   if(request.method()==='POST'&&new URL(request.url()).pathname!=='/auth/providers')requests.push(request.url());
  };
  page.on('request',record);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true})));
  assert.equal(await code.inputValue(),'');
  assert.equal(await email.inputValue(),'');
  assert.ok(await code.isHidden());
  // Simulate a later sign-in on the same tab while this form is cached.
  const newer='e'.repeat(64);
  await page.evaluate(id=>sessionStorage.setItem('dc-email-resume-v1',id),newer);
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await waitForEmailUnlock();
  assert.ok(await email.isVisible());
  assert.equal(await email.inputValue(),'');
  await page.locator('#signin-language').click();
  await waitForEmailUnlock();
  assert.equal(new URL(page.url()).searchParams.get('lang'),lang==='he'?'en':'he');
  assert.ok(!page.url().includes(newer));
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('dc-email-resume-v1')),newer);
  await page.evaluate(()=>sessionStorage.removeItem('dc-email-resume-v1'));
  page.off('request',record);
  assert.deepEqual(requests,['send']);
  await page.unroute('**/auth/send');
 }
 checks.push('HE/EN simulated cached-page events clear private fields and preserve another request across a language change');
 // Leave the local response body incomplete until the browser aborts the request.
 stallStart=true;
 await page.clock.install();
 for(const [lang,provider] of [['he','google'],['en','apple']]){
  await page.goto(origin+'/auth/signin?lang='+lang);
  const email=page.locator('[name=email]'),submit=page.locator('#email-form button');
  await email.fill('timeout@example.test');
  const before=starts.length;
  const response=page.waitForResponse(r=>r.url()===origin+'/auth/oauth/start');
  await page.locator('#oauth-'+provider).click();
  await response;
  assert.equal(await submit.isEnabled(),false);
  await page.clock.fastForward(20000);
  await page.locator('#oauth-status').filter({hasText:lang==='he'?'הכניסה דרך הספק לא הושלמה':'Social sign-in could not be completed'}).waitFor({timeout:3000});
  await waitForEmailUnlock();
  assert.equal(await email.inputValue(),'timeout@example.test');
  assert.equal(starts.length,before+1);
  assert.equal(starts.at(-1).provider,provider);
  await page.route('**/auth/send',route=>route.fulfill({json:{sent:true,challengeContext:'test-form'}}));
  await submit.click();
  await page.locator('[name=code]').waitFor();
  await page.unroute('**/auth/send');
 }
 checks.push('stalled Google and Apple responses release email entry without repeating sign-in');
 // Simulate a provider return whose body reader ignores cancellation.
 // A cookie may already have arrived. Never open an unrelated session.
 for(const lang of ['he','en'])for(const back of [false,true]){
  const callback=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  callback.on('pageerror',e=>errors.push(e.message));
  const requests=[];
  await callback.clock.install();
  await callback.addInitScript(()=>{
   const read=Response.prototype.json;
   Response.prototype.json=async function(){
    const body=await read.call(this);
    if(new URL(this.url).pathname!=='/auth/oauth/complete')return body;
    window.waitingForResult=true;
    return new Promise(()=>{});
   };
  });
  const result=oauthCompletion('fixture','/#program',lang==='en');
  const body=await result.text();
  await callback.route('**/auth/oauth/callback?*',route=>route.fulfill({headers:Object.fromEntries(result.headers),body}));
  await callback.route('**/auth/oauth/complete',route=>{
   requests.push('complete');
   return route.fulfill({headers:{'Set-Cookie':'fixture=received; Path=/; HttpOnly'},json:{destination:'/#program'}});
  });
  await callback.route('**/auth/status',route=>{
   requests.push('status');
   return route.fulfill({json:{authenticated:true,linked:true,email:'other@example.test'}});
  });
  await callback.route('**/auth/send',route=>{
   requests.push('send');
   return route.fulfill({json:{sent:true,challengeContext:'test-form'}});
  });
  await callback.goto(origin+'/auth/oauth/callback?code=synthetic');
  await callback.waitForFunction(()=>window.waitingForResult,null,{timeout:5000});
  assert.equal(callback.url(),origin+'/auth/oauth/callback');
  if(back){
   await callback.route('**/auth/pending',route=>{
    requests.push('pending');
    return route.fulfill({json:{pending:false}});
   });
   await callback.evaluate(()=>{
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    sessionStorage.setItem('dc-email-resume-v1','b'.repeat(64));
    sessionStorage.setItem('dc-oauth-language-v1','en');
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
   });
  }else await callback.clock.fastForward(31000);
  await callback.waitForURL(url=>url.pathname==='/auth/signin',{timeout:5000});
  if(back){
   await callback.locator('#email-form').waitFor({timeout:3000});
   assert.equal(await callback.locator('html').getAttribute('lang'),lang);
   assert.equal(await callback.locator('[name=email]').inputValue(),'');
   assert.equal(await callback.evaluate(()=>sessionStorage.getItem('dc-email-resume-v1')),'b'.repeat(64));
   assert.equal(await callback.evaluate(()=>sessionStorage.getItem('dc-oauth-language-v1')),'en');
  }else await callback.locator('#message').filter({hasText:lang==='he'?'הכניסה דרך הספק לא הושלמה':'Social sign-in could not be completed'}).waitFor({timeout:3000});
  assert.deepEqual(requests,['complete']);
  await callback.locator('[name=email]').fill('test@example.test');
  await callback.locator('#send-code').click();
  await callback.locator('[name=code]').waitFor({timeout:3000});
  assert.deepEqual(requests,['complete','send']);
  await callback.close();
 }
 checks.push('HE/EN mobile OAuth completion timeout releases email entry with no repeat exchange or shared session lookup');
 checks.push('HE/EN mobile OAuth completion after simulated Back preserves newer sign-in markers and offers manual email entry');
 // Pause JSON delivery after the browser has processed synthetic response
 // headers. A second session owns the tab by the time the user checks.
 for(const lang of ['he','en']){
  const login=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  login.on('pageerror',e=>errors.push(e.message));
  const requests=[],email='mobile@example.test',resumeId='b'.repeat(64);
  await login.clock.install();
  await login.route('**/auth/send',route=>{
   requests.push('send');
   return route.fulfill({json:{sent:true,resumeId,challengeContext:'mobile'}});
  });
  await login.route('**/auth/verify',route=>{
   requests.push('verify');
   return route.fulfill({headers:{'Set-Cookie':'fixture=received; Path=/; HttpOnly'},json:{authenticated:true,linked:true}});
  });
  await login.goto(origin+'/auth/signin?lang='+lang);
  await login.locator('[name=email]').fill(email);
  await login.locator('#send-code').click();
  await login.locator('[name=code]').fill('012345');
  // Simulate a delayed Web Locks callback before the first verification.
  // Time out only the wait for entry. A late grant cannot submit the code.
  await login.evaluate(()=>{
   const locks=navigator.locks;
   locks.request=(name,options,run)=>new Promise(resolve=>{
    window.grantLate=async()=>{
     delete locks.request;
     resolve(await run({name}));
    };
   });
  });
  await login.locator('#code-form button').first().click();
  await login.waitForFunction(()=>typeof window.grantLate==='function',null,{timeout:3000});
  await login.clock.fastForward(3000);
  await login.locator('#code-form button:enabled').first().waitFor({timeout:3000});
  assert.match(await login.locator('#code-message').textContent(),lang==='he'?/נסו שוב/:/try again/i);
  assert.equal(await login.locator('[name=code]').inputValue(),'012345');
  await login.evaluate(()=>window.grantLate());
  assert.deepEqual(requests,['send']);
  await login.evaluate(()=>{
   const read=Response.prototype.json;
   Response.prototype.json=async function(){
    const body=await read.call(this);
    if(new URL(this.url).pathname!=='/auth/verify')return body;
    return new Promise(resolve=>{window.finishVerification=()=>resolve(body);});
   };
  });
  await login.locator('#code-form button').first().click();
  await login.waitForFunction(()=>typeof window.finishVerification==='function',null,{timeout:5000});
  assert.ok((await login.context().cookies(origin)).some(c=>c.name==='fixture'&&c.value==='received'));
  await login.clock.fastForward(31000);
  await login.locator('#retry-signin:enabled').waitFor({timeout:3000});
  assert.deepEqual(requests,['send','verify']);
  await login.route('**/auth/pending',route=>{
   requests.push(route.request().postDataJSON());
   return route.fulfill({json:{pending:false}});
  });
  await login.route('**/auth/status',route=>{
   requests.push('status');
   return route.fulfill({json:{authenticated:true,linked:true,email:'other@example.test'}});
  });
  await login.locator('#retry-signin').click();
  await login.locator('#return-signin:enabled').waitFor({timeout:3000});
  await login.evaluate(()=>window.finishVerification());
  await login.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
  assert.equal(new URL(login.url()).pathname,'/auth/signin');
  assert.match(await login.locator('#message').textContent(),lang==='he'?/החשבון המחובר השתנה/:/account changed/);
  assert.equal(await login.locator('[name=email]').inputValue(),'');
  assert.deepEqual(requests,['send','verify',{resumeId,email},'status']);
  await login.close();
 }
 checks.push('HE/EN mobile delayed lock preserves OTP, ignores a late grant and requires an explicit retry');
 checks.push('HE/EN mobile verification timeout after cookie headers allows a manual check and ignores late success');
 // Hold a successful registration or account link reply past the mobile deadline, then
 // switch sessions before the user checks the result. No real enrollment.
 for(const lang of ['he','en'])for(const scenario of ['register','link','denied','registration denied']){
  const link=scenario==='link'||scenario==='denied',denied=scenario.endsWith('denied');
  const path=link?'/auth/link':'/auth/register',form=link?'#link-form':'#new-form';
  const signup=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  signup.on('pageerror',e=>errors.push(e.message));
  const reads=[],writes=[],registrationContext='mobile-registration';
  await signup.clock.install();
  await signup.route('**/auth/status',route=>{
   reads.push(route.request().postDataJSON());
   return reads.length===1?route.fulfill({json:{authenticated:true,linked:false,canRegister:true,
    email:'mobile@example.test',accountViewId:'a'.repeat(64),registrationContext}}):route.fulfill({status:412,json:{}});
  });
  if(link){
   // The bridge is disabled in isolated LAB. Serve its UI only
   // inside this local fixture with a fictional proof and identities.
   const response=authPage({signout:false,returnTo:'/#program',english:lang==='en'});
   const body=await response.text();
   await signup.route('**/auth/signin?*',route=>route.fulfill({headers:Object.fromEntries(response.headers),body}));
   await signup.route('**/auth/link/inspect',route=>route.fulfill({json:{existingEmail:'legacy@example.test',signInEmail:'mobile@example.test'}}));
  }
  await signup.route('**'+path,route=>{
   writes.push(route.request().postDataJSON());
   if(denied)return route.fulfill({status:403,json:{}});
   return route.fulfill({json:{linked:true}});
  });
  await signup.goto(origin+'/auth/signin?lang='+lang+(link?'#legacy_proof=fixture':''));
  await signup.locator(form+' [name=confirmed]').check();
  assert.equal(new URL(signup.url()).hash,'');
  // A direct rejection must retire the review without a status lookup
  // or logout of the replacement session.
  if(denied){
   await signup.locator(form+' button').tap();
   await signup.locator('#return-signin:enabled').waitFor({timeout:3000});
   assert.equal(await signup.locator('#review').isVisible(),false);
   assert.equal(await signup.locator('#account').isVisible(),false);
   assert.equal(await signup.locator('#retry-signin').isVisible(),false);
   if(!link)assert.match(await signup.locator('#message').textContent(),lang==='he'?/הגישה נדחתה/:/access denied/i);
   assert.equal(await signup.locator(form+' [name=confirmed]').isChecked(),false);
   for(const id of ['registration-email','existing-email','destination-email']){
    assert.equal(await signup.locator('#'+id).textContent(),'');
   }
   await signup.locator('#return-signin').tap();
   await signup.locator('#email-form:visible').waitFor({timeout:3000});
   assert.equal(await signup.locator('[name=email]').inputValue(),'');
   assert.deepEqual(reads,[{}]);
   assert.deepEqual(writes,[link?{proof:'fixture',confirmed:true}:{confirmed:true,registrationContext}]);
   await signup.close();
   continue;
  }
  await signup.evaluate(path=>{
   const read=Response.prototype.json;
   Response.prototype.json=async function(){
    const body=await read.call(this);
    if(new URL(this.url).pathname!==path)return body;
    return new Promise(resolve=>{window.finishRegistration=()=>resolve(body);});
   };
  },path);
  await signup.locator(form+' button').click();
  await signup.waitForFunction(()=>typeof window.finishRegistration==='function',null,{timeout:5000});
  await signup.clock.fastForward(21000);
  await signup.locator('#retry-signin:enabled').waitFor({timeout:3000});
  assert.deepEqual(reads,[{}]);
  await signup.locator('#retry-signin').click();
  await signup.locator('#return-signin:enabled').waitFor({timeout:3000});
  await signup.evaluate(()=>window.finishRegistration());
  await signup.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
  assert.equal(new URL(signup.url()).pathname,'/auth/signin');
  const mismatch=link?(lang==='he'?/החשבון המחובר השתנה/:/account changed/):(lang==='he'?/ההתחברות השתנתה/:/session changed/);
  assert.match(await signup.locator('#message').textContent(),mismatch);
  assert.equal(await signup.locator('#existing-email').textContent(),'');
  assert.equal(await signup.locator('#destination-email').textContent(),'');
  assert.equal(await signup.locator('#registration-email').textContent(),'');
  assert.deepEqual(reads,[{},{registrationContext}]);
  assert.deepEqual(writes,[link?{proof:'fixture',confirmed:true}:{confirmed:true,registrationContext}]);
  await signup.close();
 }
 checks.push('HE/EN mobile registration timeout offers a scoped recheck and ignores a late confirmation after a session change');
 checks.push('HE/EN mobile account link timeout clears the proof review and checks only the original session');
 checks.push('HE/EN mobile link denial and registration denial clear addresses and consent before returning to an empty form');
 assert.deepEqual(errors,[]);checks.push('no browser JavaScript errors');
 const report={scope:'Real authPage UI with isolated HTTP provider fixture, not a real Google/Apple login',origin,node:process.version,browser:browser.version(),checks,errors};
 await writeFile(resolve(evidence,'checks.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{try{await browser?.close();}finally{await new Promise(r=>server.close(r));}}
