// Built local Worker over loopback HTTPS. Both trainees start at the same intake version.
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
   for(const user of [a,b]){
    await user.login();
    const answers={name:'Synthetic '+user.id,care_path:'independent',current_injury:'no',red_flags:['none']};
    await r.db.prepare('UPDATE user_intakes SET answers_json=? WHERE user_id=?').bind(JSON.stringify(answers),user.id).run();
   }
   const snapshot=async user=>{
    const data=await user.json('/api/onboarding');
    const {profile,connections}=await user.json('/api/care');
    return {intake:data.intake,consents:data.consents,reviews:data.reviews,profile,connections};
   };
   const first=await snapshot(a),second=await snapshot(b);
   assert.equal(first.intake.version,second.intake.version);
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
   const name=page.locator('[data-intake-field=name] input');
   const submit=async()=>{
    const [res]=await Promise.all([page.waitForResponse(res=>res.request().method()==='POST'&&new URL(res.url()).pathname==='/api/onboarding'),page.locator('.onboard-actions .primary').click()]);
    return res;
   };
   await switchTo(a);
   await page.goto(origin+'/?lang='+lang+'#onboarding?step=safety');
   assert.equal(await name.inputValue(),first.intake.answers.name);
   await name.fill('Synthetic private draft A');
   await switchTo(b);
   const stale=await submit();
   assert.deepEqual(await snapshot(b),second,'A must not overwrite the other intake, consents or profile');
   assert.deepEqual(await snapshot(a),first);
   assert.equal(stale.status(),403);
   await page.locator('[data-intake-account-changed]').waitFor();
   assert.equal(await name.count(),0);
   for(const expectedOwnerId of [a.id,undefined]){
    for(const action of [{action:'consent',id:'media',accepted:false},{action:'tour'}]){
     assert.equal((await b.request('/api/onboarding',{...action,expectedOwnerId})).status,403);
    }
    const profile={...second.profile,name:'Synthetic stale A',medical:{painAreas:'',injuryHistory:'',medicalHistory:''}};
    assert.equal((await b.request('/api/care',{action:'profile',...profile,expectedOwnerId})).status,403);
   }
   assert.deepEqual(await snapshot(b),second);
   await page.reload();
   assert.equal(await name.inputValue(),second.intake.answers.name);
   await name.fill('Synthetic new B');
   const saved=await submit();
   assert.equal(saved.status(),200);
   await page.locator('[data-onboarding-step=background]').waitFor();
   const updated=await snapshot(b);
   assert.equal(updated.intake.version,second.intake.version+1);
   assert.equal(updated.intake.answers.name,'Synthetic new B');
   assert.equal(updated.profile.name,'Synthetic new B');
   assert.deepEqual(await snapshot(a),first);
   const consent=await b.json('/api/onboarding',{action:'consent',id:'media',accepted:false,expectedOwnerId:b.id});
   assert.equal(consent.consents.media,false);
   await b.json('/api/onboarding',{action:'tour',expectedOwnerId:b.id});
   const profile=await b.json('/api/care',{action:'profile',...updated.profile,name:'Updated B',expectedOwnerId:b.id});
   assert.equal(profile.profile.name,'Updated B');
   assert.deepEqual(await snapshot(a),first);
   assert.deepEqual(errors,[]);
   console.log('PASS',engine,lang,'same-version switch rejected, reload and own save verified');
  }finally{await context?.close();await transport?.close();await r.close();}
 }
}finally{await browser?.close();}
