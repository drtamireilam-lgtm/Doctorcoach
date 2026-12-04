/** Focused real application smoke for the six neuroanatomy tabs; only synthetic/local data. */
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {mkdir,writeFile,mkdtemp} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
const evidence=resolve(process.env.NEURO_EVIDENCE_DIR??join(tmpdir(),'dc-neuro-evidence'));
await mkdir(evidence,{recursive:true});
const fixture=await mkdtemp(join(tmpdir(),'dc-neuro-fixture-')),config=join(fixture,'wrangler.json');
await writeFile(config,JSON.stringify({name:'doctorcoach-neuro-local-tests',compatibility_date:'2026-10-14',d1_databases:[{binding:'DB',database_name:'site-creator-d1',database_id:'00000000-0000-4000-8000-000000000000',migrations_dir:resolve('drizzle')}]}));
const migrate=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','migrations','apply','DB','--local','--config',config,'--persist-to',resolve('.wrangler/state')],{encoding:'utf8',timeout:120000,env:{...process.env,CI:'true',WRANGLER_SEND_METRICS:'false',CLOUDFLARE_CF_FETCH_ENABLED:'false'}});
assert.equal(migrate.status,0,'Local synthetic migrations failed: '+migrate.stdout+migrate.stderr);
const port=37908,server=await createServer({server:{host:'127.0.0.1',port,strictPort:true}});
await server.listen();let browser,page;const errors=[],checks=[];
try{
 browser=await chromium.launch({executablePath:process.env.ANATOMY_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader','--ignore-gpu-blocklist']});
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'});page=await context.newPage();page.setDefaultTimeout(60000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.text().includes('Neural model load failed'))console.error(m.text());});page.on('response',r=>{if(r.status()>=500)errors.push(r.url()+' '+r.status());});
 for(const language of ['en','he']){
  const en=language==='en';await page.goto('http://127.0.0.1:'+port+'/?lang='+language+'#learn?neural=1',{waitUntil:'domcontentloaded'});
  await page.locator('[data-neural-graph="cervical"]').waitFor();
  for(const region of ['cervical','brachial','thoracic','lumbar','sacral']){await page.locator('[data-neural-region="'+region+'"]').click();await page.locator('[data-neural-graph="'+region+'"]').waitFor();}
  await page.locator('[data-neural-region="brachial"]').click();await page.locator('[data-neural-graph="brachial"]').waitFor();
  const atlasNerve=page.locator('[data-neural-nerve="axillary"]');await atlasNerve.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const atlasTap=await atlasNerve.evaluate(e=>{const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,scroll:scrollY,hash:location.hash};});await page.touchscreen.tap(atlasTap.x,atlasTap.y);const atlasPopup=page.locator('[data-neural-context-card]');await atlasPopup.waitFor();const atlasAfter=await atlasNerve.evaluate(e=>({scroll:scrollY,y:e.getBoundingClientRect().top+e.getBoundingClientRect().height/2}));assert.ok(Math.abs(atlasAfter.scroll-atlasTap.scroll)<16&&Math.abs(atlasAfter.y-atlasTap.y)<16,'2D nerve selection must retain the tapped element: '+JSON.stringify({atlasTap,atlasAfter}));assert.equal(await page.evaluate(()=>location.hash),atlasTap.hash);
  await atlasPopup.locator('[data-neuro-context-tab="injury"]').click();assert.match(await atlasPopup.innerText(),en?/abduction/:/הרחקת/);await atlasPopup.getByRole('button',{name:en?'Close nerve card':'סגור כרטיס עצב',exact:true}).click();
  await page.locator('[data-neuro-tab="sensory"]').click();const sensory=page.locator('[data-neuro-sensory]');await sensory.waitFor();await sensory.locator('[data-sensory-root="L5"]').click();assert.equal(await sensory.locator('[data-sensory-root="L5"]').getAttribute('aria-pressed'),'true');await sensory.screenshot({path:join(evidence,'sensory-'+language+'.png')});
  await sensory.getByRole('button',{name:en?'Peripheral nerves':'עצבים היקפיים',exact:true}).click();await sensory.locator('select').selectOption('ulnar');assert.ok(await sensory.locator('a[href*="nerve=ulnar"]').count());
  await page.locator('[data-neuro-tab="exam"]').click();const exam=page.locator('[data-neuro-exam]');await exam.waitFor();await exam.locator('[data-myotome="L4"]').click();assert.ok(await exam.locator('a[href*="nerve=deep-fibular"]').count());await exam.screenshot({path:join(evidence,'exam-'+language+'.png')});
  await page.locator('[data-neuro-tab="pathology"]').click();const pathology=page.locator('[data-neuro-pathology]');await pathology.waitFor();await pathology.locator('[data-pathology="acl"]').click();assert.equal(await pathology.locator('svg').count(),2);await pathology.screenshot({path:join(evidence,'pathology-'+language+'.png')});
  await page.locator('[data-neuro-tab="motion"]').click();const motion=page.locator('[data-neuro-motion]');await motion.waitFor();await motion.locator('[data-neuro-movement]').selectOption('elbow-extension');assert.ok(await motion.locator('a[href*="nerve=radial"]').count());await motion.screenshot({path:join(evidence,'motion-'+language+'.png')});
  await page.locator('[data-neuro-tab="3d"]').click();const neuro3d=page.locator('[data-neuro-3d]');await neuro3d.waitFor();await neuro3d.locator('[data-neuro-3d-select]').selectOption('Musculocutaneous nerve');
  await neuro3d.getByRole('button',{name:en?'Load 3D model':'טען את המודל',exact:true}).click();await page.waitForFunction(()=>['ready','error'].includes(document.querySelector('[data-neuro-3d]')?.getAttribute('data-status')??''));
  assert.equal(await neuro3d.getAttribute('data-status'),'ready','Actual compressed/decoded nerve asset must load');const canvas=neuro3d.locator('canvas');await canvas.waitFor();assert.equal(await page.locator('canvas').count(),1);await canvas.screenshot({path:join(evidence,'model-'+language+'.png')});
  await neuro3d.getByRole('button',{name:en?'Isolate nerve':'בודד עצב',exact:true}).click();await neuro3d.getByRole('button',{name:en?'Focus nerve':'התמקד בעצב',exact:true}).click();assert.ok(await neuro3d.locator('.neuro-context-stage [data-neuro-context-card]').count());
  const stage=neuro3d.locator('.neuro-3d-stage');
  await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.visibleNerves==='2');
  assert.equal(await stage.getAttribute('data-visible-muscles'),'0');assert.equal(await stage.getAttribute('data-visible-origins'),'30');
  await neuro3d.getByRole('button',{name:en?'Nerve + supplied muscles':'עצב + שרירים מעוצבבים',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.linkedMuscles==='6');
  assert.equal(await stage.getAttribute('data-partial-muscles'),'2');assert.equal(await stage.getAttribute('data-xray'),'true');
  await neuro3d.getByRole('button',{name:en?'X-ray context':'שקיפות עצמות ושרירים',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.xray==='false');
  await neuro3d.getByRole('button',{name:en?'X-ray context':'שקיפות עצמות ושרירים',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.xray==='true');
  await neuro3d.locator('[data-neuro-context-tab="muscle"]').click();assert.ok(await neuro3d.locator('[data-neuro-supplied-muscle="biceps-brachii"]').count());
  await neuro3d.locator('[data-neuro-supplied-muscle="biceps-brachii"]').getByRole('button',{name:en?'Show with nerve':'הצג עם העצב',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.visibleMuscles==='4');
  await neuro3d.getByRole('button',{name:en?'Show all supplied muscles again':'הצג שוב את כל השרירים המעוצבבים',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.visibleMuscles==='8');
  await canvas.screenshot({path:join(evidence,'musculocutaneous-'+language+'.png')});
  await neuro3d.locator('[data-neuro-3d-select]').selectOption('Axillary nerve');await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.linkedMuscles==='8');
  assert.equal(await stage.getAttribute('data-partial-muscles'),'0');await neuro3d.locator('[data-neuro-context-tab="muscle"]').click();assert.ok(await neuro3d.locator('[data-neuro-supplied-muscle="deltoid"]').count());
  await neuro3d.getByRole('button',{name:en?'Focus nerve':'התמקד בעצב',exact:true}).click();await canvas.screenshot({path:join(evidence,'axillary-'+language+'.png')});
  const popup=neuro3d.locator('.neuro-context-stage [data-neuro-context-card]');await popup.waitFor();
  const hash=await page.evaluate(()=>location.hash);
  await popup.locator('[data-neuro-context-tab="origin"]').click();assert.match(await popup.innerText(),/C5/);
  await popup.locator('[data-neuro-context-tab="injury"]').click();assert.match(await popup.innerText(),en?/abduction/:/הרחקת/);
  assert.equal(await page.evaluate(()=>location.hash),hash);assert.equal(await popup.locator('a').count(),0);
  await popup.locator('[data-neuro-context-tab="muscle"]').click();
  await popup.getByRole('button',{name:en?'Close nerve card':'סגור כרטיס עצב',exact:true}).click();assert.equal(await popup.count(),0);
  await neuro3d.getByRole('button',{name:en?'Nerve information':'מידע על העצב',exact:true}).click();await popup.waitFor();
  const containment=await page.evaluate(()=>{const s=document.querySelector('.neuro-context-stage').getBoundingClientRect(),p=document.querySelector('[data-neuro-context-card]').getBoundingClientRect();return p.left>=s.left&&p.right<=s.right&&p.top>=s.top&&p.bottom<=s.bottom;});assert.ok(containment,'popup remains inside the stage');
  await stage.screenshot({path:join(evidence,'context-'+language+'.png')});
  // Re-open through actual model raycasting, not by invoking a React handler.
  await neuro3d.getByRole('button',{name:en?'Nerves only':'עצבים בלבד',exact:true}).click();
  await neuro3d.getByRole('button',{name:en?'Spinal cord & roots':'חוט שדרה ושורשים',exact:true}).click();
  await neuro3d.locator('select').nth(1).selectOption('right');
  await neuro3d.getByRole('button',{name:en?'Focus nerve':'התמקד בעצב',exact:true}).click();
  await popup.getByRole('button',{name:en?'Close nerve card':'סגור כרטיס עצב',exact:true}).click();
  await stage.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.anchorVisible==='true');
  const tap=await stage.evaluate(e=>{const r=e.getBoundingClientRect();return {x:r.left+Number(e.dataset.anchorX)*r.width,y:r.top+Number(e.dataset.anchorY)*r.height,scroll:window.scrollY};});
  await page.touchscreen.tap(tap.x,tap.y);await popup.waitFor();assert.equal(await page.evaluate(()=>location.hash),hash);assert.ok(Math.abs(await page.evaluate(()=>scrollY)-tap.scroll)<2,'nerve tap must not scroll the page');
  await neuro3d.locator('select').nth(1).selectOption('both');await neuro3d.getByRole('button',{name:en?'Spinal cord & roots':'חוט שדרה ושורשים',exact:true}).click();

  await neuro3d.getByRole('button',{name:en?'Nerves only':'עצבים בלבד',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.visibleMuscles==='0');
  await neuro3d.getByRole('button',{name:en?'Spinal cord & roots':'חוט שדרה ושורשים',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.visibleOrigins==='0');
  await neuro3d.getByRole('button',{name:en?'Spinal cord & roots':'חוט שדרה ושורשים',exact:true}).click();
  await neuro3d.locator('[data-neuro-3d-select]').selectOption('');await page.waitForFunction(()=>document.querySelector('.neuro-3d-stage')?.dataset.visibleNerves==='36');
  await neuro3d.getByRole('button',{name:en?'Reset view':'איפוס תצוגה',exact:true}).click();await canvas.screenshot({path:join(evidence,'roots-'+language+'.png')});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.locator('[data-neuro-tab="atlas"]').click();await page.locator('[data-neural-graph="cervical"]').waitFor();assert.equal(await page.locator('canvas').count(),0);checks.push(language+' five educational modules, linked atlas, verified 3D load, isolation, camera and disposal');
  await page.goto('http://127.0.0.1:'+port+'/?lang='+language+'#learn',{waitUntil:'domcontentloaded'});
  const sports=page.locator('[data-model-id="detailed"]');await sports.locator('canvas').waitFor();assert.equal(await sports.locator('[data-detailed-neural-toolbar]').count(),0);assert.notEqual(await sports.locator('.anatomy-model-canvas').getAttribute('data-neural-loaded'),'true');
  await sports.locator('[data-atlas-preset="muscles"]').click();await page.waitForFunction(()=>{const d=document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset;return Number(d?.baseVisibleMuscles)>0&&d.baseVisibleBones==='0';});
  await sports.locator('[data-peel-superficial]').click();assert.equal(await sports.locator('[data-peel-superficial]').getAttribute('aria-pressed'),'true');await sports.locator('[data-peel-superficial]').click();
  await sports.getByRole('combobox',{name:en?'Select structure':'בחירת מבנה',exact:true}).selectOption('detail-acromial-part-of-right-deltoid');
  const localNerve=sports.locator('[data-muscle-nerve="Axillary nerve"]');await localNerve.waitFor();const muscleHash=await page.evaluate(()=>location.hash);
  await localNerve.click();await page.waitForFunction(()=>{const d=document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset;return d?.neuralSelection==='Axillary nerve'&&d.neuralNerves==='1'&&d.neuralRoots==='0'&&Number(d.neuralLinkedMuscles)>0&&d.neuralBodyMeshes===d.neuralLinkedMuscles;});
  assert.equal(await page.evaluate(()=>location.hash),muscleHash);assert.equal(await sports.locator('[data-detailed-neural-toolbar]').count(),0);await sports.locator('[data-muscle-nerve-path]').click();const musclePathCard=sports.locator('[data-detailed-neural-card]');await musclePathCard.locator('[data-nerve-function]').waitFor();assert.match(await musclePathCard.innerText(),en?/abduction/:/הרחקת/);await musclePathCard.getByRole('button',{name:en?'Close nerve card':'סגור כרטיס עצב',exact:true}).click();await sports.locator('[data-hide-muscle-nerve]').click();
  await page.waitForFunction(()=>document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset.neuralEnabled==='false');
  await sports.locator('[data-atlas-preset="bones"]').click();await page.waitForFunction(()=>{const d=document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset;return d?.baseVisibleMuscles==='0'&&Number(d.baseVisibleBones)>0;});
  await sports.locator('[data-atlas-preset="model"]').click();
  await sports.locator('[data-tendon-toggle]').click();
  const surface=sports.locator('.anatomy-model-canvas');await page.waitForFunction(()=>document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset.tendonMarkers==='16');
  await sports.locator('[data-tendon-select]').selectOption('supraspinatus:right');const tendonCard=sports.locator('[data-tendon-context]');await tendonCard.waitFor();
  assert.match(await tendonCard.innerText(),en?/greater tubercle/:/הגבשושית הגדולה/);await tendonCard.locator('[data-tendon-tab="load"]').click();assert.match(await tendonCard.innerText(),en?/overhead/:/מעל הראש/);
  await tendonCard.locator('[data-tendon-tab="injury"]').click();assert.match(await tendonCard.innerText(),en?/rehabilitation/i:/שיקום/);
  await sports.locator('[data-tendon-select]').selectOption('achilles:right');
  await page.waitForFunction(()=>document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset.tendonGeometry==='detail-right-calcaneal-tendon');
  await sports.getByRole('button',{name:en?'Focus attachment':'התמקד באזור האחיזה',exact:true}).click();await tendonCard.getByRole('button',{name:en?'Close tendon card':'סגור כרטיס גיד',exact:true}).click();
  await surface.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));const tendonTap=await surface.evaluate(e=>{const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,scroll:scrollY,hash:location.hash};});
  await page.touchscreen.tap(tendonTap.x,tendonTap.y);await tendonCard.waitFor();assert.equal(await page.evaluate(()=>location.hash),tendonTap.hash);assert.ok(Math.abs(await page.evaluate(()=>scrollY)-tendonTap.scroll)<16,'Tendon tap must not jump to details');
  await sports.locator('.anatomy-viewer-stage').screenshot({path:join(evidence,'sport-tendons-'+language+'.png')});
  await sports.locator('[data-tendon-toggle]').click();await page.waitForFunction(()=>document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset.tendonMode===undefined);assert.equal(await tendonCard.count(),0);checks.push(language+' sports tendon layer, source Achilles, training/rehab card, real model touch and local exit');
  const integratedHash=await page.evaluate(()=>location.hash);
  await sports.locator('[data-detailed-neural-toggle]').click();
  await page.waitForFunction(()=>{const d=document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset;return d?.neuralNerves==='36'&&d?.neuralRoots==='30'&&d.neuralBodyMeshes==='0';});
  assert.equal(await sports.locator('canvas').count(),1);assert.equal(await page.evaluate(()=>location.hash),integratedHash);
  await sports.locator('[data-detailed-neural-select]').selectOption('Axillary nerve');const nerveCard=sports.locator('[data-detailed-neural-card]');await nerveCard.waitFor();
  await nerveCard.locator('[data-detailed-neural-tab="origin"]').click();assert.match(await nerveCard.innerText(),/C5/);
  await nerveCard.locator('[data-detailed-neural-tab="injury"]').click();assert.match(await nerveCard.innerText(),en?/abduction/:/הרחקת/);
  await nerveCard.locator('[data-detailed-neural-tab="muscle"]').click();await nerveCard.locator('[data-detailed-neural-muscle="deltoid"]').getByRole('button',{name:en?'Show muscle with nerve':'הצג את השריר עם העצב'}).click();
  await page.waitForFunction(()=>{const d=document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset;return d?.neuralNerves==='2'&&Number(d.neuralLinkedMuscles)>0&&d.neuralContext==='related';});
  await sports.locator('[data-neural-advanced] summary').click();
  await sports.getByRole('button',{name:en?'Nerves only':'עצבים בלבד',exact:true}).click();
  await sports.locator('[data-detailed-neural-side]').selectOption('right');await page.waitForFunction(()=>{const d=document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset;return d?.neuralNerves==='1'&&d.neuralLinkedMuscles==='0'&&d.neuralContext==='none';});
  await sports.getByRole('button',{name:en?'Focus nerve':'התמקד בעצב',exact:true}).click();
  await nerveCard.getByRole('button',{name:en?'Close nerve card':'סגור כרטיס עצב',exact:true}).click();
  await surface.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await page.waitForFunction(()=>document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset.neuralAnchorVisible==='true');
  const nerveTap=await surface.evaluate(e=>{const r=e.getBoundingClientRect();return {x:r.left+Number(e.dataset.neuralAnchorX)*r.width,y:r.top+Number(e.dataset.neuralAnchorY)*r.height,scroll:scrollY};});
  await page.touchscreen.tap(nerveTap.x,nerveTap.y);await nerveCard.waitFor();assert.equal(await page.evaluate(()=>location.hash),integratedHash);assert.ok(Math.abs(await page.evaluate(()=>scrollY)-nerveTap.scroll)<16);
  await nerveCard.locator('[data-detailed-neural-tab="muscle"]').click();await nerveCard.locator('[data-detailed-neural-muscle="deltoid"]').getByRole('button',{name:en?'Show muscle with nerve':'הצג את השריר עם העצב'}).click();
  await sports.locator('.anatomy-viewer-stage').screenshot({path:join(evidence,'integrated-large-neural-'+language+'.png')});
  const allNerveValues=await sports.locator('[data-detailed-neural-select] option').evaluateAll(opts=>opts.map(o=>o.value).filter(Boolean));
  assert.equal(allNerveValues.length,18);
  const pathways=new Set(),functions=new Set();
  for(const name of allNerveValues){
   await sports.locator('[data-detailed-neural-select]').selectOption(name);
   await nerveCard.locator('[data-nerve-pathway]').waitFor();
   assert.equal(await nerveCard.locator('[data-nerve-pathway]').getAttribute('data-nerve-pathway'),name);
   pathways.add(await nerveCard.locator('[data-nerve-route]').innerText());functions.add(await nerveCard.locator('[data-nerve-function]').innerText());
   await nerveCard.locator('[data-nerve-show-path]').click();
   await page.waitForFunction(name=>{const d=document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset;return d?.neuralSelection===name&&d.neuralNerves==='1'&&d.neuralRoots==='0'&&d.neuralBodyMeshes==='0';},name);
   assert.equal(await page.evaluate(()=>location.hash),integratedHash);
  }
  assert.equal(pathways.size,18);assert.equal(functions.size,18);
  // Actual small-nerve taps from an isolated, focused source mesh, not a React handler.
  for(const name of ['Median nerve','Ulnar nerve','Suprascapular nerve','Deep fibular nerve']){
   await sports.locator('[data-detailed-neural-select]').selectOption(name);
   await nerveCard.getByRole('button',{name:en?'Close nerve card':'סגור כרטיס עצב',exact:true}).click();
   await sports.getByRole('button',{name:en?'Focus nerve':'התמקד בעצב',exact:true}).click();
   await surface.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
   await page.waitForFunction(()=>document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset.neuralAnchorVisible==='true');
   const point=await surface.evaluate(e=>{const r=e.getBoundingClientRect();return {x:r.left+Number(e.dataset.neuralAnchorX)*r.width,y:r.top+Number(e.dataset.neuralAnchorY)*r.height};});
   await page.touchscreen.tap(point.x,point.y);await nerveCard.locator('[data-nerve-pathway]').waitFor();
   assert.equal(await nerveCard.locator('[data-nerve-pathway]').getAttribute('data-nerve-pathway'),name);
  }
  checks.push(language+' all 18 nerves: distinct route and function, isolated 3D path, 4 small-nerve touch picks');
  await sports.locator('[data-detailed-neural-toggle]').click();await page.waitForFunction(()=>document.querySelector('[data-model-id="detailed"] .anatomy-model-canvas')?.dataset.neuralEnabled==='false');assert.equal(await nerveCard.count(),0);assert.equal(await sports.locator('canvas').count(),1);checks.push(language+' one large atlas, registered nerves, source roots, linked muscles, separate layer presets, muscle-first reveal and actual local nerve touch');


 }
 assert.deepEqual(errors,[]);await writeFile(join(evidence,'neuro-browser.json'),JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks,errors}));
}catch(error){console.error(error);if(page){console.error((await page.locator('body').innerText()).slice(0,5000));await page.screenshot({path:join(evidence,'failure.png'),fullPage:true}).catch(()=>{});}process.exitCode=1;}finally{await browser?.close();await server.close();process.exit(process.exitCode??0);}
