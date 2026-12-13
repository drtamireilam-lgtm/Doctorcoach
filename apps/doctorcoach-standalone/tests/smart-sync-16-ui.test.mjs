import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {readFileSync} from 'node:fs';
import {prepareQueuedSet,matchQueuedSet,serverSetForQueue} from '../lib/workout-sync.ts';
import {defaultPrescription,updateSet} from '../lib/training.ts';
const source=ts.transpileModule(readFileSync(new URL('../components/workout-sync-status.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const item={...defaultPrescription('bench'),occurrenceId:'slot',name:'Bench',sets:1,results:[{done:false,amount:8,weight:20}]};
const session={id:'session',status:'active',items:[item],version:1};
const q=prepareQueuedSet('owner',session,{action:'set',exerciseId:'bench',occurrenceId:'slot',setIndex:0,done:true,amount:8,weight:30,actualRpe:7});
function render(language,patch={}){const exports={},calls=[],controller={auth:'ready',feed:{ownerId:'owner',active:session},queuedSets:[q],offline:true,syncIssue:false,busy:false,refresh:async()=>calls.push('refresh'),discardQueuedSet:async q=>calls.push(q.key),...patch};
 const mocks={'react/jsx-runtime':jsx,'./language-provider':{useLanguage:()=>({language})},'../lib/workout-sync':{matchQueuedSet,serverSetForQueue},'lucide-react':new Proxy({},{get:()=>()=>null})};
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
