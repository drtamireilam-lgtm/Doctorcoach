// Real local Chromium/WebKit over ephemeral HTTPS; synthetic sessions and role RPC
// fixtures only. The actual ingress receives browser-generated Fetch Metadata
// and secure HttpOnly cookies. Only the exact loopback Origin is translated
// to the pinned LAB origin in the local harness; no live network/LAB access.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash,X509Certificate} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:https';
import {chromium,webkit,expect} from '@playwright/test';
import {stepsReviewIngress,stepsReviewOrigin} from '../standalone/steps-review-ingress.ts';

const dir=mkdtempSync(join(tmpdir(),'dc-steps-review-browser-'));
const pSid='12345678-1234-1234-1234-123456789abc'.repeat(2);
const oSid='abcdefab-abcd-abcd-abcd-abcdefabcdef'.repeat(2);
const code='dcstepreview_'+'a'.repeat(64),fingerprint='b'.repeat(64);
const handoff=['DCSTEPS-PIN-1','c'.repeat(43),'d'.repeat(43),'e'.repeat(64)].join('\n');
const calls=[],browserHeaders=[];
let invitationLifetime=90000,failCancel=false,failApprove=false,delayOpen=false,releaseOpen;
const shared={enabled:true,uiEnabled:true,isolatedLab:true,origin:stepsReviewOrigin,limit:async()=>{}};
const participant=stepsReviewIngress({...shared,role:'participant',binding:{
 async open(sid,platform,confirmed){
  assert.equal(sid,pSid);calls.push(['open',sid,platform,confirmed]);
  if(delayOpen)await new Promise(resolve=>{releaseOpen=resolve;});
  return {ok:true,receipt:{code,expiresAt:Date.now()+invitationLifetime}};
 },
 async cancel(sid,c){assert.equal(sid,pSid);calls.push(['cancel',sid,c]);return failCancel?{ok:false,status:503}:{ok:true,receipt:{cancelled:true}};}
}});
const operator=stepsReviewIngress({...shared,role:'operator',binding:{
 async approve(sid,c,observation){assert.equal(sid,oSid);calls.push(['approve',sid,c,observation]);return failApprove?{ok:false,status:503}:{ok:true,receipt:{approved:true,expiresAt:Date.now()+60000,version:2}};}
}});
let server,untrustedServer,browser,local;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fixtureTLS(name){
 const keyPath=join(dir,name+'-key.pem'),certPath=join(dir,name+'-cert.pem');
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',keyPath,'-out',certPath],{stdio:'ignore'});
 return {key:readFileSync(keyPath),cert:readFileSync(certPath)};
}
function spki(cert){return createHash('sha256').update(new X509Certificate(cert).publicKey.export({type:'spki',format:'der'})).digest('base64');}
try{
 const tls=fixtureTLS('review');
 server=createServer(tls,async(req,res)=>{
  try{
   // No general proxy or forwarding. Test SW has no fetch handler.
   if(req.url==='/sw-fixture.js'){res.writeHead(200,{'content-type':'text/javascript','cache-control':'no-store'});return res.end("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));");}
   if(req.url==='/fixture'){res.writeHead(200,{'content-type':'text/html','cache-control':'no-store'});return res.end('<!doctype html><title>Synthetic SW fixture</title>');}
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const headers=new Headers();for(const [name,value] of Object.entries(req.headers))if(value!==undefined)headers.set(name,Array.isArray(value)?value.join(', '):value);
   if(req.method==='POST'){
    browserHeaders.push({origin:headers.get('origin'),site:headers.get('sec-fetch-site'),mode:headers.get('sec-fetch-mode'),dest:headers.get('sec-fetch-dest'),intent:headers.get('x-dc-steps-review')});
    if(headers.get('origin')===local)headers.set('origin',stepsReviewOrigin);
   }
   const request=new Request(stepsReviewOrigin+req.url,{method:req.method,headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})});
   const handle=req.url.startsWith('/steps-review/operator/')||req.url.startsWith('/api/steps-review/operator/')?operator:participant;
   const result=await handle(request);res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));
  }catch{if(!res.headersSent)res.writeHead(500);res.end();}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 local='https://127.0.0.1:'+server.address().port;
 const engine=process.env.DC_STEPS_REVIEW_ENGINE==='webkit'?'webkit':'chromium';
 // Chromium's context-level ignoreHTTPSErrors does not cover the separate
 // Service Worker script fetch. Allow only this disposable fixture's public
 // key in Playwright's temporary browser profile, never all TLS errors.
 browser=await (engine==='webkit'?webkit.launch({headless:true}):chromium.launch({headless:true,executablePath:process.env.CARDIO_CHROMIUM_PATH||process.env.DC_CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox','--disable-background-networking','--no-proxy-server','--ignore-certificate-errors-spki-list='+spki(tls.cert)]}));
 if(engine==='chromium'){
  // A second local TLS server uses the same SAN but a different disposable
  // key. It must still fail certificate verification; no global bypass.
  const otherTLS=fixtureTLS('untrusted');assert.notEqual(spki(otherTLS.cert),spki(tls.cert));
  let untrustedRequests=0;
  untrustedServer=createServer(otherTLS,(_req,res)=>{untrustedRequests++;res.end('unexpected');});
  await new Promise(resolve=>untrustedServer.listen(0,'127.0.0.1',resolve));
  const probe=await browser.newContext({ignoreHTTPSErrors:false});
  try{
   const page=await probe.newPage();
   await assert.rejects(page.goto('https://127.0.0.1:'+untrustedServer.address().port+'/'),/net::ERR_CERT_/);
   assert.equal(untrustedRequests,0);
   console.log('Synthetic TLS Chromium negative control: different ephemeral key rejected.');
  }finally{await probe.close();}
 }
 async function context(sid,width=390){
  const ctx=await browser.newContext({ignoreHTTPSErrors:engine==='webkit',viewport:{width,height:800}});
  await ctx.route('**/*',route=>route.request().url().startsWith(local+'/')?route.continue():route.abort());
  if(sid)await ctx.addCookies([{name:'__Host-dc_session',value:sid,url:local+'/',httpOnly:true,secure:true,sameSite:'Strict'}]);
  return ctx;
 }
 async function load(page,path,dir){
  const response=await page.goto(local+path);assert.equal(response.status(),200);
  assert.equal(await page.evaluate(()=>window.isSecureContext),true);
  await expect(page.locator('html')).toHaveAttribute('dir',dir);
  await expect(page.locator('#confirm')).toBeEnabled();
  await expect(page.locator('#submit')).toBeDisabled();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.evaluate(()=>document.cookie),'');
 }
 const pc=await context(pSid),p=await pc.newPage();const errors=[];p.on('pageerror',()=>errors.push('participant script error'));
 await load(p,'/steps-review/participant/he','rtl');
 assert.equal(calls.length,0);
 // A restored/programmatically checked checkbox is not explicit user intent.
 await p.locator('#confirm').evaluate(el=>{el.checked=true;el.dispatchEvent(new Event('change'));});
 await expect(p.locator('#submit')).toBeDisabled();await p.locator('#confirm').evaluate(el=>{el.checked=false;});
 await p.locator('#platform').selectOption('health_connect');await p.locator('#confirm').check();
 await p.locator('#submit').click();await expect(p.locator('#issued-code')).toHaveValue(code);
 await expect(p.locator('#invitation')).toBeVisible();await expect(p.locator('#submit')).toBeDisabled();
 assert.deepEqual(calls[0],['open',pSid,'health_connect',true]);
 failCancel=true;await p.locator('#cancel').click();await expect(p.locator('#status')).toContainText('לא אושרה בוודאות');
 await expect(p.locator('#issued-code')).toHaveValue(code);await expect(p.locator('#cancel')).toBeEnabled();
 failCancel=false;await p.locator('#cancel').click();await expect(p.locator('#status')).toContainText('ביטול ההזמנה אושר');
 await expect(p.locator('#invitation')).toBeHidden();await expect(p.locator('#issued-code')).toHaveValue('');
 invitationLifetime=1800;await p.locator('#confirm').check();await p.locator('#submit').click();
 await expect(p.locator('#issued-code')).toHaveValue(code);
 await expect(p.locator('#invitation')).toBeHidden({timeout:6000});await expect(p.locator('#issued-code')).toHaveValue('');
 await expect(p.locator('#status')).toContainText('תוקף ההזמנה הסתיים');
 invitationLifetime=90000;delayOpen=true;
 await p.locator('#confirm').check();await p.locator('#submit').click();await expect.poll(()=>!!releaseOpen).toBe(true);
 // A pagehide invalidates the pending request and scrubs credentials; late
 // completion cannot restore any UI authority. Synthetic remote work may finish.
 await p.goto(local+'/fixture');releaseOpen();delayOpen=false;
 await load(p,'/steps-review/participant/en','ltr');await expect(p.locator('#issued-code')).toHaveValue('');
 const oc=await context(oSid,1000),o=await oc.newPage();o.on('pageerror',()=>errors.push('operator script error'));
 await load(o,'/steps-review/operator/en','ltr');assert.equal(await o.locator('#issued-code').count(),0);
 await o.locator('#confirm').check();await o.locator('#submit').click();
 await expect(o.locator('#status')).toContainText('Check the platform');assert.equal(calls.filter(c=>c[0]==='approve').length,0);
 async function fill(){
  await o.locator('#platform').selectOption('healthkit');await o.locator('#code').fill(code);await o.locator('#handoff').fill(handoff);
  await o.locator('#fingerprint').fill(fingerprint);await o.locator('#confirm').check();
 }
 failApprove=true;await fill();await o.locator('#submit').click();
 await expect(o.locator('#status')).toContainText('Request not confirmed');await expect(o.locator('#code')).toHaveValue('');
 await expect(o.locator('#handoff')).toHaveValue('');await expect(o.locator('#fingerprint')).toHaveValue('');await expect(o.locator('#submit')).toBeDisabled();
 failApprove=false;await fill();await o.locator('#submit').click();await expect(o.locator('#status')).toContainText('not activation');
 assert.deepEqual(calls.at(-1),['approve',oSid,code,{platform:'healthkit',handoff,observedFingerprint:fingerprint,confirmedLive:true}]);
 await expect(o.locator('#code')).toHaveValue('');await expect(o.locator('#submit')).toBeDisabled();
 assert.deepEqual(await o.evaluate(async()=>({local:localStorage.length,session:sessionStorage.length,caches:(await caches.keys()).length})),{local:0,session:0,caches:0});
 // Real registered SW blocks actions even though this fixture has no fetch interception.
 await o.goto(local+'/fixture');await o.evaluate(async()=>{await navigator.serviceWorker.register('/sw-fixture.js');await navigator.serviceWorker.ready;});
 const beforeBlocked=calls.length;
 await o.goto(local+'/steps-review/operator/he');await expect(o.locator('#status')).toContainText('פרופיל דפדפן נקי');
 await expect(o.locator('#confirm')).toBeDisabled();await expect(o.locator('#submit')).toBeDisabled();await wait(100);
 assert.equal(calls.length,beforeBlocked);
 const nc=await context(null),n=await nc.newPage();assert.equal((await n.goto(local+'/steps-review/participant/en')).status(),401);
 assert.equal(browserHeaders.length,calls.length);
 for(const h of browserHeaders)assert.deepEqual(h,{origin:local,site:'same-origin',mode:'cors',dest:'empty',intent:'1'});
 assert.deepEqual(errors,[]);
 console.log('Synthetic TLS '+engine+' review: participant RTL / EN, independent operator LTR, explicit confirmation, rejected/confirmed cancellation and approval, expiry, navigation race, secure cookie/real browser metadata, storage-free fields, SW fail-closed and missing-cookie denial passed ('+calls.length+' POSTs).');
}finally{
 releaseOpen?.();await browser?.close();for(const fixture of [untrustedServer,server])if(fixture){fixture.closeAllConnections();await new Promise(resolve=>fixture.close(resolve));}
 rmSync(dir,{recursive:true,force:true});
}
