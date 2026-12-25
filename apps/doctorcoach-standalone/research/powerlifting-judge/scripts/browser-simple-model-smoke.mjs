import {checkIndexedExport} from './check-indexed-export.mjs';
import {chromium} from '@playwright/test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {ensurePoseAssets} from './install-pose-assets.mjs';

import {execFileSync} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

// A flat clip cannot reveal a stale decoded frame. Encode the frame index
// in eight grayscale stripes across the centre half of each synthetic image.
async function indexedVideo(){
 const dir=await mkdtemp(join(tmpdir(),'dc-index-')),path=join(dir,'index.webm');
 try{
  const data=Buffer.alloc(320*240*75,110);
  for(let n=0;n<75;n++)for(let y=0;y<240;y++)for(let bit=0;bit<8;bit++){
   const start=(n*240+y)*320+80+bit*20;
   data.fill((n>>bit)&1?235:20,start,start+20);
  }
  execFileSync('ffmpeg',['-nostdin','-v','error','-f','rawvideo','-pix_fmt','gray','-s','320x240',
   '-framerate','25','-i','pipe:0','-an','-c:v','libvpx','-pix_fmt','yuv420p','-g','25',path],{input:data});
  return {name:'indexed.webm',mimeType:'video/webm',buffer:await readFile(path)};
 }finally{await rm(dir,{recursive:true,force:true});}
}

async function checkIndex(page,expected,zoom=false){
 const got=await page.evaluate(zoom=>{
  const canvas=document.createElement('canvas');
  canvas.width=320;canvas.height=240;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(document.querySelector(zoom?'#simpleOverlay':'#simplePlayer'),0,0,320,240);
  let n=0;
  for(let bit=0;bit<8;bit++){
   const [gray,,,alpha]=ctx.getImageData(zoom?20+40*bit:90+20*bit,110,1,1).data;
   if(alpha!==255||Math.abs(gray-128)<50)throw Error('Missing frame index');
   if(gray>128)n|=1<<bit;
  }
  return n;
 },zoom);
 assert.equal(got,expected,zoom?'decoded 2x crop frame':'decoded player frame');
}

const file=process.argv[2];if(!file)throw Error('Pass a generated, non-person synthetic video fixture');
await ensurePoseAssets();
const root=new URL('../',import.meta.url);
const assets=new Map([
 ['/', ['dist/DoctorCoach-Powerlifting-Judge.html','text/html;charset=utf-8']],
 ['/pose-assets/model.task',['local-models/pose_landmarker_lite.task','application/octet-stream']],
 ['/pose-assets/vision_bundle.mjs',['local-runtime/vision_bundle.mjs','text/javascript']],
 ...['vision_wasm_internal.js','vision_wasm_internal.wasm','vision_wasm_nosimd_internal.js','vision_wasm_nosimd_internal.wasm'].map(f=>['/pose-assets/wasm/'+f,['local-runtime/wasm/'+f,f.endsWith('.wasm')?'application/wasm':'text/javascript']])
]);
// Synthetic fixture tests the real browser video player and guide controller,
// separately from the pinned model sanity test above. No person or judgment data.
const guideMarkup=(await readFile(new URL('src/index.html',root),'utf8')).split(' <div id="researchWorkspace"')[0]
 .replace('/*__STYLE__*/',await readFile(new URL('src/style.css',root),'utf8'));
const guideFixture=guideMarkup+`</main><script type="module">
import {initSimpleJudge} from '/src/simple-judge.mjs';
const values=[0,0,0,.15,.35,.60,.85,1,.8,.55,.3,.1,0,0,0];let i=0;
function pose(b){const raw=Array(33).fill(null),p=(x,y)=>({x,y,visibility:.99,presence:.99});const points=[[.43,.17+.28*b],[.45-.10*b,.40+.28*b],[.47+.13*b,.66+.02*b],[.47,.90],[.43,.2+.28*b],[.43,.18+.28*b]];points.forEach((v,j)=>raw[[11,23,25,27,13,15][j]]=p(...v));return raw;}
initSimpleJudge({loadModel:async()=>({detect(){return {landmarks:[pose(values[Math.min(i++,values.length-1)])]};}})});
</script></body></html>`;
for(const name of ['simple-judge','pose-motion','pose','bar-checkpoint'])assets.set('/src/'+name+'.mjs',['src/'+name+'.mjs','text/javascript']);
const requests=new Set();
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname,asset=assets.get(path);
 if(path==='/guide-fixture'){res.writeHead(200,{'content-type':'text/html;charset=utf-8'});res.end(guideFixture);return;}
 if(!asset){res.writeHead(404);res.end();return;}
 try{const data=await readFile(new URL(asset[0],root));requests.add(path);res.writeHead(200,{'content-type':asset[1]});res.end(data);}
 catch{res.writeHead(500);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+server.address().port);
 assert.equal(await page.locator('#simpleJudge').isVisible(),true);
 assert.equal(await page.locator('#researchWorkspace').isVisible(),false);
 await page.locator('#simpleFile').setInputFiles(file);
 await page.waitForFunction(()=>document.querySelector('#simpleStatus').textContent==='הניתוח הסתיים',null,{timeout:120000});
 assert.ok(requests.has('/pose-assets/model.task'));
 assert.ok(requests.has('/pose-assets/vision_bundle.mjs'));
 assert.ok([...requests].some(x=>x.endsWith('.wasm')));
 assert.equal(await page.locator('#simpleResults').isVisible(),true);
 assert.equal(await page.locator('#simpleVerdict').innerText(),'אין מספיק תצפיות לקביעת שיפוט');
 assert.match(await page.locator('#simpleSummary').innerText(),/לא ניתן/);
 assert.equal(await page.locator('#simpleSave').isVisible(),false);
 assert.equal(await page.locator('#simpleGuideTools').isVisible(),false);
 assert.equal(await page.locator('#simpleFile').isEnabled(),true);
 assert.equal(await page.getByRole('button',{name:'סקוואט',exact:true}).filter({visible:true}).count(),0);
 assert.equal(await page.locator('#simpleDepthMark').count(),0);
 assert.equal(await page.locator('#simpleDepthTools').count(),0);
 assert.equal(await page.locator('#simpleAdjustTools').isVisible(),false);assert.equal(await page.locator('#simpleAdjustQuick').isVisible(),true);
 assert.equal(await page.locator('#simplePlayer').evaluate(v=>v.currentTime),0);
 // The no-detection case must allow free choice of frame via the normal player.
 await page.locator('#simplePlayer').evaluate(v=>{v.currentTime=.73;});
 await page.waitForFunction(()=>{const v=document.querySelector('#simplePlayer');return !v.seeking&&Math.abs(v.currentTime-.73)<.01;});
 await page.locator('#simpleAdjustQuick').click();
 assert.ok(await page.locator('#simpleAdjustTools').isVisible());
 assert.match(await page.locator('#simpleAdjustInfo').innerText(),/0.73s/);
 assert.ok(await page.evaluate(()=>{const v=document.querySelector('#simplePlayer');return v.paused&&Math.abs(v.currentTime-.73)<.01;}));
 await page.locator('#simpleAdjustDone').click();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 console.log('PASS actual pinned MediaPipe model initialization + automatic one-upload scan + honest no-subject outcome, synthetic blank clip');
 const guide=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true}),guideErrors=[];
 guide.on('pageerror',e=>guideErrors.push(e.message));
 await guide.goto('http://127.0.0.1:'+server.address().port+'/guide-fixture');
 await guide.locator('#simpleFile').setInputFiles(await indexedVideo());
 await guide.waitForFunction(()=>document.querySelector('#simpleStatus').textContent==='הניתוח הסתיים');
 assert.match(await guide.locator('#simpleSummary').innerText(),/סקוואט/);
 assert.equal(await guide.locator('#simpleGuideTools').isVisible(),true);
 assert.equal(await guide.locator('#simpleDepthTools').count(),0);
 assert.equal(await guide.locator('#simpleAdjustTools').isVisible(),false);
 const findings=await guide.locator('#simpleEvents').innerText();assert.match(findings,/עומק חוקי.*לא אומת/s);assert.doesNotMatch(findings,/יחס מרכז ירך/);
 // Seek to a frame not proposed by the model, then use the one-tap marker.
 await guide.locator('#simplePlayer').evaluate(v=>{v.currentTime=.83;});
 await guide.waitForFunction(()=>!document.querySelector('#simplePlayer').seeking);
 await guide.locator('#simpleAdjustQuick').click();
 assert.match(await guide.locator('#simpleAdjustInfo').innerText(),/0.83s/);
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');return v.paused&&Math.abs(v.currentTime-.83)<.01;}));
 await guide.locator('#simpleZoomIn').click();await guide.locator('#simpleZoomIn').click();
 assert.equal(await guide.locator('#simpleZoomReset').innerText(),'2×');
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');return v.paused&&Math.abs(v.currentTime-.83)<.01;}));
 await checkIndex(guide,20);
 await checkIndex(guide,20,true);
 await guide.locator('#simpleZoomReset').click();
 assert.equal(await guide.locator('#simpleZoomReset').innerText(),'1×');
 await guide.locator('#simpleAdjustDone').click();
 // Start just before the boundary. The previous 8ms shortcut skipped this seek.
 await guide.locator('#simplePlayer').evaluate(v=>{v.currentTime=1.394;});
 await guide.waitForFunction(()=>!document.querySelector('#simplePlayer').seeking);
 await checkIndex(guide,34);
 await guide.locator('[data-adjust-depth="0"]').click();
 await guide.waitForFunction(()=>!document.querySelector('#simpleAdjustTools').hidden);
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');return v.paused&&Math.abs(v.currentTime-Number(document.querySelector('[data-rep]').dataset.bottomAt))<.03;}));
 await checkIndex(guide,35);
 const oc=guide.locator('#simpleOverlay'),ob=await oc.boundingBox();assert.ok(ob&&ob.width>0&&ob.height>0);
 const point=(x,y)=>({x:ob.x+ob.width*x,y:ob.y+ob.height*y});
 // Place knee reference, then hip point. Drag hip across the fixed line.
 const knee=point(.75,.55),hip=point(.38,.70),above=point(.38,.40);
 await guide.mouse.click(knee.x,knee.y);await guide.mouse.click(hip.x,hip.y);
 assert.match(await guide.locator('#simpleAdjustMeasurement').innerText(),/מתחת לקו הברך.*px/);
 await guide.mouse.move(hip.x,hip.y);await guide.mouse.down();await guide.mouse.move(above.x,above.y,{steps:6});await guide.mouse.up();
 assert.match(await guide.locator('#simpleAdjustMeasurement').innerText(),/מעל לקו הברך.*px/);
 const originalMeasure=await guide.locator('#simpleAdjustMeasurement').innerText();
 await guide.locator('#simpleZoomIn').click();await guide.locator('#simpleZoomIn').click();
 assert.equal(await guide.locator('#simpleAdjustMeasurement').innerText(),originalMeasure);
 await guide.locator('#simpleZoomPan').click();
 await oc.scrollIntoViewIfNeeded();const panBox=await oc.boundingBox();const px=panBox.x+panBox.width*.5,py=panBox.y+panBox.height*.5;
 await guide.mouse.move(px,py);await guide.mouse.down();await guide.mouse.move(px+panBox.width*.1,py-panBox.height*.1,{steps:5});await guide.mouse.up();
 assert.equal(await guide.locator('#simpleAdjustMeasurement').innerText(),originalMeasure);
 await guide.locator('#simpleZoomPan').click();await guide.locator('#simpleZoomReset').click();
 assert.equal(await guide.locator('#simpleAdjustMeasurement').innerText(),originalMeasure);
 await guide.locator('#simpleAdjustDone').click();
 assert.equal(await guide.locator('#simpleZoomTools').isVisible(),false);
 assert.equal(await guide.locator('#simpleAdjustTools').isVisible(),false);
 assert.match(await guide.locator('#simpleEvents').innerText(),/סימון המשתמש, לא שיפוט רשמי/);

 // The adjacent decoded frame must not inherit the just-completed measurement.
 await guide.locator('#simplePlayer').evaluate(v=>{v.currentTime=1.394;});
 await guide.waitForFunction(()=>!document.querySelector('#simplePlayer').seeking);
 await guide.locator('#simpleAdjustQuick').click();
 await checkIndex(guide,34);
 assert.doesNotMatch(await guide.locator('#simpleAdjustMeasurement').innerText(),/px/);
 await guide.locator('#simpleAdjustDone').click();
 await guide.locator('#simpleGuidePlay').click();
 await guide.waitForFunction(()=>document.querySelector('#simpleGuideTools').dataset.phase==='bottom');
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');const rep=document.querySelector('#simpleResults [data-rep]');return v.paused&&Math.abs(v.currentTime-Number(rep.dataset.bottomAt))<.08&&Math.abs(Number(rep.dataset.bottomAt)-1.4)<.08;}));
 await checkIndex(guide,35);
 console.log('PASS decoded 25fps synthetic frame IDs, 2x crop, 6ms boundary isolation and guided freeze');
 await guide.waitForFunction(()=>{const v=document.querySelector('#simplePlayer');return !v.paused&&v.playbackRate===.5;});
 await guide.waitForFunction(()=>document.querySelector('#simpleGuideTools').dataset.phase==='summary');
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');const rep=document.querySelector('#simpleResults [data-rep]');return v.paused&&Math.abs(v.currentTime-Number(rep.dataset.ascentEnd))<.08&&Math.abs(Number(rep.dataset.ascentEnd)-2.6)<.08;}));
 await guide.waitForFunction(()=>document.querySelector('#simpleStatus').textContent==='הסקירה המודרכת הסתיימה');
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');return v.controls&&v.playbackRate===1;}));
 await guide.locator('#simpleGuidePlay').click();
 await guide.waitForFunction(()=>document.querySelector('#simpleGuideTools').dataset.phase==='bottom');
 await guide.locator('#simpleGuidePlay').click();
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');return v.paused&&v.controls&&v.playbackRate===1;}));
 // Exercise saving during ordinary playback, without pausing the player first.
 assert.ok(await guide.locator('#simpleSave').isVisible(),'Chromium export support required');
 const downloaded=guide.waitForEvent('download',{timeout:30000});
 await guide.locator('#simplePlayer').evaluate(async v=>{
  await v.play();
  if(v.paused)throw Error('playback did not start');
  document.querySelector('#simpleSave').click();
  if(!v.paused)throw Error('export failed to pause before rewind');
 });
 const clip=await downloaded;assert.equal(await clip.failure(),null);
 assert.match(clip.suggestedFilename(),/DoctorCoach-Judge-annotated/);
 const path=await clip.path();assert.ok(path);
 console.log('PASS decoded guided export',JSON.stringify(checkIndexedExport(path)));
 assert.deepEqual(guideErrors,[]);await guide.close();
 console.log('PASS synthetic guided freeze, half-speed ascent, summary, stop and supported video export');
}finally{await browser?.close();await new Promise(r=>server.close(r));}

