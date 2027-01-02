import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import * as training from '../lib/training.ts';
import * as finish from '../lib/workout-finish.ts';
import * as progress from '../lib/workout-progress.ts';
import * as display from '../lib/retrospective-display.ts';
const require=createRequire(import.meta.url);
const source=readFileSync(new URL('../components/workout-finish.tsx',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function render(durationMinutes,fields={},language='en'){
 const exports={},modules={'lucide-react':require('lucide-react'),'./language-provider':{useLanguage:()=>({language}),Localize:({children})=>children},'../lib/training':training,'../lib/workout-finish':finish,'../lib/workout-progress':progress,'./cardio-player':{CardioResultSummary:()=>null},'../lib/retrospective-display':display,'./workout-set-readback':{WorkoutSetReadback:()=>null}};
 vm.runInNewContext(code,{exports,require:name=>modules[name]??(name.startsWith('react')?require(name):{})});
 const session={id:'retro',status:'completed',items:[],plannedSets:0,completedSets:0,startedAt:'2026-10-01T08:00:00Z',finishedAt:'2026-11-17T08:00:00Z',retrospective:{durationMinutes},...fields};
 return renderToStaticMarkup(createElement(exports.WorkoutFinishSummary,{session,history:[]}));
}
test('retrospective summary uses reported duration, never the elapsed interval until entry',()=>{assert.match(render(35),/>35 min</);});
test('retrospective summary retains unreported duration as unknown',()=>{assert.match(render(null),/Duration not reported/);});

test('first retrospective workout has an explicit no-record state',()=>{assert.match(render(35),/data-record-count="0"/);assert.match(render(35),/A comparable earlier performance is needed/);});

test('history distinguishes missing duration from a short workout in each language',()=>{
 const session={startedAt:'2026-12-10T10:00:00Z',finishedAt:'2026-12-10T10:00:20Z'};
 for(const [language,short,missing,unavailable] of [['en','Less than a minute','Duration not reported','Duration unavailable'],['he','פחות מדקה','משך לא דווח','משך לא זמין']]){
  assert.equal(display.recordedWorkoutDuration(session,language),short);
  assert.equal(display.recordedWorkoutDuration({...session,finishedAt:'invalid'},language),unavailable);
  for(const durationMinutes of [null,undefined])
   assert.equal(display.recordedWorkoutDuration({...session,retrospective:{durationMinutes}},language),missing);
 }
});
test('duration labels handle singular and dual units and retain reported minutes',()=>{
 const start='2026-12-10T10:00:00Z';
 for(const [minutes,he,en] of [[1,'דקה אחת','1 min'],[2,'שתי דקות','2 min'],[60,'שעה','1 h'],[61,'שעה ודקה אחת','1 h 1 min'],[75,'שעה ו־15 דקות','1 h 15 min'],[120,'שעתיים','2 h'],[182,'3 שעות ושתי דקות','3 h 2 min']]){
  const finish=new Date(Date.parse(start)+minutes*60000).toISOString();
  assert.equal(training.durationLabel(start,finish),he);
  assert.equal(training.durationLabel(start,finish,'en'),en);
 }
 const past=durationMinutes=>({retrospective:{durationMinutes}});
 assert.equal(display.recordedWorkoutDuration(past(1),'he'),'דקה אחת');
 assert.equal(display.recordedWorkoutDuration(past(75),'en'),'75 min');
 assert.equal(display.recordedWorkoutDuration(past(75),'he'),'75 דקות');
});

for(const language of ['he','en']){
 const walk={...training.defaultPrescription('cardio:walking'),results:[]};
 test('cardio-only summary shows the walk without empty strength stats · '+language,()=>{
  const item={...walk,cardioResult:{status:'completed',metrics:{durationSeconds:600}}};
  const html=render(10,{items:[item]},language);
  assert.ok(html.includes(language==='en'?'Cardio completed · 1/1':'פעילויות אירובי שהושלמו · 1/1'));
  assert.doesNotMatch(html,/data-incomplete-cardio|finish-set-details|data-record-count|0 \/ 0/);
 });
 test('a paused walk keeps the summary partial even after every set · '+language,()=>{
  const bench={...training.defaultPrescription('bench'),sets:1,results:[{done:true,weight:100,amount:8,actualRpe:6}]};
  const html=render(20,{plannedSets:1,completedSets:1,items:[bench,{...walk,cardioResult:{status:'paused',metrics:{}}}]},language);
  assert.match(html,/data-incomplete-cardio/);
  assert.match(html,/1 \/ 1/);
  assert.ok(html.includes(language==='en'?'Cardio completed · 0/1':'פעילויות אירובי שהושלמו · 0/1'));
 });
}
