// Synthetic component acceptance only; no live account or real trainee data.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,realpath,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from 'vite';
import {fixtureSocket,listenFixture} from './training-fixture-server.mjs';
import react from '@vitejs/plugin-react';
import {chromium} from '@playwright/test';
const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});
const fixture=await mkdtemp(join(runtime,'smart-coach-')),evidence=join(runtime,'smart-coach-evidence');await mkdir(evidence,{recursive:true});
const css=[...(await readFile('app/layout.tsx','utf8')).matchAll(/import '\.\/(.+\.css)';/g)].map(m=>`import '../../app/${m[1]}';`).join('');
const now=new Date().toISOString(),activity=(done,goal)=>({programTitle:'Synthetic plan',programStarted:true,completedThisWeek:done,lastCompletedAt:now,weeklyGoal:goal});
const roster=[{id:'a',name:'Synthetic Alpha',activity:activity(2,4),unread:0},{id:'b',name:'Synthetic Beta',activity:activity(1,3),unread:2,pendingCheckins:1,pendingVideos:1},{id:'c',name:'Synthetic Gamma',activity:activity(3,3),unread:0},{id:'d',name:'Synthetic Delta',activity:null}];
const decisions=[{clientId:'a',kind:'progressing',exercises:[]},{clientId:'b',kind:'decline',exercises:[]},{clientId:'c',kind:'stable',exercises:[]},{clientId:'other-private',kind:'plateau',exercises:[]}];
await writeFile(join(fixture,'index.html'),'<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
await writeFile(join(fixture,'main.tsx'),`import React from 'react';import{createRoot}from'react-dom/client';import{LanguageProvider}from'../../components/language-provider';import{SmartCoachBoard}from'../../components/smart-coach-board';${css}function App(){const [opened,setOpened]=React.useState('');return <LanguageProvider><main style={{maxWidth:1180,margin:'auto',padding:12}}><SmartCoachBoard roster={${JSON.stringify(roster)}} scope="synthetic" endpoint="/api/synthetic?trainingDecisions=1" coachName="Synthetic trainer" onOpen={(id,tab)=>setOpened(id+':'+tab)}/><output data-opened>{opened}</output></main></LanguageProvider>}createRoot(document.getElementById('root')).render(<App/>);`);
const server=await createServer({configFile:false,root:fixture,cacheDir:join(fixture,'cache'),plugins:[react()],resolve:{alias:{'@':resolve('.')}},server:{watch:null,...fixtureSocket(37892),fs:{allow:[resolve('.'),await realpath('node_modules')]}}});
let browser;const results=[],errors=[],unsafe=[];
try{
 const origin=await listenFixture(server);browser=await chromium.launch({executablePath:process.env.DC_CHROMIUM??'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 for(const language of ['he','en'])for(const width of [320,390,768,1440]){
  const context=await browser.newContext({viewport:{width,height:960},reducedMotion:'reduce'}),page=await context.newPage();let denied=false;const pages=[];
  page.on('pageerror',e=>errors.push(e.message));const t=(h,e)=>language==='he'?h:e;
  await context.route('**/*',route=>{const req=route.request(),u=new URL(req.url());if(u.origin!==origin||req.method()!=='GET'){unsafe.push(req.url());return route.abort();}if(u.pathname==='/api/synthetic'){
   const p=Number(u.searchParams.get('page'));pages.push(p);return route.fulfill({json:denied?{error:'denied'}:{page:p,pageSize:2,total:decisions.length,clients:decisions.slice(p*2,p*2+2)},status:denied?403:200});}if(u.pathname.startsWith('/api/')){unsafe.push(req.url());return route.abort();}return route.continue();});
  await page.goto(origin+'/?lang='+language);
  const board=page.locator('[data-smart-coach]');await board.locator('[data-coach-status="progress"]').waitFor();
  assert.deepEqual(pages,[0,1]);assert.equal(await board.locator('[data-coach-client]').count(),4);assert.equal(await board.locator('[data-coach-client="other-private"]').count(),0);
  assert.equal(await board.locator('[data-coach-week-count]').innerText(),'6');
  assert.match(await board.locator('[data-coach-goals] strong').innerText(),/6\/10/);
  await board.locator('[data-coach-filter="attention"]').click();assert.equal(await board.locator('[data-coach-client]').count(),1);
  await board.locator('[data-coach-client="b"] .dc-coach-main').click();const detail=board.locator('[data-coach-preview]');await detail.waitFor();
  await detail.getByRole('button',{name:t('תוכנית','Program'),exact:true}).click();await detail.getByRole('button',{name:t('לפתיחת תוכניות','Open programs')}).click();assert.equal(await page.locator('[data-opened]').innerText(),'b:programs');
  await detail.getByRole('button',{name:t('הודעות','Messages'),exact:true}).click();await detail.getByRole('button',{name:t('פתיחת הודעות','Open messages')}).click();assert.equal(await page.locator('[data-opened]').innerText(),'b:messages');
  await board.locator('[data-roster-metric="videos"]').click();assert.equal(await page.locator('[data-opened]').innerText(),'b:videos');
  await board.locator('[data-coach-filter="all"]').click();await board.locator('input[type=search]').fill('Gamma');assert.equal(await board.locator('[data-coach-client]').count(),1);
  await board.locator('input[type=search]').fill('');await board.locator('[data-coach-client="b"] .dc-coach-main').click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:join(evidence,`${language}-${width}.png`),fullPage:true});
  denied=true;await board.getByRole('button',{name:t('רענון','Refresh'),exact:true}).click();await board.getByRole('alert').waitFor();assert.equal(await board.locator('[data-coach-client]').count(),0);
  results.push({language,width,passed:true});await context.close();
 }
 assert.deepEqual(unsafe,[]);assert.deepEqual(errors,[]);await writeFile(join(evidence,'results.json'),JSON.stringify({results,unsafe,errors},null,2));
}finally{await browser?.close();await server.close();}
