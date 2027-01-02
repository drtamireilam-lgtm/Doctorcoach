import {parseSetReps} from './import-source.ts';
import {customId,customPrescription} from './custom-exercise-types.ts';
import {applyCardioAction} from './cardio-player.ts';
import {changeSessionSetCount,moveSessionExercise} from './session-flexibility.ts';
import {automaticLoadAfterEdit,nextSetLoad} from './set-load.ts';
import {defaultPrescription,sameEffortAndRest,unitMax,isRecord,isScore,completion,trendSourceForCorrection,exerciseOccurrenceKey,parseRpe,targetRpeForSet,TrainingError,updateSet,type PlanItem,type SessionExercise,type SetResult,type TrainingSession} from './training.ts';
import {cachedSetKey,setDraftFields,sameDraftFields,type SetDraftContext,type SetDraftFields} from './workout-drafts.ts';
// Keep the queue check, HTTP write and acknowledgement together across tabs.
// Do not wait and run a captured edit against a potentially finished workout.
// Some browsers expose Web Locks but deny access. Fall back only if the
// request was denied before either callback ran. A busy lock, an aborted
// request or a failure inside a write must never start another attempt.
type LockUnavailable<T>=(reason?:'timeout')=>T;
async function withOptionalLock<T>(name:string,mode:'shared'|'exclusive',work:()=>Promise<T>,busy:LockUnavailable<T>):Promise<T>{
 let entered=false,expired=false;
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const locks=typeof navigator==='undefined'?undefined:navigator.locks;
  if(locks?.request){
   // ifAvailable avoids contention, but the browser can still delay the
   // callback. Stop waiting before the four-second draft snapshot deadline.
   const deadline=new Promise<null>(resolve=>{
    timer=setTimeout(()=>{expired=true;resolve(null);},2500);
   });
   const request=locks.request(name,{mode,ifAvailable:true},async lock=>{
    if(expired)return null;
    entered=true;
    // Once started, keep the lock through storage and server acknowledgement.
    clearTimeout(timer);
    return {value:lock?await work():busy()};
   });
   const result=await Promise.race([request,deadline]);
   return result===null?busy('timeout'):result.value;
  }
 }catch(error){
  if(expired||entered||(error as {name?:string}|null)?.name!=='SecurityError')throw error;
 }finally{clearTimeout(timer);}
 return work();
}
export function withWorkoutWriteLock<T>(sessionId:string,work:()=>Promise<T>,busy:LockUnavailable<T>):Promise<T>{
 return withOptionalLock('dc-workout:'+sessionId,'exclusive',work,busy);
}
// Draft writes can overlap ordinary saves. Hold exclusive access until the
// server confirms a workout closure or a change that could invalidate a draft.
export function withDraftLock<T>(sessionId:string,mode:'shared'|'exclusive',work:()=>Promise<T>,busy:LockUnavailable<T>):Promise<T>{
 return withOptionalLock('dc-workout-drafts:'+sessionId,mode,work,busy);
}
type Snapshot=SetDraftFields&{done:boolean};
type SetLocation=Pick<SetDraftContext,'occurrenceId'|'exerciseId'|'setIndex'>;
type OtherSet=SetLocation&{fingerprint:string;desired:Snapshot};
type TargetReceipt=OtherSet&{reopened?:true};
type LoadReceipt=OtherSet&{key:string;revision:string};
const maxLoadReceipts=19;
type Predecessor={version:number;desired:Snapshot;revisions?:string[];earlier?:Snapshot[];indices?:number[];reopened?:number[];sharedTarget?:true;completedBefore?:number[];otherSets?:TargetReceipt[]};
// Local only. null means no associated draft, undefined denotes a legacy entry.
export type QueuedSet=SetDraftContext&{key:string;revision:string;draftRevision?:string|null;createdAt:number;fingerprint:string;baseVersion?:number;start?:Pick<TrainingSession,'startedAt'|'before'>;base:Snapshot;desired:Snapshot;predecessor?:Predecessor;localPrefix?:Predecessor;localRound?:TargetReceipt[];nextLoad?:{version:number;step:number;trendSource?:number;priorExercise?:LoadReceipt;priorRound?:LoadReceipt[]}};
export type QueueMatch='pending'|'acknowledged'|'conflict';
const snapshot=(item:SessionExercise,index:number):Snapshot=>({...setDraftFields({...item.results[index],targetRpe:targetRpeForSet(item,index)}),done:item.results[index].done});
const same=(a:Snapshot,b:Snapshot)=>a.done===b.done&&sameDraftFields(a,b);
const identity=(session:TrainingSession,item:SessionExercise)=>JSON.stringify([session.planMode??null,session.programId??null,item.unit,item.effortScale??null,item.sets,item.side??null,item.load?.basis??null,item.customExercise?.id??null]);
// A queued set can outlive its exercise. Read only the original display
// units from the identity above. Never use these hints to authorize replay.
export function queuedSetUnits(q:QueuedSet){
 let parts:unknown;
 try{parts=JSON.parse(q.fingerprint);}catch{return null;}
 if(!Array.isArray(parts)||parts.length!==8)return null;
 const [,,unit,scale,,,basis]=parts as unknown[];
 if(unit!=='reps'&&unit!=='seconds'&&unit!=='minutes')return null;
 if(scale!==null&&scale!=='rir'&&scale!=='rpe')return null;
 if(basis!==null&&basis!=='per-side'&&basis!=='total')return null;
 return {unit,effortScale:scale??'rpe',perSide:basis==='per-side'} as const;
}
function find(session:TrainingSession,context:SetLocation){
 // A repeated movement is valid, but its occurrence must identify exactly
 // one row, even when a history response bypasses the active workout check.
 let match:SessionExercise|undefined;
 for(const item of session.items){
  if(exerciseOccurrenceKey(item)!==context.occurrenceId)continue;
  if(match)return;
  match=item;
 }
 return match&&match.exerciseId===context.exerciseId&&!match.cardio&&match.results[context.setIndex]?match:undefined;
}
function otherSet(q:QueuedSet):OtherSet{
 return {occurrenceId:q.occurrenceId,exerciseId:q.exerciseId,setIndex:q.setIndex,fingerprint:q.fingerprint,
  desired:{...setDraftFields(q.desired),done:q.desired.done}};
}
// A device may still hold edits for workouts closed on another device.
// Only exclude independently valid records for the same owner. Malformed or
// foreign records must never help establish a trusted sequence.
function workoutBatch(owner:string,session:TrainingSession,entries:readonly QueuedSet[]){
 return entries.filter(q=>q.sessionId===session.id||q.ownerId!==owner||!validQueuedSet(q));
}
// createdAt determines both replay order and the first shared effort target.
// A clock correction or two equal timestamps must not reverse an existing
// sequence. Only this account's pending sets in this workout affect the order.
export function queuedSetTime(ownerId:string,sessionId:string,entries:readonly QueuedSet[],now:number){
 let time=now;
 for(const entry of entries){
  if(entry.ownerId===ownerId&&entry.sessionId===sessionId&&entry.createdAt>=time&&validQueuedSet(entry)){
   time=entry.createdAt+1;
  }
 }
 return time;
}
// A deliberately blank per-set target is still a known prescription.
// Check it both when recording the prefix and when verifying it on retry.
// Do not infer a blank from missing targets on a legacy workout.
function knownPrefixTarget(item:SessionExercise,index:number,set:Snapshot,sharedTarget=false){
 return sharedTarget||set.targetRpe!==null||
  (Array.isArray(item.targetRpes)&&item.targetRpes.length===item.sets&&item.targetRpes[index]===null);
}
// Undoing completion leaves the recorded fields intact. A later first
// target also applies to rows that were already reopened at that instant.
function isUndo(q:Pick<QueuedSet,'base'|'desired'>){
 return q.base?.done===true&&q.desired?.done===false&&sameDraftFields(q.base,q.desired);
}
function projectedTarget(rows:readonly QueuedSet[],entry:QueuedSet,initial:number|null|undefined){
 if(initial!=null&&isUndo(entry)&&rows.indexOf(entry)<rows.findIndex(q=>q.desired.targetRpe!=null))return initial;
 return entry.desired.targetRpe;
}
// A blank set leaves the shared target unset until the first nonblank edit.
function firstQueuedTarget(rows:readonly QueuedSet[]){
 return rows.find(q=>q.desired?.targetRpe!=null)?.desired.targetRpe??null;
}
// A reopened set can account for a revision in another exercise. Its
// effective target depends only on the replay order within that occurrence.
function otherTargetReceipt(session:TrainingSession,queue:readonly QueuedSet[],q:QueuedSet):TargetReceipt{
 const receipt=otherSet(q);
 if(!isUndo(q))return receipt;
 const item=find(session,q);
 if(item&&session.planMode!=='coached'&&!item.targetRpes&&item.targetRpe==null){
  const rows=queue.filter(row=>row.occurrenceId===q.occurrenceId).sort(replayOrder);
  receipt.desired.targetRpe=projectedTarget(rows,q,firstQueuedTarget(rows));
 }
 return {...receipt,reopened:true};
}
export function prepareQueuedSet(ownerId:string,session:TrainingSession,action:Record<string,unknown>,entries:readonly QueuedSet[]=[]):QueuedSet{
 const queue=workoutBatch(ownerId,session,entries);
 if(!ownerId||session.status!=='active'||action.action!=='set'||typeof action.exerciseId!=='string'||typeof action.occurrenceId!=='string'||!Number.isInteger(action.setIndex)||Number(action.setIndex)<0)throw new TrainingError('לא ניתן לשמור את הסט במכשיר.');
 const ctx={ownerId,sessionId:session.id,exerciseId:action.exerciseId,occurrenceId:action.occurrenceId,setIndex:Number(action.setIndex)};
 const item=find(session,ctx);if(!item)throw new TrainingError('הסט אינו שייך לאימון הפעיל.');
 const base=snapshot(item,ctx.setIndex),target=action.targetRpe===undefined?base.targetRpe:parseRpe(action.targetRpe);
 if(target!==base.targetRpe&&(session.planMode==='coached'||base.done))throw new TrainingError('יעד המאמץ אינו ניתן לשינוי בסט זה.');
 const updated=updateSet([item],action)[0].results[ctx.setIndex];
 const desired={...setDraftFields({...updated,targetRpe:target}),done:updated.done};
 const canBridge=updated.done||isUndo({base,desired});
 // Retain the requested calculation and equipment increment, never a computed load.
 const key=cachedSetKey(ctx),source=trendSourceForCorrection(item,ctx.setIndex);
 // A trend correction must be the only unsaved edit. Older receipts
 // are already reflected in this revision, even before device cleanup.
 const trendSource=source!==undefined&&source===action.trendSource&&
  confirmedLoadPrefix(ownerId,session,queue)&&!queue.some(q=>q.key===key)?source:undefined;
 const next=item.results[(trendSource??ctx.setIndex)+1];
 const nextLoad=action.autoNextLoad===true&&updated.done&&next&&!next.done&&next.weightSource!=='manual'&&next.actualRpe==null&&
  typeof action.step==='number'&&Number.isFinite(action.step)&&action.step>=0&&action.step<=5
  ?{version:session.version,step:action.step,...(trendSource!==undefined?{trendSource}:{})}:undefined;
 // A second disconnect may leave only this record on the device. Match
 // replay's revision count when saving proof of the intervening writes.
 // Keep the full queue for time ordering, duplicate checks and cleanup.
 const ordered=nextLoad?[...queue].sort(replayOrder):queue;
 const loadQueue=nextLoad&&ordered.length>1&&!ordered.some(q=>q.key===key)
  ?currentLoadBatch(ownerId,session,confirmedReportsFirst(ownerId,session,ordered)):ordered;
 // Earlier records may already be gone from IndexedDB on retry.
 // Keep the evidence for target changes separate from load adjustments.
 const sharedTarget=session.planMode!=='coached'&&!item.targetRpes&&item.targetRpe==null;
 let predecessor:Predecessor|undefined,localPrefix:Predecessor|undefined,localRound:TargetReceipt[]|undefined;
 // A preset exercise can separate another exercise's first offline target
 // from its later correction. Its place in the workout revision sequence
 // matters even when this row requests no weight calculation.
 const bridgesTarget=!sharedTarget&&session.planMode!=='coached'&&canBridge&&queue.length<=maxLoadReceipts&&
  queue.some(q=>q.occurrenceId!==ctx.occurrenceId&&q.base?.targetRpe===null&&q.desired?.targetRpe!=null);
 if((nextLoad||sharedTarget||bridgesTarget)&&queue.length){
  // A PATCH may have succeeded before local removal failed. Exact matches
  // are already in session.version and cannot account for another write.
  const pending=sharedTarget?queue.filter(q=>matchQueuedSet(q,ownerId,session)!=='acknowledged'):loadQueue;
  const prefix=pending.filter(q=>q.occurrenceId===ctx.occurrenceId).sort(replayOrder);
  const mixed=prefix.length!==pending.length;
  const adjacent=prefix.every((prior,i)=>prior.setIndex===ctx.setIndex-prefix.length+i);
  // With a first target, pending skips all matching rows. Only the load
  // batch verifies that those matches form an older, fully saved prefix.
  // For adjacent new sets, record the same evidence as after clean removal.
  // Alternating exercises also need independent load receipts for the
  // full round below. Check every pending row for corrections and undos.
  const targetOnly=sharedTarget&&pending.length!==queue.length&&
   (!adjacent||base.done||pending.length!==loadQueue.length||pending.some(q=>q.base.done||!q.desired.done));
  // A new target cannot conflict with a default that was never set.
  // Keep the mixed round receipts for load recovery in that case.
  const inherited=sharedTarget?firstQueuedTarget(prefix):null;
  // A first set or a set after blank targets has no inherited target
  // to verify. It can still sit between a default in another exercise
  // and a later override added after a partial reconnect. Save only
  // flat receipts for the local view, never a calculation or write.
  // A plain undo also consumes one revision. Keep its explicit marker
  // and effective target so a later reconnect can verify the open row.
  if((sharedTarget||bridgesTarget)&&mixed&&inherited===null&&canBridge&&pending.length<=maxLoadReceipts&&
     pending.every(q=>q.baseVersion===session.version&&matchQueuedSet(q,ownerId,session)==='pending'&&(q.desired.done||isUndo(q)))){
   localRound=pending.map(q=>otherTargetReceipt(session,pending,q));
  }
  // A repeated default also needs local proof of the earlier writes.
  const localOnly=(mixed||targetOnly)&&inherited!==null&&target===inherited&&!base.done&&updated.done;
  const needsTargetProof=localOnly||(inherited!==null&&target!==inherited);
  // A shared target can reach an earlier or skipped set. Keep the actual
  // positions for target verification only, never for a load adjustment.
  const reopened=prefix.filter(isUndo).map(q=>q.setIndex);
  const indexed=needsTargetProof&&(targetOnly||!adjacent||reopened.length>0)&&!base.done&&prefix.every(prior=>prior.setIndex!==ctx.setIndex);
  if(prefix.length&&((!targetOnly&&adjacent&&(!mixed||needsTargetProof))||indexed)&&new Set(queue.map(q=>q.key)).size===queue.length&&
     pending.every(prior=>{
      const sameExercise=prior.occurrenceId===ctx.occurrenceId;
      if(!prior.desired.done&&!(isUndo(prior)&&(sameExercise?indexed:needsTargetProof)))return false;
      // During a second outage an older exercise may still need several writes
      // to confirm its overrides. Capture those expected rows for target recovery
      // only. confirmedReceipts must still verify each one on the server.
      return (needsTargetProof&&!sameExercise?localQueueMatch(prior,ownerId,session,pending)
        :matchQueuedSet(prior,ownerId,session))==='pending';
     })&&
     prefix.every(prior=>prior.exerciseId===ctx.exerciseId&&knownPrefixTarget(item,prior.setIndex,prior.desired,sharedTarget))){
   const result=(q:QueuedSet)=>({...setDraftFields(q.desired),done:q.desired.done,
    targetRpe:projectedTarget(prefix,q,inherited)});
   const earlier=prefix.map(result);
   const desired=earlier.pop()!;
   predecessor={version:session.version,desired,...(earlier.length?{earlier}:{}),...(sharedTarget?{sharedTarget:true}:{})};
   // A later exercise can turn this single-exercise prefix into the
   // start of a mixed round. Keep revision IDs alongside the snapshots
   // so a replaced queue entry cannot count as the original receipt.
   if(nextLoad&&!mixed&&!indexed&&prefix.length<=maxLoadReceipts&&
      prefix.every(q=>pendingLoadSet(q,ownerId,session,session.version))){
    predecessor.revisions=prefix.map(q=>q.revision);
   }
   const indices=indexed?prefix.map(q=>q.setIndex):undefined;
   if(indices)predecessor.indices=indices;
   if(reopened.length)predecessor.reopened=reopened;
   if(sharedTarget){
    // An indexed correction has a full receipt, including its original blank
    // target. Keep its position separate from untouched completed sets.
    const untouched=item.results.flatMap((r,i)=>r.done&&!indices?.includes(i)?[i]:[]);
    if(untouched.length)predecessor.completedBefore=untouched;
   }
   if(mixed)predecessor.otherSets=pending.filter(q=>q.occurrenceId!==ctx.occurrenceId).map(q=>otherTargetReceipt(session,pending,q));
   // Keep the existing replay and load receipts unchanged. The extra
   // evidence must never authorize a PATCH or suppress a load request.
   if(localOnly){
    localPrefix=predecessor;
    predecessor=undefined;
   }
  }
 }
 const record:QueuedSet={...ctx,key,revision:crypto.randomUUID(),createdAt:queuedSetTime(ownerId,session.id,queue,Date.now()),fingerprint:identity(session,item),baseVersion:session.version,start:{startedAt:session.startedAt,before:session.before},base,...(predecessor?{predecessor}:{}),...(localPrefix?{localPrefix}:{}),...(localRound?{localRound}:{}),...(nextLoad?{nextLoad}:{}),desired};
 // The earlier edits can disappear from IndexedDB one by one. Keep only
 // flat snapshots of the edits. Recalculate the load on the server.
 if(record.nextLoad&&loadQueue.length&&loadQueue.length<=maxLoadReceipts){
  // A target override also needs independent load receipts on retry.
  // Don't infer multiple exercises' target changes from a single expansion.
  if(predecessor?.otherSets&&(predecessor.indices||
     queue.some(q=>q.occurrenceId!==ctx.occurrenceId&&q.base.targetRpe!==q.desired.targetRpe)))return record;
  if(mixedLoadCandidates(ownerId,session,[...loadQueue,record])){
   const receipts=loadQueue.map(q=>({...otherSet(q),key:q.key,revision:q.revision}));
   if(receipts.length===1)record.nextLoad.priorExercise=receipts[0];
   else record.nextLoad.priorRound=receipts;
  }
 }
 return record;
}
function validSnapshot(s:unknown,allowBlanks=false):s is Snapshot{
 if(!s||typeof s!=='object')return false;
 const x=s as Snapshot;
 return typeof x.done==='boolean'&&(allowBlanks&&x.amount===null||Number.isInteger(x.amount)&&x.amount!>=1&&x.amount!<=3600)&&(allowBlanks&&x.weight===null||typeof x.weight==='number'&&Number.isFinite(x.weight)&&x.weight>=0&&x.weight<=1000)&&
 [x.actualRpe,x.targetRpe].every(v=>v===null||typeof v==='number'&&v>=1&&v<=10&&Number.isInteger(v*2))&&
 (x.painDuring===null||Number.isInteger(x.painDuring)&&x.painDuring>=0&&x.painDuring<=10)&&
 (x.weightSource===undefined||x.weightSource==='automatic'||x.weightSource==='manual');
}
export function validQueuedSet(value:unknown):value is QueuedSet{
 if(!value||typeof value!=='object')return false;const q=value as QueuedSet;
 return [q.ownerId,q.sessionId,q.exerciseId,q.occurrenceId,q.revision,q.fingerprint].every(v=>typeof v==='string'&&v.length>0)&&Number.isInteger(q.setIndex)&&q.setIndex>=0&&q.setIndex<20&&q.key===cachedSetKey(q)&&Number.isFinite(q.createdAt)&&validSnapshot(q.base,true)&&validSnapshot(q.desired);
}
// The queue survives a reload when the last confirmed workout does not.
// Older records lack this evidence. Keep conflicts readable for retry.
export function matchesQueuedStart(q:QueuedSet,session:TrainingSession){
 return q.start===undefined||!!q.start&&q.start.startedAt===session.startedAt&&q.start.before===session.before;
}
export function serverSetForQueue(q:QueuedSet,owner:string,session:TrainingSession|null){
 if(!validQueuedSet(q)||q.ownerId!==owner||!session||q.sessionId!==session.id||!matchesQueuedStart(q,session))return null;
 const item=find(session,q);
 if(!item||identity(session,item)!==q.fingerprint)return null;
 return {name:item.name,fields:snapshot(item,q.setIndex)};
}
// Verify distinct results against one snapshot. For a shared target,
// only other exercises may account for the additional revisions.
function confirmedReceipts(session:TrainingSession,others:TargetReceipt[],excludeOccurrence?:string){
 const seen=new Set<string>();
 for(const other of others){
  if(!other||other.occurrenceId===excludeOccurrence||!Number.isInteger(other.setIndex)||
     !validSnapshot(other.desired)||other.reopened!==(other.desired.done?undefined:true))return false;
  const key=JSON.stringify([other.occurrenceId,other.setIndex]);
  if(seen.has(key))return false;
  seen.add(key);
  const item=find(session,other);
  if(!item||identity(session,item)!==other.fingerprint||!same(snapshot(item,other.setIndex),other.desired))return false;
 }
 return true;
}
// Account for every revision since the offline edit, including any sets
// acknowledged and removed before reload. Older adjacent pairs have no earlier array.
function confirmedPrefix(q:QueuedSet,session:TrainingSession,minCount:number){
 const prior=q.predecessor;
 if(!prior||!Number.isSafeInteger(prior.version)||prior.version<1)return;
 const earlier=prior.earlier===undefined?[]:prior.earlier;
 const others=prior.otherSets===undefined?[]:prior.otherSets;
 if(!Array.isArray(earlier)||earlier.length+1<minCount||
    !Array.isArray(others)||session.version!==prior.version+earlier.length+1+others.length||
    (others.length>0&&(prior.sharedTarget!==true||!confirmedReceipts(session,others,q.occurrenceId))))return;
 const item=find(session,q);
 if(!item)return;
 const prefix=[...earlier,prior.desired];
 if(prefix.length>=item.sets)return;
 if(prior.indices!==undefined&&(prior.sharedTarget!==true||!Array.isArray(prior.indices)||prior.indices.length!==prefix.length))return;
 const indices=prior.indices??prefix.map((_,i)=>q.setIndex-prefix.length+i);
 if(new Set(indices).size!==indices.length||indices.includes(q.setIndex)||
    !indices.every(n=>Number.isInteger(n)&&n>=0&&n<item.results.length))return;
 // Only an explicitly indexed undo can explain an unfinished row. Such
 // receipts can restore a target override, never an automatic load.
 const reopened=prior.reopened===undefined?[]:prior.reopened;
 if(!Array.isArray(reopened)||reopened.length&&(!prior.indices||new Set(reopened).size!==reopened.length||
    !reopened.every(n=>indices.includes(n))))return;
 if(prefix.every((expected,i)=>validSnapshot(expected)&&expected.done!==reopened.includes(indices[i])&&
    knownPrefixTarget(item,indices[i],expected,prior.sharedTarget===true)&&
    same(snapshot(item,indices[i]),expected)))return {version:prior.version,prefix,indices};
}
// When another exercise was added later, the original adjacent sets
// have no mixed-round receipt. Reuse their snapshots with the original
// revision IDs so the same checks apply to both kinds of round.
function adjacentReceipts(q:QueuedSet,session:TrainingSession):LoadReceipt[]|undefined{
 const prior=q.predecessor;
 if(!prior||prior.indices||prior.otherSets||prior.reopened||prior.version!==q.baseVersion)return;
 const revisions=prior.revisions;
 if(!Array.isArray(revisions)||!revisions.length||revisions.length>maxLoadReceipts)return;
 const verified=confirmedPrefix(q,session,revisions.length);
 if(!verified||verified.indices.length!==revisions.length)return;
 if(prior.sharedTarget&&verified.prefix.some(s=>s.targetRpe!==null)&&!confirmedSharedTarget(q,session))return;
 return verified.indices.map((setIndex,i)=>({
  exerciseId:q.exerciseId,occurrenceId:q.occurrenceId,setIndex,fingerprint:q.fingerprint,
  desired:verified.prefix[i],key:cachedSetKey({...q,setIndex}),revision:revisions[i]
 }));
}
function confirmedRound(q:QueuedSet,session:TrainingSession,acknowledged:QueuedSet[],later:QueuedSet[]){
 const intent=q.nextLoad,version=q.baseVersion;
 if(!intent||!version||!Number.isSafeInteger(version)||version<1||intent.version!==version||
    !q.desired.done||(q.desired.painDuring??0)>0)return;
 // Target evidence alone never authorizes a load. Check the original
 // default and the full round of completed sets at the same revision.
 if(q.predecessor?.otherSets&&(q.predecessor.indices||q.predecessor.version!==version||
    !confirmedSharedTarget(q,session)))return;
 // Keep the existing two-exercise format readable across upgrades.
 const prior=intent.priorExercise?[intent.priorExercise]:intent.priorRound??(later.length?adjacentReceipts(q,session):undefined);
 if(!Array.isArray(prior)||!prior.length||prior.length>maxLoadReceipts||
    session.version!==version+prior.length||acknowledged.length>prior.length)return;
 const revisions=new Map<string,string>();
 for(const edit of prior){
  if(!edit||!Number.isInteger(edit.setIndex)||!validSnapshot(edit.desired)||!edit.desired.done||
     (edit.desired.painDuring??0)>0||!edit.revision||typeof edit.revision!=='string'||
     edit.key!==cachedSetKey({...edit,ownerId:q.ownerId,sessionId:q.sessionId})||revisions.has(edit.key))return;
  const item=find(session,edit);
  if(!item||identity(session,item)!==edit.fingerprint||!same(snapshot(item,edit.setIndex),edit.desired))return;
  revisions.set(edit.key,edit.revision);
 }
 for(const receipt of acknowledged){
  if(receipt.baseVersion!==version||revisions.get(receipt.key)!==receipt.revision)return;
  revisions.delete(receipt.key);
 }
 // Earlier writes in this retry must now match their saved snapshots.
 // Check the remaining edits before adjusting any exercise. A later pain
 // report or conflict blocks the calculation, even in a different exercise.
 if(!later.every(edit=>pendingLoadSet(edit,q.ownerId,session,version)))return;
 const last=mixedSequence(session,[...prior,q,...later]);
 if(last?.get(q.occurrenceId)===q)return version;
}
function confirmedSharedTarget(q:QueuedSet,session:TrainingSession){
 const prior=q.predecessor,item=find(session,q);
 if(!prior||!item)return false;
 const confirmed=confirmedPrefix(q,session,1);
 if(!confirmed)return false;
 // Older adjacent pairs could only establish a single exercise-wide target.
 if(prior.sharedTarget!==true)return prior.earlier===undefined&&!item.targetRpes&&item.targetRpe===prior.desired.targetRpe;
 // The first non-empty target applies only to unfinished sets. Account for
 // both earlier queued blanks and sets already completed before disconnect.
 const {prefix,indices}=confirmed;
 const initial=prefix.find(set=>set.targetRpe!==null)?.targetRpe;
 if(initial==null||item.targetRpe!==initial)return false;
 const done=prior.completedBefore===undefined?[]:prior.completedBefore;
 if(!Array.isArray(done)||done.length>item.sets||
    !done.every((n,i)=>Number.isInteger(n)&&item.results[n]?.done&&(i===0||n>done[i-1])))return false;
 if(prior.indices&&indices.some(i=>done.includes(i)))return false;
 if(!done.length&&!prefix.some(set=>set.targetRpe!==initial)){
  return !item.targetRpes&&(!prior.indices||item.results.every((r,i)=>r.done===(indices.includes(i)&&!prior.reopened?.includes(i))));
 }
 const targets=item.targetRpes;
 return targets?.length===item.sets&&item.results.every((result,i)=>{
  const edit=prefix[indices.indexOf(i)];
  if(edit)return targets[i]===edit.targetRpe;
  return result.done===done.includes(i)&&targets[i]===(result.done?null:initial);
 });
}
export function matchQueuedSet(q:QueuedSet,owner:string,session:TrainingSession|null,confirmedDefault?:number):QueueMatch{
 const current=serverSetForQueue(q,owner,session)?.fields;
 if(!current||!session)return 'conflict';
 // An earlier report can match a correction back to the original values.
 // It cannot confirm that correction or supply the version for its PATCH.
 // Legacy queue entries have no recorded lower bound.
 if(!Number.isSafeInteger(session.version)||
    (q.baseVersion!==undefined&&(!Number.isSafeInteger(q.baseVersion)||session.version<q.baseVersion)))return 'conflict';
 if(same(q.desired,current))return 'acknowledged';
 if(session.status!=='active')return 'conflict';
 if(same(q.base,current))return 'pending';
 // The server expands the first independent target to the entire occurrence.
 // Accept only this field changing to the requested target (including retry),
 // or to a default established by a confirmed write, including a lost receipt.
 if(session.planMode!=='coached'&&!q.base.done&&q.base.targetRpe===null&&current.targetRpe!==null&&
    current.targetRpe===find(session,q)?.targetRpe&&
    (current.targetRpe===q.desired.targetRpe||current.targetRpe===confirmedDefault||confirmedSharedTarget(q,session))&&
    same({...q.base,targetRpe:current.targetRpe},current))return 'pending';
 return 'conflict';
}
// A later read can include the saved RPE correction and a subsequent manual
// selection of the same weight. Use this only for local cleanup. PATCH
// responses and proof for calculating another load still require exact matches.
function matchStoredSet(q:QueuedSet,owner:string,session:TrainingSession|null):QueueMatch{
 const match=matchQueuedSet(q,owner,session);
 if(match!=='conflict'||!session||(session.status!=='active'&&session.status!=='completed'))return match;
 const current=serverSetForQueue(q,owner,session)?.fields;
 if(current?.weightSource!=='manual'||current.weight==null||!Number.isSafeInteger(session.version)||
    q.baseVersion===undefined||!Number.isSafeInteger(q.baseVersion)||q.baseVersion<1||session.version-q.baseVersion<2)return match;
 const {actualRpe}=q.desired;
 if(!q.base.done||actualRpe==null||q.base.actualRpe===actualRpe||!same({...q.base,actualRpe},q.desired))return match;
 return same({...q.desired,weightSource:'manual'},current)?'acknowledged':match;
}
// The intent belongs to the revision at reconnect. PATCH always uses the latest
// confirmed revision, even when earlier sets in this replay advanced it.
export function queuedSetPayload(q:QueuedSet,session:TrainingSession,allowCalculation=false,baseVersion=session.version){
 const intent=q.nextLoad;
 const item=find(session,q);
 // Only a single correction against the original revision can change a
 // non-adjacent row. Never redirect a queued edit to a different open set.
 const source=intent?.trendSource;
 const next=item?.results[(source??q.setIndex)+1];
 const recalculate=allowCalculation&&matchesQueuedStart(q,session)&&q.desired.done&&intent?.version===baseVersion&&
  (source===undefined||!!item&&session.version===q.baseVersion&&source===trendSourceForCorrection(item,q.setIndex))&&
  Number.isFinite(intent.step)&&intent.step>=0&&intent.step<=5&&
  !!next&&!next.done&&next.weightSource!=='manual'&&next.actualRpe==null;
 return {id:session.id,version:session.version,action:'set',exerciseId:q.exerciseId,occurrenceId:q.occurrenceId,setIndex:q.setIndex,
  ...setDraftFields(q.desired),done:q.desired.done,autoNextLoad:recalculate,...(recalculate?{step:intent.step}:{}),...(recalculate&&source!==undefined?{trendSource:source}:{})};
}
// A damaged entry must reach the conflict check even on a timestamp tie.
// This fallback is for sorting only. Never replace the stored key.
const replayKey=(q:QueuedSet)=>typeof q.key==='string'?q.key:'';
const replayOrder=(a:QueuedSet,b:QueuedSet)=>a.createdAt-b.createdAt||replayKey(a).localeCompare(replayKey(b));
function consecutiveSets(batch:readonly QueuedSet[]){
 return batch.every((entry,i)=>i===0||(
  entry.sessionId===batch[0].sessionId&&entry.occurrenceId===batch[0].occurrenceId&&
  entry.exerciseId===batch[0].exerciseId&&entry.setIndex===batch[0].setIndex+i&&
  batch[i-1].desired.done
 ));
}
// Re-saving an identical completed set offline produces an acknowledgement
// without a PATCH. Only the exact saved report can skip a revision.
function unchangedReport(q:QueuedSet){
 return validQueuedSet(q)&&q.desired.done&&(q.desired.painDuring??0)===0&&same(q.base,q.desired);
}
function confirmedLoadPrefix(owner:string,session:TrainingSession,entries:QueuedSet[],count=entries.length){
 return new Set(entries.map(q=>q.key)).size===entries.length&&entries.slice(0,count).every(q=>
  q.baseVersion!==undefined&&Number.isSafeInteger(q.baseVersion)&&q.baseVersion>=1&&
  (q.baseVersion<session.version||q.baseVersion===session.version&&unchangedReport(q))&&
  matchQueuedSet(q,owner,session)==='acknowledged');
}
// An exact repeat can also follow a correction or sit between writes.
// Retire these reports first so failed device cleanup still blocks a load
// adjustment. Leave any older confirmed prefix in place. Only reorder
// the current revision, never a conflict or an unconfirmed older write.
function confirmedReportsFirst(owner:string,session:TrainingSession,ordered:QueuedSet[]){
 if(!ordered.some((q,i)=>i>0&&unchangedReport(q)))return ordered;
 const start=ordered.findIndex(q=>q.baseVersion===session.version);
 // Also checks key uniqueness across the whole queue, even at start 0.
 if(start<0||!confirmedLoadPrefix(owner,session,ordered,start))return ordered;
 const repeats=ordered.slice(0,start),pending:QueuedSet[]=[];
 for(const q of ordered.slice(start)){
  if(q.baseVersion!==session.version||q.sessionId!==session.id)return ordered;
  const match=matchQueuedSet(q,owner,session);
  if(match==='pending')pending.push(q);
  else if(match==='acknowledged'&&unchangedReport(q))repeats.push(q);
  else return ordered;
 }
 return [...repeats,...pending];
}
// Device cleanup may have failed after the server accepted a set. A later
// report prepared on the refreshed version already includes that work.
// Ignore only a distinct, fully confirmed prefix for load calculations.
// Replay still has to remove every prefix entry before it can use the suffix.
function currentLoadBatch(owner:string,session:TrainingSession,ordered:QueuedSet[]){
 const start=ordered.findIndex(q=>q.baseVersion===session.version&&!unchangedReport(q));
 if(start<=0||!confirmedLoadPrefix(owner,session,ordered,start))return ordered;
 const pending=ordered.slice(start);
 return pending.every(q=>q.baseVersion===session.version&&matchQueuedSet(q,owner,session)==='pending')?pending:ordered;
}
// A preview can rely on the current revision only. Leave retries with lost
// receipts and conflicting edits to server reconciliation.
export function queuedLoadStep(owner:string,session:TrainingSession,entries:readonly QueuedSet[],source:QueuedSet){
 if(!source.nextLoad)return null;
 const ordered=workoutBatch(owner,session,entries).sort(replayOrder);
 const batch=currentLoadBatch(owner,session,confirmedReportsFirst(owner,session,ordered));
 if(!batch.every(q=>q.baseVersion===session.version&&matchQueuedSet(q,owner,session)==='pending'))return null;
 const tail=batch.at(-1)===source&&consecutiveSets(batch);
 if(!tail&&mixedLoadCandidates(owner,session,batch)?.get(source.occurrenceId)!==source)return null;
 return queuedSetPayload(source,session,true).autoNextLoad?source.nextLoad.step:null;
}
// After a second disconnect, the first target may already
// be on the server while later per-set overrides are still on the device.
// Check each remaining edit against the state its predecessor
// would leave. Never use this projection to authorize a write or a load.
export function localQueueMatch(q:QueuedSet,owner:string,session:TrainingSession|null,entries:readonly QueuedSet[]):QueueMatch{
 const direct=matchStoredSet(q,owner,session);
 if(direct!=='conflict'||!session||session.status!=='active'||session.planMode==='coached'||
    !serverSetForQueue(q,owner,session)||!q.desired.done||q.base.done||q.base.targetRpe!==null)return direct;
 const prior=q.predecessor;
 if(!prior?.sharedTarget||
    prior.version!==q.baseVersion||!Number.isSafeInteger(prior.version)||prior.version<1)return direct;
 const earlier=prior.earlier===undefined?[]:prior.earlier;
 const others=prior.otherSets===undefined?[]:prior.otherSets;
 if(!Array.isArray(earlier)||!Array.isArray(others))return direct;
 const indices=prior.indices;
 if(indices!==undefined&&(!Array.isArray(indices)||indices.length!==earlier.length+1))return direct;
 if(!indices&&earlier.length>=q.setIndex)return direct;
 const applied=session.version-prior.version;
 const count=earlier.length+1+others.length-applied;
 if(!Number.isSafeInteger(applied)||applied<1||count<1||count>=entries.length)return direct;
 const item=find(session,q);
 if(!item||item.targetRpe==null)return direct;
 // Another exercise advances the same workout version. Keep its pending
 // writes in replay order and verify every receipt against the final view.
 // A lost acknowledgement for an already saved row consumes no new version.
 const pending:QueuedSet[]=[];
 for(const row of entries){
  if(row.sessionId!==session.id)continue;
  const saved=serverSetForQueue(row,owner,session);
  if(!saved)return direct;
  if(replayOrder(row,q)<=0&&!same(row.desired,saved.fields))pending.push(row);
 }
 pending.sort(replayOrder);
 if(pending.length!==count+1||pending[count]!==q)return direct;
 // A final snapshot cannot prove entry order. Walk back from this set
 // through the recorded positions, or adjacent positions on older rows.
 let distance=0;
 for(let i=count-1;i>=0;i--){
  const row=pending[i];
  if(row.occurrenceId!==q.occurrenceId)continue;
  distance++;
  if(distance>earlier.length+1||row.setIndex!==(indices?indices.at(-distance):q.setIndex-distance))return direct;
 }
 let current:TrainingSession=session;
 for(let i=0;i<count;i++){
  const row=pending[i];
  // A set queued before the last reconnect can still be waiting for
  // its turn. Verify its own earlier receipts against the projected
  // revision, including sets already removed from the device.
  if(row.baseVersion!==prior.version){
   const proof=row.predecessor??row.localPrefix;
   if(row.baseVersion===undefined||!Number.isSafeInteger(row.baseVersion)||row.baseVersion<1||row.baseVersion>=prior.version)return direct;
   if(proof){
    if(proof.sharedTarget!==true||proof.version!==row.baseVersion||
       !confirmedSharedTarget({...row,predecessor:proof},current))return direct;
   }else{
    const round=row.localRound;
    if(!Array.isArray(round)||!round.length||round.length>maxLoadReceipts||
       row.baseVersion+round.length!==current.version||!confirmedReceipts(current,round)||
       round.some(r=>r.occurrenceId===row.occurrenceId&&r.setIndex===row.setIndex))return direct;
   }
  }
  if((!row.desired.done&&!isUndo(row))||
     matchQueuedSet(row,owner,current)!=='pending')return direct;
  const exercise=find(current,row);
  if(!exercise)return direct;
  const {targetRpe,...fields}=row.desired;
  // The first independent target belongs to this occurrence alone. It
  // applies to unperformed sets and leaves previously completed sets blank.
  const initial=!exercise.targetRpes&&exercise.targetRpe==null&&targetRpe!=null;
  let targets=exercise.targetRpes;
  if(initial){
   if(exercise.results.some(r=>r.done))targets=exercise.results.map(r=>r.done?null:targetRpe);
  }else if(targetRpe!==targetRpeForSet(exercise,row.setIndex)){
   targets=exercise.results.map((_,n)=>n===row.setIndex?targetRpe:targetRpeForSet(exercise,n));
  }
  const results=exercise.results.map((r,n)=>n===row.setIndex?fields:r);
  current={...current,version:current.version+1,items:current.items.map(x=>x===exercise?
   {...x,targetRpe:initial?targetRpe:x.targetRpe,targetRpes:targets,results}:x)};
 }
 return matchQueuedSet(q,owner,current)==='pending'?'pending':direct;
}
export function localWorkoutView(session:TrainingSession|null,owner:string|undefined,entries:readonly QueuedSet[]){
 if(!session||!owner||!entries.length)return session;
 const pending=entries.filter(q=>localQueueMatch(q,owner,session,entries)==='pending').sort(replayOrder);
 if(!pending.length)return session;
 const items=session.items.map(item=>{
  const selected=pending.filter(q=>q.exerciseId===item.exerciseId&&q.occurrenceId===exerciseOccurrenceKey(item));if(!selected.length)return item;
  const shared=session.planMode!=='coached'&&!item.targetRpes&&item.targetRpe==null;
  const initial=shared?firstQueuedTarget(selected):undefined;
  // Until the first goal is chosen, keep live previews in shared-target mode.
  // An array of nulls would make every blank an explicit per-set override.
  const targets=shared&&initial==null?undefined:Array.from({length:item.sets},(_,i)=>{
   const queued=selected.find(q=>q.setIndex===i);
   if(queued)return projectedTarget(selected,queued,initial);
   return initial!=null&&!item.results[i].done?initial:targetRpeForSet(item,i);
  });
  return {...item,targetRpe:initial??item.targetRpe,targetRpes:targets,results:item.results.map((result,i)=>{const q=selected.find(q=>q.setIndex===i);if(!q)return result;const {targetRpe:_target,...fields}=q.desired;return fields;})};
 });
 return {...session,items,completedSets:completion(items)};
}
// When exercises alternate, a later set (including a pain report) can
// invalidate an earlier suggestion. Check the entire batch before any write.
function pendingLoadSet(q:QueuedSet,owner:string,session:TrainingSession,version:number){
 return q.baseVersion===version&&matchQueuedSet(q,owner,session)==='pending'&&
  q.desired.done&&(q.desired.painDuring??0)===0;
}
function mixedLoadCandidates(owner:string,active:TrainingSession|null,ordered:QueuedSet[]){
 if(!active||!ordered.every(q=>pendingLoadSet(q,owner,active,active.version)))return;
 return mixedSequence(active,ordered);
}
function mixedSequence<T extends SetLocation>(active:TrainingSession,ordered:T[]){
 if(!ordered.some(q=>q.occurrenceId!==ordered[0].occurrenceId))return;
 const last=new Map<string,T>();
 for(const q of ordered){
  const previous=last.get(q.occurrenceId);
  if(previous){
   if(q.exerciseId!==previous.exerciseId||q.setIndex!==previous.setIndex+1)return;
  }else{
   const item=find(active,q);
   if(!item||item.results.slice(0,q.setIndex).some(r=>!r.done))return;
  }
  last.set(q.occurrenceId,q);
 }
 return last;
}
export type SyncResult={session:TrainingSession|null;remaining:QueuedSet[];acknowledged:QueuedSet[];conflicts:QueuedSet[];error:unknown};
// Warm-ups are outside the work-set count, but their pain scores also
// control load suggestions. Swaps clear the original warm-ups by design.
function hasWarmupRows(item:SessionExercise){
 const {warmupSets,warmupResults}=item;
 if(warmupSets!==undefined&&!Array.isArray(warmupSets))return false;
 const count=warmupSets?.length??0;
 if(!item.swappedFrom&&item.prescription?.warmupSets&&item.prescription.warmupSets.length!==count)return false;
 if(warmupResults===undefined)return count===0;
 return Array.isArray(warmupResults)&&warmupResults.length===count&&warmupResults.every(row=>
  !!row&&row.amount!==null&&row.amount<=unitMax[item.unit]&&validSnapshot({
   ...row,actualRpe:row.actualRpe??null,painDuring:row.painDuring??null,targetRpe:null
  }));
}
// The workout renders both the original prescription and the current
// ranges. Added or removed sets can give the two lists different lengths.
function validRepetitionDose(item:PlanItem){
 if(item.setReps==null)return true;
 try{
  parseSetReps(item.setReps,item.sets,item.unit);
  return true;
 }catch{return false;}
}
function sameRepetitionDose(a:PlanItem,b:PlanItem){
 const left=a.setReps,right=b.setReps;
 if(a.sets!==b.sets||a.unit!==b.unit||a.reps!==b.reps||(a.repsMax??null)!==(b.repsMax??null))return false;
 if(left==null||right==null)return left==null&&right==null;
 return Array.isArray(left)&&Array.isArray(right)&&left.length===right.length&&
  left.every((range,i)=>range?.min===right[i]?.min&&range?.max===right[i]?.max);
}
function sameRepetitionPlan(a:SessionExercise,b:SessionExercise){
 return sameRepetitionDose(a,b)&&(!(a.prescription||b.prescription)||sameRepetitionDose(a.prescription??a,b.prescription??b));
}
// A matching edited set alone cannot confirm a snapshot. Later writes and
// the workspace both depend on the other rows. Cardio has no strength rows.
export function hasWorkoutRows(session:TrainingSession,previous?:TrainingSession|null){
 const occurrences=new Set<string>();
 const individualTargets=new Map<string,string>();
 for(const prior of previous?.items??[]){
  if(prior.targetRpes)individualTargets.set(exerciseOccurrenceKey(prior),prior.exerciseId);
 }
 return typeof session?.id==='string'&&session.id.length>0&&Number.isSafeInteger(session.version)&&
  Array.isArray(session.items)&&session.items.length>0&&
  (!previous||session.id===previous.id&&session.items.length===previous.items.length)&&
  session.items.every(item=>{
   if(!Array.isArray(item?.results)||!hasWarmupRows(item))return false;
   const key=exerciseOccurrenceKey(item);
   if(!key||occurrences.has(key))return false;
   occurrences.add(key);
   // A partial list would silently fall back to the shared RPE for later sets.
   // Match by occurrence across reorders. A swap can change the exercise and unit.
   if(!item.cardio){
    if(!validRepetitionDose(item)||(item.prescription&&!validRepetitionDose(item.prescription))||
       (!item.swappedFrom&&item.prescription?.setReps&&!item.setReps))return false;
    if(item.targetRpes!=null){
     if(!Array.isArray(item.targetRpes)||item.targetRpes.length!==item.sets)return false;
    }else if((!item.swappedFrom&&item.prescription?.targetRpes)||individualTargets.get(key)===item.exerciseId)return false;
   }
   return item.cardio?item.results.length===0:
    item.sets>0&&item.results.length===item.sets&&item.results.every((row,index)=>{
     // A live set write requires both numbers, including zero for bodyweight.
     // Only unfinished rows and retrospective history allow explicit blanks.
     const allowBlanks=!row?.done||(session.status==='completed'&&!!session.retrospective);
     return !!row&&(row.amount===null||row.amount<=unitMax[item.unit])&&validSnapshot({
      ...row,actualRpe:row.actualRpe??null,painDuring:row.painDuring??null,targetRpe:targetRpeForSet(item,index)
     },allowBlanks);
    });
  });
}
// Confirm all reports that the single set PATCH was required to preserve.
// A newer conflict snapshot can include independent edits by another tab.
export function preservesSetReports(previous:TrainingSession,saved:TrainingSession,edit:SetLocation,payload:Record<string,unknown>){
 if(saved.version!==previous.version+1)return true;
 const before=find(previous,edit),after=find(saved,edit);
 if(!before||!after||previous.before!==saved.before||previous.after!==saved.after||
    !sameRepetitionPlan(before,after)||!sameWarmups(before.warmupResults,after.warmupResults))return false;
 // A set edit cannot change reports in another exercise. Match by
 // occurrence so repeated movements and reordered replies stay distinct.
 if(previous.items.length>1){
  const bySlot=new Map(saved.items.map(item=>[exerciseOccurrenceKey(item),item] as const));
  for(const item of previous.items){
   if(item===before)continue;
   const result=bySlot.get(exerciseOccurrenceKey(item));
   if(!result||!sameExerciseReports(previous,item,saved,result))return false;
  }
 }
 // The first independent target can fill open rows. It cannot change
 // a completed set or an existing per-set prescription.
 const firstTarget=previous.planMode!=='coached'&&!before.targetRpes&&before.targetRpe==null&&
  !before.results[edit.setIndex].done?targetRpeForSet(after,edit.setIndex):null;
 const change=automaticLoadAfterEdit(previous,before,saved.items,after,edit.setIndex,payload);
 return before.results.every((row,index)=>{
  if(index===edit.setIndex)return true;
  const expected=snapshot(before,index),result=snapshot(after,index);
  if(!row.done&&firstTarget!==null)expected.targetRpe=firstTarget;
  // A previous automatic suggestion can be stale even if its value
  // did not change. Planned rows without a suggestion stay comparable.
  if(change?.index===index&&result.weightSource==='automatic'){
   expected.weight=change.weight;
   expected.weightSource='automatic';
  }
  return same(expected,result);
 });
}
// Metric values and their sources are flat maps. JSON key order can
// change in transit without changing the report.
function sameMetrics(a:unknown,b:unknown){
 if(a===b)return true;
 if(!isRecord(a)||!isRecord(b))return false;
 const keys=Object.keys(a);
 return keys.length===Object.keys(b).length&&keys.every(key=>a[key]===b[key]);
}
function sameCardioReport(a:SessionExercise['cardioResult'],b:SessionExercise['cardioResult']){
 if(!a||!b)return a===b;
 return a.status===b.status&&a.elapsedSeconds===b.elapsedSeconds&&a.durationUnreported===b.durationUnreported&&
  a.startedAt===b.startedAt&&a.finishedAt===b.finishedAt&&a.checkpointAt===b.checkpointAt&&
  sameMetrics(a.metrics,b.metrics)&&sameMetrics(a.metricSources,b.metricSources);
}
function sameWarmups(a:SetResult[]|undefined,b:SetResult[]|undefined){
 if(a===undefined||b===undefined)return a===b;
 return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((row,i)=>{
  const saved=b[i];
  return !!row&&!!saved&&row.done===saved.done&&sameDraftFields(row,saved);
 });
}
function sameExerciseReports(previous:TrainingSession,item:SessionExercise,saved:TrainingSession,result:SessionExercise){
 return item.exerciseId===result.exerciseId&&exerciseOccurrenceKey(item)===exerciseOccurrenceKey(result)&&
   identity(previous,item)===identity(saved,result)&&sameRepetitionPlan(item,result)&&!!item.cardio===!!result.cardio&&
   item.cardio?.activityId===result.cardio?.activityId&&sameCardioReport(item.cardioResult,result.cardioResult)&&sameWarmups(item.warmupResults,result.warmupResults)&&
   item.results.length===result.results.length&&item.results.every((_,index)=>same(snapshot(item,index),snapshot(result,index)));
}
// Finishing advances one revision without editing the reports. Check
// against the last server snapshot, never a draft or an offline projection.
export function sameWorkoutSets(previous:TrainingSession,saved:TrainingSession){
 return previous.items.length===saved.items.length&&previous.items.every((item,i)=>
  !!saved.items[i]&&sameExerciseReports(previous,item,saved,saved.items[i]));
}
// Derive the new order or row count from the confirmed workout, using
// the same occurrence and untouched-set rules as the training store.
export function confirmsWorkoutStructure(previous:TrainingSession,saved:TrainingSession,payload:Record<string,unknown>){
 if(saved?.status!=='active'||saved.version!==previous.version+1)return false;
 const move=payload.action==='moveExercise';
 if(!move&&(previous.planMode==='coached'||(payload.action!=='addSet'&&payload.action!=='removeSet')))return false;
 const items=move?moveSessionExercise(previous.items,payload):changeSessionSetCount(previous.items,payload);
 return sameWorkoutSets({...previous,items},saved);
}
// A swap resets load and warm-ups only in the selected slot. Check the
// untouched occurrences by position even if two use the same exercise ID.
export function confirmsExerciseSwap(previous:TrainingSession,saved:TrainingSession,item:SessionExercise,payload:Record<string,unknown>){
 const id=payload.replacementId,index=previous.items.indexOf(item);
 if(saved?.status!=='active'||saved.version!==previous.version+1||payload.confirmed!==true||
    typeof id!=='string'||id===item.exerciseId||id.startsWith('cardio:')||item.cardio||index<0||
    previous.items.length!==saved.items.length)return false;
 const recorded=(row:SetResult)=>row.done||(row.painDuring??0)>0;
 if(item.results.some(recorded)||item.warmupResults?.some(recorded))return false;
 const next=saved.items[index];
 if(saved.planMode!==previous.planMode||saved.programId!==previous.programId||
    next.swappedFrom!==(item.swappedFrom??item.name)||next.prescribedPosition!==item.prescribedPosition||
    (item.prescription&&(!next.prescription||next.prescription.exerciseId!==item.prescription.exerciseId||
     !sameRepetitionDose(item.prescription,next.prescription)))||
    next.exerciseId!==id||next.occurrenceId!==item.occurrenceId||next.cardio||next.cardioResult||
    next.swappedFromExerciseId!==(item.swappedFromExerciseId??item.exerciseId)||next.swapReason!==payload.reason||
    next.weight!==0||next.weightUnspecified!==true||next.load||next.warmupSets?.length||next.warmupResults?.length)return false;
 if(previous.planMode==='coached'&&(!item.approvedSubstitutions?.includes(id)||next.unit!==item.unit))return false;
 // A self-directed legacy swap can change units. In that case the
 // replacement supplies the dose rather than the old exercise.
 // A program-scoped import may only exist in the original prescription.
 const original=item.prescription?.exerciseId===id&&item.prescription.customExercise?item.prescription:null;
 if((original||customId(id))?next.customExercise?.id!==id:next.customExercise!=null)return false;
 const defaults=original??(next.customExercise?customPrescription(next.customExercise):defaultPrescription(id));
 const dose=defaults.unit===item.unit?item:defaults;
 if(next.unit!==defaults.unit||next.reps!==dose.reps||(next.repsMax??null)!==(dose.repsMax??null)||
    next.effortScale!==dose.effortScale||next.side!==dose.side||!sameEffortAndRest(dose,next)||
    !next.results.every((row,i)=>!row.done&&row.weight===null&&row.weightSource==null&&
      row.actualRpe==null&&row.painDuring==null&&row.amount===(dose.setReps?.[i]?.min??dose.reps)&&
      next.setReps?.[i]?.min===dose.setReps?.[i]?.min&&next.setReps?.[i]?.max===dose.setReps?.[i]?.max))return false;
 return previous.items.every((prior,i)=>i===index||sameExerciseReports(previous,prior,saved,saved.items[i]));
}
// A cardio action returns the whole workout. Reconstruct just its effect
// at the server checkpoint so a partial reply cannot replace strength
// reports, an earlier pain score or a manually chosen next load.
export function confirmsCardioAction(previous:TrainingSession,saved:TrainingSession,item:SessionExercise,payload:Record<string,unknown>){
 if(!item.cardio||saved?.status!=='active'||typeof payload.actionId!=='string')return false;
 const index=previous.items.indexOf(item);
 const result=saved.items[index]?.cardioResult;
 if(!result||typeof result.checkpointAt!=='string'||!Array.isArray(result.actionIds))return false;
 try{
  // The store returns the existing report without advancing the version
  // on a retry of the same action ID and payload.
  const expected=applyCardioAction(item.cardio,item.cardioResult,payload,result.checkpointAt);
  const retry=expected===item.cardioResult;
  if(saved.version!==previous.version+(retry?0:1)||
     result.actionIds.length!==expected.actionIds.length||
     !expected.actionIds.every((id,i)=>result.actionIds[i]===id)||
     !sameMetrics(result.actionPayloads,expected.actionPayloads))return false;
  const items=previous.items.slice();
  items[index]={...item,cardioResult:expected};
  return sameWorkoutSets({...previous,items},saved);
 }catch{return false;}
}
// Applying a suggestion explicitly changes just the next row. Calculate it
// from the confirmed performance, never from fields supplied by the reply.
export function confirmsNextLoad(previous:TrainingSession,saved:TrainingSession,item:SessionExercise,index:number,step:unknown){
 if(typeof step!=='number'||!Number.isInteger(index)||!previous.items.includes(item)||
    !hasWorkoutRows(saved,previous)||saved.status!=='active'||saved.version!==previous.version+1||
    saved.before!==previous.before||saved.after!==previous.after||saved.startedAt!==previous.startedAt||
    saved.finishedAt!==null||saved.completedSets!==previous.completedSets||saved.plannedSets!==previous.plannedSets)return false;
 const {weight}=nextSetLoad(item,index,previous,step);
 if(weight===null)return false;
 const results=item.results.slice();
 results[index+1]={...results[index+1],weight,weightSource:'automatic',actualRpe:null};
 const items=previous.items.map(row=>row===item?{...row,results}:row);
 return sameWorkoutSets({...previous,items},saved);
}
// Call after hasWorkoutRows. Only a live session can own a queued set.
// A retrospective entry may omit scores and cannot confirm a live write.
export function hasLiveFinishSummary(saved:TrainingSession){
 return saved.status==='completed'&&!saved.retrospective&&
  typeof saved.startedAt==='string'&&typeof saved.finishedAt==='string'&&
  Date.parse(saved.finishedAt)>=Date.parse(saved.startedAt)&&
  isScore(saved.before)&&isScore(saved.after)&&
  saved.plannedSets===saved.items.reduce((total,item)=>total+(item.cardio?0:item.sets),0)&&
  saved.completedSets===completion(saved.items)&&
  (saved.completedSets>0||saved.items.some(item=>item.cardio&&item.cardioResult?.status==='completed'));
}
// A fresh tab has no previous workout to compare with history. Never use
// array order to decide which copy can retire an offline report.
export function indexWorkoutHistory(active:TrainingSession|null,history:readonly TrainingSession[]){
 if(!Array.isArray(history))return null;
 const completed=new Map<string,TrainingSession>();
 for(const row of history){
  if(row?.status!=='completed'||typeof row.id!=='string'||!row.id||row.id===active?.id||completed.has(row.id))return null;
  completed.set(row.id,row);
 }
 return completed;
}
export async function reconcileWorkoutQueue(owner:string,active:TrainingSession|null,history:readonly TrainingSession[],entries:readonly QueuedSet[],write:(payload:ReturnType<typeof queuedSetPayload>,confirmed:TrainingSession,entry:QueuedSet)=>Promise<TrainingSession>,ack:(q:QueuedSet)=>Promise<boolean>,canContinue:()=>boolean=()=>true):Promise<SyncResult>{
 let session=active;const remaining:QueuedSet[]=[],acknowledged:QueuedSet[]=[],conflicts:QueuedSet[]=[];let error:unknown=null;
 let ordered=[...entries].sort(replayOrder);
 const established=new Map<string,number>();
 // Keep global replay order for writes and conflicts. A different
 // workout cannot advance this session's version or count as a prior set.
 if(active&&!hasWorkoutRows(active))return {session:null,remaining:ordered,acknowledged,conflicts:ordered,error:new Error('Incomplete active workout')};
 if(!ordered.length)return {session,remaining,acknowledged,conflicts,error};
 const completed=indexWorkoutHistory(active,history);
 if(!completed)return {session:null,remaining:ordered,acknowledged,conflicts:ordered,error:new Error('Inconsistent workout history')};
 // Check the whole workout before even a legacy sibling can write or be
 // retired. An unrelated history mismatch must not block the active workout.
 for(const q of ordered){
  if(q.ownerId!==owner)continue;
  if(active&&q.sessionId===active.id&&!matchesQueuedStart(q,active)){
   return {session:null,remaining:ordered,acknowledged,conflicts:ordered,error:new Error('Inconsistent workout start')};
  }
  const closed=completed.get(q.sessionId);
  if(closed&&!matchesQueuedStart(q,closed))completed.delete(q.sessionId);
 }
 const scoped=active?workoutBatch(owner,active,ordered):[];
 const batch=active&&scoped.some(q=>q.nextLoad)?confirmedReportsFirst(owner,active,scoped):scoped;
 // Use the same workout as the preview. Fill only its replay slots so
 // history receipts keep their positions and cannot count as active writes.
 if(batch!==scoped){
  const slots=new Set(scoped);
  let index=0;
  ordered=ordered.map(q=>slots.has(q)?batch[index++]:q);
 }
 const receipts:QueuedSet[]=[];
 const loads=active?currentLoadBatch(owner,active,batch):batch;
 const mixed=mixedLoadCandidates(owner,active,loads);
 // A single exercise may resume from a verified contiguous prefix.
 const consecutive=consecutiveSets(loads);
 let confirmedWrites=0;
 for(const q of ordered){
  if(!canContinue()||error){remaining.push(q);continue;}
  const candidate=q.sessionId===session?.id?session:completed.get(q.sessionId)??null;
  // Closed workouts can acknowledge a lost write, but only from a complete snapshot.
  const match=candidate&&candidate!==session&&(!hasWorkoutRows(candidate)||!hasLiveFinishSummary(candidate))?'conflict':
   candidate===session&&session!==active?matchQueuedSet(q,owner,candidate,established.get(q.occurrenceId)):
   matchStoredSet(q,owner,candidate);
  if(match==='conflict'){remaining.push(q);conflicts.push(q);continue;}
  try{
   if(match==='pending'){
    if(!session||candidate!==session)throw new Error('Workout is not active');
    const index=receipts.length;
    const verified=active!==null&&batch[index]===q&&session.version===active.version+confirmedWrites;
    const last=verified&&index===batch.length-1;
    const atTail=last&&consecutive;
    let resumedVersion:number|undefined;
    if(verified&&q.nextLoad&&q.nextLoad.version<active.version){
     if(q.nextLoad.priorExercise||q.nextLoad.priorRound||(!last&&q.predecessor?.revisions)){
      resumedVersion=confirmedRound(q,session,receipts,batch.slice(index+1));
     }
     else if(atTail&&!q.predecessor?.otherSets&&q.predecessor?.indices===undefined)resumedVersion=confirmedPrefix(q,session,index)?.version;
    }
    const fresh=verified&&loads[confirmedWrites]===q;
    const allowCalculation=q.nextLoad?.trendSource!==undefined?fresh&&loads.length===1:
      resumedVersion!==undefined||(fresh&&(atTail||mixed?.get(q.occurrenceId)===q));
    const payload=queuedSetPayload(q,session,allowCalculation,resumedVersion??active?.version);
    const next=await write(payload,session,q);
    if(!hasWorkoutRows(next,session)||!matchesQueuedStart(q,next)||next.status!=='active'||next.version<=session.version)throw new Error('Unexpected workout revision');
    const outcome=matchQueuedSet(q,owner,next);
    if(outcome!=='acknowledged'){
     // The owner-scoped PATCH can return a newer snapshot on a version conflict.
     // Keep the unconfirmed edits for review, but never render the stale bootstrap over it.
     if(outcome==='conflict')conflicts.push(q);
     session=next;
     throw new Error('Workout save could not be confirmed');
    }
    if(!preservesSetReports(session,next,q,payload))throw new Error('Unconfirmed workout reports');
    const previous=find(session,q);
    if(previous&&!previous.targetRpes&&previous.targetRpe==null&&q.desired.targetRpe!==null&&
       next.version===session.version+1&&find(next,q)?.targetRpe===q.desired.targetRpe){
     established.set(q.occurrenceId,q.desired.targetRpe);
    }
    session=next;
    confirmedWrites++;
   }
   if(await ack(q)){
    acknowledged.push(q);
    if(q.sessionId===active?.id)receipts.push(q);
   }else remaining.push(q);
  }catch(e){remaining.push(q);error=e;}
 }
 return {session,remaining,acknowledged,conflicts,error};
}
