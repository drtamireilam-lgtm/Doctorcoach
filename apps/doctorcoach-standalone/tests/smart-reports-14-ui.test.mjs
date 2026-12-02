import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {readFileSync} from 'node:fs';
import * as presentation from '../lib/smart-report-presentation.ts';
import * as calendar from '../lib/training-calendar.ts';
const source=ts.transpileModule(readFileSync(new URL('../components/smart-reports.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function fixture(language){
 const states=new Map(),refs=new Map(),exports={},calls=[];let key='',cursor=0,rc=0;
 const report={ownerId:'owner',viewerId:'owner',scope:'personal',kind:'training',period:'month',anchor:calendar.calendarToday(),metrics:['attendance','strength','cardio','recovery','goals'],generatedAt:'2026-12-02T10:00Z',current:{start:'2026-12-01',end:'2026-12-02',days:2},previous:{start:'2026-11-01',end:'2026-11-02',days:2},sections:[{metric:'attendance',partial:false,rows:[{key:'workouts',he:'אימונים',en:'Workouts',unit:'count',current:2,previous:1,change:1}]}],strengthSeries:[]};
 const mocks={'react':{useState(v){const n=key+':'+cursor++;if(!states.has(n))states.set(n,typeof v==='function'?v():v);return [states.get(n),fn=>states.set(n,typeof fn==='function'?fn(states.get(n)):fn)];},useRef(v){const n=key+':'+rc++;if(!refs.has(n))refs.set(n,{current:v});return refs.get(n);}},'react/jsx-runtime':jsx,'lucide-react':new Proxy({},{get:()=>()=>null}),'recharts':{},'./language-provider':{useLanguage:()=>({language})},'../hooks/use-care':{useCareResource:url=>{calls.push(url);return {data:report,loading:false,error:'',reload:async()=>{}};}},'../lib/training-calendar':calendar,'../lib/smart-report-presentation':presentation,'../lib/smart-report-pdf':{makeSmartReportFile:async()=>({name:'report.pdf'})}};
 vm.runInNewContext(source,{exports,require:k=>mocks[k],URLSearchParams});
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
 const run=(fn,props)=>{key=fn.name;cursor=rc=0;return nodes(fn(props));};
 return {root:props=>run(exports.SmartReports,props),child:n=>run(n.type,n.props),calls,report};
}
for(const language of ['he','en'])test('generate on demand, selected metrics, export only from current owner snapshot, '+language,async()=>{
 const f=fixture(language),props={ownerId:'owner'};let root=f.root(props);
 assert.ok(!root.some(n=>n.type?.name==='ReportBuilder'));root.find(n=>n.props?.['aria-expanded']===false).props.onClick();
 const builder=f.root(props).find(n=>n.type?.name==='ReportBuilder');let body=f.child(builder);
 assert.equal(f.calls.length,0);body.find(n=>'data-report-generate' in (n.props??{})).props.onClick();
 body=f.child(builder);const resource=body.find(n=>n.type?.name==='ReportResource'),nodes=f.child(resource);assert.equal(f.calls.length,1);assert.ok(f.calls[0].includes('metrics=attendance%2Cstrength%2Ccardio%2Crecovery%2Cgoals'));
 const result=nodes.find(n=>n.type?.name==='ReportResult');assert.ok(result);let detail=f.child(result);assert.ok(detail.some(n=>n.props?.['data-report-section']==='attendance'));assert.ok(!detail.some(n=>n.props?.children===(language==='he'?'שיתוף PDF':'Share PDF')));
 detail.find(n=>n.type==='button'&&n.props.children===(language==='he'?'הכנת PDF':'Prepare PDF')).props.onClick();await new Promise(r=>setImmediate(r));
 detail=f.child(result);assert.ok(detail.some(n=>n.type==='button'&&Array.isArray(n.props.children)&&n.props.children.includes(language==='he'?'שיתוף PDF':'Share PDF')));
 f.report.ownerId='wrong';assert.ok(!f.child(resource).some(n=>n.type?.name==='ReportResult'));
 // Any filter change removes the previous report and export; no stale response can be exported.
 body.find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:false}});assert.ok(!f.child(builder).some(n=>n.type?.name==='ReportResource'));
});
test('external coach selector excludes recovery/cardio and rehabilitation',()=>{
 const f=fixture('en'),props={clientId:'client',workspaceId:'workspace',canRehab:false};f.root(props).find(n=>n.props?.['aria-expanded']===false).props.onClick();
 const nodes=f.child(f.root(props).find(n=>n.type?.name==='ReportBuilder'));
 assert.equal(nodes.filter(n=>n.type==='input'&&n.props.type==='checkbox').length,3);
 assert.ok(!nodes.some(n=>n.props?.children==='Rehabilitation'));
});
