import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
import * as jsx from 'react/jsx-runtime';
import * as effort from '../lib/effort.ts';
import {prepareMotionLab,cleanMotionLab} from '../standalone/scripts/prepare-motion-lab.mjs';
function load(name,modules){const exports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../components/'+name,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:k=>modules[k]??{}});return exports;}
function nodes(n,p){return !n||typeof n!=='object'?[]:[...(p(n)?[n]:[]),...[n.props?.children].flat(Infinity).flatMap(c=>nodes(c,p))];}
const slider=load('set-value-slider.tsx',{'react/jsx-runtime':jsx,react:{useId:()=>':slider:'},'./language-provider':{useLanguage:()=>({language:'en'})}}).SetValueSlider;
test('quick rep slider never clamps stored values or fills a blank on render; 1–35 changes explicit',()=>{
 let actual=[];const props={label:'חזרות',labelEn:'Reps slider',min:1,max:35,onChange:n=>actual.push(n)};
 for(const val of [null,42,1,35]){const tree=slider({...props,value:val}),r=nodes(tree,n=>n.type==='input')[0];assert.equal(r.props.type,'range');assert.equal(r.props.min,1);assert.equal(r.props.max,35);assert.equal(r.props.value,val===42?35:val??1);if(val===42)assert.match(r.props['aria-valuetext'],/Outside/);if(val===null)assert.match(r.props['aria-valuetext'],/Not entered/);assert.deepEqual(actual,[]);}
 const r=nodes(slider({...props,value:5}),n=>n.type==='input')[0];r.props.onChange({currentTarget:{value:'35'}});r.props.onChange({currentTarget:{value:'36'}});assert.deepEqual(actual,[35]);
});
test('actual and target RPE use half steps and RIR canonical conversion, disability preserved',()=>{
 const EffortInput=load('effort-input.tsx',{'react/jsx-runtime':jsx,'../components/language-provider':{Localize:'Localize'},'../lib/effort':effort,'./set-value-slider':{SetValueSlider:slider}}).EffortInput;
 const changes=[];const tree=EffortInput({scale:'rir',value:8,target:true,disabled:true,slider:true,onChange:x=>changes.push(x)}),s=nodes(tree,n=>n.type===slider)[0];assert.equal(s.props.min,0);assert.equal(s.props.max,9);assert.equal(s.props.step,.5);assert.equal(s.props.value,2);assert.equal(s.props.disabled,true);s.props.onChange(2.5);assert.deepEqual(changes,[7.5]);
 const bare=EffortInput({scale:'rpe',value:null,onChange:()=>{}});assert.equal(nodes(bare,n=>n.type===slider).length,0);
});
test('motion preview is generated only for isolated LAB and uses dedicated same-origin pinned assets',async()=>{
 const root=new URL('../public/lab-motion/',import.meta.url);
 try{await prepareMotionLab(false);assert.equal(fs.existsSync(root),false);await prepareMotionLab(true);const html=fs.readFileSync(new URL('index.html',root),'utf8');assert.match(html,/Powerlifting Judge<span> 2\.4/);assert.match(html,/\/lab-motion\/pose-assets\/model.task/);assert.match(html,/Content-Security-Policy/);assert.match(html,/\/lab-motion\/pose-assets\/person-detector.tflite/);assert.equal(fs.statSync(new URL('pose-assets/person-detector.tflite',root)).size,4602795);assert.equal(fs.statSync(new URL('pose-assets/model.task',root)).size,5777746);assert.ok(fs.existsSync(new URL('pose-assets/wasm/vision_wasm_internal.wasm',root)));await prepareMotionLab(false);assert.equal(fs.existsSync(root),false);}finally{await cleanMotionLab();}
});
