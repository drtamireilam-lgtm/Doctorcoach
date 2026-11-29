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
 const w=180,h=320,raw=Buffer.alloc(w*h*4*30);
 for(let k=0;k<30;k++)for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(k*w*h+y*w+x)*4,on=x>=116&&x<124&&y>=116&&y<124;raw[i]=on?245:45;raw[i+1]=on?111:49;raw[i+2]=on?20:55;raw[i+3]=255;}
 execFileSync('ffmpeg',['-v','error','-f','rawvideo','-pixel_format','rgba','-video_size','180x320','-framerate','30','-i','pipe:0','-c:v','libvpx-vp9','-lossless','1','-threads','2',file],{input:raw,maxBuffer:4e6});
 server=createServer((req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);});await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});const {defaultBrowserType,...phone}=devices['iPhone 13'],ctx=await browser.newContext({...phone,serviceWorkers:'block'}),page=await ctx.newPage(),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='warning')console.log(m.text());});page.on('request',r=>{if(!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))external.push(r.url());});
 await page.goto(origin);await page.locator('[data-lift="bench"]').click();assert.equal(await page.locator('#benchPanel').isVisible(),true);assert.equal(await page.locator('#benchScan').isDisabled(),true);
 await page.locator('#videoFile').setInputFiles(file);await page.waitForFunction(()=>document.querySelector('video').readyState>=2&&document.querySelector('video').paused);
 const video=page.locator('#player');await video.scrollIntoViewIfNeeded();await video.evaluate(v=>{v.currentTime=.2;});
 await page.waitForFunction(()=>{const v=document.querySelector('#player');if(v.seeking||!v.paused||Math.abs(v.currentTime-.2)>.02||v.videoWidth!==180)return false;const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d');ctx.drawImage(v,0,0);const p=ctx.getImageData(120,120,1,1).data;return p[0]>180&&p[1]>40&&p[1]<190&&p[2]<90;},null,{timeout:15000});
 await page.locator('#benchMark').click();const decoded=await page.locator('#player').evaluate(v=>{
  const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;const ctx=c.getContext('2d');ctx.drawImage(v,0,0);const pix=ctx.getImageData(0,0,c.width,c.height).data;
  const pts=[];for(let y=112;y<=128;y++)for(let x=112;x<=128;x++){const i=(y*c.width+x)*4;if(pix[i]>180&&pix[i+1]>40&&pix[i+1]<190&&pix[i+2]<90)pts.push([x,y]);}
  if(!pts.length)throw Error('Generated marker not decoded');const x=pts.reduce((n,p)=>n+p[0],0)/pts.length,y=pts.reduce((n,p)=>n+p[1],0)/pts.length,r=v.getBoundingClientRect();
  v.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width*x/c.width,clientY:r.top+r.height*y/c.height}));
  return {width:c.width,height:c.height,x,y,area:pts.length,pixel:[...pix.slice((Math.round(y)*c.width+Math.round(x))*4,(Math.round(y)*c.width+Math.round(x))*4+4)]};
 });console.log('Generated decoded marker:',decoded);assert.ok(decoded.area>=20&&decoded.area<=120);
 assert.equal(await page.locator('#benchScan').isEnabled(),true,await page.locator('#benchStatus').innerText());await page.locator('#benchScan').click();
 await page.waitForFunction(()=>document.querySelector('#benchStatus').textContent.includes('סריקת הסמן הסתיימה'));assert.match(await page.locator('#benchStatus').innerText(),/מדידות סמן תקינות: 8\/8/);
 await page.locator('#benchAssessment').selectOption('obscured');await page.locator('#benchSurfaceMark').click();assert.match(await page.locator('#benchManualSummary').innerText(),/סקירות ידניות: 1/);
 await page.locator('#language').click();assert.match(await page.locator('#benchStatus').innerText(),/Valid marker observations: 8\/8/);
 await page.locator('#benchClear').click();assert.equal(await page.locator('#benchScan').isDisabled(),true);assert.match(await page.locator('#benchManualSummary').innerText(),/Manual reviews: 0/);
 assert.deepEqual(errors,[]);assert.deepEqual(external,[]);console.log('Mobile browser bench intelligence: actual local generated marker scan, manual surface review, bilingual controls and reset.');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));if(dir)await rm(dir,{recursive:true,force:true});}
