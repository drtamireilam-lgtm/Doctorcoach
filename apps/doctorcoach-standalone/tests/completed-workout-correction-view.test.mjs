import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync,existsSync} from 'node:fs';
import ts from 'typescript';
import * as corrections from '../lib/completed-workout-corrections.ts';
import * as jsx from 'react/jsx-runtime';
import * as units from '../lib/load-units.ts';
import * as decimals from '../lib/set-decimal.ts';
import * as effort from '../lib/effort.ts';
const file=new URL('../components/completed-workout-correction.tsx',import.meta.url);
const done={done:true,amount:8,weight:22.6,actualRpe:null,painDuring:0};
function nodes(node){return !node||typeof node!=='object'?[]:[node,...[node.props?.children].flat(Infinity).flatMap(nodes)];}
function fixture(language='en'){
 assert.ok(existsSync(file),'Completed correction UI is missing');
 const states=[],exports={},calls=[];let cursor=0,session={id:'completed',version:3,status:'completed',items:[{exerciseId:'bench',occurrenceId:'first',name:'Bench',unit:'reps',results:[{...done},{...done,amount:6}]},{exerciseId:'bench',occurrenceId:'second',name:'Bench',unit:'reps',effortScale:'rir',load:{sourceUnit:'lb',basis:'total'},results:[{...done,weight:units.toKg(50,'lb'),actualRpe:8}]}]};
 const controller={auth:'ready',busy:false,access:{canStart:true},correctCompletedSet:async p=>{calls.push(p);return {...session,version:4};},refresh:async()=>true};
 const modules={'../lib/set-decimal':decimals,'react/jsx-runtime':jsx,'react':{useState(initial){const i=cursor++;if(!(i in states))states[i]=initial;return [states[i],value=>{states[i]=typeof value==='function'?value(states[i]):value;}];},useRef(initial){const i=cursor++;if(!(i in states))states[i]={current:initial};return states[i];}},'./language-provider':{useLanguage:()=>({language})},'../lib/load-units':units,'../lib/effort':effort,'../lib/completed-workout-corrections':corrections,'../lib/training':{unitMax:{reps:100}}};
 vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:key=>{assert.ok(key in modules,key);return modules[key];},crypto:globalThis.crypto,structuredClone});
 function render(){cursor=0;return nodes(exports.CompletedWorkoutCorrection({session,controller}));}
 const by=(key,value)=>render().find(n=>n.props?.[key]===value);
 const button=label=>render().find(n=>n.type==='button'&&n.props.children===label);
 return {render,by,button,calls,controller,get session(){return session;},set session(value){session=value;},open(){button(language==='en'?'Correct a recorded set':'תיקון סט שתועד').props.onClick();},change(label,value){const input=by('aria-label',label);assert.ok(input,label);input.props.onChange({target:{value}});},submit(){return render().find(n=>n.type==='form').props.onSubmit({preventDefault(){}});}};
}
for(const language of ['he','en'])test(`completed correction explicitly saves the selected occurrence in ${language}`,async()=>{
 const f=fixture(language);f.open();const en=language==='en';
 f.change(en?'Exercise occurrence':'מופע תרגיל','second');f.change(en?'Repetitions':'חזרות','9');f.change(en?'Weight (lb)':'משקל (lb)','52.6');f.change('RIR','3');await f.submit();
 assert.equal(f.calls.length,1);const p=f.calls[0];assert.equal(p.occurrenceId,'second');assert.equal(p.exerciseId,'bench');assert.equal(p.setIndex,0);assert.equal(p.amount,9);assert.equal(p.actualRpe,7);assert.ok(Math.abs(p.weight-units.toKg(52.6,'lb'))<1e-10);assert.equal(p.version,3);assert.match(p.requestId,/^[0-9a-f-]{36}$/);assert.ok(f.by('role','status'));assert.equal(f.render().some(n=>n.type==='form'),false);
});
test('failure retains decimal edits, exact retry identity and a local parallel-send lock',async()=>{
 const f=fixture();f.open();f.change('Weight (kg)','37.9');let finish;
 f.controller.correctCompletedSet=(p,onError)=>{f.calls.push(p);return new Promise(resolve=>{finish=()=>{onError(Object.assign(new Error('synthetic network'),{status:503}));resolve(null);};});};
 const first=f.submit();await f.submit();assert.equal(f.calls.length,1);assert.ok(f.render().filter(n=>['input','select'].includes(n.type)).every(n=>n.props.disabled));finish();await first;
 assert.equal(f.by('aria-label','Weight (kg)').props.value,'37.9');assert.ok(f.by('role','alert'));const retry=f.submit();assert.equal(f.calls.length,2);assert.equal(f.calls[0].requestId,f.calls[1].requestId);finish();await retry;
 f.change('Weight (kg)','38.1');const changed=f.submit();assert.notEqual(f.calls[1].requestId,f.calls[2].requestId);finish();await changed;
});
test('409 stays blocked after edits and requires explicit successful reload before reopening',async()=>{
 const f=fixture();f.open();f.controller.correctCompletedSet=async(p,onError)=>{f.calls.push(p);onError(Object.assign(new Error('synthetic conflict'),{status:409}));return null;};await f.submit();f.change('Repetitions','10');await f.submit();assert.equal(f.calls.length,1);assert.equal(f.by('aria-label','Repetitions').props.value,'10');
 f.controller.refresh=async()=>false;await f.button('Reload and discard changes').props.onClick();assert.ok(f.render().some(n=>n.type==='form'));
 f.session={...f.session,version:9};f.controller.refresh=async()=>true;await f.button('Reload and discard changes').props.onClick();assert.equal(f.render().some(n=>n.type==='form'),false);f.open();f.controller.correctCompletedSet=async p=>{f.calls.push(p);return null;};await f.submit();assert.equal(f.calls[1].version,9);
});
test('feed refresh does not silently replace an open editor snapshot; blank effort remains unknown',async()=>{
 const f=fixture();f.open();f.change('Repetitions','12');f.session={...f.session,version:7,items:f.session.items.map(i=>({...i,results:i.results.map(s=>({...s,weight:99}))}))};await f.submit();assert.equal(f.calls[0].version,3);assert.equal(f.calls[0].weight,22.6);assert.equal(f.calls[0].actualRpe,null);
});
for(const [label,value] of [['Repetitions','101'],['Repetitions','0'],['Weight (kg)',''],['Weight (kg)','-1'],['RPE','10.2']])test(`invalid ${label} ${value} is rejected before persistence`,async()=>{const f=fixture();f.open();f.change(label,value);await f.submit();assert.equal(f.calls.length,0);assert.ok(f.by('role','alert'));});
test('cancel does not persist; auth/access and unsupported session gates hide correction controls',()=>{
 const f=fixture();f.open();f.button('Cancel').props.onClick();assert.equal(f.calls.length,0);assert.equal(f.render().some(n=>n.type==='form'),false);
 for(const auth of ['loading','required','error']){f.controller.auth=auth;assert.equal(f.render().length,0);}f.controller.auth='ready';f.controller.access.canStart=false;assert.equal(f.render().length,0);f.controller.access.canStart=true;f.session={...f.session,retrospective:{}};assert.equal(f.render().length,0);
});
test('unchanged pounds preserve the canonical saved load exactly; blank RIR stays null',async()=>{
 const f=fixture();f.open();f.change('Exercise occurrence','second');f.change('RIR','');await f.submit();assert.equal(f.calls[0].weight,f.session.items[1].results[0].weight);assert.equal(f.calls[0].actualRpe,null);
});
test('set selection is occurrence-scoped and no edits save automatically',async()=>{
 const f=fixture();f.open();f.change('Set','1');f.change('Repetitions','14');assert.equal(f.calls.length,0);await f.submit();assert.equal(f.calls[0].occurrenceId,'first');assert.equal(f.calls[0].setIndex,1);assert.equal(f.calls[0].amount,14);
});
test('a legacy item without a resolved occurrence ID cannot open correction controls',()=>{
 const f=fixture();f.session={...f.session,items:f.session.items.map(item=>({...item,occurrenceId:undefined}))};assert.equal(f.render().length,0);
});
test('Hebrew conflict feedback retains decimal edits and gates retry until reload',async()=>{
 const f=fixture('he');f.open();f.change('משקל (kg)','37.9');f.controller.correctCompletedSet=async(p,onError)=>{f.calls.push(p);onError(Object.assign(new Error('synthetic conflict'),{status:409}));return null;};await f.submit();assert.match(f.by('role','alert').props.children,/האימון השתנה/);assert.equal(f.by('aria-label','משקל (kg)').props.value,'37.9');await f.submit();assert.equal(f.calls.length,1);await f.button('טעינה מחדש וביטול העריכה').props.onClick();assert.match(f.by('role','status').props.children,/האימון נטען מחדש/);assert.equal(f.render().some(n=>n.type==='form'),false);
});

for(const [field,value,original] of [['Weight (kg)','37.875','22.6'],['Repetitions','','8'],['RPE','8.5','']]){
 test('switching set or exercise cannot discard edited '+field,()=>{
  const f=fixture();f.open();
  const select=label=>f.by('aria-label',label).props;
  f.change(field,value);
  f.change('Set','1');
  assert.equal(select('Set').value,0);
  f.change('Exercise occurrence','second');
  assert.equal(select('Exercise occurrence').value,'first');
  assert.equal(select(field).value,value);
  assert.ok(select('Set').disabled&&select('Exercise occurrence').disabled);
  f.change(field,original);
  assert.ok(!select('Set').disabled&&!select('Exercise occurrence').disabled);
  f.change('Set','1');
  assert.equal(select('Repetitions').value,'6');
  f.change('Exercise occurrence','second');
  assert.equal(select('RIR').value,'2');
  assert.equal(f.calls.length,0);
 });
}

test('clearing RIR protects the current occurrence, and conflict still requires reload after reverting',async()=>{
 const f=fixture();f.open();
 f.change('Exercise occurrence','second');
 f.change('RIR','');
 assert.equal(f.by('aria-label','Exercise occurrence').props.disabled,true);
 f.controller.correctCompletedSet=async(p,onError)=>{
  f.calls.push(p);onError(Object.assign(new Error('conflict'),{status:409}));return null;
 };
 await f.submit();
 f.change('RIR','2');
 f.change('Exercise occurrence','first');
 assert.equal(f.by('aria-label','Exercise occurrence').props.value,'second');
 assert.ok(f.by('aria-label','Exercise occurrence').props.disabled);
 assert.equal(f.calls.length,1);
 await f.button('Reload and discard changes').props.onClick();
 f.open();
 assert.equal(f.by('aria-label','Exercise occurrence').props.disabled,false);
});

for(const language of ['he','en'])test('a later update to this exact historical set replaces its save confirmation in '+language,async()=>{
 const f=fixture(language),en=language==='en',status=()=>f.by('role','status')?.props.children;
 f.open();
 f.change(en?'Exercise occurrence':'מופע תרגיל','second');
 f.change('RIR','');
 await f.submit();
 const success=status();
 assert.match(success,en?/correction was saved/:/התיקון נשמר/);
 const [first,second]=f.session.items;
 const recorded={...second,results:[{...second.results[0],actualRpe:null}]};
 f.session={...f.session,version:5,items:[recorded,{...first,results:[{...done,weight:25}]}]};
 assert.equal(status(),success,'an edit to another occurrence must not invalidate the confirmation');
 f.session={...f.session,version:6,items:[first,{...second,results:[{...done,weight:recorded.results[0].weight,actualRpe:10}]}]};
 assert.match(status(),en?/set changed after your correction/:/הסט השתנה לאחר התיקון/);
 f.open();
 assert.equal(status(),undefined);
 assert.equal(f.by('aria-label',en?'Exercise occurrence':'מופע תרגיל').props.value,'second');
 assert.equal(f.by('aria-label','RIR').props.value,'0');
 assert.equal(f.calls.length,1);
});

test('confirmation tracks the specific set index and workout across history refreshes',async()=>{
 const f=fixture(),status=()=>f.by('role','status')?.props.children;
 f.open();f.change('Set','1');f.change('Weight (kg)','0');await f.submit();
 const [item,other]=f.session.items;
 const refresh=(version,amount)=>{f.session={...f.session,version,items:[{...item,results:[{...done,amount:12},{...done,amount,weight:0}]},other]};};
 refresh(5,6);
 assert.match(status(),/correction was saved/);
 refresh(6,7);
 assert.match(status(),/set changed after your correction/);
 const current=f.session;
 f.session={...current,id:'another-workout'};
 assert.equal(status(),undefined);
 f.session=current;f.open();
 assert.equal(f.by('aria-label','Set').props.value,1);
 assert.equal(f.by('aria-label','Repetitions').props.value,'7');
});

for(const language of ['he','en'])test('reconnect before typing follows the selected occurrence and submits the displayed version in '+language,async()=>{
 const f=fixture(language),en=language==='en',occurrence=en?'Exercise occurrence':'מופע תרגיל',reps=en?'Repetitions':'חזרות';
 f.open();f.change(occurrence,'second');
 const [first,second]=f.session.items;
 const latest={...second,results:[{...done,weight:units.toKg(56,'lb'),actualRpe:9.5}]};
 f.session={...f.session,version:6,items:[latest,first]};
 assert.equal(f.by('aria-label',occurrence).props.value,'second');
 assert.equal(f.by('aria-label',en?'Weight (lb)':'משקל (lb)').props.value,'56');
 assert.equal(f.by('aria-label','RIR').props.value,'0.5');
 assert.equal(f.calls.length,0);
 f.change(reps,'11');
 await f.submit();
 assert.equal(f.calls.length,1);
 const p=f.calls[0];
 assert.equal(p.version,6);
 assert.equal(p.occurrenceId,'second');
 assert.equal(p.amount,11);
 assert.equal(p.weight,latest.results[0].weight);
 assert.equal(p.actualRpe,9.5);
});

test('a refresh before editing keeps the selected set index, then freezes the snapshot on first edit',async()=>{
 const f=fixture();f.open();f.change('Set','1');
 const [item,other]=f.session.items;
 const update=(version,weight)=>{f.session={...f.session,version,items:[{...item,results:[done,{...done,amount:6,weight}]},other]};};
 update(5,27.5);
 assert.equal(f.by('aria-label','Weight (kg)').props.value,'27.5');
 f.change('RPE','8');
 update(6,30);
 assert.equal(f.by('aria-label','Weight (kg)').props.value,'27.5');
 assert.equal(f.by('aria-label','RPE').props.value,'8');
 await f.submit();
 assert.equal(f.calls[0].version,5);
 assert.equal(f.calls[0].setIndex,1);
});

test('a lost confirmation and a newer feed still permit the exact original retry',async()=>{
 const f=fixture();f.open();f.change('Repetitions','10');
 f.controller.correctCompletedSet=async(p,onError)=>{f.calls.push(p);onError(Object.assign(new Error('lost'),{status:0}));return null;};
 await f.submit();
 const [item,other]=f.session.items;
 f.session={...f.session,version:4,items:[{...item,results:[{...done,amount:10},done]},other]};
 await f.submit();
 assert.equal(f.calls.length,2);
 assert.deepEqual(f.calls[1],f.calls[0]);
});

test('a refreshed selection never falls back to another occurrence or account workout',()=>{
 const f=fixture();f.open();f.change('Exercise occurrence','second');
 const [first,second]=f.session.items;
 for(const items of [[first],[first,second,second],[first,{...second,results:[{...done,done:false}]}]]){
  f.session={...f.session,version:5,items};
  assert.equal(f.button('Save correction'),undefined);
 }
 f.session={...f.session,version:6,items:[first,second]};
 f.change('Repetitions','13');
 f.session={...f.session,id:'different'};
 assert.equal(f.button('Save correction'),undefined);
 assert.equal(f.calls.length,0);
});

for(const language of ['he','en'])test('history accepts decimal commas and retries the same normalized correction in '+language,async()=>{
 const f=fixture(language),kg=language==='he'?'משקל (kg)':'Weight (kg)';
 f.open();
 f.controller.correctCompletedSet=async p=>{f.calls.push(p);return null;};
 for(const label of [kg,'RPE']){
  const input=f.by('aria-label',label).props;
  assert.equal(input.inputMode,'decimal');
  assert.equal(input.type,'text');
 }
 f.change(kg,'82,125');f.change('RPE','8,5');
 await f.submit();
 assert.equal(f.calls[0].weight,82.125);
 assert.equal(f.calls[0].actualRpe,8.5);
 assert.equal(f.by('aria-label',kg).props.value,'82,125');
 f.change(kg,'82.125');f.change('RPE','8.5');
 await f.submit();
 assert.deepEqual(f.calls[0],f.calls[1]);
});

test('history preserves half a reserve and rejects partial, mixed and malformed numbers before sending',async()=>{
 const f=fixture();f.open();f.change('Exercise occurrence','second');
 f.change('Weight (lb)','57,9');f.change('RIR','0,5');
 for(const [label,correct] of [['Weight (lb)','57,9'],['RIR','0,5']]){
  for(const raw of ['1,','1.','1,2.5','2,,5','1e1','0x2','-0.5']){
   f.change(label,raw);await f.submit();
   assert.ok(f.by('role','alert'));
   assert.equal(f.calls.length,0,raw);
  }
  f.change(label,correct);
 }
 await f.submit();
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].weight,units.toKg(57.9,'lb'));
 assert.equal(f.calls[0].actualRpe,9.5);
});

test('history rejects malformed repetition counts without converting input to another number',async()=>{
 const f=fixture();f.open();
 for(const raw of ['8,5','8.0','1e1','0x10','0','101','']){
  f.change('Repetitions',raw);await f.submit();
  assert.ok(f.by('role','alert'));assert.equal(f.calls.length,0,raw);
 }
 f.change('Repetitions','10');await f.submit();
 assert.deepEqual(f.calls.map(x=>x.amount),[10]);
});

for(const language of ['en','he'])test('historical corrections require an explicit load for ambiguous grouping in '+language,async()=>{
 const en=language==='en';
 for(const [unit,value,explicit] of [['kg','1,000','1000'],['lb','1,250','1.250'],['lb','2,204','2204']]){
  const f=fixture(language);f.open();
  if(unit==='lb')f.change(en?'Exercise occurrence':'מופע תרגיל','second');
  const label=(en?'Weight':'משקל')+' ('+unit+')';
  f.change(label,value);await f.submit();
  assert.equal(f.calls.length,0);
  assert.equal(f.by('aria-label',label).props.value,value);
  assert.match(f.by('role','alert').props.children,en?/comma/:/פסיק/);
  f.change(label,explicit);await f.submit();
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].weight,units.toKg(Number(explicit),unit));
  assert.equal(f.calls[0].actualRpe,unit==='lb'?8:null);
 }
});
