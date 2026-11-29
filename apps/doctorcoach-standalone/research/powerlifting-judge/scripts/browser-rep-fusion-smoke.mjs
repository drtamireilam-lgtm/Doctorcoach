// Mobile engineering example, not a validation on an athlete.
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
 await page.goto(origin);await page.locator('#repFusionDemo').click();
 assert.equal(await page.locator('#repFusionBarCount').innerText(),'1');assert.equal(await page.locator('#repFusionGapCount').innerText(),'1');assert.equal(await page.locator('#repFusionOnlyCount').innerText(),'1');
 assert.match(await page.locator('#repFusionStatus').innerText(),/הדגמה מלאכותית/);
 assert.equal(await page.locator('#repFusionRows tr').count(),3);
 const pending=page.waitForEvent('download');await page.locator('#repFusionExport').click();
 const report=JSON.parse(await readFile(await(await pending).path(),'utf8'));
 assert.equal(report.source,'synthetic');assert.equal(report.combinedCandidates,2);assert.equal(report.officialJudgment,null);
 const gap=report.rows.find(r=>r.kind==='gap-supported-pose');assert.ok(gap.gap.seconds>0);assert.equal(gap.barSpeed,null);
 assert.ok(gap.fragments.every(f=>f.end<=gap.gap.before||f.start>=gap.gap.after));assert.ok(gap.fragments.every(f=>f.wrist.status==='supported'));
 await page.locator('#language').click();assert.match(await page.locator('#repFusionStatus').innerText(),/Artificial example · Candidates with bar evidence: 2/);
 await page.locator('#repFusionExit').click();assert.equal(await page.locator('#repFusionExport').isDisabled(),true);
 await page.locator('#repFusionDemo').click();await page.locator('[data-lift="bench"]').click();assert.equal(await page.locator('#repFusionExport').isDisabled(),true);
 await page.locator('#repFusionDemo').click();assert.equal(await page.locator('#repFusionGapCount').innerText(),'1');
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 console.log('Mobile browser rep fusion: intact, gap-supported and pose-only candidates, gap provenance and withheld speed, bilingual export and reset.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));}
