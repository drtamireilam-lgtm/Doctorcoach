// Synthetic local component acceptance; no real account, user photo or network upload.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,realpath,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from 'vite';
import {fixtureSocket,listenFixture} from './training-fixture-server.mjs';
import react from '@vitejs/plugin-react';
import {chromium} from '@playwright/test';
import {monthWindows,monthMetrics,monthlyComparison} from '../lib/monthly-progress.ts';
const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});
const fixture=await mkdtemp(join(runtime,'smart-progress-')),evidence=join(runtime,'smart-progress-evidence');await mkdir(evidence,{recursive:true});
const css=[...(await readFile('app/layout.tsx','utf8')).matchAll(/import '\.\/(.+\.css)';/g)].map(m=>`import '../../app/${m[1]}';`).join('');
await writeFile(join(fixture,'index.html'),'<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
await writeFile(join(fixture,'main.tsx'),`import React from 'react';import{createRoot}from'react-dom/client';import{LanguageProvider}from'../../components/language-provider';import{MonthlyProgressSummary}from'../../components/monthly-progress-summary';import{ProgressPhotoComparison}from'../../components/progress-photo-comparison';import{ProgressComparisonChart}from'../../components/progress-comparison-chart';import{BodyMeasurementChart}from'../../components/body-measurement-chart';${css}const cards=['bench','deadlift','squat'].map((key,i)=>({key,exerciseId:key,points:[1,3,6].map((d,j)=>({id:key+j,day:'2026-11-0'+d,weight:50+i*40+j*5,estimate:60+i*40+j*5,rpe:7+j*.5,rpeReports:1,rpeSum:7+j*.5,performedSets:1}))}));const rows=[1,2,3,6].map((d,i)=>({id:String(i),kind:'daily',day:'2026-11-0'+d,updatedAt:'2026-11-0'+d,data:{weight:[80,81,82,83][i]}}));function ChartFixture(){const en=new URLSearchParams(location.search).get('lang')==='en';return <><ProgressComparisonChart cards={cards} initialKey="bench" start="2026-11-01" end="2026-11-07" label={c=>c.key} detail={()=>''} english={en}/><BodyMeasurementChart rows={rows}/></>}createRoot(document.getElementById('root')).render(<LanguageProvider><main style={{maxWidth:1000,margin:'auto',padding:12}}><MonthlyProgressSummary ownerId="synthetic"/><ProgressPhotoComparison/><ChartFixture/></main></LanguageProvider>);`);
const server=await createServer({configFile:false,root:fixture,cacheDir:join(fixture,'cache'),plugins:[react()],resolve:{alias:{'@':resolve('.')}},server:{watch:null,...fixtureSocket(37891),fs:{allow:[resolve('.'),await realpath('node_modules')]}}});
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/t6sAAAAASUVORK5CYII=','base64');
const results=[],errors=[],unsafe=[];let browser;
try{
 const origin=await listenFixture(server);browser=await chromium.launch({executablePath:process.env.DC_CHROMIUM??'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 for(const language of ['he','en'])for(const width of [320,390,430,768,1280]){
  const context=await browser.newContext({viewport:{width,height:936},reducedMotion:'reduce'}),page=await context.newPage();let denied=false;
  page.on('pageerror',e=>errors.push(e.message));const t=(h,e)=>language==='he'?h:e;
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.protocol==='blob:'||url.protocol==='data:')return route.continue();
   if(url.origin!==origin||req.method()!=='GET'){unsafe.push(req.url());return route.abort();}
   if(url.pathname==='/api/progress/monthly'){
    const w=monthWindows(url.searchParams.get('month')),report=monthlyComparison('synthetic',w.month,monthMetrics([],w.current),monthMetrics([],w.previous));
    return route.fulfill({status:denied?403:200,contentType:'application/json',body:JSON.stringify(denied?{error:'denied'}:report)});
   }
   if(url.pathname.startsWith('/api/')){unsafe.push(req.url());return route.abort();}
   return route.continue();
  });
  await page.goto(origin+'/?lang='+language,{waitUntil:'domcontentloaded'});
  await page.locator('html[lang="'+language+'"]').waitFor();
  const month=page.locator('[data-month-summary]'),photos=page.locator('[data-photo-compare]');await month.locator('.dc-month-metrics').waitFor();
  const previous=monthWindows(null).previous.start.slice(0,7);await month.locator('input[type=month]').fill(previous);await month.locator('.dc-month-metrics').waitFor();
  await photos.getByLabel(t('תמונה מוקדמת','Earlier photo'),{exact:true}).setInputFiles({name:'synthetic-a.png',mimeType:'image/png',buffer:image});
  await photos.getByLabel(t('תמונה מאוחרת','Later photo'),{exact:true}).setInputFiles({name:'synthetic-b.png',mimeType:'image/png',buffer:image});
  await page.waitForFunction(()=>[...document.querySelectorAll('.dc-photo-frame img')].length===2&&[...document.querySelectorAll('.dc-photo-frame img')].every(i=>i.naturalWidth>0));
  assert.ok(await photos.locator('img').evaluateAll(nodes=>nodes.every(n=>n.src.startsWith('blob:'))));
  const multi=page.locator('[data-progress-multi]'),body=page.locator('.dc-body-measurements');
  await multi.locator('[data-comparison-exercise="deadlift"]').check();await multi.locator('[data-comparison-exercise="squat"]').check();
  assert.equal(await multi.locator('[data-comparison-series]').count(),3);
  await multi.locator('[data-comparison-series="deadlift"] [data-comparison-point]').first().click();
  assert.match(await multi.locator('[data-comparison-readout]').innerText(),/deadlift/);
  await multi.getByRole('button',{name:'RPE',exact:true}).click();await multi.locator('[data-progress-comparison-metric="rpe"]').waitFor();
  await multi.getByRole('button',{name:'%',exact:true}).click();await multi.locator('[data-progress-comparison-metric="percent"]').waitFor();
  await multi.locator('[data-comparison-exercise="bench"]').uncheck();assert.equal(await multi.locator('[data-comparison-series]').count(),2);
  await body.locator('[data-weight-average-toggle="3"]').check();
  assert.equal(await body.locator('[data-weight-average]').count(),2);assert.equal(await body.locator('[data-body-point]').count(),4);
  await body.locator('[data-body-point="2026-11-02"]').click();
  assert.match(await body.locator('[data-body-reading]').innerText(),/81/);
  assert.match(await body.locator('[data-weight-average-reading="3"]').innerText(),/80[.,]5/);
  await body.locator('[data-weight-average-toggle="7"]').uncheck();assert.equal(await body.locator('[data-weight-average="7"]').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:join(evidence,`${language}-${width}.png`),fullPage:true});
  await photos.getByRole('button',{name:t('ניקוי תמונות','Clear photos'),exact:true}).click();assert.equal(await photos.locator('img').count(),0);
  denied=true;await month.getByRole('button',{name:t('רענון','Refresh'),exact:true}).click();await month.getByRole('alert').waitFor();assert.equal(await month.locator('.dc-month-metrics').count(),0);
  results.push({language,width,passed:true});console.log('PASS',language,width);await context.close();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(unsafe,[]);await writeFile(join(evidence,'results.json'),JSON.stringify({results,errors,unsafe},null,2));
}finally{await browser?.close();await server.close();}
