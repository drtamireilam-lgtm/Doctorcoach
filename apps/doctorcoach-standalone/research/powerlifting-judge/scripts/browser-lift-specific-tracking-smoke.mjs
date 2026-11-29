// Mobile lock control and fail-closed detector loading; no external requests.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const {chromium,devices}=createRequire(import.meta.url)('playwright');
const html=await readFile(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url));let server,browser,dir;
try{
 dir=await mkdtemp(join(tmpdir(),'dc-scope-'));const file=join(dir,'scope.webm');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=gray:s=180x320:d=1:r=30','-c:v','libvpx-vp9','-threads','1',file]);
 server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});
 const {defaultBrowserType,...phone}=devices['iPhone 13'],ctx=await browser.newContext({...phone,serviceWorkers:'block'}),page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))external.push(r.url());});
 await page.goto(origin);assert.equal(await page.locator('#scopeLiftScan').isDisabled(),true);await page.locator('#scopeMark').click();assert.match(await page.locator('#scopeStatus').innerText(),/נדרש סרטון/);
 await page.locator('#videoFile').setInputFiles(file);await page.waitForFunction(()=>document.querySelector('video').readyState>=2&&document.querySelector('video').paused);
 await page.locator('#scopeMark').click();const video=page.locator('#player');
 await video.evaluate(v=>{const r=v.getBoundingClientRect();for(const [x,y] of [[.2,.12],[.8,.88]])v.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*x,clientY:r.top+r.height*y}));});
 assert.equal(await page.locator('#scopeLiftScan').isEnabled(),true);assert.equal(await page.locator('#scopeOverlay').isVisible(),true);assert.match(await page.locator('#scopeStatus').innerText(),/אזור נבחר/);
 await page.locator('#scopeLiftScan').click();await page.waitForFunction(()=>document.querySelector('#scopeStatus').textContent.includes('גלאי האנשים לא זמין'));assert.match(await page.locator('#scopeStatus').innerText(),/מדידות אזור כשירות: 0/);await page.locator('#language').click();assert.match(await page.locator('#scopeStatus').innerText(),/Person detector unavailable/);assert.match(await page.locator('#scopeStatus').innerText(),/Confirmed reacquisitions: 0/);assert.match(await page.locator('#scopeStatus').innerText(),/Partial lower-body observations: 0/);assert.match(await page.locator('#scopeStatus').innerText(),/Focused arm observations: 0/);
 await page.locator('#scopeClear').click();assert.equal(await page.locator('#scopeLiftScan').isDisabled(),true);assert.equal(await page.locator('#scopeOverlay').isHidden(),true);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('Mobile browser lift-specific tracking: region gate, unavailable detector fails closed, bilingual controls and reset.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));if(dir)await rm(dir,{recursive:true,force:true});}
