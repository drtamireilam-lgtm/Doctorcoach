import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {readFileSync} from 'node:fs';
import * as photo from '../lib/progress-photo.ts';
import {monthWindows,monthMetrics,monthlyComparison} from '../lib/monthly-progress.ts';

function fixture(file,language,extra,context={}){
 const states=[],refs=[],effects=[],exports={};let sc=0,rc=0;
 const modules={'react':{useState(initial){const n=sc++;if(!(n in states))states[n]=initial;return [states[n],v=>states[n]=typeof v==='function'?v(states[n]):v];},useRef(initial){const n=rc++;if(!(n in refs))refs[n]={current:initial};return refs[n];},useId:()=>'test-id',useEffect(fn){if(!effects.length)effects.push(fn());}},'react/jsx-runtime':jsx,'./language-provider':{useLanguage:()=>({language})},'../lib/workout-context':{israelDay:()=> '2026-12-02'},...extra};
 const source=ts.transpileModule(readFileSync(new URL('../components/'+file+'.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(source,{exports,require:k=>modules[k],...context});
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
 const render=(name,props={})=>{sc=0;rc=0;return nodes(exports[name](props));};
 return {render,cleanup(){effects.forEach(fn=>fn?.())}};
}
for(const language of ['he','en'])test('local photo editor selects, rejects invalid data, replaces and revokes previews, '+language,()=>{
 const created=[],revoked=[],f=fixture('progress-photo-comparison',language,{'../lib/progress-photo':photo},{URL:{createObjectURL:file=>{const url='blob:synthetic-'+created.length;created.push(url);return url;},revokeObjectURL:url=>revoked.push(url)}});
 const render=()=>f.render('ProgressPhotoComparison'),fileInputs=()=>render().filter(n=>n.type==='input'&&n.props.type==='file');
 const pick=(i,file)=>fileInputs()[i].props.onChange({target:{files:[file],value:'fake'}});
 pick(0,{type:'image/png',size:100});pick(1,{type:'image/jpeg',size:100});
 assert.deepEqual(render().filter(n=>n.type==='img').map(n=>n.props.src),['blob:synthetic-0','blob:synthetic-1']);
 pick(0,{type:'image/svg+xml',size:100});assert.equal(created.length,2);assert.ok(render().some(n=>n.props?.role==='alert'));
 pick(0,{type:'image/webp',size:100});assert.deepEqual(revoked,['blob:synthetic-0']);
 render().find(n=>n.type==='button'&&n.props.children===(language==='he'?'ניקוי תמונות':'Clear photos')).props.onClick();
 assert.equal(render().filter(n=>n.type==='img').length,0);assert.deepEqual(revoked,['blob:synthetic-0','blob:synthetic-2','blob:synthetic-1']);
 pick(1,{type:'image/jpeg',size:100});f.cleanup();assert.equal(revoked.at(-1),'blob:synthetic-3');
});
for(const language of ['he','en'])test('monthly report UI never renders stale account/month data; selecting a month changes only GET path, '+language,()=>{
 const windows=monthWindows('2026-12',new Date('2026-12-02T10:00:00Z'));
 const report=monthlyComparison('owner','2026-12',monthMetrics([],windows.current),monthMetrics([],windows.previous));
 const resource={loading:false,error:'',data:report,reload(){}},calls=[];
 const f=fixture('monthly-progress-summary',language,{'../hooks/use-care':{useCareResource:url=>{calls.push(url);return resource;}}});
 const render=()=>f.render('MonthlyProgressSummary',{ownerId:'owner'});
 assert.ok(render().some(n=>n.props?.className==='dc-month-metrics'));
 resource.data={...report,ownerId:'other'};assert.ok(render().some(n=>n.props?.role==='alert'));assert.ok(!render().some(n=>n.props?.className==='dc-month-metrics'));
 resource.data=report;render().find(n=>n.type==='input'&&n.props.type==='month').props.onChange({target:{value:'2026-11'}});
 assert.ok(render().some(n=>n.props?.role==='alert'));assert.equal(calls.at(-1),'/api/progress/monthly?month=2026-11');
 resource.data={...report,month:'2026-11'};assert.ok(render().some(n=>n.props?.className==='dc-month-metrics'));
 resource.error='offline';assert.ok(!render().some(n=>n.props?.className==='dc-month-metrics'));
});
