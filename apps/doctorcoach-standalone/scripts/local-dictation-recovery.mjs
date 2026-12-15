import assert from 'node:assert/strict';

// Reuse both real editors and their normal review flows. No microphone or network.
export async function checkLocalDictationRecovery(page,prefix,language){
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
    if(++calls.checks===1)return new Promise(resolve=>{window.releaseCheck=()=>resolve('available');});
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
    if(++calls.starts===2)start?.();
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
 await page.evaluate(()=>{
  window.lateEvents();
  Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:window.savedLocalEngine});
 });
 assert.equal(await entry.inputValue(),draft+' 456');
 assert.deepEqual(await page.evaluate(()=>window.localCalls),{starts:2,aborts:2,checks:3});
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
