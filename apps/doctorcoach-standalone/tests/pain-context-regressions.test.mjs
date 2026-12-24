import {webcrypto} from 'node:crypto';import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import ts from 'typescript';import {readFileSync} from 'node:fs';import * as jsx from 'react/jsx-runtime';
const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
function load(file,modules,append=''){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../components/'+file,import.meta.url),'utf8')+append,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,crypto:webcrypto,require:k=>modules[k]??{}});return exports;}
test('workout state remounts when the authenticated owner changes',()=>{const e=load('training-workspace.tsx',{'react/jsx-runtime':jsx,'../lib/content':{exercises:[],templates:[]}});const a=e.WorkoutWorkspace({controller:{feed:{ownerId:'A'}}}),b=e.WorkoutWorkspace({controller:{feed:{ownerId:'B'}}});assert.notEqual(a.key,b.key);assert.equal(typeof a.type,'function');});
test('inline pain form stays mounted but hidden across a transient training auth error',()=>{let cursor=0;const states=[true,true],e=load('workout-pain-report.tsx',{'react/jsx-runtime':jsx,'react':{useState:()=>[states[cursor++],()=>{}],useRef:()=>({current:()=>{}}),useCallback:x=>x,useEffect:()=>{}},'./language-provider':{useLanguage:()=>({language:'en'})},'../lib/anatomy-lab':{anatomy3dLabEnabled:true},'./anatomy-pain-workspace':{AnatomyPainWorkspace:'PainWorkspace'}});const tree=e.WorkoutPainReport({controller:{auth:'error',feed:{ownerId:'A'}},context:{}});assert.ok(nodes(tree).some(n=>n.type==='PainWorkspace'));assert.ok(tree.props.hidden);});
test('a definite source rejection releases retry identity so the report can be edited',async()=>{let cursor=0,refCursor=0;const states=[],refs=[];class Failure extends Error{constructor(status){super('revoked');this.status=status;}}const structure={id:'point',side:'left'},e=load('anatomy-pain-workspace.tsx',{'react/jsx-runtime':jsx,'react':{useState(initial){const i=cursor++;if(!(i in states))states[i]=i===0?{structureId:'point',x:.2,y:.3,z:.4}:typeof initial==='function'?initial():initial;return [states[i],value=>{states[i]=value;}];},useRef(value){return refs[refCursor++]??=( {current:value});},useEffect:()=>{}},'../hooks/use-care':{CareRequestError:Failure,careRequest:async()=>{throw new Failure(403);},useCareResource:()=>({loading:false,error:'',status:200,data:{ownerId:'A',exercises:[]},reload:async()=>{}})},'../lib/anatomy-pain':{painStructures:[structure],painModelVersion:'model'},'../lib/content':{exercises:[]},'../lib/anatomy-pain-context':{painOptions:()=>[],painOccurrences:()=>[],painSetChoices:()=>[],painOccurrenceChoice:()=>'',painCanPlot:()=>true}},'\nexports.PrivatePain=PrivatePain;');function render(){cursor=refCursor=0;return e.PrivatePain({items:[],trainingBlocked:true,language:'en',bundle:{ownerId:'A',records:[]},invalidate:async()=>{},onDirty:()=>{}});}const tree=render();await nodes(tree).find(n=>n.type==='button'&&n.props.children==='Save pain report').props.onClick();await new Promise(r=>setImmediate(r));nodes(render()).find(n=>n.type==='button'&&n.props.children==='Retry').props.onClick();assert.equal(nodes(render()).find(n=>n.type==='fieldset').props.disabled,false);});
test('an ambiguous save retries its frozen payload after the live set/occurrence disappears',async()=>{
 let cursor=0,refCursor=0;
 const states=[],refs=[],sent=[];
 class Failure extends Error{status=503;}
 const e=load('anatomy-pain-workspace.tsx',{
  'react/jsx-runtime':jsx,
  react:{
   useState(initial){
    const i=cursor++;
    if(!(i in states))states[i]=typeof initial==='function'?initial():initial;
    return [states[i],v=>{states[i]=v;}];
   },
   useRef(value){return refs[refCursor++]??={current:value};},
   useEffect:()=>{}
  },
  './anatomy-pain-map':{AnatomyPainMap:'PainMap'},
  '../hooks/use-care':{
   CareRequestError:Failure,
   careRequest:async(_path,payload)=>{
    sent.push(structuredClone(payload));
    if(sent.length===1)throw new Failure();
    return {ownerId:'A',records:[]};
   },
   useCareResource:()=>({loading:false,error:'',status:200,data:{ownerId:'A',exercises:[]},reload:async()=>{}})
  },
  '../lib/anatomy-pain':{painStructures:[{id:'point',side:'left'}],painModelVersion:'model'},
  '../lib/content':{exercises:[]},
  '../lib/anatomy-pain-context':{
   painOptions:()=>[{id:'gone',source:'workout',en:'Synthetic'}],
   painOccurrences:context=>context.items,
   painOccurrenceChoice:items=>items[0]?.occurrenceId,
   painSetChoices:context=>context.items.length?[0,1]:[],
   painCanPlot:()=>true
  }
 },'\nexports.PrivatePain=PrivatePain;');
 const item={exerciseId:'gone',occurrenceId:'removed'};
 function render(items){
  cursor=refCursor=0;
  return nodes(e.PrivatePain({items:[],trainingBlocked:true,language:'en',bundle:{ownerId:'A',records:[]},
   context:{sessionId:'session',...item,items},invalidate:async()=>{},onDirty:()=>{}}));
 }
 render([item]).find(n=>n.type==='PainMap').props.onPick({structureId:'point',x:.2,y:.3,z:.4},'surface','front');
 const label=render([item]).find(n=>n.type==='label'&&n.props.children[0]==='Related working set — optional');
 nodes(label).find(n=>n.type==='select').props.onChange({target:{value:'1'}});
 const save=render([item]).find(n=>n.type==='button'&&n.props.children==='Save pain report');
 assert.equal(save.props.disabled,false);
 save.props.onClick();
 await new Promise(r=>setImmediate(r));
 assert.equal(sent.length,1);
 assert.ok(sent[0].id);
 assert.equal(sent[0].data.sessionId,'session');
 assert.equal(sent[0].data.occurrenceId,'removed');
 assert.equal(sent[0].data.exerciseId,'gone');
 assert.equal(sent[0].data.setIndex,1);
 assert.equal(sent[0].data.intensity,0);
 const button=render([]).find(n=>n.type==='button'&&n.props.children==='Retry save');
 assert.equal(button.props.disabled,false);
 button.props.onClick();
 await new Promise(r=>setImmediate(r));
 assert.equal(sent.length,2);
 assert.deepEqual(sent[1],sent[0]);
});
