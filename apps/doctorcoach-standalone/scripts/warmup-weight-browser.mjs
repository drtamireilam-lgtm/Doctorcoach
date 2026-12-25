// Disposable SQLite training store and real React fields. No external requests.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir,mkdtemp,writeFile,realpath,rm} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import {chromium,webkit} from '@playwright/test';
import {platform,client} from '../tests/platform-db.mjs';
import {defaultPrescription,parsePlanItem} from '../lib/training.ts';

await mkdir('.sites-runtime',{recursive:true});
const root=await mkdtemp(resolve('.sites-runtime/warmup-'));
const server=await createServer({configFile:false,root,cacheDir:join(root,'cache'),plugins:[react()],
  server:{host:'127.0.0.1',watch:null,fs:{allow:[resolve('.'),await realpath('node_modules')]}}});
try {
  await writeFile(join(root,'index.html'),'<meta charset=utf-8><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div><script type=module src="/main.tsx"></script>');
  await writeFile(join(root,'main.tsx'),`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {LanguageProvider} from '../../components/language-provider';
    import {WarmupSets} from '../../components/warmup-sets';
    import {WarmupSetEditor} from '../../components/warmup-set-editor';
    function App(){
      const [item,setItem]=useState(window.initial);
      const [plan,setPlan]=useState(window.initial);
      const [dirty,setDirty]=useState(false);
      return <LanguageProvider>
        <div id="active" data-dirty={dirty}>
          <WarmupSets item={item} onDraftChange={(_,changed)=>setDirty(changed)} onSave={async patch=>{
            const next=await window.save(patch);
            if(next)setItem(next);
            return next;
          }}/>
        </div>
        <form id="plan"><WarmupSetEditor item={plan} onChange={warmupSets=>setPlan({...plan,warmupSets})}/>
          <output>{JSON.stringify(plan.warmupSets)}</output></form>
      </LanguageProvider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);`);
  await server.listen();
  const origin=server.resolvedUrls.local[0];
  for(const name of (process.env.DC_ENGINES??'chromium,webkit').split(',')){
    const browser=name==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.DC_CHROMIUM});
    try{
      for(const lang of ['he','en'])for(const [exercise,max] of [['bench',100],['balance',3600],['walk',180]]){
        const cleanup=[],f=platform({after:fn=>cleanup.push(fn)});
        const page=await browser.newPage({viewport:{width:390,height:844}});
        try {
          await f.connect();
          await f.training.savePlan(client.userId,{...defaultPrescription(exercise),warmupSets:[{weight:10,amount:5}]});
          let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
          const initial=session.items[0],errors=[];
          let writes=0,fail=false;
          page.on('pageerror',e=>errors.push(e.message));
          await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(origin).origin?r.continue():r.abort());
          await page.addInitScript(item=>{window.initial=item;},initial);
          await page.exposeFunction('save',async patch=>{
            writes++;
            if(fail)return null;
            session=await f.training.patch(client.userId,{...patch,id:session.id,version:session.version});
            return session.items[0];
          });
          await page.goto(origin+'?lang='+lang);
          const weight=page.locator('#active input').nth(1),save=page.locator('#active button');
          const recorded=async()=> (await f.training.feed(client.userId)).active.items[0];
          const clean=()=>page.locator('#active[data-dirty=false] fieldset:enabled').waitFor({timeout:4000});
          const planWeight=page.locator('#plan input').nth(1);
          const plan=async()=>({...defaultPrescription(exercise),warmupSets:JSON.parse(await page.locator('#plan output').textContent())});
          await page.locator('html[lang='+lang+']').waitFor();
          const planCount=page.locator('#plan input').first(),count=page.locator('#active input').first();
          for(const input of [planCount,count]){
            await input.clear();await input.pressSequentially('8,5');
            assert.equal(await input.inputValue(),'8,5');
          }
          for(const bad of ['8,5','8.0','1e1','0',String(max+1),'']){
            for(const input of [planCount,count]){
              if(bad!=='8,5')await input.fill(bad);
              await input.blur();
              assert.equal(await input.inputValue(),bad);
              assert.equal(await input.getAttribute('aria-invalid'),'true');
              assert.ok(!(await input.evaluate(node=>node.checkValidity())));
            }
            assert.match(await page.locator('#active [role=alert]').innerText(),lang==='en'?/whole number/:/מספר שלם/);
            const invalid=await plan();
            assert.throws(()=>parsePlanItem(invalid));
            assert.ok(await save.isDisabled());
            assert.equal(await page.locator('#active').getAttribute('data-dirty'),'true');
          }
          assert.equal(writes,0);
          assert.equal((await recorded()).warmupResults[0].amount,5);
          await planCount.fill(String(max));
          assert.equal(parsePlanItem(await plan()).warmupSets[0].amount,max);
          await count.fill(String(max));
          assert.ok(await save.isEnabled());
          await planCount.fill('8');
          assert.equal(parsePlanItem(await plan()).warmupSets[0].amount,8);
          assert.ok(await planCount.evaluate(node=>node.checkValidity()));
          await count.fill('08');
          await planWeight.clear();
          await planWeight.pressSequentially('32,5');
          assert.equal(parsePlanItem(await plan()).warmupSets[0].weight,32.5);
          for(const bad of ['1,000','32,','32,,5','1000.5','']){
            await planWeight.fill(bad);await planWeight.blur();
            if(bad==='1,000')assert.equal((await plan()).warmupSets[0].weight,null);
            assert.ok(!(await planWeight.evaluate(node=>node.checkValidity())));
            const invalid=await plan();
            assert.throws(()=>parsePlanItem(invalid));
            await weight.fill(bad);await weight.blur();
            if(bad==='1,000')for(const field of [planWeight,weight]){
              assert.equal(await field.inputValue(),bad);
              assert.match(await field.evaluate(node=>node.validationMessage),lang==='en'?/ambiguous/:/הפסיק/);
            }
            assert.equal(await weight.getAttribute('aria-invalid'),'true');
            assert.ok(await save.isDisabled());
          }
          assert.equal(writes,0);
          await planWeight.fill('0');
          assert.equal(parsePlanItem(await plan()).warmupSets[0].weight,0);
          assert.ok(await planWeight.evaluate(node=>node.checkValidity()));
          await weight.clear();
          await weight.pressSequentially('32,5');
          await save.click();
          await clean();
          assert.equal((await recorded()).warmupResults[0].weight,32.5);
          assert.equal(await weight.inputValue(),'32.5');
          assert.equal((await recorded()).warmupResults[0].done,true);
          assert.equal((await recorded()).warmupResults[0].amount,8);
          assert.equal(await count.inputValue(),'8');
          await count.fill('09');
          await weight.fill('35.50');
          fail=true;
          await save.click();
          await page.locator('#active [role=alert]').waitFor();
          assert.equal(await weight.inputValue(),'35.50');
          assert.equal(await page.locator('#active').getAttribute('data-dirty'),'true');
          assert.equal((await recorded()).warmupResults[0].weight,32.5);
          assert.equal((await recorded()).warmupResults[0].amount,8);
          assert.equal(await count.inputValue(),'09');
          fail=false;
          await save.click();await clean();
          assert.equal(await weight.inputValue(),'35.5');
          const result=await recorded();
          assert.equal(result.warmupResults[0].weight,35.5);
          assert.equal(result.warmupResults[0].amount,9);
          assert.equal(await count.inputValue(),'9');
          assert.equal(result.warmupResults[0].done,true);
          assert.deepEqual(result.results,initial.results);
          assert.deepEqual(result.warmupSets,initial.warmupSets);
          assert.equal(writes,3);
          if(lang==='en')assert.doesNotMatch(await page.locator('body').innerText(),/[א-ת]/);
          assert.deepEqual(errors,[]);
          console.log(name,lang,initial.unit,'PASS');
        } finally {await page.close();for(const fn of cleanup)fn();}
      }
    } finally {await browser.close();}
  }
} finally {await server.close();await rm(root,{recursive:true,force:true});}
