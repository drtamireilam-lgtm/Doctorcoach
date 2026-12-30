import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {randomUUID} from 'node:crypto';
import * as training from '../lib/training.ts';
import * as loads from '../lib/set-load.ts';
import {workoutActionState} from '../lib/workout-action-state.ts';
import * as openingLoads from '../lib/session-opening-load.ts';
import * as units from '../lib/load-units.ts';
import * as decimals from '../lib/set-decimal.ts';
import * as effort from '../lib/effort.ts';
import * as sections from '../lib/workout-sections.ts';
import * as navigation from '../lib/workout-navigation.ts';
import * as guide from '../lib/first-workout-guide.ts';
import * as days from '../lib/workout-days.ts';
import * as drafts from '../lib/workout-drafts.ts';
import * as sync from '../lib/workout-sync.ts';
import * as progress from '../lib/workout-progress.ts';
import * as painContext from '../lib/anatomy-pain-context.ts';
import * as experience from '../lib/workout-experience.ts';
import * as autosave from '../lib/set-autosave.ts';
import * as deload from '../lib/training-deload.ts';
import * as programDecimals from '../lib/program-decimal.ts';
import * as doseDisplay from '../lib/program-dose-display.ts';
import * as draftNavigation from '../lib/program-draft-navigation.ts';
import * as customExercises from '../lib/custom-exercise-types.ts';
import {platform,client} from './platform-db.mjs';

// Exercise the real component handlers with React-like state across renders,
// and persist through the real owner-scoped store rather than a patch mock.
function setLine({effects=false,language='he',document:doc,storage,owner,useLoadUnit=()=> 'kg'}={}){
 const source=readFileSync(new URL('../components/training-workspace.tsx',import.meta.url),'utf8')+'\nexports.RenderSetLine=SetLine;exports.useOptions=useSetLoadOptions;exports.PlanEditor=PlanEditor;';
 const code=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const state=[];let cursor=0;const exports={},pendingEffects=[],cleanups=[];
 const react={useMemo:fn=>fn(),useState:initial=>{const n=cursor++;if(!(n in state))state[n]=typeof initial==='function'?initial():initial;return [state[n],v=>{state[n]=typeof v==='function'?v(state[n]):v}]},useRef:initial=>{const n=cursor++;return state[n]??(state[n]={current:initial})},useEffect:(effect,deps)=>{if(!effects)return;const n=cursor++,old=state[n];if(!old||deps.some((value,i)=>!Object.is(value,old[i]))){state[n]=deps;pendingEffects.push(()=>{cleanups[n]?.();cleanups[n]=effect()})}}};
 const modules={'../lib/set-decimal':decimals,'../components/language-provider':{Localize:'Localize',useLanguage:()=>({language})},'react':react,'react/jsx-runtime':{jsx:(type,props)=>({type,props}),jsxs:(type,props)=>({type,props})},'../lib/content':{exercises:[],templates:[]},'./load-unit-picker':{useLoadUnit},'../lib/localization':{displayLocale:()=> 'he-IL'},'../lib/training':training,'../lib/set-load':loads,'../lib/load-units':units,'../lib/effort':effort,'../lib/workout-sections':sections,'../lib/workout-navigation':navigation,'../lib/first-workout-guide':guide,'../lib/workout-days':days,'../lib/workout-experience':experience};
 react.useCallback=fn=>fn;
 react.useSyncExternalStore=(_,read)=>read();
 modules['../lib/workout-progress']=progress;
 modules['../lib/anatomy-pain-context']=painContext;
 modules['./workout-sections']={WorkoutSections:'WorkoutSections'};
 const calls={projection:0,target:0};
 modules['../lib/workout-sync']={...sync,localWorkoutView(...args){calls.projection++;return sync.localWorkoutView(...args)}};
 modules['../lib/first-workout-guide']={...guide,workoutGuideState(s){calls.target++;return guide.workoutGuideState(s)}};
 modules['../lib/workout-drafts']=drafts;
 modules['../lib/set-autosave']=autosave;
 modules['../lib/training-deload']=deload;
 modules['../lib/session-opening-load']=openingLoads;modules['./session-opening-load']={SessionOpeningLoad:'SessionOpeningLoad'};
 modules['./program-decimal-field']={};
 modules['../lib/custom-exercise-types']=customExercises;
 vm.runInNewContext(code,{exports,document:doc,sessionStorage:storage,setTimeout,clearTimeout,queueMicrotask,require:name=>modules[name]??{}});
 const preferences=session=>{cursor=0;return exports.useOptions(session,owner)};
 const options=session=>preferences(session).optionsForSet;

 const render=props=>{
  const loadOptions=options(props.controller.feed.active)(props.item,props.index);
  const {history}=props.controller.feed;const active=props.active??props.controller.feed.active;
  const previous=experience.previousSetPerformance(props.item,props.index,active,history);
  return exports.RenderSetLine({focusMode:false,...props,loadOptions,active,previous,pending:guide.workoutGuideState(active).target});
 };
 render.workspace=(controller,edits=[])=>{
  // Render the actual parent and its working rows with independent hook state.
  const owner=exports.WorkoutWorkspace({controller,go:()=>{}});
  const tree=owner.type(owner.props);
  const section=nodes(tree).find(n=>n.type==='WorkoutSections');
  const rows=section.props.items.flatMap((item,i)=>nodes(section.props.children(item,i)).filter(n=>n.type?.name==='SetLine'));
  if(edits.length){
   for(const [key,pain] of edits)rows[0].props.onDirty(key,true,pain);
   cursor=0;
   return render.workspace(controller);
  }
  const rendered=rows.map(row=>{cursor=0;state.length=0;return nodes(row.type(row.props))});
  return {calls,rendered,rows};
 };
 // Run the independent editor and its weight input with stable hook slots.
 render.plan=(props,field='weight')=>{
  if(!modules['./program-decimal-field'].ProgramDecimalField){
   const source=readFileSync(new URL('../components/program-decimal-field.tsx',import.meta.url),'utf8');
   const fieldCode=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
   react.useLayoutEffect=react.useEffect;
   Object.assign(modules,{'./language-provider':modules['../components/language-provider'],
    '../lib/program-decimal':programDecimals,'../lib/program-dose-display':doseDisplay,
    '../lib/program-draft-navigation':draftNavigation});
   vm.runInNewContext(fieldCode,{exports:modules['./program-decimal-field'],require:name=>modules[name]});
  }
  cursor=0;
  const tree=nodes(exports.PlanEditor(props));
  const editor=tree.find(n=>n.props?.field===field);
  assert.ok(editor,'missing personal plan field '+field);
  const input=nodes(editor.type(editor.props)).find(n=>n.props?.['data-program-decimal']===field);
  render.flush();
  return {input:input.props,form:tree.find(n=>n.type==='form').props,submit:tree.find(n=>n.props?.type==='submit').props};
 };
 render.options=options;render.preferences=preferences;
 render.flush=()=>{for(const fn of pendingEffects.splice(0))fn()};return render;
}
function nodes(node){if(!node||typeof node!=='object')return [];return [node,...[node.props?.children].flat(Infinity).flatMap(nodes)];}
function label(node){if(node==null||typeof node==='boolean')return '';if(typeof node==='string'||typeof node==='number')return String(node);return (Array.isArray(node)?node:[node.props?.children]).flat(Infinity).map(label).join('');}

for(const [nextReps,expected,step] of [[5,162.5,2.5],[6,157.5,2.5],[5,160.6579,0],[6,156.75,0]])test(`165 x 5 at RPE 8 completes in one press and fills next ${nextReps} reps at target 7 with step ${step}`,async t=>{
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...training.defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:7});
 let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 if(nextReps!==5)session=await f.training.patch(client.userId,{id:session.id,version:session.version,action:'set',exerciseId:'goblet',setIndex:1,done:false,amount:nextReps,weight:100});
 const render=setLine();const controller={busy:false,feed:{active:session,history:[]},patch:async p=>{session=await f.training.patch(client.userId,{id:session.id,version:session.version,...p});controller.feed.active=session;return session}};
 const draw=()=>nodes(render({item:session.items[0],index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
 draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onChange({target:{value:'165'}});
 draw().find(n=>n.props?.ariaLabel?.startsWith('RPE בסט')).props.onChange(8);
 if(step!==0)draw().find(n=>n.props?.label?.startsWith('מדרגת משקל')).props.onChange(String(step));
 const controls=draw();
 assert.equal(controls.filter(n=>n.props?.className?.startsWith('set-save')).length,1);
 assert.equal(controls.some(n=>n.props?.onCheckedChange&&n.props?.['aria-label']?.startsWith('סימון סט')),false);
 assert.equal(label(controls.find(n=>n.props?.className?.startsWith('set-save')).props.children),'סיום סט');
 controller.busy=true;const busy=draw().find(n=>n.props?.className?.startsWith('set-save'));
 assert.equal(busy.props['aria-busy'],true);assert.equal(busy.props.disabled,true);
 assert.equal(label(busy.props.children),'סיום סט');controller.busy=false;
 await controls.find(n=>n.props?.className?.startsWith('set-save')).props.onClick();
 assert.equal(session.items[0].results[0].done,true);
 assert.equal(session.items[0].results[0].weight,165);
 assert.equal(session.items[0].results[1].weight,expected);
 assert.equal((await f.training.feed(client.userId)).active.items[0].results[1].weight,expected);
});

for(const unit of ['kg','lb'])test('manual decimal comma preserves '+unit+' through set completion and rejects malformed loads',async()=>{
 const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',results:[{done:false,weight:20,amount:8,actualRpe:7}]};
 const writes=[],controller={busy:false,feed:{active:{id:'decimal',items:[item],before:0},history:[]},patch:async action=>{writes.push(action);}};
 const render=setLine({useLoadUnit:()=>unit}),draw=()=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
 const field=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props;
 const submit=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 for(const value of ['82,','82,5.1','82,,5','-1','1e2','82 kg','3000','1,000',...(unit==='lb'?['1,250','2,204']:[])]){
  field().onChange({target:{value}});
  assert.equal(submit().disabled,true,value);
  assert.equal(field().value,value);
  if(value==='82,')assert.equal(field()['aria-invalid'],false);
  field().onBlur();
  assert.equal(field()['aria-invalid'],true);
 }
 field().onChange({target:{value:'82,50'}});
 assert.equal(submit().disabled,false);
 await submit().onClick();
 assert.equal(writes.length,1);
 assert.equal(writes[0].weight,units.toKg(82.5,unit));
 assert.equal(writes[0].weightSource,'manual');
});

for(const scale of ['rpe','rir'])test('decimal '+scale+' target and actual stay distinct and incomplete edits block completion',async()=>{
 const item={...training.defaultPrescription('goblet'),effortScale:scale,name:'Synthetic squat',targetRpe:8,results:[{done:false,weight:100,amount:8,actualRpe:null}]};
 const writes=[],controller={busy:false,feed:{active:{id:'decimal-effort',items:[item],before:0},history:[]},patch:async action=>{writes.push(action);}};
 const render=setLine(),draw=()=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
 const field=target=>draw().find(n=>n.props?.slider&&!!n.props.target===target).props;
 const submit=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 const rir=scale==='rir';
 field(true).entry.edit(rir?'2,5':'7,5');
 assert.equal(field(true).value,7.5);
 for(const text of ['1,','1.2','2,,5','1e0','-1','11']){
  field(false).entry.edit(text);
  assert.equal(submit().disabled,true,text);
  await submit().onClick();
  assert.equal(writes.length,0);
 }
 field(false).onChange(8);
 assert.equal(submit().disabled,false);
 field(false).entry.edit('');
 assert.equal(field(false).value,null);
 assert.equal(submit().disabled,false);
 field(false).entry.edit(rir?'0,5':'9,5');
 await submit().onClick();
 assert.equal(writes.length,1);
 assert.equal(writes[0].targetRpe,7.5);
 assert.equal(writes[0].actualRpe,9.5);
});

test('clearing a set field preserves a blank draft instead of manufacturing zero',()=>{
 const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',results:[{done:false,weight:20,amount:8,actualRpe:7}]};
 const controller={busy:false,feed:{active:{id:'blank',items:[item],before:0},history:[]}};
 const render=setLine(),draw=()=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
 draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onChange({target:{value:''}});
 assert.equal(draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value,'');
 draw().find(n=>n.props?.['aria-label']?.startsWith('חזרות בסט')).props.onChange({target:{value:''}});
 assert.equal(draw().find(n=>n.props?.['aria-label']?.startsWith('חזרות בסט')).props.value,'');
 draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onChange({target:{value:'0'}});
 assert.equal(draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value,0);
});
test('saved sets offer compact readback and explicit editing without changing completion',()=>{
 const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',results:[{done:true,weight:63.125,amount:8,actualRpe:7}]};
 let writes=0;const controller={busy:false,feed:{active:{id:'compact',items:[item],before:0},history:[]},patch:()=>writes++};
 const render=setLine(),draw=()=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
 assert.equal(draw().find(n=>n.props?.className==='set-entry-body').props.hidden,true);
 assert.match(label(draw().find(n=>n.props?.['data-completed-summary'])),/63[.,]125/);
 draw().find(n=>n.props?.className==='set-edit').props.onClick();
 assert.equal(draw().find(n=>n.props?.className==='set-entry-body').props.hidden,false);
 assert.equal(writes,0);assert.equal(item.results[0].done,true);
});
test('compact saved readback retains per-side load basis and recorded pain',()=>{
 const item={...training.defaultPrescription('goblet'),name:'Synthetic split squat',load:{basis:'per-side',sourceUnit:'kg'},results:[{done:true,weight:12.5,amount:8,actualRpe:7,painDuring:5}]};
 const controller={busy:false,feed:{active:{id:'basis-pain',items:[item],before:0},history:[]}};
 const render=setLine(),summary=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}})).find(n=>n.props?.['data-completed-summary']);
 assert.match(label(summary),/לכל צד/);assert.match(label(summary),/כאב.*5/);
});

test('saved pain remains visible after compact completion',()=>{
 const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',results:[{done:true,weight:20,amount:8,actualRpe:7,painDuring:5}]};
 const controller={busy:false,feed:{active:{id:'pain',items:[item],before:0},history:[]}};
 const summary=nodes(setLine()({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}})).find(n=>n.props?.['data-completed-summary']);
 assert.match(label(summary),/כאב.*5/);
});
test('completion focus survives server acknowledgement before delayed draft cleanup finishes',()=>{
 const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',results:[{done:false,weight:20,amount:8,actualRpe:7}]};
 const input={},doc={body:{},activeElement:input};
 const controller={busy:false,feed:{active:{id:'focus',items:[item],before:0},history:[]}};
 const render=setLine({effects:true,document:doc}),props={item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}};
 const draw=()=>nodes(render(props));
 const initial=draw(),body=initial.find(n=>n.props?.className==='set-entry-body');body.props.ref.current={contains:el=>el===input};body.props.onFocusCapture?.();render.flush();
 // The server snapshot is committed while local cache acknowledgement still owns busy.
 item.results[0]={...item.results[0],done:true};controller.busy=true;doc.activeElement=doc.body;
 const during=draw(),edit={focus(){if(!controller.busy)doc.activeElement=edit}};during.find(n=>n.props?.className==='set-edit').props.ref.current=edit;render.flush();
 assert.equal(doc.activeElement,doc.body);controller.busy=false;draw();render.flush();
 assert.equal(doc.activeElement,edit);
});
test('confirmed saved-set primary action cannot undo completion after autosave',async()=>{
 const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',results:[{done:true,weight:20,amount:8,actualRpe:7}]};
 let writes=0;const controller={busy:false,feed:{active:{id:'confirmed',items:[item],before:0},history:[]},patch:()=>{writes++;return null}};
 const render=setLine(),draw=()=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
 draw().find(n=>n.props?.className==='set-edit').props.onClick();
 await draw().find(n=>n.props?.className?.startsWith('set-save')).props.onClick();
 assert.equal(writes,0);assert.equal(item.results[0].done,true);
 assert.equal(draw().find(n=>n.props?.className==='set-entry-body').props.hidden,true);
});

test('focused view compacts upcoming sets without removing their fields',()=>{
 const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',sets:2,results:[{done:false,weight:20,amount:8,actualRpe:null},{done:false,weight:20,amount:8,actualRpe:null}]};
 const controller={busy:false,feed:{active:{id:'focus',items:[item],before:0},history:[]}};
 const render=setLine(),draw=focusMode=>nodes(render({item,index:1,controller,focusMode,hasOtherDraft:false,onDirty:()=>{}}));
 assert.equal(draw(true).find(n=>n.props?.className==='set-entry-body').props.hidden,true);
 assert.ok(draw(true).find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')));
 assert.equal(draw(false).find(n=>n.props?.className==='set-entry-body').props.hidden,false);
 draw(true).find(n=>n.props?.className==='set-edit').props.onClick();
 assert.equal(draw(true).find(n=>n.props?.className==='set-entry-body').props.hidden,false);
});

for(const scale of ['rpe','rir'])test('first '+scale+' target propagates the confirmed decimal to untouched sets',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...training.defaultPrescription('goblet'),sets:3,reps:8,weight:100,targetRpe:null,effortScale:scale});
 let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const version=session.version,writes=[];
 t.mock.timers.enable({apis:['setTimeout']});
 const controller={auth:'ready',busy:false,feed:{active:session,history:[]},patch:action=>{
  const result=f.training.patch(client.userId,{id:session.id,version:session.version,...action});
  writes.push(result);return result;
 }};
 const render=setLine({effects:true});
 const target=()=>{
  const controls=nodes(render({item:session.items[0],index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();
  return controls.find(n=>n.props?.slider&&n.props.target).props.entry;
 };
 const digits=scale==='rpe'?['7','7,','7,5']:['2','2.','2.5'];
 for(const text of digits){
  target().edit(text);target();t.mock.timers.tick(1500);
  if(writes.length){
   session=await writes.at(-1);
   const item=session.items[0];
   assert.deepEqual(item.results.map((_,i)=>training.targetRpeForSet(item,i)),[null,null,null],'premature target at '+text);
  }
  assert.equal(writes.length,0);
 }
 target().blur();target();t.mock.timers.tick(900);
 assert.equal(writes.length,1);session=await writes[0];
 assert.equal(session.version,version+1);
 const item=(await f.training.feed(client.userId)).active.items[0];
 assert.deepEqual(item.results.map((r,i)=>[training.targetRpeForSet(item,i),r.actualRpe??null,r.done]),Array(3).fill([7.5,null,false]));
});

for(const [kind,values,weight,nextLoad,actual=6] of [
 ['weight',['6','65','65,','65,5'],65.5,68.619],
 ['reps',['','1','10'],60,62.8571],
 ['rpe',['','9','9,','9,5'],60,57.8571,9.5],
 ['rir',['','0','0.','0.5'],60,57.8571,9.5]
])for(const manual of [false,true])test('paused '+kind+' correction keeps the '+(manual?'manual':'automatic')+' next load until blur',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...training.defaultPrescription('goblet'),sets:2,reps:10,weight:60,targetRpe:8,effortScale:kind==='rir'?'rir':'rpe'});
 let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const patch=async fields=>session=await f.training.patch(client.userId,{id:session.id,version:session.version,action:'set',exerciseId:'goblet',amount:10,...fields});
 await patch({setIndex:0,amount:kind==='reps'?8:10,weight:60,done:true,actualRpe:6,autoNextLoad:true,step:0});
 if(manual)await patch({setIndex:1,weight:59.125,weightSource:'manual',done:false});
 const version=session.version,writes=[];
 t.mock.timers.enable({apis:['setTimeout']});
 const controller={auth:'ready',busy:false,feed:{active:session,history:[]},patch:action=>{writes.push(patch(action));return writes.at(-1);}};
 const render=setLine({effects:true});
 const draw=()=>{const controls=nodes(render({item:session.items[0],index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
 draw().find(n=>n.props?.className==='set-edit').props.onClick();
 const field=()=>{
  const controls=draw();
  if(kind==='rpe'||kind==='rir')return controls.find(n=>n.props?.slider&&!n.props.target).props.entry;
  const input=controls.find(n=>kind==='reps'?n.type==='input'&&n.props.inputMode==='numeric':n.props?.['aria-label']?.startsWith('משקל בסט')).props;
  return {edit:value=>input.onChange({target:{value}}),blur:input.onBlur};
 };
 for(const value of values){
  field().edit(value);draw();t.mock.timers.tick(1500);
  assert.equal(writes.length,0,value);
 }
 field().blur();draw();t.mock.timers.tick(900);
 assert.equal(writes.length,1);await writes[0];
 const stored=(await f.training.feed(client.userId)).active;
 const [first,next]=stored.items[0].results;
 assert.deepEqual([stored.version,first.weight,first.amount,first.done,first.actualRpe],[version+1,weight,10,true,actual]);
 assert.equal(stored.items[0].targetRpe,8);
 assert.deepEqual([next.weight,next.weightSource,next.done],manual?[59.125,'manual',false]:[nextLoad,'automatic',false]);
});

for(const gesture of ['pointer cancel','drag away','space blur'])test(gesture+' resumes draft autosave without completing the set',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',sets:1,results:[{done:false,weight:60,amount:10,actualRpe:6}]};
 const writes=[];
 const controller={auth:'ready',busy:false,feed:{active:{id:'press',items:[item],before:0},history:[]},patch:async action=>{writes.push(action);return true;}};
 const render=setLine({effects:true}),props={item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}};
 const draw=()=>{const controls=nodes(render(props));render.flush();return controls;};
 const save=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onChange({target:{value:'58'}});
 draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onBlur();
 const button=save();
 t.mock.timers.tick(850);
 if(gesture==='space blur')button.onKeyDown({key:' '});
 else button.onPointerDown({isPrimary:true,button:0});
 const pressed=save();
 t.mock.timers.tick(1200);
 assert.equal(writes.length,0);
 if(gesture==='space blur')pressed.onBlur();
 else if(gesture==='drag away')pressed.onPointerLeave();
 else pressed.onPointerCancel();
 draw();
 t.mock.timers.tick(900);
 assert.equal(writes.length,1);
 assert.equal(writes[0].done,false);
 assert.equal(writes[0].weight,58);
});

for(const scenario of ['confirmed','rejected','changed owner','changed session','changed version','changed fields','no click']){
 test('complete during in-flight draft: '+scenario,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let item={...training.defaultPrescription('goblet'),name:'Synthetic squat',sets:1,results:[{done:false,weight:60,amount:10,actualRpe:6}]};
  const session={id:'flight',items:[item],before:0,version:7};
  const writes=[],draft=Promise.withResolvers();
  const controller={auth:'ready',busy:false,feed:{ownerId:'test',active:session,history:[]},patch:async(action,started)=>{
   writes.push(action);
   if(started){controller.busy=true;started();return draft.promise;}
   return controller.feed.active;
  }};
  const render=setLine({effects:true});
  const draw=()=>{const controls=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  const save=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
  draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onChange({target:{value:'58'}});
  draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onBlur();
  draw();t.mock.timers.tick(900);
  assert.deepEqual(writes.map(x=>x.done),[false]);
  const button=save();
  assert.equal(button.disabled,false);
  if(scenario!=='no click'){
   button.onClick();button.onClick();
   assert.equal(save().disabled,true);
  }
  assert.equal(writes.length,1);
  item=training.updateSet([item],writes[0])[0];
  const receipt={...session,version:8,items:[item]};
  controller.busy=false;
  controller.feed.active={...receipt};
  if(scenario==='changed owner')controller.feed.ownerId='other';
  if(scenario==='changed session')controller.feed.active.id='other';
  if(scenario==='changed version')controller.feed.active.version++;
  if(scenario==='changed fields')item={...item,results:[{...item.results[0],actualRpe:9}]};
  draft.resolve(scenario==='rejected'?null:receipt);
  await new Promise(resolve=>setImmediate(resolve));
  draw();draw();draw();
  assert.deepEqual(writes.map(x=>x.done),scenario==='confirmed'?[false,true]:[false]);
  if(scenario==='confirmed')assert.deepEqual([writes[1].weight,writes[1].amount,writes[1].actualRpe,writes[1].autoNextLoad],[58,10,6,true]);
 });
}

for(const end of ['click','cancel','lost release','touch before receipt','touch after receipt','touch without click'])test('draft acknowledged during a held press: '+end,async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',sets:1,results:[{done:false,weight:60,amount:10,actualRpe:6}]};
 const session={id:'held',items:[item],before:0,version:7};
 const writes=[];let beforeDisplay;
 const controller={auth:'ready',busy:false,feed:{ownerId:'test',active:session,history:[]},patch:async(action,started,defer)=>{
  writes.push(action);controller.busy=true;started();beforeDisplay=defer;
  return new Promise(()=>{});
 }};
 const render=setLine({effects:true});
 const draw=()=>{const controls=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
 const save=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onChange({target:{value:'58'}});
 draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onBlur();
 draw();t.mock.timers.tick(900);
 save().onPointerDown({isPrimary:true,button:0});
 assert.equal(typeof beforeDisplay,'function');
 const touchUp=()=>{
  save().onPointerUp({type:'pointerup',pointerType:'touch'});
  save().onPointerLeave({type:'pointerleave',pointerType:'touch'});
 };
 if(end==='touch before receipt')touchUp();
 let released=false;
 // Subscribe directly to the component VM's promise. Wrapping it in the
 // host Promise would add thenable assimilation turns to this timing test.
 const receipt=beforeDisplay();
 assert.equal(typeof receipt?.then,'function','the receipt must wait for the pending gesture');
 const waiting=receipt.then(()=>{released=true;});
 if(end.startsWith('touch')){
  if(end!=='touch before receipt')touchUp();
  t.mock.timers.tick(250);await Promise.resolve();
  assert.equal(released,false,'do not publish the receipt between touch release and native click');
  assert.equal(save().disabled,false);
  const clicked=end!=='touch without click';
  if(clicked)save().onClick();
  else t.mock.timers.tick(250);
  await Promise.resolve();
  assert.equal(released,true,'release on click or bounded fallback');
  assert.equal(save().disabled,clicked);
  assert.deepEqual(writes.map(x=>x.done),[false]);
  return;
 }
 t.mock.timers.tick(1150);await Promise.resolve();
 assert.equal(released,false,'keep the native button stable until release');
 if(end==='click'){save().onPointerUp();save().onClick();assert.equal(save().disabled,true);}
 if(end==='cancel')save().onPointerCancel();
 t.mock.timers.tick(end==='lost release'?2500:150);
 await waiting;
 assert.equal(released,true);
 assert.equal(save().disabled,end==='click');
 assert.deepEqual(writes.map(x=>x.done),[false]);
});


test('a pending set uses only its predecessor’s controls, and a manual load survives rep and target changes',()=>{
 const item={...training.defaultPrescription('bench'),occurrenceId:'first',name:'Bench',sets:3,targetRpe:8,results:[
  {done:true,weight:100,amount:8,actualRpe:6},
  {done:false,weight:105,amount:8,actualRpe:null,weightSource:'automatic'},
  {done:false,weight:100,amount:8,actualRpe:null},
 ]};
 const other={...item,occurrenceId:'repeat'};
 const session={id:'load-controls',items:[item,other],before:0};
 const controller={busy:false,feed:{active:session,history:[]}};
 const render=setLine(),options=()=>render.options(session);
 options()(item,0).update({step:2.5});
 options()(item,1).update({enabled:false});
 assert.equal(options()(other,1).incoming.step,0);
 assert.equal(options()(item,2).incoming.enabled,false);
 assert.equal(render.options({...session,id:'next'})(item,1).incoming.step,0);
 const draw=()=>nodes(render({item,index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));
 const input=prefix=>draw().find(n=>n.props?.['aria-label']?.startsWith(prefix)).props;
 const target=()=>draw().find(n=>n.props?.ariaLabel?.startsWith('RPE יעד')).props;
 input('חזרות בסט').onChange({target:{value:'9'}});
 input('חזרות בסט').onBlur();
 assert.equal(input('משקל בסט').value,100);
 options()(item,0).update({enabled:false});
 target().onChange(9);
 assert.equal(input('משקל בסט').value,100);
 options()(item,0).update({enabled:true});
 input('משקל בסט').onChange({target:{value:'101.375'}});
 input('חזרות בסט').onChange({target:{value:'8'}});
 input('חזרות בסט').onBlur();
 target().onChange(8);
 assert.equal(input('משקל בסט').value,101.375);
});

test('same-tab reload restores only the matching owner, workout, exercise occurrence and set controls',()=>{
 const values=new Map();
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const item={exerciseId:'bench',occurrenceId:'first',name:'Private name',results:[
  {done:true,weight:104.875,actualRpe:7.5,painDuring:1},{done:false},{done:false}
 ]};
 const session={id:'open',items:[item],before:0};
 const mount=(owner='one')=>setLine({effects:true,storage,owner});
 const denied=setLine({effects:true,owner:'one',storage:{getItem(){throw Error('disabled')}}});
 assert.equal(denied.preferences(session).temporary,true);
 denied.flush();
 assert.equal(denied.options(session)(item,0).outgoing.step,0);
 const first=mount();
 first.options(session)(item,0).update({enabled:false,step:2.5});
 first.options(session);first.flush();
 assert.equal(values.size,1);
 assert.doesNotMatch([...values.values()][0],/104\.875|actualRpe|painDuring|Private name/);
 const restored=mount(),row=restored.options(session)(item,1);
 assert.equal(row.incoming.enabled,false);
 assert.equal(row.incoming.step,2.5);
 assert.equal(row.incoming.stepSelected,true);
 assert.equal(row.outgoing.enabled,true);
 assert.equal(mount('two').options(session)(item,1).incoming.step,0);
 assert.equal(mount().options({...session,id:'different'})(item,1).incoming.enabled,true);
 for(const changed of [{exerciseId:'goblet'},{occurrenceId:'other'}]){
  assert.equal(mount().options(session)({...item,...changed},1).incoming.enabled,true);
 }
 const [key]=values.keys();
 const valid=values.get(key);
 for(const damaged of ['{',valid.replace('2.5','-1'),valid.replace('kg','oz'),valid.replace('false','"false"')]){
  values.set(key,damaged);
  const recovered=mount();
  const controls=recovered.options(session)(item,1).incoming;
  assert.equal(recovered.preferences(session).temporary,true);
  assert.equal(controls.step,0);
  assert.equal(controls.enabled,true);
 }
});

test('failed preference writes retain the current choice in memory and retire an older saved selection',()=>{
 const values=new Map();
 let full=false;
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>{if(full)throw Error('quota');values.set(k,v)},removeItem:k=>values.delete(k)};
 const item={exerciseId:'bench',occurrenceId:'one',results:[{},{}]};
 const session={id:'open',items:[item]};
 const view=setLine({effects:true,storage,owner:'client'});
 const current=()=>{const options=view.options(session)(item,0);view.flush();return options;};
 current().update({step:2.5});current();
 assert.equal(values.size,1);
 full=true;current().update({enabled:false});current();
 assert.equal(current().outgoing.enabled,false);
 assert.equal(view.preferences(session).temporary,true);
 assert.equal(values.size,0);
 full=false;current().update({step:5});current();
 assert.equal(view.preferences(session).temporary,false);
 assert.equal(values.size,1);
});

test('pound equipment remains on the pound grid after changing display to kg until explicitly replaced',async()=>{
 const item={...training.defaultPrescription('bench'),name:'Bench',sets:2,targetRpe:8,results:[
  {done:false,weight:100,amount:8,actualRpe:6},{done:false,weight:100,amount:9,actualRpe:null}
 ]};
 const writes=[],controller={busy:false,feed:{active:{id:'unit-change',items:[item],before:0},history:[]},patch:async p=>{writes.push(p);return true;}};
 let unit='lb';
 const render=setLine({useLoadUnit:()=>unit});
 const draw=()=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
 const picker=()=>draw().find(n=>n.props?.label?.startsWith('מדרגת משקל')).props;
 picker().onChange('2.5');
 unit='kg';
 const selected=picker();
 assert.equal(selected.options.find(o=>o.value===selected.value).label,'2.5 lb');
 assert.equal(writes.length,0);
 await draw().find(n=>n.props?.className?.startsWith('set-save')).props.onClick();
 assert.equal(writes[0].step,units.toKg(2.5,'lb'));
 picker().onChange('2.5');
 assert.equal(picker().value,'2.5');
 assert.equal(render.options(controller.feed.active)(item,1).incoming.step,2.5);
 assert.equal(render.options(controller.feed.active)(item,1).incoming.stepUnit,'kg');
 picker().onChange('0');
 const continuous=render.options(controller.feed.active)(item,1).incoming;
 assert.equal(continuous.step,0);
 assert.equal(continuous.stepSelected,true);
});

test('offline workspace shares queue projection, navigation and history across working rows',()=>{
 const items=Array.from({length:8},(_,i)=>({...training.defaultPrescription('bench'),name:'Bench',sets:5,occurrenceId:'slot-'+i,
  results:Array.from({length:5},()=>({done:false,amount:5,weight:100}))}));
 const active={id:'active',status:'active',startedAt:'2026-12-01T10:00:00Z',planMode:'self',programId:null,before:0,version:1,items,plannedSets:40,completedSets:0};
 const queuedSets=items.map(item=>sync.prepareQueuedSet('owner',active,{action:'set',exerciseId:'bench',occurrenceId:item.occurrenceId,setIndex:0,weight:90,amount:5,actualRpe:8,done:true}));
 let reads=0;
 const history=Array.from({length:50},(_,i)=>{
  const at=new Date(Date.parse(active.startedAt)-(i+1)*86400000).toISOString();
  return {...active,id:'past-'+i,status:'completed',get finishedAt(){reads++;return at},
   items:items.map((item,j)=>({...item,results:item.results.map((r,k)=>({...r,done:true,weight:50+j*5+k+i}))}))};
 });
 const {calls,rendered}=setLine().workspace({auth:'ready',access:{canBuild:false},offline:true,queuedSets,feed:{active,ownerId:'owner',history}});
 assert.equal(rendered.length,40);
 for(const [index,row] of rendered.entries()){
  const previous=row.find(node=>node.props?.className==='set-previous-performance');
  assert.ok(label(previous).includes((50+index)+' kg'));
  assert.equal(row.some(node=>node.props?.className==='next-set-badge'),index===1);
 }
 assert.equal(active.completedSets,0);
 assert.deepEqual(calls,{projection:1,target:1});
 assert.ok(reads<=2*history.length,'history was scanned again for individual rows: '+reads);
});

test('discarding an offline set cannot autosave its projected fields while the editor catches up',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const item={...training.defaultPrescription('bench'),occurrenceId:'slot',name:'Bench',sets:1,results:[{done:false,amount:5,weight:100}]};
 const active={id:'active',planMode:'self',programId:null,items:[item],plannedSets:1,completedSets:0,version:1,before:0,startedAt:'2026-12-01T10:00:00Z',status:'active'};
 const q=sync.prepareQueuedSet('owner',active,{action:'set',exerciseId:'bench',occurrenceId:'slot',setIndex:0,weight:90,weightSource:'manual',amount:5,actualRpe:7,done:true});
 const projected=sync.localWorkoutView(active,'owner',[q]);
 const writes=[],controller={auth:'ready',feed:{ownerId:'owner',active,history:[]},busy:false,offline:true,queuedSets:[q],patch:async action=>{writes.push(action);return true;}};
 const render=setLine({effects:true});
 const draw=s=>{const controls=nodes(render({active:s,item:s.items[0],index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
 draw(projected);controller.offline=false;controller.queuedSets=[];
 draw(active);t.mock.timers.tick(1000); // delay the next paint beyond the debounce
 assert.deepEqual(writes,[]);
 const field=draw(active).find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props;
 assert.equal(field.value,100);
 field.onChange({target:{value:'96.375'}});
 draw(active).find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onBlur();
 draw(active);t.mock.timers.tick(900);
 assert.deepEqual(writes.map(a=>[a.weight,a.done]),[[96.375,false]]);
});

for(const [prefix,value] of [['9','96,375'],['105','105.5']])test('paused manual override '+value+' keeps the saved automatic weight until confirmation',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...training.defaultPrescription('goblet'),sets:2,reps:8,weight:100,targetRpe:8});
 let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const patch=async fields=>session=await f.training.patch(client.userId,{id:session.id,version:session.version,action:'set',exerciseId:'goblet',amount:8,...fields});
 const first={setIndex:0,weight:100,done:true,actualRpe:6,autoNextLoad:true,step:2.5};
 await patch(first);
 const version=session.version,writes=[];
 const stored=async()=>{
  const {weight,weightSource,done,actualRpe}=(await f.training.feed(client.userId)).active.items[0].results[1];
  return [weight,weightSource,done,actualRpe??null];
 };
 assert.deepEqual(await stored(),[105,'automatic',false,null]);
 t.mock.timers.enable({apis:['setTimeout']});
 const controller={auth:'ready',busy:false,feed:{active:session,history:[]},patch:action=>{writes.push(patch(action));return writes.at(-1);}};
 const render=setLine({effects:true});
 const input=()=>{
  const controls=nodes(render({item:session.items[0],index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();
  return controls.find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props;
 };
 for(const text of [prefix,value]){
  input().onChange({target:{value:text}});input();t.mock.timers.tick(1500);
  await Promise.all(writes);
  assert.deepEqual(await stored(),[105,'automatic',false,null]);
  assert.equal(writes.length,0);
 }
 input().onBlur();input();t.mock.timers.tick(900);
 assert.equal(writes.length,1);await writes[0];
 assert.equal(session.version,version+1);
 const manual=[Number(value.replace(',','.')),'manual',false,null];
 assert.deepEqual(await stored(),manual);
 await patch({...first,actualRpe:9});
 assert.deepEqual(await stored(),manual);
});

for(const [amount,manual,expected] of [[10,false,95],[12,false,97.5],[10,true,96.375]])test('pending '+amount+' reps protect the '+(manual?'manual':'automatic')+' load while typing',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...training.defaultPrescription('goblet'),sets:2,reps:8,weight:100,targetRpe:8});
 let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const patch=async fields=>session=await f.training.patch(client.userId,{id:session.id,version:session.version,action:'set',exerciseId:'goblet',amount:8,...fields});
 await patch({setIndex:0,weight:100,done:true,actualRpe:9,autoNextLoad:true,step:2.5});
 if(manual)await patch({setIndex:1,weight:96.375,weightSource:'manual',done:false});
 const version=session.version,writes=[],initial=manual?96.375:97.5;
 const stored=async()=>{
  const r=(await f.training.feed(client.userId)).active.items[0].results[1];
  return [r.amount,r.weight,r.weightSource,r.done,r.actualRpe??null];
 };
 const source=manual?'manual':'automatic';
 assert.deepEqual(await stored(),[8,initial,source,false,null]);
 t.mock.timers.enable({apis:['setTimeout']});
 const controller={auth:'ready',busy:false,feed:{active:session,history:[]},patch:action=>{writes.push(patch(action));return writes.at(-1);}};
 const render=setLine({effects:true});
 render.options(session)(session.items[0],0).update({step:2.5});
 const input=prefix=>{
  const controls=nodes(render({item:session.items[0],index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();
  return controls.find(n=>n.props?.['aria-label']?.startsWith(prefix)).props;
 };
 for(const value of ['1',String(amount)]){
  input('חזרות בסט').onChange({target:{value}});const weight=input('משקל בסט').value;t.mock.timers.tick(1500);await Promise.all(writes);
  assert.deepEqual(await stored(),[8,initial,source,false,null]);assert.equal(writes.length,0);assert.equal(weight,initial);
 }
 input('חזרות בסט').onBlur();input('משקל בסט');t.mock.timers.tick(900);
 assert.equal(writes.length,1);await writes[0];
 assert.equal(session.version,version+1);
 assert.deepEqual(await stored(),[amount,expected,source,false,null]);
});

for(const [effortScale,values] of [['rpe',['9','9,','9,5']],['rir',['0','0.','0.5']]])test('open set '+effortScale+' stays local until a complete decimal is confirmed',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...training.defaultPrescription('goblet'),sets:2,reps:8,weight:100,targetRpe:8,effortScale});
 let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const patch=async fields=>session=await f.training.patch(client.userId,{id:session.id,version:session.version,action:'set',exerciseId:'goblet',amount:8,...fields});
 const first={setIndex:0,weight:100,done:true,actualRpe:6,autoNextLoad:true,step:2.5};
 await patch(first);
 const version=session.version,writes=[];
 const check=async(delta,actual)=>{
  const stored=(await f.training.feed(client.userId)).active,item=stored.items[0],r=item.results[1];
  assert.deepEqual([stored.version,item.targetRpe,r.actualRpe,r.done,r.weight],[version+delta,8,actual,false,105]);
 };
 t.mock.timers.enable({apis:['setTimeout']});
 const controller={auth:'ready',busy:false,feed:{active:session,history:[]},patch:action=>{writes.push(patch(action));return writes.at(-1);}};
 const render=setLine({effects:true});
 const entry=()=>{
  const controls=nodes(render({item:session.items[0],index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();
  return controls.find(n=>n.props?.slider&&!n.props.target).props.entry;
 };
 for(const value of values){
  entry().edit(value);entry();t.mock.timers.tick(1500);await Promise.all(writes);
  await check(0,null);assert.equal(writes.length,0);
 }
 entry().blur();entry();t.mock.timers.tick(900);
 assert.equal(writes.length,1);await writes[0];
 await check(1,9.5);
 // Once confirmed, an actual effort protects the recorded load against a prior correction.
 await patch({...first,actualRpe:9});
 await check(2,9.5);
});

for(const [unit,max] of [['reps',100],['seconds',3600],['minutes',180]])test('set completion requires a whole amount in '+unit,async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const item={...training.defaultPrescription('bench'),unit,name:'Synthetic',sets:1,results:[{done:false,weight:75,amount:8}]};
 const writes=[],cached=[];
 const controller={auth:'ready',busy:false,feed:{active:{id:'amount',items:[item],before:0},history:[]},
  rememberSetDraft:(_item,_index,draft)=>cached.push(draft.amount),patch:async action=>{writes.push(action);return true;}};
 const render=setLine({effects:true}),props={item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}};
 const draw=()=>{const controls=nodes(render(props));render.flush();return controls;};
 const input=()=>draw().find(n=>n.type==='input'&&n.props.inputMode==='numeric').props;
 const save=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 for(const raw of ['8,5','8.5','8.','1e1','0','-1','',String(max+1),'9000']){
  input().onChange({target:{value:raw}});input().onBlur();
  assert.equal(input().value,raw);assert.equal(input()['aria-invalid'],true);
  assert.equal(cached.at(-1),null);
  assert.ok(save().disabled);await save().onClick();t.mock.timers.tick(1500);
  assert.equal(writes.length,0,raw);
 }
 input().onChange({target:{value:String(max)}});
 assert.equal(input()['aria-invalid'],false);assert.equal(save().disabled,false);
 await save().onClick();
 assert.deepEqual(writes.map(x=>[x.amount,x.done,x.weight]),[[max,true,75]]);
});

test('fresh tab keeps a compatible automatic weight in the saved set summary after RPE corrections',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...training.defaultPrescription('goblet'),sets:2,reps:8,weight:60,targetRpe:8});
 let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 for(const [actualRpe,continuous] of [[6,63],[9.5,57.75]]){
  await f.training.patch(client.userId,{id:session.id,version:session.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:8,weight:60,weightSource:'manual',actualRpe,autoNextLoad:true,step:5});
  session=(await f.training.feed(client.userId)).active;
  const item=session.items[0],render=setLine();
  const controller={busy:false,feed:{active:session,history:[]},patch:()=>assert.fail('readback must not write')};
  const draw=(props={})=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{},...props}));
  const summary=props=>nodes(draw(props).find(n=>n.props?.['data-completed-summary'])).find(n=>n.props?.suggestion).props;
  assert.equal(item.results[1].weight,60);
  assert.deepEqual(workoutActionState(session,[]).reference,{weight:60,source:'saved-automatic'});
  assert.equal(summary().suggestion.weight,60);
  assert.match(summary().loadLabel,/משקל אוטומטי שנשמר/);
  assert.equal(summary({hasDraftPain:true}).suggestion.weight,null);
  const withNext=patch=>({...item,results:[item.results[0],{...item.results[1],...patch}]});
  for(const next of [{weight:200},{weightSource:'manual',weight:59.125},{actualRpe:8}]){
   const result=summary({item:withNext(next)});
   assert.equal(result.loadLabel,undefined);
   assert.equal(result.suggestion.weight,next.actualRpe?null:continuous);
  }
  render.options(session)(item,0).update({step:0,stepUnit:'kg',stepSelected:true});
  assert.equal(workoutActionState(session,[],false,0).reviewLoad,true);
  assert.equal(summary().suggestion.weight,continuous);
  assert.equal(summary().loadLabel,undefined);
  assert.equal(item.results[1].weight,60);
 }
});

test('disconnect and unrelated pending writes never change a saved hold into a new equipment estimate',()=>{
 const item={...training.defaultPrescription('bench'),sets:2,occurrenceId:'a',targetRpe:8,name:'Bench',results:[
  {done:true,weight:60,amount:8,actualRpe:6},{done:false,weight:60,amount:8,weightSource:'automatic'}]};
 const active={id:'active',status:'active',version:1,items:[item],before:0};
 const controller={busy:false,feed:{active,history:[]},patch:()=>assert.fail('readback must not write')};
 const render=setLine(),draw=(props={})=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{},...props}));
 const summary=props=>nodes(draw(props).find(n=>n.props?.['data-completed-summary'])).find(n=>n.props?.suggestion).props;
 const apply=()=>draw().find(n=>n.type==='button'&&label(n).includes('החלת משקל מותאם'));
 assert.equal(summary().suggestion.weight,60);
 for(const offline of [true,false]){
  controller.offline=offline;
  controller.queuedSets=offline?[]:[{sessionId:active.id,exerciseId:'bench',occurrenceId:'b',setIndex:1}];
  assert.equal(summary().suggestion.weight,60);
  assert.match(summary().loadLabel,/אחרון שנשמר/);
  assert.equal(summary({hasDraftPain:true}).suggestion.weight,null);
  assert.equal(apply(),undefined);
 }
 controller.queuedSets=[{sessionId:active.id,exerciseId:'bench',occurrenceId:'a',setIndex:1}];
 assert.equal(summary().loadLabel,undefined);
 controller.queuedSets=[];
 assert.equal(summary().suggestion.weight,60);
 assert.equal(apply().props.disabled,false);
});

for(const language of ['he','en'])for(const mode of ['offline','alternate','alternate offline']){
 test('saved automatic load after a source correction without a queued set: '+language+' '+mode,()=>{
  const offline=mode.includes('offline'),alternate=mode.startsWith('alternate');
  for(const variant of ['cleared','pain','corrected','compatible','manual','recorded']){
   const item={...training.defaultPrescription('bench'),sets:2,occurrenceId:'a',targetRpe:8,name:'Bench',results:[
    {done:true,weight:100,amount:8,actualRpe:variant==='cleared'?null:variant==='compatible'?6:10,painDuring:variant==='pain'?3:null},
    {done:false,weight:105,amount:8,weightSource:variant==='manual'?'manual':'automatic',actualRpe:variant==='recorded'?8:null}]};
   const other={...item,occurrenceId:'b',results:[{done:false,weight:55,amount:8},{done:false,weight:55,amount:8}]};
   const active={id:'active',status:'active',version:2,items:alternate?[other,item]:[item],before:0};
   const controller={auth:'ready',busy:false,offline,queuedSets:[],feed:{ownerId:'owner',active,history:[]},
    patch:()=>assert.fail('reviewing the weight must not write')};
   const render=setLine({language}),draw=()=>nodes(render({item,index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));
   const field=tree=>tree.find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value;
   const tree=draw(),notices=tree.filter(n=>n.props?.assessment);
   assert.equal(field(tree),105);
   if(['compatible','manual','recorded'].includes(variant)){
    assert.equal(notices.length,0,variant);
    continue;
   }
   assert.equal(notices.length,1,variant);
   const {assessment,deviceOnly,onRefresh,disabled}=notices[0].props;
   assert.equal(deviceOnly,offline);
   assert.equal(assessment.state,'review');
   assert.equal(assessment.recommendation,!offline&&variant==='corrected'?95:null);
   if(assessment.recommendation!==null){
    assert.equal(disabled,false);
    onRefresh();
    assert.equal(field(draw()),95);
    assert.equal(item.results[1].weight,105);
   }
  }
 });
}

for(const variant of ['correction','manual','pain','draft pain','stale','disabled','conflict','unrelated','recorded','invalid step','multiple edits','partial queue']){
 test('offline next load after queued RPE correction: '+variant,()=>{
  const item={...training.defaultPrescription('bench'),sets:2,occurrenceId:'a',targetRpe:8,name:'Bench',results:[
   {done:true,weight:100,amount:8,actualRpe:6},{done:false,weight:variant==='manual'?96.375:105,amount:8,weightSource:variant==='manual'?'manual':'automatic',actualRpe:variant==='recorded'?8:null}]};
  const active={id:'active',status:'active',version:2,items:[item],before:0};
  const q=sync.prepareQueuedSet('owner',active,{action:'set',exerciseId:'bench',occurrenceId:'a',setIndex:0,weight:100,amount:8,actualRpe:9.5,targetRpe:8,done:true,painDuring:variant==='pain'?3:null,autoNextLoad:variant!=='disabled',step:2.5});
  if(variant==='invalid step')delete q.nextLoad.step;
  if(variant==='stale')active.version++;
  if(variant==='conflict')item.results[0].actualRpe=7;
  if(variant==='unrelated')q.occurrenceId='b';
  const projected=sync.localWorkoutView(active,'owner',[q]);
  const controller={auth:'ready',busy:false,offline:true,queuedSets:[q],feed:{ownerId:'owner',active,history:[]},patch:()=>assert.fail('readback cannot save a set')};
  if(variant==='partial queue'){controller.offline=false;controller.storageRetry=true;}
  if(variant==='multiple edits')controller.queuedSets.push({...q,occurrenceId:'b'});
  const render=setLine(),draw=()=>nodes(render({active:projected,item:projected.items[0],index:1,controller,hasOtherDraft:false,hasDraftPain:variant==='draft pain',onDirty:()=>{}}));
  const controls=draw();
  const status=controls.find(n=>n.props?.assessment)?.props;
  if(variant==='unrelated'){assert.equal(status,undefined);return;}
  assert.equal(status?.deviceOnly,true);
  assert.equal(status.assessment.state,['manual','recorded'].includes(variant)?variant:'review');
  assert.equal(status.assessment.recommendation,variant==='correction'?97.5:null);
  assert.equal(controls.find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value,variant==='manual'?96.375:105);
  assert.equal(item.results[0].actualRpe,variant==='conflict'?7:6);
  if(variant==='manual'||variant==='correction'){
   // Pressing Save blurs the effort input between pointerdown and click.
   // Inserting the status here would move the button out from under the pointer.
   const effortEntry=()=>draw().find(n=>n.props?.slider&&!n.props.target).props.entry;
   const state=()=>draw().find(n=>n.props?.assessment)?.props.assessment.state;
   effortEntry().edit('6');
   assert.equal(state(),'recorded');
   effortEntry().blur();
   assert.equal(state(),'recorded');
  }
 });
}

for(const variant of ['first','consecutive','coached','manual','pain','draft pain','stale prefix','reordered','duplicate','disabled','foreign']){
 test('offline next load before the first sync: '+variant,()=>{
  const item={...training.defaultPrescription('bench'),sets:3,occurrenceId:'a',targetRpe:null,name:'Bench',
   results:Array.from({length:3},()=>({done:false,weight:20,amount:8,actualRpe:null}))};
  const active={id:'active',status:'active',version:2,items:[item],before:0};
  if(variant==='coached'){active.planMode='coached';item.targetRpes=[8,8,6.5];}
  if(variant==='manual')Object.assign(item.results[2],{weight:92.375,weightSource:'manual'});
  const queue=[];
  const add=index=>{
   const q=sync.prepareQueuedSet('owner',active,{action:'set',exerciseId:'bench',occurrenceId:'a',setIndex:index,weight:100,amount:8,actualRpe:index?9:6,targetRpe:8,done:true,painDuring:!index&&variant==='pain'?3:null,autoNextLoad:variant!=='disabled',step:2.5},queue);
   q.createdAt=10+index;
   queue.push(q);
  };
  add(0);
  if(variant!=='first')add(1);
  if(variant==='stale prefix')queue[0].baseVersion--;
  if(variant==='reordered')queue[0].createdAt=12;
  if(variant==='foreign')queue[0].ownerId='other';
  if(variant==='duplicate')queue.unshift({...queue[0],createdAt:9});
  const projected=sync.localWorkoutView(active,'owner',queue),index=variant==='first'?1:2;
  const controller={auth:'ready',busy:false,offline:true,queuedSets:queue,feed:{ownerId:'owner',active,history:[]},patch:()=>assert.fail('readback cannot save a set')};
  const controls=nodes(setLine()({active:projected,item:projected.items[0],index,controller,hasOtherDraft:false,hasDraftPain:variant==='draft pain',onDirty:()=>{}}));
  const status=controls.find(n=>n.props?.assessment)?.props;
  const expected={first:105,consecutive:97.5,coached:95}[variant];
  if(expected){
   assert.equal(status?.deviceOnly,true);
   assert.equal(status.assessment.state,'planned');
  }
  assert.equal(status?.assessment.recommendation??null,expected??null);
  assert.equal(controls.find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value,variant==='manual'?92.375:20);
  assert.equal(item.results[index].done,false);
 });
}

for(const variant of ['pair','another round','manual','recorded','disabled','pain','draft pain','stale','conflict','gap','duplicate','invalid key']){
 test('alternating offline loads stay scoped to their occurrence: '+variant,()=>{
  // The same lift can occur twice with different loads and equipment steps.
  const items=['a','b'].map(occurrenceId=>({...training.defaultPrescription('bench'),occurrenceId,sets:3,targetRpe:8,name:'Bench',
   results:Array.from({length:3},()=>({done:false,weight:20,amount:8,actualRpe:null}))}));
  const active={id:'active',status:'active',version:2,items,before:0};
  if(variant==='manual')Object.assign(items[1].results[1],{weight:62.375,weightSource:'manual'});
  if(variant==='recorded')items[1].results[1].actualRpe=7;
  const queue=[];
  const add=(occurrenceId,setIndex,weight,actualRpe,step)=>{
   const q=sync.prepareQueuedSet('owner',active,{action:'set',exerciseId:'bench',occurrenceId,setIndex,weight,amount:8,actualRpe,targetRpe:8,
    done:true,painDuring:variant==='pain'&&occurrenceId==='b'?4:0,autoNextLoad:variant!=='disabled'||occurrenceId==='a',step},queue);
   q.createdAt=10+queue.length;
   queue.push(q);
  };
  add('a',0,100,6,2.5);
  add('b',variant==='gap'?1:0,60,9,0);
  if(variant==='another round')add('a',1,100,9,2.5);
  if(variant==='duplicate')queue.push({...queue[0],createdAt:13});
  if(variant==='invalid key')Object.assign(queue[1],{key:undefined,createdAt:queue[0].createdAt});
  if(variant==='stale')queue[1].baseVersion--;
  if(variant==='conflict')items[1].results[0].weight=25;
  const projected=sync.localWorkoutView(active,'owner',queue);
  const controller={auth:'ready',busy:false,offline:true,queuedSets:queue,feed:{ownerId:'owner',active,history:[]},patch:()=>assert.fail('readback cannot save a set')};
  const estimates=projected.items.map((item,i)=>{
   const index=item.results.findIndex(r=>!r.done);
   const controls=nodes(setLine()({active:projected,item,index,controller,hasOtherDraft:false,hasDraftPain:variant==='draft pain',onDirty:()=>{}}));
   const status=controls.find(n=>n.props?.assessment)?.props;
   if(status)assert.equal(status.deviceOnly,true);
   assert.equal(controls.find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value,items[i].results[index].weight);
   return status?.assessment.recommendation??null;
  });
  const expected={pair:[105,58.5],'another round':[97.5,58.5],manual:[105,null],recorded:[105,null],disabled:[105,null]};
  assert.deepEqual(estimates,expected[variant]??[null,null]);
 });
}

for(const [variant,edits,allow] of [
 ['third set weight',[['slot:2',false]],true],
 ['third set pain',[['slot:2',true]],false],
 ['next set and third set',[['slot:1',false],['slot:2',false]],false],
 ['unrelated weight',[['slot:extra:0',false]],true],
 ['own edit and other weight',[['slot:0',false],['slot:extra:1',false]],true],
 ['next set',[['slot:1',false]],false],
 ['other pain',[['slot:extra:0',true]],false],
 ['two edits including pain',[['slot:extra:0',false],['slot:extra:1',true]],false]
]){
 test('RPE correction with concurrent drafts: '+variant,async()=>{
  const items=['slot','slot:extra'].map(occurrenceId=>({...training.defaultPrescription('bench'),occurrenceId,name:'Bench',sets:3,targetRpe:8,
   results:[{done:true,weight:100,amount:8,actualRpe:6},{done:false,weight:105,amount:8,weightSource:'automatic',actualRpe:null},{done:false,weight:20,amount:8,actualRpe:null}]}));
  const active={id:'active',status:'active',startedAt:'2026-12-01T10:00:00Z',planMode:'self',programId:null,before:0,version:2,items,plannedSets:6,completedSets:2};
  const writes=[];
  const controller={auth:'ready',access:{canBuild:false},offline:true,queuedSets:[],feed:{active,ownerId:'owner',history:[]},patch:async p=>{writes.push(p)}};
  const {rows}=setLine().workspace(controller,edits);
  const render=setLine(),draw=()=>nodes(render(rows[0].props));
  draw().find(n=>n.props?.className==='set-edit').props.onClick();
  draw().find(n=>n.props?.slider&&!n.props.target).props.entry.edit('9.5');
  await draw().find(n=>n.props?.className?.includes('set-save')).props.onClick();
  assert.deepEqual(writes.map(p=>[p.actualRpe,p.autoNextLoad]),[[9.5,allow]]);
  const q=sync.prepareQueuedSet('owner',active,writes[0]);
  const {rendered}=setLine().workspace({...controller,queuedSets:[q]},edits.filter(([key])=>key!=='slot:0'));
  const load=rendered[1].find(n=>n.props?.assessment)?.props;
  assert.equal(load.deviceOnly,true);
  assert.equal(load.assessment.recommendation,allow?96.25:null);
  assert.equal(items[0].results[1].weight,105);
 });
}

for(const [variant,draftIndex,pain,allow] of [
 ['later weight',3,false,true],['earlier correction',0,false,false],
 ['next weight',2,false,false],['later pain',3,true,false]
]){
 test('automatic save of set two with '+variant,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const item={...training.defaultPrescription('bench'),occurrenceId:'a',name:'Bench',sets:4,targetRpe:8,
   results:Array.from({length:4},(_,i)=>({weight:100,amount:8,done:i<2,actualRpe:i<2?6:null}))};
  const active={id:'active',status:'active',startedAt:'2026-12-01T10:00:00Z',planMode:'self',before:0,version:3,items:[item],plannedSets:4,completedSets:2};
  const writes=[];
  const controller={auth:'ready',access:{canBuild:false},busy:false,offline:false,queuedSets:[],feed:{active,ownerId:'owner',history:[]},patch:async p=>{writes.push(p);return active;}};
  const {rows}=setLine().workspace(controller,[['a:'+draftIndex,pain]]);
  const render=setLine({effects:true});
  const draw=()=>{const controls=nodes(render({...rows[1].props,onDirty:()=>{}}));render.flush();return controls;};
  draw().find(n=>n.props?.className==='set-edit').props.onClick();
  draw().find(n=>n.props?.slider&&!n.props.target).props.onChange(9);
  draw();
  t.mock.timers.tick(900);
  assert.deepEqual(writes.map(p=>[p.setIndex,p.actualRpe,p.autoNextLoad]),[[1,9,allow]]);
 });
}

for(const [scale,manual] of [['rpe',false],['rir',false],['rir',true]])test('unfinished next target keeps the '+(manual?'manual':'automatic')+' load in '+scale,async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...training.defaultPrescription('bench'),sets:2,reps:8,weight:100,targetRpe:8,effortScale:scale});
 let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const patch=async fields=>session=await f.training.patch(client.userId,{id:session.id,version:session.version,action:'set',exerciseId:'bench',amount:8,...fields});
 await patch({setIndex:0,weight:100,done:true,actualRpe:8,autoNextLoad:true,step:2.5});
 if(manual)await patch({setIndex:1,weight:99,weightSource:'manual',done:false});
 const initial=manual?99:100,writes=[],cached=[];
 t.mock.timers.enable({apis:['setTimeout']});
 const controller={auth:'ready',busy:false,feed:{active:session,history:[]},
  rememberSetDraft:(_item,_index,draft)=>cached.push(draft.weight),
  patch:action=>{writes.push(patch(action));return writes.at(-1);}};
 const render=setLine({effects:true});
 render.options(session)(session.items[0],0).update({step:2.5});
 const draw=()=>{
  const controls=nodes(render({item:session.items[0],index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();
  return controls;
 };
 const target=()=>draw().find(n=>n.props?.slider&&n.props.target).props.entry;
 const weight=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value;
 for(const raw of scale==='rpe'?['9','9,','9,5']:['0','0.','0.5']){
  target().edit(raw);
  assert.equal(weight(),initial,raw);
  assert.equal(cached.at(-1),initial);
  assert.ok(!draw().some(n=>n.props?.assessment?.state==='automatic'));
  t.mock.timers.tick(1500);
  assert.equal(writes.length,0);
 }
 target().blur();
 assert.equal(weight(),manual?99:102.5);
 t.mock.timers.tick(900);
 assert.equal(writes.length,1);
 await writes[0];
 const item=(await f.training.feed(client.userId)).active.items[0],next=item.results[1];
 assert.deepEqual([training.targetRpeForSet(item,1),next.actualRpe,next.done,next.weight,next.weightSource],
  [9.5,null,false,manual?99:102.5,manual?'manual':'automatic']);
});

test('returning to the saved effort target before autosave reverses the draft load',t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const item={...training.defaultPrescription('bench'),sets:2,occurrenceId:'a',targetRpe:8,name:'Bench',results:[
  {done:true,weight:100,amount:8,actualRpe:8},{done:false,weight:100,amount:8,weightSource:'automatic'}]};
 const active={id:'active',status:'active',version:1,items:[item],before:0};
 const controller={auth:'ready',busy:false,feed:{active,history:[]},patch:()=>assert.fail('the saved values are unchanged')};
 const render=setLine({effects:true});
 render.options(active)(item,0).update({step:2.5});
 const draw=()=>{
  const controls=nodes(render({item,index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();
  return controls;
 };
 const target=()=>draw().find(n=>n.props?.slider&&n.props.target).props.entry;
 const weight=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value;
 target().select(9);
 assert.equal(weight(),102.5);
 target().edit('8');
 target().blur();
 assert.equal(weight(),100);
 t.mock.timers.tick(1500);
});

for(const [variant,amount,expected] of [
 ['automatic',8,100],['manual',8,99],['actual',8,105],['changed target',8,102.5],['changed amount',9,100],['planned',8,90],
 ['automatic',12,100],['slider',12,100],['planned',12,90],['manual',12,99],['actual',12,105]
])test('editing reps or target before completion keeps the correct load: '+variant+' at '+amount+' reps',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...training.defaultPrescription('bench'),sets:3,reps:8,weight:90,targetRpe:8});
 let session=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const patch=async fields=>session=await f.training.patch(client.userId,{id:session.id,version:session.version,action:'set',exerciseId:'bench',amount:8,...fields});
 await patch({setIndex:0,weight:100,done:true,actualRpe:8,autoNextLoad:variant!=='planned',step:2.5});
 if(variant==='manual')await patch({setIndex:1,weight:99,weightSource:'manual',done:false});
 const version=session.version,render=setLine();
 render.options(session)(session.items[0],0).update({step:2.5});
 const controller={auth:'ready',busy:false,feed:{active:session,history:[]},patch};
 const draw=()=>nodes(render({item:session.items[0],index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));
 const reps=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('חזרות בסט')).props;
 const effort=target=>draw().find(n=>n.props?.slider&&!!n.props.target===target).props.entry;
 const weight=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value;
 const slider=()=>draw().find(n=>n.props?.labelEn==='Reps set 2 slider').props;
 if(variant==='changed amount'){
  slider().onChange(9);
  effort(true).select(10);
  effort(true).edit('8');effort(true).blur();
 }else{
  if(variant==='changed target')effort(true).select(9);
  slider().onChange(6);
  assert.equal(weight(),variant==='manual'?99:105);
  if(variant==='actual')effort(false).select(7);
  if(variant==='slider')slider().onChange(amount);
  else{reps().onChange({target:{value:String(amount)}});reps().onBlur();}
 }
 const observed=weight();
 await draw().find(n=>n.props?.className?.startsWith('set-save')).props.onClick();
 const item=(await f.training.feed(client.userId)).active.items[0],result=item.results[1];
 assert.deepEqual([result.amount,result.weight,result.actualRpe,training.targetRpeForSet(item,1),result.done,observed],
  [amount,expected,variant==='actual'?7:null,variant==='changed target'?9:8,true,expected]);
 assert.equal(session.version,version+1);
});

async function queuedSecondSet(t,autoNextLoad=true){
 const f=platform(t);await f.connect();
 const owner=client.userId;
 await f.training.savePlan(owner,{...training.defaultPrescription('bench'),sets:3,reps:8,weight:90,targetRpe:8});
 const started=await f.training.start(owner,{requestId:randomUUID(),before:0});
 const active=await f.training.patch(owner,{id:started.id,version:started.version,action:'set',exerciseId:'bench',
  setIndex:0,weight:100,amount:8,actualRpe:8,done:true,autoNextLoad,step:2.5});
 const item=active.items[0],render=setLine(),queue=[],cache=[];
 render.options(active)(item,0).update({step:2.5});
 const controller={auth:'ready',busy:false,feed:{active,ownerId:owner,history:[]},
  rememberSetDraft:(_item,_index,fields,_base,_conflict,incomplete)=>cache.push([fields.weight,incomplete]),
  patch:async action=>{
  queue.push(sync.prepareQueuedSet(owner,active,action));
  return sync.localWorkoutView(active,owner,queue);
 }};
 const draw=()=>nodes(render({item,index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));
 const field=prefix=>draw().find(n=>n.props?.['aria-label']?.startsWith(prefix)).props;
 const weight=()=>field('משקל בסט'),reps=()=>field('חזרות בסט');
 const effort=target=>draw().find(n=>n.props?.slider&&!!n.props.target===target).props.entry;
 const changeReps=value=>draw().find(n=>n.props?.labelEn==='Reps set 2 slider').props.onChange(value);
 const saveOffline=async()=>{
  const observed=weight().value;
  controller.offline=true;
  await draw().find(n=>n.props?.className?.startsWith('set-save')).props.onClick();
  assert.equal(queue.length,1);
  let writes=0,session=active;
  const replay=()=>sync.reconcileWorkoutQueue(owner,session,[],queue,async payload=>{
   writes++;return session=await f.training.patch(owner,payload);
  },async()=>true);
  await replay();await replay();
  const stored=(await f.training.feed(owner)).active,second=stored.items[0].results[1];
  assert.deepEqual([writes,stored.version,second.done],[1,active.version+1,true]);
  return {observed,second,target:training.targetRpeForSet(stored.items[0],1)};
 };
 const pain=value=>draw().find(n=>n.props?.label?.startsWith('כאב במהלך סט')).props.onChange(String(value));
 const confirmLoad=()=>draw().find(n=>n.props?.['data-confirm-performed-load'])?.props;
 const submit=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 return {weight,reps,effort,changeReps,controller,saveOffline,cache,pain,confirmLoad,submit,queue};
}

for(const variant of ['reps','target','blur','manual','recorded','unchanged'])test('disconnect after slider edit, then replay once: '+variant,async t=>{
 const {weight,reps,effort,changeReps,controller,saveOffline}=await queuedSecondSet(t);
 changeReps(6);
 assert.equal(weight().value,105);
 if(variant==='manual'){weight().onChange({target:{value:'99'}});weight().onBlur();}
 if(variant==='recorded')effort(false).select(7);
 if(variant==='blur')reps().onChange({target:{value:'12'}});
 controller.offline=true;
 if(variant==='target')effort(true).select(7);
 else if(variant!=='unchanged'){
  if(variant!=='blur')reps().onChange({target:{value:'12'}});
  reps().onBlur();
 }
 const {observed,second,target}=await saveOffline();
 const expected=variant==='manual'?99:variant==='recorded'||variant==='unchanged'?105:100;
 assert.deepEqual([second.amount,second.weight,observed,target],
  [variant==='target'||variant==='unchanged'?6:12,expected,expected,variant==='target'?7:8]);
});

for(const [mode,reps,expected] of [
 ['revert',8,100],['slider',8,100],['target',6,100],['planned',8,90],
 ['unsupported',12,100],['manual',8,99],['unchanged',6,105],['online',10,97.5],['original',10,97.5],
])test('clearing actual effort after a rep or target change: '+mode,async t=>{
 const {weight,effort,changeReps,controller,saveOffline}=await queuedSecondSet(t,mode!=='planned');
 if(mode!=='original')changeReps(6);
 const held=mode==='manual'?99:mode==='original'?100:105;
 if(mode==='manual'){weight().onChange({target:{value:'99'}});weight().onBlur();}
 assert.equal(weight().value,held);
 effort(false).select(7);
 controller.offline=mode!=='online'&&mode!=='original';
 if(mode==='target')effort(true).select(6);
 else if(reps!==6)changeReps(reps);
 assert.equal(weight().value,held);
 if(mode==='slider')effort(false).select(null);
 else{effort(false).edit('');effort(false).blur();}
 const {observed,second,target}=await saveOffline();
 assert.deepEqual([observed,second.weight,second.amount,second.actualRpe,second.weightSource,target],
  [expected,expected,reps,null,mode==='manual'?'manual':mode==='planned'?undefined:'automatic',mode==='target'?6:8]);
});

test('replacing actual effort by keyboard keeps the held load through a temporary blank',async t=>{
 const {weight,effort,changeReps,saveOffline}=await queuedSecondSet(t);
 changeReps(6);
 effort(false).select(7);
 changeReps(10);
 effort(false).edit('');
 assert.equal(weight().value,105);
 effort(false).edit('9');
 effort(false).blur();
 const {observed,second}=await saveOffline();
 assert.deepEqual([observed,second.weight,second.actualRpe],[105,105,9]);
});

test('completion before actual effort blur retires the interrupted device draft',async t=>{
 const {effort,changeReps,saveOffline,cache}=await queuedSecondSet(t);
 changeReps(6);
 effort(false).select(7);
 changeReps(8);
 effort(false).edit('');
 assert.deepEqual(cache.at(-1),[105,'actual']);
 const {second}=await saveOffline();
 assert.deepEqual([second.weight,second.actualRpe],[100,null]);
 assert.deepEqual(cache.at(-1),[100,undefined]);
});

for(const scale of ['rpe','rir'])for(const reported of [null,7.5])test('recover interrupted '+scale+' fields individually, prior actual '+reported,async()=>{
 const base={done:false,weight:100,amount:8,targetRpe:8,actualRpe:reported};
 const item={...training.defaultPrescription('bench'),effortScale:scale,name:'Bench',sets:1,occurrenceId:'a',targetRpe:8,results:[base]};
 const ctx={ownerId:'owner',sessionId:'s',exerciseId:item.exerciseId,occurrenceId:'a',setIndex:0};
 const recovered=drafts.makeWorkoutDraft(ctx,base,{...base,weight:99,weightSource:'manual',amount:9},undefined,false,'both');
 const cached=[],writes=[],controller={auth:'ready',busy:false,offline:true,feed:{ownerId:'owner',active:{id:'s',items:[item],before:0},history:[]},
  recoverSetDraft:()=>recovered,rememberSetDraft:(_item,_index,fields,_base,_conflict,incomplete)=>cached.push({fields,incomplete}),
  patch:async value=>{writes.push(value);}};
 const render=setLine({effects:true});
 const draw=()=>{const controls=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
 const restore=field=>draw().find(n=>n.props?.['data-restore-effort']===field)?.props;
 const submit=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 draw();await Promise.resolve();
 assert.equal(submit().disabled,true);
 controller.busy=true;
 assert.equal(restore('actual').disabled,true);
 controller.busy=false;
 const actual=restore('actual');
 assert.match(actual.children,new RegExp(reported===null?'בלי '+scale:scale+' בפועל '+effort.effortValue(reported,scale),'i'));
 actual.onClick();
 assert.equal(cached.at(-1).incomplete,'target');
 assert.equal(restore('actual'),undefined);
 assert.equal(submit().disabled,true);
 restore('target').onClick();
 assert.equal(cached.at(-1).incomplete,undefined);
 assert.equal(submit().disabled,false);
 assert.equal(writes.length,0);
 await submit().onClick();
 assert.equal(writes.length,1);
 const {targetRpe,actualRpe,weight,weightSource,amount,done}=writes[0];
 assert.deepEqual([targetRpe,actualRpe,weight,weightSource,amount,done],[8,reported,99,'manual',9,true]);
});

for(const mode of ['confirm','planned','edit','manual','actual','zero','unchanged','cleared effort'])test('pain during next-set preview, replay once: '+mode,async t=>{
 const {weight,effort,changeReps,controller,saveOffline,pain,confirmLoad,submit,queue}=await queuedSecondSet(t,mode!=='planned');
 if(mode!=='unchanged')changeReps(6);
 const manual=()=>{weight().onChange({target:{value:'99'}});weight().onBlur();};
 if(mode==='manual')manual();
 if(mode==='actual'||mode==='cleared effort')effort(false).select(7);
 controller.offline=true;
 pain(mode==='zero'?0:4);
 if(mode==='cleared effort')effort(false).select(null);
 if(['confirm','planned','edit','cleared effort'].includes(mode)){
  assert.equal(weight().value,105);
  assert.equal(submit().disabled,true);
  await submit().onClick();
  assert.equal(queue.length,0);
  controller.busy=true;
  assert.equal(confirmLoad().disabled,true);
  controller.busy=false;
  if(mode==='edit')manual();
  else confirmLoad().onClick();
 }
 assert.equal(confirmLoad(),undefined);
 assert.equal(submit().disabled,false);
 const {observed,second}=await saveOffline();
 const expected=mode==='manual'||mode==='edit'?99:mode==='unchanged'?100:105;
 assert.deepEqual([second.weight,observed,second.weightSource,second.painDuring,second.actualRpe],
  [expected,expected,['zero','actual','unchanged'].includes(mode)?'automatic':'manual',mode==='zero'?0:4,mode==='actual'?7:null]);
});

for(const mode of ['pending','queued','saved','other exercise','warmup','manual','actual','withdrawn','zero']){
 test('cross-set pain while an automatic load is provisional: '+mode,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const item={...training.defaultPrescription('bench'),occurrenceId:'a',name:'Bench',sets:2,targetRpe:8,
   results:[{weight:100,amount:8,done:true,actualRpe:6},{weight:105,amount:8,done:false,weightSource:'automatic',actualRpe:null}]};
  const active={id:'active',status:'active',startedAt:'2026-12-01T10:00:00Z',planMode:'self',before:0,version:2,items:[item],plannedSets:2,completedSets:1};
  const writes=[],controller={auth:'ready',busy:false,offline:false,queuedSets:[],feed:{active,ownerId:'owner',history:[]},
   patch:async value=>{writes.push(value);return null;}};
  const render=setLine({effects:true});
  let hasDraftPain=false;
  const draw=()=>{
   const current=sync.localWorkoutView(active,'owner',controller.queuedSets);
   const controls=nodes(render({active:current,item:current.items[0],index:1,controller,hasDraftPain,hasOtherDraft:hasDraftPain,onDirty:()=>{}}));
   render.flush();return controls;
  };
  const submit=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
  const confirm=()=>draw().find(n=>n.props?.['data-confirm-performed-load'])?.props;
  draw().find(n=>n.props?.labelEn==='Reps set 2 slider').props.onChange(10);
  if(mode==='manual'){
   const field=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props;
   field().onChange({target:{value:'99'}});field().onBlur();
  }
  if(mode==='actual')draw().find(n=>n.props?.slider&&!n.props.target).props.onChange(7);
  draw();
  if(mode==='pending'||mode==='withdrawn')hasDraftPain=true;
  else if(mode==='queued')controller.queuedSets=[sync.prepareQueuedSet('owner',active,
    {action:'set',exerciseId:'bench',occurrenceId:'a',setIndex:0,...item.results[0],targetRpe:8,painDuring:4})];
  else if(mode==='other exercise')active.items.push({...item,occurrenceId:'b',results:[{...item.results[0],painDuring:4},item.results[1]]});
  else if(mode==='warmup')item.warmupResults=[{done:true,painDuring:4}];
  else item.results[0].painDuring=mode==='zero'?0:4;
  if(['manual','actual','zero'].includes(mode)){
   assert.equal(confirm(),undefined);
   assert.equal(submit().disabled,false);
   await submit().onClick();
   assert.deepEqual(writes.map(w=>w.weight),[mode==='manual'?99:100]);return;
  }
  assert.equal(submit().disabled,true);
  t.mock.timers.tick(1000);
  await submit().onClick();
  assert.equal(writes.length,0);
  if(mode==='withdrawn')hasDraftPain=false;
  else confirm().onClick();
  assert.equal(submit().disabled,false);
  await submit().onClick();
  assert.deepEqual(writes.map(w=>[w.weight,w.weightSource,w.painDuring??null]),[[100,mode==='withdrawn'?'automatic':'manual',null]]);
 });
}

for(const mode of ['reps','target','manual','prefix'])test('interrupted local automatic set needs a load check: '+mode,async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const base={weight:105,amount:8,weightSource:'automatic',actualRpe:null,done:false,targetRpe:8};
 const item={...training.defaultPrescription('bench'),occurrenceId:'a',sets:2,name:'Bench',targetRpe:8,
  results:[{weight:100,amount:8,actualRpe:6,done:true},base]};
 const target=mode==='target',manual=mode==='manual',prefix=mode==='prefix';
 if(prefix)base.weight=97.5;
 const ctx={ownerId:'owner',sessionId:'s',exerciseId:item.exerciseId,occurrenceId:'a',setIndex:1};
 const recovered=drafts.makeWorkoutDraft(ctx,base,{...base,amount:target?8:prefix?1:10,targetRpe:target?6:8},
  undefined,false,undefined,{reviewAmount:!target,reviewTarget:target});
 const writes=[],controller={auth:'ready',busy:false,feed:{ownerId:'owner',active:{id:'s',items:[item],before:0},history:[]},
  recoverSetDraft:()=>recovered,patch:async value=>{writes.push(value);return null;}};
 const render=setLine({effects:true});
 const draw=()=>{const controls=nodes(render({item,index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
 const submit=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 draw();await Promise.resolve();
 assert.equal(submit().disabled,true);
 await submit().onClick();
 assert.ok(!draw().some(n=>n.props?.assessment?.recommendation));
 draw().find(n=>n.props?.['data-check-load-inputs']).props.onClick();
 assert.equal(submit().disabled,true);
 t.mock.timers.tick(1500);
 assert.equal(writes.length,0);
 const status=draw().find(n=>n.props?.assessment).props;
 assert.equal(status.assessment.recommendation,prefix?105:100);
 if(manual)draw().find(n=>n.props?.['data-confirm-performed-load']).props.onClick();
 else status.onRefresh();
 assert.equal(submit().disabled,false);
 await submit().onClick();
 assert.deepEqual(writes.map(w=>[w.weight,w.weightSource,w.amount,w.targetRpe,w.done]),
  [[manual||prefix?105:100,manual?'manual':'automatic',target?8:prefix?1:10,target?6:8,true]]);
});

for(const scenario of ['refresh','keep','manual','reported','unchanged','cleared','conflict','keyboard-reps','keyboard-target','rir',
 'offline conflict','offline keep','offline refresh','offline unchanged','offline manual','offline reported','offline cleared','offline rir',
 'alternate conflict','alternate keep','alternate refresh','alternate manual','alternate reported','alternate unchanged','alternate cleared','alternate rir']){
 const offline=scenario.startsWith('offline '),alternate=scenario.startsWith('alternate '),mode=scenario.split(' ').at(-1);
 test('recovered preview after an effort correction: '+scenario,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const base={weight:105,amount:8,weightSource:'automatic',actualRpe:null,done:false,targetRpe:8};
  const item={...training.defaultPrescription('bench'),occurrenceId:'a',sets:2,name:'Bench',targetRpe:8,effortScale:mode==='rir'?'rir':'rpe',
   results:[{weight:100,amount:8,actualRpe:mode==='unchanged'?6:mode==='cleared'?null:10,done:true},base]};
  // Two occurrences of the same exercise. The guide points at the other one.
  const items=alternate?[{...item,occurrenceId:'b',results:[{...base,weight:55},{...base,weight:55}]},item]:[item];
  const ctx={ownerId:'owner',sessionId:'s',exerciseId:item.exerciseId,occurrenceId:'a',setIndex:1};
  const typedReps=mode==='keyboard-reps',typedTarget=mode==='keyboard-target';
  const conflict=mode==='conflict'||typedReps||typedTarget;
  const recovered=drafts.makeWorkoutDraft(ctx,conflict?{...base,weight:110}:base,
   {...base,amount:10,weight:mode==='manual'?99:typedReps?110:100,weightSource:mode==='manual'?'manual':'automatic',
    targetRpe:typedTarget?7:8,actualRpe:mode==='reported'?7:null},undefined,false,undefined,
   {reviewAmount:typedReps,reviewTarget:typedTarget});
  const writes=[],controller={auth:'ready',busy:false,feed:{ownerId:'owner',active:{id:'s',items,before:0},history:[]},
   recoverSetDraft:()=>recovered,patch:async value=>{writes.push(value);return null;}};
  const render=setLine({effects:true});
  const draw=()=>{const controls=nodes(render({item,index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  const submit=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
  const confirm=()=>draw().find(n=>n.props?.['data-confirm-performed-load'])?.props;
  const status=()=>draw().find(n=>n.props?.assessment).props;
  draw();await Promise.resolve();
  if(offline){
   draw();
   controller.offline=true;
  }
  if(['manual','reported','unchanged'].includes(mode)){
   if(alternate)assert.equal(draw().some(n=>n.props?.assessment),false);
   assert.equal(confirm(),undefined);
   assert.equal(submit().disabled,false);
   await submit().onClick();
   assert.deepEqual(writes.map(w=>[w.weight,w.actualRpe]),[[mode==='manual'?99:100,mode==='reported'?7:null]]);
   return;
  }
  assert.equal(submit().disabled,true);
  t.mock.timers.tick(1300);
  await submit().onClick();
  assert.equal(writes.length,0);
  const keep=mode==='keep'||mode==='cleared';
  if(offline){
   assert.ok(confirm());
   assert.equal(status().assessment.recommendation,null);
   if(!keep)controller.offline=false;
  }
  if(!controller.offline)assert.equal(status().assessment.recommendation,mode==='cleared'?null:95);
  if(keep)confirm().onClick();
  else{
   assert.equal(status().disabled,false);
   status().onRefresh();
  }
  if(conflict){
   // Choosing a current estimate edits the local draft only. The conflict
   // still requires an explicit save even after the debounce expires.
   draw();
   t.mock.timers.tick(1500);
   assert.equal(writes.length,0);
  }
  assert.equal(submit().disabled,false);
  await submit().onClick();
  assert.deepEqual(writes.map(w=>[w.weight,w.weightSource,w.amount,w.actualRpe,w.targetRpe]),
   [[keep?100:95,keep?'manual':'automatic',10,null,typedTarget?7:8]]);
 });
}

for(const restored of [false,true])for(const mode of ['manual','same number','local override','reported']){
 test('saved manual weight after RPE correction with '+(restored?'restored':'live')+' rep preview: '+mode,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=platform(t);await f.connect();
  const owner=client.userId;
  await f.training.savePlan(owner,{...training.defaultPrescription('bench'),sets:2,reps:8,weight:100,targetRpe:8});
  let active=await f.training.start(owner,{requestId:randomUUID(),before:0});
  const patch=async fields=>active=await f.training.patch(owner,{id:active.id,version:active.version,action:'set',exerciseId:'bench',amount:8,...fields});
  const first={setIndex:0,weight:100,done:true,autoNextLoad:true,step:2.5};
  await patch({...first,actualRpe:8});
  const item=active.items[0],base={...item.results[1],targetRpe:8};
  const ctx={ownerId:owner,sessionId:active.id,exerciseId:'bench',occurrenceId:training.exerciseOccurrenceKey(item),setIndex:1};
  const writes=[];
  const controller={auth:'ready',busy:false,feed:{active,ownerId:owner,history:[]},
   patch:async value=>{writes.push(value);return patch(value);}};
  const render=setLine({effects:true});
  render.options(active)(item,0).update({step:2.5});
  const draw=()=>{controller.feed.active=active;const controls=nodes(render({item:active.items[0],index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  const weight=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props;
  const local=mode==='local override',reported=mode==='reported';
  if(!restored){
   draw().find(n=>n.props?.labelEn==='Reps set 2 slider').props.onChange(6);
   assert.equal(weight().value,105);
   if(local){weight().onChange({target:{value:'99'}});weight().onBlur();}
   if(reported)draw().find(n=>n.props?.slider&&!n.props.target).props.entry.select(7);
  }
  // Another device deliberately chooses a weight, then corrects the first set.
  const manual=mode==='same number'?105:96.375;
  await patch({setIndex:1,done:false,weight:manual,weightSource:'manual'});
  await patch({...first,actualRpe:10});
  assert.equal(active.items[0].results[1].weight,manual);
  if(restored){
   const cached=drafts.makeWorkoutDraft(ctx,base,{...base,amount:6,weight:local?99:105,
    weightSource:local?'manual':'automatic',actualRpe:reported?7:null});
   controller.recoverSetDraft=()=>cached;
  }
  draw();await Promise.resolve();
  const expected=local?99:reported?105:manual;
  assert.equal(weight().value,expected);
  const submit=draw().find(n=>n.props?.className?.startsWith('set-save')).props;
  assert.equal(submit.disabled,false);
  await submit.onClick();
  assert.equal(writes.length,1);
  if(!reported)assert.equal(writes[0].weightSource,'manual');
  const second=(await f.training.feed(owner)).active.items[0].results[1];
  assert.deepEqual([second.weight,second.amount,second.actualRpe,second.done],[expected,6,reported?7:null,true]);
 });
}

for(const mode of ['preview','local weight','local effort','local pain']){
 test('recovered rep edit after completion elsewhere: '+mode,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const base={weight:105,amount:8,weightSource:'automatic',actualRpe:null,done:false,targetRpe:8};
  const saved={...base,weight:96.375,weightSource:'manual',targetRpe:9,actualRpe:9.5,painDuring:3,done:true};
  const item={...training.defaultPrescription('bench'),occurrenceId:'a',sets:2,name:'Bench',targetRpe:9,
   results:[{weight:100,amount:8,actualRpe:6,done:true},saved]};
  const ctx={ownerId:'owner',sessionId:'s',exerciseId:'bench',occurrenceId:'a',setIndex:1};
  const cached=drafts.makeWorkoutDraft(ctx,base,{...base,amount:10,
   weight:mode==='local weight'?99:100,weightSource:mode==='local weight'?'manual':'automatic',
   actualRpe:mode==='local effort'?7:null,painDuring:mode==='local pain'?0:null});
  const writes=[],controller={auth:'ready',busy:false,feed:{ownerId:'owner',active:{id:'s',items:[item],before:0},history:[]},
   recoverSetDraft:()=>cached,patch:async value=>{writes.push(value);return null;}};
  const render=setLine({effects:true});
  const draw=()=>{const controls=nodes(render({item,index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  draw();await Promise.resolve();
  const controls=draw();
  t.mock.timers.tick(1300);
  assert.equal(writes.length,0);
  const submit=controls.find(n=>n.props?.className?.startsWith('set-save')).props;
  assert.equal(submit.disabled,false);
  await submit.onClick();
  assert.deepEqual(writes.map(w=>[w.done,w.amount,w.weight,w.weightSource,w.targetRpe,w.actualRpe,w.painDuring]),
   [[true,10,mode==='local weight'?99:mode==='local effort'?100:96.375,mode==='local effort'?'automatic':'manual',
    9,mode==='local effort'?7:9.5,mode==='local pain'?0:3]]);
 });
}

for(const [weight,weightSource] of [[96.375,'manual'],[100,'manual'],[97.5,'automatic']]){
 test('mounted preview cannot autosave over matching completed reps on reconnect: '+weight+' '+weightSource,t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const base={done:false,amount:8,weight:105,weightSource:'automatic',actualRpe:null};
  const item={...training.defaultPrescription('bench'),occurrenceId:'a',sets:2,name:'Bench',targetRpe:8,
   results:[{weight:100,amount:8,actualRpe:6,done:true},base]};
  const active={id:'s',items:[item],before:0};
  const writes=[],controller={auth:'ready',busy:false,feed:{ownerId:'owner',active,history:[]},
   patch:async value=>{writes.push(value);return null;}};
  const render=setLine({effects:true});
  render.options(active)(item,0).update({step:2.5});
  const draw=()=>{const controls=nodes(render({item,index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  const shown=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.value;
  draw().find(n=>n.props?.labelEn==='Reps set 2 slider').props.onChange(10);
  controller.offline=true;
  assert.equal(shown(),100);
  // Matching reps retire the durable draft. No recovery effect will run.
  item.results[1]={done:true,amount:10,weight,weightSource,actualRpe:9.5,painDuring:3};
  controller.offline=false;
  draw();
  t.mock.timers.tick(1300);
  assert.deepEqual(writes,[]);
  assert.equal(shown(),weight);
  assert.equal(draw().find(n=>n.props?.className==='set-edit').props.disabled,false);
 });
}

for(const [field,prefix,confirmed] of [['weight','1','102.5'],['amount','1','10'],['targetRpe','6','6.5']]){
 test('reconnect blur cannot commit a partial '+field+' or adjust another set',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const target=field==='targetRpe';
  const item={...training.defaultPrescription('bench'),occurrenceId:'a',sets:2,name:'Bench',targetRpe:8,
   results:[{done:!target,weight:100,amount:8,actualRpe:target?null:6},{done:false,weight:105,amount:8,actualRpe:null}]};
  const active={id:'s',items:[item],before:0};
  const writes=[],controller={auth:'ready',offline:true,busy:false,feed:{ownerId:'owner',active,history:[]},
   patch:async p=>{writes.push(p);return active;}};
  const render=setLine({effects:true});
  const draw=()=>{const controls=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  if(!target)draw().find(n=>n.props?.className==='set-edit').props.onClick();
  const input=()=>target?draw().find(n=>n.props?.slider&&n.props.target).props.entry:
   draw().find(n=>n.props?.['aria-label']?.startsWith(field==='weight'?'משקל בסט':'חזרות בסט')).props;
  const type=value=>target?input().edit(value):input().onChange({target:{value}});
  const blur=()=>target?input().blur():input().onBlur();
  type(prefix);
  controller.busy=true;
  blur();
  controller.busy=false;controller.offline=false;
  draw();t.mock.timers.tick(1500);
  assert.deepEqual(writes,[]);
  type(confirmed);blur();
  draw();t.mock.timers.tick(1500);
  assert.deepEqual(writes.map(p=>[p[field],p.done]),[[Number(confirmed),!target]]);
 });
}

for(const field of ['weight','amount','actualRpe']){
 test('a partial '+field+' correction cannot produce strength or next-load estimates',()=>{
  const item={...training.defaultPrescription('bench'),occurrenceId:'a',sets:2,name:'Bench',targetRpe:8,
   results:[{done:true,weight:100,amount:8,actualRpe:6},{done:false,weight:105,amount:8,actualRpe:null,weightSource:'automatic'}]};
  const active={id:'s',items:[item],before:0};
  const controller={auth:'ready',feed:{ownerId:'owner',active,history:[]}};
  const render=setLine(),draw=()=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
  draw().find(n=>n.props?.className==='set-edit').props.onClick();
  const actual=field==='actualRpe';
  const input=()=>actual?draw().find(n=>n.props?.slider&&!n.props.target).props.entry:
   draw().find(n=>n.props?.['aria-label']?.startsWith(field==='weight'?'משקל בסט':'חזרות בסט')).props;
  const type=value=>actual?input().edit(value):input().onChange({target:{value}});
  const metrics=()=>label(draw().find(n=>n.props?.className==='smart-set-metrics'));
  type(actual?'9':'1');
  assert.match(metrics(),/e1RM: —/);
  assert.ok(!draw().some(n=>n.props?.suggestion?.weight!=null));
  assert.ok(!draw().some(n=>n.type==='button'&&label(n).includes('החלת משקל')));
  active.before=3;
  assert.match(metrics(),/כאב/);
  active.before=0;
  type(actual?'9.5':field==='weight'?'102.5':'10');
  if(actual)input().blur();else input().onBlur();
  assert.match(metrics(),/kg/);
  const load=draw().find(n=>n.props?.suggestion)?.props.suggestion.weight;
  assert.equal(load,actual?96.25:field==='weight'?107.625:105);
  assert.equal(item.results[1].weight,105);
 });
}

test('only repetition sets with external total load offer or request automatic adjustment',async()=>{
 for(const [patch,eligible] of [
  [{unit:'seconds',reps:30},false],[{unit:'minutes',reps:2},false],
  [{load:{basis:'per-side',sourceUnit:'kg',sourceValue:10}},false],
  [{exerciseId:'assisted-pull-up'},false],[{},true]
 ]){
  const item={...training.defaultPrescription('goblet'),name:'Synthetic set',sets:2,reps:8,weight:10,targetRpe:8,...patch};
  item.results=[{done:false,weight:10,amount:item.reps,actualRpe:6},{done:false,weight:12.5,weightSource:'manual',amount:item.reps,actualRpe:null}];
  const writes=[],controller={auth:'ready',busy:false,feed:{active:{id:'load-controls',items:[item],before:0},history:[]},patch:async action=>{writes.push(action);return true;}};
  const tree=setLine()({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}});
  const controls=nodes(tree);
  assert.equal(controls.some(n=>n.props?.label?.startsWith('מדרגת משקל')),eligible);
  assert.equal(label(tree).includes('עדכון אוטומטי של משקל הסט הבא'),eligible);
  assert.equal(label(tree).includes('e1RM'),eligible);
  assert.ok(controls.some(n=>n.props?.['aria-label']?.startsWith('משקל בסט')));
  const save=controls.find(n=>n.props?.className?.startsWith('set-save'));
  assert.equal(save.props.disabled,false);
  await save.props.onClick();
  assert.equal(writes.length,1);
  assert.equal(writes[0].autoNextLoad,eligible);
  assert.equal(writes[0].amount,item.reps);
  assert.equal(writes[0].targetRpe,8);
  assert.equal(writes[0].actualRpe,6);
 }
});

for(const scale of ['rpe','rir'])test('two refreshes cannot confirm unfinished '+scale+' or lose a manual load and pain',async()=>{
 const base={done:false,weight:105,weightSource:'automatic',amount:10,targetRpe:8,actualRpe:null,painDuring:0};
 const item={...training.defaultPrescription('bench'),effortScale:scale,name:'Bench',sets:1,occurrenceId:'a',targetRpe:8,results:[base]};
 const ctx={ownerId:'owner',sessionId:'s',exerciseId:item.exerciseId,occurrenceId:'a',setIndex:0};
 const local={...base,weight:101.25,weightSource:'manual',amount:8,painDuring:4};
 const recovered=drafts.makeWorkoutDraft(ctx,base,local,undefined,false,'both');
 const writes=[],controller={auth:'ready',busy:false,offline:true,feed:{ownerId:'owner',active:{id:'s',items:[item],before:0},history:[]},
  recoverSetDraft:()=>recovered,patch:async value=>{writes.push(value);return null;}};
 const render=setLine({effects:true});
 const draw=()=>{const controls=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
 const restore=field=>draw().find(n=>n.props?.['data-restore-effort']===field)?.props;
 const submit=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 draw();await Promise.resolve();
 assert.equal(submit().disabled,true);
 // The server first matches two edits, then changes both scores and the load.
 item.results[0]={...local,amount:10};
 controller.offline=false;
 draw();await Promise.resolve();
 item.targetRpe=7;
 item.results[0]={...base,weight:95,amount:7,actualRpe:9,targetRpe:7};
 draw();await Promise.resolve();
 assert.equal(submit().disabled,true);
 assert.match(restore('target').children,new RegExp(scale+' '+effort.effortValue(7,scale),'i'));
 restore('target').onClick();
 assert.equal(submit().disabled,true);
 assert.match(restore('actual').children,new RegExp(scale+' בפועל '+effort.effortValue(9,scale),'i'));
 restore('actual').onClick();
 assert.equal(submit().disabled,false);
 assert.deepEqual(writes,[]);
 await submit().onClick();
 assert.equal(writes.length,1);
 const {targetRpe,actualRpe,weight,weightSource,amount,painDuring,done}=writes[0];
 assert.deepEqual([targetRpe,actualRpe,weight,weightSource,amount,painDuring,done],[7,9,101.25,'manual',8,4,true]);
});

for(const scale of ['rpe','rir'])for(const manual of [false,true])test('live '+scale+' decimal cannot replace a refreshed report, local weight '+manual,async()=>{
 const base={done:false,weight:105,weightSource:'automatic',amount:8,actualRpe:null};
 const item={...training.defaultPrescription('bench'),effortScale:scale,name:'Bench',sets:1,occurrenceId:'a',targetRpe:8,results:[base]};
 const writes=[],controller={auth:'ready',busy:false,offline:true,feed:{ownerId:'owner',active:{id:'s',items:[item],before:0},history:[]},
  patch:async value=>{writes.push(value);return null;}};
 const render=setLine(),draw=()=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
 const field=target=>draw().find(n=>n.props?.slider&&!!n.props.target===target).props;
 const submit=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
 if(manual)draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props.onChange({target:{value:'101.25'}});
 const prefix=scale==='rpe'?'6.':'4,';
 for(const target of [true,false]){
  field(target).entry.edit(prefix[0]);
  field(target).entry.edit(prefix);
  assert.equal(field(target).entry.value,prefix);
  assert.equal(submit().disabled,true);
 }
 item.results[0]={...base,weight:95,weightSource:'manual',amount:7,actualRpe:9,done:true};
 controller.offline=false;
 assert.equal(field(false).entry.value,'');
 assert.equal(field(true).disabled,true);
 assert.equal(submit().disabled,true);
 // The unchanged target is now locked. It must still be possible to restore it.
 draw().find(n=>n.props?.['data-restore-effort']==='target').props.onClick();
 assert.equal(submit().disabled,true);
 field(false).entry.edit(scale==='rpe'?'6.5':'3,5');
 assert.equal(submit().disabled,false);
 assert.deepEqual(writes,[]);
 await submit().onClick();
 assert.equal(writes.length,1);
 const {targetRpe,actualRpe,weight,weightSource,amount,done}=writes[0];
 assert.deepEqual([targetRpe,actualRpe,weight,weightSource,amount,done],[8,6.5,manual?101.25:95,'manual',7,true]);
});

for(const [scale,language,manual] of [['rpe','he',false],['rir','en',true]]){
 test('competing '+scale+' corrections at identical weight and reps require one manual save, '+language,async t=>{
  const f=platform(t);await f.connect();
  const owner=client.userId;
  await f.training.savePlan(owner,{...training.defaultPrescription('bench'),sets:2,reps:8,weight:100,targetRpe:8,effortScale:scale});
  let active=await f.training.start(owner,{requestId:randomUUID(),before:0});
  const patch=async fields=>active=await f.training.patch(owner,{id:active.id,version:active.version,action:'set',exerciseId:'bench',amount:8,...fields});
  const first={setIndex:0,weight:100,done:true,autoNextLoad:true,step:0};
  await patch({...first,actualRpe:8});
  if(manual)await patch({setIndex:1,weight:96.375,weightSource:'manual',done:false});
  t.mock.timers.enable({apis:['setTimeout']});
  const writes=[],controller={auth:'ready',busy:false,offline:true,feed:{ownerId:owner,active,history:[]},
   patch:async p=>{writes.push(p);return patch(p);}};
  const render=setLine({effects:true,language});
  const draw=()=>{
   controller.feed.active=active;
   const controls=nodes(render({item:active.items[0],index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
   render.flush();return controls;
  };
  draw().find(n=>n.props?.className==='set-edit').props.onClick();
  const actual=()=>draw().find(n=>n.props?.slider&&!n.props.target).props.entry;
  actual().select(6);
  assert.equal(actual().value,scale==='rir'?'4':'6');
  // Refresh before the local draft cache is available. The remote correction
  // is the only change to this set, so weight and rep checks alone miss it.
  await patch({...first,actualRpe:9});
  const version=active.version;
  controller.offline=false;
  draw();
  const notice=label(draw().find(n=>n.props?.className==='unsaved-note'));
  assert.match(notice,language==='he'?/הסט השתנה בשרת.*RPE 9/:/set changed on the server.*RIR 1/);
  assert.equal(actual().value,scale==='rir'?'4':'6');
  t.mock.timers.tick(1500);
  assert.equal(writes.length,0);
  assert.equal(active.items[0].results[1].weight,manual?96.375:97.5);
  await draw().find(n=>n.props?.className?.startsWith('set-save')).props.onClick();
  assert.equal(writes.length,1);
  const saved=(await f.training.feed(owner)).active;
  assert.equal(saved.version,version+1);
  const [source,next]=saved.items[0].results;
  assert.deepEqual([source.actualRpe,source.weight,source.amount,saved.items[0].targetRpe],[6,100,8,8]);
  assert.deepEqual([next.weight,next.weightSource],[manual?96.375:105,manual?'manual':'automatic']);
 });
}

for(const [local,remote] of [[null,9],[6,null],[6,9],[6,6]]){
 test('open set refresh with local effort '+local+' and saved effort '+remote+' does not overwrite the report',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const base={done:false,weight:100,amount:8,actualRpe:8};
  const item={...training.defaultPrescription('bench'),sets:1,targetRpe:8,name:'Bench',results:[base]};
  const writes=[],controller={auth:'ready',busy:false,feed:{ownerId:'owner',active:{id:'s',items:[item],before:0},history:[]},
   patch:async p=>{writes.push(p);return null;}};
  const render=setLine({effects:true});
  const draw=()=>{const controls=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  const actual=()=>draw().find(n=>n.props?.slider&&!n.props.target).props.entry;
  actual().select(local);
  draw();
  item.results[0]={...base,actualRpe:remote};
  draw();
  assert.equal(actual().value,String(local??''));
  assert.equal(draw().some(n=>n.props?.className==='unsaved-note'),local!==remote);
  t.mock.timers.tick(1500);
  assert.deepEqual(writes,[]);
 });
}

for(const [done,language] of [[false,'he'],[true,'en']]){
 test('different manual weights survive reconnect until explicit confirmation, '+language,async t=>{
  const f=platform(t);await f.connect();
  const owner=client.userId;
  await f.training.savePlan(owner,{...training.defaultPrescription('bench'),sets:2,reps:8,weight:100,targetRpe:8});
  let active=await f.training.start(owner,{requestId:randomUUID(),before:0});
  const patch=async fields=>active=await f.training.patch(owner,{id:active.id,version:active.version,action:'set',exerciseId:'bench',amount:8,...fields});
  const first={setIndex:0,weightSource:'manual',done,actualRpe:done?8:null};
  await patch({...first,weight:100});
  await patch({setIndex:1,weight:92.5,weightSource:'manual',done:false});
  t.mock.timers.enable({apis:['setTimeout']});
  const writes=[],controller={auth:'ready',busy:false,offline:true,feed:{ownerId:owner,active,history:[]},
   patch:async p=>{writes.push(p);return patch(p);}};
  const render=setLine({effects:true,language});
  const draw=()=>{
   controller.feed.active=active;
   const controls=nodes(render({item:active.items[0],index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
   render.flush();return controls;
  };
  if(done)draw().find(n=>n.props?.className==='set-edit').props.onClick();
  const weight=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props;
  weight().onChange({target:{value:'101.25'}});
  weight().onBlur();
  await patch({...first,weight:96.375});
  controller.offline=false;
  draw();
  const notice=()=>label(draw().find(n=>n.props?.className==='unsaved-note'));
  assert.match(notice(),language==='he'?/הסט השתנה בשרת.*96\.375 kg × 8 חזרות/:/set changed on the server.*96\.375 kg × 8 reps/);
  assert.equal(weight().value,101.25);
  t.mock.timers.tick(1500);
  assert.equal(writes.length,0);
  // A second refresh may add a new effort. Accept it without giving
  // the local weight edit ownership of the old effort.
  await patch({...first,weight:96.375,actualRpe:9});
  const version=active.version;
  draw();
  assert.match(notice(),/RPE 9/);
  assert.equal(weight().value,101.25);
  t.mock.timers.tick(1500);
  assert.equal(writes.length,0);
  assert.equal((await f.training.feed(owner)).active.items[0].results[0].weight,96.375);
  await draw().find(n=>n.props?.className?.startsWith('set-save')).props.onClick();
  assert.equal(writes.length,1);
  const saved=(await f.training.feed(owner)).active;
  assert.equal(saved.version,version+1);
  const [source,next]=saved.items[0].results;
  assert.deepEqual([source.weight,source.weightSource,source.amount,source.actualRpe,source.done],[101.25,'manual',8,9,true]);
  assert.deepEqual([next.weight,next.weightSource],[92.5,'manual']);
 });
}

for(const [scenario,remote,expectedWrites] of [
 ['competing count',{amount:9},0],['new effort',{actualRpe:9},0],
 ['matching count',{amount:7},0],['only pain changed',{painDuring:3},1]
]){
 test('a local rep edit after refresh with '+scenario,t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const base={done:true,weight:100,amount:8,actualRpe:8,weightSource:'manual'};
  const item={...training.defaultPrescription('bench'),sets:1,targetRpe:8,name:'Bench',results:[base]};
  const writes=[],controller={auth:'ready',busy:false,feed:{ownerId:'owner',active:{id:'s',items:[item],before:0},history:[]},
   patch:async p=>{writes.push(p);return null;}};
  const render=setLine({effects:true});
  const draw=()=>{const controls=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  draw().find(n=>n.props?.className==='set-edit').props.onClick();
  draw().find(n=>n.props?.labelEn==='Reps set 1 slider').props.onChange(7);
  draw();
  item.results[0]={...base,...remote};
  draw();
  const controls=draw();
  assert.equal(controls.find(n=>n.props?.labelEn==='Reps set 1 slider').props.value,7);
  const notice=label(controls.find(n=>n.props?.className==='unsaved-note'));
  if(scenario==='matching count')assert.equal(notice,'');
  else if(!expectedWrites)assert.match(notice,/הסט השתנה בשרת/);
  t.mock.timers.tick(1500);
  assert.equal(writes.length,expectedWrites);
  if(expectedWrites)assert.deepEqual([writes[0].amount,writes[0].painDuring],[7,3]);
 });
}

for(const [language,initial,local,remote] of [
 ['he',2,null,7],['en',null,0,6],['he',4,3,null],['en',2,5,0],['he',1,5,5]
]){
 test('concurrent pain reports before draft recovery, '+language+' '+local+' vs '+remote,async t=>{
  const f=platform(t);await f.connect();
  const owner=client.userId;
  await f.training.savePlan(owner,{...training.defaultPrescription('bench'),sets:2,reps:8,weight:100,targetRpe:8});
  let active=await f.training.start(owner,{requestId:randomUUID(),before:0});
  const patch=async fields=>active=await f.training.patch(owner,{id:active.id,version:active.version,action:'set',exerciseId:'bench',amount:8,...fields});
  const first={setIndex:0,weight:100,weightSource:'manual',actualRpe:8,done:true};
  await patch({...first,painDuring:initial});
  await patch({setIndex:1,weight:92.5,weightSource:'manual',done:false});
  t.mock.timers.enable({apis:['setTimeout']});
  const writes=[],controller={auth:'ready',busy:false,feed:{ownerId:owner,active,history:[]},
   patch:async p=>{writes.push(p);return patch(p);}};
  const render=setLine({effects:true,language});
  const draw=()=>{
   controller.feed.active=active;
   const controls=nodes(render({item:active.items[0],index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
   render.flush();return controls;
  };
  draw().find(n=>n.props?.className==='set-edit').props.onClick();
  const pain=()=>draw().find(n=>n.props?.label?.startsWith('כאב במהלך סט')).props;
  pain().onChange(String(local??'none'));
  draw();
  await patch({...first,painDuring:remote});
  draw();
  const notice=()=>label(draw().find(n=>n.props?.className==='unsaved-note'));
  t.mock.timers.tick(1500);
  assert.equal(writes.length,0);
  assert.equal((await f.training.feed(owner)).active.items[0].results[0].painDuring??null,remote);
  if(local===remote){assert.equal(notice(),'');return;}
  assert.ok(notice().includes(language==='he'?'כאב שנשמר '+(remote??'לא דווח'):'Saved pain '+remote));
  // The pending choice must survive another device correcting just effort.
  await patch({...first,painDuring:remote,actualRpe:9});
  draw();
  assert.equal(pain().value,String(local??'none'));
  assert.match(notice(),/RPE 9/);
  t.mock.timers.tick(1500);
  assert.equal(writes.length,0);
  await draw().find(n=>n.props?.className?.startsWith('set-save')).props.onClick();
  assert.equal(writes.length,1);
  const [saved,next]=(await f.training.feed(owner)).active.items[0].results;
  assert.deepEqual([saved.painDuring??null,saved.actualRpe,next.weight,next.weightSource],[local,9,92.5,'manual']);
 });
}

for(const [remote,scale] of [[9,'rpe'],[9,'rir'],[7,'rpe']]){
 test('refresh of an open set while editing its target, '+scale+' remote RPE '+remote,t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const base={done:false,weight:100,amount:8,actualRpe:null,weightSource:'manual'};
  const item={...training.defaultPrescription('bench'),sets:1,targetRpe:8,effortScale:scale,name:'Bench',results:[base]};
  const writes=[],controller={auth:'ready',busy:false,feed:{ownerId:'owner',active:{id:'s',items:[item],before:0},history:[]},
   patch:async p=>{writes.push(p);return null;}};
  const render=setLine({effects:true,language:'en'});
  const draw=()=>{const controls=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  const target=()=>draw().find(n=>n.props?.slider&&n.props.target).props;
  assert.ok(!target().disabled);
  target().entry.select(7);
  draw();
  item.targetRpes=[remote];
  draw();
  assert.equal(target().value,7);
  const notice=label(draw().find(n=>n.props?.className==='unsaved-note'));
  if(remote===7)assert.equal(notice,'');
  else assert.match(notice,scale==='rir'?/Saved target RIR 1/:/Saved target RPE 9/);
  t.mock.timers.tick(1500);
  assert.equal(writes.length,0);
 });
}

for(const language of ['he','en'])for(const done of [false,true]){
 test('offline effort entry describes the available save action, '+language+' completed='+done,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const base={done,weight:58,weightSource:'manual',actualRpe:done?6:null,amount:10};
  const item={...training.defaultPrescription('bench'),sets:1,targetRpe:8,name:'Bench',results:[base]};
  const writes=[],controller={auth:'ready',busy:false,offline:true,feed:{ownerId:'owner',active:{id:'s',items:[item],before:0},history:[]},
   patch:async p=>{writes.push(p);return null;}};
  const render=setLine({effects:true,language});
  const draw=()=>{const controls=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return controls;};
  if(done)draw().find(n=>n.props?.className==='set-edit').props.onClick();
  draw().find(n=>n.props?.slider&&!n.props.target).props.entry.select(9);
  const controls=draw();
  const notice=label(controls.find(n=>n.props?.className==='unsaved-note'));
  const button=controls.find(n=>n.props?.className?.startsWith('set-save'));
  assert.match(notice,language==='he'?(done?/שמירת שינוי/:/סיום סט/):(done?/Save the change/:/Finish the set/));
  assert.equal(button.props.disabled,false);
  t.mock.timers.tick(1500);
  assert.equal(writes.length,0);
  await button.props.onClick();
  assert.deepEqual(writes.map(p=>[p.done,p.actualRpe,p.targetRpe,p.weight]),[[true,9,8,58]]);
 });
}

for(const language of ['he','en'])for(const offline of [false,true]){
 test('cleared load requires re-entry before saving, '+language+' offline='+offline,async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const item={...training.defaultPrescription('goblet'),name:'Synthetic squat',sets:1,targetRpe:8,
   results:[{done:false,weight:58,weightSource:'automatic',amount:8,actualRpe:null}]};
  const writes=[],controller={busy:false,auth:'ready',offline,feed:{active:{id:'clear-load',items:[item],before:0},history:[]},
   patch:async p=>{writes.push(p);return null;}};
  const render=setLine({language,effects:true});
  const draw=()=>{const tree=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));render.flush();return tree;};
  const field=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props;
  const save=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
  field().onChange({target:{value:''}});
  assert.equal(field()['aria-invalid'],false);
  field().onBlur();
  assert.equal(field().value,'');
  assert.equal(field()['aria-invalid'],true);
  const errorId=field()['aria-describedby'];
  assert.match(errorId,/-weight-error$/);
  assert.match(label(draw().find(n=>n.props?.id===errorId)),language==='he'?/הזינו 0/:/Use 0/);
  assert.match(label(draw().find(n=>n.props?.className==='unsaved-note')),language==='he'?/להשלים את המשקל/:/Complete the weight/);
  assert.equal(save().disabled,true);
  await save().onClick();
  t.mock.timers.tick(1500);
  assert.equal(writes.length,0);
  field().onChange({target:{value:'0'}});
  assert.equal(field()['aria-invalid'],false);
  assert.equal(field()['aria-describedby'],undefined);
  assert.equal(save().disabled,false);
  await save().onClick();
  assert.deepEqual(writes.map(p=>[p.done,p.weight,p.weightSource]),[[true,0,'manual']]);
 });
}

for(const language of ['he','en'])for(const weight of [0,60]){
 test('unspecified plan load needs a choice before completion, '+language+' kg='+weight,async t=>{
  const f=platform(t),owner=client.userId;
  await f.connect();
  await f.training.savePlan(owner,{...training.defaultPrescription('goblet'),sets:2,reps:8,weight:0,weightUnspecified:true,targetRpe:8});
  const session=await f.training.start(owner,{requestId:randomUUID(),before:0});
  const item=session.items[0];
  assert.equal(item.prescription.weightUnspecified,true);
  assert.equal(item.prescription.weight,0);
  assert.deepEqual(item.results.map(r=>r.weight),[null,null]);
  const writes=[],controller={busy:false,auth:'ready',feed:{active:session,history:[]},
   patch:async p=>{writes.push(p);return f.training.patch(owner,{id:session.id,version:session.version,...p});}};
  const render=setLine({language});
  const draw=()=>nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
  const field=()=>draw().find(n=>n.props?.['aria-label']?.startsWith('משקל בסט')).props;
  const save=()=>draw().find(n=>n.props?.className?.startsWith('set-save')).props;
  assert.equal(field().value,'');
  assert.equal(field()['aria-invalid'],false);
  const hintId=field()['aria-describedby'];
  assert.ok(hintId);
  const hint=draw().find(n=>n.props?.id===hintId);
  assert.equal(hint.props.role,undefined);
  assert.match(label(hint),language==='he'?/הזינו 0/:/Use 0/);
  assert.equal(save().disabled,true);
  await save().onClick();
  assert.equal(writes.length,0);
  field().onChange({target:{value:String(weight)}});
  draw().find(n=>n.props?.ariaLabel?.startsWith('RPE בסט')).props.onChange(6);
  assert.equal(field()['aria-describedby'],undefined);
  assert.equal(save().disabled,false);
  await save().onClick();
  assert.equal(writes.length,1);
  const active=(await f.training.feed(owner)).active;
  const [first,next]=active.items[0].results;
  assert.deepEqual([first.done,first.weight,first.weightSource,first.actualRpe],[true,weight,'manual',6]);
  assert.equal(training.targetRpeForSet(active.items[0],0),8);
  assert.deepEqual([next.done,next.weight,next.weightSource],[false,weight===0?null:63,weight===0?undefined:'automatic']);
  const queued=sync.prepareQueuedSet(owner,session,writes[0]);
  assert.ok(sync.validQueuedSet(queued));
  assert.equal(sync.matchQueuedSet(queued,owner,session),'pending');
  assert.equal(sync.matchQueuedSet(queued,owner,active),'acknowledged');
 });
}

test('explicit zero in the plan is still a valid starting load',async t=>{
 const f=platform(t),owner=client.userId;
 await f.connect();
 await f.training.savePlan(owner,{...training.defaultPrescription('goblet'),sets:2,weight:0,weightUnspecified:false});
 const session=await f.training.start(owner,{requestId:randomUUID(),before:0});
 assert.deepEqual(session.items[0].results.map(r=>r.weight),[0,0]);
});

for(const language of ['he','en'])test('personal plan opening weight survives save and workout start in '+language,async t=>{
 const f=platform(t),owner=client.userId;
 await f.connect();
 const base={...training.defaultPrescription('bench'),sets:2,targetRpe:8,targetRpes:[7,8]};
 await f.training.savePlan(owner,{...base,occurrenceId:'first',weight:55});
 const item=await f.training.savePlan(owner,{...base,occurrenceId:'second',weight:units.toKg(45,'lb'),
  load:{sourceUnit:'lb',sourceValue:45,basis:'per-side'}});
 let closed=false,writes=0;
 const controller={busy:false,savePlan:async p=>{writes++;return f.training.savePlan(owner,p)}};
 const render=setLine({language,effects:true});
 const draw=()=>render.plan({item,controller,onClose:()=>{closed=true}});
 const change=value=>draw().input.onChange({target:{value}});
 const submit=()=>draw().form.onSubmit({preventDefault(){}});
 assert.equal(draw().input.inputMode,'decimal');
 assert.equal(draw().input.value,item.weight);
 change('1,000');
 draw().input.onBlur();
 assert.equal(draw().input['aria-invalid'],true);
 assert.equal(draw().submit.disabled,true);
 await submit();
 assert.equal(writes,0);
 change('20,5');
 draw().input.onKeyDown({key:'Enter',nativeEvent:{},preventDefault(){}});
 assert.equal(draw().input.value,20.5);
 assert.equal(draw().submit.disabled,false);
 await submit();
 assert.equal(closed,true);
 assert.equal(writes,1);
 const plan=await f.training.getPlan(owner);
 assert.equal(plan.find(i=>i.occurrenceId==='first').weight,55);
 const saved=plan.find(i=>i.occurrenceId==='second');
 assert.deepEqual(saved.targetRpes,[7,8]);
 assert.deepEqual(saved.load,{sourceUnit:'lb',basis:'per-side',sourceValue:units.fromKg(20.5,'lb')});
 const session=await f.training.start(owner,{requestId:randomUUID(),before:0});
 assert.deepEqual(session.items.find(i=>i.occurrenceId==='second').results.map(r=>r.weight),[20.5,20.5]);
});

for(const [language,effortScale,manual] of [['he','rpe',false],['en','rir',true]]){
 test('clearing a personal '+effortScale+' goal lets the first workout target guide later sets in '+language,async t=>{
  const f=platform(t),owner=client.userId;
  await f.connect();
  const item=await f.training.savePlan(owner,{...training.defaultPrescription('bench'),sets:2,reps:8,weight:100,
   effortScale,targetRpe:7,targetRpes:[7,7]});
  const controller={busy:false,savePlan:p=>f.training.savePlan(owner,JSON.parse(JSON.stringify(p)))};
  const render=setLine({language,effects:true});
  const draw=()=>render.plan({item,controller,onClose:()=>{}},'target');
  draw().input.onChange({target:{value:''}});
  draw().input.onBlur();
  assert.equal(draw().input.value,'');
  await draw().form.onSubmit({preventDefault(){}});
  const [saved]=await f.training.getPlan(owner);
  assert.equal(saved.targetRpe,null);
  assert.equal(saved.targetRpes,undefined);
  let session=await f.training.start(owner,{requestId:randomUUID(),before:0});
  const row=session.items[0];
  const action={action:'set',exerciseId:'bench',occurrenceId:row.occurrenceId,setIndex:0,amount:8,weight:100,
   targetRpe:8,actualRpe:6,done:true,autoNextLoad:true,step:0};
  assert.equal(loads.previewNextSetLoad(row,0,session,action,0).weight,105);
  const queued=sync.prepareQueuedSet(owner,session,action);
  const offline=sync.localWorkoutView(session,owner,[queued]);
  assert.equal(training.targetRpeForSet(offline.items[0],1),8);
  assert.equal(training.targetRpeForSet(row,1),null);
  const patch=async fields=>session=await f.training.patch(owner,{id:session.id,version:session.version,...action,...fields});
  await patch({});
  assert.equal(training.targetRpeForSet(session.items[0],1),8);
  assert.equal(session.items[0].results[1].weight,105);
  if(manual)await patch({setIndex:1,weight:101.25,weightSource:'manual',done:false,actualRpe:null,autoNextLoad:false});
  await patch({actualRpe:9});
  assert.equal(session.items[0].results[1].weight,manual?101.25:97.5);
 });
}

test('editing personal weight preserves a deliberate blank second target',async t=>{
 const f=platform(t),owner=client.userId;
 await f.connect();
 const item=await f.training.savePlan(owner,{...training.defaultPrescription('bench'),sets:2,reps:8,weight:90,
  targetRpe:8,targetRpes:[8,null]});
 const controller={busy:false,savePlan:p=>f.training.savePlan(owner,p)};
 const render=setLine({effects:true});
 const draw=()=>render.plan({item,controller,onClose:()=>{}});
 draw().input.onChange({target:{value:'100'}});
 draw().input.onBlur();
 assert.equal(draw().input.value,100);
 await draw().form.onSubmit({preventDefault(){}});
 const session=await f.training.start(owner,{requestId:randomUUID(),before:0});
 assert.deepEqual(session.items[0].targetRpes,[8,null]);
 assert.equal(session.items[0].weight,100);
});

for(const [raw,expected] of [['',null],['0',0]])test('personal plan opening weight on blur '+JSON.stringify(raw),async t=>{
 const f=platform(t),owner=client.userId;
 await f.connect();
 const item=await f.training.savePlan(owner,{...training.defaultPrescription('goblet'),weight:35});
 const controller={busy:false,savePlan:p=>f.training.savePlan(owner,p)};
 const render=setLine({effects:true});
 const draw=()=>render.plan({item,controller,onClose:()=>{}});
 draw().input.onChange({target:{value:raw}});
 draw().input.onBlur();
 assert.equal(draw().input.value,expected??'');
 await draw().form.onSubmit({preventDefault(){}});
 const session=await f.training.start(owner,{requestId:randomUUID(),before:0});
 assert.equal(session.items[0].results[0].weight,expected);
});

for(const language of ['he','en']){
 test('timed previous sets show reported weight, basis, duration and effort in '+language,()=>{
  const english=language==='en';
  let displayUnit='kg';
  const render=setLine({language,useLoadUnit:()=>displayUnit});
  for(const [unit,amount,weight,expected] of [
   ['seconds',30,12.5,english?'12.5 kg per side · 30 seconds · RIR 0':'12.5 kg לכל צד · 30 שניות · RIR 0'],
   ['minutes',1,12,english?'12 kg per side · 1 minute · RIR 0':'12 kg לכל צד · 1 דקה · RIR 0'],
   ['seconds',null,10,english?'10 kg per side · Duration not reported · RIR 0':'10 kg לכל צד · משך הזמן לא דווח · RIR 0'],
   ['minutes',2,0,english?'0 kg per side · 2 minutes · RIR 0':'0 kg לכל צד · 2 דקות · RIR 0'],
   ['seconds',45,units.toKg(25,'lb'),english?'25 lb per side · 45 seconds · RIR 0':'25 lb לכל צד · 45 שניות · RIR 0']
  ]){
   displayUnit=amount===45?'lb':'kg';
   const item={...training.defaultPrescription('suitcase-carry'),unit,effortScale:'rir',name:'Carry',
    sets:1,occurrenceId:'carry',load:{sourceUnit:'kg',sourceValue:0,basis:'per-side'},
    results:[{done:false,amount:25,weight:0}]};
   const row=previousReport(render,item,{amount,weight,actualRpe:10,done:true});
   assert.equal(label(row.find(n=>n.type==='bdi')),expected);
  }
 });

 test('partial previous reports keep known fields without borrowing older values in '+language,()=>{
  const english=language==='en',render=setLine({language});
  const item={...training.defaultPrescription('bench'),name:'Bench',sets:1,occurrenceId:'bench',
   weight:50,targetRpe:8,results:[{done:false,amount:10,weight:50}]};
  for(const [amount,weight,actualRpe,expected] of [
   [8,null,7,english?'8 reps · Weight not reported · RPE 7':'8 חזרות · המשקל לא דווח · RPE 7'],
   [null,57.5,null,english?'57.5 kg · Reps not reported':'57.5 kg · מספר החזרות לא דווח'],
   [null,null,9,'RPE 9'],
   [8,0,null,'0 kg × 8'],
   [8,60,7,'60 kg × 8 · RPE 7'],
  ]){
   const row=previousReport(render,item,{amount,weight,actualRpe,done:true});
   assert.equal(label(row.find(n=>n.type==='bdi')),expected);
  }
  assert.deepEqual(previousReport(render,item,{done:true,weight:null,amount:null,actualRpe:null}),[]);
  assert.deepEqual(previousReport(render,item,{done:false,weight:55,amount:8,actualRpe:6}),[]);
 });
}

function previousReport(render,item,result){
 const active={id:'current',planMode:'self',programId:null,status:'active',before:0,
  startedAt:'2026-12-10T10:00:00Z',items:[item]};
 const past=(date,set)=>({...active,id:date,status:'completed',retrospective:{date},
  items:[{...item,results:[set]}]});
 const history=[past('2026-12-08',{done:true,weight:99,amount:12,actualRpe:6}),past('2026-12-09',result)];
 const controller={busy:false,feed:{active,history},patch:()=>assert.fail('read-only history')};
 const snapshot=structuredClone(controller.feed);
 const tree=nodes(render({item,index:0,controller,hasOtherDraft:false,onDirty:()=>{}}));
 assert.deepEqual(controller.feed,snapshot);
 return nodes(tree.find(n=>n.props?.className==='set-previous-performance'));
}

for(const [language,effortScale,manual] of [['he','rpe',false],['en','rir',true]]){
 test('offline first goal on set two previews corrections and survives replay in '+language,async t=>{
  const f=platform(t),owner=client.userId;
  await f.connect();
  await f.training.savePlan(owner,{...training.defaultPrescription('bench'),sets:3,reps:8,weight:100,effortScale,targetRpe:null});
  let active=await f.training.start(owner,{requestId:randomUUID(),before:0});
  const base={action:'set',exerciseId:'bench',occurrenceId:active.items[0].occurrenceId,amount:8,targetRpe:null};
  if(manual)active=await f.training.patch(owner,{...base,id:active.id,version:active.version,setIndex:2,
   weight:96.375,weightSource:'manual',done:false,actualRpe:null});
  const queue=[sync.prepareQueuedSet(owner,active,{...base,setIndex:0,weight:100,actualRpe:7,done:true,autoNextLoad:true,step:0})];
  const projected=sync.localWorkoutView(active,owner,queue),item=projected.items[0];
  const controller={auth:'ready',busy:false,offline:true,queuedSets:queue,feed:{active,ownerId:owner,history:[]},
   patch:async action=>{
    queue.push(sync.prepareQueuedSet(owner,active,action,queue));
    return sync.localWorkoutView(active,owner,queue);
   }};
  const render=setLine({language});
  const draw=()=>nodes(render({active:projected,item,index:1,controller,hasOtherDraft:false,onDirty:()=>{}}));
  const effort=target=>draw().find(n=>n.props?.slider&&!!n.props.target===target).props.entry;
  const preview=()=>draw().find(n=>n.props?.suggestion).props.suggestion.weight;
  effort(true).select(8);
  effort(false).select(6);
  assert.equal(preview(),105);
  effort(false).select(9);
  assert.equal(preview(),97.5);
  assert.equal(effort(false).value,effortScale==='rir'?'1':'9');
  assert.equal(queue.length,1);
  assert.equal(training.targetRpeForSet(item,2),null);
  assert.equal(item.results[2].weight,manual?96.375:100);
  await draw().find(n=>n.props?.className?.startsWith('set-save')).props.onClick();
  assert.equal(queue.length,2);
  assert.deepEqual(sync.localWorkoutView(active,owner,queue).items[0].targetRpes,[null,8,8]);
  let writes=0,session=active;
  const replay=()=>sync.reconcileWorkoutQueue(owner,session,[],queue,async payload=>{
   writes++;return session=await f.training.patch(owner,payload);
  },async()=>true);
  assert.equal((await replay()).remaining.length,0);
  assert.equal((await replay()).remaining.length,0);
  const stored=(await f.training.feed(owner)).active,row=stored.items[0];
  assert.deepEqual([writes,stored.version,stored.completedSets],[2,active.version+2,2]);
  assert.deepEqual(row.targetRpes,[null,8,8]);
  assert.equal(row.results[1].actualRpe,9);
  assert.equal(row.results[2].weight,manual?96.375:97.5);
  assert.equal(row.results[2].weightSource,manual?'manual':'automatic');
 });
}

test('explicit blank per-set goals stay blank after an offline report',()=>{
 const item={...training.defaultPrescription('bench'),occurrenceId:'a',sets:3,targetRpe:null,targetRpes:[null,null,null],
  results:Array.from({length:3},()=>({weight:100,amount:8,done:false,actualRpe:null}))};
 const active={id:'active',status:'active',version:1,items:[item],before:0};
 const first=sync.prepareQueuedSet('owner',active,{action:'set',exerciseId:'bench',occurrenceId:'a',
  setIndex:0,weight:100,amount:8,actualRpe:7,done:true,targetRpe:null});
 const view=sync.localWorkoutView(active,'owner',[first]);
 const draft={weight:100,amount:8,actualRpe:6,done:false,targetRpe:8};
 assert.equal(loads.previewNextSetLoad(view.items[0],1,view,draft,0).weight,null);
});
