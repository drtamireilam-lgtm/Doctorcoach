// Phone-layout focused scan control and source isolation; native crop audit is separate.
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
 assert.match(await page.locator('#poseSmartScan').innerText(),/22.0/);assert.match(await page.locator('#poseSmartStatus').innerText(),/טרם בוצעה/);
 await page.locator('#poseDemo').click();await page.locator('#poseSmartScan').click();
 assert.match(await page.locator('#poseStatus').innerText(),/סרטון/);assert.match(await page.locator('#poseSmartStatus').innerText(),/טרם בוצעה/);
 await page.locator('#language').click();assert.match(await page.locator('#poseSmartScan').innerText(),/Smart joint recovery 22.0/);
 assert.match(await page.locator('#poseSmartStatus').innerText(),/No focused scan yet/);
 await page.locator('[data-lift="deadlift"]').click();assert.match(await page.locator('#poseSmartStatus').innerText(),/No focused scan yet/);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Mobile browser smart joint recovery: two-scale scan control, localized review, synthetic/no-video isolation and reset.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));}
