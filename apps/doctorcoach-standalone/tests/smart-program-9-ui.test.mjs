import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import * as cycles from '../lib/program-cycles.ts';
import * as batch from '../lib/program-batch-dose.ts';
import * as review from '../lib/program-review.ts';
import * as days from '../lib/workout-days.ts';
import {defaultPrescription} from '../lib/training.ts';
import {programItemsForWrite} from '../lib/custom-exercise-types.ts';
function fixture(file,language,api){
 const states=[],effects=[],exports={};let sc=0,ec=0;
 const modules={'react':{useState(initial){const n=sc++;if(!(n in states))states[n]=typeof initial==='function'?initial():initial;return [states[n],v=>states[n]=typeof v==='function'?v(states[n]):v]},useEffect(fn,deps){const n=ec++;if(!effects[n]||deps.some((d,i)=>d!==effects[n].deps[i])){effects[n]?.cleanup?.();effects[n]={deps,cleanup:fn()}}},useRef:()=>({current:{}})},'react/jsx-runtime':jsx,'lucide-react':new Proxy({},{get:()=>()=>null}),'./language-provider':{useLanguage:()=>({language})},'../hooks/use-care':{careRequest:api,useCareAction:()=>({busy:false,run:async fn=>fn()})},'../lib/program-cycles':cycles,'../lib/program-batch-dose':batch,'../lib/program-review':review,'../lib/workout-days':days,'../lib/content':{exercises:[]},'../lib/request-id':{requestId:randomUUID},'../lib/workout-context':{israelDay:()=> '2026-12-02'},'../lib/custom-exercise-types':{programItemsForWrite},'../lib/program-draft-navigation':{},'./program-prescription-comparison':{ProgramPrescriptionComparison:()=>null}};
 const source=ts.transpileModule(readFileSync(new URL('../components/'+file+'.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 vm.runInNewContext(source,{exports,require:k=>modules[k],structuredClone,window:{confirm:()=>true}});
 const nodes=n=>!n||typeof n!=='object'?[]:[n,...[n.props?.children].flat(Infinity).flatMap(nodes)];
 return {render(name,props){sc=ec=0;return nodes(exports[name](props));}};
}
const item={...defaultPrescription('bench'),occurrenceId:randomUUID(),dayId:'1'};
for(const language of ['he','en'])test('actual cycle editor creates blocks, captures prescription, saves, then loads only saved content, '+language,async()=>{
 const initial={id:randomUUID(),title:'Cycle',startDay:'2026-12-02',blocks:[cycles.blankCycleBlock(randomUUID(),'One')],version:0,updatedAt:null};
 const received=[],saved=[],loaded=[];const f=fixture('program-cycle-planner',language,async(url,p)=>{received.push({url,p});return {cycle:{...p,version:p.version+1,updatedAt:'2026-12-02',blocks:p.blocks}}});
 const props={initial,clientId:'client',editorItems:[item],programs:[],activeProgramId:null,onLoad:(items,title)=>loaded.push({items,title}),onDirty:()=>{},onSaved:c=>saved.push(c),onDeleted:()=>{},onClose:()=>{}};
 const render=()=>f.render('CycleEditor',props),label=(he,en)=>language==='he'?he:en;
 const button=(he,en)=>render().find(n=>n.type==='button'&&[n.props.children].flat(Infinity).includes(label(he,en)));
 button('שמירת תוכן העורך בבלוק','Capture editor in block').props.onClick();
 assert.equal(button('טעינת בלוק לעורך','Load block into editor').props.disabled,true);
 button('שכפול בלוק','Duplicate block').props.onClick();assert.equal(render().filter(n=>n.props?.['data-cycle-block']).length,2);
 button('שבועות','Weeks').props.onClick();assert.equal(render().filter(n=>n.props?.['data-cycle-week']).length,8);
 button('שמירת המחזור','Save cycle').props.onClick();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(received[0].p.blocks.length,2);assert.equal(saved.length,1);
 assert.equal(button('טעינת בלוק לעורך','Load block into editor').props.disabled,false);
 button('טעינת בלוק לעורך','Load block into editor').props.onClick();assert.equal(loaded[0].items[0].exerciseId,'bench');
 assert.equal(received.length,1,'Loading does not publish or write anything');
});

test('actual batch editor applies only selected compatible current-day exercise rows',()=>{
 const f=fixture('program-batch-dose','en',()=>assert.fail('No API write')),other={...item,occurrenceId:randomUUID(),dayId:'2'},applied=[];
 const props={items:[item,other],dayId:'1',disabled:false,onApply:rows=>applied.push(rows)},render=()=>f.render('ProgramBatchDose',props);
 render().find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});
 render().find(n=>n.type==='input'&&n.props.inputMode==='decimal').props.onChange({target:{value:'5'}});
 render().find(n=>n.type==='button'&&[n.props.children].flat(Infinity).includes('Review and apply')).props.onClick();
 assert.equal(applied.length,1);assert.equal(applied[0][0].sets,5);assert.equal(applied[0][1],other);
});
