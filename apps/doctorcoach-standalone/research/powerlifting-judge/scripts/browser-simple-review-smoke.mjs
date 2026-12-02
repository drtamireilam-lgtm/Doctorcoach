import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const html=await readFile(new URL('../dist/DoctorCoach-Powerlifting-Judge.html',import.meta.url));
const fixture=process.argv[2];if(!fixture)throw Error('Video fixture required');
const server=createServer((req,res)=>{if(req.url!=='/'){res.writeHead(404);res.end();return;}res.setHeader('content-type','text/html;charset=utf-8');res.end(html);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
try{
 for(const [width,english] of [[320,false],[390,true],[1280,true]]){
  const page=await browser.newPage({viewport:{width,height:850}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port);if(english)await page.locator('#language').click();
  assert.equal(await page.locator('#advancedReview').getAttribute('open'),null);
  for(const lift of ['squat','bench','deadlift']){
   await page.locator('[data-lift='+lift+']').click();await page.locator('#videoFile').setInputFiles(fixture);
   await page.waitForFunction(()=>document.querySelector('video').readyState>=2);
   const rows=page.locator('.simple-row');const count=lift==='squat'?3:4;assert.equal(await rows.count(),count);assert.equal(await page.locator('.simple-state[data-state=unknown]').count(),count);
   assert.equal(await page.locator('#simpleAnalyze').isVisible(),true);assert.equal(await page.locator('#simpleSkeleton').isVisible(),true);
   assert.equal(await page.locator('#simpleTracking').getAttribute('open'),null);
   assert.equal(await page.locator('#posePanel').isVisible(),false);
   assert.equal(await page.locator('#benchReview').isVisible(),lift==='bench');
   assert.equal(await page.locator('#deadliftReview').isVisible(),lift==='deadlift');
   if(lift==='deadlift'){
    await page.locator('#deadliftReview').evaluate(el=>el.open=true);await page.locator('#deadliftCapture').click();
    const cv=page.locator('#deadliftCanvas'),box=await cv.boundingBox();assert.ok(box&&box.width>0);
    const mark=async(key,x,y)=>{await page.locator('[data-dl-mark="'+key+'"]').click();await cv.click({position:{x:box.width*x,y:box.height*y}})};
    await mark('bar',.6,.65);await mark('deltoid',.45,.25);
    await page.locator('#deadliftFacing').selectOption('right');await page.locator('#deadliftFinish').check();await page.locator('#deadliftSide').check();
    assert.equal(await page.locator('#deadliftSave').isDisabled(),true);
    await page.locator('#deadliftVisible').check();await page.locator('#deadliftSave').click();
    assert.equal(await rows.nth(2).locator('.simple-state').getAttribute('data-state'),'pass');
   }
   if(lift==='bench'){
    await page.locator('#benchReview').evaluate(el=>el.open=true);
    await page.locator('#benchCapture').click();
    const cv=page.locator('#benchCanvas'),box=await cv.boundingBox();assert.ok(box&&box.width>0);
    const mark=async(key,x,y)=>{await page.locator('[data-bench-mark="'+key+'"]').click();await cv.click({position:{x:box.width*x,y:box.height*y}})};
    await mark('left:shoulder',.35,.4);await mark('left:elbow',.4,.55);
    await page.locator('#benchBottom').check();await page.locator('#benchLevel').check();await page.locator('#benchLeft').check();await page.locator('#benchSave').click();
    assert.equal(await rows.nth(1).locator('.simple-state').getAttribute('data-state'),'unknown');
    await mark('right:shoulder',.65,.4);await mark('right:elbow',.7,.55);
    await page.locator('#benchRight').check();await page.locator('#benchSave').click();
    assert.equal(await rows.nth(1).locator('.simple-state').getAttribute('data-state'),'pass');
   }

   await rows.first().locator('summary').click();await rows.first().locator('.simple-verdicts button').first().click();assert.equal(await rows.first().locator('.simple-state').getAttribute('data-state'),'pass');
   await rows.nth(1).locator('summary').click();await rows.nth(1).locator('.simple-verdicts button').nth(1).click();assert.equal(await rows.nth(1).locator('.simple-state').getAttribute('data-state'),'fail');
   assert.equal(await page.locator('.simple-light[data-light=red]').count(),1);
   await page.locator('#simpleAddRep').click();
   await page.locator('video').evaluate(v=>v.currentTime=1.5);
   await page.waitForFunction(()=>!document.querySelector('video').seeking);
   await page.locator('#simpleAddRep').click();
   assert.equal(await page.locator('.simple-score').count(),2);assert.equal(await page.locator('.simple-light[data-light=pending]').count(),1);
   await page.locator('.simple-score').first().click();assert.equal(await rows.nth(1).locator('.simple-state').getAttribute('data-state'),'fail');
   await page.locator('#simpleFaultDetails').evaluate(el=>el.open=true);await page.locator('#simpleCommandMode').check();
   await page.locator('[data-fault=commands] input').check();assert.equal(await page.locator('.simple-score').first().locator('.simple-reason[data-color=yellow]').count()>=1,true);
   await page.locator('.simple-score').nth(1).click();assert.equal(await page.locator('#simpleCommandMode').isChecked(),false);
   for(let i=0;i<count;i++){await rows.nth(i).locator('summary').click();await rows.nth(i).locator('.simple-verdicts button').first().click();}
   await page.locator('#simpleAllChecked').check();assert.equal(await page.locator('.simple-light[data-light=white]').count(),1);
   if(lift==='squat'){
    await page.locator('#simpleSkeleton').click();await page.waitForFunction(()=>document.querySelector('#simpleStop').hidden&&!document.querySelector('#simpleAnalyze').disabled);
    assert.equal(await page.locator('#simpleSkeleton').getAttribute('aria-pressed'),'false');assert.equal(await page.locator('#poseOverlay').isVisible(),false);
   }
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true);
  }
  assert.deepEqual(errors,[]);await page.close();console.log('PASS simple review',width,english?'EN':'HE');
 }
}finally{await browser.close();await new Promise(r=>server.close(r));}
