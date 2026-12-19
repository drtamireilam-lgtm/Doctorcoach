// Synthetic local sharing codes only. No delivery service or external accounts.
import {inviteHash} from '../lib/care.ts';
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
   const coach=r.identities.coach,code='SYNTHETIC-SHARING-ONLY';
   const hash=await inviteHash(code),staff=[{email:coach.email,name:'Synthetic coach',role:'coach'}];
   const now=Date.now();
   await r.db.prepare('INSERT INTO care_invites(hash,staff_json,created_by,expires_at,created_at) VALUES(?,?,?,?,?)')
    .bind(hash,JSON.stringify(staff),coach.id,new Date(now+3600000).toISOString(),new Date(now).toISOString()).run();
   const consumed=async()=> (await r.db.prepare('SELECT consumed_by FROM care_invites WHERE hash=?').bind(hash).first()).consumed_by;
   const links=async()=> (await r.db.prepare('SELECT client_id,active,medical_access,nutrition_access FROM care_connections WHERE staff_email=?').bind(coach.email).all()).results;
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
   const open=()=>page.locator('[data-file-section=connections]').click();
   const panel=page.locator('.care-workspace .care-form').filter({has:page.locator('input[dir=ltr]')}).last();
   const preview=page.locator('.care-invite-preview');
   const blocked=page.locator('[data-care-account-changed]');
   const send=async button=>{
    const [res]=await Promise.all([page.waitForResponse(res=>res.request().method()==='POST'&&new URL(res.url()).pathname==='/api/care'),button.click()]);
    return res;
   };
   const prepare=async()=>{
    await open();
    await panel.locator('input[dir=ltr]').fill(code);
    assert.equal((await send(panel.locator('button.secondary'))).status(),200);
    await preview.getByText(staff[0].name,{exact:true}).waitFor();
    await preview.getByRole('checkbox').click();
   };
   const accept=preview.locator('button.primary');
   await switchTo(a);
   await page.goto(origin+'/?lang='+lang+'#care');
   await prepare();
   await switchTo(b);
   const stale=await send(accept);
   assert.deepEqual(await links(),[],'Consent from A must not connect B');
   assert.equal(await consumed(),null);
   assert.equal(stale.status(),403);
   await blocked.waitFor();
   assert.equal(await preview.count(),0);
   const payload=stale.request().postDataJSON();
   for(const expectedOwnerId of [undefined,a.id]){
    assert.equal((await b.request('/api/care',{action:'previewInvite',code,expectedOwnerId})).status,403);
    assert.equal((await b.request('/api/care',{...payload,expectedOwnerId})).status,403);
   }
   assert.equal((await a.request('/api/care',{...payload,expectedStaff:undefined})).status,403);
   assert.equal(await consumed(),null);
   await switchTo(a);
   await page.reload();
   await prepare();
   assert.equal((await send(accept)).status(),200);
   assert.equal(await consumed(),a.id);
   const expected=[{client_id:a.id,active:1,medical_access:0,nutrition_access:0}];
   assert.deepEqual(await links(),expected);
   const unlink=page.locator('.care-person').filter({hasText:staff[0].name}).locator('button');
   const confirm=page.locator('.dc-dialog button.primary');
   await unlink.click();
   await switchTo(b);
   assert.equal((await send(confirm)).status(),403);
   await blocked.waitFor();
   assert.deepEqual(await links(),expected);
   await switchTo(a);
   await page.reload();
   await open();
   await unlink.click();
   assert.equal((await send(confirm)).status(),200);
   await a.json('/api/care',payload);
   assert.deepEqual(await links(),[{...expected[0],active:0}]);
   assert.deepEqual(errors,[]);
   console.log('PASS',engine,lang,'sharing restricted to original trainee, revoked link stays inactive');
  }finally{await context?.close();await transport?.close();await r.close();}
 }
}finally{await browser?.close();}
