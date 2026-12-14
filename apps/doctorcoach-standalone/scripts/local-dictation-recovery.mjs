import assert from 'node:assert/strict';

// Reuse both real editors and their normal review flows. No microphone or network.
export async function checkLocalDictationRecovery(page,prefix,language){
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
