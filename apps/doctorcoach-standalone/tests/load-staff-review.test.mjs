import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import * as jsx from 'react/jsx-runtime';
import * as load from '../lib/load-units.ts';
import * as training from '../lib/training.ts';
import * as effort from '../lib/effort.ts';
import * as recommendations from '../lib/set-load.ts';
import * as anchors from '../lib/staff-navigation.ts';

const source=readFileSync(new URL('../components/set-performance.tsx',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
function review(item,language='en',active=false){
 const provider={Localize:({children})=>children,useLanguage:()=>({language})};
 const exports={},modules={
  'react/jsx-runtime':jsx,'./language-provider':provider,
  './workout-context':{WorkoutContext:()=>null},'../lib/effort':effort,'../lib/load-units':load,
  '../lib/set-load':recommendations,'../lib/training':training,
  '../lib/staff-navigation':anchors,'./care-ui':{careDate:x=>x},'./next-set-calculation':{NextSetCalculation:()=>null}
 };
 vm.runInNewContext(code,{exports,require:k=>modules[k]});
 const session={id:'synthetic',status:active?'active':'completed',startedAt:'2026-10-20',before:0,items:[item]};
 const feed=active?{active:session,history:[]}:{active:null,history:[session]};
 return renderToStaticMarkup(React.createElement(exports.SetPerformance,{feed,staffAnchors:true})).replace(/<[^>]+>/g,' ');
}
const base={exerciseId:'leg-press',name:'Leg Press',unit:'reps',targetRpe:9,results:[{done:true,amount:8,weight:100,actualRpe:8}]};
test('staff set review keeps the reported load but never estimates strength from assistance, per-side or preparation loads',()=>{
 for(const patch of [{exerciseId:'assisted-pull-up'},{load:{sourceUnit:'kg',basis:'per-side'}},{workoutSection:'warmup'},{}]){
  const text=review({...base,...patch});
  assert.match(text,/100 kg/);
  assert.equal(text.includes('133.3'),!Object.keys(patch).length,JSON.stringify(patch));
 }
});
test('staff sees each recorded target and actual separately, without rounding away fractional loads or showing pending values',()=>{
 const item={...base,targetRpes:[8,7.5,null,9],results:[
  {...base.results[0],weight:82.125,actualRpe:6.5},
  {...base.results[0],actualRpe:null},
  base.results[0],{done:false,amount:9,weight:999,actualRpe:9}
 ]};
 const before=JSON.stringify(item);
 for(const active of [true,false]){
  const text=review(item,'en',active);
  assert.match(text,/82\.125 kg/);
  assert.match(text,/RPE target\s+8\s+·\s+Actual\s+6\.5.*RPE target\s+7\.5\s+·\s+Actual\s+—.*RPE target\s+—\s+·\s+Actual\s+8/);
  assert.doesNotMatch(text,/999|RPE target\s+9/);
  const he=review({...item,effortScale:'rir'},'he',active);
  assert.match(he,/יעד RIR\s+2\s+·\s+בפועל\s+3\.5.*יעד RIR\s+2\.5\s+·\s+בפועל\s+—/);
 }
 assert.equal(JSON.stringify(item),before);
});
test('legacy staff review uses exercise target and keeps per-side pounds',()=>{
 const item={...base,load:{sourceUnit:'lb',basis:'per-side'},results:[{...base.results[0],weight:load.toKg(20.125,'lb')}]};
 assert.match(review(item),/20\.125 lb\s+per side.*RPE target\s+9\s+·\s+Actual\s+8/);
});
