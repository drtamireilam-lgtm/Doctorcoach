import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {readFileSync} from 'node:fs';
import * as goals from '../lib/smart-goals.ts';
import * as calendar from '../lib/training-calendar.ts';
const source=ts.transpileModule(readFileSync(new URL('../components/smart-goals.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function fixture(language,data){
 const states=new Map(),calls=[],exports={};let cursor=0,key='';
 const mocks={'react':{useState(v){const n=key+':'+cursor++;if(!states.has(n))states.set(n,typeof v==='function'?v():v);return [states.get(n),next=>states.set(n,typeof next==='function'?next(states.get(n)):next)];}},'react/jsx-runtime':jsx,'lucide-react':new Proxy({},{get:()=>()=>null}),'./language-provider':{useLanguage:()=>({language})},'../hooks/use-care':{useCareResource:url=>({data,error:'',loading:false,reload:async()=>{}}),useCareAction:()=>({busy:false,run:async fn=>fn()}),careRequest:async(url,p)=>{calls.push({url,p});return {ok:true};}},'../lib/smart-goals':goals,'../lib/training-calendar':calendar,'../lib/request-id':{requestId:()=>crypto.randomUUID()},'../lib/content':{exercises:[]}};
 vm.runInNewContext(source,{exports,require:k=>mocks[k],window:{confirm:()=>true}});
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
 const run=(fn,props)=>{key=fn.name;cursor=0;return nodes(fn(props));};
 return {root:props=>run(exports.SmartGoals,props),child:node=>run(node.type,node.props),calls};
}
const pending={id:'p',kind:'workouts',selector:{},target:4,startDay:'2026-11-25',endDay:'2026-12-31',status:'proposed',version:1,shared:true,programId:'prog',shareAvailable:true,progress:{state:'pending',current:null,percent:null,milestone:null}};
const active={...pending,id:'a',status:'active',shared:false,progress:{state:'in-progress',current:2,percent:50,milestone:50}};
for(const language of ['he','en'])test('home renders milestone, lets trainee accept explicit proposal, and validates account scope, '+language,async()=>{
 const bundle={ownerId:'owner',today:'2026-12-02',coach:false,canCreate:true,strength:[],rom:[],goals:[active,pending]},f=fixture(language,bundle);
 const head=f.root({ownerId:'owner'}),body=head.find(n=>n.type?.name==='GoalBody'),nodes=f.child(body);
 assert.equal(nodes.find(n=>n.props?.role==='progressbar').props['aria-valuenow'],50);
 const accept=nodes.find(n=>n.type==='button'&&n.props.children===(language==='he'?'אישור יעד':'Accept goal'));assert.ok(accept);
 accept.props.onClick();await new Promise(r=>setImmediate(r));assert.deepEqual({...f.calls[0].p},{action:'accept',id:'p',version:1,expectedOwnerId:'owner',clientId:undefined,workspaceId:undefined});
 const wrong=f.root({ownerId:'other'}).find(n=>n.type?.name==='GoalBody');assert.ok(!f.child(wrong).some(n=>n.props?.['data-goal']));
});
test('coach panel is collapsed until opened and never receives an accept button',()=>{
 const bundle={ownerId:'trainee',today:'2026-12-02',coach:true,canCreate:true,strength:[],rom:[],goals:[pending]},f=fixture('en',bundle);
 let nodes=f.root({clientId:'trainee',workspaceId:'workspace'});assert.ok(!nodes.some(n=>n.type?.name==='GoalBody'));nodes.find(n=>n.props?.['aria-expanded']===false).props.onClick();
 nodes=f.root({clientId:'trainee',workspaceId:'workspace'});const body=f.child(nodes.find(n=>n.type?.name==='GoalBody'));assert.ok(!body.some(n=>n.props?.children==='Accept goal'));
});
