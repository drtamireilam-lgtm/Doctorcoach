import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {readFileSync} from 'node:fs';
import * as board from '../lib/smart-coach-board.ts';
const source=ts.transpileModule(readFileSync(new URL('../components/smart-coach-board.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(language,api){
 const states=[],effects=[],refs=[],exports={};let sc=0,ec=0,rc=0;
 const mocks={'react':{useState(initial){const n=sc++;if(!(n in states))states[n]=typeof initial==='function'?initial():initial;return [states[n],v=>states[n]=typeof v==='function'?v(states[n]):v]},useRef(initial){const n=rc++;return refs[n]??=( {current:initial})},useEffect(fn,deps){const n=ec++;if(!effects[n]||deps.some((d,i)=>d!==effects[n].deps[i])){effects[n]?.cleanup?.();effects[n]={deps,cleanup:fn()}}}},'react/jsx-runtime':jsx,'lucide-react':new Proxy({},{get:()=>()=>null}),'./language-provider':{useLanguage:()=>({language})},'../hooks/use-care':{careRequest:api},'../lib/smart-coach-board':board,'../lib/content':{exercises:[]}};
 vm.runInNewContext(source,{exports,require:k=>mocks[k],requestAnimationFrame:fn=>fn(),window:{matchMedia:()=>({matches:false})}});
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
 return {render(props){sc=ec=rc=0;return nodes(exports.SmartCoachBoard(props))},cleanup(){effects.forEach(e=>e.cleanup?.())}};
}
const roster=[{id:'a',name:'A',activity:{programTitle:'Plan',programStarted:true,completedThisWeek:2,lastCompletedAt:new Date().toISOString()},unread:0},{id:'b',name:'B',activity:{programTitle:null,programStarted:null,completedThisWeek:0,lastCompletedAt:null},unread:1,pendingCheckins:1}];
for(const language of ['he','en'])test('board filter, search, preview tabs and scoped real file routing, '+language,async()=>{
 const opens=[],calls=[],f=fixture(language,async url=>{calls.push(url);return {page:0,pageSize:50,total:2,clients:[{clientId:'a',kind:'progressing',exercises:[]},{clientId:'b',kind:'unknown',exercises:[]}]}});
 const props={roster,scope:'test',endpoint:'/api/test?trainingDecisions=1',onOpen:(id,tab)=>opens.push([id,tab])},render=()=>f.render(props),cards=()=>render().filter(n=>n.props?.['data-coach-client']);
 render();await tick();assert.equal(cards().length,2);assert.ok(calls.every(c=>!c.includes('client=')));
 render().find(n=>n.props?.['data-coach-filter']==='attention').props.onClick();assert.deepEqual(cards().map(n=>n.props['data-coach-client']),['b']);
 render().find(n=>n.props?.className==='dc-coach-main').props.onClick();assert.ok(render().some(n=>'data-coach-preview' in (n.props??{})));
 render().find(n=>n.props?.['data-roster-metric']==='checkins').props.onClick();assert.deepEqual(opens,[['b','checkins']]);
 render().find(n=>n.props?.['data-coach-filter']==='all').props.onClick();render().find(n=>n.props?.type==='search').props.onChange({target:{value:'A'}});
 assert.deepEqual(cards().map(n=>n.props['data-coach-client']),['a']);
 // Changing roster removes the revoked record and its decision even before refetch completes.
 props.roster=roster.slice(1);props.scope='new';assert.ok(!render().some(n=>n.props?.['data-coach-client']==='a'));f.cleanup();
});
test('a denied decision page hides saved roster details and prevents stale navigation',async()=>{
 const f=fixture('he',async()=>{throw Object.assign(Error('Denied'),{status:403})});
 const props={roster,scope:'test',endpoint:'/api/test?trainingDecisions=1',onOpen:()=>assert.fail('No stale navigation')};
 f.render(props);await tick();const nodes=f.render(props);assert.ok(nodes.some(n=>n.props?.role==='alert'));assert.ok(!nodes.some(n=>n.props?.['data-coach-client']));f.cleanup();
});

for(const language of ['he','en'])test('11.0 calendar filter and context-sensitive review action, '+language,async()=>{
 const opens=[],f=fixture(language,async()=>({page:0,pageSize:50,total:2,clients:[{clientId:'a',kind:'progressing',exercises:[],calendar:{from:'2026-11-18',to:'2026-12-01',planned:4,recorded:2,unrecorded:2,lastUnrecordedDay:'2026-12-01'}},{clientId:'b',kind:'unknown',exercises:[],calendar:null}]}));
 const props={roster,scope:'test',endpoint:'/api/test?trainingDecisions=1',onOpen:(id,tab)=>opens.push([id,tab])},render=()=>f.render(props);
 render();await tick();assert.equal(render().find(n=>'data-coach-calendar-count' in (n.props??{})).props.children,'2/4');
 render().find(n=>n.props?.['data-coach-filter']==='calendar').props.onClick();assert.deepEqual(render().filter(n=>n.props?.['data-coach-client']).map(n=>n.props['data-coach-client']),['a']);
 render().find(n=>n.props?.className==='dc-coach-main').props.onClick();render().find(n=>'data-coach-next-action' in (n.props??{})).props.onClick();assert.deepEqual(opens,[['a','programs']]);
 props.roster=roster.slice(1);props.scope='changed';assert.ok(!render().some(n=>n.props?.['data-coach-client']==='a'));f.cleanup();
});
