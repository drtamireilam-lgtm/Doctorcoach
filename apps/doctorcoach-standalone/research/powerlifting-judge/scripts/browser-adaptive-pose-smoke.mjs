// Phone-layout control and source-isolation smoke. Actual model evidence is
// documented in the separate native public-video audit.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium,devices}=createRequire(import.meta.url)('playwright');
const html=await readFile(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url));let server,browser;
try{
 server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});
 const {defaultBrowserType,...phone}=devices['iPhone 13'],ctx=await browser.newContext({...phone,serviceWorkers:'block'}),page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))external.push(r.url());});
 await page.goto(origin);
 assert.match(await page.locator('#poseAdaptiveScan').innerText(),/21.0/);assert.match(await page.locator('#poseAdaptiveStatus').innerText(),/טרם בוצעה/);
 await page.locator('#poseDemo').click();await page.locator('#poseAdaptiveScan').click();
 assert.match(await page.locator('#poseStatus').innerText(),/סרטון/);assert.match(await page.locator('#poseAdaptiveStatus').innerText(),/טרם בוצעה/);
 await page.locator('#language').click();assert.match(await page.locator('#poseAdaptiveScan').innerText(),/Adaptive scan 21.0/);
 assert.match(await page.locator('#poseAdaptiveStatus').innerText(),/No adaptive scan yet/);
 await page.locator('[data-lift="bench"]').click();assert.match(await page.locator('#poseAdaptiveStatus').innerText(),/No adaptive scan yet/);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Mobile browser adaptive pose: localized scan controls, synthetic/no-video isolation, reset, no external requests.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));}
