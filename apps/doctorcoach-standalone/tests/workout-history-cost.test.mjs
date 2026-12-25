import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultPrescription} from '../lib/training.ts';
import {previousSetLookup} from '../lib/workout-experience.ts';
import {workoutFinishSummary} from '../lib/workout-finish.ts';
import {sessionOpeningLoad} from '../lib/session-opening-load.ts';

const items=Array.from({length:12},(_,n)=>({
 ...defaultPrescription('bench'),dayId:'1',occurrenceId:'slot-'+n,sets:3,reps:5,weight:100,targetRpe:8,
 results:Array.from({length:3},()=>({weight:100,amount:5,actualRpe:null,done:false}))
}));
const active={programId:'p',planMode:'coached',id:'active',status:'active',before:0,after:null,
 items,startedAt:'2026-11-20T08:00:00Z'};
const history=Array.from({length:50},(_,n)=>{
 const date=new Date(Date.UTC(2026,9,1+n)).toISOString().slice(0,10);
 return {...active,id:'session-'+n,status:'completed',after:0,startedAt:date+' 08:00:00',finishedAt:date+' 09:00:00',
  retrospective:n%2?undefined:{date,performedAt:date+'T08:30:00Z'},
  items:items.map(item=>({...item,results:item.results.map(set=>({...set,actualRpe:8,done:true}))}))};
});

// Count timestamp work rather than elapsed time so slow CI hosts have the same budget.
function timestampReads(run){
 const parse=Date.parse;
 let count=0;
 Date.parse=value=>{
  if(typeof value==='string'&&value.includes('T'))count++;
  return parse(value);
 };
 try{run();}finally{Date.parse=parse;}
 return count;
}

test('previous sets and finish comparisons read timestamps once per session endpoint across all slots',()=>{
 const budget=2*(history.length+1);
 const previous=timestampReads(()=>{
  const lookup=previousSetLookup(active,history);
  for(const item of items)assert.equal(lookup(item,0).weight,100);
 });
 const finish=timestampReads(()=>{
  const summary=workoutFinishSummary(history.at(-1),history);
  assert.equal(summary.comparisons.length,items.length);
  assert.ok(summary.comparisons.every(c=>c.prior.weight===100));
 });
 assert.ok(previous<=budget&&finish<=budget,JSON.stringify({previous,finish,budget}));
});

test('opening load bounds timestamp work and sees an in-place correction on the next pass',()=>{
 const trend=()=>sessionOpeningLoad(items[0],active,history);
 const reads=timestampReads(()=>assert.equal(trend().evidence.length,3));
 const entry=history.at(-2);
 const original=entry.retrospective;
 try{
  entry.retrospective={date:'2026-11-19',performedAt:'2026-11-19T08:30:00Z'};
  assert.equal(trend().reason,'ambiguous');
 }finally{entry.retrospective=original;}
 assert.ok(reads<=2*(history.length+1),String(reads));
});
