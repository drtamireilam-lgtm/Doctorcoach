import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as display from '../lib/program-dose-display.ts';
import * as decimal from '../lib/program-decimal.ts';
import * as effort from '../lib/effort.ts';
import * as units from '../lib/load-units.ts';
import * as training from '../lib/training.ts';
import * as days from '../lib/workout-days.ts';
import {compareCycleItems} from '../lib/program-cycles.ts';

function component(file,language){
  const modules={
    react:React,'react/jsx-runtime':jsx,'lucide-react':{ChevronDown:()=>null},
    './language-provider':{useLanguage:()=>({language}),Localize:({children})=>children},
    '../lib/training':training,'../lib/program-dose-display':display,'../lib/workout-days':days,
    '../lib/program-cycles':{compareCycleItems},'../lib/content':{exercises:[]},
    '../lib/program-decimal':decimal,'../lib/effort':effort,'../lib/load-units':units,
    '../lib/program-draft-navigation':{}
  };
  const path=new URL(`../components/${file}.tsx`,import.meta.url);
  const {outputText}=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022
  }});
  const exports={};
  runInNewContext(outputText,{exports,require:key=>{assert.ok(key in modules,key);return modules[key];}});
  return exports;
}

for(const language of ['he','en'])test(language+' coach summary, input and version comparison show the load basis',()=>{
  const {ProgramExerciseEditor}=component('program-exercise-editor',language);
  const {ProgramDecimalField}=component('program-decimal-field',language);
  const {ProgramPrescriptionComparison}=component('program-prescription-comparison',language);
  const item={...training.defaultPrescription('bench'),sets:2,weight:units.toKg(45,'lb'),
    effortScale:'rir',targetRpes:[7,10],load:{sourceValue:45,sourceUnit:'lb',basis:'per-side'}};
  const total={...item,load:{...item.load,basis:'total'}};
  const h=React.createElement;
  const editor=renderToStaticMarkup(h(ProgramExerciseEditor,{item,title:'Bench'},
    h(ProgramDecimalField,{item,field:'weight',setPending(){},onChange(){}})));
  const label=language==='he'?'45 lb לכל צד':'45 lb per side';
  assert.ok(editor.includes(label));
  assert.ok(editor.includes(language==='he'?'משקל פתיחה (ק״ג לכל צד)':'Opening weight (kg per side)'));
  assert.ok(editor.includes(`value="${item.weight}"`));
  const sources=[total,item].map((row,index)=>({id:String(index),title:String(index),items:[row]}));
  const comparison=renderToStaticMarkup(h(ProgramPrescriptionComparison,{sources,title:'Compare'}));
  assert.ok(comparison.includes(label));
  assert.ok(comparison.includes('45 lb</bdi>'));
  assert.match(comparison,/RIR 3 \/ 0/);
  assert.doesNotMatch(comparison,/Other prescription details changed|פרטי מרשם נוספים השתנו/);
});
