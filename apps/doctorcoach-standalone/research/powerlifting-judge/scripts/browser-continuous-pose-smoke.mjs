// Phone-layout engineering example; native real-model public audit is separate.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const {chromium,devices}=createRequire(import.meta.url)('playwright');
const html=await readFile(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url));
let server,browser;
try{
 server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});
 const {defaultBrowserType,...phone}=devices['iPhone 13'],ctx=await browser.newContext({...phone,acceptDownloads:true,serviceWorkers:'block'}),page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))external.push(r.url());});
 await page.goto(origin);await page.locator('#continuousRepDemo').click();
 assert.equal(await page.locator('#repMotionMode').inputValue(),'turning-points');
 assert.match(await page.locator('#repMotionCompare').innerText(),/0 → 3/);
 assert.equal(await page.locator('#repFusionGapCount').innerText(),'1');assert.equal(await page.locator('#repFusionOnlyCount').innerText(),'1');
 const pending=page.waitForEvent('download');await page.locator('#repFusionExport').click();
 const report=JSON.parse(await readFile(await(await pending).path(),'utf8'));
 assert.equal(report.source,'synthetic');assert.equal(report.poseMethod,'turning-points');assert.equal(report.combinedCandidates,2);
 const gap=report.rows.find(r=>r.kind==='gap-supported-pose');assert.equal(gap.barSpeed,null);assert.equal(gap.poseClosure,'observed-reversal');assert.ok(gap.poseConfirmedAt>gap.poseEnd);
 await page.locator('#repMotionMode').selectOption('plateau');assert.equal(await page.locator('#repFusionGapCount').innerText(),'0');assert.equal(await page.locator('#repFusionOnlyCount').innerText(),'0');
 await page.locator('#repMotionMode').selectOption('turning-points');await page.locator('#language').click();
 assert.match(await page.locator('#repMotionCompare').innerText(),/Body candidates · 19.0 vs 20.0/);assert.equal(await page.locator('#repFusionGapCount').innerText(),'1');
 await page.locator('#repFusionExit').click();assert.equal(await page.locator('#repFusionExport').isDisabled(),true);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Mobile browser continuous pose: observed reversals, method comparison, no duplicate count, closure provenance, bilingual export and reset.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));}
