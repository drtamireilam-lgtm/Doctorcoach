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
 let committed=0,interrupted='',unreached='',heldLogout,heldCallback;
 transport=await localPilotTransport({origin:runtime.origin,async fetch(req){
  const path=new URL(req.url).pathname;
  if(path===unreached){
   unreached='';
   return new Response('',{status:502});
  }
  const res=await runtime.fetch(req);
  if(heldCallback?.path===path){
   heldCallback.accepted.resolve(res.status);
   await heldCallback.release.promise;
  }
  if(path==='/auth/logout'&&heldLogout){
   heldLogout.accepted.resolve(res.status);
   await heldLogout.release.promise;
  }
  // A proxy may replace the reply even though the browser received cookies.
  if(path===interrupted&&res.status===200){
   interrupted='';
   return new Response('',{status:path==='/auth/send'?504:502,headers:res.headers});
  }
  if(path!=='/auth/register'||res.status===412)return res;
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
  const url=origin+'/auth/signin?lang='+lang+'&return_to=%2F%23program';
  const mobile=()=>browser.newContext({ignoreHTTPSErrors:true,isMobile:true,hasTouch:true,viewport:{width,height:width===320?568:844},serviceWorkers:'block'});
  // The old logout is already committed, but its Set-Cookie headers have
  // not reached the browser. A new login must not race those headers.
  const shared=await mobile();
  shared.setDefaultTimeout(10000);
  await shared.setExtraHTTPHeaders({'cf-connecting-ip':lang==='he'?'192.0.2.31':'192.0.2.32'});
  const signIn=await shared.newPage(),signOut=await shared.newPage();
  const noLocks=()=>Object.defineProperty(navigator,'locks',{value:undefined});
  if(lang==='en')await signOut.addInitScript(noLocks);
  const writesDuringLogout=[];
  shared.on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(path==='/auth/send'||path==='/auth/verify')writesDuringLogout.push(path);
  });
  const signInAs=async (address,tab=signIn)=>{
   await tab.locator('#email-form button:enabled').waitFor();
   await tab.locator('[name=email]').fill(address);
   await tab.locator('#email-form button').tap();
   await tab.locator('[name=code]').waitFor();
   await tab.locator('[name=code]').fill(await runtime.provider.codeFor(address));
   await tab.locator('#code-form button').first().tap();
   await tab.locator('#account-title').waitFor();
   assert.equal(await tab.locator('#registration-email').textContent(),address);
  };
  await signIn.goto(url);
  await signInAs('original-'+lang+'@example.test');
  await signIn.goto(url+'&fresh=1');
  const later='later-'+lang+'@example.test';
  await signIn.locator('#email-form button:enabled').waitFor();
  await signIn.locator('[name=email]').fill(later);
  await signOut.goto(origin+'/auth/signout?lang='+lang);
  heldLogout={accepted:Promise.withResolvers(),release:Promise.withResolvers()};
  try{
   await signOut.locator('#logout').tap();
   let timer;
   try{
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Worker did not accept logout')),10000);});
    assert.equal(await Promise.race([heldLogout.accepted.promise,timeout]),200);
   }finally{clearTimeout(timer);}
   await signIn.bringToFront();
   await signIn.locator('#email-form button').tap();
   await signIn.locator('#email-form button:enabled').waitFor({state:'attached'});
   assert.deepEqual(writesDuringLogout,['/auth/send','/auth/verify']);
   assert.match(await signIn.locator('#message').innerText(),lang==='he'?/בלשונית אחרת/:/another tab/);
   assert.equal(await signIn.locator('[name=email]').inputValue(),later);
  }finally{heldLogout.release.resolve();heldLogout=undefined;}
  await signOut.waitForURL(u=>u.pathname==='/');
  await signInAs(later);
  assert.deepEqual(writesDuringLogout,['/auth/send','/auth/verify','/auth/send','/auth/verify']);
  console.log('PASS delayed logout, manual retry, new login',engine,lang,width);

  // A different tab finishes signing in by email while the provider page
  // is still open. Only the local fixture issues and exchanges this grant.
  await runtime.provider.enableSocial();
  const providerTab=await shared.newPage(),pendingProvider=lang==='he'?'google':'apple';
  await providerTab.goto(url+'&fresh=1');
  const syntheticURL='https://auth.example.test/auth/v1/authorize';
  await providerTab.route(syntheticURL+'**',route=>route.fulfill({contentType:'text/html',body:'Synthetic provider'}));
  const pendingNavigation=providerTab.waitForURL(u=>u.href.startsWith(syntheticURL+'?'));
  await providerTab.locator('#oauth-'+pendingProvider+':enabled').tap();
  await pendingNavigation;
  const authorization=new URL(providerTab.url());
  assert.equal(authorization.searchParams.get('provider'),pendingProvider);
  const grantCode=await runtime.provider.authorize(runtime.identities.a.email,authorization.searchParams.get('code_challenge'));
  const currentEmail='verified-'+lang+'@example.test';
  // This guard must also work without Web Locks.
  if(lang==='en')await signIn.addInitScript(noLocks);
  await signIn.goto(url+'&fresh=1');
  if(lang==='en')assert.equal(await signIn.evaluate(()=>typeof navigator.locks),'undefined');
  await signInAs(currentEmail);
  const currentAccount=()=>signIn.evaluate(async()=>{
   const response=await fetch('/auth/status',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   return (await response.json()).email;
  });
  assert.equal(await currentAccount(),currentEmail);
  await providerTab.goto(origin+'/auth/oauth/callback?code='+encodeURIComponent(grantCode),{waitUntil:'commit'});
  assert.equal(await currentAccount(),currentEmail,'late provider callback replaced the newer email session');
  await providerTab.waitForURL(u=>u.pathname==='/auth/signin'&&u.searchParams.get('fresh')==='1');
  assert.equal(await providerTab.locator('html').getAttribute('lang'),lang);
  await providerTab.locator('#email-form button:enabled').waitFor();
  assert.ok(!(await providerTab.locator('body').innerText()).includes(currentEmail));
  assert.equal(await providerTab.locator('[name=email]').inputValue(),'');
  console.log('PASS email session survived late synthetic callback',pendingProvider,engine,lang,width);

  // The callback request reaches the Worker before email verification,
  // but its response headers reach the browser after the email login.
  await providerTab.bringToFront();
  await providerTab.locator('#oauth-'+pendingProvider+':enabled').tap();
  await providerTab.waitForURL(u=>u.href.startsWith(syntheticURL+'?'));
  const nextGrant=await runtime.provider.authorize(runtime.identities.a.email,new URL(providerTab.url()).searchParams.get('code_challenge'));
  await signIn.goto(url+'&fresh=1');
  const confirmedEmail='overlap-'+lang+'@example.test';
  heldCallback={path:'/auth/oauth/callback',accepted:Promise.withResolvers(),release:Promise.withResolvers()};
  const returning=providerTab.goto(origin+'/auth/oauth/callback?code='+encodeURIComponent(nextGrant),{waitUntil:'commit',timeout:30000});
  let callbackTimer;
  try{
   const timeout=new Promise((_,reject)=>{callbackTimer=setTimeout(()=>reject(new Error('No callback response')),10000);});
   assert.equal(await Promise.race([heldCallback.accepted.promise,timeout]),200);
   await signIn.bringToFront();
   await signInAs(confirmedEmail);
   assert.equal(await currentAccount(),confirmedEmail);
  }finally{
   clearTimeout(callbackTimer);
   heldCallback.release.resolve();heldCallback=undefined;
   await returning;
  }
  assert.equal(await currentAccount(),confirmedEmail,'delayed callback response replaced the verified email session');
  await providerTab.waitForURL(u=>u.pathname==='/auth/signin'&&u.searchParams.get('fresh')==='1');
  await providerTab.locator('#email-form button:enabled').waitFor();
  assert.equal(await providerTab.locator('html').getAttribute('lang'),lang);
  assert.ok(!(await providerTab.locator('body').innerText()).includes(confirmedEmail));
  assert.equal(await currentAccount(),confirmedEmail);
  console.log('PASS delayed callback response preserved verified email',pendingProvider,engine,lang,width);

  // A fresh explicit login remains possible. Hold its final response and
  // check that another tab cannot write cookies while it is in flight.
  // A tab can lack Web Locks even when another tab has them. Prepare
  // a valid email verification before the provider response is held.
  if(lang==='he')await signIn.addInitScript(()=>Object.defineProperty(navigator,'locks',{value:{
   request:async()=>{throw new DOMException('Denied','SecurityError');}
  }}));
  await signIn.goto(url+'&fresh=1');
  const competitor='competing-'+lang+'@example.test';
  await signIn.locator('#email-form button:enabled').waitFor();
  await signIn.locator('[name=email]').fill(competitor);
  await signIn.locator('#email-form button').tap();
  const otp=signIn.locator('[name=code]');
  await otp.waitFor();
  const digits=await runtime.provider.codeFor(competitor);
  await otp.fill(digits);
  await signOut.goto(url+'&fresh=1');
  await signOut.locator('#email-form button:enabled').waitFor();
  await signOut.locator('[name=email]').fill('blocked-'+lang+'@example.test');
  if(lang==='en')await providerTab.addInitScript(noLocks);
  await providerTab.goto(url+'&fresh=1');
  await providerTab.bringToFront();
  await providerTab.locator('#oauth-'+pendingProvider+':enabled').tap();
  await providerTab.waitForURL(u=>u.href.startsWith(syntheticURL+'?'));
  const freshGrant=await runtime.provider.authorize(runtime.identities.a.email,new URL(providerTab.url()).searchParams.get('code_challenge'));
  heldCallback={path:'/auth/oauth/complete',accepted:Promise.withResolvers(),release:Promise.withResolvers()};
  try{
   await providerTab.evaluate(href=>location.assign(href),origin+'/auth/oauth/callback?code='+encodeURIComponent(freshGrant));
   const timeout=new Promise((_,reject)=>{callbackTimer=setTimeout(()=>reject(new Error('No completion response')),10000);});
   assert.equal(await Promise.race([heldCallback.accepted.promise,timeout]),200);
   assert.equal(new URL(providerTab.url()).search,'','authorization code retained in history');
   if(lang==='en')assert.equal(await providerTab.evaluate(()=>typeof navigator.locks),'undefined');
   const count=writesDuringLogout.length;
   await signOut.bringToFront();
   await signOut.locator('#email-form button').tap();
   await signOut.locator('#message').filter({hasText:lang==='he'?/בלשונית אחרת/:/another tab/}).waitFor();
   assert.equal(writesDuringLogout.length,count);
   await signIn.bringToFront();
   await signIn.locator('#code-form button:enabled').first().tap();
   await signIn.locator('#code-form button:enabled').first().waitFor({state:'attached'});
   assert.equal(writesDuringLogout.length,count,'email verification raced the pending provider session');
   assert.match(await signIn.locator('#code-message').innerText(),lang==='he'?/בלשונית אחרת/:/another tab/);
   assert.equal(await otp.inputValue(),digits);
  }finally{
   clearTimeout(callbackTimer);
   heldCallback.release.resolve();heldCallback=undefined;
  }
  await providerTab.bringToFront();
  await providerTab.waitForURL(u=>u.pathname==='/'&&u.hash==='#program');
  assert.equal(await currentAccount(),runtime.identities.a.email);
  console.log('PASS provider response excluded competing verification',lang==='he'?'denied Web Locks':'no Web Locks',pendingProvider,engine,lang,width);
  // A crashed tab must not prevent a later login. Simulate an expired
  // lease and check the successful provider navigation released its own.
  await signOut.evaluate(()=>new Promise((resolve,reject)=>{
   const open=indexedDB.open('dc-auth-cookies-v1');
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
    const db=open.result,tx=db.transaction('writes','readwrite');
    tx.objectStore('writes').add({owner:'crashed',until:Date.now()-1},'active');
    tx.oncomplete=()=>{db.close();resolve();};
    tx.onabort=()=>{db.close();reject(tx.error);};
   };
  }));
  await signOut.bringToFront();
  const beforeRetry=writesDuringLogout.length;
  await signOut.locator('#email-form button:enabled').tap();
  await signOut.locator('[name=code]').waitFor();
  assert.deepEqual(writesDuringLogout.slice(beforeRetry),['/auth/send']);
  console.log('PASS abandoned lease expired and manual retry sent once',engine,lang,width);
  await shared.close();
  if(engine==='chromium'){
   // Use a real IndexedDB transaction with a one-byte Chromium quota.
   // Apply it before the origin has cached available space.
   const full=await mobile();
   full.setDefaultTimeout(10000);
   await full.setExtraHTTPHeaders({'cf-connecting-ip':lang==='he'?'192.0.2.41':'192.0.2.42'});
   const login=await full.newPage(),exit=await full.newPage();
   const cdp=await full.newCDPSession(exit);
   await cdp.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:1});
   const actions=[];
   full.on('request',req=>{
    const path=new URL(req.url()).pathname;
    if(['/auth/send','/auth/verify','/auth/logout'].includes(path))actions.push(path);
   });
   await login.goto(url);
   await signInAs('quota-'+lang+'@example.test',login);
   const status=()=>login.evaluate(async()=>(
    await fetch('/auth/status',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
   ).status);
   assert.equal(await status(),200);
   await login.goto(url+'&fresh=1');
   await login.locator('#email-form button:enabled').waitFor();
   await login.locator('[name=email]').fill('competing-quota-'+lang+'@example.test');
   await exit.goto(origin+'/auth/signout?lang='+lang);
   await exit.evaluate(()=>{
    const transaction=IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction=function(...args){
     const tx=transaction.apply(this,args);
     if(this.name==='dc-auth-cookies-v1')tx.addEventListener('abort',()=>{window.leaseError=tx.error?.name;});
     return tx;
    };
   });
   heldLogout={accepted:Promise.withResolvers(),release:Promise.withResolvers()};
   let timer;
   try{
    await exit.locator('#logout:enabled').tap();
    const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Quota prevented sign-out')),10000);});
    assert.equal(await Promise.race([heldLogout.accepted.promise,timeout]),200);
    assert.equal(await exit.evaluate(()=>window.leaseError),'QuotaExceededError');
    await login.bringToFront();
    await login.locator('#email-form button').tap();
    await login.locator('#message').filter({hasText:lang==='he'?/בלשונית אחרת/:/another tab/}).waitFor();
   }finally{
    clearTimeout(timer);
    heldLogout.release.resolve();
    heldLogout=undefined;
   }
   await exit.waitForURL(u=>u.pathname==='/');
   assert.equal(await status(),401);
   assert.deepEqual(actions,['/auth/send','/auth/verify','/auth/logout']);
   await full.close();
   console.log('PASS quota-limited login and logout, overlapping send blocked',engine,lang,width);
  }
  // A rollback can leave a higher IndexedDB version with the same
  // lease store. Verify coordination before and after the other tab releases.
  const newer=await mobile();
  newer.setDefaultTimeout(10000);
  await newer.setExtraHTTPHeaders({'cf-connecting-ip':lang==='he'?'192.0.2.61':'192.0.2.62'});
  const device=await newer.newPage();
  device.on('pageerror',e=>errors.push(e.message));
  await device.goto(url);
  await signInAs('rollback-'+lang+'@example.test',device);
  const staleExit=await newer.newPage();
  await staleExit.goto(origin+'/auth/signout?lang='+lang);
  const rollbackSuccessor='rollback-successor-'+lang+'@example.test';
  await device.bringToFront();
  await device.goto(url+'&fresh=1');
  const setBusy=busy=>staleExit.evaluate(flag=>new Promise((resolve,reject)=>{
   const open=indexedDB.open('dc-auth-cookies-v1',2);
   open.onerror=()=>reject(open.error);
   open.onsuccess=()=>{
    const db=open.result,tx=db.transaction('writes','readwrite');
    const writes=tx.objectStore('writes');
    if(flag)writes.add({owner:'other',until:Date.now()+60000},'active');
    else writes.delete('active');
    tx.oncomplete=()=>{db.close();resolve();};
    tx.onabort=()=>{db.close();reject(tx.error);};
   };
  }),busy);
  await setBusy(true);
  const authWrites=[];
  device.on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(['/auth/send','/auth/verify'].includes(path))authWrites.push(path);
  });
  await device.locator('#email-form button:enabled').waitFor();
  await device.locator('[name=email]').fill(rollbackSuccessor);
  await device.locator('#email-form button').tap();
  await device.locator('#message').filter({hasText:/./}).waitFor();
  assert.deepEqual(authWrites,[]);
  const notice=await device.locator('#message').innerText();
  await setBusy(false);
  await signInAs(rollbackSuccessor,device);
  assert.match(notice,lang==='he'?/בלשונית אחרת/:/another tab/);
  assert.deepEqual(authWrites,['/auth/send','/auth/verify']);
  console.log('PASS compatible higher database version, busy then one login',engine,lang,width);
  // A database without the expected store must still fail closed.
  await device.goto(origin+'/auth/signout?lang='+lang);
  await device.evaluate(()=>new Promise((resolve,reject)=>{
   const upgrade=indexedDB.open('dc-auth-cookies-v1',3);
   upgrade.onupgradeneeded=()=>{upgrade.transaction.objectStore('writes').name='other';};
   upgrade.onsuccess=()=>{upgrade.result.close();resolve();};
   upgrade.onerror=()=>reject(upgrade.error);
  }));
  const exits=[];
  device.on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(['/auth/logout','/auth/revoke-session'].includes(path))exits.push(path);
  });
  const sessionStatus=()=>device.evaluate(async()=>(await fetch('/auth/status',{
   method:'POST',headers:{'Content-Type':'application/json'},body:'{}'
  })).status);
  await staleExit.bringToFront();
  await staleExit.locator('#logout:enabled').tap();
  const refused=staleExit.waitForResponse(r=>new URL(r.url()).pathname==='/auth/revoke-session');
  await staleExit.locator('#server-logout').tap();
  assert.equal((await refused).status(),412);
  await staleExit.locator('#server-logout').waitFor({state:'hidden'});
  assert.equal(await staleExit.locator('#logout').isVisible(),false);
  assert.equal(await staleExit.evaluate(async()=>(await (await fetch('/auth/status',{
   method:'POST',headers:{'Content-Type':'application/json'},body:'{}'
  })).json()).email),rollbackSuccessor);
  await device.bringToFront();
  await device.locator('#logout:enabled').tap();
  await device.locator('#message').filter({hasText:lang==='he'?/אחסון/:/browser storage/}).waitFor();
  assert.equal(await sessionStatus(),200);
  assert.deepEqual(exits,[]);
  const manual=device.locator('#server-logout');
  assert.ok(await manual.isVisible(),'session still active and no way to revoke it');
  assert.ok(await device.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await manual.tap();
  await device.waitForURL(u=>u.pathname==='/auth/signin'&&u.searchParams.get('fresh')==='1');
  assert.equal(await sessionStatus(),401);
  assert.deepEqual(exits,['/auth/revoke-session']);
  await newer.close();
  console.log('PASS storage schema mismatch, explicit server sign-out',engine,lang,width);
  // Hold server-only revocation until another tab signs in. The old
  // response must neither clear its cookies nor display the new identity.
  const limited=await mobile();
  limited.setDefaultTimeout(10000);
  await limited.setExtraHTTPHeaders({'cf-connecting-ip':lang==='he'?'192.0.2.51':'192.0.2.52'});
  const account=await limited.newPage(),leave=await limited.newPage();
  if(engine==='chromium'){
   const cdp=await limited.newCDPSession(leave);
   await cdp.send('Storage.overrideQuotaForOrigin',{origin,quotaSize:1});
  }
  await account.goto(url);
  await signInAs('limited-'+lang+'@example.test',account);
  await leave.addInitScript(noLocks);
  await leave.goto(origin+'/auth/signout?lang='+lang);
  assert.equal(await leave.evaluate(()=>typeof navigator.locks),'undefined');
  if(engine==='webkit'){
   // No CDP quota control in WebKit. Inject only the claim abort.
   await leave.evaluate(()=>{
    const put=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
     if(this.transaction.db.name!=='dc-auth-cookies-v1')return put.apply(this,args);
     Object.defineProperty(this.transaction,'error',{value:new DOMException('Full','QuotaExceededError')});
     this.transaction.abort();
    };
   });
  }
  const exitWrites=[];
  leave.on('request',req=>{
   if(req.method()==='POST')exitWrites.push(new URL(req.url()).pathname);
  });
  const session=()=>account.evaluate(async()=>{
   const r=await fetch('/auth/status',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
   return r.ok?(await r.json()).email:r.status;
  });
  const successor='successor-'+lang+'@example.test';
  heldCallback={path:'/auth/revoke-session',accepted:Promise.withResolvers(),release:Promise.withResolvers()};
  let revokeTimer,freshPage;
  try{
   await leave.locator('#logout:enabled').tap();
   const timeout=new Promise((_,reject)=>{revokeTimer=setTimeout(()=>reject(new Error('Server revocation missing')),10000);});
   assert.equal(await Promise.race([heldCallback.accepted.promise,timeout]),200);
   assert.equal(await session(),401);
   await account.bringToFront();
   await account.goto(url+'&fresh=1');
   await signInAs(successor,account);
   assert.equal(await session(),successor);
   // Observe the redirect before the held response is released. The tab
   // may already be navigating by the time it returns to the foreground.
   freshPage=leave.waitForURL(u=>u.pathname==='/auth/signin'&&u.searchParams.get('fresh')==='1',{waitUntil:'commit'});
  }finally{
   clearTimeout(revokeTimer);
   heldCallback.release.resolve();
   heldCallback=undefined;
  }
  await leave.bringToFront();
  await freshPage;
  await leave.locator('#email-form button:enabled').waitFor();
  assert.equal(await leave.locator('[name=email]').inputValue(),'');
  assert.ok(!(await leave.locator('body').innerText()).includes(successor));
  assert.deepEqual(exitWrites.filter(path=>path!=='/auth/providers'),['/auth/revoke-session']);
  assert.equal(await session(),successor);
  await limited.close();
  console.log('PASS quota sign-out without Web Locks preserved newer login',engine,lang,width,engine==='webkit'?'injected abort':'quota override');
  const recovery=await mobile(),page=await recovery.newPage(),actions=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  // Each simulated phone has its own local send quota.
  await recovery.setExtraHTTPHeaders({'cf-connecting-ip':lang==='he'?'192.0.2.1':'192.0.2.2'});
  await recovery.route('**/*',route=>{
   const target=new URL(route.request().url());
   if(target.origin!==origin){errors.push(target.origin);return route.abort();}
   if(['/auth/send','/auth/verify','/auth/register'].includes(target.pathname))actions.push(target.pathname);
   return route.continue();
  });
  // A rejected request in an old tab must not sign out a later login.
  const rejected=await recovery.newPage();
  rejected.setDefaultTimeout(10000);
  rejected.on('pageerror',e=>errors.push(e.message));
  await rejected.route('**/auth/send',route=>route.fulfill({status:401,body:'{}'}));
  await rejected.goto(url);
  await rejected.locator('#email-form button:enabled').waitFor();
  await rejected.locator('[name=email]').fill('rejected@example.test');
  await rejected.locator('#email-form button').tap();
  await rejected.locator('#restart:visible').waitFor();
  const other=await recovery.newPage();
  other.setDefaultTimeout(10000);
  other.on('pageerror',e=>errors.push(e.message));
  await other.goto(url);
  await other.locator('#email-form button:enabled').waitFor();
  await page.bringToFront();
  await page.goto(url);
  const email='recover-'+lang+'@example.test',retryAction=page.locator('#retry-signin');
  await page.locator('#email-form button:enabled').waitFor();
  await page.locator('[name=email]').fill(email);
  for(const action of ['send','verify']){
   const verify=action==='verify';
   if(verify)await page.locator('[name=code]').fill(await runtime.provider.codeFor(email));
   interrupted='/auth/'+action;
   const response=page.waitForResponse(origin+interrupted);
   await page.locator(verify?'#code-form button':'#email-form button').first().tap();
   assert.equal((await response).status(),verify?502:504);
   await retryAction.waitFor();
   assert.equal(await page.locator('[name=code]').inputValue(),'');
   assert.ok(await retryAction.evaluate(el=>el.getBoundingClientRect().top>=-1&&el.getBoundingClientRect().bottom<=innerHeight+1));
   await retryAction.tap();
   if(!verify)await page.locator('[name=code]').waitFor();
  }
  await page.locator('#account-title').waitFor();
  assert.equal(await page.locator('#registration-email').textContent(),email);
  assert.equal(await page.locator('#new-form [name=confirmed]').isChecked(),false);
  assert.deepEqual(actions,['/auth/send','/auth/verify']);
  await rejected.bringToFront();
  const restartRequests=[];
  rejected.on('request',req=>{if(req.method()==='POST')restartRequests.push(new URL(req.url()).pathname);});
  await rejected.locator('#restart').tap();
  await rejected.locator('#restart').waitFor({state:'hidden'});
  assert.deepEqual(restartRequests,[]);
  assert.equal(await rejected.locator('[name=email]').inputValue(),'');
  assert.equal(new URL(rejected.url()).searchParams.get('fresh'),'1');
  await rejected.reload();
  await rejected.locator('#email-form button:enabled').waitFor();
  assert.ok(!(await rejected.locator('body').innerText()).includes(email));
  await rejected.close();
  console.log('PASS rejected email restart left the newer sign-in intact',engine,lang,width);
  const switchTab=await recovery.newPage();
  switchTab.setDefaultTimeout(10000);
  switchTab.on('pageerror',e=>errors.push(e.message));
  await switchTab.goto(url);
  await switchTab.locator('#account-signout:enabled').waitFor();
  assert.equal(await switchTab.locator('#registration-email').textContent(),email);
  const review=await recovery.newPage();
  review.setDefaultTimeout(10000);
  review.on('pageerror',e=>errors.push(e.message));
  await review.goto(url);
  await review.locator('#account-title').waitFor();
  if(await review.locator('#account details:not([open])').count())await review.locator('#account summary').tap();
  const changeLanguage=async language=>{
   await Promise.all([review.waitForURL(u=>u.searchParams.get('lang')===language),review.locator('#signin-language').tap()]);
   await review.locator('#account:not([hidden]),#return-signin:visible,#email-form:not([hidden]) button:enabled').first().waitFor();
   assert.equal(new URL(new URL(review.url()).searchParams.get('return_to'),origin).hash,'#program');
  };
  await review.locator('#new-form [name=confirmed]').check();
  await changeLanguage(lang==='he'?'en':'he');
  assert.equal(await review.locator('#registration-email').textContent(),email);
  assert.ok(!await review.locator('#new-form [name=confirmed]').isChecked());
  // A second tab takes over the browser session while the first is reviewing consent.
  await other.bringToFront();
  const replacement='replacement-'+lang+'@example.test';
  await other.locator('[name=email]').fill(replacement);
  await other.locator('#email-form button').tap();
  await other.locator('[name=code]').waitFor();
  await other.locator('[name=code]').fill(await runtime.provider.codeFor(replacement));
  await other.locator('#code-form button').first().tap();
  await other.locator('#account-title').waitFor();
  await review.bringToFront();
  await changeLanguage(lang);
  assert.equal(await review.locator('#registration-email').textContent(),'','language change adopted the other account');
  assert.ok(await review.locator('#account').isHidden());
  await review.locator('#return-signin').tap();
  assert.equal(await review.locator('[name=email]').inputValue(),'');
  await review.reload();
  await review.locator('#email-form button:enabled').waitFor();
  assert.ok(!(await review.locator('body').innerText()).includes(replacement));
  assert.deepEqual(actions,['/auth/send','/auth/verify','/auth/send','/auth/verify']);
  await review.close();
  console.log('PASS registration language switch kept the original session or returned to blank sign-in',engine,lang,width);
  // Switching email from an outdated offer must not sign the other account out.
  await switchTab.bringToFront();
  if(await switchTab.locator('#account details:not([open])').count())await switchTab.locator('#account summary').tap();
  await switchTab.locator('#new-form [name=confirmed]').check();
  const switching=switchTab.waitForResponse(origin+'/auth/logout');
  await switchTab.locator('#account-signout').tap();
  assert.equal((await switching).status(),412,'stale email switch signed out the replacement session');
  await switchTab.locator('#return-signin').waitFor();
  assert.equal(await switchTab.locator('#registration-email').textContent(),'');
  assert.equal(await switchTab.locator('#new-form [name=confirmed]').isChecked(),false);
  await switchTab.locator('#return-signin').tap();
  assert.equal(await switchTab.locator('[name=email]').inputValue(),'');
  assert.ok(!(await switchTab.locator('body').innerText()).includes(replacement));
  await switchTab.close();
  await page.bringToFront();
  if(await page.locator('#account details:not([open])').count())await page.locator('#account summary').tap();
  await page.locator('#new-form [name=confirmed]').check();
  const stale=page.waitForResponse(origin+'/auth/register');
  await page.locator('#new-form button').tap();
  assert.equal((await stale).status(),412);
  await page.locator('#account').waitFor({state:'hidden'});
  const restart=page.locator('#return-signin');
  assert.ok(await restart.isVisible(),'stale registration needs a way back to sign-in');
  assert.ok(await restart.evaluate(el=>el.getBoundingClientRect().top>=-1&&el.getBoundingClientRect().bottom<=innerHeight+1));
  assert.match(await restart.innerText(),lang==='he'?/חזרה לכניסה/:/Back to sign-in/);
  assert.equal(await page.locator('#registration-email').textContent(),'');
  assert.equal(await page.locator('#new-form [name=confirmed]').isChecked(),false);
  await restart.tap();
  assert.equal(await page.locator('[name=email]').inputValue(),'');
  assert.ok(await page.locator('[name=email]').evaluate(e=>e===document.activeElement));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(!(await page.locator('body').innerText()).includes(replacement));
  const reads=[];
  page.on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(['/auth/status','/auth/pending'].includes(path))reads.push(path);
  });
  await page.reload();
  for(const language of [lang,lang==='he'?'en':'he',lang]){
   if(await page.locator('html').getAttribute('lang')!==language){
    await Promise.all([page.waitForURL(u=>u.searchParams.get('lang')===language),page.locator('footer a[lang]').tap()]);
   }
   await page.locator('#email-form:not([hidden]) button:enabled,#account:not([hidden])').first().waitFor();
   assert.equal(await page.locator('#account').isVisible(),false,'reload and language changes must not restore the second session');
   assert.equal(await page.locator('#registration-email').textContent(),'');
   assert.equal(await page.locator('[name=email]').inputValue(),'');
   assert.equal(await page.locator('html').getAttribute('lang'),language);
   const current=new URL(page.url());
   assert.equal(new URL(current.searchParams.get('return_to'),origin).hash,'#program');
   assert.equal(current.searchParams.get('fresh'),'1');
   assert.ok(!page.url().includes('example'));
  }
  assert.deepEqual(reads,[]);
  assert.deepEqual(actions,['/auth/send','/auth/verify','/auth/send','/auth/verify','/auth/register']);
  // The replacement session is still active. Losing the send receipt
  // must not redirect this tab or force the user to request a second code.
  const lost='lost-'+lang+'@example.test';
  await page.locator('[name=email]').fill(lost);
  interrupted='/auth/send';
  const lostReply=page.waitForResponse(origin+interrupted);
  await page.locator('#email-form button').tap();
  assert.equal((await lostReply).status(),504);
  await retryAction.tap();
  await page.locator('#code-form:not([hidden]) button:enabled,#return-signin:visible').first().waitFor();
  assert.deepEqual(reads,['/auth/pending']);
  assert.ok(await page.locator('[name=code]').isVisible());
  assert.equal(await page.locator('[name=code]').inputValue(),'');
  assert.ok(await page.locator('#resend').isDisabled());
  assert.deepEqual(actions.slice(5),['/auth/send']);
  assert.ok(!(await page.locator('body').innerText()).includes(replacement));
  console.log('PASS lost send receipt restored code entry with another account still signed in',engine,lang,width);
  // The provider returns to a separate sign-in tab while another tab
  // owns the session and a third tab is waiting for its email code.
  await runtime.provider.enableSocial();
  const social=await recovery.newPage();
  social.setDefaultTimeout(10000);
  social.on('pageerror',e=>errors.push(e.message));
  const provider=lang==='he'?'google':'apple';
  await social.goto(url+'&fresh=1');
  const start=await social.evaluate(async body=>{
   const res=await fetch('/auth/oauth/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
   return res.json();
  },{provider,english:lang==='en',returnTo:'/#program'});
  assert.equal(new URL(start.url).searchParams.get('provider'),provider);
  const lookups=[];
  social.on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(['/auth/status','/auth/pending','/auth/logout'].includes(path))lookups.push(path);
  });
  await social.goto(origin+'/auth/oauth/callback?error=access_denied');
  await social.locator('#email-form:not([hidden]) button:enabled,#account:not([hidden]),#code-form:not([hidden])').first().waitFor();
  assert.ok(await social.locator('#account').isHidden(),'canceled sign-in exposed the active registration offer');
  assert.match(await social.locator('#message').innerText(),lang==='he'?/הכניסה בוטלה/:/Sign-in was canceled/);
  assert.ok(!(await social.locator('body').innerText()).includes(replacement));
  assert.equal(await social.locator('[name=email]').inputValue(),'');
  await social.reload();
  await social.locator('#email-form button:enabled').waitFor();
  await Promise.all([social.waitForURL(u=>u.searchParams.get('lang')!==lang),social.locator('footer a[lang]').tap()]);
  await social.locator('#email-form button:enabled').waitFor();
  assert.equal(new URL(new URL(social.url()).searchParams.get('return_to'),origin).hash,'#program');
  assert.deepEqual(lookups,[]);
  assert.deepEqual(actions.slice(5),['/auth/send']);
  await social.close();
  await page.reload();
  await page.locator('[name=code]').waitFor();
  console.log('PASS canceled synthetic OAuth stayed separate from session and pending email',provider,engine,lang,width);
  // The request can fail before reaching the Worker while another tab
  // is signed in. Checking the code must not adopt that session.
  const beforeCheck=reads.length;
  await page.locator('[name=code]').fill(await runtime.provider.codeFor(lost));
  unreached='/auth/verify';
  const unavailable=page.waitForResponse(origin+unreached);
  await page.locator('#code-form button').first().tap();
  assert.equal((await unavailable).status(),502);
  await retryAction.tap();
  await page.locator('#code-form:not([hidden]) button:enabled,#return-signin:visible,#account:visible').first().waitFor();
  assert.deepEqual(reads.slice(beforeCheck),['/auth/pending']);
  assert.ok(await page.locator('[name=code]').isVisible());
  assert.equal(await page.locator('[name=code]').inputValue(),'');
  assert.ok(await page.locator('#resend').isDisabled());
  assert.ok(!(await page.locator('body').innerText()).includes(replacement));
  assert.deepEqual(actions.slice(5),['/auth/send','/auth/verify']);
  console.log('PASS connection lost before verification restored only this tab’s code form',engine,lang,width);
  await other.bringToFront();
  await other.reload();
  await other.locator('#account-title').waitFor();
  assert.equal(await other.locator('#registration-email').textContent(),replacement);
  assert.equal((await runtime.db.prepare('SELECT COUNT(*) AS n FROM dc_identity_details WHERE email IN (?,?)').bind(email,replacement).first()).n,0);
  await other.bringToFront();
  const switched=other.waitForResponse(origin+'/auth/logout');
  await other.locator('#account-signout').tap();
  assert.equal((await switched).status(),200);
  await other.locator('#email-form button:enabled').waitFor();
  assert.equal(await other.locator('[name=email]').inputValue(),'');
  assert.equal(await other.evaluate(async()=> (await fetch('/auth/status',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status),401);
  console.log('PASS stale email switch refused, current email switch confirmed',engine,lang,width);
  // After switching accounts, returning from mail may reload the sign-in tab.
  const nextEmail='next-'+lang+'@example.test';
  const afterSwitch=[];
  other.on('request',req=>{
   const path=new URL(req.url()).pathname;
   if(['/auth/send','/auth/status','/auth/verify'].includes(path))afterSwitch.push(path);
  });
  await other.locator('[name=email]').fill(nextEmail);
  await other.locator('#email-form button').tap();
  await other.locator('[name=code]').waitFor();
  await other.locator('[name=code]').fill('123');
  await other.reload();
  for(const language of [lang,lang==='he'?'en':'he',lang]){
   if(await other.locator('html').getAttribute('lang')!==language){
    await Promise.all([other.waitForURL(u=>u.searchParams.get('lang')===language),other.locator('footer a[lang]').tap()]);
   }
   await other.locator('#email-form:not([hidden]) button:enabled,#code-form:not([hidden]) button:enabled').first().waitFor();
   assert.ok(await other.locator('#code-form').isVisible(),'new code entry lost after switching accounts');
   assert.equal(await other.locator('[name=code]').inputValue(),'');
   assert.ok(await other.locator('#resend').isDisabled());
   assert.equal(await other.locator('html').getAttribute('lang'),language);
   assert.ok(!other.url().includes('example'));
   assert.ok(await other.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  assert.deepEqual(afterSwitch,['/auth/send']);
  await other.locator('[name=code]').fill(await runtime.provider.codeFor(nextEmail));
  await other.locator('#code-form button').first().tap();
  await other.locator('#account-title').waitFor();
  assert.equal(await other.locator('#registration-email').textContent(),nextEmail);
  assert.deepEqual(afterSwitch,['/auth/send','/auth/verify']);
  assert.ok(!new URL(other.url()).searchParams.has('fresh'));
  console.log('PASS switched email code survived reload and language changes with one send',engine,lang,width);
  console.log('PASS stale registration returned to blank sign-in without changing the second session',engine,lang,width);
  await recovery.close();
  console.log('PASS email gateway errors recovered with one send and one verification',engine,lang,width);
  const context=await mobile();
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
  for(const page of [a,b]){
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(15000);
   await page.goto(url);
   await page.locator('#email-form button:enabled').waitFor();
  }
  const first='first-'+lang+'@example.test',second='second-'+lang+'@example.test';
  // The original tab can be evicted while the user is in the mail app.
  const original=await context.newPage();
  original.setDefaultTimeout(10000);
  original.on('pageerror',e=>errors.push(e.message));
  await original.goto(url);
  await original.locator('#email-form button:enabled').waitFor();
  await original.locator('[name=email]').fill(first);
  await original.locator('#email-form button').tap();
  await original.locator('[name=code]').waitFor();
  await a.reload();
  await a.locator('[name=code]').waitFor();
  await b.locator('[name=email]').fill(second);
  await b.locator('#email-form button').tap();
  await b.locator('[name=code]').waitFor();
  await original.bringToFront();
  await original.reload();
  await original.locator('#email-form:not([hidden]) button:enabled,#code-form:not([hidden]) button:enabled').first().waitFor();
  assert.ok(await original.locator('#code-form').isHidden(),'reloaded tab adopted the second email challenge');
  assert.equal(await original.locator('[name=email]').inputValue(),'');
  assert.ok(!(await original.locator('body').innerText()).includes(second));
  await Promise.all([
   original.waitForURL(u=>u.searchParams.get('lang')===(lang==='he'?'en':'he')),
   original.locator('footer a[lang]').tap()
  ]);
  await original.locator('#email-form button:enabled').waitFor();
  assert.equal(await original.locator('#code-form').isVisible(),false);
  assert.deepEqual(writes,['/auth/send','/auth/send']);
  console.log('PASS original sign-in stayed separate on reload and language switch',engine,lang,width);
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
  // The stale code tab must not follow the newly linked session into the app.
  await a.bringToFront();
  await a.reload();
  await a.locator('#email-form button:enabled').waitFor();
  assert.equal(new URL(a.url()).pathname,'/auth/signin');
  assert.equal(await a.locator('[name=email]').inputValue(),'');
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
