// Local grayscale generated video, true decoded frames and explicit checkpoint.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const {chromium,devices}=createRequire(import.meta.url)('playwright'),html=await readFile(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url));let server,browser,dir;
try{
 dir=await mkdtemp(join(tmpdir(),'dc-gray-bench-'));const file=join(dir,'gray.webm'),w=180,h=320,n=48,raw=Buffer.alloc(w*h*4*n);
 for(let k=0;k<n;k++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(k*w*h+y*w+x)*4,dx=x-110,dy=y-120,on=(k<15||k>=24)&&Math.abs(dx)<=10&&Math.abs(dy)<=10,v=on?((dx*31+dy*17+dx*dy*13+10000)%170+170)%170+60:40;raw[i]=raw[i+1]=raw[i+2]=v;raw[i+3]=255;}
 execFileSync('ffmpeg',['-v','error','-f','rawvideo','-pixel_format','rgba','-video_size','180x320','-framerate','30','-i','pipe:0','-c:v','libvpx-vp9','-lossless','1','-threads','2',file],{input:raw,maxBuffer:4e6});
 server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});const {defaultBrowserType,...phone}=devices['iPhone 13'],ctx=await browser.newContext({...phone,serviceWorkers:'block'}),page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))external.push(r.url());});
 await page.goto(origin);await page.locator('[data-lift="bench"]').click();await page.locator('#language').click();await page.locator('#videoFile').setInputFiles(file);const video=page.locator('#player');
 await page.waitForFunction(()=>document.querySelector('video').readyState>=2&&document.querySelector('video').paused);
 const seek=async t=>{await video.scrollIntoViewIfNeeded();await video.evaluate((v,t)=>v.currentTime=t,t);await page.waitForFunction(t=>{const v=document.querySelector('#player');if(v.seeking||!v.paused||Math.abs(v.currentTime-t)>.02)return false;const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d');ctx.drawImage(v,0,0);const d=ctx.getImageData(106,116,9,9).data,a=[];for(let i=0;i<d.length;i+=4)a.push(d[i]);return Math.max(...a)-Math.min(...a)>50;},t,{timeout:15000});};
 const mark=async id=>{await page.locator(id).click();await video.evaluate(v=>{const r=v.getBoundingClientRect();v.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*110/180,clientY:r.top+r.height*120/320}));});assert.equal(await page.locator('#benchScan').isEnabled(),true,await page.locator('#benchStatus').innerText());await page.locator('#benchScan').click();};
 await seek(.2);await mark('#benchFeatureMark');await page.waitForFunction(()=>document.querySelector('#benchStatus').textContent.includes('Marker tracking stopped'),null,{timeout:15000});
 assert.match(await page.locator('#benchStatus').innerText(),/Tracking segments: 1/);
 await seek(.9);assert.equal(await page.locator('#benchFeatureCheckpoint').isEnabled(),true);await mark('#benchFeatureCheckpoint');await page.waitForFunction(()=>document.querySelector('#benchStatus').textContent.includes('Marker scan complete'),null,{timeout:20000});
 assert.match(await page.locator('#benchStatus').innerText(),/Grayscale texture.*Tracking segments: 2/);await page.locator('#benchClear').click();assert.equal(await page.locator('#benchFeatureCheckpoint').isDisabled(),true);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('Mobile browser markerless bench: grayscale decoded video, observed loss, explicit new segment and reset.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));if(dir)await rm(dir,{recursive:true,force:true});}
