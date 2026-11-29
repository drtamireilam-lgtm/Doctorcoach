// Mobile layout, complementary-side engineering example and export provenance.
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
 const {defaultBrowserType,...phone}=devices['iPhone 13'],ctx=await browser.newContext({...phone,acceptDownloads:true,serviceWorkers:'block'}),page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))external.push(r.url());});
 await page.goto(origin);await page.locator('#dualRepDemo').click();assert.equal(await page.locator('#repMotionMode').inputValue(),'dual-side');
 assert.match(await page.locator('#repDualCompare').innerText(),/התאמות דו־צדדיות: 1/);assert.match(await page.locator('#repDualCompare').innerText(),/צד אחד בלבד: 2/);
 const pending=page.waitForEvent('download');await page.locator('#repFusionExport').click();const report=JSON.parse(await readFile(await(await pending).path(),'utf8'));
 assert.equal(report.source,'synthetic');assert.equal(report.poseCandidateCount,3);assert.equal(report.dualAnalysis.bilateral,1);assert.equal(report.dualAnalysis.singleSide,2);assert.equal(report.combinedCandidates,2);
 const bar=report.rows.find(r=>r.kind==='bar-pose-agreement');assert.equal(bar.poseEvidence.sideEvidence.length,2);assert.equal(report.rows.find(r=>r.kind==='gap-supported-pose').barSpeed,null);
 await page.locator('#language').click();assert.match(await page.locator('#repDualCompare').innerText(),/Bilateral matches: 1/);
 await page.locator('#repMotionMode').selectOption('turning-points');assert.equal(await page.locator('#repDualCompare').innerText(),'');
 await page.locator('#dualRepDemo').click();await page.locator('#repFusionExit').click();assert.equal(await page.locator('#repFusionExport').isDisabled(),true);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Mobile browser dual side: unique matched and complementary events, side provenance, bilingual selection and reset.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));}
