import test from 'node:test';
import assert from 'node:assert/strict';
import {nextSetLoad} from '../lib/set-load.ts';
import {workoutActionState} from '../lib/workout-action-state.ts';
import {revealWorkoutTool,workoutToolAnchor,workoutSetAnchor,workoutWarmupAnchor} from '../lib/workout-navigation.ts';
const set=(done=false,weight=20,amount=10,actualRpe=null,over={})=>({done,weight,amount,actualRpe,...over});
const item=(over={})=>({exerciseId:'bench',occurrenceId:'slot',name:'Bench',unit:'reps',sets:2,reps:10,targetRpe:8,weight:20,notes:'',results:[set(),set()],...over});
const session=(items,completedSets=0,over={})=>({id:'active',status:'active',planMode:'self',programId:null,startedAt:'2026-11-30T10:00:00Z',finishedAt:null,before:0,after:null,items,plannedSets:items.filter(i=>!i.cardio).reduce((n,i)=>n+i.results.length,0),completedSets,version:1,...over});
test('next action is a read-only saved snapshot with a matching historical performance, not a performed set',()=>{
 const i=item(),s=session([i]),prior=session([item({results:[set(true,18,10,8),set(true,18,10,8)]})],2,{id:'prior',status:'completed',finishedAt:'2026-11-29T11:00:00Z',after:0});
 const input=structuredClone(s);const a=workoutActionState(s,[prior]);
 assert.equal(a.target.kind,'set');assert.equal(a.target.anchor,workoutSetAnchor(s.id,i,0));assert.equal(a.position,1);assert.equal(a.total,1);assert.equal(a.saved.weight,20);assert.equal(a.saved.done,false);assert.equal(a.targetRpe,8);assert.equal(a.previous.weight,18);assert.equal(a.reference.source,'opening');assert.deepEqual(s,input);
 assert.equal(workoutActionState(s,[prior],true).reference,null);
 assert.equal(workoutActionState(s,[{...prior,programId:'other'}]).previous,null);
 assert.equal(workoutActionState(s,[{...prior,items:[{...prior.items[0],side:'left'}]}]).previous,null);
});
test('automatic stored next load and preceding saved performance are shown only within existing engine guards',()=>{
 const i=item({targetRpes:[8,8],results:[set(true,20,10,6),set(false,21,10,null,{weightSource:'automatic'})]}),s=session([i],1);
 const compatible=nextSetLoad(i,0,s,0).weight;i.results[1].weight=compatible;const a=workoutActionState(s,[]);assert.equal(a.target.index,1);assert.deepEqual(a.reference,{source:'saved-automatic',weight:compatible});assert.equal(a.preceding.actualRpe,6);
 assert.equal(workoutActionState({...s,before:2},[]).reference,null);
 assert.equal(workoutActionState({...s,before:null},[]).reference,null);
 assert.equal(workoutActionState(s,[],true).reference,null);
 const manual=structuredClone(s);manual.items[0].results[1].weightSource='manual';assert.equal(workoutActionState(manual,[]).reference,null);
 const actual=structuredClone(s);actual.items[0].results[1].actualRpe=6;assert.equal(workoutActionState(actual,[]).reference,null);
 const side=structuredClone(s);side.items[0].load={basis:'per-side'};assert.equal(workoutActionState(side,[]).reference,null);
 const assist=structuredClone(s);assist.items[0].exerciseId='assisted-pull-up';assert.equal(workoutActionState(assist,[]).reference,null);
});
test('cardio and warm-up are not skipped, do not invent strength recommendations, and use confirmed completion',()=>{
 const cardio=item({exerciseId:'cardio:walking',occurrenceId:'cardio',cardio:{activityId:'walking',mode:'steady',targets:{}},workoutSection:'warmup',results:[]}),i=item({warmupResults:[set(false,5,5)]}),s=session([i,cardio]);
 assert.equal(workoutActionState(s,[]).target.kind,'cardio');assert.equal(workoutActionState(s,[]).saved,null);assert.equal(workoutActionState(s,[]).reference,null);
 cardio.cardioResult={status:'completed'};const warm=workoutActionState(s,[]);assert.equal(warm.target.kind,'warmup');assert.equal(warm.target.anchor,workoutWarmupAnchor(s.id,i,0));assert.equal(warm.position,2);assert.equal(warm.targetRpe,null);assert.equal(warm.reference,null);
 i.warmupResults[0].done=true;assert.equal(workoutActionState(s,[]).target.kind,'set');
 i.results.forEach(r=>r.done=true);s.completedSets=2;assert.equal(workoutActionState(s,[]).target,null);assert.equal(workoutActionState(s,[]).phase,'finish');
});
test('quick demo and pain navigation open only existing disclosures and focus the existing tool',()=>{
 const calls=[];let callback;const nested={open:false};const toggle={getAttribute:()=> 'false',click:()=>calls.push('exercise open')};
 const demo={isConnected:true,open:false,closest:()=>({querySelector:()=>toggle}),querySelector:()=>nested,focus:()=>calls.push('focus'),scrollIntoView:()=>calls.push('scroll')};
 assert.equal(revealWorkoutTool('demo','demo',{getElementById:()=>demo},fn=>{callback=fn}),true);assert.equal(demo.open,true);assert.equal(nested.open,true);callback();assert.deepEqual(calls,['exercise open','focus','scroll']);
 let opened=0;const pain={...demo,querySelector:()=>({getAttribute:()=> 'false',click:()=>opened++})};
 assert.equal(revealWorkoutTool('pain','pain',{getElementById:()=>pain},fn=>fn()),true);assert.equal(opened,1);
 assert.equal(revealWorkoutTool('missing','pain',{getElementById:()=>null},()=>assert.fail('unexpected')),false);
 assert.notEqual(workoutToolAnchor('s',item(),'demo'),workoutToolAnchor('s',item(),'pain'));
});

test('the guide respects explicit equipment choices including continuous mode and pound grids',()=>{
 const i=item({reps:5,weight:100,results:[set(true,100,5,9),set(false,97.5,5,null,{weightSource:'automatic'})]});
 const s=session([i],1),original=structuredClone(s);
 // Without a saved selection, retain compatibility with older sessions.
 assert.equal(workoutActionState(s,[]).reference.weight,97.5);
 assert.equal(workoutActionState(s,[],false,2.5).reference.weight,97.5);
 for(const step of [5,0,2.5*0.45359237]){
  const state=workoutActionState(s,[],false,step);
  assert.equal(state.reference,null);
  assert.equal(state.reviewLoad,true);
  assert.equal(state.saved.weight,97.5);
  assert.equal(state.targetRpe,8);
  assert.equal(state.preceding.actualRpe,9);
  const updated=structuredClone(s);
  updated.items[0].results[1].weight=nextSetLoad(i,0,s,step).weight;
  const refreshed=workoutActionState(updated,[],false,step);
  assert.equal(refreshed.reference.weight,updated.items[0].results[1].weight);
  assert.equal(refreshed.reviewLoad,false);
 }
 assert.deepEqual(s,original);
});

test('manual, reported and unconfirmed sets never receive an equipment refresh prompt in the guide',()=>{
 for(const patch of [{weightSource:'manual'},{actualRpe:7},{}]){
  const i=item({reps:8,weight:100,results:[set(true,100,8,9),set(false,97.5,8,null,{weightSource:'automatic',...patch})]});
  const state=workoutActionState(session([i],1),[],!Object.keys(patch).length,5);
  assert.equal(state.reference,null);
  assert.equal(state.reviewLoad,false);
 }
});
