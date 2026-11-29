// Actual decoded synthetic frames, mobile layout, blind phase label export and separate observations.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';import {mkdtemp,readFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {execFileSync} from 'node:child_process';import {createRequire} from 'node:module';
const {chromium,devices}=createRequire(import.meta.url)('playwright'),tmp=await mkdtemp(join(tmpdir(),'dc-contour-')),file=join(tmp,'clip.webm');
let server,browser;
try{
 const w=180,h=320,n=54,raw=Buffer.alloc(w*h*4*n);
 for(let k=0;k<n;k++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const dx=x-76,dy=y-(130+Math.min(k,20)),i=(k*w*h+y*w+x)*4,plate=dx*dx/144+dy*dy/400<1,shaft=k<18||k>=29;
  const color=shaft&&((dx>=-2&&dx<=22&&dy===0)||(dx===0&&Math.abs(dy)<=3))?[220,220,220]:plate?[135,50,55]:[30,30,30];raw[i]=color[0];raw[i+1]=color[1];raw[i+2]=color[2];raw[i+3]=255;
 }
 execFileSync('ffmpeg',['-v','error','-f','rawvideo','-pixel_format','rgba','-video_size','180x320','-framerate','30','-i','pipe:0','-c:v','libvpx-vp9','-lossless','1','-threads','2',file],{input:raw,maxBuffer:4e6});
 const html=await readFile(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url));server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});const {defaultBrowserType,...phone}=devices['iPhone 13'],ctx=await browser.newContext({...phone,acceptDownloads:true,serviceWorkers:'block'}),page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))external.push(r.url());});
 await page.goto(origin);await page.locator('#language').click();await page.locator('#videoFile').setInputFiles(file);const video=page.locator('#player');
 await page.waitForFunction(()=>{const v=document.querySelector('video');return v.readyState>=2&&!v.seeking&&v.paused;});
 const seek=async t=>{await video.evaluate((v,t)=>v.currentTime=t,t);await page.waitForFunction(t=>{const v=document.querySelector('video');return !v.seeking&&v.paused&&Math.abs(v.currentTime-t)<.02;},t);};
 await page.locator('details:has(#annotationSession) summary').click();await page.locator('#annotationSession').fill('coach-test');
 await page.locator('details:has(#cycleStart) summary').click();await seek(.1);await page.locator('#cycleStart').click();await seek(.4);await page.locator('#cycleBottom').click();await seek(.8);await page.locator('#cycleEnd').click();await page.locator('#cycleExhaustive').check();
 const dl=page.waitForEvent('download');await page.locator('#cycleExport').click();const ref=JSON.parse(await readFile(await(await dl).path(),'utf8'));assert.deepEqual(ref.cycles,[{start:.1,bottom:.4,end:.8}]);
 await page.locator('#bbPanel summary').click();await page.locator('#annotationVisibility').selectOption('uncertain');
 const total=Math.min(12,Math.max(1,Math.floor(await video.evaluate(v=>v.duration)/.25)));
 for(let i=0;i<total;i++){
  await page.locator('#releaseLabelNext').click();
  await page.waitForFunction(()=>{const v=document.querySelector('video');return !v.seeking&&v.paused;});
  await page.locator('#annotationAdd').click();
 }
 await page.locator('#bbBlind').check();await page.locator('#bbPlan').check();
 assert.equal(await page.locator('#releaseLabelExport').isEnabled(),true,await page.locator('#releaseLabelStatus').innerText());
 const planDownload=page.waitForEvent('download');await page.locator('#releaseLabelExport').click();
 const planned=JSON.parse(await readFile(await(await planDownload).path(),'utf8'));
 assert.equal(planned.labels.length,total);assert.equal(planned.samplingPlan,'dc-release-plan-v1');assert.equal(planned.recordingSha256,ref.recordingSha256);
 await page.locator('#trackMode').selectOption('plate-contour');await seek(.2);await page.waitForFunction(()=>{const v=document.querySelector('video'),c=document.createElement('canvas');c.width=180;c.height=320;const ctx=c.getContext('2d');ctx.drawImage(v,0,0);const z=ctx.getImageData(80,136,1,1).data;return z[0]>150&&z[1]>150;},null,{timeout:15000});
 await video.scrollIntoViewIfNeeded();await video.evaluate(v=>{const r=v.getBoundingClientRect();v.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*76/180,clientY:r.top+r.height*136/320}));});
 assert.equal(await page.locator('#track').isEnabled(),true,await page.locator('#mediaStatus').innerText());await page.locator('#track').click();
 await page.waitForFunction(()=>document.querySelector('video').paused&&Number(document.querySelector('#smartObserved').textContent)>0,null,{timeout:15000});
 assert.equal(await page.locator('#cycleExport').isDisabled(),true);assert.equal(await page.locator('#releaseLabelExport').isDisabled(),true);const d2=page.waitForEvent('download');await page.locator('#bbExportTrace').click();const trace=JSON.parse(await readFile(await(await d2).path(),'utf8'));
 assert.equal(trace.recordingSha256,ref.recordingSha256);assert.ok(trace.frames.some(f=>f.seedMethod==='manual-plate-contour'&&f.metricEligible));
 assert.ok(trace.frames.some(f=>f.tracked&&!f.metricEligible),JSON.stringify(trace.frames.map(f=>[f.t,f.tracked,f.metricEligible])));assert.ok(!trace.frames.some(f=>f.t>=.7&&f.t<.9&&f.metricEligible));
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('Mobile browser contour: actual decoded video, provisional silhouette withheld, phase reference and fixed-plan label exports before analysis.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await rm(tmp,{recursive:true,force:true});}
