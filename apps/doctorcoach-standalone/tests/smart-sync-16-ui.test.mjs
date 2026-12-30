import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {readFileSync} from 'node:fs';
import {effortName,effortValue} from '../lib/effort.ts';
import {fromKg} from '../lib/load-units.ts';
import {queuedSetUnits,prepareQueuedSet,matchQueuedSet,serverSetForQueue} from '../lib/workout-sync.ts';
import {defaultPrescription,updateSet,formatDate,unitLabels} from '../lib/training.ts';
const source=ts.transpileModule(readFileSync(new URL('../components/workout-sync-status.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const item={...defaultPrescription('bench'),occurrenceId:'slot',name:'Bench',sets:1,results:[{done:false,amount:8,weight:20}]};
const session={id:'session',status:'active',startedAt:'2026-12-15T10:00:00Z',before:0,items:[item],version:1};
const q=prepareQueuedSet('owner',session,{action:'set',exerciseId:'bench',occurrenceId:'slot',setIndex:0,done:true,amount:8,weight:30,actualRpe:7});
function render(language,patch={},displayUnit='kg'){const exports={},calls=[],controller={auth:'ready',feed:{ownerId:'owner',active:session},queuedSets:[q],offline:true,syncIssue:false,busy:false,refresh:async()=>calls.push('refresh'),discardQueuedSet:async q=>calls.push(q.key),...patch};
 const mocks={'./load-unit-picker':{useLoadUnit:()=>displayUnit},'../lib/load-units':{fromKg},
  '../lib/effort':{effortName,effortValue},'../lib/training':{formatDate,unitLabels},'react/jsx-runtime':jsx,'./language-provider':{useLanguage:()=>({language})},'../lib/workout-sync':{queuedSetUnits,matchQueuedSet,serverSetForQueue},'lucide-react':new Proxy({},{get:()=>()=>null})};
 vm.runInNewContext(source,{exports,require:k=>mocks[k],window:{confirm:()=>true}});
 const tree=exports.WorkoutSyncStatus({controller});
 const children=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(children)];
 const text=n=>n==null||typeof n==='boolean'?'':typeof n==='object'?[n.props?.children].flat(Infinity).map(text).join(' '):String(n);
 return {tree,nodes:children(tree),text:text(tree),calls,controller};
}
for(const language of ['he','en'])test('device-only sync status is explicit, bilingual, recoverable, and owner scoped '+language,async()=>{
 const r=render(language);assert.ok(r.text.includes(language==='he'?'ללא חיבור':'Offline'));assert.ok(r.text.includes(language==='he'?'סטים בתור הסנכרון':'sets in the sync queue'));assert.equal(r.nodes.filter(n=>n.props?.role==='alert').length,0);
 const button=r.nodes.find(n=>n.type==='button');await button.props.onClick();assert.deepEqual(r.calls,['refresh']);
 assert.equal(render(language,{auth:'required'}).tree,null);
 assert.equal(render(language,{offline:false,feed:{ownerId:'other',active:session}}).tree,null);
});
test('conflict displays local values, does not auto overwrite, and requires explicit discard',()=>{
 const changed={...session,items:updateSet(session.items,{exerciseId:'bench',occurrenceId:'slot',setIndex:0,done:true,amount:8,weight:55,actualRpe:8})};
 const r=render('en',{offline:false,feed:{ownerId:'owner',active:changed},syncIssue:true});
 assert.ok(r.nodes.some(n=>n.props?.role==='alert'));assert.ok(/30\s+kg/.test(r.text));const discard=r.nodes.find(n=>n.type==='button'&&n.props.children==='Discard local entry');discard.props.onClick();assert.deepEqual(r.calls,[q.key]);
});

for(const language of ['he','en'])test('conflict comparison is scoped to the same workout and occurrence '+language,()=>{
 const changed={...session,items:updateSet(session.items,{exerciseId:'bench',occurrenceId:'slot',setIndex:0,done:true,amount:8,weight:55,actualRpe:8,painDuring:3})};
 const compare=active=>render(language,{offline:false,feed:{ownerId:'owner',active},syncIssue:true});
 const r=compare(changed);
 assert.ok(r.text.includes(language==='he'?'במכשיר':'On device'));
 assert.ok(r.text.includes(language==='he'?'בשרת':'On server'));
 assert.match(r.text,/30 kg.*RPE\s+7.*55 kg.*RPE\s+8.*3\s*\/10/);
 for(const other of [{...changed,id:'another'},{...changed,items:[{...changed.items[0],occurrenceId:'other-slot'}]},{...changed,items:[{...changed.items[0],effortScale:'rir'}]}]){
  assert.doesNotMatch(compare(other).text,/55 kg|Bench/);
 }
 assert.doesNotMatch(compare(session).text,/20 kg/);
});

for(const language of ['he','en'])test('offline conflict compares the completed workout even after another workout starts '+language,()=>{
 const completed={...session,status:'completed',finishedAt:'2026-12-15T11:00:00Z',
  items:updateSet(session.items,{exerciseId:'bench',occurrenceId:'slot',setIndex:0,done:true,amount:8,weight:56,actualRpe:9,painDuring:2})};
 const current={...session,id:'next',items:[{...item,name:'Next bench',results:[{done:true,amount:8,weight:99}]}]};
 const compare=(active,history,ownerId='owner')=>render(language,{offline:false,feed:{ownerId,active,history},syncIssue:true});
 for(const active of [null,current]){
  const r=compare(active,[{...completed,id:'unrelated',items:current.items},completed]);
  assert.ok(r.text.includes(language==='he'?'אימון שהסתיים':'Completed workout'));
  assert.ok(r.text.includes(formatDate(completed.startedAt,language)));
  assert.match(r.text,/30 kg.*RPE\s+7.*56 kg.*RPE\s+9.*2\s*\/10/);
  assert.doesNotMatch(r.text,/Next bench|99 kg/);
  assert.equal(r.nodes.filter(n=>n.props?.['data-sync-value']==='server').length,1);
  assert.deepEqual(r.calls,[]);
 }
 assert.equal(compare(null,[completed],'other').tree,null);
 for(const history of [[],[{...completed,id:'other'}],[{...completed,status:'cancelled'}],
    [{...completed,startedAt:'2026-12-15T09:00:00Z'}],[{...completed,before:3}],
    [{...completed,items:[{...completed.items[0],occurrenceId:'other-slot'}]}],
    [{...completed,items:[{...completed.items[0],effortScale:'rir'}]}]]){
  assert.doesNotMatch(compare(current,history).text,/Bench|56 kg|99 kg|2026/);
 }
});

for(const language of ['he','en'])test('interrupted replay waits for verification before inferring conflicts '+language,()=>{
 const partial={...session,items:updateSet(session.items,{exerciseId:'bench',occurrenceId:'slot',setIndex:0,done:true,amount:8,weight:55,actualRpe:8})};
 const feed={ownerId:'owner',active:partial};
 const pending=render(language,{feed,offline:true,syncIssue:false});
 assert.ok(pending.text.includes(language==='he'?'סטים בתור הסנכרון':'sets in the sync queue'));
 assert.equal(pending.nodes.some(n=>n.props?.role==='alert'),false);
 assert.equal(pending.nodes.some(n=>n.props?.['data-sync-value']==='server'),false);
 for(const offline of [true,false]){
  const confirmed=render(language,{feed,offline,syncIssue:true});
  assert.ok(confirmed.nodes.some(n=>n.props?.role==='alert'));
  assert.match(confirmed.text,/30 kg.*55 kg/);
  assert.equal(confirmed.nodes.find(n=>n.type==='button').props.disabled,offline);
 }
});

for(const language of ['he','en'])test('paused workout offers an access recheck and keeps the queued values '+language,async()=>{
 const renderPaused=queuedSets=>render(language,{workoutAccessPaused:true,syncIssue:queuedSets.length>0,offline:false,queuedSets});
 for(const queued of [[],[q]]){
  const r=renderPaused(queued);
  assert.ok(r.text.includes(language==='he'?'הגישה':'access'));
  assert.ok(r.nodes.some(n=>n.props?.['data-access-paused']));
  assert.equal(r.text.includes('30 kg'),queued.length>0);
  assert.doesNotMatch(r.text,/Offline — device logging|תיעוד במכשיר/);
  const retry=r.nodes.find(n=>n.type==='button'&&n.props.children.includes(language==='he'?'בדיקת גישה מחדש':'Recheck access'));
  await retry.props.onClick();
  assert.deepEqual(r.calls,['refresh']);
 }
});

for(const language of ['he','en'])test('a stalled local read offers retry without claiming an empty queue '+language,async()=>{
 const state={offline:false,queuedSets:[],storageRetry:true};
 const r=render(language,state);
 const retry=r.nodes.find(n=>n.props?.['data-storage-retry']);
 assert.ok(retry);
 assert.ok(r.text.includes(language==='he'?'בדיקה חוזרת במכשיר':'Retry device storage'));
 assert.ok(!r.text.includes('0'));
 await retry.props.onClick();
 assert.deepEqual(r.calls,['refresh']);
 assert.equal(render(language,{...state,auth:'required'}).tree,null);
 assert.equal(render(language,{...state,storageRetry:false}).tree,null);
 assert.equal(render(language,{...state,busy:true}).nodes.find(n=>n.props?.['data-storage-retry']).props.disabled,true);
});

for(const language of ['he','en'])test('review keeps the original units and distinguishes close weights '+language,()=>{
 const exercise={...item,unit:'minutes',effortScale:'rir',targetRpe:8,load:{sourceValue:20,sourceUnit:'kg',basis:'per-side'}};
 const original={...session,items:[exercise]};
 const edit={action:'set',exerciseId:'bench',occurrenceId:'slot',setIndex:0,done:true,amount:8,weight:30,actualRpe:10};
 const queued=prepareQueuedSet('owner',original,edit);
 const compare=active=>render(language,{queuedSets:[queued],offline:false,feed:{ownerId:'owner',active},syncIssue:true},'lb').text.replace(/\s+/g,' ');
 const changed={...original,items:updateSet(original.items,{...edit,weight:30.000001,actualRpe:9.5})};
 const close=compare(changed);
 assert.match(close,/30 kg.*RIR 2.*RIR 0.*30\.000001 kg.*RIR 2.*RIR 0\.5/);
 const replaced=compare({...session,items:[{...item,name:'Replacement'}]});
 assert.ok(replaced.includes(language==='he'?'66.1387 lb לכל צד × 8 דקות':'66.1387 lb per side × 8 minutes'),replaced);
 assert.doesNotMatch(replaced,/Replacement|RPE/);
});
