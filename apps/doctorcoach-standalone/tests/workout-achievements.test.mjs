import test from 'node:test';
import assert from 'node:assert/strict';
import {workoutFinishSummary,workoutMetricDifference} from '../lib/workout-finish.ts';
const done=(weight,amount=5,actualRpe=8)=>({done:true,weight,amount,actualRpe});
const item=(weight,patch={})=>({exerciseId:'bench',occurrenceId:'bench-slot',name:'Bench press',unit:'reps',sets:2,dayId:'1',workoutSection:'main',results:[done(weight),{...done(999),done:false}],...patch});
const session=(id,exercise,patch={})=>({id,status:'completed',planMode:'coached',programId:'p',startedAt:'2026-11-28T08:00:00Z',finishedAt:'2026-11-28T09:00:00Z',plannedSets:2,items:[exercise],...patch});
const current=(exercise)=>session('current',exercise,{startedAt:'2026-11-30T08:00:00Z',finishedAt:'2026-11-30T09:00:00Z'});
test('records compare to the best available compatible prior workout, not just the last workout',()=>{
 const older=session('older',item(100),{finishedAt:'2026-11-27T09:00:00Z'});
 const last=session('last',item(90));
 const partial=workoutFinishSummary(current(item(95)),[older,last]);
 assert.equal(partial.comparisons[0].prior.weight,90);
 assert.equal(partial.comparisons[0].current.weight,95);
 assert.equal(partial.recordCount,0);
 const record=workoutFinishSummary(current(item(105)),[older,last]);
 assert.equal(record.recordCount,2);
 assert.deepEqual(record.comparisons[0].records[0],{metric:'weight',current:105,previousBest:100,difference:5});
 assert.equal(record.comparedExercises,1);
});
test('no fabricated record for first workout, ties or incompatible histories',()=>{
 const s=current(item(105));
 const excluded=[s,session('future',item(1),{finishedAt:'2026-12-01'}),session('cancel',item(1),{status:'cancelled'}),session('other',item(1),{programId:'other'}),session('side',item(1,{side:'right'})),session('slot',item(1,{occurrenceId:'other'})),session('day',item(1,{dayId:'2'})),session('warmup',item(1,{workoutSection:'warmup'})),session('per-side',item(1,{load:{basis:'per-side'}}))];
 const empty=workoutFinishSummary(s,excluded);
 assert.equal(empty.recordCount,0);assert.equal(empty.comparedExercises,0);
 assert.equal(workoutFinishSummary(s,[session('tie',item(105))]).recordCount,0);
});
test('unsupported load and missing actual effort do not produce invalid records',()=>{
 for(const patch of [{exerciseId:'assisted-pull-up'},{load:{basis:'per-side'}},{unit:'seconds'}]){
  const result=workoutFinishSummary(current(item(20,patch)),[session('old',item(10,patch))]);
  assert.equal(result.recordCount,0);assert.equal(result.comparisons[0].current.weight,patch.load?null:20);assert.equal(result.comparisons[0].current.estimate,null);
 }
 const missing={results:[done(105,5,null)]};
 const result=workoutFinishSummary(current(item(105,missing)),[session('old',item(100))]);
 assert.equal(result.recordCount,1);assert.equal(result.comparisons[0].records[0].metric,'weight');
 assert.equal(result.comparisons[0].current.estimate,null);
});
test('unperformed heavier sets and absent measurements are never bests',()=>{
 const result=workoutFinishSummary(current(item(80)),[session('old',item(90))]);
 assert.equal(result.comparisons[0].current.weight,80);assert.equal(result.recordCount,0);
 assert.equal(workoutMetricDifference(62.85710000001,62.8571),0);
 const missing=workoutFinishSummary(current(item(100,{results:[done(null,null,null)]})),[session('old',item(90))]);
 assert.equal(missing.comparedExercises,0);assert.equal(missing.recordCount,0);
});
