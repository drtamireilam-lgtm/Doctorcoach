import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import * as layout from '../lib/progress-layout.ts';
import * as topics from '../lib/progress-topics.ts';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
function load(path,modules,globals={}){const exports={};vm.runInNewContext(ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:k=>modules[k]??{},...globals});return exports;}
function fixture(){let cursor=0;const states=[];return {reset(){cursor=0;},hooks:{useState(initial){const i=cursor++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v;}];},useRef(initial){const i=cursor++;return states[i]??=( {current:initial});},useEffect(){},Children:React.Children}};}
test('training and history use distinct lazy routes; active workout has no direct chart import',()=>{
 const page=read('app/page.tsx'),training=read('components/training-workspace.tsx'),history=read('components/training-history-workspace.tsx');
 assert.match(page,/HistoryWorkspace=lazy\(\(\)=>import\('\.\.\/components\/training-history-workspace'\)/);
 assert.match(page,/PlanWorkspace=lazy\(\(\)=>import\('\.\.\/components\/training-workspace'\)/);
 assert.doesNotMatch(training,/from 'recharts'|from '\.\/progress-dashboard'/);
 assert.match(history,/from 'recharts'/);
});
test('closed native disclosures defer heavy content, preserve it after close, and respond to programmatic open',()=>{
 const f=fixture(),{DeferredDetails}=load('components/deferred-details.tsx',{'react':f.hooks,'react/jsx-runtime':jsx});
 const children=[jsx.jsx('summary',{children:'Open'}),jsx.jsx('section',{'data-expensive':true})];
 const draw=()=>{f.reset();return DeferredDetails({id:'workout-history-test',children});};
 let tree=draw();assert.equal(tree.props['data-deferred-mounted'],'false');assert.equal(nodes(tree).some(n=>n.props?.['data-expensive']),false);assert.ok(nodes(tree).some(n=>n.type==='summary'));
 tree.props.onToggle({currentTarget:{open:true}});tree=draw();assert.equal(tree.props['data-deferred-mounted'],'true');assert.ok(nodes(tree).some(n=>n.props?.['data-expensive']));
 tree.props.onToggle({currentTarget:{open:false}});assert.ok(nodes(draw()).some(n=>n.props?.['data-expensive']));
});
test('progress mounts only two overview cards at first, then chosen topics and retains visited panels',()=>{
 const f=fixture(),resource={data:{order:[...layout.progressCards],version:0},loading:false,error:''};
 const {ProgressCardLayout}=load('components/progress-card-layout.tsx',{'react':f.hooks,'react/jsx-runtime':jsx,'../hooks/use-care':{useCareResource:()=>resource},'./language-provider':{useLanguage:()=>({language:'en'})},'../lib/progress-layout':layout,'../lib/progress-topics':topics,'./progress-topic-cards':{ProgressTopicCards:'TopicCards'}},{window:{requestAnimationFrame(){}}});
 const draw=()=>{f.reset();return ProgressCardLayout({topicMode:true,children:id=>jsx.jsx('div',{'data-content':id})});};
 const mounted=tree=>nodes(tree).filter(n=>n.props?.['data-content']).map(n=>n.props['data-content']);
 let tree=draw();assert.deepEqual(mounted(tree),['consistency','timeline']);
 nodes(tree).find(n=>n.type==='TopicCards').props.onSelect('strength');tree=draw();
 assert.deepEqual(mounted(tree),['consistency','performance','timeline']);
 nodes(tree).find(n=>n.type==='TopicCards').props.onSelect('body');tree=draw();
 assert.deepEqual(mounted(tree),['consistency','performance','body','timeline']);assert.equal(nodes(tree).find(n=>n.props?.['data-progress-card']==='performance').props.hidden,true);
});
