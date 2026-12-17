import {checkLocalDictationRecovery} from './local-dictation-recovery.mjs';
// Real ProgramBuilder + disposable synthetic coach draft store. No real accounts, LAB or provider calls.
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile,readFile,rm,realpath} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium,webkit} from '@playwright/test';
import {platform,coach,client} from '../tests/platform-db.mjs';
import {coachDraftStore} from '../lib/coach-drafts.ts';
import {muscleFor} from '../lib/anatomy-catalog.ts';
const cleanup=[],f=platform({after:fn=>cleanup.push(fn)});await f.connect();const drafts=coachDraftStore(f.db,f.care);
const he=JSON.parse(await readFile('lib/locales/he.json','utf8')),en=JSON.parse(await readFile('lib/locales/en.json','utf8')),translations=new Map(he.map((s,i)=>[s,en[i]]));
const runtime=resolve('.sites-runtime');await mkdir(runtime,{recursive:true});const fixture=await mkdtemp(join(runtime,'program-editor-ux-')),evidence=resolve(process.env.DC_EDITOR_EVIDENCE??join(runtime,'program-editor-ux-evidence'));await mkdir(evidence,{recursive:true});
const css=[...(await readFile('app/layout.tsx','utf8')).matchAll(/import '\.\/(.+\.css)';/g)].map(m=>`import '../../app/${m[1]}';`).join('');
await writeFile(join(fixture,'index.html'),'<html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
await writeFile(join(fixture,'main.tsx'),`import React from 'react';import{createRoot}from'react-dom/client';import{ProgramBuilder}from'../../components/care-workspace';import{LanguageProvider}from'../../components/language-provider';${css}createRoot(document.getElementById('root')).render(<LanguageProvider><main style={{maxWidth:1000,margin:'auto',padding:12}}><ProgramBuilder clientId="client" clientName="Synthetic" reload={()=>{}}/><a data-testid="leave" href="#synthetic-other">Leave synthetic editor</a></main></LanguageProvider>);`);
const server=await createServer({configFile:false,define:{'process.env.NEXT_PUBLIC_DC_ANATOMY_TARGET':JSON.stringify('local-development')},resolve:{alias:{'@':resolve('.')}},root:fixture,cacheDir:join(fixture,'cache'),publicDir:resolve('public'),plugins:[react()],server:{watch:null,host:'127.0.0.1',port:37881,strictPort:true,fs:{allow:[resolve('.'),await realpath('node_modules')]}}});
let browser;const results=[],errors=[];
try{await server.listen();browser=process.env.DC_EDITOR_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.DC_CHROMIUM??'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
for(const language of ['he','en'])for(const width of (process.env.DC_EDITOR_WIDTHS??'320,390,430,768,1363').split(',').map(Number)){
 const current=await drafts.get(coach,client.userId);if(current.draft)await drafts.save(coach,client.userId,{action:'discard',version:current.version});
 const context=await browser.newContext({viewport:{width,height:936},reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(30000);page.on('pageerror',e=>errors.push(e.message));let failSave=false,publicationWrites=0,draftWrites=0;
 await context.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!=='http://127.0.0.1:37881')return route.abort();if(!url.pathname.startsWith('/api/'))return route.continue();try{let value={};if(url.pathname==='/api/care/draft'){if(req.method()==='GET')value=await drafts.get(coach,client.userId);else {const body=req.postDataJSON();if(body.action==='save'){draftWrites++;if(failSave){failSave=false;return route.fulfill({status:503,json:{error:'Synthetic save unavailable'}});}}value=await drafts.save(coach,client.userId,body);}}else if(url.pathname==='/api/exercises')value={items:[],assigned:[]};else if(url.pathname==='/api/program-templates')value={templates:[]};else if(url.pathname==='/api/import-mappings')value={items:[]};else if(req.method()!=='GET'){publicationWrites++;return route.fulfill({status:503,json:{error:'No publication allowed in synthetic UX check'}});}return route.fulfill({json:value});}catch(e){return route.fulfill({status:e.status??500,json:{error:e.message}});}});
 const t=(h,e)=>language==='he'?h:e,label=h=>language==='he'?h:translations.get(h)??h;
 await page.goto('http://127.0.0.1:37881/?lang='+language,{waitUntil:'domcontentloaded',timeout:90000});await page.locator(`html[lang="${language}"]`).waitFor();
 await page.getByLabel(label('שם התוכנית'),{exact:true}).fill('Synthetic mobile program');
 if(process.env.DC_PROGRAM_VOICE_ONLY==='1'){
  const btn=page.locator('[data-program-voice-open]'),entry=page.locator('[data-program-voice-transcript]'),start=page.locator('[data-program-voice-start]'),review=page.locator('[data-program-voice-review]'),save=page.locator('[data-program-import-save]'),confirm=page.locator('[data-program-import-confirm]');
  const text=t('יום ראשון. לחיצת חזה במוט, ארבעה סטים, שמונה חזרות, RPE 8, מנוחה שתי דקות. יום שני. סקוואט, שלושה סטים, שש עד שמונה חזרות, RPE 7, משקל 60 ק״ג.','Sunday. Barbell bench press, four sets, eight reps, RPE 8, rest two minutes. Monday. Squat, three sets, six to eight reps, RPE 7, weight 60 kg.');
  await page.evaluate(transcript=>{window.voiceCalls={start:0,stop:0,abort:0};class LocalSpeech{processLocally=false;static async available(opts){return opts.processLocally===true?'available':'unavailable';}start(){if(!this.processLocally)throw Error('remote recognition forbidden');window.voiceCalls.start++;this.onresult?.({resultIndex:0,results:[{isFinal:true,0:{transcript}},{isFinal:false,0:{transcript:'discarded interim'}}]});}stop(){window.voiceCalls.stop++;this.onend?.();}abort(){window.voiceCalls.abort++;}}Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:LocalSpeech});},text);
  await btn.click();await entry.waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
   if(width===390)await checkLocalDictationRecovery(page,'program-voice',language);
  await start.click();await page.waitForFunction(s=>document.querySelector('[data-program-voice-transcript]')?.value===s,text);assert.equal(await review.isDisabled(),true);await start.click();await review.click();await page.locator('[data-program-voice-preview]').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.voiceCalls),{start:1,stop:1,abort:0});assert.equal((await drafts.get(coach,client.userId)).draft?.items?.length??0,0);assert.equal(await save.isDisabled(),true);await confirm.check();await save.click();
  await page.waitForFunction(()=>!document.querySelector('[data-program-voice-preview]'));
  let saved=await drafts.get(coach,client.userId);assert.equal(saved.draft.items.length,2);assert.equal(saved.draft.items[0].sets,4);assert.equal(saved.draft.items[0].reps,8);assert.equal(saved.draft.items[0].targetRpe,8);assert.equal(saved.draft.items[0].restSeconds,120);assert.equal(saved.draft.items[0].dayId,'1');assert.equal(saved.draft.items[1].dayId,'2');assert.equal(saved.draft.items[1].repsMax,8);assert.equal(saved.draft.items[1].weight,60);const preservedTitle=saved.draft.title,firstId=saved.draft.items[0].occurrenceId,secondId=saved.draft.items[1].occurrenceId;
  await page.evaluate(()=>{class LegacySpeech{start(){window.voiceCalls.start++;}}Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:LegacySpeech});Object.defineProperty(window,'webkitSpeechRecognition',{configurable:true,value:LegacySpeech});});
  await btn.click();await start.click();await page.locator('[data-program-voice-input] [role=status]').filter({hasText:t('אינו זמין','unavailable')}).waitFor();assert.equal(await page.evaluate(()=>window.voiceCalls.start),1);
  await entry.fill(t('יום ראשון. חתירה עם משקולת, 3 סטים, 10 חזרות, RPE 7.','Sunday. Dumbbell row, 3 sets, 10 reps, RPE 7.'));await review.click();await page.locator('[data-program-voice-preview]').waitFor();assert.equal(await page.locator('[data-program-voice-mode]').inputValue(),'append');
  await confirm.check();await save.click();await page.waitForFunction(()=>!document.querySelector('[data-program-voice-preview]'));saved=await drafts.get(coach,client.userId);assert.equal(saved.draft.items.length,3);assert.equal(saved.draft.title,preservedTitle);assert.equal(saved.draft.items[0].occurrenceId,firstId);assert.equal(saved.draft.items[1].occurrenceId,secondId);assert.equal(new Set(saved.draft.items.map(i=>i.occurrenceId)).size,3);const thirdId=saved.draft.items[2].occurrenceId;
  await btn.click();await entry.fill(t('יום ראשון. לחיצת חזה במוט, 5 סטים, 6 חזרות, RPE 8.','Sunday. Barbell bench press, 5 sets, 6 reps, RPE 8.'));await review.click();await page.locator('[data-program-voice-mode]').selectOption('replace-exercise');await page.locator('[data-program-voice-target]').selectOption(firstId);await confirm.check();assert.equal(await save.isDisabled(),true);await page.locator('[data-program-import-replace]').check();await save.click();await page.waitForFunction(()=>!document.querySelector('[data-program-voice-preview]'));saved=await drafts.get(coach,client.userId);assert.equal(saved.draft.items.length,3);assert.equal(saved.draft.items[0].sets,5);assert.equal(saved.draft.items[0].reps,6);assert.equal(saved.draft.items[0].occurrenceId,firstId);assert.equal(saved.draft.items[1].occurrenceId,secondId);assert.equal(saved.draft.items[2].occurrenceId,thirdId);assert.equal(saved.draft.title,preservedTitle);assert.equal(publicationWrites,0);
  // Failed save must not duplicate a locally appended occurrence.
  await btn.click();await entry.fill(t('יום ראשון. סקוואט 3 סטים 8 חזרות RPE 7.','Sunday. Squat 3 sets 8 reps RPE 7.'));await review.click();await confirm.check();failSave=true;await save.click();await page.waitForFunction(()=>!document.querySelector('[data-program-voice-preview]'));await page.getByRole('button',{name:t('ניסיון שמירה נוסף','Retry saving draft'),exact:true}).click();await page.locator('.program-draft-status').filter({hasText:t('הטיוטה נשמרה','draft was saved')}).waitFor();saved=await drafts.get(coach,client.userId);assert.equal(saved.draft.items.length,4);assert.equal(new Set(saved.draft.items.map(i=>i.occurrenceId)).size,4);assert.equal(publicationWrites,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);results.push({language,width,localRecognition:true,fallback:true,append:true,replaceOne:true,saveRetry:true,publicationWrites});console.log('PASS program voice dictation',language,width);await context.close();continue;
 }
 const days=page.locator('[data-program-day]'),parts=page.locator('[data-program-part]');assert.equal(await days.count(),7);assert.equal(await parts.count(),3);assert.equal(await days.first().getAttribute('aria-pressed'),'true');await days.nth(1).click();assert.equal(await days.nth(1).getAttribute('aria-pressed'),'true');await parts.first().click();assert.equal(await parts.first().getAttribute('aria-pressed'),'true');assert.match(await page.locator('.coach-exercise-picker > summary').innerText(),language==='he'?/חימום/:/Warmup/);await days.first().click();await parts.nth(1).click();assert.equal(await parts.nth(1).getAttribute('aria-pressed'),'true');await page.locator('.program-day-overview').screenshot({path:join(evidence,`session-navigator-${language}-${width}.png`)});

 const picker=page.locator('.coach-exercise-picker');await page.getByRole('button',{name:t('חיפוש והוספת תרגילים','Find and add exercises'),exact:true}).click();const search=picker.locator('input[type=search]');assert.equal(await search.evaluate(input=>input===document.activeElement),true,'Add shortcut must focus its local search');await picker.getByRole('combobox',{name:t('שריר לפי המיפוי האנטומי','Muscle by anatomy mapping'),exact:true}).click();await page.getByRole('option',{name:t(muscleFor('rectus-femoris').name,muscleFor('rectus-femoris').en),exact:true}).click();await picker.getByRole('combobox',{name:label('ציוד'),exact:true}).click();await page.getByRole('option',{name:t('מכונה','Machine'),exact:true}).click();await search.fill('Leg Press');await picker.getByRole('checkbox').first().check();await picker.getByRole('combobox',{name:t('שריר לפי המיפוי האנטומי','Muscle by anatomy mapping'),exact:true}).click();await page.getByRole('option',{name:t('כל השרירים הממופים','All mapped muscles'),exact:true}).click();await picker.getByRole('combobox',{name:label('ציוד'),exact:true}).click();await page.getByRole('option',{name:t('כל הציוד','All equipment'),exact:true}).click();await search.fill('goblet');await picker.getByRole('checkbox').first().check();
 await picker.getByRole('button',{name:t('הוספת התרגילים שנבחרו','Add selected exercises'),exact:true}).click();
 if(process.env.DC_OPENING_WEIGHT_ONLY==='1'){
  const editor=page.locator('[data-editor-occurrence]').first();
  if(!await editor.evaluate(row=>row.open))await editor.locator('summary').first().click();
  const load=editor.locator('[data-program-decimal=weight]');
  const target=editor.locator('[data-program-decimal=target]');
  const footer=page.locator('.program-draft-actions');
  const saveDraft=footer.getByRole('button',{name:t('שמירת טיוטה פרטית','Save private draft'),exact:true});
  const preview=footer.getByRole('button',{name:t('תצוגה מקדימה למתאמן','Trainee preview'),exact:true});
  const receipt=footer.getByRole('status').filter({hasText:t('הטיוטה נשמרה בחשבון.','The draft was saved to your account.')});
  const stored=async()=> (await drafts.get(coach,client.userId)).draft.items[0];
  await load.clear();
  await load.pressSequentially('82,5');
  await load.blur();
  await saveDraft.click();
  await receipt.waitFor();
  const before=await stored();
  await target.fill('8');
  await target.blur();
  assert.deepEqual([before.weight,await load.inputValue()],[82.5,'82.5']);
  await target.fill('8,5');
  await target.press('Enter');
  await receipt.waitFor();
  const after=await stored();
  assert.equal(after.weight,82.5);
  assert.equal(after.targetRpe,8.5);
  assert.deepEqual(after.targetRpes,Array(after.sets).fill(8.5));
  const baseline=draftWrites;
  await load.fill('94,');
  await load.blur();
  await target.fill('7,25');
  await target.blur();
  assert.equal(await load.getAttribute('aria-invalid'),'true');
  assert.equal(await target.getAttribute('aria-invalid'),'true');
  assert.ok(await saveDraft.isDisabled()&&await preview.isDisabled());
  await page.waitForTimeout(1700);
  assert.equal(draftWrites,baseline);
  await target.press('Escape');
  assert.ok(await preview.isDisabled());
  await load.press('Escape');
  assert.equal(await load.inputValue(),'82.5');
  assert.equal(await target.inputValue(),'8.5');
  assert.ok(await preview.isEnabled());
  await load.fill('0');await load.blur();await receipt.waitFor();
  assert.equal((await stored()).weightUnspecified,false);
  await load.clear();await load.blur();await receipt.waitFor();
  assert.equal((await stored()).weightUnspecified,true);
  await load.fill('82.50');await load.blur();await receipt.waitFor();
  await page.reload();
  await page.getByRole('button',{name:label('טעינת הטיוטה השמורה'),exact:true}).click();
  await page.getByRole('button',{name:label('טעינת הטיוטה'),exact:true}).click();
  await editor.locator('summary').first().waitFor();
  if(!await editor.evaluate(row=>row.open))await editor.locator('summary').first().click();
  assert.equal(await load.inputValue(),'82.5');
  assert.equal(await target.inputValue(),'8.5');
  assert.equal(await editor.getAttribute('data-editor-occurrence'),before.occurrenceId);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.equal(publicationWrites,0);
  results.push({language,width,openingWeight:true,publicationWrites});
  console.log('PASS coach opening weight and target',language,width);
  await context.close();continue;
 }
 await page.getByRole('button',{name:t('עריכה מהירה של מינונים','Quick dose editing'),exact:true}).click();
 const rows=page.locator('[data-quick-occurrence]');await rows.nth(1).waitFor();assert.equal(await rows.count(),2);assert.match(await days.first().innerText(),/2/);assert.equal(await days.first().getAttribute('aria-pressed'),'true');
 // Program → muscle → related exercise remains passive until explicit draft addition.
 const anatomyCount=await rows.count();await rows.first().locator('[data-program-learning]').click();const learning=page.getByRole('dialog');await learning.waitFor();assert.ok(await learning.locator('.anatomy-exercise-role').count()>0);await learning.locator('.anatomy-exercise-role button').first().click();await learning.locator('.atlas-exercises button').first().click();const addFromLearning=learning.locator('[data-learning-add]');await addFromLearning.waitFor();assert.equal(await rows.count(),anatomyCount);assert.equal(await addFromLearning.isEnabled(),true);await addFromLearning.click();await rows.nth(anatomyCount).waitFor();assert.equal(await addFromLearning.isDisabled(),true);assert.equal(publicationWrites,0);await learning.screenshot({path:join(evidence,`anatomy-${language}-${width}.png`)});await learning.getByRole('button',{name:t('חזרה לעורך התוכנית','Back to program editor'),exact:true}).click();await learning.waitFor({state:'detached'});await page.waitForFunction(()=>document.querySelector('[data-quick-occurrence] [data-program-learning]')===document.activeElement);await rows.last().locator('[data-program-action=advanced]').click();await page.locator('.program-exercise-editor[open] button.icon-only').click();await page.getByRole('button',{name:t('עריכה מהירה של מינונים','Quick dose editing'),exact:true}).click();assert.equal(await rows.count(),anatomyCount);
 const first=rows.first();for(const [field,value]of [['sets','4'],['reps','6'],['rest','0'],['effort','8']]){const input=first.locator(`[data-quick-field=${field}]`);await input.fill(value);await input.press('Enter');}
 const originalKey=await first.getAttribute('data-quick-occurrence');
 await first.locator('[data-program-action=duplicate]').click();await rows.nth(2).waitFor();const cloneKey=await rows.nth(1).getAttribute('data-quick-occurrence');assert.notEqual(cloneKey,originalKey);assert.equal(await rows.nth(1).locator('[data-quick-field=sets]').inputValue(),'4');
 await first.locator('[data-program-action=down]').click();await page.waitForFunction(key=>document.querySelectorAll('[data-quick-occurrence]')[1]?.dataset.quickOccurrence===key,originalKey);
 await rows.first().locator('[data-program-action=advanced]').click();await page.waitForFunction(key=>[...document.querySelectorAll('[data-editor-occurrence]')].some(row=>row.dataset.editorOccurrence===key&&row.open&&document.activeElement===row),cloneKey);
 const replacementEditor=page.locator('.program-exercise-editor[open]');await replacementEditor.getByText(t('החלפת תרגיל בטיוטה','Replace draft exercise'),{exact:true}).click();await replacementEditor.locator('[data-replacement-equipment]').selectOption('dumbbell');await replacementEditor.locator('[data-replacement-exercise]').selectOption('bench');const replacementPreview=replacementEditor.locator('[data-replacement-preview]');await replacementPreview.waitFor();assert.ok(await replacementPreview.locator('.anatomy-exercise-role').count()>0);const previewSets=replacementPreview.locator('[data-quick-field=sets]');await previewSets.fill('5');await previewSets.press('Enter');await replacementEditor.getByRole('button',{name:t('החלת החלפת התרגיל','Apply exercise replacement'),exact:true}).click();assert.equal(await replacementEditor.getAttribute('data-editor-occurrence'),cloneKey);assert.equal(await replacementPreview.count(),0);
 await page.locator('.program-exercise-editor[open] button.icon-only').click();await page.getByRole('button',{name:t('עריכה מהירה של מינונים','Quick dose editing'),exact:true}).click();await rows.nth(1).waitFor();assert.equal(await rows.count(),2);assert.equal(await first.getAttribute('data-quick-occurrence'),originalKey);
 assert.ok((await first.boundingBox()).y<(await picker.boundingBox()).y,'Program editing must precede optional picker/tools');
 const footer=page.locator('.program-draft-actions');await footer.getByRole('button',{name:t('שמירת טיוטה פרטית','Save private draft'),exact:true}).click();await footer.getByRole('status').filter({hasText:t('הטיוטה נשמרה בחשבון.','The draft was saved to your account.')}).waitFor();
 let saved=await drafts.get(coach,client.userId);assert.equal(saved.draft.items.length,2);assert.equal(saved.draft.items[0].sets,4);assert.equal(saved.draft.items[0].reps,6);assert.equal(saved.draft.items[0].restSeconds,0);assert.equal(saved.draft.items[0].targetRpe,8);assert.notEqual(saved.draft.items[0].occurrenceId,saved.draft.items[1].occurrenceId);
 const beforePreview=draftWrites;await footer.getByRole('button',{name:t('תצוגה מקדימה למתאמן','Trainee preview'),exact:true}).click();await page.locator('.program-draft-preview').waitFor();await page.getByRole('heading',{name:'Synthetic mobile program',exact:true}).waitFor();assert.equal(draftWrites,beforePreview);assert.equal(publicationWrites,0);const prescriptionLayout=await page.locator('.program-draft-preview .workout-prescription-summary dl').first().evaluate(n=>({display:getComputedStyle(n).display,columns:getComputedStyle(n).gridTemplateColumns.split(' ').length}));assert.equal(prescriptionLayout.display,'grid');assert.ok(prescriptionLayout.columns>=2,JSON.stringify(prescriptionLayout));
 let geometry=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(geometry.scroll<=width+1,JSON.stringify(geometry));await page.screenshot({path:join(evidence,`preview-${language}-${width}.png`),fullPage:true});
 await page.getByRole('button',{name:t('חזרה לעורך','Back to editor'),exact:true}).first().click();assert.equal(await rows.count(),2);
 const rest=rows.first().locator('[data-quick-field=rest]');failSave=true;await rest.fill('75');await rest.press('Enter');await footer.getByRole('button',{name:t('ניסיון שמירה נוסף','Retry saving draft'),exact:true}).waitFor();await footer.getByRole('button',{name:t('ניסיון שמירה נוסף','Retry saving draft'),exact:true}).click();await footer.getByRole('status').filter({hasText:t('הטיוטה נשמרה בחשבון.','The draft was saved to your account.')}).waitFor();saved=await drafts.get(coach,client.userId);assert.equal(saved.draft.items[0].restSeconds,75);
 await rest.fill('1900');await rest.press('Enter');assert.match(await page.locator('.program-draft-status').textContent(),language==='he'?/שטרם אושר/:/still being edited/);assert.ok(await rows.locator('.program-quick-actions button').evaluateAll(buttons=>buttons.length>0&&buttons.every(button=>button.disabled)));assert.equal(await footer.getByRole('button',{name:t('תצוגה מקדימה למתאמן','Trainee preview'),exact:true}).isDisabled(),true);
 let warned=false;page.once('dialog',async dialog=>{warned=true;await dialog.dismiss();});await page.getByTestId('leave').click();assert.equal(warned,true);assert.ok(!page.url().includes('#synthetic-other'));assert.equal(await rest.inputValue(),'1900');await rest.fill('75');await rest.press('Enter');
 geometry=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(geometry.scroll<=width+1,JSON.stringify(geometry));const bounds=await rows.locator('input').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect()).map(r=>({width:r.width,height:r.height})));assert.ok(bounds.every(r=>r.width>=40&&r.height>=44),JSON.stringify(bounds));const alignment=await rows.first().evaluate(n=>({columns:getComputedStyle(n.children[1]).gridTemplateColumns.split(' ').length,rest:n.querySelector('[data-quick-field=rest]').getBoundingClientRect().top,effort:n.querySelector('[data-quick-field=effort]').getBoundingClientRect().top}));if(alignment.columns===2)assert.ok(Math.abs(alignment.rest-alignment.effort)<2,JSON.stringify(alignment));await page.screenshot({path:join(evidence,`editor-${language}-${width}.png`),fullPage:true});
 await page.reload();await page.getByRole('button',{name:label('טעינת הטיוטה השמורה'),exact:true}).click();await page.getByRole('button',{name:label('טעינת הטיוטה'),exact:true}).click();await page.getByRole('button',{name:t('עריכה מהירה של מינונים','Quick dose editing'),exact:true}).click();await rows.nth(1).waitFor();assert.equal(await rows.first().locator('[data-quick-field=rest]').inputValue(),'75');assert.equal(publicationWrites,0);
 results.push({language,width,anatomyBridge:true,batch:true,quickDose:true,passivePreview:true,saveRetry:true,retrieval:true,leaveWarning:true,publicationWrites,geometry});console.log('PASS program editor UX',language,width);await context.close();
}
assert.deepEqual(errors,[]);await writeFile(join(evidence,'results.json'),JSON.stringify({results,errors},null,2));console.log(JSON.stringify({passed:results.length,errors}));
}catch(error){const page=browser?.contexts().at(-1)?.pages()[0];if(page){await page.screenshot({path:join(evidence,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(join(evidence,'failure.html'),await page.content()).catch(()=>{});}throw error;}finally{await browser?.close();await server.close();await rm(fixture,{recursive:true,force:true});for(const fn of cleanup.reverse())await fn();}

