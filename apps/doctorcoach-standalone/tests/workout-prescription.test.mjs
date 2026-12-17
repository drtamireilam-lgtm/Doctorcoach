import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as training from '../lib/training.ts';
import * as units from '../lib/load-units.ts';
import * as effort from '../lib/effort.ts';

function render(item,language){
 const exports={};
 const modules={'react/jsx-runtime':jsx,'../lib/training':training,'../lib/load-units':units,'../lib/effort':effort,'./language-provider':{useLanguage:()=>({language})}};
 const source=readFileSync(new URL('../components/workout-prescription.tsx',import.meta.url),'utf8');
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:name=>{assert.ok(name in modules,name);return modules[name];}});
 return renderToStaticMarkup(React.createElement(exports.WorkoutPrescription,{item}));
}

for(const language of ['he','en']){
 test(`${language}: summary uses effective per-set RPE instead of a contradictory fallback`,()=>{
  const item=training.parsePlanItem({...training.defaultPrescription('goblet'),sets:2,targetRpe:8,targetRpes:[6,9]});
  assert.match(render(item,language),/<dd dir="auto">RPE 6 \/ 9<\/dd>/);
 });
 test(`${language}: defined per-set RIR targets remain visible with no scalar target`,()=>{
  const item=training.parsePlanItem({...training.defaultPrescription('goblet'),sets:2,effortScale:'rir',targetRpe:null,targetRpes:[6,9]});
  assert.match(render(item,language),/<dd dir="auto">RIR 4 \/ 1<\/dd>/);
 });
 test(`${language}: unassigned per-set targets do not inherit the scalar target`,()=>{
  const item=training.parsePlanItem({...training.defaultPrescription('goblet'),sets:2,targetRpe:8,targetRpes:[null,9]});
  assert.match(render(item,language),/<dd dir="auto">RPE — \/ 9<\/dd>/);
 });
}

for(const language of ['he','en']){
 test(`${language}: the trainee sees every active repetition range in set order`,()=>{
  const item=training.parsePlanItem({...training.defaultPrescription('goblet'),sets:3,reps:8,
   setReps:[{min:8,max:8},{min:10,max:12},{min:6,max:6}],targetRpes:[7,8,9]});
  const html=render(item,language);
  assert.match(html,/<dd dir="ltr">8 \/ 10–12 \/ 6<\/dd>/);
  assert.match(html,/RPE 7 \/ 8 \/ 9/);
 });
 test(`${language}: identical ranges stay compact even if the scalar differs`,()=>{
  const item=training.parsePlanItem({...training.defaultPrescription('goblet'),sets:2,reps:8,
   setReps:[{min:6,max:9},{min:6,max:9}]});
  assert.match(render(item,language),/<dd dir="ltr">6–9<\/dd>/);
 });
}

test('inline prescriptions distinguish mixed sets from uniform repetitions and isolate their order',()=>{
 const mixed={sets:2,reps:8,setReps:[{min:8,max:8},{min:10,max:12}]};
 assert.equal(training.setDoseLabel(mixed),'2 סטים · \u20668 / 10–12\u2069');
 assert.equal(training.setDoseLabel({...mixed,setReps:undefined}),'2 × 8');
 assert.equal(training.setDoseLabel({...mixed,setReps:[mixed.setReps[1],mixed.setReps[1]]},true),'2 סטים × 10–12');
});
