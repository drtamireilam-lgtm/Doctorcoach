import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import * as sections from '../lib/workout-sections.ts';
import * as recommendation from '../lib/training-recommendation.ts';
import * as effort from '../lib/effort.ts';
import {targetRpeForSet,repetitionLabel,setEffortLabel} from '../lib/training.ts';
function load(name,language='he',loadUnit='kg'){
 const exports={};const modules={'../lib/training-recommendation':recommendation,'react/jsx-runtime':jsx,'./load-unit-picker':{useLoadUnit:()=>loadUnit},'../lib/load-units':{fromKg:(weight,unit)=>unit==='lb'?weight/0.45359237:weight},'./language-provider':{useLanguage:()=>({language}),Localize:'Localize'},'../lib/workout-sections':sections,'../lib/effort':effort,'../lib/training':{targetRpeForSet,repetitionLabel,setEffortLabel}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../components/'+name,import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:k=>modules[k]??{}});return exports;
}
function nodes(n,p){return !n||typeof n!=='object'?[]:[...(p(n)?[n]:[]),...[n.props?.children].flat(Infinity).flatMap(c=>nodes(c,p))];}
function text(n){return n==null||typeof n==='boolean'?'':typeof n==='string'||typeof n==='number'?String(n):[n.props?.children].flat(Infinity).map(text).join(' ');}
test('next-set recommendation stays one compact line without paragraphs or formulas',()=>{
 for(const language of ['he','en']){
  const tree=load('next-set-calculation.tsx',language).NextSetCalculation({item:{results:[{weight:80},{amount:8}]},index:0,suggestion:{calculatedWeight:82.5,relativePercent:3.1},preview:true});
  assert.equal(nodes(tree,n=>n.type==='p').length,0);
  assert.match(text(tree),/82[.,]5/);assert.ok(text(tree).length<120);
 }
});

test('active workout explains declining performance and preserves four decimal loads in both languages',()=>{
 for(const language of ['he','en']){
  const tree=load('next-set-calculation.tsx',language).NextSetCalculation({item:{targetRpe:8,results:[{weight:96,actualRpe:6},{amount:5}]},index:0,suggestion:{weight:96,calculatedWeight:101.1892,relativePercent:5.4,fatigueLimited:true},expanded:true});
  assert.match(text(tree),language==='en'?/declining performance/i:/ירידה בביצוע/);
  assert.ok(!text(tree).includes('↑'));
  assert.match(text(tree),language==='en'?/choose/i:/בחיר/);
  const decimal=load('next-set-calculation.tsx',language).NextSetCalculation({item:{results:[{weight:60},{amount:5}]},index:0,suggestion:{weight:62.8571,calculatedWeight:62.9,relativePercent:4.8},expanded:true});
  assert.match(text(decimal),/62[.,]8571/);
 }
});
test('active workout gives a nonnumeric explanation when a recommendation is unavailable',()=>{
 for(const language of ['he','en']){
  const tree=load('next-set-calculation.tsx',language).NextSetCalculation({item:{results:[{weight:0},{amount:5}]},index:0,suggestion:{weight:null,calculatedWeight:null,text:'לחישוב נדרשים משקל חיצוני, 1–35 חזרות ו־RPE בין 6 ל־10.'},expanded:true});
  assert.match(text(tree),language==='en'?/1–35.*RPE/i:/1–35.*RPE/);
  assert.ok(!text(tree).includes('null'));
 }
});
test('last set still compares actual effort with its target without inventing another set',()=>{
 for(const language of ['he','en']){
  const tree=load('next-set-calculation.tsx',language).NextSetCalculation({item:{targetRpe:8,results:[{weight:60,actualRpe:9}]},index:0,suggestion:{weight:null,calculatedWeight:null,text:'זה הסט האחרון בתרגיל.'},expanded:true});
  assert.match(text(tree),language==='en'?/Harder than target/:/קשה מהיעד/);
  assert.ok(!text(tree).includes(language==='en'?'Next set':'הסט הבא'));
 }
});
test('preview direction and effort feedback use edited load and target rather than stale saved values',()=>{
 const tree=load('next-set-calculation.tsx','en').NextSetCalculation({item:{targetRpe:8,results:[{weight:100,actualRpe:8},{amount:5}]},index:0,sourceWeight:60,targetRpe:7,actualRpe:8,suggestion:{weight:62.8571,calculatedWeight:62.9,relativePercent:4.8},expanded:true,preview:true});
  assert.match(text(tree),/↑/);assert.match(text(tree),/Harder than target/);assert.match(text(tree),/target\s+7/);
});
test('effort feedback preserves RIR zero, per-set targets and explicit missing draft targets',()=>{
 const props={item:{effortScale:'rir',targetRpe:8,targetRpes:[9,7],results:[{weight:60,actualRpe:10},{weight:60,actualRpe:8}]},index:0,suggestion:{weight:60,calculatedWeight:60,relativePercent:0},expanded:true};
 const render=load('next-set-calculation.tsx','en').NextSetCalculation;
 assert.match(text(render(props)),/RIR\s+0.*target\s+1/);
 assert.match(text(render({...props,index:1})),/Harder than target.*RIR\s+2.*target\s+3/);
 assert.ok(!text(render({...props,targetRpe:null})).includes('Harder than target'));
});
test('preparation combines warmup and stretching without dropping original indexes',()=>{
 const items=[{exerciseId:'walk',workoutSection:'warmup'},{exerciseId:'squat',workoutSection:'main'},{exerciseId:'stretch',workoutSection:'stretch'}];
 const visited=[],tree=load('workout-sections.tsx','en').WorkoutSections({items,children:(item,index)=>{visited.push([item.exerciseId,index]);return null;}});
 assert.equal(nodes(tree,n=>n.type==='section').length,2);
 assert.ok(text(tree).includes('Warm-up & Mobility'));
 assert.deepEqual(visited,[['walk',0],['stretch',2],['squat',1]]);
});
test('learning deep link opens the dedicated DoctorCoach guide',async()=>{
 const {learningTopic}=await import('../lib/learning-navigation.ts');
 assert.equal(learningTopic('#learn?article=doctorcoach'),'doctorcoach');
});

test('learning navigation keeps general guides separate from DoctorCoach overview',async()=>{
 const navigation=await import('../lib/learning-navigation.ts'),neural=await import('../lib/neural-atlas.ts');
 let stateIndex=0,states=[false,false,{open:false},'doctorcoach','anatomy'];
 const exports={},modules={'react/jsx-runtime':jsx,react:{useState:()=>[states[stateIndex++],()=>{}],useEffect:()=>{}},'../components/language-provider':{Localize:'Localize',useLanguage:()=>({language:'he'})},'./anatomy-pain-workspace':{AnatomyPainWorkspace:'AnatomyPainWorkspace'},'./anatomy-workspace':{AnatomyWorkspace:'AnatomyWorkspace'},'./sports-injury-atlas':{SportsInjuryAtlas:'SportsInjuryAtlas'},'./learning-workspace':{LearningWorkspace:'LearningWorkspace'},'../lib/anatomy-lab':{anatomy3dLabEnabled:true},'../lib/learning-navigation':navigation,'../lib/neural-atlas':neural,'./neural-atlas':{NeuralAtlas:'NeuralAtlas'},'./neuro-learning':{NeuroTabs:'NeuroTabs',NeuroLearning:'NeuroLearning'}};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(new URL('../components/learning-area.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:k=>modules[k]});
 const links=nodes(exports.LearningArea({onExercise(){}}),n=>n.type==='a');
 const general=links.find(a=>a.props.href==='#learn?article=rpe'),overview=links.find(a=>a.props.href==='#learn?article=doctorcoach');
 assert.ok(general);assert.equal(general.props['aria-current'],undefined);assert.equal(overview.props['aria-current'],'page');
 assert.ok(links.some(a=>a.props.href==='#learn?section=physiology'));
 assert.ok(links.some(a=>a.props.href==='#learn?section=supplements'));
 assert.ok(links.some(a=>a.props.href==='#learn?neural=1'));
 assert.ok(links.some(a=>a.props.href==='#learn?injuries=1'));
 stateIndex=0;states=[false,true,{open:false},null,'anatomy'];const injuryTree=exports.LearningArea({onExercise(){}});
 assert.equal(nodes(injuryTree,n=>n.type==='SportsInjuryAtlas').length,1);
 assert.equal(nodes(injuryTree,n=>n.type==='AnatomyWorkspace').length,0);
 assert.equal(nodes(injuryTree,n=>n.type==='a'&&n.props.href==='#learn?injuries=1')[0].props['aria-current'],'page');
});

test('collapsed workout prescription labels per-side loads explicitly in both languages',()=>{
 for(const language of ['he','en']){
  const tree=load('workout-prescription.tsx',language).WorkoutPrescription({item:{sets:3,reps:8,unit:'reps',weight:20,targetRpe:8,load:{sourceValue:20,sourceUnit:'kg',basis:'per-side'}}});
  assert.ok(text(tree).includes(language==='en'?'per side':'לכל צד'));
 }
});

test('expanded next-set separates heuristic estimate from practical load and uses edited baseline for delta',()=>{
 for(const language of ['he','en']){
  const tree=load('next-set-calculation.tsx',language).NextSetCalculation({item:{targetRpe:8,results:[{weight:100,actualRpe:6},{amount:5}]},index:0,sourceWeight:60,suggestion:{weight:62.5,calculatedWeight:66.7,relativePercent:11.1},expanded:true});
  const raw=nodes(tree,n=>n.props?.['data-load-detail']==='raw')[0],practical=nodes(tree,n=>n.props?.['data-load-detail']==='practical')[0],delta=nodes(tree,n=>n.props?.['data-load-detail']==='delta')[0];
  assert.match(text(raw),/66[.,]7/);assert.match(text(practical),/62[.,]5/);assert.match(text(delta),/2[.,]5.*4[.,]2/);
  assert.match(text(tree),language==='en'?/heuristic.*not.*measurement/i:/כלל אצבע/);assert.match(text(tree),/5%/);assert.match(text(tree),/1–10/);
 }
});
test('unsupported equipment never presents raw model load as an actionable next-set weight',()=>{
 const tree=load('next-set-calculation.tsx','en').NextSetCalculation({item:{targetRpe:8,results:[{weight:100,actualRpe:9},{amount:5}]},index:0,suggestion:{weight:null,calculatedWeight:103,relativePercent:3,text:'Unsupported equipment increment'},expanded:true});
 assert.match(text(tree),/No load recommendation/);assert.equal(nodes(tree,n=>n.props?.['data-load-detail']==='practical').length,0);assert.match(text(tree),/Harder than target/);
});

test('expanded next-set converts the absolute delta to pounds without converting percent',()=>{
 const tree=load('next-set-calculation.tsx','en','lb').NextSetCalculation({item:{results:[{weight:100},{amount:5}]},index:0,sourceWeight:60,suggestion:{weight:62.5,calculatedWeight:66.7,relativePercent:11.1},expanded:true});
 const delta=nodes(tree,n=>n.props?.['data-load-detail']==='delta')[0];
 assert.match(text(delta),/5[.,]51.*lb.*4[.,]2/);
});

test('completed compact set keeps the visible fatigue ceiling explanation in both languages',()=>{
 for(const language of ['he','en']){
  const tree=load('next-set-calculation.tsx',language).NextSetCalculation({item:{targetRpe:8,results:[{weight:58,actualRpe:6},{amount:10}]},index:0,suggestion:{weight:58,calculatedWeight:60.76,relativePercent:0,fatigueLimited:true},expanded:false});
  assert.match(text(tree),language==='en'?/declining performance/i:/ירידה בביצוע/);
  assert.ok(!text(tree).includes('↑'));
 }
});

test('high-rep feedback identifies the heuristic and never implies an e1RM result in either language',()=>{
 for(const language of ['he','en']){
  const render=load('next-set-calculation.tsx',language).NextSetCalculation;
  const item={targetRpe:8,results:[{weight:60,actualRpe:6},{amount:15}]};
  const tree=render({item,index:0,suggestion:{weight:61.5,calculatedWeight:61.5,relativePercent:2.5,estimate:null,method:'high-rep-effort'},expanded:true});
  assert.match(text(tree),language==='en'?/no e1RM estimate/i:/ללא אומדן e1RM/);
  assert.match(text(tree),/21–35/);assert.match(text(tree),/2.5%/);
  const blocked=render({item,index:0,suggestion:{weight:null,calculatedWeight:null,text:'בטווח 11–35 נדרשת אותה כמות חזרות בשני הסטים; אין המרה בין טווחים.'},expanded:true});
  assert.match(text(blocked),language==='en'?/same repetition count/:/אותה כמות חזרות/);
 }
});

test('next-set estimate explicitly separates a retained manual load and the next effort target',()=>{
 for(const language of ['he','en']){
  const tree=load('next-set-calculation.tsx',language).NextSetCalculation({item:{targetRpes:[8,9],results:[{weight:100,actualRpe:6},{amount:5,weight:93.125,weightSource:'manual'}]},index:0,suggestion:{weight:105,calculatedWeight:108.1,relativePercent:8.1},expanded:true});
  const saved=nodes(tree,n=>n.props?.['data-load-detail']==='manual-choice')[0];
  assert.match(text(saved),/93[.,]125/); assert.match(text(saved),language==='en'?/Manual next load retained/:/המשקל הידני/);
  const target=nodes(tree,n=>n.props?.['data-load-detail']==='next-target')[0];
  assert.match(text(target),/RPE\s+9.*5/);
  assert.match(text(tree),language==='en'?/Next set estimate/:/אומדן לסט הבא/);
 }
});
test('pending load labels source and lets the athlete explicitly refresh only a valid stale estimate',()=>{
 for(const language of ['he','en']){
  let actions=0;
  const render=load('pending-set-load.tsx',language).PendingSetLoad;
  const options={onRefresh:()=>actions++};
  for(const state of ['planned','manual','automatic','recorded']){
   const tree=render({...options,assessment:{state,recommendation:105}});
   assert.equal(tree.props['data-load-state'],state);
   assert.equal(nodes(tree,n=>n.type==='button').length,0);
  }
  const blocked=render({...options,assessment:{state:'review',recommendation:null}});
  assert.match(text(blocked),language==='en'?/not a current recommendation/:/אינו המלצה עדכנית/);
  assert.equal(nodes(blocked,n=>n.type==='button').length,0);
  const stale=render({...options,assessment:{state:'review',recommendation:97.2973}});
  const button=nodes(stale,n=>n.type==='button')[0];
  assert.match(text(button),/97[.,]2973/);
  button.props.onClick();assert.equal(actions,1);
  assert.equal(nodes(render({...options,assessment:{state:'review',recommendation:105},disabled:true}),n=>n.type==='button')[0].props.disabled,true);
 }
});

test('on-target pound loads have a neutral arrow and the same raw estimate in both languages',async()=>{
 const {nextSetLoad}=await import('../lib/set-load.ts');
 const {toKg}=await import('../lib/load-units.ts');
 const item={exerciseId:'goblet',unit:'reps',targetRpe:8,results:[
  {done:true,amount:5,weight:toKg(135,'lb'),actualRpe:8},{done:false,amount:5}
 ]};
 for(const language of ['he','en']){
  const render=load('next-set-calculation.tsx',language,'lb').NextSetCalculation;
  for(const step of [0,toKg(2.5,'lb')]){
   const tree=render({item,index:0,suggestion:nextSetLoad(item,0,{before:0},step),expanded:true});
   const detail=key=>text(nodes(tree,n=>n.props?.['data-load-detail']===key)[0]);
   assert.match(detail('practical'),/135\s+lb\s+↔/);
   assert.match(detail('raw'),/135\s+lb/);
  }
 }
});
