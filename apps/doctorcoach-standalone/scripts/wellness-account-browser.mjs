// Bundle the real workspace. All requests stay in Playwright and use fictional accounts.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {chromium,webkit} from '@playwright/test';

const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('wrangler/package.json'))('esbuild');
const {outputFiles}=await build({entryPoints:['tests/fixtures/wellness-account-browser.tsx'],outfile:'fixture.js',
 bundle:true,write:false,conditions:['style'],platform:'browser',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const origin='https://synthetic.example.test';
for(const engine of (process.env.DC_ENGINES??'chromium,webkit').split(',')){
 const browser=await ({chromium,webkit})[engine].launch({executablePath:process.env['DC_'+engine.toUpperCase()]||undefined});
 try{
  for(const lang of ['he','en'])for(const width of [320,390,430,768,1440]){
   const page=await browser.newPage({viewport:{width,height:900},isMobile:true,hasTouch:true});
   const errors=[],writes=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.setDefaultTimeout(5000);
   let ownerId='synthetic-A',status=503;
   let staff=false,revoked=false,qualified=true,release;
   const pendingSave=new Promise(resolve=>{release=resolve;});
   await page.route('**/*',async r=>{
    const url=new URL(r.request().url());
    if(url.origin!==origin)return r.abort();
    if(url.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>'});
    const asset=outputFiles.find(f=>f.path.endsWith(url.pathname));
    if(asset)return r.fulfill({contentType:url.pathname.endsWith('.js')?'application/javascript':'text/css',body:asset.text});
    if(url.pathname!=='/api/wellness')return r.abort();
    if(staff){
     const file={viewerId:'synthetic-dietitian',self:false,canNutrition:true,canPlan:qualified,canFollowup:qualified,canDocumentVisit:qualified,today:'2026-12-01',records:[]};
     if(r.request().method()==='POST'){
      writes.push(r.request().postDataJSON());
      await pendingSave;
     }else if(revoked)return r.fulfill({status:403,body:''});
     return r.fulfill({json:file});
    }
    if(!ownerId)return r.fulfill({status:401,json:{error:'Sign in'}});
    const bundle={viewerId:ownerId,ownerId,self:true,today:'2026-12-01',records:[]};
    if(r.request().method()==='POST'){
     writes.push(r.request().postDataJSON());
     return r.fulfill({status,json:status===200?bundle:{error:'Synthetic failure'}});
    }
    return r.fulfill({json:bundle});
   });
   const open=(pre=false)=>page.goto(origin+'/?lang='+lang+(pre?'&pre=1':''));
   const form=page.locator('form.care-form:visible').first(),fields=form.locator('input[type=number]');
   const submit=form.locator('button[type=submit]');
   const blocked=page.locator('[data-wellness-account-changed]');
   const fill=async()=>{for(const [i,v] of ['7.5','6','3'].entries())await fields.nth(i).fill(v);};
   const refresh=page.locator('.wellness-workspace .workspace-actions .icon-only');
   ownerId='';await page.goto(origin+'/?lang='+lang+'&nutrition=1');
   await page.locator('.nutrition-scope').waitFor();
   await page.locator('.care-gate a.primary').waitFor();
   assert.equal(await blocked.count(),0);
   ownerId='synthetic-A';await open();await fill();
   await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/wellness')),refresh.click()]);
   assert.equal(await fields.first().inputValue(),'7.5');
   ownerId='synthetic-B';
   await refresh.click();
   await blocked.waitFor();
   assert.equal(await form.count(),0);
   assert.equal(writes.length,0);
   assert.equal(/[א-ת]/.test(await blocked.innerText()),lang==='he');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await blocked.getByRole('button').click();
   await fields.first().waitFor();
   assert.equal(await fields.first().inputValue(),'');
   await fill();await submit.click();
   await form.getByRole('alert').waitFor();
   assert.equal(await fields.first().inputValue(),'7.5');
   status=401;
   await submit.click();await blocked.waitFor();
   assert.equal(await form.count(),0);
   assert.equal(writes.length,2);
   assert.equal(writes[0].expectedViewerId,'synthetic-B');
   assert.deepEqual(writes[1],writes[0]);
   // A delayed readiness read under a different login must never populate the start dialog.
   await open(true);await blocked.waitFor();
   ownerId='synthetic-A';await open(true);
   await page.locator('button.secondary').first().click();await fill();
   status=200;ownerId='synthetic-B';await submit.click();await blocked.waitFor();
   assert.equal(writes.length,3);
   assert.equal(writes[2].expectedViewerId,'synthetic-A');
   assert.equal(await form.count(),0);
   // The server accepted a save before revocation, but the reply arrives
   // after a newer read has been denied. No stale panel may reappear.
   staff=true;
   await page.goto(origin+'/?staff=1&lang='+lang);
   const visit=page.locator('[data-nutrition-followup] form');
   const sibling=page.locator('[data-private-sibling]');
   await sibling.waitFor();
   await visit.locator('textarea').nth(0).fill('Synthetic visit summary');
   await visit.locator('textarea').nth(1).fill('Synthetic discussion');
   const isSave=req=>req.method()==='POST'&&req.url().endsWith('/api/wellness');
   await Promise.all([page.waitForRequest(isSave),visit.locator('button[type=submit]').click()]);
   revoked=true;
   await refresh.click();
   const denied=page.locator('[data-staff-access-denied]');
   await denied.waitFor();
   assert.equal(await sibling.count(),0);
   const late=page.waitForResponse(res=>isSave(res.request()));
   release();
   await (await late).finished();
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
   assert.equal(await denied.count(),1);
   assert.equal(await sibling.count(),0);
   assert.equal(await visit.count(),0);
   assert.equal(writes.length,4);
   assert.equal(writes[3].clientId,'synthetic-patient');
   assert.equal(writes[3].expectedViewerId,'synthetic-dietitian');
   revoked=false;
   for(const action of ['refresh','save']){
    qualified=true;
    await page.goto(origin+'/?staff=1&lang='+lang);
    await visit.locator('textarea').first().fill('Synthetic credential test');
    await visit.locator('textarea').nth(1).fill('Synthetic discussion');
    // Simulate a 200 response with narrower access, including a write that
    // succeeded before the credential was withdrawn during response assembly.
    const count=writes.length;
    qualified=false;
    if(action==='refresh')await refresh.click();
    else await visit.locator('button[type=submit]').click();
    await denied.waitFor();
    assert.equal(await sibling.count(),0);
    assert.equal(await visit.count(),0);
    assert.equal(writes.length,count+(action==='save'?1:0));
   }
   for(const change of ['grant','role','roster','both']){
    await page.goto(origin+'/?refresh='+change+'&lang='+lang);
    const draft=page.locator('[data-private-draft]');
    await draft.fill('Synthetic clinical draft');
    await page.locator('[data-change-'+change+']').click();
    await denied.waitFor();
    assert.equal(await draft.count(),0);
    assert.equal(await sibling.count(),0);
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   assert.deepEqual(errors,[]);
   console.log('PASS',engine,lang,width);
   await page.close();
  }
 }finally{await browser.close();}
}
