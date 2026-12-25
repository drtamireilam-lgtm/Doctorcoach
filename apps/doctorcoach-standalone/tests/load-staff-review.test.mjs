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
import * as explanation from '../lib/training-recommendation.ts';
import {platform,client,coach} from './platform-db.mjs';
import {randomUUID} from 'node:crypto';
import * as anchors from '../lib/staff-navigation.ts';

const compile=name=>ts.transpileModule(readFileSync(new URL('../components/'+name+'.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
const code=compile('set-performance'),calculation=compile('next-set-calculation');
function review(item,language='en',active=false){
 const provider={Localize:({children})=>children,useLanguage:()=>({language})};
 const exports={},modules={
  'react/jsx-runtime':jsx,'./language-provider':provider,
  './workout-context':{WorkoutContext:()=>null},'../lib/effort':effort,'../lib/load-units':load,
  '../lib/set-load':recommendations,'../lib/training':training,
  '../lib/staff-navigation':anchors,'./care-ui':{careDate:x=>x},'./next-set-calculation':{},
  '../lib/training-recommendation':explanation,'./load-unit-picker':{useLoadUnit:()=>'kg'}
 };
 vm.runInNewContext(calculation,{exports:modules['./next-set-calculation'],require:k=>modules[k]});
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

test('active staff review follows the persisted equipment choice through effort corrections and manual override',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...training.defaultPrescription('goblet'),sets:2,reps:8,weight:60,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 async function save(actualRpe,step,manual=false){
  s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',
   setIndex:manual?1:0,done:!manual,amount:8,weight:manual?59.125:60,weightSource:'manual',actualRpe,autoNextLoad:true,step});
  const item=(await f.care.bundle(coach,client.userId)).training.active.items[0];
  assert.deepEqual(item.results,(await f.training.feed(client.userId)).active.items[0].results);
  return item;
 }
 for(const [actual,step,expected] of [[6,5,'60 kg ↔'],[9.5,5,'60 kg ↔'],[9.5,0,'57.75 kg ↓'],[7,0.25,'61.5 kg ↑']]){
  const item=await save(actual,step);
  assert.equal(item.results[1].weight,parseFloat(expected));
  assert.equal(item.results[1].weightSource,'automatic');
  for(const lang of ['en','he']){
   const text=review(item,lang,true);
   assert.ok(text.includes(expected),text);
   assert.match(text,lang==='en'?/Saved automatic load for next set/:/משקל אוטומטי שנשמר לסט הבא/);
   assert.doesNotMatch(text,/62\.5 kg|Set 2 ·|סט 2 ·/);
  }
 }
 await save(null,0,true);
 const manual=await save(9.5,0);
 const text=review(manual,'en',true);
 assert.match(text,/before equipment rounding.*57\.75 kg ↓.*Manual next load retained.*59\.125 kg/);
 assert.equal(manual.results[1].weightSource,'manual');
 assert.doesNotMatch(review(manual),/59\.125 kg|57\.75 kg/);
});

test('stale automatic loads require review and cannot appear as current estimates',()=>{
 const item={...base,sets:2,reps:8,targetRpe:8,results:[
  {...base.results[0],weight:60,actualRpe:9.5},{done:false,amount:8,weight:63,weightSource:'automatic'}
 ]};
 const before=structuredClone(item);
 assert.match(review(item,'en',true),/Check the saved next load/);
 assert.match(review(item,'he',true),/בדקו את המשקל שנשמר/);
 assert.doesNotMatch(review(item,'en',true),/63 kg|Next set estimate|57\.75 kg/);
 assert.doesNotMatch(review(item),/Check the saved next load/);
 assert.deepEqual(item,before);
 item.results[0].painDuring=3;
 item.results[1].weight=57.75;
 assert.doesNotMatch(review(item,'en',true),/57\.75 kg|Next set estimate/);
});
