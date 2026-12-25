import {chromium} from '@playwright/test';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const html=await readFile(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url));
const file=process.argv[2];if(!file)throw Error('Pass a synthetic video fixture path');
const server=createServer((req,res)=>{res.setHeader('content-type','text/html;charset=utf-8');res.end(html);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,executablePath:process.env.DC_CHROMIUM||undefined,args:['--no-sandbox']});
try{
 for(const width of [320,390,1280]){
 const page=await browser.newPage({viewport:{width,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/pose-assets/model.task', route=>route.abort());
 await page.goto(origin);assert.equal(await page.locator('#simpleJudge').isVisible(),true);assert.equal(await page.locator('#researchWorkspace').isVisible(),false);assert.equal(await page.locator('[for=simpleFile]').isVisible(),true);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.locator('#simpleFile').setInputFiles(file);await page.waitForFunction(()=>document.querySelector('#simplePlayer').readyState>=2);await page.waitForFunction(()=>document.querySelector('#simpleStatus').textContent==='הניתוח הסתיים');assert.equal(await page.locator('#simpleResults').isVisible(),true);assert.equal(await page.locator('#simpleVerdict').innerText(),'אין מספיק תצפיות לקביעת שיפוט');assert.match(await page.locator('#simpleChecks').innerText(),/זיהוי הגוף לא זמין/);assert.equal(await page.locator('#simpleGuideTools').isVisible(),false);assert.equal(await page.locator('#simpleFile').isEnabled(),true);assert.deepEqual(errors,[]);
 await page.goto(origin+'/?advanced=1');assert.equal(await page.locator('#researchWorkspace').isVisible(),true);await page.locator('#language').click();await page.locator('#videoFile').setInputFiles(file);await page.waitForFunction(()=>document.querySelector('#player').readyState>=2);
 const video=page.locator('#player'),tap=async(mode,x,y)=>{await page.locator('#'+mode).click();await video.scrollIntoViewIfNeeded();const r=await video.boundingBox();await video.dispatchEvent('click',{clientX:r.x+x*r.width,clientY:r.y+y*r.height});};
 const mark=async(hip,knee)=>{await tap('knee',.7,knee);await tap('hip',.4,hip);await page.locator('#depthEvidence').check();};
 await mark(.68,.55);
 await page.locator('#depthOverlay').waitFor({state:'visible'});assert.equal(await page.locator('#depthKneeLine').getAttribute('hidden'),null);await page.locator('#depthHipDot').waitFor({state:'visible'});
 assert.equal(await page.locator('#depthResult').getAttribute('data-depth-result'),'below');assert.equal(await page.locator('#depthKneeLine').getAttribute('y1'),await page.locator('#depthKneeLine').getAttribute('y2'));
 assert.ok(Number(await page.locator('#depthHipDot').getAttribute('cy'))>Number(await page.locator('#depthKneeLine').getAttribute('y1')));
 assert.equal(await page.locator('#depthHipDot').getAttribute('r'),'5');
 await video.evaluate(v=>v.currentTime=1.5);await page.waitForFunction(()=>!document.querySelector('#player').seeking&&Math.abs(document.querySelector('#player').currentTime-1.5)<.02);
 assert.equal(await page.locator('#depthOverlay').isVisible(),false);await mark(.40,.55);assert.equal(await page.locator('#depthResult').getAttribute('data-depth-result'),'above');
 await page.locator('#depthSavedSelect').selectOption('0');await page.locator('#depthSavedGo').click();await page.waitForFunction(()=>!document.querySelector('#player').seeking&&document.querySelector('#depthResult').dataset.depthResult==='below');
 await page.locator('#depthEvidence').uncheck();assert.equal(await page.locator('#depthResult').getAttribute('data-depth-result'),'indeterminate');await page.locator('#depthEvidence').check();assert.equal(await page.locator('#depthResult').getAttribute('data-depth-result'),'below');
 await video.evaluate(v=>v.play());await page.waitForFunction(()=>document.querySelector('#depthOverlay').hasAttribute('hidden'));await video.evaluate(v=>v.pause());
 await page.locator('[data-lift=bench]').click();assert.equal(await page.locator('#depthPanel').isVisible(),false);assert.deepEqual(errors,[]);await page.close();console.log('PASS squat depth overlay',width);
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
