// Local isolated test. Use a blank WebM to verify abstention and manual measurement.
// Prepare public/lab-motion first with standalone/scripts/prepare-motion-lab.mjs.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,readFile,realpath} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from 'vite';
import {fixtureSocket,listenFixture} from './training-fixture-server.mjs';
import react from '@vitejs/plugin-react';
import {chromium} from '@playwright/test';
const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});
const fixture=await mkdtemp(join(runtime,'review-test-'));
const css=[...(await readFile('app/layout.tsx','utf8')).matchAll(/import '\.\/(.+\.css)';/g)].map(m=>"import '../../app/"+m[1]+"';").join('');
await writeFile(join(fixture,'index.html'),'<html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
await writeFile(join(fixture,'main.tsx'),css+`import React from 'react';import {createRoot} from 'react-dom/client';
import {LanguageProvider} from '../../components/language-provider';
import {SetLiftReview} from '../../components/set-lift-review';
const item={name:'Squat',unit:'reps',exerciseId:'back-squat',occurrenceId:'a'};
function App(){
 const [owner,setOwner]=React.useState('one'),[history,setHistory]=React.useState(false);
 return <LanguageProvider><main className="dc-ui3">
 <input aria-label="draft" defaultValue="100.5"/>
 <button id="owner" onClick={()=>setOwner(owner==='one'?'two':'one')}>Switch</button>
 <button id="history" onClick={()=>setHistory(!history)}>History</button>
 <div key={owner+history} className={history?'session-details':'set-line smart-set-line done'}>
 {[0,1].map(index=><SetLiftReview key={index} {...{owner,history,item,index}} session="s1"/>)}
 <SetLiftReview owner={owner} item={{...item,exerciseId:'rdl'}} index={0} session="s1"/>
 </div></main></LanguageProvider>;
}
createRoot(document.getElementById('root')).render(<App/>);`);
const server=await createServer({configFile:false,root:fixture,publicDir:resolve(process.env.DC_REVIEW_PUBLIC??'public'),cacheDir:join(fixture,'cache'),plugins:[react()],resolve:{alias:{'@':resolve('.')}},server:{watch:null,...fixtureSocket(37980),fs:{allow:[resolve('.'),await realpath('node_modules')]}}});
let browser;
try{
 const origin=await listenFixture(server);
 browser=await chromium.launch({executablePath:process.env.DC_CHROMIUM??'/usr/bin/chromium',args:['--no-sandbox']});
 for(const [lang,width] of [['he',320],['en',390]]){
  const page=await browser.newPage({viewport:{width,height:800},hasTouch:true});page.setDefaultTimeout(40000);
  const unsafe=[],errors=[];
  page.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
  await page.route('**/*',route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==origin||url.pathname.startsWith('/api/')||req.method()!=='GET'){unsafe.push(req.url());return route.abort();}return route.continue();});
  await page.goto(origin+'/?lang='+lang);
  await page.locator('html[lang="'+lang+'"]').waitFor();
  const open=page.locator('.dc-lift-open');
  await open.first().waitFor();assert.equal(await open.count(),2);
  await page.getByLabel('draft').fill('107.25');
  await open.first().click();
  const child=page.frameLocator('iframe'),save=page.locator('.dc-lift-actions button').last();
  await child.locator('[data-set-review="1"]').waitFor();
  await page.locator('.dc-lift-actions button:enabled').last().waitFor();
  await save.click();
  await page.locator('.dc-lift-dialog [role=status]').waitFor();
  assert.equal(await page.locator('.dc-lift-summary').count(),0);
  await child.locator('#simpleFile').setInputFiles(process.argv[2]);
  await child.locator('#simpleAdjustQuick').waitFor({timeout:50000});
  await child.locator('#simpleAdjustQuick').click();
  const canvas=child.locator('#simpleOverlay');
  await child.locator('#simpleAdjustKnee').click();
  await canvas.tap({position:{x:70,y:60}});
  await child.locator('#simpleAdjustHip').click();
  await canvas.tap({position:{x:110,y:90}});
  await child.locator('#simpleAdjustDone').click();
  assert.equal(await page.locator('.dc-lift-dialog [role=status]').count(),0);
  await page.screenshot({path:join(runtime,'review-'+lang+'.png')});
  const rect=await page.locator('iframe').boundingBox();
  assert.ok(rect.x>=0&&rect.x+rect.width<=width+1&&rect.height>=220,JSON.stringify(rect));
  // Like the authenticated application, synchronously cover the UI on
  // window focus while checking the session. Do not interrupt a save click.
  await page.evaluate(()=>window.addEventListener('focus',()=>{
   const style=document.createElement('style');
   style.textContent='body * {visibility:hidden!important;pointer-events:none!important}';
   document.head.append(style);setTimeout(()=>style.remove(),120);
  },{once:true}));
  if(lang==='he')await save.tap();else await save.click();
  await page.locator('.dc-lift-summary').waitFor();
  assert.equal(await page.getByLabel('draft').inputValue(),'107.25');
  await page.locator('#history').click();await page.locator('.dc-lift-summary summary').click();
  assert.match(await page.locator('.dc-lift-summary').textContent(),/Manual mark|סימון ידני/);
  assert.equal(await page.locator('.dc-lift-summary').count(),1);
  await page.locator('#owner').click();await page.locator('.dc-lift-summary').waitFor({state:'detached'});
  await page.locator('#owner').click();await page.locator('.dc-lift-summary summary').click();
  page.once('dialog',d=>d.accept());await page.locator('.dc-lift-summary button').click();
  await page.locator('.dc-lift-summary').waitFor({state:'detached'});
  assert.deepEqual(unsafe,[]);assert.deepEqual(errors,[]);console.log('Passed',lang,width,rect);await page.close();
 }
}finally{await browser?.close();await server.close();}
