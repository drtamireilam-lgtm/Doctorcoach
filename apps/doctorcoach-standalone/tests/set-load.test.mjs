import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {setEstimated1RM,nextSetLoad,previewNextSetLoad,automaticSetDraft,pendingSetLoadStatus,openingSetLoad} from '../lib/set-load.ts';import {platform,client} from './platform-db.mjs';import {defaultPrescription,nextLoad} from '../lib/training.ts';
import {sessionOpeningLoad} from '../lib/session-opening-load.ts';
import {toKg} from '../lib/load-units.ts';
const item=(rpe=8)=>({...defaultPrescription('goblet'),name:'בדיקה',sets:2,reps:5,weight:100,targetRpe:8,results:[{done:true,amount:5,weight:100,actualRpe:rpe},{done:false,amount:5,weight:100,actualRpe:null}]});
const session={before:0,after:null};

test('a next-set edit suspends the previous row estimate without losing its own e1RM',()=>{
 const exercise=item(6),source=exercise.results[0],current={...session,hasNextDraft:true};
 const before=structuredClone(exercise);
 const held=previewNextSetLoad(exercise,0,current,source);
 assert.deepEqual([held.weight,held.calculatedWeight,held.relativePercent],[null,null,null]);
 assert.equal(held.estimate,setEstimated1RM(source,'reps'));
 assert.match(previewNextSetLoad(exercise,0,{...current,hasDraftPain:true},source).text,/כאב/);
 assert.equal(previewNextSetLoad(exercise,0,session,source).weight,105);
 assert.deepEqual(exercise,before);
});

test('a correction affecting the three-set trend suspends the later preview until resolved',()=>{
 const exercise=declining();
 exercise.results[0].weight=95;
 const preview=ctx=>previewNextSetLoad(exercise,2,ctx,exercise.results[2],0);
 assert.ok(preview(session).weight>96);
 assert.equal(preview({...session,hasEarlierDraft:true}).weight,null);
 exercise.results[0].weight=100;
 assert.equal(preview(session).weight,96);
});

test('unreadable workout storage suspends estimates until the device changes are verified',()=>{
 const exercise=item(6),source=exercise.results[0],held={...session,storageRetry:true};
 const before=structuredClone(exercise);
 const preview=previewNextSetLoad(exercise,0,held,source,0);
 assert.deepEqual([preview.weight,preview.calculatedWeight,preview.relativePercent],[null,null,null]);
 assert.equal(preview.estimate,setEstimated1RM(source,'reps'));
 assert.match(preview.text,/במכשיר/);
 assert.match(nextSetLoad(exercise,0,{...held,hasDraftPain:true}).text,/כאב/);
 assert.equal(previewNextSetLoad(exercise,0,{...held,storageRetry:false},source,0).weight,105);
 assert.deepEqual(exercise,before);
});

test('a failed storage check keeps the last load editable without confirming or recalculating it',()=>{
 const exercise=item(6),held={...session,storageRetry:true};
 const saved={...exercise.results[1],targetRpe:8,weight:105,weightSource:'automatic'};
 const edited={...saved,targetRpe:6};
 const manual={...edited,weight:91.375,weightSource:'manual'};
 assert.deepEqual(pendingSetLoadStatus(exercise,1,held,saved),{state:'review',recommendation:null});
 assert.equal(automaticSetDraft(exercise,1,held,edited),edited);
 assert.equal(automaticSetDraft(exercise,1,held,manual),manual);
 assert.equal(pendingSetLoadStatus(exercise,1,held,manual).state,'manual');
 assert.equal(pendingSetLoadStatus(exercise,1,session,saved).state,'automatic');
 assert.equal(automaticSetDraft(exercise,1,session,edited).weight,100);
});

test('an earlier correction suspends automatic load confirmation until reconciled',()=>{
 const exercise=item(6),held={...session,hasEarlierDraft:true};
 const draft={...exercise.results[1],targetRpe:8,weight:105,weightSource:'automatic'};
 assert.equal(pendingSetLoadStatus(exercise,1,session,draft).state,'automatic');
 assert.deepEqual(pendingSetLoadStatus(exercise,1,held,draft),{state:'review',recommendation:null});
 assert.equal(pendingSetLoadStatus(exercise,1,held,{...draft,weightSource:'manual'}).state,'manual');
 assert.equal(pendingSetLoadStatus(exercise,1,held,{...draft,actualRpe:9}).state,'recorded');
 assert.equal(pendingSetLoadStatus(exercise,1,held,{...draft,weightSource:undefined}).state,'planned');
});

test('editing the next target cannot increase weight from a superseded effort',()=>{
 const exercise=item(8),held={...session,hasEarlierDraft:true};
 const draft={...exercise.results[1],targetRpe:9,weight:100,weightSource:'automatic'};
 assert.ok(automaticSetDraft(exercise,1,session,draft).weight>100);
 assert.equal(automaticSetDraft(exercise,1,held,draft),draft);
 exercise.results[0].actualRpe=9;
 assert.equal(automaticSetDraft(exercise,1,session,draft).weight,100);
 const manual={...draft,weight:98,weightSource:'manual'};
 assert.equal(automaticSetDraft(exercise,1,held,manual),manual);
 assert.equal(automaticSetDraft(exercise,1,session,manual),manual);
});

test('local pain in a different set suspends preview and auto-fill without changing recorded loads',()=>{
 const exercise=item(6),current={...session,items:[exercise],hasDraftPain:true};
 const before=structuredClone(exercise);
 const draft={...exercise.results[1],targetRpe:8,weight:105,weightSource:'automatic'};
 const preview=previewNextSetLoad(exercise,0,current,exercise.results[0]);
 assert.equal(preview.weight,null);
 assert.match(preview.text,/כאב/);
 assert.equal(automaticSetDraft(exercise,1,current,{...draft,amount:7}).weight,105);
 assert.deepEqual(pendingSetLoadStatus(exercise,1,current,draft),{state:'review',recommendation:null});
 assert.deepEqual(pendingSetLoadStatus(exercise,1,current,{...draft,weight:96.375,weightSource:'manual'}),{state:'manual',recommendation:null});
 assert.equal(previewNextSetLoad(exercise,0,{...current,hasDraftPain:false},exercise.results[0]).weight,105);
 assert.deepEqual(exercise,before);
});

const declining=()=>({...item(6),sets:4,results:[100,98,96].map(weight=>({done:true,amount:5,weight,actualRpe:6})).concat([{done:false,amount:5,weight:96,actualRpe:null}])});
test('three declining working-set estimates prevent an increase without inventing a fatigue reduction',()=>{
 const i=declining(),before=JSON.stringify(i),result=nextSetLoad(i,2,session,0);
 assert.equal(result.weight,96);assert.equal(result.fatigueLimited,true);
 assert.equal(JSON.stringify(i),before);
 i.targetRpe=6;assert.equal(nextSetLoad(i,2,session,0).weight,96);
 i.results[2].actualRpe=9;assert.ok(nextSetLoad(i,2,session,0).weight<96);
});
test('equipment rounding cannot increase or truncate a held manual decimal load',()=>{
 const i=declining();i.results[2].weight=96.125;
 for(const step of [0,.25,2.5,5])assert.equal(nextSetLoad(i,2,session,step).weight,96.125);
});
test('stable, insufficient, gapped or invalid prior data cannot invent a fatigue trend',()=>{
 for(const edit of [i=>i.results[0].weight=98,i=>i.results[1].done=false,i=>i.results[0].actualRpe=null,i=>i.results[0].amount=11]){
  const i=declining();edit(i);assert.ok(nextSetLoad(i,2,session,0).weight>96);assert.notEqual(nextSetLoad(i,2,session,0).fatigueLimited,true);
 }
 assert.equal(nextSetLoad(item(6),0,session,0).weight,105);
});
test('draft preview shares the fatigue ceiling and cannot bypass exercise or pain gates',()=>{
 const i=declining();i.results[2].done=false;
 assert.equal(previewNextSetLoad(i,2,session,i.results[2],0).weight,96);
 for(const patch of [{unit:'seconds'},{workoutSection:'warmup'},{load:{basis:'per-side'}}])assert.equal(previewNextSetLoad({...i,...patch},2,session,i.results[2],0).weight,null);
 assert.equal(previewNextSetLoad(i,2,{before:1,after:null},i.results[2],0).weight,null);
});
test('fatigue ceiling persists through reload while manual decimal choice remains authoritative',async t=>{
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:4,reps:5,weight:100,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 for(const [setIndex,weight] of [100,98,96].entries())s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex,done:true,amount:5,weight,actualRpe:6,autoNextLoad:true,step:0});
 assert.equal((await f.training.feed(client.userId)).active.items[0].results[3].weight,96);
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:3,done:false,amount:5,weight:93.125,weightSource:'manual'});
 const result=(await f.training.feed(client.userId)).active.items[0].results[3];
 assert.equal(result.weight,93.125);assert.equal(result.weightSource,'manual');
 assert.equal((await f.training.getPlan(client.userId))[0].weight,100);
});
test('editing next reps or target updates the actual weight field from the previous completed set with equipment rounding and safety cap',()=>{
 const i=item(6);i.results[0]={done:true,amount:8,weight:20,actualRpe:6};i.results[1]={done:false,amount:10,weight:20,actualRpe:null};
 const before=JSON.stringify(i),draft={...i.results[1],targetRpe:8};
 assert.equal(automaticSetDraft(i,1,session,draft).weight,20);
 assert.equal(automaticSetDraft(i,1,session,{...draft,amount:8},true,.25).weight,21);
 assert.equal(automaticSetDraft(i,1,session,{...draft,amount:8,targetRpe:9},true,.25).weight,21);
 i.results[0].actualRpe=9;
 assert.equal(automaticSetDraft(i,1,session,{...draft,amount:8},true,.25).weight,19.5);
 i.results[0].actualRpe=6;assert.equal(JSON.stringify(i),before);
});
test('automatic draft preserves manual/recorded execution, pain gates and disabled mode',()=>{
 const i=item(6),draft={...i.results[1],targetRpe:8,weight:77};
 for(const override of [{done:true},{actualRpe:8},{painDuring:1}])assert.equal(automaticSetDraft(i,1,session,{...draft,...override}).weight,77);
 assert.equal(automaticSetDraft(i,1,session,draft,false).weight,77);
 assert.equal(automaticSetDraft(i,1,{before:1,after:null},draft).weight,77);
 i.results[0].done=false;assert.equal(automaticSetDraft(i,1,session,draft).weight,77);
});
test('automatic mode persists bounded next weight and never alters later sets or the saved plan',async t=>{
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:3,reps:5,weight:100,targetRpe:8});
 const start=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const saved=await f.training.patch(client.userId,{id:start.id,version:start.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:5,weight:100,actualRpe:6,autoNextLoad:true,loadMode:'calculated',step:2.5});
 assert.equal(saved.items[0].results[1].weight,105);
 assert.equal(saved.items[0].results[1].done,false);
 assert.equal(saved.items[0].results[2].weight,100);
 assert.equal((await f.training.feed(client.userId)).active.items[0].results[1].weight,105);
 assert.equal((await f.training.getPlan(client.userId))[0].weight,100);
});
test('target 8 and actual 6 previews the fractional next load immediately without saving or changing a set',()=>{
 const i=item();i.results[0]={done:false,amount:5,weight:100,actualRpe:null};
 const before=JSON.stringify(i),draft={...i.results[0],actualRpe:6,targetRpe:8};
 const result=previewNextSetLoad(i,0,{...session,items:[i]},draft);
 assert.equal(result.calculatedWeight,105.4);assert.equal(result.relativePercent,5.4);
 assert.equal(result.weight,105);assert.equal(JSON.stringify(i),before);assert.equal(draft.done,false);
 assert.equal(previewNextSetLoad(i,0,session,{...draft,actualRpe:9}).calculatedWeight,97.3);
 assert.equal(previewNextSetLoad(i,0,session,{...draft,actualRpe:8}).calculatedWeight,100);
});
test('preview responds to next-set reps and target, supports canonical RIR and rejects pain in unsaved drafts',()=>{
 const i=item(6);i.effortScale='rir';i.targetRpes=[8,7];i.results[1].amount=6;
 const draft={...i.results[0],done:false};
 assert.equal(previewNextSetLoad(i,0,session,draft).calculatedWeight,100);
 i.targetRpes[1]=9;assert.equal(previewNextSetLoad(i,0,session,draft).calculatedWeight,105.4);
 assert.equal(previewNextSetLoad(i,0,{...session,items:[i]},{...draft,painDuring:2}).calculatedWeight,null);
 assert.equal(previewNextSetLoad(i,0,session,{...draft,actualRpe:null}).calculatedWeight,null);
 i.results[1].done=true;assert.equal(previewNextSetLoad(i,0,session,draft).calculatedWeight,null);
});
test('preview of first independent target matches the server target initialization after saving',async t=>{
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100});
 const started=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 const draft={...started.items[0].results[0],done:false,amount:5,weight:100,actualRpe:6,targetRpe:8};
 const preview=previewNextSetLoad(started.items[0],0,started,draft);
 const saved=await f.training.patch(client.userId,{id:started.id,version:started.version,action:'set',exerciseId:'goblet',setIndex:0,...draft,done:true});
 assert.equal(preview.calculatedWeight,nextSetLoad(saved.items[0],0,saved).calculatedWeight);
 assert.equal(saved.items[0].results[1].weight,100);
});
test('RPE-adjusted estimate and next set direction, target, rounding and bounds',()=>{assert.equal(setEstimated1RM(item().results[0],'reps'),123.3);assert.equal(nextSetLoad(item(9),0,session).weight,97.5);assert.equal(nextSetLoad(item(7),0,session).weight,102.5);assert.equal(nextSetLoad(item(8),0,session).weight,100);const i=item(6);i.targetRpe=10;assert.ok(nextSetLoad(i,0,session,.25).weight<=105);assert.equal(nextSetLoad(item(9),0,session,5).weight,100);const j=item();j.results[1].amount=10;assert.ok(nextSetLoad(j,0,session,.25).weight>=95);});
test('no estimates or prescriptions from unsupported, incomplete, painful or already finished sets',()=>{for(const patch of [{weight:0},{weight:NaN},{amount:11},{actualRpe:5},{actualRpe:8.2}])assert.equal(setEstimated1RM({...item().results[0],...patch},'reps'),null);assert.equal(setEstimated1RM(item().results[0],'seconds'),null);assert.equal(nextSetLoad(item(),0,{before:1,after:null}).weight,null);assert.equal(nextSetLoad(item(),1,session).weight,null);assert.equal(nextSetLoad({...item(),targetRpe:null},0,session).weight,null);const i=item();i.results[1].done=true;assert.equal(nextSetLoad(i,0,session).weight,null);});
test('next load persists only the immediate unperformed set and cannot bypass version or ownership',async t=>{const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:3,reps:5,weight:100,targetRpe:8});const started=await f.training.start(client.userId,{requestId:randomUUID(),before:0});const saved=await f.training.patch(client.userId,{id:started.id,version:started.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:5,weight:100,actualRpe:9});const payload={id:saved.id,version:saved.version,action:'nextLoad',exerciseId:'goblet',setIndex:0,step:2.5,weight:999};const adjusted=await f.training.patch(client.userId,payload);assert.equal(adjusted.items[0].results[1].weight,97.5);assert.equal(adjusted.items[0].results[1].done,false);assert.equal(adjusted.items[0].results[0].weight,100);assert.equal(adjusted.items[0].results[2].weight,100);assert.equal((await f.training.getPlan(client.userId))[0].weight,100);assert.equal((await f.training.feed(client.userId)).active.items[0].results[1].weight,97.5);await assert.rejects(()=>f.training.patch(client.userId,payload),e=>e.status===409);await assert.rejects(()=>f.training.patch('doctor',payload));const completed=await f.training.patch(client.userId,{id:saved.id,version:adjusted.version,action:'set',exerciseId:'goblet',setIndex:1,done:true,amount:5,weight:97.5,actualRpe:8});await assert.rejects(()=>f.training.patch(client.userId,{...payload,version:completed.version}));});

test('calculated weight and relative change remain independent of equipment increments and application cap',()=>{
 const i=item(6);i.results[0].amount=6;i.results[1].amount=6;i.targetRpe=7;
 for(const step of [.25,1,2.5,5,3]){
 const suggestion=nextSetLoad(i,0,session,step);
 assert.equal(suggestion.calculatedWeight,102.6);
 assert.equal(suggestion.relativePercent,2.6);
 }
 assert.equal(nextSetLoad(i,0,session,5).weight,100);
 i.targetRpe=10;const higher=nextSetLoad(i,0,session,.25);
 assert.equal(higher.calculatedWeight,111.1);assert.equal(higher.relativePercent,11.1);assert.equal(higher.weight,105);
 i.results[0].done=false;assert.equal(nextSetLoad(i,0,session).calculatedWeight,null);
 i.results[0].done=true;assert.equal(nextSetLoad(i,0,{before:1,after:null}).relativePercent,null);
});

test('manual weight provenance survives draft recalculation and server refresh',async t=>{
 const i=item(6);assert.equal(automaticSetDraft(i,1,session,{...i.results[1],targetRpe:8,weight:77,weightSource:'manual'}).weight,77);
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:1,done:false,amount:5,weight:77,weightSource:'manual'});
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:5,weight:100,actualRpe:6,autoNextLoad:true,loadMode:'calculated'});
 const next=(await f.training.feed(client.userId)).active.items[0].results[1];assert.equal(next.weight,77);assert.equal(next.weightSource,'manual');
});
test('automatic persisted load respects the existing safety cap and equipment step',async t=>{
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:10});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:5,weight:100,actualRpe:6,autoNextLoad:true,loadMode:'calculated',step:2.5});
 assert.equal(s.items[0].results[1].weight,105);assert.equal(s.items[0].results[1].weightSource,'automatic');
});

test('opening recommendation uses the matching occurrence and compatible prescription only',async()=>{
 const {openingSetLoad}=await import('../lib/set-load.ts');
 const a=item(7);a.occurrenceId='a';a.results[1]={...a.results[0]};const b={...a,occurrenceId:'b',results:a.results.map(s=>({...s,weight:50}))};
 const h={...session,status:'completed',after:0,items:[a,b]};
 assert.equal(openingSetLoad(a,[{...h,after:null}]).weight,null);
 assert.equal(openingSetLoad(a,[h]).weight,102.5);assert.equal(openingSetLoad(b,[h]).weight,51.25);
 assert.equal(openingSetLoad({...a,reps:8},[h]).weight,null);
 assert.equal(openingSetLoad(a,[{...h,before:2}]).weight,null);
 assert.equal(openingSetLoad(a,[]).weight,null);
});

test('pounds equipment steps use canonical kg without double conversion',async()=>{
 const {toKg,fromKg}=await import('../lib/load-units.ts');
 const i=item(7);i.results=i.results.map(r=>({...r,weight:toKg(100,'lb')}));
 const result=nextSetLoad(i,0,session,toKg(2.5,'lb'));
 assert.ok(Math.abs(fromKg(result.weight,'lb')-102.5)<.03);
 assert.equal(nextSetLoad(i,0,session,NaN).weight,null);
});
test('duplicate imported occurrences update only their own immediate next set',async t=>{
 const f=platform(t);await f.connect();
 const base={...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8,load:{sourceValue:100,sourceUnit:'kg',basis:'total'}};
 await f.training.savePlan(client.userId,{...base,occurrenceId:'excel-row-1'});
 await f.training.savePlan(client.userId,{...base,occurrenceId:'excel-row-2'});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 assert.equal(s.items.length,2);
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',occurrenceId:'excel-row-2',setIndex:0,done:true,amount:5,weight:100,actualRpe:6,autoNextLoad:true,step:2.5});
 assert.equal(s.items.find(i=>i.occurrenceId==='excel-row-1').results[1].weight,100);
 assert.equal(s.items.find(i=>i.occurrenceId==='excel-row-2').results[1].weight,105);
});

test('opening recommendation supports per-set coach effort targets',async()=>{
 const {openingSetLoad}=await import('../lib/set-load.ts');const i=item(7);i.targetRpe=null;i.targetRpes=[8,8];i.results[1]={...i.results[0]};
 const completed={...session,status:'completed',items:[i]};
 assert.equal(openingSetLoad(i,[completed]).weight,null);
 assert.equal(openingSetLoad(i,[{...completed,after:0}]).weight,102.5);
});

test('server synchronization keeps unsaved manual edits but accepts explicit saved load changes',async()=>{
 const {mergeSetDraft}=await import('../lib/set-load.ts');
 const old={done:false,amount:5,weight:77,weightSource:'manual',targetRpe:8};
 const fresh={...old,weight:80,weightSource:'automatic'};
 assert.equal(mergeSetDraft(old,fresh,old).weight,80);
 assert.equal(mergeSetDraft(old,fresh,{...old,weight:79}).weight,79);
 assert.equal(mergeSetDraft({...old,weightSource:'automatic'},fresh,old).weight,77);
});

test('opening recommendation respects current whole-session pain and program isolation',async()=>{
 const {openingSetLoad}=await import('../lib/set-load.ts');const i=item(7);i.results[1]={...i.results[0]};
 const h={...session,status:'completed',after:0,items:[i],planMode:'coached',programId:'a'};
 assert.equal(openingSetLoad(i,[h],{...h,status:'active',after:null}).weight,102.5);
 assert.equal(openingSetLoad(i,[h],{...h,before:0,items:[i,{...i,results:[{painDuring:1}]}]}).weight,null);
 assert.equal(openingSetLoad(i,[h],{...h,programId:'b'}).weight,null);
});
test('explicit equipment apply updates manual provenance and the synchronized field',async t=>{
 const {mergeSetDraft}=await import('../lib/set-load.ts');const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 for(const p of [{setIndex:1,done:false,weight:77,weightSource:'manual'},{setIndex:0,done:true,weight:100,actualRpe:6}])s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',amount:5,...p});
 const old={...s.items[0].results[1],targetRpe:8};
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'nextLoad',exerciseId:'goblet',setIndex:0,step:2.5});
 const fresh={...s.items[0].results[1],targetRpe:8};assert.equal(fresh.weightSource,'automatic');assert.equal(mergeSetDraft(old,fresh,old).weight,105);
});

test('saving an automatic draft acknowledges its provenance without a permanently dirty row',async t=>{
 const {mergeSetDraft}=await import('../lib/set-load.ts');const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:5,weight:100,actualRpe:6});
 const old={...s.items[0].results[1],targetRpe:8};const draft=automaticSetDraft(s.items[0],1,s,old);
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:1,...draft});
 const fresh={...s.items[0].results[1],targetRpe:8};assert.equal(fresh.weightSource,'automatic');const merged=mergeSetDraft(old,fresh,draft);for(const field of ['weight','weightSource','amount','actualRpe','painDuring','targetRpe'])assert.equal(merged[field],fresh[field]);
});

test('continuous mode retains fractional recommendations and the existing safety and pain guards',()=>{
 const i=item(9),r=nextSetLoad(i,0,session,0);
 assert.ok(Math.abs(r.weight-97.2973)<.0001);assert.equal(r.calculatedWeight,97.3);
 assert.equal(nextSetLoad(item(6),0,session,0).weight,105);
 assert.equal(nextSetLoad(i,0,{before:1,after:null},0).weight,null);
 assert.equal(nextSetLoad(i,0,session,2.5).weight,97.5);
});

test('continuous recommendation persists and subsequent manual decimal load remains authoritative',async t=>{
 const f=platform(t);await f.connect();await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:100,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:0,done:true,amount:5,weight:100,actualRpe:9,autoNextLoad:true,step:0});
 assert.ok(Math.abs(s.items[0].results[1].weight-97.2973)<.0001);
 s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex:1,done:true,amount:5,weight:96.375,weightSource:'manual',actualRpe:8});
 const stored=(await f.training.feed(client.userId)).active.items[0].results[1];assert.equal(stored.weight,96.375);assert.equal(stored.weightSource,'manual');
});
test('assisted resistance, missing pain baseline and invalid increments never yield next-set actions',()=>{
 const i=item(6);
 for(const step of [NaN,Infinity,-1,undefined]){
  if(step!==undefined)assert.equal(nextSetLoad(i,0,session,step).weight,null);
 }
 assert.equal(nextSetLoad({...i,exerciseId:'assisted-pull-up'},0,session).weight,null);
 assert.equal(nextSetLoad(i,0,{after:null}).weight,null);
});
test('opening recommendation never interprets assisted machine weight as external resistance',()=>{
 const i={...item(6),exerciseId:'assisted-pull-up'};
 const history=[{id:'s',status:'completed',before:0,after:0,items:[{...i,results:i.results.map(r=>({...r,done:true,actualRpe:6}))}]}];
 assert.equal(openingSetLoad(i,history).weight,null);
});
test('assisted machine results do not expose an external-load strength estimate',()=>{
 const i={...item(6),exerciseId:'assisted-pull-up'};
 assert.equal(nextSetLoad(i,0,session).estimate,null);
});

test('a step too large for the RPE adjustment holds the exact decimal load in both directions',()=>{
 for(const [effort,weight] of [[7,20.124],[9,24.876]]){
  const i=item(effort);
  i.results[0].weight=weight;
  const suggestion=nextSetLoad(i,0,session,5);
  assert.equal(Math.sign(suggestion.relativePercent),Math.sign(8-effort));
  assert.equal(suggestion.weight,weight);
 }
});

test('pound steps stay on the selected grid and within the change limit after conversion',async()=>{
 const {toKg,fromKg}=await import('../lib/load-units.ts');
 for(const [effort,expected] of [[6,105],[10,95],[7,102.5],[9,97.5]]){
  const i=item(effort);
  i.results[0].weight=toKg(100,'lb');
  const result=nextSetLoad(i,0,session,toKg(2.5,'lb'));
  assert.ok(Math.abs(fromKg(result.weight,'lb')-expected)<1e-8,JSON.stringify(result));
 }
});

test('an RPE correction with no available equipment step preserves the logged decimal and manual next set on reload',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight:20,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 async function save(setIndex,weight,actualRpe){
  s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex,done:setIndex===0,amount:5,weight,weightSource:'manual',actualRpe,autoNextLoad:true,step:5});
  return (await f.training.feed(client.userId)).active.items[0].results;
 }
 const first=await save(0,20.124,7);
 assert.equal(first[1].weight,20.124);
 assert.equal(first[1].weightSource,'automatic');
 const corrected=await save(0,20.124,9);
 assert.equal(corrected[1].weight,20);
 await save(1,19.875,null);
 const manual=await save(0,20.124,6);
 assert.equal(manual[0].actualRpe,6);
 assert.equal(manual[1].weight,19.875);
 assert.equal(manual[1].weightSource,'manual');
});

test('continuous display precision never pushes an RPE change past the five percent cap',()=>{
 const i=item(6);
 i.results[0].weight=20.125;
 const {weight}=nextSetLoad(i,0,session,0);
 assert.ok(weight>20.125 && weight<=20.125*1.05);
});

test('an unsupported effort target or mismatched high reps retire only the provisional weight',()=>{
 for(const reps of [5,15]){
  const i=item(6);
  i.results[0].amount=reps;
  const saved=i.results[1]={...i.results[1],amount:reps,weight:92.5};
  const proposed=automaticSetDraft(i,1,session,{...saved,targetRpe:8});
  assert.equal(proposed.weightSource,'automatic');
  assert.ok(proposed.weight>saved.weight);
  const edit=reps===5?{targetRpe:5}:{amount:16};
  const result=automaticSetDraft(i,1,session,{...proposed,...edit});
  assert.deepEqual([result.amount,result.targetRpe,result.weight,result.weightSource],
   [edit.amount??reps,edit.targetRpe??8,92.5,saved.weightSource]);
  assert.equal(automaticSetDraft(i,1,session,{...result,amount:reps,targetRpe:8}).weight,proposed.weight);
 }
});

test('matching effort factors keep the exact pound load without a false review',async()=>{
 const {toKg}=await import('../lib/load-units.ts');
 for(const [amount,actualRpe] of [[5,8],[6,9],[4,7]]){
  for(const pounds of [67.5,117.5,127.5,135,137.5]){
   const i=item(actualRpe),weight=toKg(pounds,'lb');
   Object.assign(i.results[0],{amount,weight});
   const draft={...i.results[1],targetRpe:8,weight,weightSource:'automatic'};
   assert.equal(previewNextSetLoad(i,0,session,i.results[0],0).weight,weight);
   assert.equal(automaticSetDraft(i,1,session,draft,true,0).weight,weight);
   assert.deepEqual(pendingSetLoadStatus(i,1,session,draft,0,'selected'),{state:'automatic',recommendation:weight});
  }
 }
});

test('an unchanged third load is not an increase suppressed by the trend',()=>{
 const i=declining();
 i.results[2]={done:true,weight:55,amount:5,actualRpe:8};
 for(const step of [0,2.5]){
  const held=nextSetLoad(i,2,session,step);
  assert.equal(held.weight,55);
  assert.equal(held.fatigueLimited,false);
  assert.equal(held.relativePercent,0);
 }
 i.results[2].actualRpe=6;
 assert.equal(nextSetLoad(i,2,session,0).fatigueLimited,true);
});

test('correcting RPE to target persists the exact pound load and preserves a later manual choice',async t=>{
 const {toKg}=await import('../lib/load-units.ts');
 const f=platform(t);await f.connect();
 const weight=toKg(135,'lb'),manual=toKg(132.5,'lb');
 await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:2,reps:5,weight,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 async function save(setIndex,value,actualRpe){
  s=await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',setIndex,done:setIndex===0,amount:5,weight:value,weightSource:'manual',actualRpe,autoNextLoad:true,step:0});
  return (await f.training.feed(client.userId)).active.items[0].results[1];
 }
 assert.ok((await save(0,weight,6)).weight>weight);
 const corrected=await save(0,weight,8);
 assert.equal(corrected.weight,weight);
 assert.equal(corrected.weightSource,'automatic');
 await save(1,manual,null);
 const retained=await save(0,weight,9);
 assert.equal(retained.weight,manual);
 assert.equal(retained.weightSource,'manual');
});

test('reviewed single and reserve corrections persist once with the chosen second load',async t=>{
 const {parseSetDictation}=await import('../lib/set-dictation.ts');
 const f=platform(t);await f.connect();
 const owner=client.userId;
 await f.training.savePlan(owner,{...defaultPrescription('goblet'),sets:2,reps:1,weight:100,targetRpe:8});
 let workout=await f.training.start(owner,{requestId:randomUUID(),before:0});
 async function save(setIndex,fields){
  workout=await f.training.patch(owner,{id:workout.id,version:workout.version,action:'set',exerciseId:'goblet',
   setIndex,weightSource:'manual',autoNextLoad:true,step:0,...fields});
  return (await f.training.feed(owner)).active.items[0].results[1];
 }
 const corrected=async text=>{
  const report=parseSetDictation(text,{unit:'reps',displayUnit:'kg'});
  assert.equal(report.ok,true);
  return save(0,{...report.values,done:true});
 };
 const first='מאה קילו לחזרה אחת עם ארבע חזרות ברזרבה';
 const second='100 kg for a single rep with one rep left in reserve';
 assert.equal((await corrected(first)).weight,105);
 const hebrew='מאה קילו לחזרה אחת ונשארה לי חזרה ברזרבה';
 const english='100 kg for a single rep and I had four reps in reserve';
 assert.equal((await corrected(hebrew)).weight,96.9697);
 assert.equal((await corrected(english)).weight,105);
 const joined='מאה קילו לחזרה אחת וחזרה וחצי ברזרבה';
 assert.equal((await corrected(joined)).weight,98.4848);
 assert.equal((await corrected(second)).weight,96.9697);
 const manual={amount:1,weight:98.5,actualRpe:null,done:false};
 await save(1,manual);
 assert.equal((await corrected(first)).weight,98.5);
 assert.equal((await corrected(joined)).weight,98.5);
 assert.equal((await corrected(second)).weightSource,'manual');
 assert.equal((await corrected(english)).weight,98.5);
 assert.equal((await corrected(hebrew)).weightSource,'manual');
 await save(1,{...manual,done:true,actualRpe:8});
 await f.training.patch(owner,{id:workout.id,version:workout.version,action:'finish',after:0});
 const feed=await f.training.feed(owner);
 assert.equal(feed.active,null);
 assert.equal(feed.history.length,1);
 const item=feed.history[0].items[0];
 assert.equal(item.targetRpe,8);
 assert.deepEqual(item.results.map(r=>[r.amount,r.weight,r.actualRpe]),[[1,100,9],[1,98.5,8]]);
});

for(const unit of ['seconds','minutes'])test('a timed '+unit+' report never asks for reps or changes the manual next load',()=>{
 const timed={...item(6),unit,reps:unit==='seconds'?30:2};
 timed.results=timed.results.map((r,n)=>({...r,amount:timed.reps,weight:n?12.5:10,weightSource:'manual'}));
 const before=structuredClone(timed);
 for(const actualRpe of [6,9]){
  const preview=previewNextSetLoad(timed,0,session,{...timed.results[0],actualRpe,targetRpe:8},0);
  assert.equal(preview.text,'אין המלצת משקל לסט לפי זמן. אפשר להזין משקל ידנית.');
  assert.equal(preview.weight,null);
  assert.equal(preview.estimate,null);
 }
 assert.equal(nextSetLoad(timed,0,session).text,'אין המלצת משקל לסט לפי זמן. אפשר להזין משקל ידנית.');
 assert.match(nextSetLoad(timed,0,{...session,before:3}).text,/כאב/);
 assert.deepEqual(timed,before);
});

// These are the two representations already present in saved workouts.
const direct95=toKg(95,'lb'),step5=toKg(5,'lb'),grid95=19*step5;
function poundSets(weights,efforts,reps=12){
 return {...item(),weight:direct95,reps,sets:weights.length,results:weights.map((weight,n)=>({
  weight,amount:reps,actualRpe:efforts[n],done:efforts[n]!=null
 }))};
}

test('pound conversion preserves an unchanged load when no equipment step fits',()=>{
 for(const pounds of [50,65,75,95,100,135]){
  const weight=toKg(pounds,'lb');
  const i=poundSets([weight,weight],[7,null]);
  assert.equal(nextSetLoad(i,0,session,step5).weight,weight);
  assert.equal(automaticSetDraft(i,1,session,{...i.results[1],targetRpe:8},true,step5).weight,weight);
 }
});

test('pound conversion cannot hide increasing effort after a correction in saved sets',()=>{
 const i=poundSets([direct95,grid95,grid95,direct95],[6,6.5,6,null]);
 const corrected={...i.results[2],actualRpe:7};
 assert.ok(nextSetLoad(i,2,session,0).weight>grid95);
 const preview=previewNextSetLoad(i,2,session,corrected,0);
 assert.equal(preview.fatigueLimited,true);
 assert.equal(preview.weight,grid95);
 i.results[2]=corrected;
 assert.equal(nextSetLoad(i,2,session,0).weight,preview.weight);
 const manual={...i.results[3],weightSource:'manual',weight:toKg(92.5,'lb'),targetRpe:8};
 assert.deepEqual(automaticSetDraft(i,3,session,manual,true,0),manual);
 i.results[2].actualRpe=10;
 assert.ok(nextSetLoad(i,2,session,0).weight<grid95);
});

for(const reps of [8,12])test('pound conversion reconciles recorded loads in progress at '+reps+' reps',()=>{
 const i=poundSets([direct95,grid95,grid95],[6,6.5,7],reps);
 const completed={status:'completed',before:0,after:0,items:[i]};
 assert.equal(nextLoad(i,completed).weight,direct95);
 i.results[1].weight+=1e-8;
 assert.equal(nextLoad(i,completed).weight,null);
});

test('pound conversion keeps equal loads comparable across workout dates',()=>{
 const activeItem=poundSets([direct95],[null]);
 const workout=(day,weight,effort)=>({id:day,status:'completed',before:0,after:0,
  startedAt:day+'T10:00:00Z',finishedAt:day+'T11:00:00Z',items:[poundSets([weight],[effort])]});
 const active={...workout('2026-12-10',direct95,null),status:'active',finishedAt:null,after:null,items:[activeItem]};
 const history=[workout('2026-12-09',grid95,7),workout('2026-12-07',direct95,6)];
 const result=()=>sessionOpeningLoad(activeItem,active,history);
 assert.equal(result().reason,'decline');
 assert.equal(result().weight,grid95);
 history[0].items[0].results[0].weight+=1e-8;
 assert.equal(result().reason,'increase');
 history[0].items[0].results[0].weight=direct95;
 history[1].items[0].results[0].weight=grid95;
 history[1].items[0].results[0].actualRpe=7;
 assert.equal(result().reason,'increase');
});

test('pound conversion holds through reload and leaves a manual next load after a second correction',async t=>{
 const f=platform(t);await f.connect();
 await f.training.savePlan(client.userId,{...defaultPrescription('goblet'),sets:4,reps:12,weight:direct95,targetRpe:8});
 let s=await f.training.start(client.userId,{requestId:randomUUID(),before:0});
 async function save(setIndex,actualRpe,step,manual){
  const row=s.items[0].results[setIndex];
  await f.training.patch(client.userId,{id:s.id,version:s.version,action:'set',exerciseId:'goblet',
   setIndex,amount:12,weight:manual??row.weight,weightSource:manual!=null?'manual':row.weightSource,
   done:actualRpe!==null,actualRpe,autoNextLoad:true,step});
  s=(await f.training.feed(client.userId)).active;
  return s.items[0].results;
 }
 assert.equal((await save(0,6,step5,direct95))[1].weight,direct95);
 assert.equal((await save(1,6.5,step5))[2].weight,direct95);
 assert.ok((await save(2,6,0))[3].weight>direct95);
 const corrected=await save(2,7,0);
 assert.equal(corrected[3].weight,direct95);
 assert.equal(corrected[3].weightSource,'automatic');
 const chosen=toKg(92.5,'lb');
 await save(3,null,0,chosen);
 const final=await save(2,6,0);
 assert.equal(final[2].actualRpe,6);
 assert.equal(final[3].weight,chosen);
 assert.equal(final[3].weightSource,'manual');
 assert.equal(s.items[0].targetRpe,8);
});
