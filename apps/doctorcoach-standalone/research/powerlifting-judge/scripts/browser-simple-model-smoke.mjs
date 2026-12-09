import {chromium} from '@playwright/test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {ensurePoseAssets} from './install-pose-assets.mjs';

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
 await page.getByRole('button',{name:'סקוואט',exact:true}).click();
 assert.match(await page.locator('#simpleSummary').innerText(),/הרמה שנבחרה: סקוואט/);
 assert.ok(await page.locator('#simpleEvents').innerText().then(t=>t.includes('עומק חוקי')&&t.includes('לא אומת')));
 assert.equal(await page.locator('#simpleFile').isEnabled(),true);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.locator('#simpleDepthMark').click();
 const canvas=page.locator('#simpleOverlay'),box=await canvas.boundingBox();assert.ok(box&&box.width>0&&box.height>0);
 await canvas.click({position:{x:box.width*.68,y:box.height*.55}});
 assert.match(await page.locator('#simpleDepthInfo').innerText(),/קפל הירך/);
 await canvas.click({position:{x:box.width*.38,y:box.height*.70}});
 assert.match(await page.locator('#simpleDepthInfo').innerText(),/סימון ידני בפריים זה.*הירך נמוכה/);
 assert.equal(await page.locator('#simpleDepthReset').isVisible(),true);
 await page.locator('#simpleDepthReset').click();
 assert.match(await page.locator('#simpleDepthInfo').innerText(),/קו ירוק/);
 assert.deepEqual(errors,[]);
 console.log('PASS actual pinned MediaPipe model initialization + automatic one-upload scan + honest no-subject outcome, synthetic blank clip');
 const guide=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true}),guideErrors=[];
 guide.on('pageerror',e=>guideErrors.push(e.message));
 await guide.goto('http://127.0.0.1:'+server.address().port+'/guide-fixture');
 await guide.locator('#simpleFile').setInputFiles(file);
 await guide.waitForFunction(()=>document.querySelector('#simpleStatus').textContent==='הניתוח הסתיים');
 assert.match(await guide.locator('#simpleSummary').innerText(),/סקוואט/);
 assert.equal(await guide.locator('#simpleGuideTools').isVisible(),true);
 await guide.locator('#simpleGuidePlay').click();
 await guide.waitForFunction(()=>document.querySelector('#simpleGuideTools').dataset.phase==='bottom');
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');const rep=document.querySelector('#simpleResults [data-rep]');return v.paused&&Math.abs(v.currentTime-Number(rep.dataset.bottomAt))<.08&&Math.abs(Number(rep.dataset.bottomAt)-1.4)<.08;}));
 await guide.waitForFunction(()=>{const v=document.querySelector('#simplePlayer');return !v.paused&&v.playbackRate===.5;});
 await guide.waitForFunction(()=>document.querySelector('#simpleGuideTools').dataset.phase==='summary');
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');const rep=document.querySelector('#simpleResults [data-rep]');return v.paused&&Math.abs(v.currentTime-Number(rep.dataset.ascentEnd))<.08&&Math.abs(Number(rep.dataset.ascentEnd)-2.6)<.08;}));
 await guide.waitForFunction(()=>document.querySelector('#simpleStatus').textContent==='הסקירה המודרכת הסתיימה');
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');return v.controls&&v.playbackRate===1;}));
 await guide.locator('#simpleGuidePlay').click();
 await guide.waitForFunction(()=>document.querySelector('#simpleGuideTools').dataset.phase==='bottom');
 await guide.locator('#simpleGuidePlay').click();
 assert.ok(await guide.evaluate(()=>{const v=document.querySelector('#simplePlayer');return v.paused&&v.controls&&v.playbackRate===1;}));
 if(await guide.locator('#simpleSave').isVisible()){
  const downloaded=guide.waitForEvent('download',{timeout:30000});await guide.locator('#simpleSave').click();
  const clip=await downloaded;assert.equal(await clip.failure(),null);assert.match(clip.suggestedFilename(),/DoctorCoach-Judge-annotated/);
  const path=await clip.path();assert.ok(path&&(await readFile(path)).length>1000);
 }
 assert.deepEqual(guideErrors,[]);await guide.close();
 console.log('PASS synthetic guided freeze, half-speed ascent, summary, stop and supported video export');
}finally{await browser?.close();await new Promise(r=>server.close(r));}

