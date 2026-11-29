// Mobile layout and local-only engineering demo; no claim of real athlete accuracy.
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
 await page.goto(origin);await page.locator('#vbtDemo').click();
 assert.match(await page.locator('#setReviewStatus').innerText(),/מועמדות שלמות: 3/);
 assert.equal(await page.locator('#setReviewRows tr').count(),3);
 const pending=page.waitForEvent('download');await page.locator('#setReviewExport').click();
 const report=JSON.parse(await readFile(await(await pending).path(),'utf8'));
 assert.equal(report.source,'synthetic');assert.equal(report.completeCount,3);assert.equal(report.officialJudgment,null);
 assert.deepEqual(report.rows.map(r=>r.up.duration),[.6,.8,1]);
 assert.ok(report.rows.every(r=>r.pose===null&&r.up.meanVelocityMps===undefined));
 await page.locator('#language').click();assert.match(await page.locator('#setReviewStatus').innerText(),/Artificial example · Complete candidates: 3/);
 assert.match(await page.locator('#setReviewPanel').innerText(),/Image heights\/s/);
 assert.ok(await page.locator('#setReviewPanel .pose-table-wrap').evaluate(el=>getComputedStyle(el).overflowX==='auto'));
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Mobile browser set-phase review: three synthetic cycles, projected timings, JSON export, bilingual responsive table, no network requests.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));}
