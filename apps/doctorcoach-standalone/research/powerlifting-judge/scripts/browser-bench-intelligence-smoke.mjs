// Actual browser decoding and local marker tracking on generated colored video.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const {chromium,devices}=createRequire(import.meta.url)('playwright'),html=await readFile(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url));let server,browser,dir;
try{
 dir=await mkdtemp(join(tmpdir(),'dc-bench-'));const file=join(dir,'marker.webm');
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=gray:s=180x320:d=1:r=30','-vf','drawbox=x=116:y=116:w=9:h=9:color=orange:t=fill','-c:v','libvpx-vp9','-threads','1',file]);
 server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});const {defaultBrowserType,...phone}=devices['iPhone 13'],ctx=await browser.newContext({...phone,serviceWorkers:'block'}),page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))external.push(r.url());});
 await page.goto(origin);await page.locator('[data-lift="bench"]').click();assert.equal(await page.locator('#benchPanel').isVisible(),true);assert.equal(await page.locator('#benchScan').isDisabled(),true);
 await page.locator('#videoFile').setInputFiles(file);await page.waitForFunction(()=>document.querySelector('video').readyState>=2&&document.querySelector('video').paused);
 await page.locator('#benchMark').click();await page.locator('#player').evaluate(v=>{const r=v.getBoundingClientRect();v.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*(120/180),clientY:r.top+r.height*(120/320)}));});
 assert.equal(await page.locator('#benchScan').isEnabled(),true,await page.locator('#benchStatus').innerText());await page.locator('#benchScan').click();
 await page.waitForFunction(()=>document.querySelector('#benchStatus').textContent.includes('סריקת הסמן הסתיימה'));assert.match(await page.locator('#benchStatus').innerText(),/מדידות סמן תקינות: 10\/10/);
 await page.locator('#benchAssessment').selectOption('obscured');await page.locator('#benchSurfaceMark').click();assert.match(await page.locator('#benchManualSummary').innerText(),/סקירות ידניות: 1/);
 await page.locator('#language').click();assert.match(await page.locator('#benchStatus').innerText(),/Valid marker observations: 10\/10/);
 await page.locator('#benchClear').click();assert.equal(await page.locator('#benchScan').isDisabled(),true);assert.match(await page.locator('#benchManualSummary').innerText(),/Manual reviews: 0/);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('Mobile browser bench intelligence: actual local generated marker scan, manual surface review, bilingual controls and reset.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));if(dir)await rm(dir,{recursive:true,force:true});}
