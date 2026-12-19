// Local synthetic UI acceptance. No real client data, publication or assignments.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,realpath,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from 'vite';
import {fixtureSocket,listenFixture} from './training-fixture-server.mjs';
import react from '@vitejs/plugin-react';
import {chromium} from '@playwright/test';
import {defaultPrescription} from '../lib/training.ts';
import {cycleSummary,parseCycle} from '../lib/program-cycles.ts';
import {randomUUID} from 'node:crypto';
const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});
const fixture=await mkdtemp(join(runtime,'program-cycle-')),evidence=join(runtime,'smart-program-cycle-evidence');await mkdir(evidence,{recursive:true});
const css=[...(await readFile('app/layout.tsx','utf8')).matchAll(/import '\.\/(.+\.css)';/g)].map(m=>`import '../../app/${m[1]}';`).join('');
const items=[{...defaultPrescription('bench'),occurrenceId:randomUUID(),dayId:'1'},{...defaultPrescription('goblet'),occurrenceId:randomUUID(),dayId:'1'}];
await writeFile(join(fixture,'index.html'),'<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
await writeFile(join(fixture,'main.tsx'),`import React from 'react';import{createRoot}from'react-dom/client';import{LanguageProvider}from'../../components/language-provider';import{ProgramCyclePlanner}from'../../components/program-cycle-planner';import{ProgramBatchDose}from'../../components/program-batch-dose';${css}function App(){const [items,setItems]=React.useState(${JSON.stringify(items)}),[loaded,setLoaded]=React.useState(''),[dirty,setDirty]=React.useState(false);return <LanguageProvider><main style={{maxWidth:1100,margin:'auto',padding:12}}><ProgramCyclePlanner clientId="synthetic" editorItems={items} programs={[]} activeProgramId={null} onLoad={(next,title)=>{setItems(next);setLoaded(title)}} onDirtyChange={setDirty}/><ProgramBatchDose items={items} dayId="1" disabled={false} onApply={setItems}/><output data-loaded>{loaded}</output><output data-count>{items[0]?.sets}</output></main></LanguageProvider>}createRoot(document.getElementById('root')).render(<App/>);`);
const server=await createServer({configFile:false,root:fixture,cacheDir:join(fixture,'cache'),plugins:[react()],resolve:{alias:{'@':resolve('.')}},server:{watch:null,...fixtureSocket(37893),fs:{allow:[resolve('.'),await realpath('node_modules')]}}});
let browser;const results=[],errors=[],unsafe=[];
try{
 const origin=await listenFixture(server);browser=await chromium.launch({executablePath:process.env.DC_CHROMIUM??'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 for(const language of ['he','en'])for(const width of [320,390,768,1440]){
  const context=await browser.newContext({viewport:{width,height:960},reducedMotion:'reduce'}),page=await context.newPage();const saved=new Map();let writes=0;
  page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());const t=(h,e)=>language==='he'?h:e;
  await context.route('**/*',route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin){unsafe.push(req.url());return route.abort();}if(u.pathname==='/api/program-cycles'){
   if(req.method()==='POST'){writes++;const p=req.postDataJSON();assert.equal(p.clientId,'synthetic');assert.equal(p.action,'save');const c=parseCycle(p),cycle={...c,version:c.version+1,updatedAt:'2026-12-02'};saved.set(c.id,cycle);return route.fulfill({json:{cycle}});}
   return route.fulfill({json:u.searchParams.has('cycle')?{cycle:saved.get(u.searchParams.get('cycle'))}:{cycles:[...saved.values()].map(cycleSummary)}});
  }if(u.pathname.startsWith('/api/')||req.method()!=='GET'){unsafe.push(req.url());return route.abort();}return route.continue();});
  await page.goto(origin+'/?lang='+language);
  const planner=page.locator('[data-program-cycles]');
  await planner.getByRole('button',{name:t('מחזור חדש','New cycle')}).click();
  await planner.getByRole('button',{name:t('שמירת תוכן העורך בבלוק','Capture editor in block')}).click();
  await planner.getByRole('button',{name:t('שכפול בלוק','Duplicate block')}).click();assert.equal(await planner.locator('[data-cycle-block]').count(),2);
  await planner.getByLabel(t('משך בשבועות','Duration in weeks')).fill('3');
  await planner.getByRole('button',{name:t('שבועות','Weeks'),exact:true}).click();assert.equal(await planner.locator('[data-cycle-week]').count(),7);
  await planner.getByRole('button',{name:t('שמירת המחזור','Save cycle'),exact:true}).click();
  await planner.getByRole('button',{name:t('טעינת בלוק לעורך','Load block into editor')}).click();assert.ok((await page.locator('[data-loaded]').innerText()).length>0);
  assert.equal(writes,1);assert.equal(saved.size,1);
  await planner.locator('[data-program-compare] summary').click();
  await planner.getByRole('button',{name:t('סגירה','Close'),exact:true}).click();await planner.locator('.dc-cycle-list-item').click();await planner.locator('[data-cycle-editor]').waitFor();assert.equal(await planner.locator('[data-cycle-block]').count(),2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:join(evidence,`${language}-${width}.png`),fullPage:true});
  const batch=page.locator('[data-program-batch]');await batch.locator('summary').click();await batch.locator('input[type=checkbox]').first().check();await batch.locator('input[inputmode=decimal]').fill('5');await batch.getByRole('button',{name:new RegExp(t('בדיקה והחלה','Review and apply'))}).click();assert.equal(await page.locator('[data-count]').innerText(),'5');
  assert.equal(writes,1,'Batch edit does not publish or write a cycle');
  results.push({language,width,passed:true});await context.close();
 }
 assert.deepEqual(unsafe,[]);assert.deepEqual(errors,[]);await writeFile(join(evidence,'results.json'),JSON.stringify({results,unsafe,errors},null,2));
}finally{await browser?.close();await server.close();}
