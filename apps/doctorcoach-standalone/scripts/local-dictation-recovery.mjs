import assert from 'node:assert/strict';

// Reuse both real editors and their normal review flows. No microphone or network.
export async function checkLocalDictationRecovery(page,prefix,language,setBootstrapGate){
 await checkLocalPackRecovery(page,prefix,language);
 const control=key=>page.locator('[data-'+prefix+'-'+key+']');
 const entry=control('transcript'),button=control('start'),keyboard=control('keyboard');
 const draft=language==='he'?'טקסט לדוגמה':'Sample draft';
 const recover=async timeout=>{
  await page.waitForFunction(selector=>document.querySelector(selector)?.readOnly===false,
   '[data-'+prefix+'-transcript]',{timeout});
  assert.ok(await keyboard.isEnabled());
  assert.ok(await control('review').isEnabled());
  await keyboard.click();
  assert.ok(await entry.evaluate(el=>document.activeElement===el));
 };
 await page.evaluate(()=>{
  window.savedLocalEngine=window.SpeechRecognition;
  const calls=window.localCalls={starts:0,aborts:0,checks:0};
  class StalledSpeech{
   processLocally=false;
   static async available(options){
    if(!options.processLocally)throw Error('Expected local check');
    calls.checks++;
    if(calls.checks===1||calls.checks===4)return new Promise(resolve=>{window.releaseCheck=()=>resolve('available');});
    return 'available';
   }
   start(){
    if(!this.processLocally)throw Error('Expected local speech');
    const start=this.onstart,result=this.onresult,end=this.onend;
    window.lateEvents=()=>{
     start?.();
     result({resultIndex:0,results:[{isFinal:true,0:{transcript:'stale'}}]});
     end();
    };
    if(++calls.starts>=2)start?.();
   }
   stop(){
    this.onresult({resultIndex:0,results:[{isFinal:true,0:{transcript:'123'}},{isFinal:false,0:{transcript:'interim'}}]});
    // No end signal.
   }
   abort(){calls.aborts++;}
  }
  Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:StalledSpeech});
 });
 await entry.fill(draft);
 await button.click();
 assert.ok(await keyboard.isDisabled());
 await recover(8500);
 assert.equal(await entry.inputValue(),draft);
 await button.click();
 await page.waitForFunction(()=>window.localCalls.starts===1);
 await page.evaluate(()=>window.releaseCheck());
 assert.doesNotMatch(await button.innerText(),/Stop dictation|עצירת הכתבה/);
 await recover(16500);
 assert.equal(await entry.inputValue(),draft);
 await button.click();
 await page.waitForFunction(()=>window.localCalls.starts===2);
 await button.click();
 assert.ok(await control('review').isDisabled());
 await recover(8500);
 assert.equal(await entry.inputValue(),draft+' 123');
 await entry.fill(draft+' 456');
 await page.evaluate(()=>window.lateEvents());
 assert.equal(await entry.inputValue(),draft+' 456');
 assert.deepEqual(await page.evaluate(()=>window.localCalls),{starts:2,aborts:2,checks:3});

 // A fast account check can add and remove the cover in the same task.
 // A pending language check must never start listening after that boundary.
 await button.click();
 await page.waitForFunction(()=>window.localCalls.checks===4);
 await page.evaluate(()=>{
  document.documentElement.setAttribute('data-session-check','');
  document.documentElement.removeAttribute('data-session-check');
 });
 await recover(2000);
 await page.evaluate(()=>window.releaseCheck());
 assert.deepEqual(await page.evaluate(()=>window.localCalls),{starts:2,aborts:2,checks:4});

 await button.click();
 await page.waitForFunction(()=>window.localCalls.starts===3);
 // The clinical fixture runs the entire app. Hold the real session check
 // across a late callback. The isolated program editor models its cover.
 const clinical=prefix==='dictation',gate=Promise.withResolvers();
 if(clinical)setBootstrapGate(gate.promise);
 try{
  await page.evaluate(clinical=>{
   if(clinical)window.dispatchEvent(new Event('focus'));
   else document.documentElement.setAttribute('data-session-check','');
  },clinical);
  await page.waitForFunction(()=>document.documentElement.hasAttribute('data-session-check')&&window.localCalls.aborts===3,null,{timeout:3000});
  await page.evaluate(()=>window.lateEvents());
 }finally{
  gate.resolve();
  if(clinical)setBootstrapGate(null);
  else await page.evaluate(()=>document.documentElement.removeAttribute('data-session-check'));
 }
 await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-session-check'),null,{timeout:5000});
 await recover(3000);
 assert.equal(await entry.inputValue(),draft+' 456');
 assert.deepEqual(await page.evaluate(()=>window.localCalls),{starts:3,aborts:3,checks:5});
 await page.evaluate(()=>{Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:window.savedLocalEngine});});
 console.log('PASS: session check cancels pending and active local dictation',prefix,language);
 await entry.fill('');
 console.log('PASS: local-only dictation recovered from missing support, start and end signals',prefix,language);
}

// A second implementation may be the only one offering this language.
// Hold the download while the user continues editing. No microphone or provider.
export async function checkLocalPackRecovery(page,prefix,language){
 const control=key=>page.locator('[data-'+prefix+'-'+key+']');
 const entry=control('transcript'),keyboard=control('keyboard');
 const draft=language==='he'?'80 קילו 8 חזרות RPE 7':'80 kg 8 reps RPE 7';
 await page.evaluate(()=>{
  const keys=['SpeechRecognition','webkitSpeechRecognition'];
  const original=keys.map(key=>Object.getOwnPropertyDescriptor(window,key));
  window.restoreSpeech=()=>keys.forEach((key,i)=>{
   if(original[i])Object.defineProperty(window,key,original[i]);else delete window[key];
  });
  const calls=window.packCalls=[];
  class Standard {
   processLocally=false;
   static async available(){return 'unavailable';}
   static install(options){
    calls.push([this.name,options]);
    return new Promise(resolve=>{window.finishPack=()=>resolve(true);});
   }
   start(){calls.push('mic');}
  }
  class Prefixed extends Standard {static async available(){return 'downloadable';}}
  for(const [i,value] of [Standard,Prefixed].entries())
   Object.defineProperty(window,keys[i],{value,configurable:true,writable:true});
 });
 try{
  await entry.fill(draft);
  await control('start').click();
  await control('install').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.packCalls),[]);
  await control('install').click();
  const calls=await page.evaluate(()=>window.packCalls);
  const editable=await entry.isEditable();
  assert.deepEqual({calls,editable},{calls:[['Prefixed',{langs:[language==='he'?'he-IL':'en-US'],processLocally:true}]],editable:true});
  assert.equal(await entry.inputValue(),draft);
  await keyboard.click();
  await entry.fill(draft+'.');
  assert.ok(await control('review').isEnabled());
  const select=page.locator('[data-'+prefix+'-start]').locator('xpath=ancestor::section[1]').locator('select').first();
  const original=await select.inputValue();
  await select.selectOption(original==='en-US'?'he-IL':'en-US');
  await page.evaluate(async()=>{window.finishPack();await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
  assert.equal(await entry.inputValue(),draft+'.');
  assert.equal(await control('install').count(),0);
  assert.equal(await page.getByText(/Language pack installed|חבילת השפה הותקנה/).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.packCalls),calls);
  await select.selectOption(original);
  await entry.fill('');
  console.log('PASS: local pack selection, keyboard during install and stale completion',prefix,language);
 }finally{await page.evaluate(()=>window.restoreSpeech());}
}

// Simulate the final local transcript, then use the real keyboard editor and store.
export async function checkSpokenEffort({browser,origin,language,training,owner,program,prescription,writeCount}){
 const prior=(await training.feed(owner)).active;
 if(prior)await training.patch(owner,{id:prior.id,version:prior.version,action:'cancel'});
 program.items=[prescription];
 await training.savePlan(owner,prescription);
 const workout=await training.start(owner,{requestId:crypto.randomUUID(),before:0});
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
 const he=language==='he',before=writeCount();
 try{
  const tab=await context.newPage();
  await tab.addInitScript(transcript=>{
   window.SpeechRecognition=class {
    processLocally=false;
    static async available(){return 'available';}
    start(){
     if(!this.processLocally)throw Error('Expected local recognition');
     this.onstart();
     const result=this.onresult;
     const prefix={isFinal:true,0:{transcript:window.testPrefix??transcript}};
     if(window.testPrefix){
      const tail={isFinal:false,0:{transcript:window.testTail}};
      if(window.testDecimal){
       result({resultIndex:0,results:[{isFinal:false,0:{transcript:window.testDecimal}}]});
       result({resultIndex:0,results:[prefix]});
       this.onend();
       return;
      }
      if(window.testInterimChange){
       const single=window.testInterimChange==='shortened';
       const first={isFinal:false,0:{transcript:window.testPrefix+' '+window.testTail}};
       result({resultIndex:0,results:single?[first]:[{...prefix,isFinal:false},tail]});
       if(window.testInterimChange==='combined'){
        result({resultIndex:0,results:[{isFinal:true,0:{transcript:window.testPrefix+' '+window.testTail}}]});
       }else{
        const results=[prefix];
        if(window.testInterimChange==='blank')results.push({isFinal:true,0:{transcript:' '}});
        result({resultIndex:0,results});
       }
       this.onend();
       return;
      }
      result({resultIndex:0,results:[prefix,tail]});
      const finish=()=>result({resultIndex:1,results:[prefix,{...tail,isFinal:true}]});
      if(window.endEarly)window.lateSuffix=finish;
      else finish();
     }else result({resultIndex:0,results:[prefix]});
     this.onend();
    }
    abort(){}
    stop(){}
   };
  },he?'מאה קילו כפול שמונה חזרות באר פי אי שש וחצי מתוך עשר':'100 kg times eight reps at an RPE of six and a half out of ten');
  await tab.goto(origin+'/?lang='+language);
  await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,workout.id);
  const voice=key=>tab.locator('[data-set-voice-'+key+']');
  await voice('open').first().tap();
  await voice('start').tap();
  await voice('review').tap({timeout:5000});
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','6.5']);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  assert.equal(await voice('incomplete').count(),0);
  // A complete-looking prefix must not hide a missing half step.
  const prefix=he?'100 קילו 8 חזרות RPE 6':'100 kg 8 reps RPE 6';
  const suffix=he?'וחצי':'and a half';
  await tab.evaluate(([testPrefix,testTail])=>{Object.assign(window,{testPrefix,testTail,endEarly:true});},[prefix,suffix]);
  await voice('transcript').fill('');
  await voice('start').tap();
  await voice('incomplete').waitFor({timeout:5000});
  assert.match(await voice('incomplete').innerText(),he?/חלק מההכתבה/:/Part of your dictation/);
  await tab.evaluate(()=>window.lateSuffix());
  assert.equal(await voice('transcript').inputValue(),prefix);
  await voice('review').tap();
  assert.ok(await voice('incomplete').isVisible());
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','6']);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  await voice('keyboard').tap();
  await voice('transcript').fill(prefix+' '+suffix);
  assert.equal(await voice('incomplete').count(),0);
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','6.5']);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  await voice('transcript').fill('');
  await tab.evaluate(()=>{window.endEarly=false;});
  await voice('start').tap();
  await voice('review').tap({timeout:5000});
  assert.equal(await voice('incomplete').count(),0);
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','6.5']);
  assert.equal(writeCount(),before);
  // A recognizer can finalize the prefix and drop an interim result
  // in the same event. Only the complete merge includes the half step.
  for(const mode of ['removed','blank','shortened','combined']){
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
   await voice('transcript').fill('');
   await tab.evaluate(value=>{window.testInterimChange=value;},mode);
   await voice('start').tap();
   const combined=mode==='combined';
   await tab.waitForFunction(()=>document.querySelector('[data-set-voice-review]:enabled')!==null,null,{timeout:5000});
   assert.equal(await voice('transcript').inputValue(),combined?prefix+' '+suffix:prefix);
   assert.equal(await voice('incomplete').count(),combined?0:1,mode);
   await voice('review').tap({timeout:5000});
   assert.equal(await voice('incomplete').count(),combined?0:1,mode);
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8',combined?'6.5':'6']);
   assert.equal(writeCount(),before);
  }
  await tab.evaluate(()=>{delete window.testInterimChange;delete window.testPrefix;delete window.testTail;delete window.endEarly;delete window.lateSuffix;});
  console.log('PASS incomplete voice suffix, late result, keyboard correction and finalized half step',language);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  await voice('keyboard').tap();
  // Both loads are valid. No saving or silent substitution when the
  // recognizer turns a decimal into a tenfold integer.
  const decimal=he?'12,5 קילו 8 חזרות RPE 6':'12.5 kg 8 reps RPE 6';
  const inflated=he?'125 קילו, 8 חזרות, RPE 6.':'125 kg, 8 reps, RPE 6.';
  // A recognizer can omit the displayed unit, then add it when
  // finalizing a tenfold load. Keep the final text for keyboard review.
  const labelled=he?'משקל 12 וחצי 8 חזרות RPE 6':'weight twelve point five 8 reps RPE 6';
  const shifted=he?'1,25 קילו 8 חזרות RPE 6':'1.25 kg 8 reps RPE 6';
  const pounds=he?'100 פאונד 8 חזרות RPE 6':'100 lb 8 reps RPE 6';
  const kilograms=he?'100 קילו 8 חזרות RPE 6':'100 kg 8 reps RPE 6';
  const perSide=he?'20 קילו לכל צד 8 חזרות RPE 6':'20 kg per side 8 reps RPE 6';
  const omitted=he?'20 קילו 8 חזרות RPE 6':'20 kg 8 reps RPE 6';
  const total=he?'40 קילו כולל 8 חזרות RPE 6':'40 kg total 8 reps RPE 6';
  for(const [initial,final,original,reported,warning='decimal',correction=initial] of [
   [perSide,omitted,'40 kg','20 kg','basis',total],
   [pounds,kilograms,'45.3592 kg','100 kg','unit'],
   [decimal,inflated,'12.5 kg','125 kg'],
   [labelled,inflated,'12.5 kg','125 kg'],
   [shifted,decimal,'1.25 kg','12.5 kg']
  ]){
   await tab.evaluate(([testDecimal,testPrefix])=>{Object.assign(window,{testDecimal,testPrefix});},[initial,final]);
   await voice('transcript').fill('');
   await voice('start').tap();
   await voice(warning).waitFor({timeout:5000});
   assert.equal(await voice('transcript').inputValue(),final);
   await voice('review').tap();
   assert.ok(await voice(warning).isVisible());
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),[reported,'8','6']);
   assert.ok(await voice('apply').isDisabled());
   await voice(warning+'-check').check();
   assert.ok(await voice('apply').isEnabled());
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
   await voice('keyboard').tap();
   await voice('transcript').fill(correction);
   await voice('review').tap();
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),[original,'8','6']);
   assert.ok(await voice('apply').isDisabled());
   await voice(warning+'-check').check();
   assert.ok(await voice('apply').isEnabled());
   assert.equal(writeCount(),before);
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
   await voice('transcript').fill('');
   assert.equal(await voice(warning).count(),0);
   await tab.evaluate(()=>{delete window.testDecimal;delete window.testPrefix;});
  }
  console.log('PASS omitted per-side qualifier requires review before and after manual total correction',language);
  console.log('PASS changed weight unit requires review and keyboard correction restores 100 lb before confirmation',language);
  console.log('PASS shifted decimal between fractional weights requires review before and after keyboard correction',language);
  console.log('PASS labelled load using display unit requires decimal review after rewording',language);
  console.log('PASS decimal loss requires rechecking the reviewed numbers before confirmation',language);
  // Half a rep in reserve and five reps in reserve are both valid.
  // Never substitute the earlier score or apply the revised one silently.
  const fiveReserve=he?'100 קילו 8 חזרות RIR 5':'100 kg 8 reps RIR 5';
  const personal=he?'100 קילו 8 חזרות ה-RPE שלי בפועל היה שמונה וחצי':'100 kg 8 reps my actual RPE was eight and a half';
  const reserve=he?'100 קילו 8 חזרות עם שתי חזרות ברזרבה':'100 kg 8 reps with two reps in reserve';
  for(const [initial,final,correction,beforeEdit,afterEdit,description,warning='decimal'] of [
   [reserve,he?'100 קילו 8 חזרות RPE 2':'100 kg 8 reps RPE 2',reserve,'2','8','RIR changed to RPE','scale'],
   [he?'מאה קילו שמונה חזרות אר אי אר חצי':'100 kg 8 reps RIR point five',fiveReserve,
    fiveReserve.slice(0,-1)+'0.5','5','9.5','half reserve revised to five'],
   [personal,he?'100 קילו 8 חזרות RPE 8':'100 kg 8 reps RPE 8',personal,'8','8.5','personal effort revised to eight']
  ]){
   await tab.evaluate(([testDecimal,testPrefix])=>{Object.assign(window,{testDecimal,testPrefix});},[initial,final]);
   await voice('start').tap();
   await voice(warning).waitFor({timeout:5000});
   assert.match(await voice(warning).innerText(),warning==='scale'?/RIR 2.*RPE 8/:/RIR 0\.5/);
   assert.equal(await voice('transcript').inputValue(),final);
   await voice('review').tap();
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8',beforeEdit]);
   assert.ok(await voice('apply').isDisabled());
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
   await voice('keyboard').tap();
   await voice('transcript').fill(correction);
   await voice('review').tap();
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8',afterEdit]);
   assert.ok(await voice('apply').isDisabled());
   await voice(warning+'-check').check();
   assert.ok(await voice('apply').isEnabled());
   assert.equal(writeCount(),before);
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
   await voice('transcript').fill('');
   assert.equal(await voice(warning).count(),0);
   await tab.evaluate(()=>{delete window.testDecimal;delete window.testPrefix;});
   console.log('PASS '+description+' requires review and keyboard correction restores RPE '+afterEdit,language);
  }
  // A corrected transcript must stay local until the trainee confirms it.
  const actual=he?'עשיתי מאה קילו לשמונה חזרות ויצא לי RPE של שש':'I did 100 kg for 8 reps and I got an RPE of six';
  await voice('transcript').fill(actual+(he?' וכאב 3':' and pain 3'));
  await voice('review').tap();
  assert.equal(await voice('apply').count(),0);
  await voice('transcript').fill(actual);
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','6']);
  assert.equal(writeCount(),before);
  console.log('PASS first-person actual effort review before confirmation',language);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  await voice('keyboard').tap();
  const single=he?'מאה קילו לחזרה אחת עם חזרה אחת ברזרבה':'100 kg for a single rep with one rep left in reserve';
  await voice('transcript').fill(single+' RPE 6');
  await voice('review').tap();
  assert.equal(await voice('apply').count(),0);
  await voice('transcript').fill(single);
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','1','9']);
  assert.equal(writeCount(),before);
  console.log('PASS single rep and reserve review',language);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  await voice('keyboard').tap();
  await voice('transcript').fill(he?'מאה קילו וחצי לשמונה חזרות באר פי אי שש':'one hundred kilos and a half for eight reps at RPE six');
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100.5 kg','8','6']);
  assert.equal(writeCount(),before);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  await voice('keyboard').tap();
  await voice('transcript').fill(he?'100.5 קילו וחצי 8 חזרות RPE 6':'100.5 kg and a half 8 reps RPE 6');
  await voice('review').tap();
  assert.equal(await voice('apply').count(),0);
  const report=he?'100 קילו 8 חזרות RPE 6':'100 kg 8 reps RPE 6';
  await voice('transcript').fill(report+'/8');
  await voice('review').tap();
  assert.equal(await voice('apply').count(),0);
  const compact=he?'100 ק״ג × 8':'100kgx8';
  await voice('transcript').fill(compact+' @ 6');
  await voice('review').tap();
  assert.equal(await voice('apply').count(),0);
  assert.equal(writeCount(),before);
  await voice('transcript').fill(compact+' @ RPE 6/10');
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','6']);
  assert.equal(writeCount(),before);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  const short=he?'100 קילו ל-8 ב־RIR 2,5':'100 kg for 8 at RIR 2.5';
  await voice('transcript').fill(short+(he?' כאב 3':' pain 3'));
  await voice('review').tap();
  assert.equal(await voice('apply').count(),0);
  await voice('transcript').fill(short);
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','7.5']);
  assert.equal(writeCount(),before);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  console.log('PASS short set report with explicit RIR stays local',language);
  const lifted=he?'הרמתי מאה קילו לשמונה חזרות ב־RPE תשע':'I lifted one hundred kilos for eight reps at RPE nine';
  await voice('transcript').fill(lifted);
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','9']);
  assert.equal(writeCount(),before);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  console.log('PASS first-person lift stays local before correction',language);
  for(const actualReport of [
   he?'100 קילו 8 חזרות, ה-RPE בפועל: 9':'100 kg 8 reps, my actual RPE: 9',
   he?'100 קילו 8 חזרות, ה-RPE שלי: 9':'100 kg 8 reps, my RPE: 9'
  ]){
   await voice('transcript').fill(actualReport+(he?' יעד 8':' target 8'));
   await voice('review').tap();
   assert.equal(await voice('apply').count(),0);
   await voice('transcript').fill(actualReport);
   await voice('review').tap();
   assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','9']);
   assert.equal(writeCount(),before);
   await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  }
  console.log('PASS explicit and possessive RPE remain editable without a write',language);
  // A revised pain score can look identical to a valid effort rating.
  const pain=he?'100 קילו 8 חזרות כאב שש':'100 kg 8 reps pain six';
  const effortOnly=he?'100 קילו 8 חזרות RPE 6':'100 kg 8 reps RPE 6';
  await voice('transcript').fill('');
  await tab.evaluate(([testDecimal,testPrefix])=>{Object.assign(window,{testDecimal,testPrefix});},[pain,effortOnly]);
  await voice('start').tap();
  await voice('pain').waitFor({timeout:5000});
  assert.match(await voice('pain').innerText(),he?/כאב/:/pain score/);
  assert.equal(await voice('transcript').inputValue(),effortOnly);
  assert.ok(await voice('review').isDisabled());
  await voice('transcript').fill(effortOnly.replace('6','8'));
  assert.ok(await voice('review').isDisabled());
  assert.equal(await voice('apply').count(),0);
  tab.once('dialog',dialog=>dialog.accept());
  await voice('input').getByRole('button',{name:he?'סגירה':'Close',exact:true}).tap();
  await voice('input').waitFor({state:'detached',timeout:5000});
  assert.equal(writeCount(),before);
  await voice('open').first().tap();
  assert.equal(await voice('pain').count(),0);
  assert.equal(await voice('transcript').inputValue(),'');
  console.log('PASS revised pain score blocks voice completion and allows manual return without writes',language);
  // A recognizer can discard the target qualifier, leaving only
  // a valid-looking score. The final words must stay editable.
  const goal=he?'100 קילו 8 חזרות RPE יעד 8':'100 kg 8 reps target RPE 8';
  const bare=he?'100 קילו 8 חזרות RPE 8':'100 kg 8 reps RPE 8';
  await voice('transcript').fill('');
  await tab.evaluate(([testDecimal,testPrefix])=>{Object.assign(window,{testDecimal,testPrefix});},[goal,bare]);
  await voice('start').tap();
  await voice('target').waitFor({timeout:5000});
  assert.match(await voice('target').innerText(),he?/יעד מאמץ/:/effort target/);
  assert.equal(await voice('transcript').inputValue(),bare);
  await voice('review').tap();
  assert.ok(await voice('target').isVisible());
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','8']);
  assert.ok(await voice('apply').isDisabled());
  await voice('target-check').check();
  assert.ok(await voice('apply').isEnabled());
  assert.equal(writeCount(),before);
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  await voice('keyboard').tap();
  await tab.evaluate(()=>{delete window.testDecimal;delete window.testPrefix;});
  const currentReport=he?'100 קילו 8 חזרות ה־RPE שלי שש':'100 kg 8 reps my RPE is six';
  await voice('transcript').fill(currentReport+(he?' יעד 8':' target 8'));
  await voice('review').tap();
  assert.equal(await voice('apply').count(),0);
  await voice('transcript').fill(currentReport);
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','6']);
  assert.ok(await voice('apply').isDisabled());
  await voice('target-check').check();
  assert.equal(writeCount(),before);
  await voice('apply').tap();
  await tab.waitForFunction(()=>window.__sync.feed.active?.completedSets===1&&!window.__sync.busy);
  const [item]=(await training.feed(owner)).active.items;
  assert.deepEqual([writeCount()-before,item.targetRpe,item.results[0].actualRpe,item.results[1].weight,item.results[1].weightSource],[1,8,6,105,'automatic']);
  console.log('PASS omitted effort target requires rechecking actual RPE 6, preserves target 8 and suggests 105 kg with one write',language);
  console.log('PASS present-tense effort, explicit confirmation and next load',language);
  // The second report must not disappear into a partial workout summary.
  const finish=tab.locator('#workout-finish-card .primary'),cancel=tab.locator('#workout-finish-card .danger-text');
  const checkGuard=async expected=>{
   await tab.waitForFunction(value=>window.__workoutDirty===value,expected,{timeout:3500});
   const state=await tab.evaluate(()=>[window.__workoutDirty,!window.dispatchEvent(new Event('beforeunload',{cancelable:true}))]);
   assert.deepEqual([...state,await finish.isDisabled(),await cancel.isDisabled()],Array(4).fill(expected));
  };
  await checkGuard(false);
  await voice('open').tap();
  await checkGuard(false);
  await voice('keyboard').tap();
  await voice('transcript').fill(report);
  await checkGuard(true);
  await voice('transcript').fill('');
  await checkGuard(false);
  await tab.evaluate(()=>{
   window.SpeechRecognition.prototype.start=function(){this.onstart();};
   window.SpeechRecognition.prototype.stop=function(){this.onend();};
  });
  await voice('start').tap();
  await tab.waitForFunction(()=>document.querySelector('[data-set-voice-start]').textContent.match(/Stop|עצירת/));
  await checkGuard(true);
  await voice('start').tap();
  await checkGuard(false);
  await voice('transcript').fill(report);
  await voice('review').tap();
  await checkGuard(true);
  await tab.locator('.session-exercise .exercise-disclosure-toggle').first().tap();
  await tab.locator('[data-resume-voice]').tap();
  await voice('values').waitFor({timeout:3000});
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','6']);
  const close=voice('input').getByRole('button',{name:he?'סגירה':'Close',exact:true});
  tab.once('dialog',d=>d.dismiss());
  await close.tap();
  await checkGuard(true);
  tab.once('dialog',d=>d.accept());
  await close.tap();
  await checkGuard(false);
  assert.equal(writeCount()-before,1);
  assert.equal((await training.feed(owner)).active.completedSets,1);
  // Another tab completes this row while the user is still reporting it.
  await voice('open').tap();
  await voice('transcript').fill(report);
  await tab.evaluate(()=>{
   window.aborts=0;
   window.SpeechRecognition.prototype.start=function(){
    this.onstart();
    const result=this.onresult;
    window.lateResult=()=>result({resultIndex:0,results:[{isFinal:true,0:{transcript:'late'}}]});
   };
   window.SpeechRecognition.prototype.abort=function(){window.aborts++;};
  });
  const other=await context.newPage();
  await other.goto(origin+'/?lang='+language);
  await other.waitForFunction(()=>window.__sync?.feed.active?.completedSets===1&&!window.__sync.busy);
  await tab.bringToFront();
  await voice('start').tap();
  await tab.waitForFunction(()=>window.lateResult!==undefined);
  assert.ok(await other.evaluate(async()=>{
   const c=window.__sync,item=c.feed.active.items[0];
   return !!await c.patch({action:'set',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:1,
    weight:96.25,weightSource:'manual',amount:7,actualRpe:9,targetRpe:8,done:true,autoNextLoad:false});
  }));
  await tab.evaluate(()=>window.__sync.refresh());
  await tab.waitForFunction(()=>window.__sync.feed.active.completedSets===2&&!window.__sync.busy);
  await tab.evaluate(()=>window.lateResult());
  assert.equal(await voice('input').count(),1,'keep the unsaved transcript on the original set');
  assert.equal(await tab.evaluate(()=>window.aborts),1);
  await checkGuard(true);
  assert.equal(await voice('apply').count(),0);
  assert.equal(await voice('start').count(),0);
  assert.ok(await voice('open').isDisabled());
  await tab.locator('.session-exercise .exercise-disclosure-toggle').first().tap();
  await tab.locator('[data-resume-voice]').tap();
  const original=tab.locator('.set-line').nth(1);
  await original.locator('[data-set-voice-stale]').waitFor({timeout:3000});
  assert.equal(await voice('stale').inputValue(),report);
  assert.equal(await voice('stale').getAttribute('readonly')!==null,true);
  tab.once('dialog',d=>d.dismiss());
  await close.tap();
  assert.equal(await voice('stale').inputValue(),report);
  tab.once('dialog',d=>d.accept());
  await close.tap();
  await checkGuard(false);
  // A restricted browser can deny even the feature check when the editor opens.
  await tab.evaluate(()=>{
   for(const key of ['SpeechRecognition','webkitSpeechRecognition']){
    Object.defineProperty(window,key,{configurable:true,get(){throw new DOMException('Speech unavailable','SecurityError');}});
   }
  });
  await voice('open').tap();
  assert.equal(await voice('transcript').inputValue(),'');
  await voice('keyboard').tap();
  assert.ok(await voice('transcript').evaluate(el=>document.activeElement===el));
  await voice('transcript').fill(report);
  await voice('start').tap();
  await voice('input').getByRole('status').filter({hasText:he?'תמלול מקומי לא זמין':'Local recognition is unavailable'}).waitFor({timeout:3000});
  assert.equal(await voice('provider').count(),0);
  assert.equal(await voice('transcript').inputValue(),report);
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['100 kg','8','6']);
  tab.once('dialog',d=>d.accept());
  await close.tap();
  await checkGuard(false);
  console.log('PASS: keyboard review remains available when both speech API getters throw.',language);
  const confirmed=(await training.feed(owner)).active.items[0].results;
  assert.deepEqual([writeCount()-before,confirmed[1].weight,confirmed[1].amount,confirmed[1].actualRpe,confirmed[2].done],[2,96.25,7,9,false]);
  console.log('PASS: a competing set completion stops speech and preserves only a read-only transcript on the original row.',language);
  console.log('PASS: navigation and finish guard cover recording, keyboard drafts, review and discard.',language);
  console.log('PASS: spoken RPE out of ten, manual correction and next load after confirmation.',language);
  // Reload to restore the synthetic recognizer after the blocked API check.
  // This time both the numeric format and the opening words change.
  await other.close();
  await tab.reload();
  await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&window.__sync.feed.active.completedSets===2&&!window.__sync.busy,workout.id);
  const spokenLoad=he?'הרמתי שתיים עשרה נקודה חמש קילו שמונה חזרות RPE שש':'I lifted twelve point five kilos eight reps RPE six';
  await tab.evaluate(([testDecimal,testPrefix])=>{Object.assign(window,{testDecimal,testPrefix});},[spokenLoad,inflated]);
  await voice('open').tap();
  await voice('start').tap();
  await voice('decimal').waitFor({timeout:5000});
  assert.equal(await voice('transcript').inputValue(),inflated);
  await voice('review').tap();
  assert.ok(await voice('apply').isDisabled());
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  await voice('keyboard').tap();
  await voice('transcript').fill(decimal);
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['12.5 kg','8','6']);
  assert.ok(await voice('apply').isDisabled());
  await voice('decimal-check').check();
  assert.equal(writeCount()-before,2);
  await voice('apply').tap();
  await tab.waitForFunction(()=>window.__sync.feed.active?.completedSets===3&&!window.__sync.busy);
  assert.equal(writeCount()-before,3);
  assert.equal(await tab.evaluate(async()=>(await window.__sync.patch({action:'finish',after:0}))?.status),'completed');
  await tab.reload();
  await tab.waitForFunction(id=>window.__sync?.feed.history.some(s=>s.id===id)&&!window.__sync.busy,workout.id);
  const history=await tab.evaluate(id=>window.__sync.feed.history.filter(s=>s.id===id),workout.id);
  assert.equal(history.length,1);
  const saved=history[0].items[0];
  assert.deepEqual([writeCount()-before,history[0].completedSets,saved.targetRpe],[4,3,8]);
  assert.deepEqual(saved.results.map(row=>[row.weight,row.amount,row.actualRpe]),[[100,8,6],[96.25,7,9],[12.5,8,6]]);
  console.log('PASS spoken decimal rewording, manual correction and single completed history entry',language);
  // Both readings fit this timed exercise. Check the duration in seconds
  // before and after a keyboard correction, then verify the sole write.
  const timed={...prescription,unit:'seconds',reps:30};
  program.items=[timed];
  await training.savePlan(owner,timed);
  const hold=await training.start(owner,{requestId:crypto.randomUUID(),before:0});
  await tab.reload();
  await tab.waitForFunction(id=>window.__sync?.feed.active?.id===id&&!window.__sync.busy,hold.id);
  const seconds=he?'0 קילו 2 שניות RPE 6':'0 kg 2 seconds RPE 6';
  const minutes=he?'0 קילו 2 דקות RPE 6':'0 kg 2 minutes RPE 6';
  const startWrites=writeCount();
  await tab.evaluate(([testDecimal,testPrefix])=>{Object.assign(window,{testDecimal,testPrefix});},[seconds,minutes]);
  await voice('open').first().tap();
  await voice('start').tap();
  await voice('duration').waitFor({timeout:5000});
  assert.match(await voice('duration').innerText(),he?/שניות לדקות/:/seconds and minutes/);
  assert.equal(await voice('transcript').inputValue(),minutes);
  await voice('review').tap();
  assert.ok(await voice('duration').isVisible());
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['0 kg','120','6']);
  assert.ok(await voice('apply').isDisabled());
  await voice('duration-check').check();
  assert.ok(await voice('apply').isEnabled());
  await voice('input').getByRole('button',{name:he?'תיקון התמלול':'Edit transcript'}).tap();
  await voice('keyboard').tap();
  await voice('transcript').fill(seconds);
  await voice('review').tap();
  assert.deepEqual(await voice('values').locator('strong').allTextContents(),['0 kg','2','6']);
  assert.ok(await voice('apply').isDisabled());
  await voice('duration-check').check();
  assert.equal(writeCount(),startWrites);
  await voice('apply').tap();
  await tab.waitForFunction(()=>window.__sync.feed.active?.completedSets===1&&!window.__sync.busy);
  const [recorded]=(await training.feed(owner)).active.items;
  assert.deepEqual([writeCount()-startWrites,recorded.unit,recorded.results[0].amount,recorded.results[0].actualRpe],[1,'seconds',2,6]);
  console.log('PASS spoken time unit change blocked until review, corrected two seconds saved once',language);
 }finally{await context.close();}
}
