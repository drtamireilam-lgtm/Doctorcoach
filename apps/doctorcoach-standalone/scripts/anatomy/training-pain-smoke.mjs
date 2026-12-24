/** Synthetic public models and account-scoped fixture records; never real health data. */
import {createRequire} from 'node:module';import tailwind from '@tailwindcss/postcss';
import {createServer} from 'vite';import react from '@vitejs/plugin-react';import {chromium} from '@playwright/test';import {mkdtemp,mkdir,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {resolve,join} from 'node:path';import assert from 'node:assert/strict';
const postcss=createRequire(import.meta.resolve('@tailwindcss/postcss'))('postcss');
// Compare exact scene pixels without HTML annotation text rasterization.
async function sceneImage(canvas){return canvas.screenshot({style:'.anatomy-annotation-card,.anatomy-annotation-lines{visibility:hidden!important}'});}
async function markCentre(map,he){await map.getByRole('combobox').selectOption('detail-left-soleus');await map.getByRole('button',{name:he?'סימון מרכז המבנה — מיקום משוער':'Mark structure centre — approximate location',exact:true}).click();}
async function awaitSignal(promise,label){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label)),30000);})]);}finally{clearTimeout(timer);}}
async function rememberContext(canvas){assert.ok(await canvas.evaluate(el=>{window.__painOldContext=el.getContext('webgl2')??el.getContext('webgl');return !!window.__painOldContext&&!window.__painOldContext.isContextLost();}));}
async function assertContextLost(page){await page.waitForFunction(()=>window.__painOldContext?.isContextLost()===true);}
const requestedWidth=process.env.DC_ANATOMY_WIDTH,testWidths=[320,390,430,768].filter(width=>!requestedWidth||String(width)===requestedWidth);
if(!testWidths.length)throw new Error('DC_ANATOMY_WIDTH must be 320, 390, 430 or 768');
const root=process.cwd(),fixture=await mkdtemp(join(tmpdir(),'dc-training-pain-')),evidence='/tmp/dc-anatomy-evidence/training-pain';await mkdir(evidence,{recursive:true});
const dialogUtilities=await postcss([tailwind()]).process('@import "tailwindcss" source(none);\n@source "../components/ui/dialog.tsx";',{from:resolve('app/workout-learning-utilities.css')});await writeFile(join(fixture,'dialog-utilities.css'),dialogUtilities.css);
await writeFile(join(fixture,'index.html'),'<html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:8px;background:#10202b;color:#eaf4fa;font-family:Arial}*{box-sizing:border-box}button,input,select,textarea{min-height:44px;max-width:100%}button{cursor:pointer}label{display:grid;gap:8px}fieldset{min-width:0}p{overflow-wrap:anywhere}</style><div id="root"></div><script type="module" src="/main.tsx"></script></html>');
await writeFile(join(fixture,'main.tsx'),`import React from 'react';import './dialog-utilities.css';import '/@fs/${root}/app/care.css';import {createRoot} from 'react-dom/client';import {AnatomyPainWorkspace} from '/@fs/${root}/components/anatomy-pain-workspace.tsx';import {WorkoutPainReport} from '/@fs/${root}/components/workout-pain-report.tsx';import {StartButton} from '/@fs/${root}/components/training-workspace.tsx';import {FinishWorkoutDialog} from '/@fs/${root}/components/workout-finish.tsx';import {CompletedMuscleMap} from '/@fs/${root}/components/completed-muscle-map.tsx';import {WorkoutMuscleMap} from '/@fs/${root}/components/workout-muscle-map.tsx';import {AnatomyModelViewer} from '/@fs/${root}/components/anatomy-model-viewer.tsx';import {ExerciseProgramAction} from '/@fs/${root}/components/exercise-program-action.tsx';import {anatomyModels} from '/@fs/${root}/lib/anatomy-models.ts';import {LanguageProvider,useLanguage} from '/@fs/${root}/components/language-provider.tsx';const sid='11111111-1111-4111-8111-111111111111',items=[{exerciseId:'custom-synthetic',occurrenceId:'custom-a',name:'תרגיל אישי סינתטי',customExercise:{name:'תרגיל אישי סינתטי',en:'Synthetic personal exercise'},results:[{done:false,amount:null,weight:null},{done:false,amount:null,weight:null}],workingSets:2,unit:'reps',sets:2},{exerciseId:'custom-synthetic',occurrenceId:'custom-b',name:'תרגיל אישי סינתטי',customExercise:{name:'תרגיל אישי סינתטי',en:'Synthetic personal exercise'},results:[{done:false,amount:null,weight:null},{done:false,amount:null,weight:null}],workingSets:2,unit:'reps',sets:2}];const session={id:sid,items,status:'active',startedAt:new Date().toISOString(),plannedSets:2};const controller={plan:items,access:{mode:'self',canStart:true},workoutPreference:{mode:'fixed'},refresh:async()=>true,auth:'ready',feed:{ownerId:'synthetic-owner',history:[]},busy:false,patch:async()=>null};function Overlay({language}){const [exercise,setExercise]=React.useState('lat-pulldown'),[model,setModel]=React.useState('detailed');return <><button id="overlay-bench" onClick={()=>setExercise('barbell-bench')}>Synthetic bench exercise</button><button id="overlay-shoulder" onClick={()=>setModel('shoulder')}>Synthetic partial shoulder</button><AnatomyModelViewer key={model} language={language} model={anatomyModels.find(m=>m.id===model)} exerciseId={exercise} autoOpen onExercise={()=>{}} onMuscle={()=>{}}/></>}const mapItem=(exerciseId,sets,extra={})=>({exerciseId,sets,reps:8,unit:'reps',weight:40,notes:'',dayId:'1',...extra});const mapPlan=[mapItem('barbell-bench',3,{occurrenceId:'bench-a'}),mapItem('barbell-bench',2,{occurrenceId:'bench-b'}),mapItem('barbell-row',4,{dayId:'2'}),mapItem('barbell-bench',8,{workoutSection:'warmup'}),mapItem('stretch-doorway-chest',4),mapItem('custom-map',2,{customExercise:{name:'תרגיל לא ממופה לבדיקה',en:'Unmapped fixture exercise'}}),mapItem('barbell-bench',21,{occurrenceId:'invalid-dose'})];const mapDays=[{id:'1',label:'A'},{id:'2',label:'B'},{id:'3',label:'C'}];function WorkoutMapFixture(){const [owner,setOwner]=React.useState('first'),[plan,setPlan]=React.useState(mapPlan);return <><label>Unrelated fixture focus<input id="map-unrelated-focus"/></label><button id="map-owner" onClick={()=>{setOwner('second');setPlan([mapItem('lateral-raise',4)]);}}>Synthetic account switch</button><button id="map-edit" onClick={()=>setPlan(old=>old.filter(item=>item.occurrenceId!=='bench-b'))}>Synthetic plan edit</button><WorkoutMuscleMap key={owner} items={plan} days={mapDays} initialDay="1"/></>}const doneItem=(exerciseId,done,sets=3)=>({...mapItem(exerciseId,sets),name:exerciseId,prescription:mapItem(exerciseId,sets),results:Array.from({length:sets},(_,i)=>({done:i<done,amount:8,weight:40}))});const doneSession=(id,date,items)=>({id,status:'completed',version:1,items,startedAt:date+'T10:00:00Z',finishedAt:date+'T11:00:00Z',before:0,after:0,plannedSets:items.reduce((n,i)=>n+i.sets,0),completedSets:items.reduce((n,i)=>n+i.results.filter(r=>r.done).length,0)});const doneHistory=[doneSession('history-a','2026-11-17',[doneItem('barbell-bench',2)]),doneSession('history-b','2026-11-16',[doneItem('barbell-bench',1),doneItem('front-squat',0)])];function CompletedFixture(){const [history,setHistory]=React.useState(doneHistory),[owner,setOwner]=React.useState('history-owner');return <><button id="history-missing" onClick={()=>setHistory(h=>h.map(s=>({...s,version:s.version+1,items:s.items.map(i=>({...i,prescription:undefined}))})))}>Synthetic missing baseline</button><button id="history-owner" onClick={()=>{setOwner('different-owner');setHistory([]);}}>Synthetic history owner change</button><CompletedMuscleMap key={owner} history={history}/></>}
function BeforeFixture({controller}){
 const [busy,setBusy]=React.useState(false);
 const start=async(_id,before)=>{
  setBusy(true);
  await new Promise(resolve=>{window.pendingStart={before,release:resolve};});
  setBusy(false);
  return null;
 };
 return <StartButton controller={{...controller,busy,start}} go={()=>{}}/>;
}
function FinishFixture({controller}){
 const [draft,setDraft]=React.useState(null);
 const [phase,setPhase]=React.useState('ready');
 const patch=async action=>{
  setPhase('saving');
  window.finishCalls=(window.finishCalls??0)+1;
  await new Promise(resolve=>{window.pendingFinish={action,release:resolve};});
  setPhase('checking');
  return null;
 };
 const refresh=async()=>{setPhase('ready');return true;};
 return <FinishWorkoutDialog draft={draft} onDraft={setDraft} session={session as any}
  controller={{...controller,patch,refresh,busy:phase==='saving',checkingFinish:phase==='checking'}}
  onClose={()=>{}} onSaved={()=>{}}/>;
}
function App(){const {language}=useLanguage();const [auth,setAuth]=React.useState('ready');const scopedController={...controller,auth};const [owner,setOwner]=React.useState('synthetic-owner');const mode=new URLSearchParams(location.search).get('mode');return mode==='completedmap'?<CompletedFixture/>:mode==='workoutmap'?<WorkoutMapFixture/>:mode==='multi'?<><div id="multi-first"><WorkoutPainReport controller={scopedController as any} context={{timing:'during',sessionId:sid,exerciseId:'custom-synthetic',occurrenceId:'custom-a',items}}/></div><div id="multi-second"><WorkoutPainReport controller={scopedController as any} context={{timing:'during',sessionId:sid,exerciseId:'custom-synthetic',occurrenceId:'custom-b',items}}/></div></>:mode==='before'?<BeforeFixture controller={scopedController}/>:mode==='finish'?<FinishFixture controller={scopedController}/>:mode==='inline'?<><button id="auth-toggle" onClick={()=>setAuth(a=>a==='ready'?'error':'ready')}>Toggle synthetic network error</button><label>Workout draft<input id="workout-draft"/></label><WorkoutPainReport controller={scopedController as any} context={mode==='before'?{timing:'before',exerciseId:'custom-synthetic',items}:{timing:'during',sessionId:sid,exerciseId:'custom-synthetic',occurrenceId:'custom-b',items}}/></>:mode==='overlay'?<Overlay language={language}/>:mode==='program'?<ExerciseProgramAction exerciseId="lat-pulldown" controller={{selectedPlanDay:'1',split:{days:[{id:'1',label:'A'},{id:'2',label:'B'}]},access:{canBuild:true},savePlan:async payload=>{const r=await fetch('/api/test-program',{method:'POST',body:JSON.stringify(payload)});return r.json();}} as any}/>:<><button id="switch-account" onClick={()=>setOwner('synthetic-other')}>Switch account test</button><AnatomyPainWorkspace key={owner} expectedOwner={owner} auth="ready"/></>}createRoot(document.getElementById('root')).render(<React.StrictMode><LanguageProvider><App/></LanguageProvider></React.StrictMode>);`);
const server=await createServer({configFile:false,define:{'process.env.NEXT_PUBLIC_DC_ANATOMY_TARGET':JSON.stringify('isolated-staging')},root:fixture,publicDir:resolve('public'),plugins:[react()],resolve:{alias:{'@':root,react:resolve('node_modules/react'),'react-dom':resolve('node_modules/react-dom')}},server:{host:'127.0.0.1',port:37859,strictPort:true,fs:{allow:[root,fixture]}}});await server.listen();let browser,currentPage;const checks=[],errors=[];
try{browser=await chromium.launch({headless:true,args:['--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
 const layoutPage=await browser.newPage({viewport:{width:320,height:900},isMobile:true,hasTouch:true});layoutPage.on('pageerror',e=>errors.push(e.message));await layoutPage.goto('http://127.0.0.1:37859/?lang=en&mode=workoutmap');await layoutPage.getByRole('button',{name:'Program muscle map',exact:true}).click();await layoutPage.getByRole('button',{name:'Pectoralis major',exact:true}).click();await layoutPage.getByRole('button',{name:'Muscle card and related exercises',exact:true}).click();const layoutDialog=layoutPage.getByRole('dialog');await layoutDialog.waitFor();const layoutBounds=await layoutDialog.evaluate(el=>{const b=el.getBoundingClientRect(),s=getComputedStyle(el);return {left:b.left,right:b.right,viewport:innerWidth,translate:s.translate,transform:s.transform};});assert.ok(layoutBounds.left>=0&&layoutBounds.right<=layoutBounds.viewport+1,'Production Tailwind dialog bounds: '+JSON.stringify(layoutBounds));await layoutDialog.getByRole('button',{name:'Back to map',exact:true}).click();await layoutDialog.waitFor({state:'hidden'});await layoutPage.setViewportSize({width:390,height:900});const probeMap=layoutPage.locator('.workout-muscle-map'),probeCanvas=probeMap.locator('canvas');await probeCanvas.waitFor();await layoutPage.waitForFunction(()=>!document.querySelector('.workout-muscle-map .anatomy-viewer-toolbar button')?.disabled);await probeMap.getByRole('button',{name:'Zoom in',exact:true}).click();const beforeProbe=await sceneImage(probeCanvas);await probeMap.getByRole('button',{name:'Muscle card and related exercises',exact:true}).click();await layoutDialog.waitFor();await layoutDialog.getByRole('button',{name:'Back to map',exact:true}).click();await layoutDialog.waitFor({state:'hidden'});const afterProbe=await sceneImage(probeCanvas);if(!beforeProbe.equals(afterProbe)){await writeFile(join(evidence,'camera-preflight-before.png'),beforeProbe);await writeFile(join(evidence,'camera-preflight-after.png'),afterProbe);}assert.ok(beforeProbe.equals(afterProbe),'preflight camera return image differs; inspect preflight artifacts');console.log('Production Tailwind bounds and camera return passed');await layoutPage.close();

 for(const lang of ['he','en'])for(const width of testWidths){
  console.log('Starting training/pain/learning case',lang,width);const he=lang==='he',page=await browser.newPage({viewport:{width,height:900},isMobile:width<768,hasTouch:width<768});currentPage=page;page.setDefaultTimeout(90000);
  page.on('console',message=>{if(message.type()==='error'&&message.text().includes('Encountered two children with the same key'))errors.push(message.text());});
  page.on('pageerror',e=>errors.push(e.message));let records=[],posts=[],failOnce=true,denied=false,ownerId='synthetic-owner';
  await page.route('**/api/media?kind=demo',route=>route.fulfill({json:{videos:[{id:'published-learning-demo',exerciseId:'barbell-bench',exerciseName:'Bench demonstration',kind:'demo',createdAt:'2026-01-01T12:00:00Z',caption:'Synthetic published demonstration',canDelete:true,published:true,feedback:[],sessionId:null,setIndex:null}],canManageDemo:true}}));await page.route('**/api/media/published-learning-demo',route=>route.fulfill({status:404,json:{error:'Synthetic unavailable media'}}));
  await page.route('**/api/wellness',route=>route.fulfill({json:{viewerId:ownerId,ownerId,self:true,today:'2026-01-02',records:[]}}));
  await page.route('**/api/anatomy-pain*',async route=>{if(denied)return route.fulfill({status:401,json:{error:'Sign in'}});if(new URL(route.request().url()).searchParams.has('catalog'))return route.fulfill({json:{ownerId,exercises:[{id:'custom-synthetic',he:'תרגיל אישי סינתטי',en:'Synthetic personal exercise',source:'personal'}]}});if(route.request().method()==='POST'){const p=route.request().postDataJSON();posts.push(p);if(failOnce){failOnce=false;return route.fulfill({status:503,json:{error:'Synthetic unavailable'}});}if(!records.some(r=>r.id===p.id))records.push({id:p.id,data:p.data,createdAt:new Date().toISOString()});}return route.fulfill({json:{ownerId,records}});});
  await page.goto('http://127.0.0.1:37859/?lang='+lang+'#learn?pain=1&exercise=lat-pulldown');const map=page.locator('.anatomy-pain-map');await map.getByRole('button',{name:he?'סימון מרכז המבנה — מיקום משוער':'Mark structure centre — approximate location',exact:true}).waitFor();await page.waitForFunction(()=>!document.querySelector('.anatomy-pain-map button')?.disabled);
  if(width===390){const canvas=map.locator('canvas');await map.getByRole('button',{name:he?'הגדלה':'Zoom in',exact:true}).click();await map.getByRole('button',{name:he?'הזזת המפה →':'Pan map →',exact:true}).click();const b=await canvas.boundingBox();let hit=false;for(const y of [.35,.45,.55]){for(const x of [.45,.5,.55,.6]){await canvas.click({position:{x:b.width*x,y:b.height*y}});if(await canvas.getAttribute('data-pain-marker')==='visible'){hit=true;break;}}if(hit)break;}assert.ok(hit,'raycast places a surface marker after pan/zoom');await canvas.click({position:{x:24,y:24}});assert.equal(await canvas.getAttribute('data-pain-marker'),'visible','outside-model click does not invent or erase a location');}
  await map.getByRole('combobox').selectOption('detail-left-soleus');await map.getByRole('button',{name:he?'סימון מרכז המבנה — מיקום משוער':'Mark structure centre — approximate location',exact:true}).click();
  assert.equal(await map.locator('canvas').getAttribute('data-pain-marker'),'visible');await map.getByRole('button',{name:he?'אחורי':'Back',exact:true}).click();assert.equal(await map.locator('canvas').getAttribute('data-pain-marker'),'visible','world-space marker survives view change');
  await page.getByLabel(he?'עוצמת כאב 0–10':'Pain intensity 0–10',{exact:true}).fill('0');await page.locator('textarea').fill('SYNTHETIC PRIVATE NOTE');
  const before=await map.locator('canvas').screenshot();await map.getByRole('button',{name:he?'קדמי':'Front',exact:true}).click();const back=await map.locator('canvas').screenshot();assert.notDeepEqual(before,back,'camera view changes');assert.equal(await map.locator('canvas').getAttribute('data-pain-marker'),'visible');
  await page.getByRole('button',{name:he?'שמירת דיווח כאב':'Save pain report',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(records.length,0);assert.equal(await page.locator('textarea').inputValue(),'SYNTHETIC PRIVATE NOTE');if(width===390){await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.getByRole('button',{name:he?'ניסיון שמירה חוזר':'Retry save',exact:true}).waitFor();assert.equal(await page.locator('textarea').inputValue(),'SYNTHETIC PRIVATE NOTE','same-owner revalidation preserves draft and retry identity');}await page.getByRole('button',{name:he?'ניסיון שמירה חוזר':'Retry save',exact:true}).click();await page.getByText(he?'הדיווח נשמר בחשבון שלך.':'Report saved to your account.',{exact:true}).waitFor();assert.equal(records.length,1);assert.equal(posts.length,2);assert.equal(posts[0].id,posts[1].id);assert.equal(records[0].data.intensity,0);assert.equal(records[0].data.exerciseId,'lat-pulldown');assert.equal(records[0].data.placement,'centre');assert.equal(records[0].data.view,'front','view is captured at placement, not rewritten by later presets');await page.getByRole('button',{name:he?'הצגת הנקודה על המודל':'Show point on model',exact:true}).click();assert.equal(await map.locator('canvas').getAttribute('data-pain-marker'),'visible');await page.getByRole('button',{name:he?'חזרה לדיווח החדש':'Return to the new draft',exact:true}).click();
  {const original=records[0];records.push({...original,id:'comparison-earlier',data:{...original.data,occurredAt:'2026-01-01T12:00:00Z',intensity:6}},{...original,id:'comparison-after',data:{...original.data,timing:'after',intensity:9}},{...original,id:'comparison-exercise',data:{...original.data,exerciseId:'custom-synthetic',intensity:8}},{...original,id:'comparison-old',data:{...original.data,modelVersion:'previous-model',intensity:2}},{...original,id:'comparison-right',data:{...original.data,side:'right',structureId:'detail-right-soleus',intensity:7}});await page.evaluate(()=>window.dispatchEvent(new Event('focus')));const comparison=page.getByRole('region',{name:he?'השוואת דיווחי כאב':'Compare pain reports',exact:true});await comparison.getByLabel(he?'סינון השוואה לפי תרגיל':'Comparison exercise filter').selectOption('lat-pulldown');await comparison.getByLabel(he?'סינון השוואה לפי הקשר לאימון':'Comparison workout timing filter').selectOption('before');assert.equal(await comparison.locator('tbody tr').count(),2);await comparison.getByText('-6',{exact:true}).waitFor();assert.ok(await comparison.locator('tbody tr').last().innerText().then(text=>text.includes('0/10')));await page.screenshot({path:join(evidence,'comparison-'+lang+'.png'),fullPage:true});}
  assert.ok(await page.evaluate(()=>!JSON.stringify({...localStorage,...sessionStorage}).includes('SYNTHETIC')&&!location.href.includes('NOTE')));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(evidence,`pain-${lang}-${width}.png`),fullPage:true});
  if(width===430){ownerId='synthetic-other';records=[];await page.locator('#switch-account').click();await page.getByText(he?'אין דיווחים שמורים.':'No saved reports.',{exact:true}).waitFor();assert.equal(await page.getByText('SYNTHETIC PRIVATE NOTE',{exact:true}).count(),0);}if(width===390){denied=true;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await page.getByText(he?'יש להתחבר כדי לשמור ולצפות בדיווחים.':'Sign in to save and view reports.',{exact:true}).waitFor();assert.equal(await page.getByText('SYNTHETIC PRIVATE NOTE',{exact:true}).count(),0);denied=false;}
  if(width===390){
   await page.reload();
   const note=page.locator('.anatomy-pain-fieldset textarea');
   const history=page.getByRole('region',{name:he?'היסטוריית דיווחי כאב':'Pain report history',exact:true});
   const retry=page.getByRole('button',{name:he?'ניסיון נוסף':'Retry',exact:true});
   await history.waitFor();
   // History can confirm a write on focus before its POST response reaches the form.
   await page.evaluate(()=>{
    const fetch=window.fetch.bind(window);
    window.heldReports=[];
    window.fetch=async(url,init)=>{
     const response=await fetch(url,init);
     if(url!=='/api/anatomy-pain'||init?.method!=='POST')return response;
     const body=await response.text();
     if(window.heldReports.length===1)window.fetch=fetch;
     return new Promise(resolve=>window.heldReports.push(()=>resolve(new Response(body,{status:response.status}))));
    };
   });
   const saveReport=page.getByRole('button',{name:he?'שמירת דיווח כאב':'Save pain report',exact:true});
   const startCount=posts.length;
   await markCentre(map,he);
   await note.fill('SYNTHETIC FIRST');
   await saveReport.click();
   await page.waitForFunction(()=>window.heldReports.length===1,null,{timeout:5000});
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await page.getByText(he?'הדיווח אומת בהיסטוריה ונשמר.':'Report confirmed in history and saved.',{exact:true}).waitFor();
   await markCentre(map,he);
   await note.fill('SYNTHETIC SECOND');
   await saveReport.click();
   await page.waitForFunction(()=>window.heldReports.length===2,null,{timeout:5000});
   await page.evaluate(async()=>{
    window.heldReports[0]();
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
   });
   assert.equal(await note.inputValue(),'SYNTHETIC SECOND');
   assert.ok(await note.isDisabled(),'the late response must not unlock a newer save');
   await page.evaluate(()=>window.heldReports[1]());
   await history.getByText('SYNTHETIC SECOND',{exact:true}).waitFor();
   assert.equal(await history.getByText('SYNTHETIC FIRST',{exact:true}).count(),1);
   assert.equal(await note.inputValue(),'');
   assert.equal(posts.length,startCount+2);
   assert.notEqual(posts.at(-2).id,posts.at(-1).id);
   console.log('PASS pain history confirmation before delayed POST',lang);
   // Reverse the response order. A pre-save history snapshot arrives after the POST.
   {
    let releaseRead,allowWrite,reads=0;
    const heldRead=new Promise(resolve=>{releaseRead=resolve;});
    const snapshotTaken=new Promise(resolve=>{allowWrite=resolve;});
    const race=async route=>{
     if(route.request().method()==='POST'){
      await awaitSignal(snapshotTaken,'focus did not read history');
      return route.fallback();
     }
     if(++reads!==1)return route.fallback();
     const snapshot=records.slice();
     allowWrite();
     await awaitSignal(heldRead,'save did not resolve during focus');
     return route.fulfill({json:{ownerId,records:snapshot}});
    };
    await markCentre(map,he);
    await note.fill('SYNTHETIC SAVED DURING REFRESH');
    await page.route('**/api/anatomy-pain',race);
    const writing=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/api/anatomy-pain'));
    await saveReport.click();
    await writing;
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    // The form stays hidden until access is revalidated by the read.
    const saved=page.locator('article').getByText('SYNTHETIC SAVED DURING REFRESH',{exact:true});
    await saved.waitFor({state:'attached',timeout:5000});
    assert.equal(await saved.isVisible(),false);
    const row=records.at(-1);
    records.push({...row,id:'synthetic-parallel',data:{...row.data,notes:'SYNTHETIC OTHER TAB'}});
    releaseRead();
    await history.getByText('SYNTHETIC OTHER TAB',{exact:true}).waitFor({timeout:10000});
    assert.equal(await saved.count(),1);
    assert.equal(posts.length,startCount+3,'refresh must never replay the write');
    assert.equal(reads,2,'only one follow-up read');
    await page.unroute('**/api/anatomy-pain',race);
    console.log('PASS late pre-save pain history refresh',lang);
   }
   await markCentre(map,he);
   await note.fill('SYNTHETIC DRAFT');
   // The server sends a denial status, but never finishes the response body.
   await page.evaluate(()=>{
    const fetch=window.fetch.bind(window);
    window.deniedSaves=0;
    window.fetch=(url,init)=>{
     if(url==='/api/anatomy-pain'&&init?.method==='POST'){
      window.deniedSaves++;
      return Promise.resolve(new Response(new ReadableStream(),{status:403}));
     }
     return fetch(url,init);
    };
   });
   await page.getByRole('button',{name:he?'שמירת דיווח כאב':'Save pain report',exact:true}).click();
   await retry.waitFor({timeout:5000});
   assert.equal(await history.count(),0);
   assert.equal(await note.count(),0);
   // A successful history request alone must not reopen a denied catalog.
   await page.evaluate(()=>{
    const fetch=window.fetch.bind(window);
    window.catalogDenials=0;
    window.fetch=(url,init)=>{
     if(url==='/api/anatomy-pain?catalog=1'&&window.catalogDenials<2){
      window.catalogDenials++;
      return Promise.resolve(new Response(null,{status:403}));
     }
     return fetch(url,init);
    };
   });
   for(const count of [1,2]){
    await retry.click();
    await page.waitForFunction(n=>window.catalogDenials===n,count,{timeout:5000});
    await retry.waitFor({timeout:5000});
    assert.equal(await history.count(),0);
    assert.equal(await note.count(),0);
   }
   await retry.click();
   await history.waitFor();
   assert.equal(await note.inputValue(),'SYNTHETIC DRAFT');
   assert.equal(await page.evaluate(()=>window.deniedSaves),1);
   await page.evaluate(()=>{
    const fetch=window.fetch.bind(window);
    window.fetch=(url,init)=>url==='/api/anatomy-pain'&&init?.method==='GET'
     ?Promise.resolve(new Response(new ReadableStream(),{status:401})):fetch(url,init);
    window.dispatchEvent(new Event('focus'));
   });
   await page.getByText(he?'יש להתחבר כדי לשמור ולצפות בדיווחים.':'Sign in to save and view reports.',{exact:true}).waitFor({timeout:5000});
   assert.equal(await note.count(),0);
   assert.equal(await history.count(),0);
   console.log('PASS pain denial, repeated catalog refusal and same-owner recovery',lang);
  }
  {
   records=[];posts=[];failOnce=false;ownerId='synthetic-owner';
   await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=inline');await page.locator('#workout-draft').fill('37.5');
   await page.getByRole('button',{name:he?'סימון כאב בתרגיל — רשות':'Mark pain in this exercise — optional',exact:true}).click();
   const inlineMap=page.locator('.anatomy-pain-map');await markCentre(inlineMap,he);
   await page.locator('textarea').fill('SYNTHETIC TRANSIENT DRAFT');await page.locator('#auth-toggle').click();assert.equal(await page.locator('textarea').isVisible(),false);await page.locator('#auth-toggle').click();assert.equal(await page.locator('textarea').inputValue(),'SYNTHETIC TRANSIENT DRAFT');
   assert.equal(await page.getByLabel(he?'הופעת התרגיל באימון':'Exercise occurrence in workout',{exact:false}).inputValue(),'custom-b');
   const setChoice=page.getByLabel(he?'סט עבודה קשור — רשות':'Related working set — optional',{exact:false});await setChoice.selectOption('1');await page.getByLabel(he?'הופעת התרגיל באימון':'Exercise occurrence in workout',{exact:false}).selectOption('custom-a');assert.equal(await setChoice.inputValue(),'','changing occurrence clears the set');await page.getByLabel(he?'הופעת התרגיל באימון':'Exercise occurrence in workout',{exact:false}).selectOption('custom-b');await setChoice.selectOption('1');
   await page.getByRole('button',{name:he?'שמירת דיווח כאב':'Save pain report',exact:true}).click();await page.getByText(he?'הדיווח נשמר בחשבון שלך.':'Report saved to your account.',{exact:true}).waitFor();assert.equal(posts.at(-1).data.setIndex,1);await page.getByText(he?'משויך לאימון · סט עבודה בזמן הדיווח 2':'Linked to a workout · Working set at report time 2',{exact:true}).waitFor();
   assert.equal(posts.at(-1).data.sessionId,'11111111-1111-4111-8111-111111111111');assert.equal(posts.at(-1).data.occurrenceId,'custom-b');assert.equal(posts.at(-1).data.timing,'during');
   await page.getByRole('button',{name:he?'סגירת מפת הכאב וחזרה לאימון':'Close pain map and return to workout',exact:true}).click();assert.equal(await page.locator('#workout-draft').inputValue(),'37.5');assert.ok(!page.url().includes('custom-synthetic'));
   await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=before');await page.getByRole('button',{name:he?'התחלת אימון':'Start workout',exact:true}).click();const beforeScore=page.getByRole('slider');await beforeScore.press('End');const scoreValue=await beforeScore.getAttribute('aria-valuenow');
   // Delay the reply. A late touch must not change the displayed score
   // or begin an unsent report that the start dialog would discard.
   const scoreRoot=page.locator('.score-input [data-slot="slider"]');
   const painSection=page.locator('.workout-pain-report');
   // This fixture only builds Tailwind utilities for the dialog.
   await page.addStyleTag({content:'.score-input [data-slot="slider"]{display:flex;width:100%;height:44px;touch-action:none}'});
   assert.equal(scoreValue,'10');
   await page.getByRole('dialog').locator('button.primary.wide').click();
   await page.waitForFunction(()=>window.pendingStart&&document.querySelector('button.primary.wide:disabled'));
   assert.equal(await scoreRoot.evaluate(el=>el.hasAttribute('data-disabled')),true);
   assert.equal(await page.evaluate(()=>window.pendingStart.before),Number(scoreValue));
   assert.equal(await painSection.evaluate(el=>el.inert),true);
   if(width<768)await scoreRoot.tap({force:true});
   else await scoreRoot.click({force:true});
   assert.equal(await beforeScore.getAttribute('aria-valuenow'),scoreValue);
   await page.evaluate(()=>window.pendingStart.release());
   await page.locator('.score-input [data-slot="slider"]:not([data-disabled])').waitFor();
   assert.equal(await painSection.evaluate(el=>el.inert),false);
   await beforeScore.press('Home');
   assert.equal(await beforeScore.getAttribute('aria-valuenow'),'0');
   await beforeScore.press('End');
   await page.getByRole('button',{name:he?'סימון כאב לפני האימון — רשות':'Mark pain before workout — optional',exact:true}).click();await page.getByLabel(he?'תרגיל קשור — רשות':'Related exercise — optional',{exact:false}).selectOption('custom-synthetic');await markCentre(page.locator('.anatomy-pain-map'),he);await page.getByRole('button',{name:he?'שמירת דיווח כאב':'Save pain report',exact:true}).click();await page.getByText(he?'הדיווח נשמר בחשבון שלך.':'Report saved to your account.',{exact:true}).waitFor();assert.equal(posts.at(-1).data.timing,'before');assert.equal(posts.at(-1).data.sessionId,undefined);assert.equal(await beforeScore.getAttribute('aria-valuenow'),scoreValue);
   await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=finish');const finishNote=page.locator('form textarea');await finishNote.fill('SYNTHETIC FINISH DRAFT');
   // A delayed finish can close the dialog without another discard prompt.
   // Keep the map locked through a lost reply until the active workout is verified.
   const finishForm=page.locator('form').filter({has:page.locator('textarea')});
   await finishForm.locator('input[required]').fill('3');
   await finishForm.locator('button[type="submit"]').click();
   await page.waitForFunction(()=>window.pendingFinish&&document.querySelector('form textarea')?.disabled);
   const report=page.locator('.workout-pain-report');
   const verifyLocked=async()=>{
    assert.equal(await report.evaluate(el=>el.inert),true);
    assert.equal(await report.locator('button').first().isDisabled(),true);
    await finishForm.dispatchEvent('submit',{cancelable:true,bubbles:true});
    assert.equal(await page.evaluate(()=>window.finishCalls),1);
   };
   await verifyLocked();
   assert.equal(await page.evaluate(()=>window.pendingFinish.action.after),3);
   await page.evaluate(()=>window.pendingFinish.release());
   const checkHistory=page.locator('[data-check-finish]');
   await checkHistory.waitFor();
   await verifyLocked();
   await checkHistory.click();
   await checkHistory.waitFor({state:'hidden'});
   assert.equal(await report.evaluate(el=>el.inert),false);
   assert.equal(await finishForm.locator('input[required]').inputValue(),'3');
   await page.getByRole('button',{name:he?'סימון כאב אחרי האימון — רשות':'Mark pain after workout — optional',exact:true}).click();
   await page.getByLabel(he?'תרגיל קשור — רשות':'Related exercise — optional',{exact:false}).selectOption('custom-synthetic');
   assert.equal(await page.getByLabel(he?'הופעת התרגיל באימון':'Exercise occurrence in workout',{exact:false}).inputValue(),'','repeated exercise requires an explicit occurrence');
   await page.getByLabel(he?'הופעת התרגיל באימון':'Exercise occurrence in workout',{exact:false}).selectOption('custom-a');
   await markCentre(page.locator('.anatomy-pain-map'),he);
   await page.getByRole('button',{name:he?'שמירת דיווח כאב':'Save pain report',exact:true}).click();await page.getByText(he?'הדיווח נשמר בחשבון שלך.':'Report saved to your account.',{exact:true}).waitFor();assert.equal(posts.at(-1).data.timing,'after');assert.equal(posts.at(-1).data.occurrenceId,'custom-a');assert.equal(await finishNote.inputValue(),'SYNTHETIC FINISH DRAFT');await page.screenshot({path:join(evidence,'finish-context-'+lang+'.png'),fullPage:true});
  }
  if(width===390){
   await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=multi');
   let releaseHistory,historyStarted;const historyGate=new Promise(r=>releaseHistory=r),historyEntered=new Promise(r=>historyStarted=r);let heldHistory=0;
   const historyRoute=async route=>{if(heldHistory<2){heldHistory++;if(heldHistory===2)historyStarted();await historyGate;}await route.fallback();};await page.route('**/api/anatomy-pain',historyRoute);
   const a=page.locator('#multi-first'),b=page.locator('#multi-second'),open=he?'סימון כאב בתרגיל — רשות':'Mark pain in this exercise — optional',activate=he?'הפעלת המפה בדיווח הזה':'Activate map in this report';
   await a.getByRole('button',{name:open,exact:true}).click();await awaitSignal(historyEntered,'history request was not captured');await b.getByRole('button',{name:open,exact:true}).click();await markCentre(b.locator('.anatomy-pain-map'),he);releaseHistory();await a.locator('textarea').waitFor();assert.equal(await a.locator('.anatomy-pain-map-suspended').count(),1,'late authorization does not steal the newer map');assert.equal(await b.locator('canvas').count(),1);await page.unroute('**/api/anatomy-pain',historyRoute);
   // Reload the fixture to clear the verified page-memory asset cache before testing a cold in-flight abort.
   await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=multi&cold=1');
   let releaseModel,modelStarted,finishModel,heldRequest,modelAborted;const abortedModel=new Promise(r=>modelAborted=r),finishedModel=new Promise(r=>finishModel=r);const abortedListener=request=>{if(request===heldRequest)modelAborted(request.failure());};page.on('requestfailed',abortedListener);const modelGate=new Promise(r=>releaseModel=r),modelEntered=new Promise(r=>modelStarted=r);let holdModel=true;const modelRoute=async route=>{const held=holdModel;if(held){holdModel=false;heldRequest=route.request();modelStarted();await modelGate;}try{await route.continue().catch(()=>{});}finally{if(held)finishModel();}};await page.route('**/anatomy/detailed.glb',modelRoute);
   await a.getByRole('button',{name:open,exact:true}).click();await awaitSignal(modelEntered,'pending model request was not captured');await b.getByRole('button',{name:open,exact:true}).click();await markCentre(b.locator('.anatomy-pain-map'),he);await b.locator('canvas[data-pain-marker="visible"]').waitFor();assert.ok((await awaitSignal(abortedModel,'suspended model request was not aborted'))?.errorText);releaseModel();await awaitSignal(finishedModel,'held model route did not finish');page.off('requestfailed',abortedListener);await page.unroute('**/anatomy/detailed.glb',modelRoute);assert.equal(await a.locator('canvas').count(),0,'aborted loading map cannot resurrect a renderer');assert.equal(await page.locator('canvas').count(),1);
   page.once('dialog',d=>d.accept());await b.getByRole('button',{name:he?'סגירת מפת הכאב וחזרה לאימון':'Close pain map and return to workout',exact:true}).click();
  }
  await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=multi');
  const first=page.locator('#multi-first'),second=page.locator('#multi-second'),openName=he?'סימון כאב בתרגיל — רשות':'Mark pain in this exercise — optional',activateName=he?'הפעלת המפה בדיווח הזה':'Activate map in this report';
  await first.getByRole('button',{name:openName,exact:true}).click();await markCentre(first.locator('.anatomy-pain-map'),he);await first.locator('textarea').fill('SYNTHETIC FIRST DRAFT');failOnce=true;await first.getByRole('button',{name:he?'שמירת דיווח כאב':'Save pain report',exact:true}).click();await first.getByRole('alert').waitFor();await rememberContext(first.locator('canvas'));
  await second.getByRole('button',{name:openName,exact:true}).click();await markCentre(second.locator('.anatomy-pain-map'),he);await second.locator('textarea').fill('SYNTHETIC SECOND DRAFT');await assertContextLost(page);
  assert.equal(await page.locator('canvas').count(),1,'opening another report releases the previous GPU scene');assert.equal(await first.locator('.anatomy-pain-map-suspended').count(),1);assert.equal(await first.locator('textarea').inputValue(),'SYNTHETIC FIRST DRAFT');
  for(const target of [first,second,first,second,first]){await rememberContext(page.locator('canvas'));await target.getByRole('button',{name:activateName,exact:true}).click();await target.locator('.anatomy-pain-map canvas[data-pain-marker="visible"]').waitFor();await assertContextLost(page);assert.equal(await page.locator('canvas').count(),1,'scene handoff has exactly one live canvas');}
  assert.equal(await first.locator('textarea').inputValue(),'SYNTHETIC FIRST DRAFT');assert.equal(await second.locator('textarea').inputValue(),'SYNTHETIC SECOND DRAFT');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await first.getByRole('button',{name:he?'ניסיון שמירה חוזר':'Retry save',exact:true}).click();await first.getByText(he?'הדיווח נשמר בחשבון שלך.':'Report saved to your account.',{exact:true}).waitFor();assert.equal(posts.at(-1).id,posts.at(-2).id);assert.deepEqual(posts.at(-1).data,posts.at(-2).data,'reactivation never rewrites the frozen retry payload');
  await second.getByRole('button',{name:activateName,exact:true}).click();await second.locator('canvas[data-pain-marker="visible"]').waitFor();await rememberContext(second.locator('canvas'));await first.locator('article').filter({hasText:'SYNTHETIC FIRST DRAFT'}).getByRole('button',{name:he?'הצגת הנקודה על המודל':'Show point on model',exact:true}).click();await first.locator('canvas[data-pain-marker="visible"]').waitFor();await assertContextLost(page);await first.getByRole('button',{name:he?'חזרה לדיווח החדש':'Return to the new draft',exact:true}).click();await first.locator('textarea').fill('SYNTHETIC UNSAVED AFTER RETRY');
  await page.screenshot({path:join(evidence,'scene-budget-'+lang+'-'+width+'.png'),fullPage:true});
  await rememberContext(first.locator('canvas'));page.once('dialog',dialog=>dialog.accept());await first.getByRole('button',{name:he?'סגירת מפת הכאב וחזרה לאימון':'Close pain map and return to workout',exact:true}).click();await assertContextLost(page);assert.equal(await page.locator('canvas').count(),0,'closing the active report does not auto-load an older scene');assert.equal(await second.locator('textarea').inputValue(),'SYNTHETIC SECOND DRAFT');await second.getByRole('button',{name:activateName,exact:true}).click();await second.locator('.anatomy-pain-map canvas[data-pain-marker="visible"]').waitFor();await rememberContext(second.locator('canvas'));page.once('dialog',d=>d.accept());await second.getByRole('button',{name:he?'סגירת מפת הכאב וחזרה לאימון':'Close pain map and return to workout',exact:true}).click();await assertContextLost(page);assert.equal(await page.locator('canvas').count(),0);
  await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=overlay');const viewer=page.locator('[data-model-id="detailed"]'),toggle=viewer.getByRole('button',{name:he?'הדגשת שרירי התרגיל':'Highlight exercise muscles',exact:true});await toggle.waitFor();await page.waitForFunction(()=>!document.querySelector('[data-model-id="detailed"] [aria-label="Camera"] button,[data-model-id="detailed"] [aria-label="מצלמה"] button')?.disabled);assert.ok(await viewer.locator('.anatomy-role-swatch').count());const highlighted=await viewer.locator('canvas').screenshot();await toggle.click();assert.notDeepEqual(highlighted,await viewer.locator('canvas').screenshot(),'roles visibly highlight real GLB meshes');await toggle.click();await page.screenshot({path:join(evidence,`overlay-${lang}-${width}.png`),fullPage:true});
  await page.locator('#overlay-bench').click();await viewer.getByRole('heading',{name:he?'לחיצת חזה במוט':'Barbell Bench Press',exact:true}).waitFor();
  const primary=viewer.locator('.anatomy-exercise-role--primary'),assisting=viewer.locator('.anatomy-exercise-role--secondary');assert.ok((await primary.innerText()).includes(he?'חזה גדול':'Pectoralis major'));assert.ok((await assisting.innerText()).includes(he?'כתף קדמית':'Anterior deltoid'));assert.ok((await assisting.innerText()).includes(he?'יד אחורית':'Triceps brachii'));assert.notEqual(await primary.evaluate(el=>getComputedStyle(el).borderInlineStartColor),await assisting.evaluate(el=>getComputedStyle(el).borderInlineStartColor));
  const bodyView=await viewer.locator('canvas').screenshot();await viewer.getByRole('button',{name:he?'התמקדות בשרירי התרגיל':'Focus exercise muscles',exact:true}).click();assert.notDeepEqual(bodyView,await viewer.locator('canvas').screenshot(),'exercise focus frames the actual mapped anatomy');
  await viewer.getByRole('combobox',{name:/^(Select structure|בחירת מבנה)$/}).selectOption('detail-clavicular-part-of-right-deltoid');await viewer.locator('.anatomy-selected-role').getByText(he?'שריר מסייע':'Assisting muscle',{exact:true}).waitFor();await page.screenshot({path:join(evidence,'bench-roles-'+lang+'-'+width+'.png'),fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(width===390){const picker=viewer.getByRole('combobox',{name:/^(Select structure|בחירת מבנה)$/});await picker.selectOption('detail-right-clavicle');await viewer.getByRole('button',{name:he?'בידוד המבנה':'Isolate structure',exact:true}).click();assert.ok(await viewer.getByRole('button',{name:he?'התמקדות בשרירי התרגיל':'Focus exercise muscles',exact:true}).isDisabled(),'bone isolation leaves no visible exercise muscles to focus');await viewer.getByRole('button',{name:he?'הצגת כל המבנים':'Show all structures',exact:true}).click();await page.locator('#overlay-shoulder').click();const partial=page.locator('[data-model-id="shoulder"]');await partial.locator('canvas').waitFor();await page.waitForFunction(()=>!document.querySelector('[data-model-id="shoulder"] .anatomy-viewer-toolbar button')?.disabled);await partial.locator('.anatomy-coverage-note').getByText(he?'כתף קדמית':'Anterior deltoid',{exact:false}).waitFor();assert.ok(!(await partial.locator('.anatomy-coverage-note').innerText()).includes('pectoralis-major'));await page.screenshot({path:join(evidence,'bench-partial-'+lang+'.png'),fullPage:true});}
  const mapWrites=[];const mapRequest=req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method()))mapWrites.push(req.url());};page.on('request',mapRequest);
  await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=workoutmap');const sentinel=JSON.stringify({started:true,selection:'detail-right-clavicle',isolated:true,hidden:['detail-clavicular-part-of-right-deltoid'],visible:['bone'],navigationArea:'foot'});await page.evaluate(value=>sessionStorage.setItem('dc-detailed-view',value),sentinel);const mapEntry=page.locator('.workout-muscle-map-entry');assert.equal(await mapEntry.locator('canvas').count(),0);await mapEntry.getByRole('button',{name:he?'מפת השרירים של התוכנית':'Program muscle map',exact:true}).click();const programMap=page.locator('.workout-muscle-map'),muscleCanvas=programMap.locator('canvas');await muscleCanvas.waitFor();await page.waitForFunction(()=>!document.querySelector('.workout-muscle-map .anatomy-viewer-toolbar button')?.disabled);
  assert.equal(await programMap.getByRole('combobox',{name:/^(Select structure|בחירת מבנה)$/}).inputValue(),'');const chestRow=()=>programMap.getByRole('row').filter({has:page.getByRole('button',{name:he?'חזה גדול':'Pectoralis major',exact:true})});assert.deepEqual(await chestRow().getByRole('cell').allTextContents(),['5','0','0']);await programMap.getByRole('button',{name:he?'חזה גדול':'Pectoralis major',exact:true}).click();const contributors=programMap.locator('.workout-muscle-contributions');assert.equal(await contributors.locator('li').count(),2);
  const colouring=programMap.getByRole('combobox',{name:he?/^צביעה לפי תרגיל/:/^Exercise colouring/});assert.equal(await colouring.locator('option').count(),3);const originalCanvas=await muscleCanvas.elementHandle();await colouring.selectOption('1');assert.ok(await originalCanvas.evaluate(el=>el===document.querySelector('.workout-muscle-map canvas')),'exercise switching retains one renderer');assert.equal(await page.locator('canvas').count(),1);
  await programMap.getByRole('combobox',{name:/^(Select structure|בחירת מבנה)$/}).selectOption('detail-clavicular-part-of-right-deltoid');await contributors.getByRole('heading',{name:he?'כתף קדמית · דלתואיד קדמי':'Anterior deltoid',exact:true}).waitFor();assert.equal(await programMap.getByRole('combobox',{name:/^(Select structure|בחירת מבנה)$/}).inputValue(),'detail-clavicular-part-of-right-deltoid');assert.equal(await contributors.locator('li').count(),2);
  console.log('Opening local learning',lang,width);
  // Local learning preserves the same owner-scoped scene and map selection.
  const sourcePicker=programMap.getByRole('combobox',{name:/^(Select structure|בחירת מבנה)$/});await sourcePicker.selectOption('detail-abdominal-part-of-right-pectoralis-major');await contributors.getByRole('heading',{name:he?'חזה גדול':'Pectoralis major',exact:true}).waitFor();let retainedImage;if(width===390){await programMap.getByRole('button',{name:he?'הגדלה':'Zoom in',exact:true}).click();retainedImage=await sceneImage(muscleCanvas);}
  const retainedCanvas=await muscleCanvas.elementHandle(),retainedHash=await page.evaluate(()=>location.hash),muscleLink=contributors.getByRole('button',{name:he?'כרטיס השריר ותרגילים קשורים':'Muscle card and related exercises',exact:true});await muscleLink.scrollIntoViewIfNeeded();if(width===390){await page.locator('#map-unrelated-focus').focus();await muscleLink.scrollIntoViewIfNeeded();}const originalY=await page.evaluate(()=>scrollY),opener=await muscleLink.elementHandle();if(width===390)await muscleLink.dispatchEvent('click');else await muscleLink.click();const learningDialog=page.getByRole('dialog');await learningDialog.waitFor();assert.equal(await page.locator('canvas').count(),1);assert.match(await learningDialog.getByRole('heading',{level:2}).innerText(),he?/פקטורליס/:/Pectoralis/);const dialogBounds=await learningDialog.evaluate(el=>{const b=el.getBoundingClientRect(),s=getComputedStyle(el);return {left:b.left,right:b.right,viewport:innerWidth,scroll:el.scrollWidth,client:el.clientWidth,transform:s.transform,translate:s.translate};});assert.ok(dialogBounds.left>=0&&dialogBounds.right<=dialogBounds.viewport+1&&dialogBounds.scroll<=dialogBounds.client+1,JSON.stringify(dialogBounds));
  await learningDialog.getByRole('combobox',{name:he?'סוג תרגיל':'Exercise type',exact:true}).selectOption('stretch');assert.equal(await learningDialog.locator('.atlas-exercises button').count(),1);await learningDialog.locator('.atlas-exercises button').click();await learningDialog.getByRole('heading',{name:he?'על התרגיל':'About this exercise',exact:true}).waitFor();await learningDialog.locator('.workout-demo summary').click();await learningDialog.getByText(he?'סרטוני ההדרכה יופיעו כאן':'Instructional videos will appear here',{exact:true}).waitFor();await learningDialog.getByRole('button',{name:he?'חזרה לכרטיס השריר':'Back to muscle card',exact:true}).click();await learningDialog.getByRole('combobox',{name:he?'סוג תרגיל':'Exercise type',exact:true}).selectOption('strength');if(!he&&width===390){for(const [label,instruction] of [['Machine Chest Press','Adjust the seat so the handles are at chest height, keep your back supported, and press and return with control.'],['Push-Up','Place your hands on a stable surface, lower your body as one unit, and press back up while keeping your trunk controlled.']]){await learningDialog.locator('.atlas-exercises').getByText(label,{exact:true}).click();await learningDialog.getByText(instruction,{exact:true}).first().waitFor();await learningDialog.getByRole('button',{name:'Back to muscle card',exact:true}).click();await learningDialog.getByRole('combobox',{name:'Exercise type',exact:true}).selectOption('strength');}}await learningDialog.locator('.atlas-exercises').getByText(he?'לחיצת חזה במוט':'Barbell Bench Press',{exact:true}).click();await learningDialog.getByRole('heading',{name:'Barbell Bench Press',exact:true}).or(learningDialog.getByRole('heading',{name:'לחיצת חזה במוט',exact:true})).waitFor();await learningDialog.getByText(he?'כתף קדמית · דלתואיד קדמי':'Anterior deltoid',{exact:true}).waitFor();await learningDialog.locator('.workout-demo summary').click();await learningDialog.locator('video').waitFor();assert.equal(await learningDialog.getByRole('button',{name:/הסרת סרטון|Remove video/}).count(),0,'learning never exposes admin video deletion');assert.equal(await learningDialog.locator('form').count(),0);await page.screenshot({path:join(evidence,'workout-learning-'+lang+'-'+width+'.png'),fullPage:false});
  console.log('Returning local learning',lang,width);await learningDialog.getByRole('button',{name:he?'חזרה למפה':'Back to map',exact:true}).click();await learningDialog.waitFor({state:'hidden'});await page.waitForFunction(el=>document.activeElement===el,opener);await page.waitForFunction(y=>Math.abs(scrollY-y)<2,originalY);assert.equal(await sourcePicker.inputValue(),'detail-abdominal-part-of-right-pectoralis-major');assert.equal(await colouring.inputValue(),'1');assert.equal(await page.evaluate(()=>location.hash),retainedHash);assert.ok(await retainedCanvas.evaluate(el=>el.isConnected&&el===document.querySelector('.workout-muscle-map canvas')));if(retainedImage){const returnedImage=await sceneImage(muscleCanvas);if(!returnedImage.equals(retainedImage)){await writeFile(join(evidence,'camera-before-'+lang+'-'+width+'.png'),retainedImage);await writeFile(join(evidence,'camera-after-'+lang+'-'+width+'.png'),returnedImage);}assert.ok(returnedImage.equals(retainedImage),'learning return camera image differs; inspect camera-before/after artifacts');}
  await contributors.locator('li').first().getByRole('button').click();await learningDialog.getByRole('heading',{name:he?'על התרגיל':'About this exercise',exact:true}).waitFor();await page.keyboard.press('Escape');await learningDialog.waitFor({state:'hidden'});assert.equal(await sourcePicker.inputValue(),'detail-abdominal-part-of-right-pectoralis-major');
  console.log('Local learning return complete',lang,width);if(width===390){const anatomyViewer=programMap.locator('[data-model-id="detailed"]');await anatomyViewer.getByRole('button',{name:he?'מידע ותרגילים':'Explore & exercises',exact:true}).last().click();const modelLink=anatomyViewer.getByRole('button',{name:he?'פתיחת כרטיס השריר':'Open muscle learning card',exact:true}),modelOpener=await modelLink.elementHandle();await page.locator('#map-unrelated-focus').focus();await modelLink.scrollIntoViewIfNeeded();await modelLink.dispatchEvent('click');await learningDialog.waitFor();await page.keyboard.press('Escape');await learningDialog.waitFor({state:'hidden'});await page.waitForFunction(el=>document.activeElement===el,modelOpener);const preview=anatomyViewer.locator('.anatomy-learning-preview');await preview.getByRole('button',{name:he?'חיזוק ותנועה':'Strength and movement',exact:true}).click();const previewLink=preview.locator('.anatomy-preview-links button').first(),previewOpener=await previewLink.elementHandle();await page.locator('#map-unrelated-focus').focus();await previewLink.scrollIntoViewIfNeeded();await previewLink.dispatchEvent('click');await learningDialog.waitFor();await page.keyboard.press('Escape');await learningDialog.waitFor({state:'hidden'});await page.waitForFunction(el=>document.activeElement===el,previewOpener);}
  assert.match(await programMap.locator('[role="status"] li').filter({hasText:he?'מספר הסטים':'integer'}).innerText(),he?/לחיצת חזה במוט/:/Barbell Bench Press/);
  const scopePicker=programMap.getByRole('combobox',{name:he?/^תצוגת אימון/:/^Workout scope/});await rememberContext(muscleCanvas);await scopePicker.selectOption('week');await assertContextLost(page);await muscleCanvas.waitFor();await programMap.getByRole('heading',{name:he?'סיכום שבועי מתוכנן':'Planned weekly overview',exact:true}).first().waitFor();assert.deepEqual(await chestRow().getByRole('cell').allTextContents(),['5','0','0']);assert.equal(await programMap.getByRole('combobox',{name:/^(Select structure|בחירת מבנה)$/}).inputValue(),'');assert.equal(await colouring.locator('option').count(),4);await programMap.getByRole('button',{name:he?'חזה גדול':'Pectoralis major',exact:true}).click();assert.equal(await contributors.locator('li').count(),2);await programMap.getByText(he?'תרגיל לא ממופה לבדיקה':'Unmapped fixture exercise',{exact:false}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(evidence,'workout-map-'+lang+'-'+width+'.png'),fullPage:true});await rememberContext(muscleCanvas);await scopePicker.selectOption('3');await assertContextLost(page);await programMap.getByText(he?'אין תרגילים באימון הזה.':'No exercises in this workout.',{exact:true}).waitFor();assert.equal(await page.locator('canvas').count(),0);
  await scopePicker.selectOption('1');await muscleCanvas.waitFor();await rememberContext(muscleCanvas);await mapEntry.getByRole('button',{name:he?'סגירת מפת שרירי האימון':'Close workout muscle map',exact:true}).click();await assertContextLost(page);assert.equal(await page.locator('canvas').count(),0);await mapEntry.getByRole('button',{name:he?'מפת השרירים של התוכנית':'Program muscle map',exact:true}).click();await muscleCanvas.waitFor();await programMap.getByRole('button',{name:he?'הסתרת מודל הגוף':'Hide body model',exact:true}).click();assert.equal(await page.locator('canvas').count(),0);assert.deepEqual(await chestRow().getByRole('cell').allTextContents(),['5','0','0']);await programMap.getByRole('button',{name:he?'חזה גדול':'Pectoralis major',exact:true}).click();assert.equal(await contributors.locator('li').count(),2);
  if(width===390){await contributors.locator('li').first().getByRole('button').click();await learningDialog.waitFor();await page.locator('#map-edit').dispatchEvent('click');await learningDialog.waitFor({state:'hidden'});assert.equal(await page.locator('canvas').count(),0);await mapEntry.getByRole('button',{name:he?'מפת השרירים של התוכנית':'Program muscle map',exact:true}).click();await muscleCanvas.waitFor();assert.deepEqual(await chestRow().getByRole('cell').allTextContents(),['3','0','0']);await rememberContext(muscleCanvas);await programMap.getByRole('button',{name:he?'חזה גדול':'Pectoralis major',exact:true}).click();await contributors.locator('li').first().getByRole('button').click();await learningDialog.waitFor();await page.locator('#map-owner').dispatchEvent('click');await learningDialog.waitFor({state:'hidden'});await assertContextLost(page);assert.equal(await page.locator('canvas').count(),0);await mapEntry.getByRole('button',{name:he?'מפת השרירים של התוכנית':'Program muscle map',exact:true}).click();await muscleCanvas.waitFor();assert.equal(await programMap.getByRole('combobox',{name:/^(Select structure|בחירת מבנה)$/}).inputValue(),'');assert.equal(await contributors.locator('li').count(),0);assert.equal(await programMap.getByRole('row').filter({has:page.getByRole('button',{name:he?'חזה גדול':'Pectoralis major',exact:true})}).count(),0);}
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('dc-detailed-view')),sentinel,'program map must neither hydrate nor overwrite the learning atlas state');assert.deepEqual(mapWrites,[],'program map performs no writes');page.off('request',mapRequest);
  let program;await page.route('**/api/test-program',async route=>{program=route.request().postDataJSON();return route.fulfill({json:program});});await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=program');await page.getByRole('combobox').selectOption('2');await page.getByRole('button',{name:he?'הוספה לתוכנית':'Add to program',exact:true}).click();await page.getByText(he?'התרגיל נוסף. התרגילים והביצועים הקודמים נשמרו.':'Exercise added. Existing prescriptions and workout history are preserved.',{exact:true}).waitFor();assert.equal(program.dayId,'2');assert.equal(program.exerciseId,'lat-pulldown');assert.ok(program.occurrenceId);
  // Actual completed-set map: snapshot comparison, performed week, local learning and ownership.
  const historyWrites=[];const historyRequest=req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method()))historyWrites.push(req.url());};page.on('request',historyRequest);
  await page.goto('http://127.0.0.1:37859/?lang='+lang+'&mode=completedmap');const historyEntry=page.locator('.completed-muscle-map-entry');assert.equal(await historyEntry.locator('canvas').count(),0);await historyEntry.getByRole('button',{name:he?'מפת השרירים שבוצעו':'Completed workout muscle map',exact:true}).click();const historyMap=page.locator('.completed-muscle-map'),historyScene=historyMap.locator('.workout-muscle-map'),historyCanvas=historyScene.locator('canvas');await historyCanvas.waitFor();await page.waitForFunction(()=>!document.querySelector('.completed-muscle-map .anatomy-viewer-toolbar button')?.disabled);const completedChest=()=>historyScene.getByRole('row').filter({has:page.getByRole('button',{name:he?'חזה גדול':'Pectoralis major',exact:true})});assert.deepEqual(await completedChest().getByRole('cell').allTextContents(),['2','0','0']);const comparison=historyMap.getByRole('region',{name:he?'תכנון מול ביצוע לפי שריר ותפקיד':'Planned versus completed by muscle and role',exact:true});assert.deepEqual((await comparison.getByRole('row').filter({has:page.getByRole('rowheader',{name:he?'חזה גדול':'Pectoralis major',exact:true})}).getByRole('cell').allTextContents()).slice(-3),['3','2','−1']);await historyMap.getByRole('combobox',{name:he?'תקופת הסיכום':'Summary scope',exact:true}).selectOption('week');await historyCanvas.waitFor();assert.deepEqual(await completedChest().getByRole('cell').allTextContents(),['3','0','0']);assert.ok((await comparison.innerText()).includes('−3'));await historyScene.getByRole('button',{name:he?'חזה גדול':'Pectoralis major',exact:true}).click();await historyScene.getByRole('button',{name:he?'כרטיס השריר ותרגילים קשורים':'Muscle card and related exercises',exact:true}).click();await page.getByRole('dialog').waitFor();assert.equal(await page.locator('canvas').count(),1);await page.keyboard.press('Escape');await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(await historyScene.locator('.workout-muscle-contributions li').count(),2);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:join(evidence,'completed-map-'+lang+'-'+width+'.png'),fullPage:true});await historyMap.getByLabel(he?'תאריך בשבוע המבוקש':'Date within the week',{exact:true}).fill('2026-10-01');await historyMap.getByText(he?'אין אימונים שהושלמו בשבוע הזה.':'No completed workouts in this week.',{exact:true}).waitFor();assert.equal(await page.locator('canvas').count(),0);await historyMap.getByRole('combobox',{name:he?'תקופת הסיכום':'Summary scope',exact:true}).selectOption('session');await historyCanvas.waitFor();await page.locator('#history-missing').click();await historyMap.getByText(he?'השוואה לתכנון אינה זמינה:':'Historical plan comparison is unavailable:',{exact:false}).waitFor();assert.equal(await historyMap.getByRole('region',{name:he?'תכנון מול ביצוע לפי שריר ותפקיד':'Planned versus completed by muscle and role',exact:true}).count(),0);await historyScene.getByRole('button',{name:he?'חזה גדול':'Pectoralis major',exact:true}).click();await historyScene.getByRole('button',{name:he?'כרטיס השריר ותרגילים קשורים':'Muscle card and related exercises',exact:true}).click();await page.getByRole('dialog').waitFor();await page.locator('#history-owner').dispatchEvent('click');await page.getByRole('dialog').waitFor({state:'hidden'});assert.equal(await page.locator('canvas').count(),0);assert.equal(await historyEntry.getByRole('button',{name:he?'מפת השרירים שבוצעו':'Completed workout muscle map',exact:true}).getAttribute('aria-expanded'),'false');assert.deepEqual(historyWrites,[]);page.off('request',historyRequest);
  checks.push({lang,width,completedMuscleMap:true,painRetry:true,private:true,overlay:true,programDay:true,singlePainScene:true,draftsAcrossMapHandoff:true,workingSetReference:true,historyComparison:true});await page.close();
 }
 assert.deepEqual(errors,[]);await writeFile(join(evidence,'browser.json'),JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks:checks.length,errors}));
}catch(error){if(currentPage&&!currentPage.isClosed()){await currentPage.screenshot({path:join(evidence,'failure.png'),fullPage:true}).catch(()=>{});await writeFile(join(evidence,'failure.json'),JSON.stringify({message:error.message,browserErrors:errors,html:await currentPage.content()},null,2));}throw error;}finally{await browser?.close();await server.close();}
