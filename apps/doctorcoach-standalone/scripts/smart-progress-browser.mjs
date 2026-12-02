// Synthetic local component acceptance; no real account, user photo or network upload.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,realpath,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium} from '@playwright/test';
import {monthWindows,monthMetrics,monthlyComparison} from '../lib/monthly-progress.ts';
const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});
const fixture=await mkdtemp(join(runtime,'smart-progress-')),evidence=join(runtime,'smart-progress-evidence');await mkdir(evidence,{recursive:true});
const css=[...(await readFile('app/layout.tsx','utf8')).matchAll(/import '\.\/(.+\.css)';/g)].map(m=>`import '../../app/${m[1]}';`).join('');
await writeFile(join(fixture,'index.html'),'<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
await writeFile(join(fixture,'main.tsx'),`import React from 'react';import{createRoot}from'react-dom/client';import{LanguageProvider}from'../../components/language-provider';import{MonthlyProgressSummary}from'../../components/monthly-progress-summary';import{ProgressPhotoComparison}from'../../components/progress-photo-comparison';${css}createRoot(document.getElementById('root')).render(<LanguageProvider><main style={{maxWidth:1000,margin:'auto',padding:12}}><MonthlyProgressSummary ownerId="synthetic"/><ProgressPhotoComparison/></main></LanguageProvider>);`);
const server=await createServer({configFile:false,root:fixture,cacheDir:join(fixture,'cache'),plugins:[react()],resolve:{alias:{'@':resolve('.')}},server:{watch:null,host:'127.0.0.1',port:37891,strictPort:true,fs:{allow:[resolve('.'),await realpath('node_modules')]}}});
const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/t6sAAAAASUVORK5CYII=','base64');
const results=[],errors=[],unsafe=[];let browser;
try{
 await server.listen();browser=await chromium.launch({executablePath:process.env.DC_CHROMIUM??'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 for(const language of ['he','en'])for(const width of [320,390,430,768,1280]){
  const context=await browser.newContext({viewport:{width,height:936},reducedMotion:'reduce'}),page=await context.newPage();let denied=false;
  page.on('pageerror',e=>errors.push(e.message));const t=(h,e)=>language==='he'?h:e;
  await context.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.protocol==='blob:'||url.protocol==='data:')return route.continue();
   if(url.origin!=='http://127.0.0.1:37891'||req.method()!=='GET'){unsafe.push(req.url());return route.abort();}
   if(url.pathname==='/api/progress/monthly'){
    const w=monthWindows(url.searchParams.get('month')),report=monthlyComparison('synthetic',w.month,monthMetrics([],w.current),monthMetrics([],w.previous));
    return route.fulfill({status:denied?403:200,contentType:'application/json',body:JSON.stringify(denied?{error:'denied'}:report)});
   }
   if(url.pathname.startsWith('/api/')){unsafe.push(req.url());return route.abort();}
   return route.continue();
  });
  await page.goto('http://127.0.0.1:37891/?lang='+language,{waitUntil:'domcontentloaded'});
  await page.locator('html[lang="'+language+'"]').waitFor();
  const month=page.locator('[data-month-summary]'),photos=page.locator('[data-photo-compare]');await month.locator('.dc-month-metrics').waitFor();
  const previous=monthWindows(null).previous.start.slice(0,7);await month.locator('input[type=month]').fill(previous);await month.locator('.dc-month-metrics').waitFor();
  await photos.getByLabel(t('תמונה מוקדמת','Earlier photo'),{exact:true}).setInputFiles({name:'synthetic-a.png',mimeType:'image/png',buffer:image});
  await photos.getByLabel(t('תמונה מאוחרת','Later photo'),{exact:true}).setInputFiles({name:'synthetic-b.png',mimeType:'image/png',buffer:image});
  await page.waitForFunction(()=>[...document.querySelectorAll('.dc-photo-frame img')].length===2&&[...document.querySelectorAll('.dc-photo-frame img')].every(i=>i.naturalWidth>0));
  assert.ok(await photos.locator('img').evaluateAll(nodes=>nodes.every(n=>n.src.startsWith('blob:'))));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:join(evidence,`${language}-${width}.png`),fullPage:true});
  await photos.getByRole('button',{name:t('ניקוי תמונות','Clear photos'),exact:true}).click();assert.equal(await photos.locator('img').count(),0);
  denied=true;await month.getByRole('button',{name:t('רענון','Refresh'),exact:true}).click();await month.getByRole('alert').waitFor();assert.equal(await month.locator('.dc-month-metrics').count(),0);
  results.push({language,width,passed:true});console.log('PASS',language,width);await context.close();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(unsafe,[]);await writeFile(join(evidence,'results.json'),JSON.stringify({results,errors,unsafe},null,2));
}finally{await browser?.close();await server.close();}
