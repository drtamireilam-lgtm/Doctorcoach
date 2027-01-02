import test from 'node:test';
import assert from 'node:assert/strict';
import {automaticLoadAfterEdit,nextSetLoad} from '../lib/set-load.ts';
import {duringPain} from '../lib/workout-context.ts';
import {parseSetDictation} from '../lib/set-dictation.ts';
import {defaultPrescription,updateSet,targetRpeForSet} from '../lib/training.ts';
import {queuedLoadStep,hasWorkoutRows,queuedSetUnits,serverSetForQueue,prepareQueuedSet,matchQueuedSet,queuedSetPayload,localQueueMatch,localWorkoutView,reconcileWorkoutQueue,validQueuedSet} from '../lib/workout-sync.ts';
const item={...defaultPrescription('bench'),occurrenceId:'slot',name:'Synthetic',sets:3,results:Array.from({length:3},()=>({done:false,amount:8,weight:20,actualRpe:null}))};
const session={id:'session',status:'active',planMode:'self',programId:null,items:[item],before:0,after:null,version:1,plannedSets:3,completedSets:0,startedAt:'2026-12-02T10:00:00Z',finishedAt:null};
const action=(i=0,patch={})=>({action:'set',exerciseId:'bench',occurrenceId:'slot',setIndex:i,done:true,amount:8,weight:30,actualRpe:7,weightSource:'manual',targetRpe:targetRpeForSet(item,i),...patch});
const q=(i=0,p={})=>prepareQueuedSet('owner',session,action(i,p));
function apply(s,p){return {...s,version:s.version+1,items:updateSet(s.items,p)};}
function finished(s,completedSets=1){
 return {...s,status:'completed',after:0,finishedAt:'2026-12-02T10:30:00Z',completedSets};
}
test('local display completes multiple sets without mutating confirmed history or server version',()=>{
 const a=q(),b=q(1,{weight:32});const projected=localWorkoutView(session,'owner',[a,b]);
 assert.equal(projected.completedSets,2);assert.equal(projected.items[0].results[1].weight,32);assert.equal(projected.version,1);assert.equal(session.items[0].results[0].done,false);
 assert.equal(localWorkoutView(session,'other',[a]),session);assert.equal(localWorkoutView(null,'owner',[a]),null);
});
test('replay is exact occurrence, current version, no automatic load transfer, sequential and acknowledged once',async()=>{
 const entries=[q(),q(1,{weight:32})];let server=session,writes=[],acks=[];
 const result=await reconcileWorkoutQueue('owner',session,[],entries,async p=>{writes.push(p);assert.equal(p.version,server.version);assert.equal(p.autoNextLoad,false);server=apply(server,p);return server;},async x=>{acks.push(x.key);return true;});
 assert.deepEqual(writes.map(p=>p.version),[1,2]);assert.equal(acks.length,2);assert.equal(result.remaining.length,0);assert.equal(result.session.version,3);
 assert.equal(server.items[0].results[1].weight,32);
});
for(const [field,value] of [['before',0],['startedAt','2026-12-02T09:00:00Z']]){
 test('queued workout start protects a mixed legacy batch after reload: '+field,async()=>{
  const original={...session,before:3};
  const legacy=prepareQueuedSet('owner',original,action());
  delete legacy.start;
  const entry=prepareQueuedSet('owner',original,action(1,{actualRpe:6,autoNextLoad:true,step:0}),[legacy]);
  const entries=structuredClone([legacy,entry]);
  const changed={...original,[field]:value};
  const saved=finished(apply(apply(original,action()),action(1,{actualRpe:6})),2);
  let writes=0,acks=0;
  const replay=(active,history)=>reconcileWorkoutQueue('owner',active,history,entries,
   async (p,current)=>{writes++;return apply(current,p);},async()=>{acks++;return true;});
  const open=await replay(changed,[]);
  assert.deepEqual([writes,acks],[0,0]);
  assert.equal(open.session,null);
  assert.deepEqual(open.remaining,entries);
  assert.equal(matchQueuedSet(entry,'owner',changed),'conflict');
  const closed=await replay(null,[{...saved,[field]:value}]);
  assert.deepEqual(closed.remaining,entries);
  assert.equal(acks,0);
  assert.deepEqual((await replay(null,[saved])).remaining,[]);
  assert.deepEqual([writes,acks],[0,2]);
  assert.equal(matchQueuedSet(legacy,'owner',original),'pending');
  assert.deepEqual(queuedSetPayload(entry,original,true),queuedSetPayload({...entry,start:undefined},original,true));
  assert.equal(queuedSetPayload(entry,changed,true).autoNextLoad,false);
 });
}
test('lost success response is acknowledged on fresh read without duplicate write',async()=>{
 const entry=q();let server=session,writes=0;
 const attempt=await reconcileWorkoutQueue('owner',session,[],[entry],async p=>{writes++;server=apply(server,p);throw Error('lost response');},async()=>true);
 assert.equal(attempt.remaining.length,1);
 const next=await reconcileWorkoutQueue('owner',server,[],attempt.remaining,async()=>{throw Error('duplicate');},async()=>true);
 assert.equal(writes,1);assert.equal(next.remaining.length,0);assert.equal(next.acknowledged.length,1);
});
test('a spoken timed hold survives a lost receipt in its original unit exactly once',async()=>{
 for(const [text,unit,amount] of [
  ['עשיתי 12.5 קילו לדקה וחצי ב-RPE 7','seconds',90],
  ['I did 12.5 kg for a minute at RIR 3','minutes',1],
 ]){
  const report=parseSetDictation(text,{unit,displayUnit:'kg'});
  assert.equal(report.ok,true,text);
  const timed={...item,unit,targetRpe:8,results:item.results.map(r=>({...r,amount:1}))};
  let server={...session,items:[timed]},writes=0;
  const entry=prepareQueuedSet('owner',server,action(0,{...report.values,targetRpe:8}));
  const local=localWorkoutView(server,'owner',[entry]);
  const attempt=await reconcileWorkoutQueue('owner',server,[],[entry],async p=>{
   writes++;server=apply(server,p);throw Error('lost response');
  },async()=>true);
  assert.equal(attempt.remaining.length,1);
  const retry=await reconcileWorkoutQueue('owner',server,[],attempt.remaining,async()=>{writes++;throw Error('duplicate');},async()=>true);
  assert.equal(writes,1);
  assert.equal(retry.remaining.length,0);
  assert.equal(retry.acknowledged.length,1);
  for(const view of [local,server]){
   const row=view.items[0],result=row.results[0];
   assert.deepEqual([row.unit,result.amount,result.weight,result.actualRpe,row.targetRpe,result.done],[unit,amount,12.5,7,8,true]);
  }
 }
});
test('conflicting values, different owner, replacement occurrence, changed prescription and closed workouts do not overwrite',async()=>{
 const entry=q();
 const changed=apply(session,action(0,{weight:50}));
 for(const [owner,s] of [['other',session],['owner',changed],['owner',{...session,items:[{...item,exerciseId:'goblet'}]}],['owner',{...session,items:[{...item,effortScale:'rir'}]}],['owner',{...session,status:'completed'}]]){
  assert.equal(matchQueuedSet(entry,owner,s),'conflict');
  assert.equal(localWorkoutView(s,owner,[entry]),s);
  const r=await reconcileWorkoutQueue(owner,s,[],[entry],async()=>{throw Error('forbidden');},async()=>{throw Error('forbidden');});
  assert.equal(r.remaining.length,1);assert.equal(r.conflicts.length,1);
 }
});
test('authorization or version failure preserves queue and stops further attempts; CAS mismatch cannot remove newer edit',async()=>{
 const entries=[q(),q(1)];let writes=0;
 const r=await reconcileWorkoutQueue('owner',session,[],entries,async()=>{writes++;throw Error('403');},async()=>true);
 assert.equal(writes,1);assert.equal(r.remaining.length,2);
 const success=apply(session,action());
 const newer=await reconcileWorkoutQueue('owner',success,[],[entries[0]],async()=>{throw Error('duplicate');},async()=>false);
 assert.equal(newer.remaining.length,1);
});
test('queue stores validated numeric data only and ignores injected payload fields',()=>{
 const entry=q();
 assert.equal(validQueuedSet(entry),true);
 assert.equal(validQueuedSet({...entry,ownerId:'other'}),false);
 assert.equal(validQueuedSet({...entry,desired:{...entry.desired,weight:NaN}}),false);
 const injected={...entry,desired:{...entry.desired,id:'foreign',action:'cancel',version:99}};
 const payload=queuedSetPayload(injected,session);assert.equal(payload.id,'session');assert.equal(payload.action,'set');assert.equal(payload.version,1);
 assert.throws(()=>prepareQueuedSet('owner',session,action(0,{amount:0})));
 assert.throws(()=>prepareQueuedSet('owner',{...session,planMode:'coached'},action(0,{targetRpe:3})));
});
test('no IndexedDB fails explicitly; nothing claims local persistence',async()=>{
 const cache=await import('../lib/workout-sync-cache.ts');
 await assert.rejects(cache.queueWorkoutSet(q()),/Offline storage unavailable/);
 await assert.rejects(cache.queuedWorkoutSets('owner'),/Offline storage unavailable/);
 assert.deepEqual(await cache.queuedWorkoutSets('owner','if-supported'),[]);
});

test('late conflict retains both queued entries and stops before a second write',async()=>{
 const entries=[{...q(),createdAt:1},{...q(1),createdAt:2}];
 const changed=apply(session,action(0,{weight:56}));
 let writes=0,acks=0;
 const r=await reconcileWorkoutQueue('owner',session,[],entries,async()=>{writes++;return changed;},async()=>{acks++;return true;});
 assert.equal(writes,1);assert.equal(acks,0);
 assert.equal(r.session,changed);assert.deepEqual(r.conflicts,[entries[0]]);
 assert.deepEqual(r.remaining,entries);
 for(const invalid of [{...changed,id:'other'},{...changed,version:session.version},{...changed,status:'completed'}]){
  const other=await reconcileWorkoutQueue('owner',session,[],entries,async()=>invalid,async()=>assert.fail('unexpected acknowledgement'));
  assert.equal(other.session,session);assert.deepEqual(other.remaining,entries);assert.ok(other.error);
 }
});

test('replay keeps legacy and malformed calculation preferences set-only',()=>{
 const entry=q(0,{autoNextLoad:true,step:0});
 const payload=queuedSetPayload(entry,session,true);
 assert.equal(payload.autoNextLoad,true);
 assert.equal(payload.step,0);
 for(const nextLoad of [undefined,null,{version:1,step:NaN},{version:1,step:-1},{version:1,step:50},{version:0,step:2.5}]){
  const legacy=queuedSetPayload({...entry,nextLoad},session,true);
  assert.equal(legacy.autoNextLoad,false);assert.ok(!('step' in legacy));
  assert.equal(legacy.weight,entry.desired.weight);
 }
});

test('only the final contiguous confirmed set can request recalculation in a replay batch',async()=>{
 const entry=(i,time)=>({...q(i,{autoNextLoad:true,step:1.25}),createdAt:time});
 const first=entry(0,1),second=entry(1,2);
 for(const variant of ['confirmed','reversed','ack failed','version jump','already applied','other occurrence','conflict']){
  const entries=variant==='reversed'?[{...first,createdAt:3},second]:[first,second];
  let server=session;
  if(variant==='already applied')server=apply(server,action());
  if(variant==='conflict')server=apply(server,action(0,{weight:42}));
  if(variant==='other occurrence'){
   server={...session,items:[item,{...item,occurrenceId:'extra'}]};
   entries[0]={...prepareQueuedSet('owner',server,action(0,{occurrenceId:'extra'})),createdAt:1};
  }
  const flags=[];
  await reconcileWorkoutQueue('owner',server,[],entries,async payload=>{
   flags.push(payload.autoNextLoad);
   if(payload.autoNextLoad)assert.equal(payload.step,1.25);
   server=apply(server,payload);
   if(variant==='version jump')server={...server,version:server.version+1};
   return server;
  },async e=>variant!=='ack failed'||e.setIndex!==0);
  assert.deepEqual(flags,variant==='confirmed'?[false,true]:['already applied','conflict'].includes(variant)?[false]:[false,false],variant);
 }
});

test('offline first target stays within its occurrence and respects individual targets and coached sessions',()=>{
 const blank={...item,targetRpe:null},other={...blank,occurrenceId:'extra'};
 const base={...session,items:[blank,other]};
 const first=prepareQueuedSet('owner',base,action(0,{targetRpe:8}));
 const projected=localWorkoutView(base,'owner',[first]);
 assert.deepEqual(projected.items[0].targetRpes,[8,8,8]);
 assert.equal(targetRpeForSet(projected.items[1],1),null);
 const individual={...base,items:[{...blank,targetRpes:[null,7.5,null]}]};
 assert.deepEqual(localWorkoutView(individual,'owner',[first]).items[0].targetRpes,[8,7.5,null]);
 const coached={...base,planMode:'coached'};
 assert.throws(()=>prepareQueuedSet('owner',coached,action(0,{targetRpe:8})));
 assert.equal(localWorkoutView(coached,'owner',[first]),coached);
 const changed={...base,items:[{...blank,targetRpes:[8,null,null]}]};
 assert.equal(matchQueuedSet(first,'owner',changed),'conflict');
});

test('first-target recovery stays local to one adjacent pending pair and respects disabled autofill',async()=>{
 const blank={...item,targetRpe:null},active={...session,items:[blank,{...blank,occurrenceId:'extra'}]};
 const first=prepareQueuedSet('owner',active,action(0,{targetRpe:8}));
 const choose=queue=>prepareQueuedSet('owner',active,action(1,{targetRpe:7.5,autoNextLoad:false}),queue);
 for(const queue of [[{...first,ownerId:'another'}],[{...first,sessionId:'other'}],[first,first],
  [prepareQueuedSet('owner',active,action(0,{occurrenceId:'extra',targetRpe:8}))],
  [prepareQueuedSet('owner',active,action(0,{done:false,targetRpe:8}))]]){
  assert.equal(choose(queue).predecessor,undefined);
 }
 const second=choose([first]);
 assert.ok(second.predecessor);
 const committed=apply(active,action(0,{targetRpe:8}));
 committed.items[0].targetRpe=8;
 const writes=[];
 const result=await reconcileWorkoutQueue('owner',committed,[],[second],async p=>{
  writes.push(p);
  const updated=apply(committed,p);
  updated.items[0].targetRpes=[8,p.targetRpe,8];
  return updated;
 },async()=>true);
 assert.equal(result.remaining.length,0);
 assert.equal(writes.length,1);
 assert.equal(writes[0].autoNextLoad,false);
 assert.equal(writes[0].targetRpe,7.5);
 assert.equal('predecessor' in writes[0],false);
});

test('resuming a prescribed sequence requires the exact preceding sets and revision count',async()=>{
 const active={...session,planMode:'coached',programId:'program',plannedSets:4,
  items:[{...item,sets:4,targetRpe:8,targetRpes:[8,7.5,8,8],results:[...item.results,{...item.results[0]}]}]};
 const queue=[];
 for(const index of [0,1,2]){
  const edit=action(index,{targetRpe:index===1?7.5:8,weight:100-index,autoNextLoad:true,step:1.25});
  queue.push({...prepareQueuedSet('owner',active,edit,queue),createdAt:index});
 }
 for(const variant of ['lost first','lost second','both removed','extra revision','other result','damaged','legacy','manual','ack failed','other program']){
  const [first,second,third]=structuredClone(queue);
  let server=apply(active,action(0,first.desired));
  if(variant!=='lost first')server=apply(server,action(1,second.desired));
  if(variant==='extra revision')server.version++;
  if(variant==='other result')server.items[0].results[0].weight=90;
  if(variant==='damaged')third.predecessor={version:1,desired:second.desired,earlier:[null]};
  if(variant==='legacy')delete third.predecessor;
  if(variant==='manual')server.items[0].results[3]={...server.items[0].results[3],weightSource:'manual'};
  if(variant==='other program')server.programId='different';
  const entries=variant==='lost first'?[first,second,third]:['lost second','ack failed'].includes(variant)?[second,third]:[third];
  const flags=[];
  await reconcileWorkoutQueue('owner',server,[],entries,async payload=>{
   assert.equal(payload.version,server.version);assert.equal('predecessor' in payload,false);
   flags.push(payload.autoNextLoad);server=apply(server,payload);return server;
  },async()=>variant!=='ack failed');
  const expected=variant==='lost first'?[false,true]:variant==='other program'?[]:[['lost second','both removed'].includes(variant)];
  assert.deepEqual(flags,expected,variant);
 }
});

test('retry of a late first target verifies the blank on an already completed set',()=>{
 const blank={...session,items:[{...item,targetRpe:null}]};
 const active=apply(blank,action(0,{targetRpe:null}));
 const first=prepareQueuedSet('owner',active,action(1,{targetRpe:8}));
 const next=prepareQueuedSet('owner',active,action(2,{targetRpe:7.5}),[first]);
 const server=apply(active,action(1,first.desired));
 server.items[0].targetRpe=8;
 server.items[0].targetRpes=[null,8,8];
 assert.equal(matchQueuedSet(next,'owner',server),'pending');
 for(const completedBefore of [undefined,null,{},[],[0,0],[1],[2],[-1],[3]]){
  const damaged={...next,predecessor:{...next.predecessor,completedBefore}};
  assert.equal(matchQueuedSet(damaged,'owner',server),'conflict');
 }
 for(const variant of ['changed target','reopened','extra revision']){
  const changed=structuredClone(server);
  if(variant==='changed target')changed.items[0].targetRpes[0]=8;
  if(variant==='reopened')changed.items[0].results[0].done=false;
  if(variant==='extra revision')changed.version++;
  assert.equal(matchQueuedSet(next,'owner',changed),'conflict',variant);
 }
});

test('retry infers a shared target only from the exact per-set expansion, including untouched sets',()=>{
 const active={...session,plannedSets:5,items:[{...item,sets:5,targetRpe:null,results:Array.from({length:5},()=>({...item.results[0]}))}]};
 const queue=[];
 for(const [index,targetRpe] of [[1,8],[2,7.5],[3,9]]){
  const edit=action(index,{targetRpe,autoNextLoad:false});
  queue.push({...prepareQueuedSet('owner',active,edit,queue),createdAt:index});
 }
 const [first,second,third]=queue;
 const one=apply(active,action(1,first.desired));
 one.items[0].targetRpe=8;
 const legacy=structuredClone(second);
 delete legacy.predecessor.sharedTarget;
 assert.equal(matchQueuedSet(legacy,'owner',one),'pending');
 const both=apply(one,action(2,second.desired));
 both.items[0].targetRpes=[8,8,7.5,8,8];
 assert.equal(matchQueuedSet(third,'owner',both),'pending');
 assert.deepEqual(localWorkoutView(both,'owner',[third]).items[0].targetRpes,[8,8,7.5,9,8]);
 for(const index of [0,1,2,3,4]){
  const other=structuredClone(both);
  other.items[0].targetRpes[index]=6;
  assert.equal(matchQueuedSet(third,'owner',other),'conflict');
 }
 const unproven=structuredClone(third);
 delete unproven.predecessor.sharedTarget;
 assert.equal(matchQueuedSet(unproven,'owner',both),'conflict');
 const changed=structuredClone(both);
 changed.items[0].results[1].weight=45;
 assert.equal(matchQueuedSet(third,'owner',changed),'conflict');
});

test('interleaved retries require every intervening result in the same workout and never borrow a target',async()=>{
 const blank={...item,targetRpe:null};
 const start={...session,items:[blank,{...blank,occurrenceId:'extra'}]};
 const queue=[];
 for(const [occurrenceId,setIndex,targetRpe,weight] of [['slot',0,8,90],['extra',0,7,60],['slot',1,7.5,91],['extra',1,9,61]]){
  const edit=action(setIndex,{occurrenceId,targetRpe,weight,autoNextLoad:true,step:2.5});
  queue.push({...prepareQueuedSet('owner',start,edit,queue),createdAt:queue.length});
 }
 function commit(base,q){
  const next=apply(base,action(q.setIndex,{...q.desired,occurrenceId:q.occurrenceId}));
  const row=next.items.find(x=>x.occurrenceId===q.occurrenceId);
  if(!q.setIndex)row.targetRpe=q.desired.targetRpe;
  else row.targetRpes=[row.targetRpe,q.desired.targetRpe,row.targetRpe];
  return next;
 }
 const [a,b,c,d]=queue,partial=commit(commit(start,a),b);
 assert.equal(matchQueuedSet(c,'owner',partial),'pending');
 const after=commit(partial,c);
 assert.equal(matchQueuedSet(d,'owner',after),'pending');
 for(const variant of ['other owner','changed prior','different exercise','other occurrence','revision jump','missing set','changed target']){
  const changed=structuredClone(after),row=changed.items[0];
  if(variant==='changed prior')row.results[0].weight=77;
  if(variant==='different exercise')row.exerciseId='goblet';
  if(variant==='other occurrence')row.occurrenceId='third';
  if(variant==='revision jump')changed.version++;
  if(variant==='missing set')row.results[1].done=false;
  if(variant==='changed target')row.targetRpes[1]=7;
  assert.equal(matchQueuedSet(d,variant==='other owner'?'someone':'owner',changed),'conflict',variant);
 }
 const [firstOther]=d.predecessor.otherSets;
 for(const otherSets of [undefined,null,{},[firstOther,firstOther],[firstOther,null],[firstOther,{...firstOther,occurrenceId:'extra'}]]){
  const corrupt={...d,predecessor:{...d.predecessor,otherSets}};
  assert.equal(matchQueuedSet(corrupt,'owner',after),'conflict');
 }
 const onlyLast=await reconcileWorkoutQueue('owner',after,[],[d],async payload=>{
  assert.equal(payload.autoNextLoad,false);
  return commit(after,d);
 },async()=>true);
 assert.equal(onlyLast.error,null);assert.equal(onlyLast.remaining.length,0);
 for(const variant of ['foreign owner','foreign session','duplicate']){
  const bad=variant==='foreign owner'?{...b,ownerId:'another'}:variant==='foreign session'?{...b,sessionId:'other'}:b;
  const queued=prepareQueuedSet('owner',start,action(1,{targetRpe:7.5}),variant==='duplicate'?[a,b,b]:[a,bad]);
  assert.equal(queued.predecessor,undefined,variant);
 }
 const writes=[];
 let current=partial;
 const result=await reconcileWorkoutQueue('owner',current,[],[b,c,d],async payload=>{
  writes.push(payload);current=commit(current,payload.occurrenceId==='slot'?c:d);return current;
 },async()=>true);
 assert.equal(result.remaining.length,0);
 assert.deepEqual(writes.map(p=>[p.occurrenceId,p.targetRpe,p.autoNextLoad,'predecessor' in p]),[['slot',7.5,false,false],['extra',9,false,false]]);
});

test('fresh replay calculates separately for repeated exercise occurrences and stops on uncertainty',async()=>{
 const active={...session,items:[item,{...item,occurrenceId:'extra'}]};
 for(const variant of ['fresh','missing revision','other owner','later conflict','ack failed','version jump','gap','later pain','unfinished']){
  const entries=['slot','extra'].map((occurrenceId,i)=>({
   ...prepareQueuedSet('owner',active,action(0,{occurrenceId,autoNextLoad:true,step:i?1.25:2.5})),createdAt:i
  }));
  if(variant==='missing revision')delete entries[1].baseVersion;
  if(variant==='other owner')entries[1].ownerId='another';
  if(variant==='later conflict')entries[1].base.weight=79;
  if(variant==='gap')entries.push({...prepareQueuedSet('owner',active,action(2)),createdAt:2});
  if(variant==='later pain')entries[1].desired.painDuring=2;
  if(variant==='unfinished')entries[1].desired.done=false;
  const writes=[];
  let server=active;
  await reconcileWorkoutQueue('owner',active,[],entries,async payload=>{
   assert.equal('baseVersion' in payload,false);
   writes.push(payload);
   server=apply(server,payload);
   if(variant==='version jump')server.version++;
   return server;
  },async()=>variant!=='ack failed');
  const expected=variant==='fresh'?[2.5,1.25]:['ack failed','version jump'].includes(variant)?[2.5]:[];
  assert.deepEqual(writes.filter(p=>p.autoNextLoad).map(p=>p.step),expected,variant);
 }
});

test('resuming a mixed pair requires the precise earlier result and revision, with no evidence in the PATCH',async()=>{
 const active={...session,items:[item,{...item,occurrenceId:'extra'}]};
 for(const variant of ['receipt','removed','wrong receipt','changed result','different occurrence','other owner','bad snapshot','missing version','gap','ack failed']){
  const first={...prepareQueuedSet('owner',active,action()),createdAt:1};
  const second=prepareQueuedSet('owner',active,action(variant==='gap'?2:0,{occurrenceId:'extra',autoNextLoad:true,step:1.25}),[first]);
  const partial=apply(active,queuedSetPayload(first,active));
  if(variant==='wrong receipt')first.revision='replacement';
  if(variant==='changed result')partial.items[0].results[0].weight=77;
  if(variant==='different occurrence')partial.items[0].occurrenceId='unrelated';
  if(variant==='other owner')second.nextLoad.priorExercise.key='foreign';
  if(variant==='bad snapshot')second.nextLoad.priorExercise.desired=null;
  if(variant==='missing version')delete second.baseVersion;
  const entries=['receipt','wrong receipt','ack failed'].includes(variant)?[first,second]:[second];
  const writes=[];
  const replay=await reconcileWorkoutQueue('owner',partial,[],entries,async payload=>{
   writes.push(payload);return apply(partial,payload);
  },async q=>variant!=='ack failed'||q===second);
  assert.equal(replay.error,null,variant);
  assert.equal(writes.length,1,variant);
  assert.equal(writes[0].autoNextLoad,['receipt','removed'].includes(variant),variant);
  assert.equal(writes[0].version,partial.version);
  assert.equal('priorExercise' in writes[0]||'nextLoad' in writes[0],false);
 }
});

test('the final pending load requires a complete mixed round of matching receipts',async()=>{
 const active={...session,items:[item,{...item,occurrenceId:'extra'}]};
 const first={...prepareQueuedSet('owner',active,action()),createdAt:1};
 const second={...prepareQueuedSet('owner',active,action(0,{occurrenceId:'extra'})),createdAt:2};
 const last=prepareQueuedSet('owner',active,action(1,{autoNextLoad:true,step:2.5}),[first,second]);
 const partial=apply(apply(active,queuedSetPayload(first,active)),queuedSetPayload(second,active));
 for(const variant of ['both','removed','wrong revision','duplicate','foreign key','wrong plan','bad data','changed effort','ack failed']){
  const [a,b,c]=structuredClone([first,second,last]);
  const prior=c.nextLoad.priorRound;
  if(variant==='wrong revision')b.revision='replacement';
  if(variant==='duplicate')prior[0]=prior[1];
  if(variant==='foreign key')prior[0].key='another workout';
  if(variant==='wrong plan')prior[0].fingerprint='another plan';
  if(variant==='bad data')prior[0]=null;
  if(variant==='changed effort')prior[0].desired.actualRpe=6;
  const writes=[];
  const replay=await reconcileWorkoutQueue('owner',partial,[],variant==='removed'?[c]:[a,b,c],async payload=>{
   writes.push(payload);return apply(partial,payload);
  },async q=>variant!=='ack failed'||q!==a);
  assert.equal(replay.error,null,variant);
  assert.equal(writes.length,1,variant);
  assert.equal(writes[0].autoNextLoad,['both','removed'].includes(variant),variant);
  assert.equal(writes[0].version,partial.version);
  assert.equal('priorRound' in writes[0]||'nextLoad' in writes[0],false);
 }
});

test('resumed mixed loads check later edits before adjusting and recheck each acknowledged write',async()=>{
 const active={...session,items:[{...item,targetRpe:8},{...item,targetRpe:8,occurrenceId:'extra'}]};
 const queue=[];
 for(const [occurrenceId,setIndex] of [['slot',0],['extra',0],['slot',1],['extra',1]]){
  const edit=action(setIndex,{occurrenceId,targetRpe:8,autoNextLoad:true,step:2.5});
  queue.push({...prepareQueuedSet('owner',active,edit,queue),createdAt:queue.length});
 }
 const partial=apply(apply(active,queuedSetPayload(queue[0],active)),queuedSetPayload(queue[1],active));
 for(const variant of ['ok','later conflict','later pain','wrong owner','unfinished','version jump','ack failed','late change']){
  const [a,b]=structuredClone(queue.slice(2));
  if(variant==='later conflict')b.base.weight=99;
  if(variant==='later pain')b.desired.painDuring=2;
  if(variant==='wrong owner')b.ownerId='another';
  if(variant==='unfinished')b.desired.done=false;
  const writes=[];
  let current=structuredClone(partial);
  const replay=await reconcileWorkoutQueue('owner',current,[],[a,b],async payload=>{
   writes.push(payload.autoNextLoad);
   current=apply(current,payload);
   if(writes.length===1&&variant==='version jump')current.version++;
   if(writes.length===1&&variant==='late change')current.items[1].results[0].actualRpe=9;
   return current;
  },async q=>variant!=='ack failed'||q!==a);
  assert.equal(replay.error,null,variant);
  const expected=variant==='ok'?[true,true]:['later conflict','wrong owner'].includes(variant)?[false]:
   ['later pain','unfinished'].includes(variant)?[false,false]:[true,false];
  assert.deepEqual(writes,expected,variant);
 }
});

test('reports made in one millisecond keep numeric entry order across set indices 9 and 10',t=>{
 t.mock.method(Date,'now',()=>10000);
 const row={...item,sets:12,targetRpe:null,results:Array.from({length:12},(_,i)=>({...item.results[0],done:i<9}))};
 const base={...session,items:[row]};
 const first=prepareQueuedSet('owner',base,action(9,{targetRpe:8}));
 const second=prepareQueuedSet('owner',base,action(10,{targetRpe:9}),[first]);
 assert.deepEqual(localWorkoutView(base,'owner',[second,first]).items[0].targetRpes.slice(9),[8,9,8]);
 assert.ok(second.createdAt>first.createdAt);
});

test('a duplicated occurrence cannot project one offline set twice or acknowledge it from history',async()=>{
 const entry=q(0,{weight:97.5,actualRpe:9});
 const duplicate={...session,items:[item,structuredClone(item)]};
 assert.equal(localWorkoutView(duplicate,'owner',[entry]),duplicate);
 assert.throws(()=>prepareQueuedSet('owner',duplicate,action()));
 const saved=apply(session,action(0,{weight:97.5,actualRpe:9}));
 for(const other of [item,{...item,exerciseId:'goblet'},{...item,results:[]}]){
  const closed=finished({...saved,items:[saved.items[0],other],plannedSets:6});
  const result=await reconcileWorkoutQueue('owner',null,[closed],[entry],
   async()=>assert.fail('no history write'),async()=>assert.fail('ambiguous receipt'));
  assert.deepEqual(result.conflicts,[entry]);
  assert.deepEqual(result.remaining,[entry]);
 }
 const distinct={...saved,status:'completed',items:[{...item,occurrenceId:'extra'},saved.items[0]]};
 assert.equal(matchQueuedSet(entry,'owner',distinct),'acknowledged');
});

test('same-length replay receipt with a duplicated exercise stops before the next write',async()=>{
 const active={...session,items:[item,{...item,occurrenceId:'second'},{...item,occurrenceId:'third'}]};
 const first=prepareQueuedSet('owner',active,action(0,{weight:97.5,actualRpe:9}));
 const second=prepareQueuedSet('owner',active,action(1,{weight:94.25}),[first]);
 const batch=[first,second],writes=[],acks=[];
 let server=active;
 const write=async payload=>{
  writes.push(payload.setIndex);
  server=apply(server,payload);
  return server;
 };
 const ack=async entry=>{acks.push(entry.key);return true;};
 const interrupted=await reconcileWorkoutQueue('owner',active,[],batch,async payload=>{
  const saved=await write(payload);
  return {...saved,items:[saved.items[0],saved.items[1],structuredClone(saved.items[1])]};
 },ack);
 assert.deepEqual(writes,[0]);
 assert.deepEqual(acks,[]);
 assert.equal(interrupted.session,active);
 assert.ok(interrupted.error);
 assert.deepEqual(interrupted.remaining,batch);
 const retry=await reconcileWorkoutQueue('owner',server,[],interrupted.remaining,write,ack);
 assert.deepEqual(writes,[0,1]);
 assert.deepEqual(acks,batch.map(e=>e.key));
 assert.deepEqual(retry.remaining,[]);
 const rows=retry.session.items[0].results;
 assert.deepEqual([rows[0].actualRpe,rows[0].weight,rows[1].weight,rows[1].weightSource],[9,97.5,94.25,'manual']);
});

for(const blank of [0,1])test('replay after a prescribed blank target at index '+blank+' verifies the whole prefix',async()=>{
 const targets=[8,8,8,8];
 targets[blank]=null;
 const start={...session,planMode:'coached',programId:'program',plannedSets:4,items:[{
  ...item,sets:4,targetRpe:8,targetRpes:targets,results:[...item.results,{...item.results[0]}]
 }]};
 const queue=[];
 for(const index of [0,1,2]){
  const edit=action(index,{targetRpe:targets[index],weight:100,actualRpe:index===2?6:8,autoNextLoad:true,step:2.5});
  queue.push(prepareQueuedSet('owner',start,edit,queue));
 }
 for(const variant of ['fresh','lost reply','removed','changed effort','filled blank','missing array','short array','other revision','manual']){
  let server=structuredClone(start);
  if(variant!=='fresh')for(const q of queue.slice(0,2))server=apply(server,queuedSetPayload(q,server));
  const row=server.items[0];
  if(variant==='changed effort')row.results[blank].actualRpe=9;
  if(variant==='filled blank')row.targetRpes[blank]=7;
  if(variant==='missing array')delete row.targetRpes;
  if(variant==='short array')row.targetRpes.pop();
  if(variant==='other revision')server.version++;
  if(variant==='manual')row.results[3]={...row.results[3],weightSource:'manual',weight:94.25};
  const entries=variant==='fresh'?queue:variant==='lost reply'?queue.slice(1):queue.slice(2);
  const writes=[];
  const result=await reconcileWorkoutQueue('owner',server,[],entries,async payload=>{
   writes.push([payload.setIndex,payload.autoNextLoad]);
   assert.equal('predecessor' in payload,false);
   server=apply(server,payload);
   return server;
  },async()=>true);
  if(variant==='short array'){
   // An incomplete prescription must hold even a manual replay until a full read.
   assert.match(result.error?.message,/Incomplete active workout/);
   assert.deepEqual(result.remaining,entries);
   assert.deepEqual(result.acknowledged,[]);
   assert.deepEqual(writes,[]);
   continue;
  }
  assert.equal(result.error,null,variant);
  assert.equal(result.remaining.length,0,variant);
  const expected=variant==='fresh'?[[0,false],[1,false],[2,true]]:[[2,['lost reply','removed'].includes(variant)]];
  assert.deepEqual(writes,expected,variant);
 }
});

test('alternating exercises: a later first target can be cleared on retry only with an intact prefix',async()=>{
 const blank={...item,targetRpe:null};
 const start={...session,items:[blank,{...blank,occurrenceId:'extra'}]};
 const queue=[];
 for(const [occurrenceId,index,targetRpe,weight] of [['slot',0,null,100],['extra',0,7,60],['slot',1,8,100],['slot',2,null,96.375]]){
  queue.push(prepareQueuedSet('owner',start,action(index,{occurrenceId,targetRpe,weight}),queue));
 }
 assert.deepEqual(localWorkoutView(start,'owner',queue).items[0].targetRpes,[null,8,null]);
 const [a,b,c,d]=queue;
 let partial=start;
 for(const edit of [a,b,c])partial=apply(partial,queuedSetPayload(edit,partial));
 // The server expands the first nonblank target to unfinished sets only.
 partial.items[0].targetRpe=8;partial.items[0].targetRpes=[null,8,8];
 partial.items[1].targetRpe=7;
 assert.equal(matchQueuedSet(d,'owner',partial),'pending');
 assert.deepEqual(localWorkoutView(partial,'owner',[d]).items[0].targetRpes,[null,8,null]);
 assert.equal(matchQueuedSet({...d,predecessor:undefined},'owner',partial),'conflict');
 assert.equal(matchQueuedSet(d,'owner',{...partial,version:partial.version+1}),'conflict');
 const changed=structuredClone(partial);
 changed.items[1].results[0].actualRpe=9;
 assert.equal(matchQueuedSet(d,'owner',changed),'conflict');
 const writes=[];
 const replay=await reconcileWorkoutQueue('owner',partial,[],[c,d],async payload=>{
  writes.push([payload.setIndex,payload.targetRpe,payload.weight]);
  const next=apply(partial,payload);
  next.items[0].targetRpes=[null,8,payload.targetRpe];
  return next;
 },async()=>true);
 assert.deepEqual(writes,[[2,null,96.375]]);
 assert.equal(replay.error,null);assert.equal(replay.remaining.length,0);
});

test('introducing the first RPE target after a mixed offline round preserves the load request on retry',async()=>{
 const start={...session,items:[{...item,targetRpe:null},{...item,occurrenceId:'extra',targetRpe:7}]};
 const queue=[];
 for(const edit of [action(0,{targetRpe:null}),action(0,{occurrenceId:'extra',targetRpe:7}),
  action(1,{weight:100,targetRpe:8,actualRpe:6,autoNextLoad:true,step:2.5})]){
  queue.push(prepareQueuedSet('owner',start,edit,queue));
 }
 assert.deepEqual(localWorkoutView(start,'owner',queue).items[0].targetRpes,[null,8,8]);
 for(const variant of ['fresh','lost receipt','blocked request','changed prior','revision jump','manual','pain']){
  let server=structuredClone(start);
  if(variant!=='fresh')for(const q of queue.slice(0,2))server=apply(server,queuedSetPayload(q,server));
  if(variant==='changed prior')server.items[0].results[0].actualRpe=9;
  if(variant==='revision jump')server.version++;
  if(variant==='manual')server.items[0].results[2]={...server.items[0].results[2],weight:94.375,weightSource:'manual'};
  if(variant==='pain')server.items[1].results[0].painDuring=2;
  const entries=variant==='fresh'?queue:variant==='lost receipt'?queue.slice(1):queue.slice(2);
  const requests=[];
  const replay=await reconcileWorkoutQueue('owner',server,[],entries,async payload=>{
   server=apply(server,payload);
   if(payload.setIndex===1){
    requests.push([payload.autoNextLoad,payload.step]);
    server.items[0].targetRpe=8;server.items[0].targetRpes=[null,8,8];
   }
   return server;
  },async()=>true);
  assert.equal(replay.error,null);assert.equal(replay.remaining.length,0);
  const adjust=['fresh','lost receipt','blocked request'].includes(variant);
  assert.deepEqual(requests,[[adjust,adjust?2.5:undefined]],variant);
 }
});

for(const [firstIndex,lastIndex] of [[0,2],[2,0],[1,0]]){
 test('lost shared target receipt for offline sets '+firstIndex+' then '+lastIndex+' preserves manual changes once',async()=>{
  const start={...session,items:[{...item,targetRpe:null}]};
  const first=prepareQueuedSet('owner',start,action(firstIndex,{targetRpe:8,weight:100}));
  const last=prepareQueuedSet('owner',start,action(lastIndex,{targetRpe:7.5,actualRpe:9,weight:96.375,autoNextLoad:true,step:2.5}),[first]);
  const partial=apply(start,queuedSetPayload(first,start));
  partial.items[0].targetRpe=8;
  assert.equal(matchQueuedSet(last,'owner',partial),'pending');
  for(const rows of [[first,last],[last]]){
   const writes=[];
   const replay=await reconcileWorkoutQueue('owner',partial,[],rows,async p=>{
    writes.push([p.setIndex,p.weight,p.weightSource,p.targetRpe,p.actualRpe,p.autoNextLoad]);
    assert.equal('predecessor' in p||'indices' in p,false);
    const next=apply(partial,p);
    next.items[0].targetRpes=[8,8,8];
    next.items[0].targetRpes[lastIndex]=p.targetRpe;
    return next;
   },async()=>true);
   assert.deepEqual(writes,[[lastIndex,96.375,'manual',7.5,9,false]]);
   assert.deepEqual(replay.remaining,[]);
   assert.equal(matchQueuedSet(last,'owner',replay.session),'acknowledged');
  }
  for(const indices of [null,[],[firstIndex,firstIndex],[lastIndex],[3],[-1],[0.5],['0']]){
   const bad={...last,predecessor:{...last.predecessor,indices}};
   assert.equal(matchQueuedSet(bad,'owner',partial),'conflict');
  }
  for(const variant of ['effort','target','revision','extra completion','manual']){
   const changed=structuredClone(partial),exercise=changed.items[0];
   if(variant==='effort')exercise.results[firstIndex].actualRpe=8.5;
   if(variant==='target')exercise.targetRpe=9;
   if(variant==='revision')changed.version++;
   if(variant==='extra completion')exercise.results[3-firstIndex-lastIndex].done=true;
   if(variant==='manual')exercise.results[lastIndex].weightSource='manual';
   assert.equal(matchQueuedSet(last,'owner',changed),'conflict',variant);
  }
 });
}

test('out-of-order retry checks the blank and the intervening exercise before clearing the inherited target',()=>{
 const blank={...item,targetRpe:null};
 const start={...session,items:[blank,{...item,occurrenceId:'extra',targetRpe:7}]};
 const queue=[];
 for(const [occurrenceId,index,targetRpe] of [['slot',2,null],['extra',0,7],['slot',0,8],['slot',1,null]]){
  queue.push(prepareQueuedSet('owner',start,action(index,{occurrenceId,targetRpe}),queue));
 }
 let server=start;
 for(const entry of queue.slice(0,3))server=apply(server,queuedSetPayload(entry,server));
 server.items[0].targetRpe=8;server.items[0].targetRpes=[8,8,null];
 const last=queue[3];
 assert.equal(matchQueuedSet(last,'owner',server),'pending');
 assert.deepEqual(localWorkoutView(server,'owner',[last]).items[0].targetRpes,[8,null,null]);
 for(const indices of [[0,2],[2,2],[2,1]]){
  assert.equal(matchQueuedSet({...last,predecessor:{...last.predecessor,indices}},'owner',server),'conflict');
 }
 const altered=structuredClone(server);
 altered.items[0].targetRpes[2]=8;
 assert.equal(matchQueuedSet(last,'owner',altered),'conflict');
 server.items[1].results[0].weight=77;
 assert.equal(matchQueuedSet(last,'owner',server),'conflict');
});

for(const correctionFirst of [true,false]){
 test('offline effort correction and skipped set retain separate target evidence, correction first: '+correctionFirst,async()=>{
  const blank={...item,sets:5,targetRpe:null,results:Array.from({length:5},()=>({...item.results[0]}))};
  const recorded=apply({...session,plannedSets:5,items:[blank]},action(0,{weight:100,targetRpe:null,actualRpe:6}));
  const start=apply(recorded,action(3,{targetRpe:null,actualRpe:7}));
  const correction=action(0,{weight:100,targetRpe:null,actualRpe:9});
  const firstTarget=action(2,{weight:98,targetRpe:8});
  const edits=correctionFirst?[correction,firstTarget]:[firstTarget,correction];
  const queue=[];
  for(const edit of [...edits,action(1,{weight:96.375,targetRpe:7.5,actualRpe:9,autoNextLoad:true,step:2.5})]){
   queue.push(prepareQueuedSet('owner',start,edit,queue));
  }
  const last=queue[2];
  const partial=apply(apply(start,edits[0]),edits[1]);
  partial.items[0].targetRpe=8;
  partial.items[0].targetRpes=[null,8,8,null,8];
  assert.equal(matchQueuedSet(last,'owner',partial),'pending');
  assert.deepEqual(localWorkoutView(partial,'owner',[last]).items[0].targetRpes,[null,7.5,8,null,8]);
  for(const variant of ['old effort','changed load','backfill','changed target','reopened','extra revision','missing evidence']){
   const server=structuredClone(partial),row=server.items[0],entry=structuredClone(last);
   if(variant==='old effort')row.results[0].actualRpe=6;
   if(variant==='changed load')row.results[0].weight=101;
   if(variant==='backfill')row.targetRpes[0]=8;
   if(variant==='changed target')row.targetRpes[4]=7;
   if(variant==='reopened')row.results[3].done=false;
   if(variant==='extra revision')server.version++;
   if(variant==='missing evidence')delete entry.predecessor;
   assert.equal(matchQueuedSet(entry,'owner',server),'conflict',variant);
  }
  const writes=[];
  const result=await reconcileWorkoutQueue('owner',partial,[],queue.slice(1),async p=>{
   writes.push([p.setIndex,p.weight,p.actualRpe,p.targetRpe,p.autoNextLoad]);
   const next=apply(partial,p);
   next.items[0].targetRpes=[null,p.targetRpe,8,null,8];
   return next;
  },async()=>true);
  assert.deepEqual(writes,[[1,96.375,9,7.5,false]]);
  assert.deepEqual(result.remaining,[]);
  assert.equal(matchQueuedSet(last,'owner',result.session),'acknowledged');
 });
}

for(const undoFirst of [true,false]){
 test('offline undo and first target keep the next override after restart, undo first: '+undoFirst,async()=>{
  const base={...session,plannedSets:4,items:[{...item,sets:4,targetRpe:null,results:[...item.results,{...item.results[0]}]}]};
  const recorded=action(0,{weight:100,targetRpe:null,actualRpe:6});
  const start=apply(base,recorded);
  const undo={...recorded,done:false},target=action(1,{weight:98,targetRpe:8});
  const sequence=undoFirst?[undo,target]:[target,undo];
  const queue=[];
  for(const edit of [...sequence,action(2,{weight:96.375,actualRpe:9,targetRpe:7.5,autoNextLoad:true,step:0})]){
   queue.push(prepareQueuedSet('owner',start,edit,queue));
  }
  const last=queue[2],partial=apply(apply(start,sequence[0]),sequence[1]);
  partial.items[0].targetRpe=8;
  if(!undoFirst)partial.items[0].targetRpes=[null,8,8,8];
  assert.ok(last.nextLoad);
  const expected=[undoFirst?8:null,8,7.5,8];
  assert.equal(matchQueuedSet(last,'owner',partial),'pending');
  assert.deepEqual(localWorkoutView(start,'owner',queue).items[0].targetRpes,expected);
  assert.deepEqual(localWorkoutView(partial,'owner',[last]).items[0].targetRpes,expected);
  for(const change of ['completion','effort','weight','target','revision','missing receipt','wrong index']){
   const state=structuredClone(partial),entry=structuredClone(last),row=state.items[0];
   if(change==='completion')row.results[0].done=true;
   if(change==='effort')row.results[0].actualRpe=7;
   if(change==='weight')row.results[0].weight=102;
   if(change==='target')row.targetRpes=[undoFirst?null:8,8,8,8];
   if(change==='revision')state.version++;
   if(change==='missing receipt')delete entry.predecessor.reopened;
   if(change==='wrong index')entry.predecessor.reopened=[1];
   assert.equal(matchQueuedSet(entry,'owner',state),'conflict',change);
  }
  const writes=[];
  const result=await reconcileWorkoutQueue('owner',partial,[],queue.slice(1),async payload=>{
   writes.push([payload.setIndex,payload.targetRpe,payload.weight,payload.autoNextLoad]);
   const next=apply(partial,payload);
   next.items[0].targetRpes=expected;
   return next;
  },async()=>true);
  assert.deepEqual(writes,[[2,7.5,96.375,false]]);
  assert.deepEqual(result.remaining,[]);
  assert.equal(matchQueuedSet(last,'owner',result.session),'acknowledged');
 });
}

for(const variant of ['override','clear','separate defaults']){
 test('mixed offline undo preserves a later target after restart: '+variant,async()=>{
  const other={exerciseId:'goblet',occurrenceId:'extra',targetRpe:variant==='separate defaults'?null:7};
  const recorded=action(0,{...other,weight:42});
  const start=apply({...session,plannedSets:6,items:[{...item,targetRpe:null},{...structuredClone(item),...other}]},recorded);
  const undo={...recorded,done:false},target=action(0,{weight:100,targetRpe:8});
  const edits=variant==='clear'?[undo,target]:[target,undo];
  if(variant==='separate defaults')edits.push(action(1,{...other,targetRpe:6.5}));
  const targetRpe=variant==='clear'?null:7.5;
  const queue=[];
  for(const edit of [...edits,action(1,{weight:96.375,actualRpe:9,targetRpe,autoNextLoad:true,step:0})]){
   queue.push(prepareQueuedSet('owner',start,edit,queue));
  }
  const last=queue.at(-1),partial=edits.reduce(apply,structuredClone(start));
  // An unfinished edit that also changed a field cannot certify a plain undo.
  const changed=structuredClone(queue.slice(0,-1));
  changed.find(q=>!q.desired.done).desired.weight=45;
  assert.equal(prepareQueuedSet('owner',start,action(1,{targetRpe}),changed).predecessor,undefined);
  partial.items[0].targetRpe=8;
  if(variant==='separate defaults')partial.items[1].targetRpe=6.5;
  assert.ok(last.nextLoad);
  assert.equal(matchQueuedSet(last,'owner',partial),'pending');
  assert.deepEqual(localWorkoutView(partial,'owner',[last]).items[0].targetRpes,[8,targetRpe,8]);
  for(const change of ['completion','effort','weight','target','revision','identity','missing proof','invalid proof']){
   const state=structuredClone(partial),entry=structuredClone(last),row=state.items[1];
   if(change==='completion')row.results[0].done=true;
   if(change==='effort')row.results[0].actualRpe=6;
   if(change==='weight')row.results[0].weight=45;
   if(change==='target')row.targetRpe=8;
   if(change==='revision')state.version++;
   if(change==='identity')row.unit='seconds';
   if(change==='missing proof')delete entry.predecessor.otherSets[0].reopened;
   if(change==='invalid proof')entry.predecessor.otherSets[0].reopened='yes';
   assert.equal(matchQueuedSet(entry,'owner',state),'conflict',change);
  }
  const writes=[];
  const result=await reconcileWorkoutQueue('owner',partial,[],queue.slice(-2),async payload=>{
   assert.equal('predecessor' in payload,false);
   writes.push([payload.occurrenceId,payload.setIndex,payload.targetRpe,payload.weight,payload.autoNextLoad]);
   const next=apply(partial,payload);
   next.items[0].targetRpes=[8,targetRpe,8];
   return next;
  },async()=>true);
  assert.deepEqual(writes,[['slot',1,targetRpe,96.375,false]]);
  assert.deepEqual(result.remaining,[]);
  assert.equal(matchQueuedSet(last,'owner',result.session),'acknowledged');
 });
}

for(const targetRpe of [7.5,null]){
 test('mixed retry preserves the next load request after overriding an inherited target: '+targetRpe,async()=>{
  const start={...session,plannedSets:6,items:[{...item,targetRpe:null},{...structuredClone(item),occurrenceId:'extra',exerciseId:'goblet',targetRpe:7}]};
  const queue=[];
  for(const edit of [action(0,{weight:100,targetRpe:8}),action(0,{exerciseId:'goblet',occurrenceId:'extra',targetRpe:7}),
   action(1,{weight:100,actualRpe:6,targetRpe,autoNextLoad:true,step:1.25})]){
   queue.push(prepareQueuedSet('owner',start,edit,queue));
  }
  // Target evidence must not allow adjusting after pain or a second
  // exercise's own target change, even if its set was already removed.
  for(const change of [{painDuring:3},{targetRpe:8}]){
   const other=prepareQueuedSet('owner',start,action(0,{exerciseId:'goblet',occurrenceId:'extra',targetRpe:7,...change}),[queue[0]]);
   const last=prepareQueuedSet('owner',start,action(1,{weight:100,actualRpe:6,targetRpe,autoNextLoad:true,step:1.25}),[queue[0],other]);
   const partial=apply(apply(structuredClone(start),queuedSetPayload(queue[0],start)),queuedSetPayload(other,start));
   partial.items[0].targetRpe=8;
   if(change.targetRpe)partial.items[1].targetRpes=[8,7,7];
   const writes=[];
   const replay=await reconcileWorkoutQueue('owner',partial,[],[last],async payload=>{
    writes.push(payload.autoNextLoad);
    const next=apply(partial,payload);
    next.items[0].targetRpes=[8,targetRpe,8];
    return next;
   },async()=>true);
   assert.deepEqual(replay.remaining,[]);
   assert.deepEqual(writes,[false]);
  }
  for(const variant of ['fresh','lost reply','blocked request','missing load proof','changed load proof','replaced receipt','manual','changed prior','revision jump','missing target proof']){
   let server=structuredClone(start);
   const writes=[];
   function commit(payload){
    server=apply(server,payload);
    if(payload.occurrenceId==='slot'){
     if(payload.setIndex===0)server.items[0].targetRpe=8;
     else server.items[0].targetRpes=[8,payload.targetRpe,8];
    }
    return server;
   }
   if(variant!=='fresh')for(const q of queue.slice(0,2))commit(queuedSetPayload(q,server));
   const entries=structuredClone(queue.slice(variant==='fresh'?0:variant==='blocked request'?2:1));
   const last=entries.at(-1);
   if(variant==='missing load proof')delete last.nextLoad.priorRound;
   if(variant==='changed load proof')last.nextLoad.priorRound[0].desired.actualRpe=9;
   if(variant==='replaced receipt')entries[0].revision='different';
   if(variant==='manual')server.items[0].results[2]={...server.items[0].results[2],weight:94.375,weightSource:'manual'};
   if(variant==='changed prior')server.items[1].results[0].actualRpe=9;
   if(variant==='revision jump')server.version++;
   if(variant==='missing target proof')delete last.predecessor;
   const result=await reconcileWorkoutQueue('owner',server,[],entries,async payload=>{
    assert.equal('predecessor' in payload||'nextLoad' in payload||'priorRound' in payload,false);
    writes.push([payload.occurrenceId,payload.setIndex,payload.autoNextLoad,payload.step]);
    return commit(payload);
   },async()=>true);
   assert.equal(result.error,null,variant);
   if(['changed prior','revision jump','missing target proof'].includes(variant)){
    assert.equal(result.conflicts.includes(last),true,variant);
    assert.deepEqual(writes,[],variant);
    continue;
   }
   const adjust=['fresh','lost reply','blocked request'].includes(variant);
   assert.deepEqual(result.remaining,[],variant);
   assert.deepEqual(writes.slice(variant==='fresh'?2:0),[['slot',1,adjust,adjust?1.25:undefined]],variant);
  }
 });
}

for(const confirmed of [1,2])test('partial reconnect shows every pending override with '+confirmed+' confirmed set(s)',async()=>{
 const blank={...item,sets:5,targetRpe:null,results:Array.from({length:5},()=>({...item.results[0]}))};
 const start={...session,plannedSets:5,items:[blank]};
 const queue=[];
 for(const [index,targetRpe] of [8,7.5,9,8.5].entries()){
  const text=index%2?`${100-index} kg 8 reps my RPE was ${6+index}`:`${100-index} קילו 8 חזרות יצא לי RPE ${6+index}`;
  const report=parseSetDictation(text,{unit:'reps',displayUnit:'kg'});
  assert.equal(report.ok,true);
  queue.push(prepareQueuedSet('owner',start,action(index,{targetRpe,...report.values}),queue));
 }
 let server=start;
 const commit=p=>{
  server=apply(server,p);
  const row=server.items[0];
  if(!p.setIndex)row.targetRpe=8;
  else row.targetRpes=row.results.map((_,i)=>i===p.setIndex?p.targetRpe:targetRpeForSet(row,i));
  return server;
 };
 const partial=await reconcileWorkoutQueue('owner',start,[],queue,async p=>{
  if(p.setIndex===confirmed)throw Error('offline again');
  return commit(p);
 },async()=>true);
 const pending=structuredClone(partial.remaining).reverse();
 const saved=structuredClone(server),local=localWorkoutView(server,'owner',pending);
 assert.equal(local.completedSets,4);
 assert.equal(localQueueMatch(pending[0],'owner',server,pending),'pending');
 assert.equal(localQueueMatch(pending[0],'other',server,pending),'conflict');
 assert.deepEqual(local.items[0].targetRpes,[8,7.5,9,8.5,8]);
 assert.deepEqual(local.items[0].results.slice(0,4).map(r=>[r.weight,r.actualRpe]),[[100,6],[99,7],[98,8],[97,9]]);
 assert.deepEqual(server,saved);
 assert.equal(matchQueuedSet(pending[0],'owner',server),'conflict','later edit is not independently writable');
 for(const change of ['missing','other owner','changed prior','changed local','changed destination','revision jump','duplicate','wrong order']){
  const rows=structuredClone(pending),current=structuredClone(server);
  if(change==='missing')rows.pop();
  if(change==='other owner')rows.at(-1).ownerId='other';
  if(change==='changed prior')current.items[0].results[0].actualRpe=9;
  if(change==='changed local')rows.at(-1).desired.weight=77;
  if(change==='changed destination')current.items[0].results[3]={...current.items[0].results[3],weight:66,weightSource:'manual'};
  if(change==='revision jump')current.version++;
  if(change==='duplicate')rows.push(rows.at(-1));
  if(change==='wrong order')rows.at(-1).createdAt=rows[0].createdAt+1;
  assert.equal(localWorkoutView(current,'owner',rows).items[0].results[3].done,false,change);
 }
 const writes=[];
 const replay=await reconcileWorkoutQueue('owner',server,[],pending,async p=>{writes.push(p.setIndex);return commit(p);},async()=>true);
 assert.deepEqual(writes,confirmed===1?[1,2,3]:[2,3]);
 assert.deepEqual(replay.remaining,[]);
 assert.deepEqual(server.items[0].targetRpes,local.items[0].targetRpes);
});

for(const confirmed of [1,2,3])test('alternating sets retain local pain, actual effort and separate targets after partial sync: '+confirmed,async()=>{
 const blank={...item,targetRpe:null};
 const start={...session,plannedSets:6,items:[blank,{...structuredClone(blank),occurrenceId:'extra',exerciseId:'goblet'}]};
 const queue=[];
 for(const [occurrenceId,setIndex,targetRpe,weight,actualRpe,painDuring] of [
  ['slot',0,8,100,6,null],['extra',0,7,60,8,null],
  ['slot',1,7.5,102.25,8,3],['extra',1,9,58.5,7,null],['slot',2,9,96,7.5,4],
 ]){
  const exerciseId=occurrenceId==='slot'?'bench':'goblet';
  queue.push(prepareQueuedSet('owner',start,action(setIndex,{exerciseId,occurrenceId,targetRpe,weight,actualRpe,painDuring}),queue));
 }
 let server=start;
 const commit=p=>{
  server=apply(server,p);
  const row=server.items.find(i=>i.occurrenceId===p.occurrenceId);
  if(p.setIndex===0)row.targetRpe=p.targetRpe;
  else row.targetRpes=row.results.map((_,n)=>n===p.setIndex?p.targetRpe:targetRpeForSet(row,n));
  return server;
 };
 const partial=await reconcileWorkoutQueue('owner',start,[],queue,async p=>{
  if(server.version===start.version+confirmed)throw Error('connection lost');
  return commit(p);
 },async()=>true);
 const pending=structuredClone(partial.remaining).reverse();
 const before=structuredClone(server),local=localWorkoutView(server,'owner',pending);
 assert.equal(duringPain(local.items),4);
 assert.equal(nextSetLoad(local.items[1],1,local,0).weight,null,'pain in the other exercise holds the next estimate');
 assert.deepEqual(local.items.map(i=>i.targetRpe),[8,7]);
 assert.deepEqual(localWorkoutView(server,'owner',[queue[confirmed-1],...pending]),local,'lost acknowledgement');
 assert.equal(local.completedSets,5);
 assert.deepEqual(local.items.map(i=>i.targetRpes),[[8,7.5,9],[7,9,7]]);
 assert.deepEqual(local.items.map(i=>i.results.filter(r=>r.done).map(r=>[r.weight,r.actualRpe])),[[[100,6],[102.25,8],[96,7.5]],[[60,8],[58.5,7]]]);
 assert.deepEqual(server,before);
 assert.equal(matchQueuedSet(pending[0],'owner',server),'conflict');
 for(const q of pending)assert.equal(localQueueMatch(q,'owner',server,pending),'pending');
 for(const change of ['missing','duplicate','other owner','changed prior','changed effort','new manual weight','revision jump','reordered','other workout','missing key','wrong receipt']){
  const rows=structuredClone(pending),current=structuredClone(server);
  if(change==='missing')rows.splice(1,1);
  if(change==='duplicate')rows.push(rows[1]);
  if(change==='other owner')rows[1].ownerId='someone';
  if(change==='changed prior')current.items[0].results[0].actualRpe=9;
  if(change==='changed effort')rows[1].desired.actualRpe=6;
  if(change==='new manual weight')current.items[0].results[2]={...current.items[0].results[2],weight:97.125,weightSource:'manual'};
  if(change==='revision jump')current.version++;
  if(change==='reordered')rows[1].createdAt=rows[0].createdAt+1;
  if(change==='other workout')rows[1].sessionId='different';
  if(change==='missing key')delete rows[1].key;
  if(change==='wrong receipt')rows[0].predecessor.otherSets[0].desired.weight=37;
  assert.equal(localQueueMatch(rows[0],'owner',current,rows),'conflict',change);
 }
 const writes=[];
 const replay=await reconcileWorkoutQueue('owner',server,[],[queue[confirmed-1],...pending],async p=>{
  writes.push([p.occurrenceId,p.setIndex]);return commit(p);
 },async()=>true);
 assert.deepEqual(writes,queue.slice(confirmed).map(q=>[q.occurrenceId,q.setIndex]));
 assert.deepEqual(replay.remaining,[]);
 assert.deepEqual(server.items,local.items);
});

for(const variant of ['skipped set','backfill','reopened set'])test('interrupted sync preserves pain and manual effort after '+variant,async()=>{
 const blank={...item,sets:5,targetRpe:null,results:Array.from({length:5},()=>({...item.results[0]}))};
 const base={...session,plannedSets:5,items:[blank]};
 const recorded=action(2,{weight:97.125,actualRpe:7.5,targetRpe:null});
 const undo=variant==='reopened set';
 const start=undo?{...apply(base,recorded),completedSets:1}:base;
 const order=variant==='backfill'?[0,3,2,1]:[0,2,1,3];
 const queue=[];
 for(const [i,index] of order.entries()){
  const edit=undo&&index===2?{...recorded,done:false}:action(index,{
   targetRpe:[8,7.5,9,8.5][i],actualRpe:6+i,weight:100.125-i,painDuring:i===3?4:null,
   autoNextLoad:true,step:0
  });
  queue.push(prepareQueuedSet('owner',start,edit,queue));
 }
 let server=start;
 const commit=p=>{
  server=apply(server,p);
  const row=server.items[0];
  if(p.setIndex===0){
   row.targetRpe=8;
   if(undo)row.targetRpes=[8,8,null,8,8];
  }else if(p.done)row.targetRpes=row.results.map((_,n)=>n===p.setIndex?p.targetRpe:targetRpeForSet(row,n));
  return server;
 };
 const partial=await reconcileWorkoutQueue('owner',start,[],queue,async p=>{
  if(p.setIndex!==0)throw Error('offline again');
  return commit(p);
 },async()=>true);
 const pending=structuredClone(partial.remaining).reverse();
 const before=structuredClone(server),local=localWorkoutView(server,'owner',pending);
 assert.equal(duringPain(local.items),4);
 assert.equal(local.completedSets,undo?3:4);
 assert.deepEqual(order.map(n=>local.items[0].targetRpes[n]),[8,undo?null:7.5,9,8.5]);
 assert.deepEqual(order.map(n=>local.items[0].results[n].actualRpe),[6,undo?7.5:7,8,9]);
 assert.equal(local.items[0].results[order[3]].weight,97.125);
 assert.equal(nextSetLoad(local.items[0],3,local,0).weight,null);
 const clear=structuredClone(local);
 clear.items[0].results[order[3]].painDuring=null;
 assert.ok(nextSetLoad(clear.items[0],3,clear,0).weight>0,'without pain a load would be suggested');
 assert.deepEqual(server,before);
 assert.equal(matchQueuedSet(pending[0],'owner',server),'conflict');
 for(const change of ['swap','wrong position','duplicate position','missing row','other owner','changed prior','changed weight','changed undo']){
  const rows=structuredClone(pending),current=structuredClone(server);
  if(change==='swap')[rows[1].createdAt,rows[2].createdAt]=[rows[2].createdAt,rows[1].createdAt];
  if(change==='wrong position')rows[0].predecessor.indices.reverse();
  if(change==='duplicate position')rows[0].predecessor.indices[1]=0;
  if(change==='missing row')rows.pop();
  if(change==='other owner')rows[1].ownerId='other';
  if(change==='changed prior')current.items[0].results[0].actualRpe=9;
  if(change==='changed weight')current.items[0].results[order[3]]={...item.results[0],weight:91,weightSource:'manual'};
  if(change==='changed undo')rows[0].predecessor.reopened=undo?[]:[order[1]];
  assert.equal(localQueueMatch(rows[0],'owner',current,rows),'conflict',change);
 }
 const writes=[];
 const replay=await reconcileWorkoutQueue('owner',server,[],[queue[0],...pending],async p=>{
  writes.push(p.setIndex);
  assert.equal(p.autoNextLoad,false);
  const next=commit(p);
  const rest=pending.slice(0,pending.length-writes.length);
  if(rest.length)assert.deepEqual(localWorkoutView(next,'owner',rest).items,local.items);
  return next;
 },async()=>true);
 assert.deepEqual(writes,order.slice(1));
 assert.deepEqual(replay.remaining,[]);
 assert.deepEqual(server.items,local.items);
});

test('conflict review uses the queued set units even when its exercise has been replaced',()=>{
 for(const unit of ['reps','seconds','minutes']){
  const exercise={...item,unit,effortScale:'rir',targetRpe:8,load:{sourceValue:20,sourceUnit:'kg',basis:'per-side'}};
  const start={...session,items:[exercise]};
  const queued=prepareQueuedSet('owner',start,action(0,{weight:57.125,targetRpe:8,actualRpe:7}));
  const current=apply(start,action(0,{weight:56,targetRpe:8,actualRpe:9.5}));
  assert.equal(matchQueuedSet(queued,'owner',current),'conflict');
  const remote=serverSetForQueue(queued,'owner',current);
  assert.deepEqual(queuedSetUnits(queued),{unit,effortScale:'rir',perSide:true});
  assert.equal(serverSetForQueue(queued,'owner',session),null);
  assert.equal(serverSetForQueue(queued,'other',current),null);
  assert.deepEqual([queued.desired.actualRpe,remote.fields.actualRpe],[7,9.5]);
 }
 const entry=q();
 assert.deepEqual(queuedSetUnits(entry),{unit:'reps',effortScale:'rpe',perSide:false});
 for(const fingerprint of ['legacy','null','{}','[]','[null,null,"seconds","rir",2,null,"unexpected",null]']){
  assert.equal(queuedSetUnits({...entry,fingerprint}),null);
 }
});

for(const lostReply of [false,true])test('an override added during a second outage survives a third disconnect, lost reply: '+lostReply,async()=>{
 const blank={...item,targetRpe:null};
 const start={...session,plannedSets:6,items:[blank,{...structuredClone(blank),occurrenceId:'extra',exerciseId:'goblet'}]};
 const queue=[],writes=[];
 let server=start;
 const commit=async p=>{
  writes.push([p.occurrenceId,p.setIndex,p.autoNextLoad]);
  server={...apply(server,p),completedSets:server.completedSets+1};
  const row=server.items.find(i=>i.occurrenceId===p.occurrenceId);
  if(p.setIndex===0)row.targetRpe=p.targetRpe;
  else row.targetRpes=row.results.map((_,n)=>n===p.setIndex?p.targetRpe:targetRpeForSet(row,n));
  return server;
 };
 const ack=async()=>true;
 for(const [index,targetRpe] of [8,7.5,9].entries())
  queue.push(prepareQueuedSet('owner',start,action(index,{targetRpe,actualRpe:6+index}),queue));
 const partial=await reconcileWorkoutQueue('owner',start,[],queue,async p=>{
  if(p.setIndex===1)throw Error('offline');
  return commit(p);
 },ack);
 const pending=structuredClone(partial.remaining);
 assert.equal(pending.length,2);
 assert.equal(matchQueuedSet(pending[1],'owner',server),'conflict');
 assert.equal(localQueueMatch(pending[1],'owner',server,pending),'pending');
 pending.push(prepareQueuedSet('owner',server,action(0,{exerciseId:'goblet',occurrenceId:'extra',targetRpe:8}),pending));
 const override=action(1,{exerciseId:'goblet',occurrenceId:'extra',
  weight:36.125,targetRpe:7,actualRpe:8.5,painDuring:3,autoNextLoad:true,step:0});
 const changed=structuredClone(pending);
 changed[0].desired.actualRpe=9;
 assert.equal(prepareQueuedSet('owner',server,override,changed).predecessor,undefined,'broken earlier chain');
 const last=prepareQueuedSet('owner',server,override,pending);
 pending.push(last);
 const interrupted=await reconcileWorkoutQueue('owner',server,[],pending,async p=>{
  if(p.occurrenceId==='extra'&&p.setIndex===1)throw Error('offline again');
  const next=await commit(p);
  if(lostReply&&p.occurrenceId==='extra')throw Error('reply lost');
  return next;
 },ack);
 const remaining=structuredClone(interrupted.remaining).reverse();
 assert.equal(remaining.length,lostReply?2:1);
 const local=localWorkoutView(server,'owner',remaining);
 assert.equal(server.completedSets,4);
 assert.equal(matchQueuedSet(last,'owner',server),'pending');
 assert.equal(local.completedSets,5);
 assert.equal(duringPain(local.items),3);
 assert.deepEqual(local.items[1].targetRpes,[8,7,8]);
 for(const change of ['prior effort','manual load','version','receipt','owner']){
  const current=structuredClone(server),entry=structuredClone(last);
  if(change==='prior effort')current.items[0].results[2].actualRpe=9;
  if(change==='manual load')current.items[1].results[1]={...current.items[1].results[1],weight:44,weightSource:'manual'};
  if(change==='version')current.version++;
  if(change==='receipt')entry.predecessor.otherSets.pop();
  if(change==='owner')entry.ownerId='another';
  assert.equal(matchQueuedSet(entry,'owner',current),'conflict',change);
 }
 const result=await reconcileWorkoutQueue('owner',server,[],remaining,commit,ack);
 assert.deepEqual(result.remaining,[]);
 assert.deepEqual(writes,[['slot',0,false],['slot',1,false],['slot',2,false],['extra',0,false],['extra',1,false]]);
 assert.deepEqual(server.items,local.items);
 const saved=server.items[1].results[1];
 assert.deepEqual([saved.weight,saved.weightSource,saved.actualRpe,saved.painDuring],[36.125,'manual',8.5,3]);
});

for(const middleTarget of [8,7])test('a later pain report stays visible while earlier sets from another outage are still syncing, middle target '+middleTarget,async()=>{
 const blank={...item,targetRpe:null};
 const start={...session,plannedSets:6,items:[blank,{...structuredClone(blank),occurrenceId:'extra',exerciseId:'goblet'}]};
 const extra={exerciseId:'goblet',occurrenceId:'extra'};
 const queue=[],writes=[];
 let server=start;
 const commit=async p=>{
  assert.equal('localPrefix' in p,false);
  writes.push([p.occurrenceId,p.setIndex,p.autoNextLoad]);
  server={...apply(server,p),completedSets:server.completedSets+1};
  const row=server.items.find(i=>i.occurrenceId===p.occurrenceId);
  if(p.setIndex===0)row.targetRpe=p.targetRpe;
  else if(targetRpeForSet(row,p.setIndex)!==p.targetRpe)row.targetRpes=row.results.map((_,n)=>n===p.setIndex?p.targetRpe:targetRpeForSet(row,n));
  return server;
 };
 const replayOne=async rows=>{
  const version=server.version;
  const result=await reconcileWorkoutQueue('owner',server,[],rows,async p=>{
   if(server.version!==version)throw Error('offline');
   return commit(p);
  },async()=>true);
  assert.deepEqual(result.conflicts,[]);
  return structuredClone(result.remaining);
 };
 for(const edit of [action(0,{targetRpe:8}),action(0,{...extra,targetRpe:7}),action(1,{...extra,targetRpe:middleTarget})])
  queue.push(prepareQueuedSet('owner',start,edit,queue));
 const partial=await replayOne(queue);
 partial.push(prepareQueuedSet('owner',server,action(2,{...extra,targetRpe:9,actualRpe:7.5,weight:36.125,painDuring:4}),partial));
 const pending=(await replayOne(partial)).reverse();
 assert.deepEqual(pending.map(q=>q.baseVersion),[2,1]);
 const before=structuredClone(server),local=localWorkoutView(server,'owner',pending);
 assert.equal(duringPain(local.items),4);
 assert.equal(local.completedSets,4);
 assert.deepEqual(local.items[1].targetRpes,[7,middleTarget,9]);
 const last=local.items[1].results[2];
 assert.deepEqual([last.actualRpe,last.weight,last.weightSource],[7.5,36.125,'manual']);
 assert.ok(nextSetLoad(server.items[0],0,server,0).weight>0);
 assert.equal(nextSetLoad(local.items[0],0,local,0).weight,null);
 assert.deepEqual(server,before);
 assert.equal(matchQueuedSet(pending[0],'owner',server),'conflict','projection cannot authorize a write');
 assert.deepEqual(localWorkoutView(server,'owner',[partial[0],...pending]),local,'lost acknowledgement');
 for(const change of ['missing','other owner','version','receipt','earlier set','manual weight','future']){
  const rows=structuredClone(pending),current=structuredClone(server);
  if(change==='missing')rows.pop();
  if(change==='other owner')rows[1].ownerId='someone';
  if(change==='version')current.version++;
  if(change==='receipt')(rows[1].predecessor??rows[1].localPrefix).otherSets=[];
  if(change==='earlier set')current.items[0].results[0].actualRpe=9;
  if(change==='manual weight')current.items[1].results[2].weight=39;
  if(change==='future')rows[1].baseVersion=3;
  assert.equal(localQueueMatch(rows[0],'owner',current,rows),'conflict',change);
 }
 const result=await reconcileWorkoutQueue('owner',server,[],[partial[0],...pending],commit,async()=>true);
 assert.deepEqual(result.remaining,[]);
 assert.deepEqual(writes,[['slot',0,false],['extra',0,false],['extra',1,false],['extra',2,false]]);
 assert.deepEqual(server.items,local.items);
});

test('repeating a target across exercises keeps load recovery independent of local display evidence',async()=>{
 const blank={...item,targetRpe:null};
 const extra={occurrenceId:'extra',exerciseId:'goblet'};
 const start={...session,plannedSets:6,items:[blank,{...structuredClone(blank),...extra}]};
 const queue=[];
 for(const edit of [action(0,{targetRpe:8}),action(0,{...extra,targetRpe:7}),
    action(1,{...extra,targetRpe:7,actualRpe:6,autoNextLoad:true,step:0})])
  queue.push(prepareQueuedSet('owner',start,edit,queue));
 const partial=apply(apply(start,queuedSetPayload(queue[0],start)),queuedSetPayload(queue[1],start));
 partial.items[0].targetRpe=8;
 partial.items[1].targetRpe=7;
 assert.ok(queue[2].localPrefix);
 for(const variant of ['confirmed','legacy','missing load proof','manual']){
  const current=structuredClone(partial),entry=structuredClone(queue[2]);
  if(variant==='legacy')delete entry.localPrefix;
  if(variant==='missing load proof')delete entry.nextLoad.priorRound;
  if(variant==='manual')Object.assign(current.items[1].results[2],{weight:39.125,weightSource:'manual'});
  const writes=[];
  const replay=await reconcileWorkoutQueue('owner',current,[],[entry],async payload=>{
   writes.push(payload);
   return apply(current,payload);
  },async()=>true);
  assert.deepEqual(replay.remaining,[]);
  assert.equal(writes.length,1);
  assert.equal('localPrefix' in writes[0],false);
  assert.equal(writes[0].autoNextLoad,['confirmed','legacy'].includes(variant),variant);
  if(variant==='manual')assert.equal(replay.session.items[1].results[2].weight,39.125);
 }
});

for(const [scenario,prescription] of [
 ['a first target after a blank set',null],
 ['a third exercise',{}],
 ['an exercise with an existing target',{targetRpe:8}],
 ['an exercise with per-set targets',{targetRpes:[8,7.5,7]}],
 ['an exercise with an explicitly blank target',{targetRpes:[null,7.5,7]}],
])test('two interrupted syncs retain pain and manual weight while waiting for '+scenario,async()=>{
 const firstOfThird=prescription!==null;
 const blank={...item,targetRpe:null};
 const extra={occurrenceId:'extra',exerciseId:'goblet'};
 const third={occurrenceId:'third',exerciseId:'bench'};
 const start={...session,plannedSets:9,items:[blank,{...structuredClone(blank),...extra},{...structuredClone(blank),...third,...prescription}]};
 let server=start;
 const writes=[],queue=[];
 const commit=async p=>{
  assert.equal('localRound' in p,false);
  writes.push([p.occurrenceId,p.setIndex,p.autoNextLoad]);
  server={...apply(server,p),completedSets:server.completedSets+1};
  const row=server.items.find(i=>i.occurrenceId===p.occurrenceId);
  if(!row.targetRpes&&row.targetRpe==null&&p.targetRpe!=null){
   row.targetRpe=p.targetRpe;
   if(p.setIndex===1)row.targetRpes=[null,p.targetRpe,p.targetRpe];
  }else if(targetRpeForSet(row,p.setIndex)!==p.targetRpe)row.targetRpes=[row.targetRpe,p.targetRpe,row.targetRpe];
  return server;
 };
 const interrupt=async entries=>{
  const version=server.version;
  const result=await reconcileWorkoutQueue('owner',server,[],entries,async p=>{
   if(server.version!==version)throw Error('offline');
   return commit(p);
  },async()=>true);
  assert.deepEqual(result.conflicts,[]);
  return structuredClone(result.remaining);
 };
 const middle=firstOfThird?action(0,{...third,targetRpe:prescription.targetRpes?prescription.targetRpes[0]:8}):action(1,{targetRpe:8});
 for(const edit of [action(0,{targetRpe:firstOfThird?8:null}),action(0,{...extra,targetRpe:7}),middle])
  queue.push(prepareQueuedSet('owner',start,edit,queue));
 const partial=await interrupt(queue);
 partial.push(prepareQueuedSet('owner',server,action(1,{...extra,targetRpe:9,actualRpe:7.5,weight:36.125,painDuring:4,autoNextLoad:true,step:0}),partial));
 const pending=await interrupt(partial);
 const before=structuredClone(server),local=localWorkoutView(server,'owner',pending);
 assert.equal(duringPain(local.items),4);
 assert.equal(local.completedSets,4);
 assert.deepEqual(local.items[1].results[1],{done:true,weight:36.125,weightSource:'manual',actualRpe:7.5,painDuring:4,amount:8});
 assert.equal(localQueueMatch(pending[1],'owner',server,pending),'pending');
 if(firstOfThird)assert.equal(targetRpeForSet(local.items[2],0),middle.targetRpe);
 assert.deepEqual(local.items[1].targetRpes,[7,9,7]);
 assert.equal(nextSetLoad(local.items[0],0,local,0).weight,null);
 assert.deepEqual(server,before);
 assert.equal(matchQueuedSet(pending[1],'owner',server),'conflict');
 for(const change of ['missing','duplicate','invalid','wrong exercise','changed set','wrong owner','revision','changed manual load']){
  const rows=structuredClone(pending),current=structuredClone(server);
  if(change==='missing')delete rows[0].localRound;
  if(change==='duplicate')rows[0].localRound[1]=rows[0].localRound[0];
  if(change==='invalid')rows[0].localRound[0]=null;
  if(change==='wrong exercise')rows[0].localRound[0].exerciseId='goblet';
  if(change==='changed set')current.items[0].results[0].actualRpe=9;
  if(change==='wrong owner')rows[0].ownerId='other';
  if(change==='revision')current.version++;
  if(change==='changed manual load')current.items[1].results[1].weight=39;
  assert.equal(localQueueMatch(rows[1],'owner',current,rows),'conflict',change);
 }
 const result=await reconcileWorkoutQueue('owner',server,[],[partial[0],...pending].reverse(),commit,async()=>true);
 assert.deepEqual(result.remaining,[]);
 assert.deepEqual(writes,[['slot',0,false],['extra',0,false],[middle.occurrenceId,middle.setIndex,false],['extra',1,false]]);
 const saved=server.items[1].results[1];
 assert.deepEqual([saved.weight,saved.weightSource,saved.actualRpe,saved.painDuring],[36.125,'manual',7.5,4]);
 assert.deepEqual(server.items[1],local.items[1]);
 if(firstOfThird){
  assert.deepEqual(server.items[2].results,local.items[2].results);
  for(let n=0;n<3;n++)assert.equal(targetRpeForSet(server.items[2],n),targetRpeForSet(local.items[2],n));
 }
});

for(const target of [9,null])test('lost local acknowledgement before a second disconnect preserves an offline target '+target+' without duplicate writes',async()=>{
 const extra={occurrenceId:'extra',exerciseId:'goblet'};
 const blank={...item,targetRpe:null};
 const start={...session,plannedSets:6,items:[blank,{...structuredClone(blank),...extra}]};
 let server=start;
 const queue=[],writes=[];
 const commit=async p=>{
  writes.push([p.occurrenceId,p.setIndex,p.autoNextLoad]);
  server={...apply(server,p),completedSets:server.completedSets+1};
  const row=server.items.find(i=>i.occurrenceId===p.occurrenceId);
  if(row.targetRpe==null)row.targetRpe=p.targetRpe;
  else if(targetRpeForSet(row,p.setIndex)!==p.targetRpe)
   row.targetRpes=row.results.map((_,n)=>n===p.setIndex?p.targetRpe:targetRpeForSet(row,n));
  return server;
 };
 for(const edit of [action(0,{targetRpe:8}),action(0,{...extra,targetRpe:7})])
  queue.push(prepareQueuedSet('owner',start,edit,queue));
 const first=await reconcileWorkoutQueue('owner',start,[],queue,commit,async()=>{throw Error('local removal failed')});
 assert.equal(first.session.version,2);
 assert.equal(first.remaining.length,2);
 const partial=structuredClone(first.remaining);
 const edit=action(1,{...extra,targetRpe:target,actualRpe:7.5,painDuring:target===null?null:4,weight:36.125,autoNextLoad:true,step:0});
 for(const change of ['foreign owner','changed load','duplicate']){
  const rows=structuredClone(partial);
  if(change==='foreign owner')rows[0].ownerId='other';
  if(change==='changed load')rows[0].desired.weight=41;
  if(change==='duplicate')rows.push(rows[0]);
  assert.equal(prepareQueuedSet('owner',first.session,edit,rows).predecessor,undefined,change);
 }
 partial.push(prepareQueuedSet('owner',first.session,edit,partial));
 const second=await reconcileWorkoutQueue('owner',server,[],partial,async p=>{
  if(p.setIndex===1)throw Error('offline');
  return commit(p);
 },async()=>true);
 const pending=structuredClone(second.remaining);
 assert.equal(pending.length,1);
 assert.equal(matchQueuedSet(pending[0],'owner',server),'pending');
 for(const change of ['revision','changed effort','changed manual weight']){
  const current=structuredClone(server);
  if(change==='revision')current.version++;
  if(change==='changed effort')current.items[1].results[0].actualRpe=9;
  if(change==='changed manual weight')current.items[1].results[1].weight=39;
  assert.equal(matchQueuedSet(pending[0],'owner',current),'conflict',change);
 }
 const local=localWorkoutView(server,'owner',pending);
 assert.equal(local.completedSets,3);
 assert.deepEqual(local.items[1].targetRpes,[7,target,7]);
 const result=await reconcileWorkoutQueue('owner',server,[],pending,commit,async()=>true);
 assert.deepEqual(result.conflicts,[]);
 assert.deepEqual(result.remaining,[]);
 assert.equal(server.version,4);
 assert.deepEqual(writes,[['slot',0,false],['extra',0,false],['extra',1,false]]);
 const saved=server.items[1].results[1];
 assert.deepEqual([saved.weight,saved.weightSource,saved.actualRpe,saved.painDuring],[36.125,'manual',7.5,edit.painDuring]);
 assert.deepEqual(server.items[1],local.items[1]);
});

for(const variant of ['old report','old base','old history','missing version']){
 test('replay waits for the correction baseline before using '+variant,async()=>{
  const desired=action(0,{weight:96.375,actualRpe:6,painDuring:2});
  const earlier=apply(session,desired);
  const current=apply(earlier,action(0,{weight:100,actualRpe:9,painDuring:0}));
  const entry=prepareQueuedSet('owner',current,desired);
  const stale=variant==='old base'?{...current,version:earlier.version}:
   variant==='missing version'?{...earlier,version:undefined}:earlier;
  const closed=variant==='old history';
  const writes=[],acks=[];
  const ack=async row=>{acks.push(row.revision);return true;};
  const held=await reconcileWorkoutQueue('owner',closed?null:stale,
   closed?[finished(stale)]:[],[entry],async payload=>{
    writes.push(payload);return apply(stale,payload);
   },ack);
  assert.deepEqual(writes,[]);
  assert.deepEqual(acks,[]);
  assert.deepEqual(held.remaining,[entry]);
  assert.deepEqual(held.conflicts,[entry]);
  // The actual server commits the correction, but the reply is lost.
  let saved;
  const lost=await reconcileWorkoutQueue('owner',current,[],held.remaining,async payload=>{
   writes.push(payload);saved=apply(current,payload);throw Error('offline');
  },ack);
  assert.equal(writes.length,1);
  assert.equal(writes[0].version,current.version);
  assert.deepEqual(acks,[]);
  const retry=await reconcileWorkoutQueue('owner',saved,[],lost.remaining,async()=>assert.fail('duplicate'),ack);
  assert.deepEqual(retry.remaining,[]);
  assert.deepEqual(acks,[entry.revision]);
  const row=retry.session.items[0].results[0];
  assert.deepEqual([row.weight,row.weightSource,row.actualRpe,row.painDuring],[96.375,'manual',6,2]);
 });
}

test('a partial history receipt cannot retire a queued correction until the complete workout arrives',async()=>{
 const original=apply(session,action(0,{weight:100,actualRpe:9}));
 const corrected=action(0,{weight:96.375,actualRpe:6});
 const entry=prepareQueuedSet('owner',original,corrected);
 const saved=apply(original,corrected);
 const closed=finished(saved);
 const partial=structuredClone(closed);
 delete partial.items[0].results[2].weight;
 const acks=[];
 const reconcile=(snapshot,queue)=>reconcileWorkoutQueue('owner',null,[snapshot],queue,
  async()=>assert.fail('never write to history'),async row=>{acks.push(row.revision);return true;});
 const held=await reconcile(partial,[entry]);
 assert.deepEqual(acks,[]);
 assert.deepEqual(held.remaining,[entry]);
 assert.deepEqual(held.conflicts,[entry]);
 const confirmed=await reconcile(closed,held.remaining);
 assert.deepEqual(confirmed.remaining,[]);
 assert.deepEqual(acks,[entry.revision]);
});

test('workout snapshot distinguishes explicit blanks from missing fields and respects timed units',()=>{
 const view=structuredClone(session);
 const exercise=view.items[0];
 exercise.results[0]={done:false,amount:null,weight:null};
 exercise.results[1]={done:false,amount:8,weight:0};
 assert.equal(hasWorkoutRows(view),true);
 exercise.unit='seconds';
 exercise.results[2].amount=3600;
 assert.equal(hasWorkoutRows(view),true);
 exercise.results[2].amount=3601;
 assert.equal(hasWorkoutRows(view),false);
});

test('reconnect waits for a complete active workout before writing an offline effort correction',async()=>{
 const original=apply(session,action(0,{weight:100,actualRpe:9}));
 const current=apply(original,action(1,{done:false,weight:97.125,actualRpe:null}));
 const entry=prepareQueuedSet('owner',current,action(0,{weight:100,actualRpe:6,autoNextLoad:true,step:0}));
 const partial=structuredClone(current);
 delete partial.items[0].results[1].amount;
 const writes=[],acks=[];
 const replay=(snapshot,queue)=>reconcileWorkoutQueue('owner',snapshot,[],queue,async p=>{
  writes.push(p);return apply(current,p);
 },async row=>{acks.push(row.revision);return true;});
 const held=await replay(partial,[entry]);
 assert.deepEqual(writes,[]);
 assert.deepEqual(acks,[]);
 assert.deepEqual(held.remaining,[entry]);
 const confirmed=await replay(current,held.remaining);
 assert.deepEqual(acks,[entry.revision]);
 assert.equal(writes.length,1);
 assert.equal(writes[0].autoNextLoad,false);
 const [first,second]=confirmed.session.items[0].results;
 assert.deepEqual([first.actualRpe,second.weight,second.weightSource],[6,97.125,'manual']);
});

for(const variant of ['truncated','omitted','extra','non-array']){
 test('replay rejects '+variant+' per-set targets before confirming the next load',async()=>{
  const base={...session,items:[{...item,targetRpe:8,targetRpes:[8,6,null]}]};
  const edit=action(0,{weight:100,actualRpe:7,targetRpe:8});
  const entry=prepareQueuedSet('owner',base,edit);
  const saved=apply(base,edit),partial=structuredClone(saved);
  const row=partial.items[0];
  if(variant==='truncated')row.targetRpes=[8];
  if(variant==='omitted')delete row.targetRpes;
  if(variant==='extra')row.targetRpes.push(8);
  if(variant==='non-array')row.targetRpes={};
  const acks=[];
  const ack=async q=>{acks.push(q.revision);return true;};
  let writes=0;
  const held=await reconcileWorkoutQueue('owner',base,[],[entry],async()=>{writes++;return partial;},ack);
  assert.deepEqual(acks,[]);
  assert.deepEqual(held.remaining,[entry]);
  assert.equal(held.session,base);
  const retry=await reconcileWorkoutQueue('owner',saved,[],held.remaining,async()=>assert.fail('duplicate'),ack);
  assert.equal(writes,1);
  assert.deepEqual(acks,[entry.revision]);
  const exercise=retry.session.items[0];
  assert.deepEqual(exercise.targetRpes,[8,6,null]);
  assert.equal(nextSetLoad(exercise,0,retry.session,1).weight,98);
 });
}

test('per-set targets stay attached to their occurrence across reorder while shared targets and swaps remain valid',()=>{
 const first={...item,targetRpes:[8,6,null],targetRpe:8},other={...item,occurrenceId:'other',targetRpe:7};
 const before={...session,items:[first,other]};
 const after={...before,items:[other,first]};
 assert.equal(hasWorkoutRows(after,before),true);
 assert.equal(hasWorkoutRows({...after,items:[other,item]},before),false);
 const replacement={...item,exerciseId:'plank',unit:'seconds',swappedFrom:'Synthetic',prescription:first};
 assert.equal(hasWorkoutRows({...after,items:[other,replacement]},before),true);
 assert.equal(hasWorkoutRows({...session,items:[{...item,prescription:first}]}),false);
});

test('a later conflict snapshot may include a separate manual edit after the queued RPE correction',async()=>{
 const original=apply(session,action(0,{weight:100,actualRpe:9}));
 const current=apply(original,action(1,{done:false,weight:96.375,actualRpe:null}));
 const correction=action(0,{weight:100,actualRpe:6,autoNextLoad:true,step:0});
 const entry=prepareQueuedSet('owner',current,correction);
 const corrected=apply(current,correction);
 const newer=apply(corrected,action(1,{done:false,weight:94.125,actualRpe:null}));
 const result=await reconcileWorkoutQueue('owner',current,[],[entry],async()=>newer,async()=>true);
 assert.equal(result.error,null);
 assert.deepEqual(result.acknowledged,[entry]);
 assert.equal(result.session,newer);
 assert.equal(result.session.items[0].results[1].weight,94.125);
});

test('conflicting workout identities cannot confirm or replay a queued set',async()=>{
 const entry=q(),saved=apply(session,action()),closed=finished(saved);
 const other={...closed,id:'another-workout'};
 const inconsistent=[
  [null,[closed,{...closed,version:closed.version+1}]],
  [null,[saved]],
  [null,[{...closed,status:'cancelled'}]],
  [session,[closed]]
 ];
 for(const [active,history] of inconsistent){
  let writes=0,acks=0;
  const held=await reconcileWorkoutQueue('owner',active,history,[entry],
   async()=>{writes++;return saved;},async()=>{acks++;return true;});
  assert.equal(writes,0);
  assert.equal(acks,0);
  assert.deepEqual(held.remaining,[entry]);
  assert.deepEqual(held.conflicts,[entry]);
 }
 const clean=await reconcileWorkoutQueue('owner',null,[other,closed],[entry],async()=>assert.fail('duplicate'),async()=>true);
 assert.deepEqual(clean.acknowledged,[entry]);
 assert.equal(clean.remaining.length,0);
});

test('a set receipt keeps repeated movements distinct across reorder and allows later independent edits',async()=>{
 const other={...structuredClone(item),occurrenceId:'second'};
 const initial={...session,items:[item,other],plannedSets:6};
 const current=apply(initial,action(0,{occurrenceId:'second',weight:77.125,actualRpe:7.5,painDuring:2}));
 const entry=prepareQueuedSet('owner',current,action(0));
 const saved=apply(current,action(0));
 saved.items.reverse();
 const altered=structuredClone(saved);
 delete altered.items[0].results[0].painDuring;
 const replay=reply=>reconcileWorkoutQueue('owner',current,[],[entry],async()=>reply,async()=>true);
 const held=await replay(altered);
 assert.deepEqual(held.remaining,[entry]);
 assert.equal(held.session,current);
 assert.deepEqual((await replay(saved)).acknowledged,[entry]);
 const newer=apply(saved,action(0,{occurrenceId:'second',weight:75,actualRpe:8,painDuring:0}));
 assert.deepEqual((await replay(newer)).acknowledged,[entry]);
});

test('a set correction cannot silently change pain, effort, reps or targets on sibling sets',async()=>{
 const initial={...session,before:2,items:[{...item,targetRpes:[7,8,8]}]};
 const first=apply(initial,action(0,{weight:100,actualRpe:7.5,painDuring:2,targetRpe:7}));
 const current=apply(first,action(1,{weight:100,actualRpe:9,targetRpe:8}));
 const edit=action(1,{weight:100,actualRpe:6,targetRpe:8,autoNextLoad:true,step:0});
 const entry=prepareQueuedSet('owner',current,edit);
 const saved=apply(current,edit);
 for(const damage of [
  s=>{s.before=0;},
  s=>{delete s.items[0].results[0].actualRpe;},
  s=>{s.items[0].results[0].done=false;},
  s=>{s.items[0].results[0].painDuring=0;},
  s=>{s.items[0].results[0].amount=9;},
  s=>{s.items[0].targetRpes[2]=9;},
  s=>{s.items[0].results[2].amount=6;}
 ]){
  const reply=structuredClone(saved);
  damage(reply);
  let writes=0,acks=0;
  const replay=(active,queue)=>reconcileWorkoutQueue('owner',active,[],queue,async()=>{writes++;return reply;},async()=>{acks++;return true;});
  const held=await replay(current,[entry]);
  assert.equal(held.session,current,String(damage));
  assert.deepEqual(held.remaining,[entry]);
  assert.equal(acks,0);
  assert.deepEqual((await replay(saved,held.remaining)).remaining,[]);
  assert.deepEqual([writes,acks],[1,1]);
 }
});

test('a first target and an automatic next weight can arrive together without rewriting a completed set',async()=>{
 const current=apply(session,action(0,{weight:100,actualRpe:7}));
 const edit=action(1,{weight:100,actualRpe:6,targetRpe:8,autoNextLoad:true,step:0});
 const entry=prepareQueuedSet('owner',current,edit);
 const replay=targets=>reconcileWorkoutQueue('owner',current,[],[entry],async p=>{
  assert.equal(p.autoNextLoad,true);
  const saved=structuredClone(apply(current,p)),exercise=saved.items[0];
  exercise.targetRpe=8;
  exercise.targetRpes=targets;
  Object.assign(exercise.results[2],{weight:105,weightSource:'automatic'});
  return saved;
 },async()=>true);
 assert.deepEqual((await replay([null,8,8])).acknowledged,[entry]);
 assert.deepEqual((await replay([8,8,8])).remaining,[entry]);
});

test('an automatic load in a replay response cannot override a pain hold',async()=>{
 const initial={...session,items:[{...item,targetRpe:8}]};
 const current=apply(initial,action(0,{weight:100,painDuring:2,targetRpe:8}));
 const entry=prepareQueuedSet('owner',current,action(1,{weight:100,actualRpe:6,targetRpe:8,autoNextLoad:true,step:0}));
 const held=await reconcileWorkoutQueue('owner',current,[],[entry],async p=>{
  const reply=structuredClone(apply(current,p));
  Object.assign(reply.items[0].results[2],{weight:105,weightSource:'automatic'});
  return reply;
 },async()=>true);
 assert.deepEqual(held.remaining,[entry]);
 assert.equal(held.session,current);
});

for(const [step,expected,wrong] of [[0,97.5,102.5],[1,98,97.5],[5,100,98]]){
 test('offline RPE correction checks the returned automatic weight at step '+step+' before removing the edit',async()=>{
  const base=apply({...session,items:[{...item,targetRpe:8}]},action(0,{weight:100,targetRpe:8,actualRpe:6}));
  const current=structuredClone(base);
  Object.assign(current.items[0].results[1],{weight:105,weightSource:'automatic'});
  const edit=action(0,{weight:100,targetRpe:8,actualRpe:9,autoNextLoad:true,step});
  const entry=prepareQueuedSet('owner',current,edit);
  const reply=weight=>{
   const saved=structuredClone(apply(current,edit));
   saved.items[0].results[1].weight=weight;
   return saved;
  };
  const writes=[],acks=[];
  const ack=async q=>{acks.push(q.revision);return true;};
  const held=await reconcileWorkoutQueue('owner',current,[],[entry],async p=>{
   writes.push(p);return reply(wrong);
  },ack);
  assert.deepEqual(acks,[]);
  assert.equal(held.session,current);
  assert.deepEqual(held.remaining,[entry]);
  assert.ok(held.error);
  const retry=await reconcileWorkoutQueue('owner',reply(expected),[],held.remaining,async()=>assert.fail('duplicate write'),ack);
  assert.deepEqual(writes.map(p=>[p.autoNextLoad,p.step,p.actualRpe]),[[true,step,9]]);
  assert.deepEqual(acks,[entry.revision]);
  assert.equal(retry.remaining.length,0);
  assert.equal(retry.session.items[0].results[1].weight,expected);
  const stale=await reconcileWorkoutQueue('owner',current,[],[entry],async()=>reply(105),async()=>true);
  assert.deepEqual(stale.remaining,[entry],'the old automatic increase is stale after correction');
  const valid=await reconcileWorkoutQueue('owner',current,[],[entry],async()=>reply(expected),async()=>true);
  assert.deepEqual(valid.acknowledged,[entry]);
 });
}

test('replaying an earlier effort correction may hold an automatic increase but cannot replace it with another increase',async()=>{
 const initial={...session,plannedSets:4,items:[{...item,sets:4,targetRpe:8,results:[
  ...[8,6.5,7].map(actualRpe=>({done:true,weight:100,amount:8,actualRpe})),
  {done:false,weight:102.5,amount:8,actualRpe:null,weightSource:'automatic'},
 ]}]};
 const replay=(actualRpe,weight)=>{
  const entry=prepareQueuedSet('owner',initial,action(0,{weight:100,actualRpe,targetRpe:8,autoNextLoad:true,trendSource:2,step:0}));
  return reconcileWorkoutQueue('owner',initial,[],[entry],async p=>{
   assert.equal(p.trendSource,2);
   const saved=structuredClone(apply(initial,p));
   saved.items[0].results[3].weight=weight;
   return saved;
  },async()=>true);
 };
 assert.equal((await replay(6,100)).acknowledged.length,1);
 assert.equal((await replay(6,101)).remaining.length,1);
 assert.equal((await replay(7,100)).remaining.length,1);
});

function retainedReceipt(other=false,correcting=false){
 const initial={...session,plannedSets:other?6:3,items:[{...item,targetRpe:8}]};
 if(other)initial.items.push({...structuredClone(item),targetRpe:8,occurrenceId:'extra'});
 const index=other?0:1;
 if(correcting){
  const exercise=initial.items[0]=structuredClone(initial.items[0]);
  Object.assign(exercise.results[index],{done:true,weight:100,weightSource:'manual',actualRpe:6});
  Object.assign(exercise.results[index+1],{weight:105,weightSource:'automatic'});
  initial.completedSets=1;
 }
 const report=action(0,{occurrenceId:other?'extra':'slot',weight:100,targetRpe:8,actualRpe:8});
 const first=prepareQueuedSet('owner',initial,report);
 // The server accepted this report but removal from device storage failed.
 const current=structuredClone(apply(initial,report));
 current.completedSets++;
 return {first,current,index};
}

for(const other of [false,true])test('an acknowledged local receipt does not suppress a new effort correction, other occurrence: '+other,async()=>{
 const {first,current,index}=retainedReceipt(other,true);
 const exercise=current.items[0];
 const edit=action(index,{weight:100,targetRpe:8,actualRpe:9,autoNextLoad:true,step:0});
 const correction=prepareQueuedSet('owner',current,edit,[first]);
 const entries=structuredClone([correction,first]),writes=[],acks=[];
 let server=current;
 const ack=async q=>{acks.push(q.key);return true;};
 const result=await reconcileWorkoutQueue('owner',server,[],entries,async p=>{
  writes.push([p.setIndex,p.autoNextLoad,p.step]);
  const saved=structuredClone(apply(server,p));
  const change=automaticLoadAfterEdit(server,exercise,saved.items,saved.items[0],index,p);
  if(change)saved.items[0].results[change.index].weight=change.weight;
  server=saved;
  throw Error('lost correction response');
 },ack);
 assert.deepEqual(writes,[[index,true,0]]);
 assert.equal(queuedLoadStep('owner',current,entries,entries[0]),0);
 assert.deepEqual(acks,[first.key]);
 assert.deepEqual(result.remaining,[correction]);
 const retry=await reconcileWorkoutQueue('owner',server,[],result.remaining,async()=>assert.fail('duplicate'),ack);
 assert.deepEqual(acks,[first.key,correction.key]);
 assert.deepEqual(retry.remaining,[]);
 const rows=retry.session.items[0].results;
 assert.deepEqual([rows[index].actualRpe,rows[index+1].weight,rows[index+1].weightSource],[9,97.5,'automatic']);
});

test('older local receipts never authorize a calculation after failed cleanup, conflict or manual selection',async()=>{
 for(const variant of ['ack failed','other owner','changed prior','no version','same version','manual','duplicate']){
  const {first,current,index}=retainedReceipt();
  if(variant==='other owner')first.ownerId='other';
  if(variant==='changed prior')current.items[0].results[0].weight=90;
  if(variant==='no version')delete first.baseVersion;
  if(variant==='same version')first.baseVersion=current.version;
  if(variant==='manual')Object.assign(current.items[0].results[2],{weightSource:'manual',weight:96.375});
  const fresh=prepareQueuedSet('owner',current,action(index,{weight:100,targetRpe:8,actualRpe:9,autoNextLoad:true,step:0}),[first]);
  const entries=variant==='duplicate'?[first,first,fresh]:[first,fresh];
  const flags=[];
  const result=await reconcileWorkoutQueue('owner',current,[],entries,async p=>{
   flags.push(p.autoNextLoad);return apply(current,p);
  },async q=>variant!=='ack failed'||q!==first);
  assert.deepEqual(flags,[false],variant);
  if(variant==='manual')assert.equal(result.session.items[0].results[2].weight,96.375);
 }
});

test('equal timestamps and a missing key block preview and cannot count as a saved prefix',async()=>{
 const {first,current,index}=retainedReceipt();
 const fresh=prepareQueuedSet('owner',current,action(index,{weight:100,targetRpe:8,actualRpe:9,autoNextLoad:true,step:0}),[first]);
 const broken={...first,key:undefined,createdAt:fresh.createdAt};
 const entries=[fresh,broken];
 const flags=[];
 const result=await reconcileWorkoutQueue('owner',current,[],entries,async p=>{
  flags.push(p.autoNextLoad);return apply(current,p);
 },async()=>true);
 assert.deepEqual(result.conflicts,[broken]);
 assert.deepEqual(result.remaining,[broken]);
 assert.deepEqual(flags,[false]);
 assert.equal(queuedLoadStep('owner',current,entries,fresh),null);
});

test('only confirmed older sets can precede a correction to the three-set trend',async()=>{
 const initial={...session,plannedSets:4,completedSets:2,items:[{...item,sets:4,targetRpe:8,results:[
  ...[9,6].map((actualRpe,i)=>({done:true,weight:100-i*2,amount:8,actualRpe})),
  ...structuredClone(item.results.slice(1)),
 ]}]};
 const third=action(2,{weight:96,actualRpe:6,targetRpe:8});
 const receipt=prepareQueuedSet('owner',initial,third);
 const edit=action(0,{weight:100,actualRpe:6,targetRpe:8,autoNextLoad:true,trendSource:2,step:0});
 for(const kind of ['confirmed','unchanged','manual','conflict','pending','missing version','duplicate','failed removal','wrong source']){
  const current=structuredClone(apply(initial,third));
  current.completedSets=3;
  const rows=current.items[0].results;
  Object.assign(rows[3],kind==='manual'?{weight:99.125,weightSource:'manual'}:{weight:100.8,weightSource:'automatic'});
  const prior=kind==='unchanged'?prepareQueuedSet('owner',current,third):structuredClone(receipt);
  if(kind==='missing version')delete prior.baseVersion;
  if(kind==='conflict')rows[2].weight=95;
  if(kind==='pending')Object.assign(prior,{baseVersion:current.version,base:prior.desired,desired:{...prior.desired,weight:94}});
  const prefix=kind==='duplicate'?[prior,prior]:[prior];
  const correction=prepareQueuedSet('owner',current,kind==='wrong source'?{...edit,trendSource:1}:edit,prefix);
  const entries=[...prefix,correction];
  const hold=kind==='confirmed'||kind==='unchanged';
  const eligible=hold||kind==='failed removal';
  assert.equal(queuedLoadStep('owner',current,entries,correction),eligible?0:null,kind);
  const flags=[];
  const result=await reconcileWorkoutQueue('owner',current,[],entries,async(p,previous)=>{
   if(p.setIndex===0)flags.push([p.autoNextLoad,p.trendSource]);
   const saved=structuredClone(apply(previous,p));
   const change=automaticLoadAfterEdit(previous,previous.items[0],saved.items,saved.items[0],p.setIndex,p);
   if(change)saved.items[0].results[change.index].weight=change.weight;
   return saved;
  },async q=>kind!=='failed removal'||q!==prior);
  assert.deepEqual(flags,[[hold,hold?2:undefined]],kind);
  assert.equal(result.session.items[0].results[3].weight,hold?96:kind==='manual'?99.125:100.8,kind);
 }
});

for(const mixed of [false,true])test('only new writes count toward a resumed load after older device cleanup, mixed: '+mixed,async()=>{
 const {first,current}=retainedReceipt(true);
 const second=prepareQueuedSet('owner',current,action(mixed?1:0,{
  occurrenceId:mixed?'extra':'slot',weight:100,targetRpe:8,actualRpe:8
 }),[first]);
 const index=mixed?0:1;
 const edit=action(index,{weight:100,targetRpe:8,actualRpe:9,autoNextLoad:true,step:0});
 for(const prior of [{...first,baseVersion:undefined},{...first,ownerId:'other'},
   {...first,desired:{...first.desired,weight:90}},{...first,baseVersion:current.version}]){
  const unverified=prepareQueuedSet('owner',current,edit,[second,prior]);
  assert.equal(unverified.predecessor,undefined);
  assert.equal(unverified.nextLoad.priorExercise,undefined);
  assert.equal(unverified.nextLoad.priorRound,undefined);
 }
 const last=prepareQueuedSet('owner',current,edit,[second,first]);
 const queue=[last,second,first];
 assert.equal(queuedLoadStep('owner',current,queue,last),0);
 const writes=[];
 const interrupted=await reconcileWorkoutQueue('owner',current,[],queue,async p=>{
  if(p.setIndex===index&&p.occurrenceId==='slot')throw Error('connection lost');
  writes.push(p);
  return apply(current,p);
 },async()=>true);
 assert.deepEqual(interrupted.remaining,[last]);
 assert.equal(writes.length,1);
 for(const variant of ['unchanged','later revision','different effort','manual']){
  const active=structuredClone(interrupted.session);
  if(variant==='later revision')active.version++;
  if(variant==='different effort')active.items[mixed?1:0].results[second.setIndex].actualRpe=7;
  const next=active.items[0].results[index+1];
  if(variant==='manual')Object.assign(next,{weight:99.125,weightSource:'manual'});
  const flags=[];
  const result=await reconcileWorkoutQueue('owner',active,[],structuredClone(interrupted.remaining),async p=>{
   flags.push([p.setIndex,p.autoNextLoad,p.step]);
   return apply(active,p);
  },async()=>true);
  assert.deepEqual(result.remaining,[]);
  const eligible=variant==='unchanged';
  assert.deepEqual(flags,[[index,eligible,eligible?0:undefined]],variant);
  if(variant==='manual')assert.equal(result.session.items[0].results[index+1].weight,99.125);
 }
});

for(const field of ['amount','weight']){
 for(const stage of ['before write','lost reply','history','newer reply']){
  test('offline RPE correction waits for a completed sibling with a reported '+field+' ('+stage+')',async()=>{
   const first=apply(session,action(0,{weight:0,actualRpe:null}));
   const second=apply(first,action(1,{weight:100,actualRpe:9}));
   const current={...apply(second,action(2,{done:false,weight:96.375,actualRpe:null})),completedSets:2};
   const edit=action(1,{weight:100,actualRpe:6,autoNextLoad:true,step:0});
   const entry=prepareQueuedSet('owner',current,edit);
   const saved=apply(current,edit);
   if(stage==='newer reply')saved.version++;
   const partial=structuredClone(stage==='before write'?current:saved);
   partial.items[0].results[0][field]=null;
   const closed=s=>finished(s,2);
   const writes=[],acks=[];
   const replay=(active,history,queue)=>reconcileWorkoutQueue('owner',active,history,queue,async p=>{
    writes.push(p);
    return stage==='newer reply'?partial:saved;
   },async q=>{acks.push(q.revision);return true;});
   const held=stage==='history'?await replay(null,[closed(partial)],[entry]):
    await replay(stage==='newer reply'?current:partial,[],[entry]);
   assert.equal(writes.length,stage==='newer reply'?1:0);
   assert.deepEqual(acks,[]);
   assert.deepEqual(held.remaining,[entry]);
   assert.equal(held.session,stage==='newer reply'?current:null);
   const confirmed=stage==='history'?await replay(null,[closed(saved)],held.remaining):
    await replay(stage==='before write'?current:saved,[],held.remaining);
   assert.equal(writes.length,['before write','newer reply'].includes(stage)?1:0);
   assert.deepEqual(acks,[entry.revision]);
   assert.deepEqual(confirmed.remaining,[]);
   if(confirmed.session){
    const rows=confirmed.session.items[0].results;
    assert.deepEqual([rows[0].weight,rows[1].actualRpe,rows[2].weight,rows[2].weightSource],[0,6,96.375,'manual']);
   }
  });
 }
}

test('retrospective history can explicitly omit a performed load or count',()=>{
 const past=structuredClone(session);
 past.status='completed';
 past.retrospective={source:'free',date:'2026-12-01',recordedAt:session.startedAt,durationMinutes:null,
  before:null,prescription:[],requestFingerprint:'synthetic'};
 past.items[0].results[0]={done:true,weight:null,amount:null};
 assert.equal(hasWorkoutRows(past),true);
 assert.equal(hasWorkoutRows({...past,status:'active'}),false);
 delete past.items[0].results[0].weight;
 assert.equal(hasWorkoutRows(past),false);
});

for(const scenario of ['pending undo','prescribed undo','earlier undo']){
 test('a reopened set cannot hide a later pain report across two reconnects: '+scenario,async()=>{
  const early=scenario==='earlier undo';
  const targetRpe=scenario==='prescribed undo'?8:null;
  const extra={occurrenceId:'extra',exerciseId:'goblet'};
  const recorded=action(early?0:1,{targetRpe,weight:97.125,actualRpe:7.5});
  const base={...session,plannedSets:6,items:[{...item,targetRpe},{...item,...extra,targetRpe:null}]};
  const start={...apply(base,recorded),completedSets:1};
  const undo={...recorded,done:false},other=action(early?1:0,{targetRpe,weight:100});
  const queue=[];
  for(const edit of [early?undo:other,action(0,{...extra,weight:40,targetRpe:8}),early?other:undo]){
   queue.push(prepareQueuedSet('owner',start,edit,queue));
  }
  let server=start;
  const writes=[];
  const commit=async p=>{
   assert.equal('localRound' in p,false);
   writes.push([p.occurrenceId,p.setIndex,p.autoNextLoad]);
   server={...apply(server,p),completedSets:server.completedSets+(p.done?1:-1)};
   if(p.occurrenceId==='extra'){
    if(p.setIndex===0)server.items[1].targetRpe=8;
    else server.items[1].targetRpes=[8,p.targetRpe,8];
   }
   return server;
  };
  const interrupt=async entries=>{
   const version=server.version;
   const result=await reconcileWorkoutQueue('owner',server,[],entries,async p=>{
    if(server.version!==version)throw Error('disconnected');
    return commit(p);
   },async()=>true);
   assert.deepEqual(result.conflicts,[]);
   return structuredClone(result.remaining);
  };
  const partial=await interrupt(queue);
  partial.push(prepareQueuedSet('owner',server,action(1,{...extra,targetRpe:9,actualRpe:7.5,
   weight:36.125,painDuring:4,autoNextLoad:true,step:0}),partial));
  const pending=await interrupt(partial);
  assert.equal(pending.length,2);
  const local=localWorkoutView(server,'owner',pending);
  assert.equal(duringPain(local.items),4);
  assert.deepEqual(local.items[1].targetRpes,[8,9,8]);
  assert.equal(local.items[0].results[recorded.setIndex].done,false);
  assert.equal(local.items[1].results[1].weight,36.125);
  assert.equal(local.items[1].results[1].weightSource,'manual');
  assert.equal(local.completedSets,3);
  assert.ok(nextSetLoad(server.items[1],0,server,0).weight>0);
  assert.equal(nextSetLoad(local.items[1],1,local,0).weight,null);
  assert.equal(matchQueuedSet(pending[1],'owner',server),'conflict');
  for(const change of ['missing','different weight','different revision','changed effort','missing undo marker']){
   if(!early&&change==='missing undo marker')continue;
   const rows=structuredClone(pending),current=structuredClone(server);
   if(change==='missing')delete rows[0].localRound;
   if(change==='different weight')current.items[0].results[0].weight=77;
   if(change==='different revision')current.version++;
   if(change==='changed effort')rows[0].desired.actualRpe=6;
   if(change==='missing undo marker')delete rows[0].localRound[0].reopened;
   assert.equal(localQueueMatch(rows[1],'owner',current,rows),'conflict',change);
  }
  const result=await reconcileWorkoutQueue('owner',server,[],[partial[0],...pending].reverse(),commit,async()=>true);
  assert.deepEqual(result.remaining,[]);
  assert.deepEqual(writes,[['slot',0,false],['extra',0,false],['slot',1,false],['extra',1,false]]);
  assert.deepEqual(server.items[1],local.items[1]);
  assert.equal(server.completedSets,3);
 });
}


for(const weightSource of ['automatic',undefined])for(const closed of [false,true]){
 test('a lost RPE correction followed by a matching manual choice clears once, '+(weightSource??'planned')+', closed='+closed,async()=>{
  const base={...session,completedSets:1,items:[{...item,targetRpe:8,results:[
   {done:true,amount:8,weight:100,weightSource,actualRpe:6},
   {done:false,amount:8,weight:96.375,weightSource:'manual',actualRpe:null},item.results[2]
  ]}]};
  const edit=action(0,{weight:100,weightSource,actualRpe:9,targetRpe:8,autoNextLoad:true,step:0});
  const entry=prepareQueuedSet('owner',base,edit);
  let writes=0,acks=0,calculation;
  const lost=await reconcileWorkoutQueue('owner',base,[],[entry],async p=>{
   writes++;
   calculation=p.autoNextLoad;
   throw Error('lost response');
  },async()=>{acks++;return true;});
  assert.equal(calculation,false);
  assert.deepEqual(lost.remaining,[entry]);
  const corrected=apply(base,edit);
  const manual=apply(corrected,{...edit,weightSource:'manual'});
  const current=closed?finished({...manual,version:manual.version+1}):manual;
  const retry=async(snapshot,record=entry,owner='owner')=>reconcileWorkoutQueue(owner,
   closed?null:snapshot,closed?[snapshot]:[],[record],async()=>{writes++;throw Error('duplicate');},async()=>{acks++;return true;});
  // Require the same owner, revision evidence and all reported values.
  for(const patch of [{weight:99},{actualRpe:8},{amount:7},{painDuring:3},{done:false}]){
   const changed=structuredClone(current);
   Object.assign(changed.items[0].results[0],patch);
   assert.deepEqual((await retry(changed)).conflicts,[entry]);
  }
  assert.deepEqual((await retry(current,entry,'other')).conflicts,[entry]);
  for(const baseVersion of [undefined,0,current.version-1,current.version,current.version+1]){
   const stale={...entry,baseVersion};
   assert.deepEqual((await retry(current,stale)).conflicts,[stale]);
  }
  const otherEdit={...entry,base:{...entry.base,weight:98}};
  assert.deepEqual((await retry(current,otherEdit)).conflicts,[otherEdit]);
  assert.equal(acks,0);
  assert.equal(matchQueuedSet(entry,'owner',current),'conflict');
  assert.equal(localQueueMatch(entry,'owner',current,[entry]),'acknowledged');
  const result=await retry(current);
  assert.deepEqual(result.acknowledged,[entry]);
  assert.deepEqual(result.remaining,[]);
  assert.deepEqual(result.conflicts,[]);
  assert.deepEqual([writes,acks],[1,1]);
  assert.deepEqual(current.items[0].results.slice(0,2).map(r=>[r.actualRpe,r.weight,r.weightSource]),[[9,100,'manual'],[null,96.375,'manual']]);
 });
}

test('a matching history row without a reliable finish keeps its own queue entry and permits an unrelated workout to sync',async()=>{
 const entry=q(0,{weight:96.375,actualRpe:6,painDuring:2});
 const saved=finished(apply(session,action(0,{weight:96.375,actualRpe:6,painDuring:2})));
 const other={...session,id:'next-workout'};
 const next=prepareQueuedSet('owner',other,action());
 const writes=[],acks=[];
 const replay=(active,row,queue)=>reconcileWorkoutQueue('owner',active,[row],queue,
  async payload=>{writes.push(payload.id);return apply(other,payload);},
  async q=>{acks.push(q.revision);return true;});
 const held=await replay(other,{...saved,finishedAt:null},[entry,next]);
 assert.deepEqual(held.remaining,[entry]);
 assert.deepEqual(held.conflicts,[entry]);
 assert.deepEqual(acks,[next.revision]);
 const clean=await replay(held.session,saved,held.remaining);
 assert.deepEqual(clean.remaining,[]);
 assert.deepEqual(acks,[next.revision,entry.revision]);
 assert.deepEqual(writes,[other.id]);
});

test('a partial warm-up cannot release the pain hold or confirm an offline work set',async()=>{
 const warmup={weight:55,amount:6,done:true,painDuring:2};
 const warmupSets=[{weight:50,amount:6}];
 const exercise={...item,targetRpe:8,warmupSets,prescription:{...item,warmupSets},warmupResults:[warmup]};
 const initial={...session,items:[exercise]};
 const edit=action(0,{weight:100,actualRpe:6,targetRpe:8,autoNextLoad:true,step:0});
 const entry=prepareQueuedSet('owner',initial,edit);
 const saved=apply(initial,edit);
 assert.ok(hasWorkoutRows(saved));
 assert.equal(nextSetLoad(saved.items[0],0,saved,0).weight,null);
 const swapped={...exercise,swappedFrom:'original',warmupSets:[],warmupResults:[]};
 assert.ok(hasWorkoutRows({...initial,items:[swapped]},initial));
 let writes=0,acks=0;
 const replay=(active,history)=>reconcileWorkoutQueue('owner',active,history,[entry],
  async()=>{writes++;return saved;},async()=>{acks++;return true;});
 for(const change of [
  {warmupResults:undefined},{warmupResults:[]},{warmupResults:[null]},
  {warmupSets:undefined,warmupResults:undefined},{warmupResults:[{...warmup,painDuring:'2'}]},
  {warmupResults:[{...warmup,done:null}]},{warmupResults:[{...warmup,weight:null}]},
  {warmupResults:[{...warmup,amount:101}]},{warmupResults:[{...warmup,actualRpe:7.25}]}
 ]){
  const partial={...initial,items:[{...exercise,...change}]};
  assert.equal(hasWorkoutRows(partial),false,JSON.stringify(change));
  const held=await replay(partial,[]);
  assert.equal(held.session,null);
  assert.deepEqual(held.remaining,[entry]);
  const history=finished({...saved,items:[{...saved.items[0],...change}]});
  assert.deepEqual((await replay(null,[history])).remaining,[entry]);
 }
 assert.deepEqual([writes,acks],[0,0]);
 assert.deepEqual((await replay(null,[finished(saved)])).remaining,[]);
 assert.deepEqual([writes,acks],[0,1]);
});

for(const variant of ['confirmed','manual','new revision','changed effort','missing version','unconfirmed','same revision','gap']){
 test('first target load after device cleanup · '+variant,async()=>{
  const start={...session,plannedSets:5,items:[{...item,targetRpe:null,sets:5,
   results:Array.from({length:5},()=>({...item.results[0]}))}]};
  const first=prepareQueuedSet('owner',start,action(0,{weight:100,targetRpe:null,actualRpe:8}));
  const current=apply(start,{...action(0),...first.desired});
  const second=prepareQueuedSet('owner',current,action(1,{weight:100,targetRpe:8,actualRpe:8}),[first]);
  if(variant==='missing version')delete first.baseVersion;
  if(variant==='same revision')first.baseVersion=current.version;
  if(variant==='unconfirmed')first.desired.weight=98;
  const index=variant==='gap'?3:2;
  const last=prepareQueuedSet('owner',current,action(index,{weight:100,targetRpe:8,actualRpe:9,autoNextLoad:true,step:0}),[second,first]);
  // The earlier set was already confirmed at the time of the second write.
  // Only that second write advanced the version during the interrupted replay.
  const resumed=apply(current,{...action(1),...second.desired});
  const exercise=resumed.items[0];
  exercise.targetRpe=8;
  exercise.targetRpes=[null,8,8,8,8];
  if(variant==='new revision')resumed.version++;
  if(variant==='changed effort')exercise.results[1].actualRpe=6;
  if(variant==='manual')Object.assign(exercise.results[index+1],{weight:99.125,weightSource:'manual'});
  const writes=[];
  const result=await reconcileWorkoutQueue('owner',resumed,[],[structuredClone(last)],async p=>{
   writes.push(p.autoNextLoad);
   return apply(resumed,p);
  },async()=>true);
  assert.deepEqual(result.remaining,[]);
  assert.deepEqual(writes,[variant==='confirmed']);
  if(variant==='manual')assert.equal(result.session.items[0].results[index+1].weight,99.125);
 });
}

for(const variant of ['confirmed','unverified cleanup','same revision','changed effort','changed sibling','later version',
 'lost proof','replaced device entry','manual','pain','target change','skipped set']){
 test('first target override after cleanup in an alternating workout · '+variant,async()=>{
  const bench={...item,sets:5,targetRpe:null,results:Array.from({length:5},()=>({...item.results[0]}))};
  const goblet={...structuredClone(item),occurrenceId:'extra',exerciseId:'goblet',targetRpe:7};
  const start={...session,plannedSets:8,items:[bench,goblet]};
  const first=prepareQueuedSet('owner',start,action(0,{weight:100,targetRpe:null,actualRpe:8}));
  const current=apply(start,{...action(0),...first.desired});
  const second=prepareQueuedSet('owner',current,action(1,{weight:100,targetRpe:8,actualRpe:8}),[first]);
  const sibling=prepareQueuedSet('owner',current,action(0,{exerciseId:'goblet',occurrenceId:'extra',
   targetRpe:variant==='target change'?8:7,painDuring:variant==='pain'?3:0}),[first,second]);
  if(variant==='unverified cleanup')delete first.baseVersion;
  if(variant==='same revision')first.baseVersion=current.version;
  const index=variant==='skipped set'?3:2;
  const last=prepareQueuedSet('owner',current,action(index,{weight:100,targetRpe:7.5,actualRpe:9,autoNextLoad:true,step:0}),
   [sibling,first,second]);
  const resumed=apply(apply(structuredClone(current),queuedSetPayload(second,current)),queuedSetPayload(sibling,current));
  resumed.items[0].targetRpe=8;
  resumed.items[0].targetRpes=[null,8,8,8,8];
  if(variant==='target change')resumed.items[1].targetRpes=[8,7,7];
  if(variant==='later version')resumed.version++;
  if(variant==='changed effort')resumed.items[0].results[1].actualRpe=6;
  if(variant==='changed sibling')resumed.items[1].results[0].weight=38;
  if(variant==='lost proof')delete last.nextLoad.priorRound;
  if(variant==='manual')Object.assign(resumed.items[0].results[index+1],{weight:99.125,weightSource:'manual'});
  const entries=variant==='replaced device entry'?[{...sibling,revision:'replaced'},last]:[last];
  const writes=[];
  const result=await reconcileWorkoutQueue('owner',resumed,[],structuredClone(entries),async p=>{
   writes.push(p.autoNextLoad);
   const next=apply(resumed,p);
   next.items[0].targetRpes=[...resumed.items[0].targetRpes];
   next.items[0].targetRpes[index]=p.targetRpe;
   return next;
  },async()=>true);
  const conflict=['changed effort','changed sibling','later version'].includes(variant);
  assert.deepEqual(writes,conflict?[]:[variant==='confirmed']);
  assert.equal(result.remaining.length,conflict?1:0);
  if(variant==='manual')assert.equal(result.session.items[0].results[index+1].weight,99.125);
 });
}

for(const variant of ['continuous','lost reply','removed','manual','pain','later conflict','later gap','changed effort',
 'version jump','replacement','failed cleanup','missing proof','legacy','wrong count','missing revision','other owner','later bench','unfinished']){
 test('offline RPE corrections before switching exercises · '+variant,async()=>{
  const bench={...structuredClone(item),targetRpe:8,results:[
   {done:true,weight:100,weightSource:'manual',amount:8,actualRpe:7},
   {done:true,weight:100,weightSource:'manual',amount:8,actualRpe:6},
   {done:false,weight:105,weightSource:'automatic',amount:8,actualRpe:null}
  ]};
  if(variant==='manual')Object.assign(bench.results[2],{weight:96.375,weightSource:'manual'});
  const extra={...structuredClone(item),exerciseId:'goblet',occurrenceId:'extra',targetRpe:7};
  const base={...session,completedSets:2,plannedSets:6,items:[bench,extra]};
  const first=prepareQueuedSet('owner',base,action(0,{weight:100,targetRpe:8,actualRpe:8}));
  const second=prepareQueuedSet('owner',base,action(1,{weight:100,targetRpe:8,actualRpe:9,autoNextLoad:true,step:0}),[first]);
  const later=prepareQueuedSet('owner',base,action(variant==='later gap'?1:0,{exerciseId:'goblet',occurrenceId:'extra',
   targetRpe:7,painDuring:variant==='pain'?3:0}),[first,second]);
  const queue=[first,second,later];
  if(variant==='later bench')queue.push(prepareQueuedSet('owner',base,action(2,{weight:95,targetRpe:8}),queue));
  if(variant==='later conflict')later.base.weight=98;
  if(variant==='other owner')later.ownerId='other';
  if(variant==='unfinished')later.desired.done=false;
  if(variant==='missing proof')delete second.predecessor;
  if(variant==='legacy')delete second.predecessor.revisions;
  if(variant==='wrong count')second.predecessor.revisions=[first.revision,first.revision];
  if(variant==='missing revision')second.predecessor.revisions=[''];
  let current=base;
  const writes=[];
  const write=async p=>{
   assert.equal('predecessor' in p||'nextLoad' in p,false);
   writes.push([p.occurrenceId,p.setIndex,p.autoNextLoad]);
   const saved=apply(current,p),i=saved.items.findIndex(x=>x.occurrenceId===p.occurrenceId);
   const change=automaticLoadAfterEdit(current,current.items[i],saved.items,saved.items[i],p.setIndex,p);
   if(change)Object.assign(saved.items[i].results[change.index],{weight:change.weight,weightSource:'automatic'});
   current=saved;
   return saved;
  };
  if(variant!=='continuous'){
   await write(queuedSetPayload(first,base));
   if(variant==='removed')queue.shift();
   if(variant==='version jump')current.version++;
   if(variant==='changed effort'){current.items[0].results[0].actualRpe=7.5;queue.shift();}
   if(variant==='replacement')first.revision='replacement';
  }
  const result=await reconcileWorkoutQueue('owner',current,[],structuredClone(queue),write,
   async q=>variant!=='failed cleanup'||q.key!==first.key);
  assert.equal(result.error,null);
  assert.equal(writes.filter(([slot,i])=>slot==='slot'&&i===0).length,1);
  const allow=['continuous','lost reply','removed'].includes(variant);
  assert.deepEqual(writes.filter(([slot,i])=>slot==='slot'&&i===1),[['slot',1,allow]]);
  const [,edited,next]=result.session.items[0].results;
  assert.equal(edited.actualRpe,9);
  if(variant!=='later bench')assert.deepEqual([next.weight,next.weightSource],
   variant==='manual'?[96.375,'manual']:[allow?97.5:105,'automatic']);
  if(allow)assert.deepEqual([result.remaining.length,writes.length],[0,3]);
 });
}

for(const order of ['before','after'])for(const variant of ['same exercise','other exercise','lost reply','failed cleanup','manual','pain','duplicate','changed source','changed base','missing version','different owner']){
 test('re-saving an unchanged set offline '+order+' an RPE correction · '+variant,async()=>{
  const {current,index}=retainedReceipt(true,true);
  const earlier=variant==='same exercise';
  if(earlier){
   current.items[0].results.unshift({...current.items[1].results[0]});
   current.items[0].sets++;
   current.plannedSets++;
   current.completedSets++;
  }
  const i=earlier?index+1:index;
  const row=current.items[0].results[i+1];
  if(variant==='manual')Object.assign(row,{weight:96.375,weightSource:'manual'});
  const location=earlier?'slot':'extra';
  const existing=current.items[earlier?0:1].results[0];
  if(variant==='pain')existing.painDuring=3;
  const correction=action(i,{weight:100,actualRpe:9,targetRpe:8,autoNextLoad:true,step:0});
  const firstEdit=order==='after'?prepareQueuedSet('owner',current,correction):null;
  const repeat=prepareQueuedSet('owner',current,action(0,{...existing,occurrenceId:location,targetRpe:8}),firstEdit?[firstEdit]:[]);
  assert.deepEqual(repeat.base,repeat.desired);
  if(variant==='changed source')repeat.base.weightSource='automatic';
  if(variant==='changed base')repeat.base.actualRpe=7;
  if(variant==='missing version')delete repeat.baseVersion;
  if(variant==='different owner')repeat.ownerId='another';
  const repeats=variant==='duplicate'?[repeat,repeat]:[repeat];
  const edit=firstEdit??prepareQueuedSet('owner',current,correction,repeats);
  const entries=[edit,...repeats],writes=[];
  let server=current;
  const replay=rows=>reconcileWorkoutQueue('owner',server,[],rows,async p=>{
   writes.push([p.occurrenceId,p.setIndex,p.autoNextLoad]);
   const saved=structuredClone(apply(server,p));
   const change=automaticLoadAfterEdit(server,server.items[0],saved.items,saved.items[0],i,p);
   if(change)Object.assign(saved.items[0].results[change.index],{weight:change.weight,weightSource:'automatic'});
   server=saved;
   if(variant==='lost reply')throw Error('offline');
   return saved;
  },async q=>variant!=='failed cleanup'||q.key!==repeat.key);
  let result=await replay(entries);
  if(variant==='lost reply'){
   assert.deepEqual(result.remaining,[edit]);
   result=await replay(structuredClone(result.remaining));
  }
  const adjust=['same exercise','other exercise','lost reply'].includes(variant);
  assert.deepEqual(writes,[['slot',i,adjust]]);
  assert.equal(queuedLoadStep('owner',current,entries,edit),adjust||variant==='failed cleanup'?0:null);
  assert.equal(result.remaining.length,['different owner','failed cleanup'].includes(variant)?1:0);
  const saved=result.session.items[0],next=saved.results[i+1];
  assert.deepEqual([saved.targetRpe,saved.results[i].actualRpe],[8,9]);
  assert.deepEqual([next.weight,next.weightSource],variant==='manual'?[96.375,'manual']:[adjust?97.5:105,'automatic']);
 });
}

for(const lost of [false,true])test('unchanged set between corrections · '+(lost?'lost first reply':'reconnect'),async()=>{
 const {current}=retainedReceipt(true,true);
 const bench=current.items[0];
 bench.results.unshift({...current.items[1].results[0]});
 bench.sets++;
 current.plannedSets++;
 current.completedSets++;
 const queue=[];
 for(const a of [
  action(0,{weight:100,actualRpe:7,targetRpe:8}),
  action(0,{occurrenceId:'extra',weight:100,actualRpe:8,targetRpe:8}),
  action(1,{weight:100,actualRpe:9,targetRpe:8,autoNextLoad:true,step:0}),
 ])queue.push(prepareQueuedSet('owner',current,a,queue));
 let server=current;
 const writes=[];
 const replay=rows=>reconcileWorkoutQueue('owner',server,[],rows,async p=>{
  writes.push([p.occurrenceId,p.setIndex,p.autoNextLoad]);
  const saved=structuredClone(apply(server,p));
  const change=automaticLoadAfterEdit(server,server.items[0],saved.items,saved.items[0],p.setIndex,p);
  if(change)Object.assign(saved.items[0].results[change.index],{weight:change.weight,weightSource:'automatic'});
  server=saved;
  if(lost&&writes.length===1)throw Error('offline');
  return saved;
 },async()=>true);
 let result=await replay(queue);
 if(lost)result=await replay(structuredClone(result.remaining));
 assert.deepEqual(writes,[['slot',0,false],['slot',1,true]]);
 assert.deepEqual(result.remaining,[]);
 assert.equal(result.session.items[0].results[2].weight,97.5);
});

for(const variant of ['confirmed','incomplete','lost reply','manual','failed cleanup','foreign','malformed']){
 test('an interleaved history receipt and an unchanged set during offline RPE correction · '+variant,async()=>{
  const {current}=retainedReceipt(true,true);
  const old={...session,id:'previous-workout'};
  const previous=prepareQueuedSet('owner',old,action());
  const history=finished(apply(old,action()));
  if(variant==='incomplete')history.finishedAt=null;
  if(variant==='foreign')previous.ownerId='another';
  if(variant==='malformed')previous.key='broken';
  if(variant==='manual')Object.assign(current.items[0].results[1],{weight:96.375,weightSource:'manual'});
  const edit=prepareQueuedSet('owner',current,action(0,{weight:100,actualRpe:9,targetRpe:8,autoNextLoad:true,step:0}));
  const repeat=prepareQueuedSet('owner',current,action(0,{occurrenceId:'extra',weight:100,actualRpe:8,targetRpe:8}),[edit]);
  previous.createdAt=edit.createdAt+1;
  repeat.createdAt=edit.createdAt+2;
  const entries=[repeat,previous,edit],writes=[];
  const preview=queuedLoadStep('owner',current,entries,edit);
  let server=current;
  const replay=rows=>reconcileWorkoutQueue('owner',server,[history],rows,async p=>{
   writes.push([p.id,p.setIndex,p.autoNextLoad]);
   const saved=structuredClone(apply(server,p));
   const change=automaticLoadAfterEdit(server,server.items[0],saved.items,saved.items[0],p.setIndex,p);
   if(change)Object.assign(saved.items[0].results[change.index],{weight:change.weight,weightSource:'automatic'});
   server=saved;
   if(variant==='lost reply')throw Error('offline');
   return saved;
  },async q=>variant!=='failed cleanup'||q.key!==repeat.key);
  let result=await replay(entries);
  if(variant==='lost reply'){
   assert.deepEqual(result.remaining,[edit]);
   result=await replay(structuredClone(result.remaining));
  }
  if(variant==='confirmed')assert.deepEqual(result.acknowledged,[repeat,previous,edit]);
  const adjust=['confirmed','incomplete','lost reply'].includes(variant);
  const conflict=['incomplete','foreign','malformed'].includes(variant);
  assert.equal(preview,adjust||variant==='failed cleanup'?0:null);
  assert.deepEqual(writes,[[current.id,0,adjust]]);
  assert.deepEqual(result.conflicts,conflict?[previous]:[]);
  assert.deepEqual(result.remaining,conflict?[previous]:variant==='failed cleanup'?[repeat]:[]);
  const exercise=result.session.items[0],next=exercise.results[1];
  assert.deepEqual([exercise.targetRpe,exercise.results[0].actualRpe],[8,9]);
  assert.deepEqual([next.weight,next.weightSource],variant==='manual'?[96.375,'manual']:[adjust?97.5:105,'automatic']);
 });
}

const ranges=[{min:8,max:10},{min:6,max:8},{min:5,max:5}];
function rangedWorkout(){
 const prescription={...defaultPrescription('bench'),sets:3,reps:8,repsMax:10,targetRpe:8,setReps:structuredClone(ranges)};
 const first={...structuredClone(prescription),prescription,occurrenceId:'slot',name:'Bench',results:[
  {done:true,amount:8,weight:100,weightSource:'manual',actualRpe:9},
  {done:false,amount:6,weight:103.125,weightSource:'manual',actualRpe:null},
  {done:false,amount:5,weight:20,actualRpe:null}
 ]};
 return {...session,plannedSets:6,completedSets:2,items:[first,{...structuredClone(first),occurrenceId:'other'}]};
}

for(const [name,damage] of [
 ['missing range',i=>i.setReps.pop()],
 ['unreadable original dose',i=>{i.prescription.setReps[1]=null;}],
 ['object instead of a list',i=>{i.setReps={length:3};}],
 ['inverted bounds',i=>{i.setReps[1].max=4;}],
 ['fractional bound',i=>{i.setReps[0].min=7.5;}],
 ['out of range',i=>{i.setReps[0].max=101;}],
 ['missing prescription ranges',i=>{delete i.setReps;}]
]){
 test('incomplete repetition prescription blocks replay before writing · '+name,async()=>{
  const current=rangedWorkout();
  const entry=prepareQueuedSet('owner',current,action(0,{weight:100,targetRpe:8,actualRpe:6}));
  const damaged=structuredClone(current);
  damage(damaged.items[0]);
  assert.equal(hasWorkoutRows(damaged),false);
  let writes=0,acks=0;
  const held=await reconcileWorkoutQueue('owner',damaged,[],[entry],async()=>{writes++;return damaged;},async()=>{acks++;return true;});
  assert.deepEqual([writes,acks],[0,0]);
  assert.deepEqual(held.remaining,[entry]);
 });
}

for(const [name,damage] of [
 ['next set maximum',([i])=>{i.setReps[1].max=12;}],
 ['completed set minimum',([i])=>{i.setReps[0].min=7;}],
 ['exercise fallback',([i])=>{i.repsMax=12;}],
 ['lost original range',([i])=>{delete i.prescription.setReps;}],
 ['invalid original range',([i])=>{i.prescription.setReps[1]=null;}],
 ['second occurrence',([,i])=>{i.setReps[0].max=11;}],
 ['same change on both copies',([i])=>{i.prescription.setReps[1].min=i.setReps[1].min=5;}]
]){
 test('an RPE correction cannot also change the repetition plan · '+name,async()=>{
  const current=rangedWorkout();
  const edit=action(0,{weight:100,targetRpe:8,actualRpe:6,autoNextLoad:true,step:0});
  const entry=prepareQueuedSet('owner',current,edit);
  const saved=structuredClone(apply(current,edit));
  const reply=structuredClone(saved);
  damage(reply.items);
  let writes=0,acks=0;
  const replay=(active,queue)=>reconcileWorkoutQueue('owner',active,[],queue,async()=>{writes++;return reply;},async()=>{acks++;return true;});
  const held=await replay(current,[entry]);
  assert.equal(held.session===current,true);
  assert.deepEqual(held.remaining,[entry]);
  assert.deepEqual([writes,acks],[1,0]);
  const recovered=await replay(saved,held.remaining);
  assert.deepEqual(recovered.acknowledged,[entry]);
  assert.deepEqual([writes,acks],[1,1]);
  const [first,next]=recovered.session.items[0].results;
  assert.deepEqual([first.actualRpe,next.weight,next.weightSource],[6,103.125,'manual']);
 });
}

test('repetition ranges keep their own count after an extra set and accept reordered JSON keys',async()=>{
 const current=rangedWorkout();
 const exercise=current.items[0];
 exercise.sets++;
 exercise.setReps.push({min:8,max:10});
 exercise.results.push({done:false,amount:8,weight:20,actualRpe:null});
 current.plannedSets++;
 const edit=action(0,{weight:100,targetRpe:8,actualRpe:6});
 const entry=prepareQueuedSet('owner',current,edit);
 const saved=structuredClone(apply(current,edit));
 saved.items[0].setReps[1]={max:8,min:6};
 assert.equal(hasWorkoutRows(saved),true);
 const result=await reconcileWorkoutQueue('owner',current,[],[entry],async()=>saved,async()=>true);
 assert.deepEqual(result.acknowledged,[entry]);
});
