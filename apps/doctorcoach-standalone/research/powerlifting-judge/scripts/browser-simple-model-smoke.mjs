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
const requests=new Set();
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname,asset=assets.get(path);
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
}finally{await browser?.close();await new Promise(r=>server.close(r));}

