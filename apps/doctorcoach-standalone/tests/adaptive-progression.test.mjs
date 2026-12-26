import test from 'node:test';
import assert from 'node:assert/strict';
import {nextSetRecommendation} from '../lib/training-recommendation.ts';
import {adaptiveProgression} from '../lib/adaptive-progression.ts';
import {progressionProposal} from '../lib/program-progression.ts';
import {defaultPrescription,parsePlanItem,updateWarmupSet} from '../lib/training.ts';
const item=()=>({...defaultPrescription('goblet'),dayId:'1',sets:2,reps:5,repsMax:8,weight:100,targetRpe:8});
const session=(id='s',amount=8)=>({id,programId:'p',status:'completed',startedAt:'2026-10-01',finishedAt:'2026-10-02',before:0,after:0,items:[{...item(),name:'test',results:[0,1].map(()=>({done:true,weight:100,amount,actualRpe:7}))}]});
const feed=(history)=>({active:null,history,stats:{total:history.length,week:0,sets:0}});
test('next-set explanation distinguishes bounded delta from model delta',()=>{
 const i=session().items[0];i.results[1]={done:false,weight:100,amount:5,actualRpe:null};
 const result=nextSetRecommendation(i,0,{before:0,after:null},2.5);
 assert.equal(result.weight,105);assert.equal(result.deltaKg,5);assert.equal(result.deltaPercent,5);
 assert.ok(result.rawDeltaPercent>5);assert.equal(result.uncertainty,'heuristic');assert.ok(result.constraints.includes('max-change-5-percent'));
});
test('pain and unsupported equipment produce no actionable recommendation',()=>{
 const i=session().items[0];i.results[1].done=false;
 assert.equal(nextSetRecommendation(i,0,{before:1,after:null}).status,'blocked');
 assert.equal(nextSetRecommendation(i,0,{before:0,after:null},3).status,'blocked');
});
test('double progression requires coach selected repeated evidence and changes drafts only',()=>{
 const i=item(),history=[session('a'),session('b')],before=JSON.stringify({i,history});
 const policy={strategy:'double',requiredSessions:2,loadStep:2.5};
 assert.equal(adaptiveProgression(i,'p',feed(history.slice(0,1)),policy).patch,null);
 const result=adaptiveProgression(i,'p',feed(history),policy);
 assert.deepEqual(result.patch,{weight:102.5,reps:5});assert.equal(result.sourceIds.length,2);
 assert.equal(JSON.stringify({i,history}),before);
});
test('rep progression stays within coach range and pain blocks historical progression',()=>{
 const i=item(),s=session('a',6),policy={strategy:'reps',requiredSessions:1,loadStep:2.5};
 assert.deepEqual(adaptiveProgression(i,'p',feed([s]),policy).patch,{reps:6});
 s.items[0].results[0].painDuring=1;
 assert.equal(adaptiveProgression(i,'p',feed([s]),policy).patch,null);
});
test('changed effort targets and incomplete latest exposure block progression',()=>{
 const s=session(),policy={strategy:'load',requiredSessions:1,loadStep:2.5};
 s.items[0].targetRpes=[7,9];
 assert.equal(adaptiveProgression(item(),'p',feed([s]),policy).patch,null);
 delete s.items[0].targetRpes;s.items[0].results[1].done=false;
 assert.equal(adaptiveProgression(item(),'p',feed([s]),policy).patch,null);
});
test('RPE policy changes only a draft target, and load policy requires available conservative step',()=>{
 const i=item(),f=feed([session()]);
 assert.deepEqual(adaptiveProgression(i,'p',f,{strategy:'rpe',requiredSessions:1,loadStep:2.5}).patch,{targetRpe:8.5});
 assert.deepEqual(adaptiveProgression(i,'p',f,{strategy:'load',requiredSessions:1,loadStep:2.5}).patch,{weight:102.5});
 assert.equal(adaptiveProgression(i,'p',f,{strategy:'load',requiredSessions:1,loadStep:10}).patch,null);
});
test('unknown pain, substituted exposure and per-side loads never create draft actions',()=>{
 const policy={strategy:'double',requiredSessions:1,loadStep:2.5};
 for(const edit of [s=>s.before=null,s=>s.items[0].swappedFrom='goblet',s=>s.items[0].load={basis:'per-side'},s=>s.items[0].results[0].actualRpe=NaN]){
  const s=session();edit(s);assert.equal(adaptiveProgression(item(),'p',feed([s]),policy).patch,null);
 }
});
test('assisted machine load and invalid coach steps never create progression drafts',()=>{
 const s=session(),i={...item(),exerciseId:'assisted-pull-up'};s.items[0].exerciseId=i.exerciseId;
 assert.equal(adaptiveProgression(i,'p',feed([s]),{strategy:'load',requiredSessions:1,loadStep:2.5}).patch,null);
 for(const loadStep of [NaN,Infinity,0,-1,undefined])assert.equal(adaptiveProgression(item(),'p',feed([session()]),{strategy:'load',requiredSessions:1,loadStep}).patch,null);
});
import {recommendationExplanation} from '../lib/training-recommendation.ts';
test('explanation uses edited source weight rather than persisted set weight',()=>{
 const i=session().items[0],suggestion={weight:62.5,calculatedWeight:66.7,relativePercent:11.1,text:'preview',estimate:130};
 const explanation=recommendationExplanation(i,0,suggestion,60);
 assert.equal(explanation.deltaKg,2.5);assert.equal(explanation.deltaPercent,4.2);
});
test('adaptive progression uses performed date rather than retrospective upload date',()=>{
 const old=session('old-performed'),recent=session('recent-performed');
 old.finishedAt='2026-12-01T11:00:00Z';old.retrospective={date:'2026-09-01',performedAt:null,recordedAt:'2026-12-01T11:00:00Z'};
 recent.finishedAt='2026-10-02T11:00:00Z';recent.items[0].results[0].done=false;
 assert.equal(adaptiveProgression(item(),'p',feed([old,recent]),{strategy:'load',requiredSessions:1,loadStep:2.5}).patch,null);
});
test('changing side or load source unit cannot reuse prior progression evidence',()=>{
 const policy={strategy:'load',requiredSessions:1,loadStep:2.5};
 const s=session();s.items[0].side='left';
 assert.equal(adaptiveProgression({...item(),side:'right'},'p',feed([s]),policy).patch,null);
 const pounds=session();pounds.items[0].load={sourceUnit:'lb',sourceValue:220.46226218,basis:'total'};
 assert.equal(adaptiveProgression({...item(),load:{sourceUnit:'kg',sourceValue:100,basis:'total'}},'p',feed([pounds]),policy).patch,null);
});
test('same-day date-only evidence cannot claim latest exposure from upload time',()=>{
 const old=session('z-unknown'),known=session('a-known');
 old.finishedAt='2026-12-01T11:00:00Z';old.retrospective={date:'2026-10-02',performedAt:null};
 known.finishedAt='2026-10-02T11:00:00Z';known.items[0].results[0].done=false;
 assert.equal(adaptiveProgression(item(),'p',feed([old,known]),{strategy:'load',requiredSessions:1,loadStep:2.5}).patch,null);
});

test('a policy cannot split equal timestamps by ID when choosing source workouts',()=>{
 const a=session('a'),b=session('b');
 a.finishedAt='2026-10-02T10:00:00Z';
 b.finishedAt='2026-10-02T13:00:00+03:00';
 const policy={strategy:'load',requiredSessions:1,loadStep:2.5};
 assert.equal(adaptiveProgression(item(),'p',feed([a,b]),policy).patch,null);
 assert.deepEqual(adaptiveProgression(item(),'p',feed([a,b]),{...policy,requiredSessions:2}).patch,{weight:102.5});
});

for(const strategy of ['load','double','reps','rpe']){
 test(strategy+' coach draft respects warm-up pain on the same or another exercise',()=>{
  const policy={strategy,requiredSessions:2,loadStep:2.5};
  for(const other of [false,true])for(const older of [false,true]){
   const recent=session('recent'),prior=session('prior');
   prior.startedAt='2026-09-20';prior.finishedAt='2026-09-21';
   const source=older?prior:recent;
   if(other)source.items.push({...session().items[0],exerciseId:'bench'});
   const exercise=source.items.at(-1);
   exercise.warmupSets=[{amount:5,weight:40}];
   exercise.warmupResults=[{done:false,amount:5,weight:40}];
   const plan=item(),history=feed([prior,recent]);
   const propose=()=>adaptiveProgression(plan,'p',history,policy);
   const initial=propose().patch;
   assert.ok(initial);
   const report=painDuring=>{
    source.items=updateWarmupSet(source.items,{exerciseId:exercise.exerciseId,setIndex:0,
     done:true,amount:5,weight:40,painDuring});
   };
   report(4);
   const snapshot=structuredClone({plan,history});
   assert.equal(progressionProposal(plan,'p',feed([source])).weight,null);
   const blocked=propose();
   assert.equal(blocked.patch,null);
   assert.match(blocked.reason,/כאב/);
   assert.deepEqual({plan,history},snapshot);
   report(0);
   assert.deepEqual(propose().patch,initial);
  }
 });
}

test('only supporting workouts count and an invalid positive score cannot clear a hold',()=>{
 const recent=session('recent'),prior=session('prior');
 prior.startedAt='2026-09-20';prior.finishedAt='2026-09-21';
 prior.items[0].warmupResults=[{done:true,amount:5,weight:40,painDuring:4}];
 const policy={strategy:'load',requiredSessions:1,loadStep:2.5};
 const propose=()=>adaptiveProgression(item(),'p',feed([prior,recent]),policy).patch;
 assert.deepEqual(propose(),{weight:102.5});
 recent.items[0].results[0].painDuring=11;
 assert.equal(propose(),null);
});

for(const strategy of ['load','double','reps','rpe']){
 test(strategy+' policy matches shared and expanded targets after a history correction',()=>{
  const policy={strategy,requiredSessions:2,loadStep:2.5};
  const plan={...item(),restSeconds:120};
  const rows=[session('first'),session('second')];
  for(const s of rows)s.items[0].restSeconds=120;
  const propose=()=>adaptiveProgression(plan,'p',feed(rows),policy).patch;
  const expected=propose();
  assert.ok(expected);
  for(const s of rows){
   Object.assign(s.items[0],{targetRpes:[8,8],effortScale:'rir'});
   const snapshot=structuredClone({plan,rows});
   assert.deepEqual(propose(),expected);
   assert.deepEqual({plan,rows},snapshot);
   s.items[0].targetRpes[1]=7.5;
   assert.equal(propose(),null);
   s.items[0].targetRpes[1]=8;
   s.items[0].results[1].actualRpe=9;
   assert.equal(propose(),null);
   s.items[0].results[1].actualRpe=7;
   assert.deepEqual(propose(),expected);
  }
 });
 test(strategy+' policy rejects a changed rest interval in any supporting workout',()=>{
  const policy={strategy,requiredSessions:2,loadStep:2.5};
  for(const restSeconds of [0,30,undefined]){
   const plan={...item(),restSeconds};
   const rows=[session('first'),session('second')];
   for(const s of rows)s.items[0].restSeconds=restSeconds;
   for(const s of rows){
    s.items[0].restSeconds=restSeconds===undefined?0:120;
    assert.equal(adaptiveProgression(plan,'p',feed(rows),policy).patch,null);
    s.items[0].restSeconds=restSeconds;
    assert.ok(adaptiveProgression(plan,'p',feed(rows),policy).patch);
   }
  }
 });
}

test('an explicit blank target never inherits the shared RPE when choosing a coach patch',()=>{
 for(const strategy of ['load','double','reps','rpe']){
  const policy={strategy,requiredSessions:1,loadStep:2.5};
  const row=session();
  const plan=parsePlanItem({...item(),targetRpes:[8,null]});
  Object.assign(row.items[0],plan);
  assert.equal(progressionProposal(plan,'p',feed([row])).weight,null);
  assert.equal(adaptiveProgression(plan,'p',feed([row]),policy).patch,null);
  plan.targetRpes=row.items[0].targetRpes=[8];
  assert.equal(adaptiveProgression(plan,'p',feed([row]),policy).patch,null);
 }
});

test('set-specific targets work without a shared value and stay separate from actual effort',()=>{
 const plan=parsePlanItem({...item(),targetRpe:null,targetRpes:[8,8.5]});
 const row=session();
 Object.assign(row.items[0],plan);
 const propose=strategy=>adaptiveProgression(plan,'p',feed([row]),{strategy,requiredSessions:1,loadStep:2.5}).patch;
 assert.deepEqual(propose('load'),{weight:102.5});
 assert.equal(propose('rpe'),null);
 row.items[0].results[1].actualRpe=8;
 assert.equal(propose('load'),null);
 assert.deepEqual(propose('reps'),{reps:6});
 row.items[0].results[1].actualRpe=7.5;
 assert.deepEqual(propose('load'),{weight:102.5});
 assert.deepEqual(plan.targetRpes,[8,8.5]);
});

for(const strategy of ['load','double']){
 const policy={strategy,requiredSessions:2,loadStep:2.5};
 const propose=(plan,rows,step=policy.loadStep)=>adaptiveProgression(plan,'p',feed(rows),{...policy,loadStep:step}).patch;
 const cases=(reps,efforts)=>{
  const plan={...item(),sets:efforts.length,reps,repsMax:reps};
  const rows=['a','b'].map(id=>{
   const row=session(id,reps);
   row.items[0]={...row.items[0],...plan,results:efforts.map(actualRpe=>({done:true,weight:100,amount:reps,actualRpe}))};
   return row;
  });
  return {plan,rows};
 };

 test(strategy+' withholds an increase after effort rises twice in either supporting workout',()=>{
  for(const reps of [8,12]){
   const {plan,rows}=cases(reps,[6,6,6]);
   for(const row of rows){
    const sets=row.items[0].results;
    sets[1].actualRpe=6.5;
    sets[2].actualRpe=7;
    const before=structuredClone({plan,rows});
    assert.equal(progressionProposal(plan,'p',feed([row])).weight,100);
    assert.equal(propose(plan,rows,1),null);
    assert.deepEqual({plan,rows},before);
    sets[1].actualRpe=6;
    assert.equal(propose(plan,rows,1).weight,101);
   }
  }
 });

 test(strategy+' does not increase load beyond the supported high-rep range',()=>{
  for(const reps of [21,35,36,100]){
   const {plan,rows}=cases(reps,[6,6]);
   assert.equal(propose(plan,rows,1),null);
  }
 });

 test(strategy+' only compares identical high-rep counts',()=>{
  const {plan,rows}=cases(12,[6,6]);
  rows[1].items[0].results[0].amount=13;
  assert.equal(propose(plan,rows),null);
  rows[1].items[0].results[0].amount=12;
  plan.reps=10;
  for(const row of rows)row.items[0].reps=10;
  assert.equal(propose(plan,rows),null);
  const low=cases(8,[6,6]);
  low.rows[0].items[0].results[1].amount=11;
  assert.equal(propose(low.plan,low.rows),null);
 });

 test(strategy+' respects the smallest high-rep allowance without replacing the selected equipment step',()=>{
  for(const reps of [11,20]){
   const {plan,rows}=cases(reps,[6,6]);
   assert.equal(propose(plan,rows).weight,102.5);
   assert.equal(propose(plan,rows,2.51),null);
   rows[0].items[0].results[1].actualRpe=7;
   assert.equal(propose(plan,rows),null);
   assert.equal(propose(plan,rows,1.25).weight,101.25);
  }
  const low=cases(10,[6,6]);
  assert.equal(propose(low.plan,low.rows,5).weight,105);
 });
}

test('a planned effort ramp and a reps-only draft stay distinct from a load increase',()=>{
 const plan={...item(),sets:3,targetRpes:[7,7.5,8]};
 const row=session();
 row.items[0]={...row.items[0],...plan,results:[6,6.5,7].map(actualRpe=>({done:true,weight:100,amount:8,actualRpe}))};
 const propose=strategy=>adaptiveProgression(plan,'p',feed([row]),{strategy,requiredSessions:1,loadStep:2.5}).patch;
 assert.deepEqual(propose('load'),{weight:102.5});
 plan.targetRpes=row.items[0].targetRpes=[8,8,8];
 assert.equal(propose('load'),null);
 assert.deepEqual(propose('reps'),{reps:6});
 for(const set of row.items[0].results)set.amount=6;
 assert.deepEqual(propose('double'),{reps:6});
});
