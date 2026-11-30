// Actual onboarding React component; synthetic accounts and disposable SQLite only.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from '@playwright/test';
import {platform,client} from '../tests/platform-db.mjs';
import {onboardingStore} from '../lib/onboarding-store.ts';
import {consents,CONSENT_REVISION} from '../lib/intake.ts';
import {defaultAppearance} from '../lib/appearance.ts';
import {appearanceWithMode} from '../lib/advanced-theme.ts';
const theme=process.env.DC_UI3_THEME??'light';
const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});
const fixture=await mkdtemp(join(runtime,'onboarding-browser-'));
let server,browser;const cleanup=[];
try {
 const f=platform({after:fn=>cleanup.push(fn)}),store=onboardingStore(f.db);
 const choices=Object.fromEntries(consents.map(c=>[c.id,c.required]));
 const draft={name:'Synthetic onboarding user',care_path:'patient',current_injury:'no',red_flags:['none']};
 let data=await store.save(client,{answers:draft,version:0,consents:choices,consentRevision:CONSENT_REVISION,teamEmails:[],teamGrants:[],complete:false});
 const imports=[...(await readFile('app/layout.tsx','utf8')).matchAll(/import '\.\/(.+\.css)';/g)].map(m=>`import '../../app/${m[1]}';`).join('\n');
 await writeFile(join(fixture,'index.html'),'<html lang="he" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body><div id="root"></div><script type="module" src="/main.tsx"></script></body></html>');
 await writeFile(join(fixture,'main.tsx'),`import React,{useEffect,useState} from 'react';import {createRoot} from 'react-dom/client';import {ThemeProvider} from '../../components/theme-provider';import {LanguageProvider} from '../../components/language-provider';import {OnboardingFlow} from '../../components/onboarding-workspace';import {NavigationTour} from '../../components/navigation-tour';${imports}\nfunction GuideFixture(){const [result,setResult]=useState('open');const query=new URLSearchParams(location.search);return <main><output data-tour-result={result}>{result}</output>{result==='open'&&<NavigationTour simpleTrainee={true} activeWorkout={false} preference={query.get('tour')} go={s=>{if(query.has('reject'))return false;location.hash=s;return true;}} done={completed=>setResult(completed?'completed':'closed')}/>}</main>;}\nfunction Fixture(){const [data,setData]=useState(undefined);const anonymous=new URLSearchParams(location.search).has('anon');useEffect(()=>{fetch('/api/onboarding').then(r=>r.json()).then(setData)},[]);return data===undefined?null:<main style={{padding:16,margin:'auto',maxWidth:900}}><OnboardingFlow data={anonymous?null:data} anonymous={anonymous} active={true} onSaved={setData} onClose={()=>{}} onTour={()=>{}} go={s=>{location.hash=s}}/></main>;}
createRoot(document.getElementById('root')).render(<ThemeProvider><LanguageProvider>{new URLSearchParams(location.search).has('tour')?<GuideFixture/>:<Fixture/>}</LanguageProvider></ThemeProvider>);`);
 server=await createServer({configFile:false,root:fixture,publicDir:resolve('public'),plugins:[react()],resolve:{alias:{'@':resolve('.')}},server:{host:'127.0.0.1',port:37868,strictPort:true,fs:{allow:[resolve('.')]}}});await server.listen();
 browser=await chromium.launch({executablePath:process.env.DC_CHROMIUM||undefined,headless:true,args:['--no-sandbox']});
 const checks=[];
 for(const lang of ['he','en'])for(const width of [320,390,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!=='http://127.0.0.1:37868')return route.abort();if(url.pathname==='/api/preferences/appearance')return route.fulfill({json:{ownerId:'synthetic-onboarding',version:1,appearance:appearanceWithMode(defaultAppearance,theme)}});if(url.pathname==='/api/onboarding'){if(req.method()==='POST'){data=await store.save(client,req.postDataJSON());}return route.fulfill({json:data});}return route.continue();});
  await page.goto(`http://127.0.0.1:37868/?lang=${lang}&anon=1#onboarding`);
  await page.locator('.onboarding-preview-card').first().waitFor();await page.waitForFunction(mode=>document.documentElement.classList.contains(mode),theme);assert.equal(await page.locator('.onboarding-preview-card').count(),2);if(width>=1024)assert.ok((await page.locator('.onboarding-preview-card').first().boundingBox()).y<900,'Route cards should appear in the first desktop viewport');
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.onboarding-preview-card img,.onboarding-visual img')).every(i=>i.complete&&i.naturalWidth>0));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.goto(`http://127.0.0.1:37868/?lang=${lang}#onboarding`);await page.waitForFunction(()=>location.hash==='#onboarding?step=background');
  await page.locator('.onboard-actions .secondary').click();await page.waitForFunction(()=>location.hash==='#onboarding?step=safety');
  await page.locator('.onboarding-path input[value=independent]').check();await page.waitForFunction(()=>Array.from(document.querySelectorAll('.onboarding-path img,.onboarding-visual img')).every(i=>i.complete&&i.naturalWidth>0));assert.equal(await page.locator('.onboarding-path[data-selected=true] input').inputValue(),'independent');assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(await page.locator('.onboarding-path[data-selected=true] strong').textContent(),lang==='en'?'I am not a patient':'אני לא מטופל/ת');assert.equal(await page.locator('html').getAttribute('dir'),lang==='en'?'ltr':'rtl');
  await page.locator('.onboard-actions .primary').click();await page.waitForFunction(()=>location.hash==='#onboarding?step=background');assert.equal(data.intake.answers.care_path,'independent');await page.reload();await page.waitForFunction(()=>location.hash==='#onboarding?step=background');await page.locator('.onboard-actions .secondary').click();await page.locator('.onboarding-path[data-selected=true]').waitFor();assert.equal(await page.locator('.onboarding-path[data-selected=true] input').inputValue(),'independent');
  for(const [profile,routes] of Object.entries({patient:['home','care','contact','library'],independent:['home','plan','library','history'],review:['messages','care','library','home'],unsure:['home','library','learn','contact']})){
   await page.goto(`http://127.0.0.1:37868/?lang=${lang}&tour=${profile}`);
   const guide=page.locator('.navigation-tour');await guide.waitFor();
   for(const [index,section] of routes.entries()){
    await page.waitForFunction(s=>location.hash==='#'+s,section);
    await page.waitForFunction(()=>{const img=document.querySelector('.personal-tour-cover');return img?.complete&&img.naturalWidth>0});
    assert.equal(await guide.locator('progress').getAttribute('value'),String(index+1));
    const box=await guide.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=width+1,'Guide fits viewport');
    if(index===0)assert.equal(await guide.locator('h2').textContent(),profile==='review'?(lang==='en'?'Team messages':'הודעות לצוות'):(lang==='en'?'Your home':'הבית שלך'));
    if(index===1){await guide.getByRole('button',{name:lang==='en'?'Back':'הקודם',exact:true}).click();await page.waitForFunction(s=>location.hash==='#'+s,routes[0]);await guide.locator('.primary').click();await page.waitForFunction(s=>location.hash==='#'+s,section);}
    await guide.locator('.primary').click();
   }
   await page.locator('[data-tour-result=completed]').waitFor();
  }
  await page.goto(`http://127.0.0.1:37868/?lang=${lang}&tour=patient`);await page.locator('.navigation-tour').waitFor();await page.keyboard.press('Escape');await page.locator('[data-tour-result=closed]').waitFor();
  await page.goto(`http://127.0.0.1:37868/?lang=${lang}&tour=independent&reject=1`);await page.locator('[data-tour-result=closed]').waitFor();
  assert.deepEqual(errors,[]);checks.push({lang,width,theme,images:true,resume:true,persisted:true,personalTour:true});await page.close();
 }
 console.log(JSON.stringify(checks));
}finally{await browser?.close();await server?.close();for(const fn of cleanup)fn();await rm(fixture,{recursive:true,force:true});}
