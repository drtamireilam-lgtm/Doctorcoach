import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import * as topics from '../lib/progress-topics.ts';
import * as layout from '../lib/progress-layout.ts';
import {revealWorkoutHistory,workoutHistoryAnchor} from '../lib/workout-history-navigation.ts';
const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
test('existing five cards map to four distinct topics and never lose a saved card',()=>{
 assert.deepEqual(topics.progressTopicOrder(layout.progressCards),['overview','strength','body','activity']);
 assert.deepEqual(topics.progressTopicOrder(['body','recovery','timeline','performance','consistency']),['body','activity','overview','strength']);
 assert.deepEqual(layout.progressCards.map(id=>topics.progressTopicForCard[id]),['overview','strength','activity','body','overview']);
});
test('only selected topic is visible, visited content remains mounted, and preferences editor reveals every card',()=>{
 const states=[],exports={},events={};let cursor=0;
 const resource={data:{order:[...layout.progressCards],version:0},loading:false,error:'',reload(){},setData(value){this.data=value;}};
 const modules={'react/jsx-runtime':jsx,'react':{useState(initial){const i=cursor++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;return[states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v;}];},useRef(initial){const i=cursor++;if(!(i in states))states[i]={current:initial};return states[i];},useEffect(){}},'lucide-react':{},'../hooks/use-care':{useCareResource:()=>resource},'./language-provider':{useLanguage:()=>({language:'he'})},'../lib/progress-layout':layout,'../lib/progress-topics':topics,'./progress-topic-cards':{ProgressTopicCards:'TopicCards'}};
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../components/progress-card-layout.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:k=>modules[k],window:{requestAnimationFrame:fn=>fn(),matchMedia:()=>({matches:true})},document:{querySelector:()=>null}});
 const render=()=>{cursor=0;return exports.ProgressCardLayout({topicMode:true,children:id=>jsx.jsx('div',{children:id})});};
 const panels=()=>nodes(render()).filter(n=>n.props?.['data-progress-card']);
 assert.equal(panels().length,5);assert.equal(panels().filter(n=>nodes(n).some(x=>x.type==='div'&&x.props.children===n.props['data-progress-card'])).length,2);assert.deepEqual(panels().filter(n=>!n.props.hidden).map(n=>n.props['data-progress-card']),['consistency','timeline']);
 for(const id of ['strength','body','activity','overview']){
  nodes(render()).find(n=>n.type==='TopicCards').props.onSelect(id);
  assert.ok(panels().filter(n=>!n.props.hidden).every(n=>n.props['data-progress-topic-panel']===id));
  assert.ok(panels().filter(n=>n.props.hidden).every(n=>n.props.inert));
  assert.ok(panels().filter(n=>!n.props.hidden).every(n=>nodes(n).some(x=>x.type==='div'&&x.props.children===n.props['data-progress-card'])));
 }
 nodes(render()).find(n=>n.type==='button'&&n.props.children==='סידור הכרטיסים').props.onClick();assert.equal(panels().filter(n=>!n.props.hidden).length,5);assert.equal(panels().filter(n=>nodes(n).some(x=>x.type==='div'&&x.props.children===n.props['data-progress-card'])).length,5);
});
test('history reveal selects a hidden strength topic before opening or focusing the saved workout',()=>{
 let event,focused=false,scrolled=false;
 const original=globalThis.window;try{
  globalThis.window={dispatchEvent:e=>{event=e;return true;}};
  const panel={hidden:true},target={tagName:'DETAILS',open:false,parentElement:null,closest:()=>panel,focus(){focused=true;},scrollIntoView(){scrolled=true;}};
  const doc={getElementById:id=>id===workoutHistoryAnchor('saved')?target:null};
  assert.equal(revealWorkoutHistory('saved',doc),false);assert.equal(event.detail.topic,'strength');assert.equal(focused,false);
  panel.hidden=false;assert.equal(revealWorkoutHistory('saved',doc),true);assert.equal(target.open,true);assert.equal(focused,true);assert.equal(scrolled,true);
 }finally{if(original===undefined)delete globalThis.window;else globalThis.window=original;}
});
