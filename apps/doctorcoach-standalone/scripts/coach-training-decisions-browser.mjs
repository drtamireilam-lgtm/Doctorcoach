// Synthetic component route fixtures only; no real account or network writes.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,realpath,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from 'vite';
import {fixtureSocket,listenFixture} from './training-fixture-server.mjs';
import react from '@vitejs/plugin-react';
import {chromium} from '@playwright/test';
import {clientDecision} from '../lib/coach-training-decisions.ts';
import {defaultPrescription} from '../lib/training.ts';

const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});
const fixture=await mkdtemp(join(runtime,'coach-decisions-')),evidence=resolve(process.env.DC_DECISION_EVIDENCE??join(runtime,'coach-decision-evidence'));await mkdir(evidence,{recursive:true});
const css=[...(await readFile('app/layout.tsx','utf8')).matchAll(/import '\.\/(.+\.css)';/g)].map(m=>`import '../../app/${m[1]}';`).join('');
const plan={...defaultPrescription('goblet'),occurrenceId:'slot',sets:2,reps:5,weight:100,targetRpe:8};
const dates=['2026-11-09','2026-11-16','2026-11-23','2026-11-30'],now='2026-12-02T10:00:00Z';
const client=(id,weights,efforts)=>clientDecision(id,'program',[plan],dates.slice(0,weights.length).map((day,n)=>({id:day,status:'completed',planMode:'coached',programId:'program',startedAt:day+'T08:00:00Z',finishedAt:day+'T09:00:00Z',before:0,after:0,items:[{...plan,results:Array.from({length:2},()=>({done:true,amount:5,weight:weights[n],actualRpe:efforts[n]}))}]})),now);
const rows=[client('green',[95,97,99,100],[8,8,8,8]),client('blue',[100,100,100,100],[8,8,8,8]),client('red',[103,102,101,100],[9,9,9,9]),client('orange',[100,100,100,100],[9,9,9,9]),client('gray',[100],[8])];
const unknown=clientDecision('not-rostered',null,[],[],now);
const roster=rows.map(r=>({id:r.clientId,name:'Synthetic '+r.clientId}));
await writeFile(join(fixture,'index.html'),'<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
await writeFile(join(fixture,'main.tsx'),`import React from 'react';import{createRoot}from'react-dom/client';import{CoachDecisionDashboard}from'../../components/coach-training-decisions';import{LanguageProvider}from'../../components/language-provider';${css}function App(){const [opened,setOpened]=React.useState('');return <LanguageProvider><main style={{maxWidth:1000,margin:'auto',padding:12}}><CoachDecisionDashboard endpoint="/api/synthetic?trainingDecisions=1" roster={${JSON.stringify(roster)}} onOpen={setOpened}/><output data-opened>{opened}</output></main></LanguageProvider>}createRoot(document.getElementById('root')).render(<App/>);`);
const server=await createServer({configFile:false,root:fixture,cacheDir:join(fixture,'cache'),plugins:[react()],resolve:{alias:{'@':resolve('.')}},server:{watch:null,...fixtureSocket(37889),fs:{allow:[resolve('.'),await realpath('node_modules')]}}});
const results=[],errors=[],unsafe=[];let browser;
try{
 const origin=await listenFixture(server);browser=await chromium.launch({executablePath:process.env.DC_CHROMIUM??'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 for(const language of ['he','en'])for(const width of [320,390,430,768,1280]){
  const context=await browser.newContext({viewport:{width,height:936},reducedMotion:'reduce'}),page=await context.newPage();let denied=false;
  page.on('pageerror',e=>errors.push(e.message));const t=(he,en)=>language==='he'?he:en;
  await context.route('**/*',route=>{
   const request=route.request(),url=new URL(request.url());
   if(url.origin!==origin||request.method()!=='GET'){unsafe.push(request.url());return route.abort();}
   if(url.pathname==='/api/synthetic')return route.fulfill({status:denied?403:200,contentType:'application/json',body:JSON.stringify(denied?{error:'forbidden'}:{clients:url.searchParams.get('page')==='1'?[rows[4]]:[...rows,unknown],page:Number(url.searchParams.get('page')),total:51,pageSize:50})});
   if(url.pathname.startsWith('/api/')){unsafe.push(request.url());return route.abort();}
   return route.continue();
  });
  await page.goto(origin+'/?lang='+language,{waitUntil:'domcontentloaded'});await page.locator('html[lang="'+language+'"]').waitFor();
  const board=page.locator('[data-coach-decisions]'),cards=board.locator('[data-client-status]');
  await cards.first().waitFor();assert.equal(await cards.count(),5);
  assert.deepEqual(await cards.evaluateAll(nodes=>nodes.map(n=>n.dataset.clientStatus)),['decline','plateau','unknown','progressing','stable']);
  await board.locator('[data-decision-filter=plateau]').click();assert.equal(await cards.count(),1);assert.equal(await cards.first().getAttribute('data-client-status'),'plateau');
  await cards.first().locator('summary').first().click();const exercises=cards.first().locator('[data-exercise-status]');await exercises.first().waitFor();await exercises.first().locator('summary').click();assert.equal(await exercises.first().locator('li:visible').count(),4);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:join(evidence,language+'-'+width+'-detail.png'),fullPage:true});
  await cards.first().getByRole('button',{name:t('פתיחת תיק המתאמן','Open trainee file')}).click();assert.equal(await page.locator('[data-opened]').textContent(),'orange');
  await board.getByRole('button',{name:new RegExp('^'+t('הכול','All'))}).click();assert.equal(await cards.count(),5);
  await page.screenshot({path:join(evidence,language+'-'+width+'.png'),fullPage:true});
  await board.getByRole('searchbox').fill('red');assert.equal(await cards.count(),1);assert.equal(await cards.first().getAttribute('data-client-status'),'decline');
  await board.getByRole('searchbox').fill('');await board.getByRole('button',{name:t('הבא','Next'),exact:true}).click();await cards.first().waitFor();assert.equal(await cards.count(),1);assert.equal(await cards.first().getAttribute('data-client-status'),'unknown');
  await board.getByRole('button',{name:t('הקודם','Previous'),exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('[data-client-status]').length===5);
  denied=true;await board.getByRole('button',{name:t('רענון','Refresh'),exact:true}).click();await board.getByRole('alert').waitFor();assert.equal(await cards.count(),0);
  results.push({language,width,passed:true});console.log('pass',language,width);await context.close();
 }
 assert.deepEqual(errors,[]);assert.deepEqual(unsafe,[]);await writeFile(join(evidence,'results.json'),JSON.stringify({results,errors,unsafe},null,2));
}finally{await browser?.close();await server.close();}
