import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {progressionProposal} from '../lib/program-progression.ts';
import {substituteProgramExercise} from '../lib/program-substitution.ts';
import {exercises} from '../lib/content.ts';
import {defaultPrescription,nextLoad} from '../lib/training.ts';
import {platform,client,coach} from './platform-db.mjs';
const item=()=>({...defaultPrescription('goblet'),dayId:'1',sets:2,reps:5,weight:100,targetRpe:8});
const session=(patch={})=>({id:'s',programId:'p',status:'completed',startedAt:'2026-10-01T10:00:00Z',finishedAt:'2026-10-01T11:00:00Z',before:0,after:0,items:[{...item(),name:'test',results:[0,1].map(()=>({done:true,weight:100,amount:5,actualRpe:7}))}],...patch});
const feed=(history,active=null)=>({history,active,stats:{total:history.length,week:history.length,sets:4}});
test('proposal uses existing next-workout rule without changing plan or history',()=>{
 const i=item(),s=session(),before=JSON.stringify({i,s});
 assert.equal(progressionProposal(i,'p',feed([s])).weight,102.5);
 s.items[0].results.forEach(r=>r.actualRpe=9);assert.equal(progressionProposal(i,'p',feed([s])).weight,97.5);
 s.items[0].results.forEach(r=>r.actualRpe=7);assert.equal(JSON.stringify({i,s}),before);
});
test('same exercise on a different day or an old program never supplies the proposal',()=>{
 const old=session({programId:'old'}),other=session();other.items[0].dayId='2';
 assert.equal(progressionProposal(item(),'p',feed([old,other])).weight,null);
 assert.equal(progressionProposal(item(),'p',feed([session()],session())).weight,null);
});
test('latest matching day takes precedence even when incomplete or substituted',()=>{
 const latest=session({id:'latest',finishedAt:'2026-10-02T11:00:00Z'});latest.items[0].results[1].done=false;
 assert.equal(progressionProposal(item(),'p',feed([session(),latest])).weight,null);
 latest.items[0].exerciseId='bench';latest.items[0].swappedFrom='goblet';
 assert.equal(progressionProposal(item(),'p',feed([session(),latest])).weight,null);
});
test('pain at every timing and changed prescriptions suppress suggestions',()=>{
 for(const patch of [{before:2},{after:1},{followup:{pain:3}}])assert.equal(progressionProposal(item(),'p',feed([session(patch)])).weight,null);
 const s=session();s.items[0].results[0].painDuring=2;assert.equal(progressionProposal(item(),'p',feed([s])).weight,null);
 for(const patch of [{sets:3},{reps:8},{targetRpe:9},{unit:'seconds'}])assert.equal(progressionProposal({...item(),...patch},'p',feed([session()])).weight,null);
});
test('RIR is compared canonically and changing display scale keeps the same recommendation',()=>{
 assert.equal(progressionProposal({...item(),effortScale:'rir'},'p',feed([session()])).weight,102.5);
 const s=session();s.items[0].results[0].weight=90;assert.equal(progressionProposal(item(),'p',feed([s])).weight,null);
});
test('approved revision carries proposed load to the next workout and preserves prior snapshots',async t=>{
 const f=platform(t);await f.connect();const p={id:randomUUID(),title:'תוכנית מקור',items:[item()]};await f.care.assign(coach,client.userId,p);
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 for(const setIndex of [0,1])s=await f.training.patch(client.userId,{action:'set',id:s.id,version:s.version,exerciseId:'goblet',setIndex,done:true,amount:5,weight:100,actualRpe:7});
 s=await f.training.patch(client.userId,{action:'finish',id:s.id,version:s.version,after:0});
 const proposal=progressionProposal(p.items[0],p.id,await f.training.feed(client.userId));assert.equal(proposal.weight,102.5);
 const revision={id:randomUUID(),revisionOf:p.id,title:'התקדמות מאושרת',items:[{...p.items[0],weight:proposal.weight}]};
 assert.equal((await f.training.getPlan(client.userId))[0].weight,100);
 await assert.rejects(()=>f.care.assign(client,client.userId,revision));
 await f.care.assign(coach,client.userId,revision);
 const next=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 assert.equal(next.programId,revision.id);assert.equal(next.items[0].results[0].weight,102.5);
 assert.equal((await f.training.feed(client.userId)).history[0].items[0].results[0].weight,100);
});

test('a retained draft slot never transfers progression from the replaced exercise',()=>{
 const original={...item(),occurrenceId:'stable-slot'},past=session();past.items[0].occurrenceId='stable-slot';
 const replacement=substituteProgramExercise(original,exercises.find(e=>e.id==='bench'));
 assert.equal(progressionProposal(replacement,'p',feed([past])).weight,null);
 assert.equal(progressionProposal({...replacement,weight:40,weightUnspecified:false},'p',feed([past])).weight,null);
 assert.equal(progressionProposal({...original,weight:0,weightUnspecified:true},'p',feed([past])).weight,null);
});
test('legacy load proposal rejects changed per-set effort and rep prescriptions',()=>{
 const s=session();
 assert.equal(progressionProposal({...item(),targetRpes:[7,9]},'p',feed([s])).weight,null);
 assert.equal(progressionProposal({...item(),setReps:[{min:4,max:6},{min:4,max:6}]},'p',feed([s])).weight,null);
});
test('legacy proposal uses latest performed workout and never retrospective upload order',()=>{
 const old=session({id:'old',finishedAt:'2026-12-01T11:00:00Z',retrospective:{date:'2026-09-01',performedAt:null}}),recent=session({id:'recent',finishedAt:'2026-10-02T11:00:00Z'});recent.items[0].results[0].done=false;
 assert.equal(progressionProposal(item(),'p',feed([old,recent])).weight,null);
});
test('legacy proposal blocks changed side, source units and custom definition snapshots',()=>{
 const s=session();s.items[0].side='left';assert.equal(progressionProposal({...item(),side:'right'},'p',feed([s])).weight,null);
 const pounds=session();pounds.items[0].load={basis:'total',sourceUnit:'lb',sourceValue:220.46226218};assert.equal(progressionProposal({...item(),load:{basis:'total',sourceUnit:'kg',sourceValue:100}},'p',feed([pounds])).weight,null);
 const custom=session();custom.items[0].customExercise={id:'custom',name:'Old'};assert.equal(progressionProposal({...item(),customExercise:{id:'custom',name:'New'}},'p',feed([custom])).weight,null);
});
test('legacy proposal blocks ambiguous latest date-only exposure and labels performed date',()=>{
 const unknown=session({id:'a',finishedAt:'2026-12-01T11:00:00Z',retrospective:{date:'2026-10-01',performedAt:null}}),known=session({id:'b'});
 assert.equal(progressionProposal(item(),'p',feed([unknown,known])).weight,null);
 assert.equal(progressionProposal(item(),'p',feed([unknown])).finishedAt,'2026-10-01');
});

for(const [ranges,amounts,expected] of [
 [[ [8,8],[10,10] ],[8,8],97.5],
 [[ [10,10],[8,8] ],[10,8],102.5],
 [[ [6,8],[8,10] ],[8,9],100],
 [[ [6,8],[8,10] ],[8,10],102.5],
 [[ [8,8],[12,12] ],[8,8],null],
])test('next workout compares each set with '+JSON.stringify(ranges)+' after '+amounts,()=>{
 const plan={...item(),reps:ranges[0][0],setReps:ranges.map(([min,max])=>({min,max}))};
 const source={...plan,results:amounts.map(amount=>({done:true,weight:100,amount,actualRpe:7}))};
 const s=session({items:[source]}),before=structuredClone(s);
 assert.equal(nextLoad(source,s).weight,expected);
 assert.equal(progressionProposal(plan,'p',feed([s])).weight,expected);
 assert.deepEqual(s,before);
});

test('a range held short of its top preserves the exact manual load',()=>{
 const s=session(),i=s.items[0];
 i.repsMax=7;
 i.results.forEach(r=>Object.assign(r,{weight:82.125,weightSource:'manual'}));
 assert.equal(nextLoad(i,s).weight,82.125);
});

test('coach and progress agree on per-set targets after import, save and reload',async t=>{
 const {detectImportColumns,extractImportRows,finalizeImport}=await import('../lib/program-import.ts');
 const {programItemsForWrite}=await import('../lib/custom-exercise-types.ts');
 const sheet={name:'SYNTHETIC',rows:[['Exercise','Sets','Reps','Weight','RPE','Notes'],['Leg Press','2','8,10','100','8,9','']].map(row=>row.map(value=>({value})))};
 const d=detectImportColumns(sheet),items=finalizeImport(extractImportRows(sheet,d.header,d.mapping));
 assert.equal(items[0].targetRpe,null);
 assert.deepEqual(items[0].targetRpes,[8,9]);
 const f=platform(t);await f.connect();
 const id=randomUUID();
 await f.care.assign(coach,client.userId,{id,title:'Synthetic',items:programItemsForWrite(items)});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),dayId:'1',before:0});
 for(const setIndex of [0,1])s=await f.training.patch(client.userId,{action:'set',id:s.id,version:s.version,exerciseId:items[0].exerciseId,setIndex,done:true,amount:8,weight:100,actualRpe:7+setIndex});
 await f.training.patch(client.userId,{action:'finish',id:s.id,version:s.version,after:0});
 const saved=await f.training.feed(client.userId),past=saved.history[0];
 assert.equal(progressionProposal(items[0],id,saved).weight,97.5);
 assert.equal(nextLoad(past.items[0],past).weight,97.5);
 assert.equal((await f.training.getPlan(client.userId))[0].weight,100);
});

test('rounding after a missed set cannot suggest an increase or a zero load',()=>{
 for(const weight of [0.1,0.9]){
  const i=session().items[0];
  i.setReps=[{min:5,max:5},{min:8,max:8}];
  i.results.forEach(r=>r.weight=weight);
  const proposal=nextLoad(i,session());
  assert.equal(proposal.weight,weight);
  assert.match(proposal.text,/אותו עומס/);
 }
});

test('a missing or unsupported individual effort target blocks both proposals',()=>{
 for(const target of [null,5,11]){
  const plan={...item(),targetRpes:[8,target]},s=session();
  Object.assign(s.items[0],plan);
  assert.equal(nextLoad(s.items[0],s).weight,null);
  assert.equal(progressionProposal(plan,'p',feed([s])).weight,null);
 }
});

test('equally timed workouts with opposite results cannot select a coach proposal by ID',()=>{
 const a=session({id:'a'}),b=session({id:'b'});
 b.items[0].results.forEach(r=>r.actualRpe=9);
 for(const history of [[a,b],[b,a]]){
  const proposal=progressionProposal(item(),'p',feed(history));
  assert.equal(proposal.weight,null);
  assert.equal(proposal.sourceId,null);
 }
});

test('a completed session needs an explicit post-workout pain report before suggesting a load',()=>{
 for(const reps of [5,15]){
  const i={...item(),reps},s=session({after:null});
  const source=s.items[0];
  source.reps=reps;
  source.results.forEach(r=>r.amount=reps);
  const check=expected=>{
   const snapshot=structuredClone(s);
   assert.equal(nextLoad(source,s).weight,expected);
   assert.equal(progressionProposal(i,'p',feed([s])).weight,expected);
   assert.deepEqual(s,snapshot);
  };
  check(null);
  assert.match(nextLoad(source,s).text,/חסר דיווח על רמת הכאב אחרי/);
  s.after=0;
  check(reps===5?102.5:101.25);
  s.after=null;
  source.results[1].actualRpe=9;
  check(null);
  s.after=0;
  check(reps===5?97.5:98.75);
  s.after=2;
  check(null);
 }
});

test('correcting a missing post-workout score updates a past workout without duplicating history',async t=>{
 const {retrospectiveWorkoutStore}=await import('../lib/retrospective-workout-store.ts');
 const f=platform(t);await f.connect();
 const owner=client.userId,id=randomUUID();
 await f.care.assign(coach,owner,{id,title:'Synthetic',items:[{...item(),targetRpes:[8,8]}]});
 const store=retrospectiveWorkoutStore(f.db),ctx=await store.load(owner);
 const saved=await store.submit(owner,{
  requestId:randomUUID(),version:0,source:'program',programToken:ctx.programToken,programId:ctx.programId,
  dayId:'1',date:'2026-10-20',before:0,after:null,durationMinutes:null,note:'',
  exercises:[{id:randomUUID(),exerciseId:'goblet',name:'',sourceOccurrenceId:ctx.plan[0].occurrenceId,sets:session().items[0].results}],
 });
 for(const [after,expected] of [[null,null],[0,102.5],[1,null],[null,null]]){
  const current=await store.loadEntry(owner,saved.id);
  if(current.draft.after!==after)await store.correct(owner,{...current.draft,after});
  const feed=await f.training.feed(owner);
  assert.equal(feed.history.length,1);
  const past=feed.history[0];
  assert.equal(past.id,saved.id);
  assert.equal(past.after,after);
  assert.equal(nextLoad(past.items[0],past).weight,expected);
  assert.equal(progressionProposal(ctx.plan[0],id,feed).weight,expected);
  assert.deepEqual(past.items[0].results.map(r=>[r.weight,r.actualRpe]),[[100,7],[100,7]]);
 }
 assert.equal((await f.training.getPlan(owner))[0].weight,100);
});

test('a shared target matches equivalent per-set targets after a retrospective correction',async()=>{
 const {openingSetLoad}=await import('../lib/set-load.ts');
 const {compatible}=await import('../lib/session-opening-load.ts');
 const {parseRetrospectiveWorkout}=await import('../lib/retrospective-workout.ts');
 const plan={...item(),occurrenceId:'a',restSeconds:120};
 const current={...plan,results:session().items[0].results.map(r=>({...r,done:false,actualRpe:null}))};
 const draft={requestId:randomUUID(),version:0,source:'program',dayId:'1',date:'2026-10-20',before:0,after:0,note:'',
  exercises:[{id:randomUUID(),exerciseId:'goblet',sourceOccurrenceId:'a',name:'',sets:session().items[0].results}]};
 for(const [effort,expected] of [[7,102.5],[8,100],[9,97.5]]){
  draft.exercises[0].sets[1].actualRpe=effort;
  const {items}=parseRetrospectiveWorkout(draft,[plan],new Date('2026-10-21T11:00:00Z'));
  const past=session({items,retrospective:{date:draft.date,performedAt:null}});
  const before=structuredClone({plan,past});
  assert.deepEqual(items[0].targetRpes,[8,8]);
  assert.equal(nextLoad(items[0],past).weight,expected);
  assert.equal(progressionProposal(plan,'p',feed([past])).weight,expected);
  assert.equal(openingSetLoad(current,[past]).weight,expected);
  assert.equal(compatible(current,items[0]),true);
  assert.deepEqual({plan,past},before);
 }
});

test('a changed rest interval or individual target invalidates the historical load',async()=>{
 const {openingSetLoad}=await import('../lib/set-load.ts');
 const {compatible}=await import('../lib/session-opening-load.ts');
 for(const [restSeconds,change] of [[120,{restSeconds:30}],[120,{restSeconds:null}],[undefined,{restSeconds:0}],
  [0,{restSeconds:undefined}],[120,{targetRpes:[8,7]}],[120,{targetRpes:[null,8]}],[120,{targetRpes:[8]}]]){
  const past=session(),source=past.items[0];
  source.restSeconds=restSeconds;
  const edited={...source,...change};
  assert.equal(progressionProposal(edited,'p',feed([past])).weight,null);
  assert.equal(openingSetLoad(edited,[past]).weight,null);
  assert.equal(compatible(edited,source),false);
 }
 const past=session();
 const current={...past.items[0],restSeconds:null,targetRpes:[8,8],effortScale:'rir'};
 assert.equal(progressionProposal(current,'p',feed([past])).weight,102.5);
 assert.equal(openingSetLoad(current,[past]).weight,102.5);
 assert.equal(compatible(current,past.items[0]),true);
});

test('coach proposal follows corrected history for a single prescribed target without changing the plan',async t=>{
 const {retrospectiveWorkoutStore}=await import('../lib/retrospective-workout-store.ts');
 const f=platform(t);await f.connect();
 const owner=client.userId,id=randomUUID();
 await f.care.assign(coach,owner,{id,title:'Synthetic',items:[{...item(),restSeconds:120}]});
 const store=retrospectiveWorkoutStore(f.db),ctx=await store.load(owner);
 const saved=await store.submit(owner,{
  requestId:randomUUID(),version:0,source:'program',programToken:ctx.programToken,programId:ctx.programId,
  dayId:'1',date:'2026-10-20',before:0,after:0,durationMinutes:null,note:'',
  exercises:[{id:randomUUID(),exerciseId:'goblet',name:'',sourceOccurrenceId:ctx.plan[0].occurrenceId,sets:session().items[0].results}],
 });
 for(const [actual,weight] of [[7,102.5],[9,97.5]]){
  const {draft}=await store.loadEntry(owner,saved.id);
  if(actual===9){
   draft.exercises[0].sets[1].actualRpe=actual;
   await store.correct(owner,draft);
  }
  const reloaded=await f.training.feed(owner);
  assert.deepEqual(reloaded.history.map(s=>s.id),[saved.id]);
  assert.equal(reloaded.history[0].items[0].results[1].actualRpe,actual);
  assert.equal(progressionProposal(ctx.plan[0],id,reloaded).weight,weight);
  assert.equal(progressionProposal({...ctx.plan[0],restSeconds:30},id,reloaded).weight,null);
 }
 const [plan]=await f.training.getPlan(owner);
 assert.deepEqual([plan.weight,plan.restSeconds,plan.targetRpe],[100,120,8]);
});
