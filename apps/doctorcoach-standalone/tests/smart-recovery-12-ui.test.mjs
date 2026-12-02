import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {readFileSync} from 'node:fs';
import * as recovery from '../lib/smart-recovery.ts';
import * as map from '../lib/progress-muscle-map.ts';
import * as progress from '../lib/progress-dashboard.ts';
import * as context from '../lib/workout-context.ts';
const source=ts.transpileModule(readFileSync(new URL('../components/smart-recovery.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function fixture(language){
 const states=[],exports={};let cursor=0;
 const chart={LineChart:'LineChart',Line:'Line',CartesianGrid:'CartesianGrid',ResponsiveContainer:'ResponsiveContainer',Tooltip:'Tooltip',XAxis:'XAxis',YAxis:'YAxis',Legend:'Legend'};
 const mocks={'react':{useState(v){const n=cursor++;if(!(n in states))states[n]=typeof v==='function'?v():v;return [states[n],next=>states[n]=typeof next==='function'?next(states[n]):next]}},'react/jsx-runtime':jsx,'lucide-react':new Proxy({},{get:()=>()=>null}),'recharts':chart,'./language-provider':{useLanguage:()=>({language})},'../hooks/use-care':{useCareResource:()=>{throw Error('Recovery graph must not fetch daily reports on mount')}},'../lib/smart-recovery':recovery,'../lib/progress-muscle-map':map,'../lib/progress-dashboard':progress,'../lib/workout-context':context};
 vm.runInNewContext(source,{exports,require:k=>mocks[k]});
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
 return {render(name,props){cursor=0;return nodes(exports[name](props));}};
}
for(const language of ['he','en'])test('select a reported recovery metric without inventing missing values, '+language,()=>{
 const f=fixture(language),props={today:'2026-12-02',records:[{kind:'readiness',day:'2026-12-01',version:1,data:{energy:0,fatigue:8}}]};
 let nodes=f.render('RecoveryReadinessPanel',props);
 assert.equal(nodes.find(n=>n.props?.['data-recovery-metric']==='energy').props['aria-pressed'],true);
 assert.equal(nodes.find(n=>n.type==='Line').props.dataKey,'energy');assert.equal(nodes.find(n=>n.type==='Line').props.connectNulls,false);
 nodes.find(n=>n.props?.['data-recovery-metric']==='fatigue').props.onClick();nodes=f.render('RecoveryReadinessPanel',props);
 assert.equal(nodes.find(n=>n.type==='Line').props.dataKey,'fatigue');assert.equal(nodes.find(n=>n.type==='LineChart').props.data[13].fatigue,null);
 nodes.find(n=>n.props?.['data-recovery-metric']==='sleepQuality').props.onClick();nodes=f.render('RecoveryReadinessPanel',props);assert.ok(!nodes.some(n=>n.type==='Line'));
});
test('personal recovery is a single collapsed entry; external workspace deliberately omits daily reports',()=>{
 const f=fixture('he'),props={feed:{history:[],stats:{total:0,week:0,sets:0}},workoutOnly:true};
 let nodes=f.render('SmartRecovery',props);assert.equal(nodes.find(n=>n.props?.className==='dc-recovery-toggle').props['aria-expanded'],false);
 nodes.find(n=>n.props?.className==='dc-recovery-toggle').props.onClick();nodes=f.render('SmartRecovery',props);
 assert.ok(nodes.some(n=>n.type?.name==='RecoveryTrainingPanel'));assert.ok(!nodes.some(n=>n.type?.name==='RecoveryReadinessResource'));
});
