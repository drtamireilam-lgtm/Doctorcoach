import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {readFileSync} from 'node:fs';
import * as smart from '../lib/smart-exercise.ts';
import * as picker from '../lib/coach-exercise-picker.ts';
import * as effort from '../lib/effort.ts';
import {exercises} from '../lib/content.ts';
import * as training from '../lib/training.ts';
const source=ts.transpileModule(readFileSync(new URL('../components/smart-exercise-swap.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function fixture(language,allowed=true,coached=false){
 const states=new Map(),exports={},calls=[];let key='',cursor=0;
 const item={...training.defaultPrescription('barbell-bench'),name:'Bench',occurrenceId:'bench',sets:2,setReps:[{min:8,max:8},{min:10,max:10}],targetRpes:[7,8],targetRpe:null,results:[{done:false,amount:8,weight:80}],approvedSubstitutions:coached?['bench']:undefined};
 const availability={ownerId:'owner',sessionId:'session',version:1,allowed,reason:allowed?null:'medical-limits'};
 const controller={feed:{ownerId:'owner',active:{id:'session',version:1,planMode:coached?'coached':'self'}},busy:false,patch:async p=>{calls.push(p);return true;}};
 const mocks={'./session-flexibility':{ExerciseEditReview:'EditReview'},'react':{useState(v){const n=key+':'+cursor++;if(!states.has(n))states.set(n,typeof v==='function'?v():v);return [states.get(n),f=>states.set(n,typeof f==='function'?f(states.get(n)):f)];}},'react/jsx-runtime':jsx,'lucide-react':new Proxy({},{get:()=>()=>null}),'./language-provider':{useLanguage:()=>({language})},'../hooks/use-custom-exercises':{useCustomExercises:()=>({exercises})},'../hooks/use-care':{useCareResource:()=>({data:availability,loading:false,error:'',reload:async()=>{}})},'./ui/dialog':{Dialog:'Dialog',DialogContent:'DialogContent',DialogTitle:'DialogTitle',DialogDescription:'DialogDescription'},'./exercise-muscle-summary':{ExerciseMuscleSummary:'Muscles'},'./workout-demo':{WorkoutDemo:'Video'},'../lib/smart-exercise':smart,'../lib/coach-exercise-picker':picker,'../lib/training':training,'../lib/effort':effort};
 vm.runInNewContext(source,{exports,require:k=>mocks[k],URLSearchParams});
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
 const render=(fn,props)=>{key=fn.name;cursor=0;return nodes(fn(props));};
 return {render:()=>render(exports.SmartExerciseSwap,{item,controller}),child:n=>render(n.type,n.props),calls,availability};
}
for(const language of ['he','en'])test('one explicit candidate selection and preview; coach-approved exact scope, '+language,async()=>{
 const f=fixture(language,true,true);let nodes=f.render();assert.ok(!nodes.some(n=>n.type?.name==='SwapChoice'));nodes.find(n=>n.type==='button').props.onClick();
 const choice=f.render().find(n=>n.type?.name==='SwapChoice');let panel=f.child(choice);
 assert.equal(panel.filter(n=>n.props?.['data-swap-candidate']).length,1);assert.ok(panel.find(n=>n.type==='button'&&n.props.className==='button primary').props.disabled);
 panel.find(n=>n.props?.['data-swap-candidate']==='bench').props.onClick();panel=f.child(choice);
 assert.ok(panel.some(n=>n.type==='Video'));assert.ok(panel.some(n=>n.type==='Muscles'));
 const retained=panel.filter(n=>n.type==='bdi').map(n=>n.props.children);
 assert.ok(retained.includes('8 / 10'));
 assert.ok(retained.includes('RPE 7 / 8'));
 const review=panel.find(n=>n.type==='EditReview');
 assert.equal(review.props.item,choice.props.item);
 assert.equal(review.props.onClose,choice.props.onClose);
 const confirm=panel.find(n=>n.type==='button'&&n.props.className==='button primary');assert.equal(confirm.props.disabled,false);await confirm.props.onClick();
 assert.equal(f.calls[0].replacementId,'bench');assert.equal(f.calls[0].confirmed,true);assert.equal(f.calls[0].reason,undefined,'do not assign a reason the trainee did not choose');
});
test('medical restriction prevents choices and any confirmation; stale version fails closed',()=>{
 const f=fixture('he',false);f.render().find(n=>n.type==='button').props.onClick();const choice=f.render().find(n=>n.type?.name==='SwapChoice');
 let panel=f.child(choice);assert.ok(panel.some(n=>n.props?.role==='alert'));assert.ok(!panel.some(n=>n.props?.['data-swap-candidate']));
 const stale=fixture('en');stale.availability.version=0;stale.render().find(n=>n.type==='button').props.onClick();panel=stale.child(stale.render().find(n=>n.type?.name==='SwapChoice'));assert.ok(panel.some(n=>n.props?.role==='alert'));
});
