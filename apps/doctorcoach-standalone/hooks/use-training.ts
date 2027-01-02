'use client';
import {withDraftLock,withWorkoutWriteLock,prepareQueuedSet,matchQueuedSet,matchesQueuedStart,preservesSetReports,indexWorkoutHistory,hasWorkoutRows,hasLiveFinishSummary,sameWorkoutSets,confirmsWorkoutStructure,confirmsExerciseSwap,confirmsCardioAction,confirmsNextLoad,localWorkoutView,reconcileWorkoutQueue,type QueuedSet} from '../lib/workout-sync';
import {queueWorkoutSet,queuedWorkoutSets,acknowledgeQueuedSet} from '../lib/workout-sync-cache';
import {matchesCompletedSetCorrection,type CompletedSetCorrection} from '../lib/completed-workout-corrections';
import {affectsNextLoadPreview,cachedSetKey,draftRecovery,sameDraftFields,recoveredSetFields,makeWorkoutDraft,type IncompleteEffort,type SetDraftReview,type CachedSetDraft,type SetDraftContext} from '../lib/workout-drafts';
import {rememberWorkoutDraft,loadWorkoutDrafts,acknowledgeWorkoutDraft} from '../lib/workout-draft-cache';
import {planItemKey,workoutDayId} from '../lib/workout-days';
import {splitDays,type ProgramSplit} from '../lib/program-split';
import type {WorkoutPreference,WorkoutChoiceMode} from '../lib/workout-choice';
import {apiResponseFailure} from '../lib/api-response';
import type {TrainingAccess} from '../lib/training-access';
import type {TrainingBootstrap} from '../lib/training-bootstrap';
import {customId} from '../lib/custom-exercise-types';
import { useCallback, useEffect, useRef, useState } from 'react';
import {flushSync} from 'react-dom';
import {followupDay} from '../lib/workout-context';
import {finishFeedback,type FinishFeedback} from '../lib/workout-finish';
import { defaultPrescription,completion,workCompletion,targetRpeForSet,resolveSessionExercise,updateWarmupSet,isScore,trendSourceForCorrection } from '../lib/training';
import type { LegacyLog, PlanItem, TrainingFeed, TrainingSession,SessionExercise,SetResult } from '../lib/training';
const emptyFeed: TrainingFeed = { active: null, history: [], stats: { total: 0, week: 0, sets: 0 } };
class ApiError extends Error {
  status: number; session?: TrainingSession; accessChanged: boolean;
  constructor(message: string, status: number, session?: TrainingSession, accessChanged=false) { super(message); this.status = status; this.session = session; this.accessChanged = accessChanged; }
}
class WorkspaceRestricted extends ApiError {
  constructor(){super('אין הרשאה לבקשה זו.',403);}
}
const connectionLost=()=>new ApiError('אין חיבור לשרת. השינוי לא אושר; בדקו את החיבור ונסו שוב.', 0);
// Some mobile runtimes support abortable fetch without the static timeout
// helper. Bound the full operation, including JSON and any split reads.
async function withTrainingDeadline<T>(ms:number,run:(signal:AbortSignal)=>Promise<T>,controller?:AbortController){
  if(typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'){
    const timeout=AbortSignal.timeout(ms);
    if(controller)timeout.addEventListener('abort',()=>controller.abort(),{once:true});
    return run(controller?.signal??timeout);
  }
  const scope=controller??new AbortController();
  const timer=setTimeout(()=>scope.abort(),ms);
  try{return await run(scope.signal);}
  catch(error){
    // A denied split read can settle before the other requests.
    scope.abort();
    throw error;
  }finally{clearTimeout(timer);}
}
// A suspended mobile request may ignore abort. Stop waiting for each GET
// independently so a split read still checks the other replies for account
// changes. Keep headers available when only the body stalls, especially 403.
async function readUntilAbort<T>(signal:AbortSignal,start:()=>Promise<T>):Promise<T>{
  if(signal.aborted)throw connectionLost();
  let cancel!:()=>void;
  const cancelled=new Promise<never>((_,reject)=>{
    cancel=()=>reject(connectionLost());
    signal.addEventListener('abort',cancel,{once:true});
  });
  try{return await Promise.race([start(),cancelled]);}
  finally{signal.removeEventListener('abort',cancel);}
}
async function trainingResponse<T>(url:string,method:string,body:unknown,signal:AbortSignal,expectedOwner?:string,prior?:TrainingSession|null) {
  let response: Response;
  // The client uses its own localized 401 message. WebKit can buffer the
  // entire error body before exposing the status to Fetch.
  const headers:Record<string,string>={'X-DC-Empty-401':'1'};
  if(body){
    headers['Content-Type']='application/json';
    if(expectedOwner)headers['X-DC-Training-Owner']=encodeURIComponent(expectedOwner);
  }
  try {
    const send=()=>fetch(url, { method, cache: 'no-store', signal, headers, body: body ? JSON.stringify(body) : undefined });
    response = await (method==='GET'?readUntilAbort(signal,send):send());
  }
  catch { throw connectionLost(); }
  const signedOut=response.status===401?apiResponseFailure(response,false):null;
  if(signedOut||(response.status===403&&response.headers.get('X-DC-Workspace-Restricted')==='1')){
    // Hide the workspace at headers. Drain the small denial in the background
    // so Chromium can finish the request even when interception is enabled.
    void response.text().catch(()=>{});
    if(signedOut)throw new ApiError(signedOut.message,signedOut.status);
    throw new WorkspaceRestricted();
  }
  const owner=response.headers.get('X-DC-Training-Owner');
  // A write stays serialized until fetch settles. Once headers arrive,
  // a stuck JSON reader must not keep the workout locked. Reconcile
  // uncertain saves against the next authenticated workout snapshot.
  const data=readUntilAbort(signal,()=>response.json());
  const json = await data.catch(error => {
    // A lost body must not restore the previous workout offline when
    // the authenticated read has already identified another account.
    if(method==='GET'&&response.ok&&owner!==null&&expectedOwner&&owner!==encodeURIComponent(expectedOwner))throw accountChanged();
    // Headers can arrive before a disconnect. Reconcile against the owner's
    // next bootstrap, preserving HTTP denials, sign-in redirects and invalid JSON.
    if(response.ok&&!response.redirected&&response.headers.get('content-type')?.includes('application/json')&&
       (error instanceof ApiError&&error.status===0||['TypeError','AbortError','TimeoutError'].includes(error?.name)))throw connectionLost();
    return null;
  }) as ({ error?: string; session?: TrainingSession; code?: string } & T) | null;
  const failure=apiResponseFailure(response,json!==null);
  if(failure)throw new ApiError(failure.message,failure.status);
  // Both a successful PATCH and a conflict can retire a device-only report.
  // Check the workout start even when the reply spans several revisions.
  if(url==='/api/training'&&(response.ok||response.status===409)&&
     json?.session?.status==='active'&&!hasActiveWorkout(json.session,prior))throw unconfirmedWorkout();
  if (!response.ok || !json) throw new ApiError(json?.error ?? 'לא ניתן לטעון נתונים כרגע. נסו שוב.', response.status, json?.session,
    response.status===403&&json?.code==='workout_access_changed');
  return {value:json,owner};
}
async function request<T>(url:string,method:string,body:unknown,expectedOwner?:string,prior?:TrainingSession|null):Promise<T>{
  return (await withTrainingDeadline(15000,signal=>trainingResponse<T>(url,method,body,signal,expectedOwner,prior))).value;
}
// A PATCH can supersede an earlier successful read for this workout only.
// The next verified bootstrap re-evaluates access before replaying local edits.
type WorkoutAccess=TrainingAccess & {deniedWorkoutId?:string};
// Mirror the active-session check in trainingStore.patch. A verified change
// pauses local edits too. The server still authorizes each individual write.
function workoutPaused(session:TrainingSession|null,access?:WorkoutAccess|null){
  if(!session||!access)return false;
  return access.deniedWorkoutId===session.id||access.canStart===false||
    (access.mode==='coached'&&(session.planMode!=='coached'||session.programId!==access.programId))||
    (access.mode==='self'&&session.planMode==='coached');
}
const inactiveProgram='האימון אינו שייך למסלול או לתוכנית הפעילים. אפשר לסיים או לבטל אותו.';
const unconfirmedWorkout=()=>new ApiError('לא התקבל אישור לעדכון האימון. רעננו ובדקו לפני ניסיון נוסף.',502);
const accountChanged=()=>new ApiError('לא ניתן לאמת את חשבון האימון. התחברו מחדש.',401);
// A live workout keeps its original start time and pain score across edits.
// A different baseline can incorrectly release a hold on automatic loads.
function hasActiveWorkout(session:TrainingSession,prior?:TrainingSession|null){
 return session?.status==='active'&&session.retrospective==null&&session.finishedAt===null&&
  session.after===null&&isScore(session.before)&&typeof session.startedAt==='string'&&
  Number.isFinite(Date.parse(session.startedAt))&&
  (!prior||session.before===prior.before&&session.startedAt===prior.startedAt)&&
  hasWorkoutRows(session,prior)&&session.completedSets===completion(session.items)&&
  // A set edit always advances the server revision. Never replay a local
  // correction against conflicting reports for the same confirmed revision.
  (!prior||session.version!==prior.version||sameWorkoutSets(prior,session))&&
  session.plannedSets===session.items.reduce((total,item)=>total+(item.cardio?0:item.sets),0);
}
function verifiedTraining(data:TrainingBootstrap,header:string|null=null):TrainingBootstrap{
 const owner=data.feed?.ownerId;
 if(typeof owner!=='string'||!owner.trim()||(header!==null&&header!==encodeURIComponent(owner))||
    !Array.isArray(data.logs)||
    data.logs.some(log=>!log||typeof log!=='object'||('ownerId' in log&&log.ownerId!==owner)))throw accountChanged();
 return data;
}
/** Use one private request normally. Only a missing read route permits
 * the split reads, and each must identify the same authenticated owner. */
function requestBootstrap(deadline:number,previousOwner?:string,controller?:AbortController):Promise<TrainingBootstrap>{
 return withTrainingDeadline(deadline,signal=>readTrainingData(signal,previousOwner),controller);
}
async function readTrainingData(signal:AbortSignal,previousOwner?:string):Promise<TrainingBootstrap>{
 const get=<T>(url:string)=>trainingResponse<T>(url,'GET',undefined,signal,previousOwner);
 try{
  const response=await get<TrainingBootstrap>('/api/training/bootstrap');
  return verifiedTraining(response.value,response.owner);
 }
 catch(error){
  if(!(error instanceof ApiError)||![404,405].includes(error.status))throw error;
 }
 let marker:string|undefined;
 let failure:unknown;
 async function part<T>(url:string,ownerOf?:(value:T)=>string|undefined){
  const response=await get<T>(url).catch(error=>{
   // A fast disconnect must not hide another read's denial or account change.
   if(error instanceof ApiError&&[401,403].includes(error.status))throw accountChanged();
   failure??=error;
   return null;
  });
  if(!response)return null;
  const owner=ownerOf?ownerOf(response.value):response.owner;
  if(!owner||(response.owner!==null&&response.owner!==owner)||(marker!==undefined&&marker!==owner))throw accountChanged();
  marker=owner;
  return response.value;
 }
 const [program,feed,l,f]=await Promise.all([
  part<TrainingBootstrap['program']>('/api/program'),
  part<TrainingFeed>('/api/training',value=>value.ownerId?encodeURIComponent(value.ownerId):undefined),
  part<{logs:LegacyLog[]}>('/api/logs'),
  part<{favorites:string[]}>('/api/favorites')
 ]);
 if(!program||!feed||!l||!f){
  if(previousOwner&&marker&&marker!==encodeURIComponent(previousOwner))throw accountChanged();
  throw failure??accountChanged();
 }
 return verifiedTraining({program,feed,logs:l.logs,favorites:f.favorites});
}
type FinishAttempt={ownerId:string;id:string;version:number;after:number;feedback:FinishFeedback|null};
// A lost finish may be confirmed by history instead of the PATCH response.
function completeFinish(saved:TrainingSession,prior:TrainingSession){
 return saved?.id===prior.id&&saved.status==='completed'&&saved.version>prior.version&&
  hasWorkoutRows(saved,prior)&&
  // Only an active workout needs a live finish receipt. A follow-up
  // may refer to a retrospective workout with no initial pain score.
  (prior.status==='active'
   ?saved.startedAt===prior.startedAt&&saved.before===prior.before&&hasLiveFinishSummary(saved)
   :saved.completedSets===completion(saved.items)&&
    (saved.completedSets>0||saved.items.some(item=>item.cardio&&item.cardioResult?.status==='completed')))&&
  // A later revision can legitimately include corrections from another device.
  (saved.version!==prior.version+1||sameWorkoutSets(prior,saved));
}
// A cancellation is omitted from history. Verify it before marking the
// session closed or acknowledging drafts. A retry can return a later
// revision after another device edited the workout and then cancelled it.
function confirmedCancellation(saved:TrainingSession,prior?:TrainingSession){
 return saved?.status==='cancelled'&&saved.retrospective==null&&saved.after===null&&
  typeof saved.startedAt==='string'&&typeof saved.finishedAt==='string'&&
  Date.parse(saved.finishedAt)>=Date.parse(saved.startedAt)&&isScore(saved.before)&&
  hasWorkoutRows(saved,prior)&&saved.completedSets===completion(saved.items)&&
  saved.plannedSets===saved.items.reduce((total,item)=>total+(item.cardio?0:item.sets),0)&&
  (!prior||(saved.version>prior.version&&saved.startedAt===prior.startedAt&&saved.before===prior.before&&
    (saved.version!==prior.version+1||sameWorkoutSets(prior,saved))));
}
// An active workout PATCH may carry another device's revision on conflict.
// Never roll the confirmed view back or close it on a partial response.
function currentWorkoutConflict(saved:TrainingSession,prior:TrainingSession){
 if(saved.status==='completed')return completeFinish(saved,prior);
 if(saved.status==='cancelled')return confirmedCancellation(saved,prior);
 return saved.status==='active'&&saved.version>prior.version&&
  hasWorkoutRows(saved,prior)&&saved.completedSets===completion(saved.items);
}
function historyFinish(feed:TrainingFeed,prior:TrainingSession){
 const matches=feed.history.filter(row=>row.id===prior.id);
 if(!matches.length)return null;
 // A missing row can age out. Contradictory rows cannot establish a receipt.
 if(matches.length!==1||feed.active?.id===prior.id||!completeFinish(matches[0],prior))return false;
 return matches[0];
}
// An idempotent finish returns the first saved summary, even when a later
// request supplied different feedback. Compare the normalized values.
function sameFeedback(a:TrainingSession['finishFeedback'],b:TrainingSession['finishFeedback']){
 return (a?.effort??null)===(b?.effort??null)&&(a?.note??'')===(b?.note??'');
}
function finishStatus(attempt:FinishAttempt,saved:TrainingSession){
 if(attempt.after!==saved.after||!sameFeedback(attempt.feedback,saved.finishFeedback))return 'different';
 return saved.version===attempt.version+1?'confirmed':'updated';
}
function sameWorkoutSummary(prior:TrainingSession,saved:TrainingSession){
 return !!prior.finishedAt&&saved.finishedAt===prior.finishedAt&&saved.startedAt===prior.startedAt&&
  saved.before===prior.before&&saved.after===prior.after&&sameFeedback(prior.finishFeedback,saved.finishFeedback)&&
  saved.plannedSets===prior.plannedSets&&saved.completedSets===prior.completedSets;
}
function sameFollowup(a:TrainingSession,b:TrainingSession){
 return a.followup?.day===b.followup?.day&&a.followup?.pain===b.followup?.pain&&
  a.followup?.recordedAt===b.followup?.recordedAt;
}
// A retried start can return the original workout after it has finished.
// Corrections and check-ins advance the revision but keep the finish summary.
function confirmedStartFinish(saved:TrainingSession,previous?:TrainingSession){
 if(previous?.status==='active')return completeFinish(saved,previous);
 return (!previous||hasWorkoutRows(saved,previous))&&hasLiveFinishSummary(saved)&&(!previous||(
  sameWorkoutSummary(previous,saved)&&
  (saved.version>previous.version||saved.version===previous.version&&
   sameFollowup(previous,saved)&&sameWorkoutSets(previous,saved))));
}
function confirmsHistoryCorrection(prior:TrainingSession,saved:TrainingSession,edit:CompletedSetCorrection){
 if(!hasWorkoutRows(saved,prior)||saved.version<=edit.version||saved.version<prior.version||
    !sameWorkoutSummary(prior,saved)||saved.completedSets!==completion(saved.items)||
    !matchesCompletedSetCorrection(saved,edit))return false;
 // A retry can return a later edit or check-in. A direct correction may
 // only change the requested values and mark a changed weight as manual.
 if(saved.version>edit.version+1)return true;
 if(!sameFollowup(prior,saved))return false;
 const items=prior.items.map(item=>{
  if(item.occurrenceId!==edit.occurrenceId||item.exerciseId!==edit.exerciseId)return item;
  const results=item.results.slice(),row=results[edit.setIndex];
  if(!row?.done)return item;
  results[edit.setIndex]={...row,amount:edit.amount,weight:edit.weight,actualRpe:edit.actualRpe,
   weightSource:row.weight===edit.weight?row.weightSource:'manual'};
  return {...item,results};
 });
 return sameWorkoutSets({...prior,items},saved);
}
type ExerciseReviewReason='destination'|'loadStorage'|'trend'|'draft'|'unavailable'|'queued'|'pain';
type DraftRevision=Pick<CachedSetDraft,'key'|'revision'>;
function sessionDraftMode(ownerId:string,session:TrainingSession,record:CachedSetDraft){
 const item=session.items.find(i=>planItemKey(i)===record.occurrenceId&&i.exerciseId===record.exerciseId);
 if(!item||!Number.isInteger(record.setIndex)||!item.results[record.setIndex])return 'ignore';
 const ctx={ownerId,sessionId:session.id,sessionVersion:session.version,exerciseId:item.exerciseId,occurrenceId:planItemKey(item),setIndex:record.setIndex};
 return draftRecovery(record,ctx,{...item.results[record.setIndex],targetRpe:targetRpeForSet(item,record.setIndex)});
}
// The performed set may sync before another row's pain edit. Keep the
// workout-wide hold through that gap, including drafts from another tab.
function hasPendingPain(owner:string,session:TrainingSession,stored:CachedSetDraft[],local:Record<string,CachedSetDraft>){
 const positive=(draft:CachedSetDraft)=>{
  if((draft.fields?.painDuring??0)<=0)return false;
  const mode=sessionDraftMode(owner,session,draft);
  return mode==='restore'||mode==='conflict';
 };
 return stored.some(positive)||Object.values(local).some(positive);
}
// nextSetLoad uses two earlier performances to decide whether an increase
// is allowed. A correction can be waiting in another tab even when the
// source and destination look clean here.
function inLoadTrend(record:SetDraftContext,exerciseId:string,occurrenceId:string,index:number,edited=index){
 // With fewer than three performances only the source itself matters.
 const first=index>=2?index-2:index;
 return record.exerciseId===exerciseId&&record.occurrenceId===occurrenceId&&
  record.setIndex!==edited&&record.setIndex>=first&&record.setIndex<=index;
}
function hasPendingTrend(owner:string,session:TrainingSession,exerciseId:string,occurrenceId:string,index:number,stored:CachedSetDraft[],local:Record<string,CachedSetDraft>,edited=index){
 if(index<2&&edited===index)return false;
 const pending=(draft:CachedSetDraft)=>{
  if(!inLoadTrend(draft,exerciseId,occurrenceId,index,edited))return false;
  const mode=sessionDraftMode(owner,session,draft);
  return mode==='restore'||mode==='conflict';
 };
 return stored.some(pending)||Object.values(local).some(pending);
}
function pendingDestination(owner:string,session:TrainingSession,exerciseId:string,occurrenceId:string,index:number,
 drafts:CachedSetDraft[],local:Record<string,CachedSetDraft>){
 const item=session.items.find(i=>i.exerciseId===exerciseId&&planItemKey(i)===occurrenceId);
 if(!item?.results[index])return false;
 const context={ownerId:owner,sessionId:session.id,sessionVersion:session.version,exerciseId,occurrenceId,setIndex:index};
 const key=cachedSetKey(context);
 const saved={...item.results[index],targetRpe:targetRpeForSet(item,index)};
 const affectsPreview=(draft:CachedSetDraft)=>{
  if(draft.key!==key)return false;
  const mode=draftRecovery(draft,context,saved);
  return (mode==='restore'||mode==='conflict')&&(!!draft.incompleteEffort||affectsNextLoadPreview(saved,draft.fields));
 };
 return drafts.some(affectsPreview)||!!local[key]&&affectsPreview(local[key]);
}
function pendingLoadReview(owner:string,session:TrainingSession,exerciseId:string,occurrenceId:string,index:number,edited:number,
 drafts:CachedSetDraft[],local:Record<string,CachedSetDraft>,queuedReason?:ExerciseReviewReason){
 if(queuedReason==='pain'||hasPendingPain(owner,session,drafts,local))return 'pain';
 if(hasPendingTrend(owner,session,exerciseId,occurrenceId,index,drafts,local,edited))return 'trend';
 return queuedReason;
}
// Use the same final queue snapshot for the source revision and for
// anything that can invalidate its next-set calculation.
function queuedLoadReview(ctx:SetDraftContext,records:QueuedSet[],index=ctx.setIndex){
 const pending=records.filter(q=>q.ownerId===ctx.ownerId&&q.sessionId===ctx.sessionId);
 if(pending.some(q=>(q.desired.painDuring??0)>0))return 'pain';
 if(pending.some(q=>inLoadTrend(q,ctx.exerciseId,ctx.occurrenceId,index,ctx.setIndex)))return 'trend';
 const next=cachedSetKey({...ctx,setIndex:index+1});
 if(pending.some(q=>q.key===next))return 'destination';
}
// A closed workout cannot become active again. Keep only IDs and revisions
// in the mounted account, with room for the 50 history rows and recent
// cancellations (which the feed omits). Missing history rows can age out.
function rememberClosed(previous:ReadonlyMap<string,number>|undefined,sessions:readonly TrainingSession[]){
 const closed=new Map(previous);
 for(const session of sessions){
  if((session.status!=='completed'&&session.status!=='cancelled')||!Number.isSafeInteger(session.version))continue;
  const version=Math.max(closed.get(session.id)??0,session.version);
  closed.delete(session.id);
  closed.set(session.id,version);
 }
 for(const id of closed.keys()){
  if(closed.size<=100)break;
  closed.delete(id);
 }
 return closed;
}
export function useTraining() {
 const [split,setSplit]=useState<ProgramSplit|null>(null),[selectedPlanDay,setSelectedPlanDay]=useState('1');
  const [workoutPreference,setWorkoutPreference]=useState<WorkoutPreference>({mode:'fixed',version:0});
  const [access,setAccess]=useState<WorkoutAccess|null>(null);
  const [plan, setPlan] = useState<PlanItem[]>([]);
  const [legacy, setLegacy] = useState<LegacyLog[]>([]);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [feed, setFeed] = useState<TrainingFeed>(emptyFeed);
  const currentServer=useRef<{ownerId?:string;session:TrainingSession|null;access?:WorkoutAccess;history?:TrainingFeed['history'];closed?:ReadonlyMap<string,number>;disputed?:ReadonlyMap<string,TrainingSession>}>({session:null});
  const [cachedDrafts,setCachedDrafts]=useState<Record<string,CachedSetDraft>>({});
  const draftWrites=useRef(new WeakMap<CachedSetDraft,Promise<boolean|null>>());
  const draftPuts=useRef(new WeakMap<CachedSetDraft,Promise<void>>());
  // Failed edits share the last committed draft. Its cleanup can finish
  // before or after a later put aborts, including several edits in a row.
  const blockedBase=useRef(new WeakMap<CachedSetDraft,CachedSetDraft|null>());
  const clearedDrafts=useRef(new WeakSet<CachedSetDraft>());
  const deviceBase=(draft:CachedSetDraft)=>{
    const base=blockedBase.current.get(draft);
    const stored=base===undefined?draft:base;
    return stored&&clearedDrafts.current.has(stored)?null:stored;
  };
  const deviceRevision=(draft:CachedSetDraft)=>deviceBase(draft)?.revision??null;
  const pendingDrafts=useRef<Record<string,CachedSetDraft>>({});
  const [queuedSets,setQueuedSets]=useState<QueuedSet[]>([]),queueRef=useRef<QueuedSet[]>([]);
  const [offline,setOffline]=useState(false),offlineRef=useRef(false);
  const [finishDrafts,setFinishDrafts]=useState<DraftRevision[]>([]);
  const [review,setReview]=useState<{sessionId:string;occurrenceId:string;reason:ExerciseReviewReason}|null>(null);
  const exerciseReview=(item:SessionExercise)=>review&&review.sessionId===feed.active?.id&&review.occurrenceId===planItemKey(item)?review.reason:undefined;
  const [syncIssue,setSyncIssue]=useState(false);
  const [storageRetry,setStorageRetry]=useState(false);
  const setConnection=useCallback((value:boolean)=>{offlineRef.current=value;setOffline(value);},[]);
  const replaceQueue=useCallback((value:QueuedSet[])=>{queueRef.current=value;setQueuedSets(value);},[]);
  const refreshInProgress=useRef(false);
  const bootstrapRead=useRef<AbortController|null>(null);
  const reconnectCount=useRef(0);
  const suspended=useRef(false);
  const [resumeStatus,setResumeStatus]=useState<'checking'|'retry'|null>(null);
  const [auth, setAuth] = useState<'loading'|'ready'|'required'|'error'>('loading');
  // History may omit the finished workout on the first read. Keep its
  // last server snapshot in memory until the attempt is resolved or dismissed.
  type FinishCheck={attempt:FinishAttempt;prior:TrainingSession};
  const pendingFinish=useRef<FinishCheck|null>(null);
  const [finishCheck,setFinishCheck]=useState<FinishCheck|null>(null);
  const setFinishAttempt=useCallback((check:FinishCheck|null)=>{
    pendingFinish.current=check;
    setFinishCheck(check);
  },[]);
  const dismissFinishReview=useCallback(()=>setFinishAttempt(null),[setFinishAttempt]);
  const submitted=auth==='ready'&&finishCheck&&finishCheck.attempt.ownerId===feed.ownerId?finishCheck.attempt:null;
  const receipt=submitted&&finishCheck&&historyFinish(feed,finishCheck.prior);
  const finishReview=submitted&&receipt?{submitted,saved:receipt,status:finishStatus(submitted,receipt)}:null;
  const checkingFinish=!!submitted&&feed.active?.id===submitted.id;
  const [notice, setNotice] = useState('');
  const [startError,setStartError]=useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const refreshSequence=useRef(0);
  const [refreshing,setRefreshing]=useState(false);
  const notify = useCallback((text: string) => setNotice(text), []);
  const clearAccount = useCallback(() => { currentServer.current={session:null};setNotice('');setStartError('');setFinishAttempt(null);setReview(null);setFinishDrafts([]);replaceQueue([]);setConnection(false);setSyncIssue(false);setStorageRetry(false);pendingDrafts.current={};setCachedDrafts({});setSplit(null);setSelectedPlanDay('1');setWorkoutPreference({mode:'fixed',version:0}); setAuth('required'); setAccess(null); setPlan([]); setLegacy([]); setFavorites([]); setFeed(emptyFeed); }, [replaceQueue,setConnection,setFinishAttempt]);
  const syncSession = useCallback((session: TrainingSession) => {
    const current=currentServer.current;
    if(session.status==='active'){
      currentServer.current={...current,session};
      setFeed(old=>({...old,active:session}));
      return;
    }
    // Share the visible rows with the feed so a callback captured before
    // refresh checks the latest receipt, including intervening corrections.
    const history=current.history??[];
    const known=history.some(row=>row.id===session.id);
    const outside=!known&&current.closed?.has(session.id);
    const nextHistory=session.status!=='completed'||outside?history:
      known?history.map(row=>row.id===session.id?session:row):[session,...history].slice(0,50);
    currentServer.current={
      ...current,history:nextHistory,session:current.session?.id===session.id?null:current.session,
      closed:rememberClosed(current.closed,[session]),
      disputed:session.status==='completed'&&current.disputed?.has(session.id)
        ?new Map(current.disputed).set(session.id,session):current.disputed,
    };
    // An older finish outside the visible history already contributes to totals.
    if(outside)return;
    setFeed(old=>({
      ...old,active:old.active?.id===session.id?null:old.active,history:nextHistory,
      stats:session.status==='completed'&&!known
        ?{total:old.stats.total+1,week:old.stats.week+1,sets:old.stats.sets+workCompletion(session.items)}
        :old.stats
    }));
  }, []);
  // The next set can have an unsubmitted edit in another tab. Changing its
  // server weight would turn a recoverable draft into a conflict on reload.
  const canAutofill=useCallback(async(ownerId:string,session:TrainingSession,exerciseId:string,occurrenceId:string,edited:number,index=edited)=>{
    // Check the open destination and every other input to its trend,
    // excluding the correction currently being submitted.
    const key=cachedSetKey({ownerId,sessionId:session.id,exerciseId,occurrenceId,setIndex:index+1});
    try{
      const drafts=await loadWorkoutDrafts(ownerId,session.id,'if-supported');
      const reason=pendingLoadReview(ownerId,session,exerciseId,occurrenceId,index,edited,drafts,pendingDrafts.current)??
        (pendingDestination(ownerId,session,exerciseId,occurrenceId,index+1,drafts,pendingDrafts.current)?'destination':undefined);
      if(reason){
        if(currentServer.current.ownerId===ownerId&&currentServer.current.session?.id===session.id){
          setReview({sessionId:session.id,occurrenceId,reason});
        }
        return false;
      }
      if(pendingDrafts.current[key])return false;
      const draft=drafts.find(d=>d.key===key);
      if(!draft)return true;
      // Retire a matching receipt before a new recommendation changes its base.
      if(sessionDraftMode(ownerId,session,draft)!=='synced')return false;
      if(await acknowledgeWorkoutDraft(key,draft.revision))return true;
      // The stored revision changed during cleanup.
    }catch{
      // The performed set can still be saved without updating the next load.
    }
    // Replay reads the device again after the batch. Live saves need an
    // explicit retry before showing estimates over a possible manual edit.
    if(!refreshInProgress.current)setStorageRetry(true);
    return false;
  },[]);
  const refresh = useCallback(async () => {
    if(lock.current||refreshInProgress.current)return false;
    refreshInProgress.current=true;
    const sequence=++refreshSequence.current;setRefreshing(true);
    let identityChecked=false;
    const reconnectedSince=(count:number)=>reconnectCount.current!==count&&sequence===refreshSequence.current&&
      !suspended.current&&navigator.onLine&&document.visibilityState==='visible';
    const load=async(allowReplayRecovery:boolean):Promise<boolean>=>{
      const deadline=offlineRef.current?3500:15000;
      const beforeRead=reconnectCount.current;
      const read=async()=>{
        // Keep one cancellation boundary and timeout for the whole read,
        // including the four compatibility GETs on older servers.
        const controller=typeof AbortController!=='undefined'?new AbortController():null;
        bootstrapRead.current=controller;
        try{return await requestBootstrap(deadline,currentServer.current.ownerId,controller??undefined);}
        finally{bootstrapRead.current=null;}
      };
      // The online event may arrive before the first GET rejects, when there
      // is no active workout yet to trigger offline recovery. Retry only the read.
      let bootstrap=await read().catch(error=>{
        if(!(error instanceof ApiError)||error.status!==0||!reconnectedSince(beforeRead))throw error;
        return read();
      });
      if(sequence!==refreshSequence.current)return false;
      // A reconnect can return an earlier revision even after a successful
      // PATCH cleared the queue. Recheck once before reconciling any edits.
      const known=currentServer.current;
      const older=({ownerId,active,history}:TrainingFeed)=>{
        if(known.ownerId!==ownerId)return false;
        if(active&&known.closed?.has(active.id))return true;
        if(active&&known.session&&known.session.id===active.id&&active.version<known.session.version)return true;
        return history.some(row=>row.version<(known.closed?.get(row.id)??0));
      };
      if(older(bootstrap.feed)){
        if(workoutPaused(known.session,bootstrap.program.access))throw unconfirmedWorkout();
        bootstrap=await read();
        if(sequence!==refreshSequence.current)return false;
        if(older(bootstrap.feed))throw unconfirmedWorkout();
      }
      const {program:p,feed:rawFeed,logs,favorites:loadedFavorites}=bootstrap;
      identityChecked=true;
      if(currentServer.current.ownerId&&currentServer.current.ownerId!==rawFeed.ownerId)clearAccount();
      // Clear a changed owner first. An incomplete read must never lift a
      // workout pause or consume queued edits before the workspace can load.
      if(typeof p?.access?.canStart!=='boolean'||!Array.isArray(p.items)||!Array.isArray(loadedFavorites)){
        throw unconfirmedWorkout();
      }
      const closedWorkouts=indexWorkoutHistory(rawFeed.active,rawFeed.history);
      if(!closedWorkouts)throw unconfirmedWorkout();
      const previous=known.ownerId===rawFeed.ownerId?known.session:null;
      if(previous&&historyFinish(rawFeed,previous)===false)throw unconfirmedWorkout();
      const check=pendingFinish.current;
      if(check&&check.attempt.ownerId===rawFeed.ownerId&&check.prior!==previous&&
         historyFinish(rawFeed,check.prior)===false)throw unconfirmedWorkout();
      const prior=previous?.id===rawFeed.active?.id?previous:null;
      // Only explicit null confirms there is no active workout. A partial
      // response must not retire the only in-memory copy of an unsaved edit.
      if(rawFeed.active!==null&&!hasActiveWorkout(rawFeed.active,prior))throw unconfirmedWorkout();
      // A completed workout can retire the last offline copy. A second
      // response at the same revision cannot resolve an earlier conflict
      // by changing a report. Exclude only that receipt from replay and display.
      // Another tab's offline correction may reach this device after we
      // displayed the finish. Check that revision before reading the queue,
      // including when the preceding queue read was empty or failed.
      const baselines=new Map(known.ownerId===rawFeed.ownerId?known.disputed:undefined);
      if(known.ownerId===rawFeed.ownerId)for(const prior of known.history??[]){
        if(closedWorkouts.get(prior.id)?.version===prior.version&&
           hasWorkoutRows(prior)&&hasLiveFinishSummary(prior))baselines.set(prior.id,prior);
      }
      const pendingHistory=new Map<string,TrainingSession>();
      for(const [id,baseline] of baselines){
        const row=closedWorkouts.get(id);
        if(row&&row.version===baseline.version&&!confirmedStartFinish(row,baseline)){
          closedWorkouts.delete(id);
          pendingHistory.set(id,baseline);
        }
      }
      const receipts=closedWorkouts.size===rawFeed.history.length?rawFeed.history:[...closedWorkouts.values()];
      let t=rawFeed;
      let storageReadFailed=false;
      let verifiedAccess:WorkoutAccess=p.access;
      setConnection(false);setSyncIssue(false);
      if(t.ownerId){
        try{
          const owner=t.ownerId,active=t.active;
          const records=await queuedWorkoutSets(owner,'if-supported');
          if(sequence!==refreshSequence.current)return false;
          const pendingActive=active&&records.some(q=>q.sessionId===active.id);
          let beforeWrite=reconnectCount.current;
          const changedQueue=new Error('Workout queue changed during replay');
          const replaced=new Set<string>();
          const replay=(entries:QueuedSet[])=>reconcileWorkoutQueue(owner,active,receipts,entries,
            async (payload,confirmed,entry)=>{
              // Still acknowledge a matching receipt, even if access expired
              // after the write. Only pending mutations reach this callback.
              if(workoutPaused(confirmed,p.access))throw new ApiError(inactiveProgram,403);
              // Earlier sets may still have local drafts until the batch ends.
              // Compare them with the receipts already confirmed in this replay.
              if(payload.autoNextLoad){
                payload.autoNextLoad=await canAutofill(owner,confirmed,payload.exerciseId,payload.occurrenceId,payload.setIndex,payload.trendSource);
              }
              // Another tab may lack lock access even if this one acquired
              // the lock. Recheck the revision and any manual next set after
              // draft review. Ordinary replay only needs the single key.
              const current=await queuedWorkoutSets(owner,'required',payload.autoNextLoad?undefined:entry.key);
              if(!current.some(q=>q.key===entry.key&&q.revision===entry.revision))throw changedQueue;
              if(payload.autoNextLoad&&queuedLoadReview(entry,current,payload.trendSource))payload.autoNextLoad=false;
              if(sequence!==refreshSequence.current)throw new Error('Workout refresh superseded');
              beforeWrite=reconnectCount.current;
              try{return (await request<{session:TrainingSession}>('/api/training','PATCH',payload,owner,confirmed)).session;}
              catch(error){
                // A pre-reload write can commit after bootstrap. Let reconciliation
                // verify the exact queued snapshot before acknowledging this revision.
                if(error instanceof ApiError&&error.status===409&&error.session?.status==='active'&&
                   error.session.id===payload.id&&error.session.version>payload.version)return error.session;
                throw error;
              }
            },
            async entry=>{
              const removed=await acknowledgeQueuedSet(entry);
              if(!removed)replaced.add(entry.key);
              return removed;
            },()=>sequence===refreshSequence.current);
          // Another tab may already have acknowledged or discarded an entry
          // between our initial read and acquisition. Only replay fresh records.
          const result=pendingActive
            ?await withWorkoutWriteLock(active.id,async()=>replay(await queuedWorkoutSets(owner)),()=>null)
            :await replay(records);
          if(sequence!==refreshSequence.current)return false;
          if(!result){
            // Preserve the pending indicator and let the next refresh reconcile.
            replaceQueue(records);
          }else{
            // Workspace access may have changed since bootstrap. Let the outer
            // denial handler clear the view before publishing any replay data.
            if(result.error instanceof WorkspaceRestricted)throw result.error;
            if(result.error instanceof ApiError&&result.error.status===401){clearAccount();return false;}
            if(active&&result.error instanceof ApiError&&result.error.accessChanged){
              verifiedAccess={...p.access,deniedWorkoutId:active.id};
            }
            t={...t,active:result.session};
            // A delayed acknowledgement can also lose a race on a history-only
            // read. Never offer the previous revision for review or discard.
            const remaining=pendingActive||replaced.size>0?await queuedWorkoutSets(owner):result.remaining;
            if(sequence!==refreshSequence.current)return false;
            const disconnected=result.error instanceof ApiError&&result.error.status===0;
            // A lost reply can hide a committed set. After releasing the write
            // lock, recheck the account and receipts once before sending more.
            if(disconnected&&allowReplayRecovery&&reconnectedSince(beforeWrite))return load(false);
            const replacementConflict=replaced.size>0&&remaining.some(entry=>{
              if(!replaced.has(entry.key))return false;
              const snapshot=entry.sessionId===result.session?.id?result.session:closedWorkouts.get(entry.sessionId)??null;
              return matchQueuedSet(entry,owner,snapshot)==='conflict';
            });
            replaceQueue(remaining);
            setSyncIssue(replacementConflict||result.conflicts.length>0||(!disconnected&&!!result.error&&result.error!==changedQueue));
            if(disconnected)setConnection(true);
          }
        }catch(error){
          if(error instanceof WorkspaceRestricted)throw error;
          if(sequence!==refreshSequence.current)return false;
          storageReadFailed=true;
          replaceQueue(queueRef.current.filter(q=>q.ownerId===t.ownerId));setSyncIssue(true);
          setNotice('לא ניתן לקרוא את תור הסנכרון במכשיר. בדקו את החיבור או שטח האחסון.');
        }
      }else replaceQueue([]);
      // A busy lock can skip replay, and a pending set can arrive while
      // the lock is held. Check the retained queue before publishing either view.
      const refreshed=t.active;
      if(rawFeed.active&&(!refreshed||queueRef.current.some(q=>q.ownerId===rawFeed.ownerId&&
         q.sessionId===refreshed.id&&!matchesQueuedStart(q,refreshed))))throw unconfirmedWorkout();
      // A fresh tab has no prior session to check against. Do not publish
      // an incomplete receipt or remember its version as a lower bound
      // that would prevent a clean retry from retiring the queued set.
      // Retain a baseline for unresolved device reports even when the
      // current history response omitted their workout.
      for(const entry of queueRef.current){
        const closed=closedWorkouts.get(entry.sessionId);
        if(closed&&(!hasWorkoutRows(closed)||!hasLiveFinishSummary(closed)||!matchesQueuedStart(entry,closed)))closedWorkouts.delete(entry.sessionId);
        const baseline=closedWorkouts.get(entry.sessionId)??baselines.get(entry.sessionId);
        if(baseline&&entry.ownerId===t.ownerId)pendingHistory.set(entry.sessionId,baseline);
      }
      if(closedWorkouts.size!==t.history.length){
        t={...t,history:t.history.filter(row=>closedWorkouts.has(row.id))};
        setSyncIssue(true);
      }
      const recovered:Record<string,CachedSetDraft>={};
      const storedKeys=new Set<string>();
      // A draft may belong to a queued completion. Read the queue first on retry.
      if(!storageReadFailed&&t.ownerId&&t.active){
        try {
          // A correction can still be waiting for its predecessor or a Web
          // Lock, so a readonly transaction alone can see the previous digit.
          // Wait only for this workout's puts, never the later cleanup.
          const puts=Object.values(pendingDrafts.current)
            .filter(d=>d.ownerId===t.ownerId&&d.sessionId===t.active?.id)
            .map(d=>draftPuts.current.get(d)).filter(Boolean);
          if(puts.length){
            let timer:ReturnType<typeof setTimeout>|undefined;
            try{
              await Promise.race([Promise.all(puts),new Promise<never>((_,reject)=>{
                timer=setTimeout(()=>reject(new Error('Draft snapshot timed out')),4000);
              })]);
            }finally{clearTimeout(timer);}
            if(sequence!==refreshSequence.current)return false;
          }
          for(const record of await loadWorkoutDrafts(t.ownerId,t.active.id,'if-supported')){
            storedKeys.add(record.key);
            const storedMode=sessionDraftMode(t.ownerId,t.active,record);
            if(storedMode==='ignore')continue;
            // A reconnect can read the previous digit after a failed put. Keep
            // the live edit only over its exact predecessor, never another
            // tab's revision or a queued completion. Preserve object identity
            // so retry and discard still know which revision is on disk.
            const local=pendingDrafts.current[record.key];
            const keep=local&&blockedBase.current.has(local)&&deviceRevision(local)===record.revision&&
              !queueRef.current.some(q=>q.key===record.key);
            const mode=keep?sessionDraftMode(t.ownerId,t.active,local):storedMode;
            if(mode==='ignore')continue;
            if(mode==='synced'){
              // Another tab can replace the snapshot before cleanup. Its new
              // fields must be checked before we resume load guidance.
              if(!await acknowledgeWorkoutDraft(record.key,record.revision))storageReadFailed=true;
              continue;
            }
            recovered[record.key]=keep?local:record;
          }
        }catch{
          if(sequence!==refreshSequence.current)return false;
          storageReadFailed=true;
          setNotice('שחזור עריכות במכשיר אינו זמין. שמירה רגילה לשרת עדיין זמינה.');
        }
      }
      if(sequence!==refreshSequence.current)return false;
      setStorageRetry(storageReadFailed);
      // An aborted first put has no device row to visit above. A successful
      // empty read matches only a known empty base. A missing prior revision
      // may have been discarded in another tab. On read failure, keep the
      // reference for retry without presenting unverified data as recovered.
      const pending={...recovered};
      if(t.ownerId&&t.active)for(const local of Object.values(pendingDrafts.current)){
        const base=blockedBase.current.has(local)?deviceRevision(local):undefined;
        // A timed-out snapshot does not cancel a write. Keep its identity
        // for the next retry even if the transaction aborts after refresh.
        if(base===undefined&&!(storageReadFailed&&draftPuts.current.has(local)))continue;
        if(storedKeys.has(local.key)||queueRef.current.some(q=>q.key===local.key))continue;
        if(!storageReadFailed&&base!==null)continue;
        const mode=sessionDraftMode(t.ownerId,t.active,local);
        if(mode!=='restore'&&mode!=='conflict')continue;
        pending[local.key]=local;
        if(!storageReadFailed)recovered[local.key]=local;
      }
      pendingDrafts.current=pending;setCachedDrafts(recovered);setReview(null);setFinishDrafts([]);
      // A first account can arrive after suspension, before there was an
      // owner to cover. Do not mark this workout as open for offline use.
      if(suspended.current&&t.ownerId)setResumeStatus('checking');
      currentServer.current={ownerId:t.ownerId,session:t.active,access:verifiedAccess,history:t.history,
        closed:rememberClosed(currentServer.current.closed,t.history),disputed:pendingHistory};
      // A verified, still-active workout can be edited and submitted again.
      if(check&&(check.attempt.ownerId!==t.ownerId||t.active?.id===check.attempt.id))setFinishAttempt(null);
      const effectiveSplit=p.split??(p.items.some(i=>workoutDayId(i)!=='1')?{kind:'custom' as const,days:splitDays('custom',Math.max(...p.items.map(i=>Number(workoutDayId(i))))),version:0}:null);setSplit(effectiveSplit);setSelectedPlanDay(old=>effectiveSplit?.days.some(d=>d.id===old)?old:'1');setWorkoutPreference(p.workoutPreference);setPlan(p.items); setAccess(verifiedAccess); setFeed(t); setLegacy(logs); setFavorites(loadedFavorites); setAuth('ready'); return true;
    };
    try {
      return await load(true);
    } catch (error) {
      if(sequence!==refreshSequence.current)return false;
      identityChecked=error instanceof ApiError&&(error.status===401||error.status===403);
      if (error instanceof ApiError && error.status === 401) clearAccount();
      else if(error instanceof ApiError&&error.status===0&&currentServer.current.ownerId&&currentServer.current.session){setConnection(true);setNotice('אין חיבור. אפשר לתעד סטים באימון שכבר פתוח במכשיר.');}
      else {
        // A restricted account can be signed in but denied the training bootstrap.
        // Drop the previous owner's view without deleting their durable offline queue.
        if(error instanceof ApiError&&error.status===403)clearAccount();
        setAuth('error');setNotice((error as Error).message);
      }
      return false;
    } finally {
      refreshInProgress.current=false;setRefreshing(false);
      // A stale or background read must never uncover the suspended workspace.
      if(sequence===refreshSequence.current&&!suspended.current){
        setResumeStatus(previous=>previous&&!identityChecked?'retry':null);
      }
    }
  }, [clearAccount,replaceQueue,setConnection,canAutofill,setFinishAttempt]);
  useEffect(() => {let mounted=true;queueMicrotask(()=>{if(mounted)void refresh();});return()=>{mounted=false;++refreshSequence.current;};}, [refresh]);
  // Mobile browsers can resume without focus or restore a cached page without
  // remounting. A read started before suspension cannot validate the new session.
  const [resumePending,setResumePending]=useState(false);
  useEffect(()=>{
    // A background tab can mount or reset its controller without receiving
    // a visibilitychange event until the user returns.
    if(document.visibilityState==='hidden')suspended.current=true;
    let foregroundRead:number|undefined;
    const cover=()=>{
      // Commit before a browser can freeze this document or paint a restored frame.
      if(currentServer.current.ownerId||auth==='error')flushSync(()=>setResumeStatus('checking'));
    };
    const suspend=()=>{suspended.current=true;cover();};
    const resume=()=>{
      if(document.visibilityState!=='visible')return;
      const wasSuspended=suspended.current;
      suspended.current=false;
      if(lock.current){setResumePending(true);return;}
      if(!refreshInProgress.current){
        void refresh();
        foregroundRead=refreshSequence.current;
        return;
      }
      if(wasSuspended){
        // Invalidate before aborting so cancellation cannot enable offline access.
        // Only interrupt bootstrap GETs. In-flight writes must settle in order.
        ++refreshSequence.current;
        bootstrapRead.current?.abort();
        setResumePending(true);
      }
    };
    // Split-screen or a second window can change the account without hiding
    // this page. Only reuse a check started on this same foreground return.
    const blur=()=>{foregroundRead=undefined;};
    const focus=()=>{
      if(document.visibilityState!=='visible')return;
      if(refreshInProgress.current&&foregroundRead===refreshSequence.current)return;
      suspend();
      resume();
    };
    const visibility=()=>{if(document.visibilityState==='visible'){cover();resume();}else suspend();};
    // A persisted restore is a session boundary even if pagehide was missed.
    const restore=(event:PageTransitionEvent)=>{if(event.persisted){suspend();resume();}};
    const online=()=>{
      ++reconnectCount.current;
      if(refreshInProgress.current)return;
      // The queue can be visible before the local save releases its lock.
      // Remember the reconnect so replay can start as soon as the save ends.
      if(lock.current){
        if(offlineRef.current)setResumePending(true);
        return;
      }
      void refresh();
    };
    const lost=()=>{if(currentServer.current.ownerId&&currentServer.current.session)setConnection(true);};
    window.addEventListener('online',online);
    window.addEventListener('offline',lost);
    window.addEventListener('blur',blur);
    window.addEventListener('focus',focus);
    window.addEventListener('pagehide',suspend);
    window.addEventListener('pageshow',restore);
    document.addEventListener('visibilitychange',visibility);
    return()=>{
      window.removeEventListener('online',online);
      window.removeEventListener('offline',lost);
      window.removeEventListener('blur',blur);
      window.removeEventListener('focus',focus);
      window.removeEventListener('pagehide',suspend);
      window.removeEventListener('pageshow',restore);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[refresh,setConnection,auth]);
  useEffect(()=>{
    if(!resumePending||busy||refreshing)return;
    setResumePending(false);
    if(document.visibilityState==='visible')void refresh();
  },[resumePending,busy,refreshing,refresh]);
  useEffect(()=>{if(!offline&&(!queuedSets.length||syncIssue))return;const id=setInterval(()=>{if(navigator.onLine&&document.visibilityState==='visible')void refresh();},30000);return()=>clearInterval(id);},[offline,queuedSets.length,syncIssue,refresh]);
  useEffect(() => { if (!notice) return; const id = setTimeout(() => setNotice(''), 6000); return () => clearTimeout(id); }, [notice]);
  const draftChanged=()=>{setNotice('בחלון אחר יש עריכה לסט הזה. השינוי כאן לא נשמר. רעננו ובדקו את הסט לפני המשך.');return null;};
  const otherTabBusy=(reason?:'timeout')=>{setNotice(reason==='timeout'?unconfirmedWorkout().message:'חלון אחר מעדכן את האימון. השינוי לא נשמר. בדקו את האימון ונסו שוב.');return null;};
  async function mutate<T>(work: () => Promise<T>,onError?:(error:Error)=>void,deviceSet=false,sessionId?:string): Promise<T|null> {
    // Ignore callbacks captured by a previous account, even after refresh completes.
    if (!feed.ownerId||feed.ownerId!==currentServer.current.ownerId) return null;
    if (lock.current||refreshing||refreshInProgress.current) return null;
    if(!deviceSet&&offlineRef.current){setNotice('פעולה זו דורשת חיבור לשרת. אפשר לשמור סטים במכשיר בלבד.');return null;}
    if (auth !== 'ready') { setNotice(auth === 'loading' ? 'הנתונים עדיין נטענים.' : 'יש להתחבר ולטעון את התוכנית כדי לשמור שינויים.'); return null; }
    ++refreshSequence.current;setRefreshing(false);
    const beforeWrite=reconnectCount.current;
    lock.current = true; setBusy(true);
    try { return sessionId?await withWorkoutWriteLock<T|null>(sessionId,work,otherTabBusy):await work(); }
    catch (error) {
      if (error instanceof WorkspaceRestricted) { clearAccount(); setAuth('error'); }
      else if (error instanceof ApiError) {
        if(error.status===401)clearAccount();
        else if(error.session&&sessionId&&error.status===409){
          const prior=currentServer.current.session;
          if(prior?.id===sessionId&&currentWorkoutConflict(error.session,prior))syncSession(error.session);
          else error=unconfirmedWorkout();
        }
      }
      setNotice((error as Error).message);onError?.(error as Error); return null;
    } finally {
      lock.current = false; setBusy(false);
      // A network switch can deliver online before the old PATCH rejects,
      // without an offline event. Reconcile from a fresh owner-checked read
      // after the lock releases. Never resend the original request here.
      if(beforeWrite!==reconnectCount.current&&offlineRef.current&&navigator.onLine)setResumePending(true);
    }
  }
  function write<T>(url:string,method:'POST'|'PUT'|'PATCH'|'DELETE',body:unknown){
    return request<T>(url,method,body,feed.ownerId,url==='/api/training'?currentServer.current.session:null);
  }
  const saveWorkoutPreference=async(mode:WorkoutChoiceMode)=>mutate(async()=>{
    const result=await write<{workoutPreference:WorkoutPreference}>('/api/program','PATCH',{mode,version:workoutPreference.version});
    setWorkoutPreference(result.workoutPreference);setNotice('העדפת האימון נשמרה.');return true;
  });
  const savePlan = async (item: (Omit<PlanItem,'side'|'targetRpes'>&{side?:PlanItem['side']|null;targetRpes?:PlanItem['targetRpes']|null})|Pick<PlanItem,'exerciseId'>) => mutate(async () => {
    const payload={...item};if('customExercise' in payload)delete payload.customExercise;
    const saved = await write<{item:PlanItem}>('/api/program','POST',payload);
    setPlan(old => old.some(x => planItemKey(x)===planItemKey(saved.item)) ? old.map(x => planItemKey(x)===planItemKey(saved.item) ? saved.item : x) : [...old,saved.item]);
    setNotice('פרטי התרגיל נשמרו.'); return saved.item;
  });
  const add = async (id: string) => {
    await savePlan({...customId(id)?{exerciseId:id}:defaultPrescription(id),dayId:selectedPlanDay,occurrenceId:crypto.randomUUID()});
  };
  const remove = async (exerciseId: string,dayId='1',occurrenceId?:string) => mutate(async () => { await write('/api/program','DELETE',{exerciseId,dayId,occurrenceId}); setPlan(old=>old.filter(x=>occurrenceId?x.occurrenceId!==occurrenceId:x.exerciseId!==exerciseId||workoutDayId(x)!==dayId)); setNotice('התרגיל הוסר מהתוכנית.'); return true; });
  const useTemplate = async (templateId: string) => mutate(async () => { const saved = await write<{items:PlanItem[];access:TrainingAccess}>('/api/program','POST',{templateId,dayId:selectedPlanDay}); setPlan(saved.items); setNotice('התרגילים נוספו. ההתאמות הקיימות נשמרו.'); return true; });
  const toggleFavorite = async (exerciseId: string) => mutate(async () => {
    const favorite = !favorites.includes(exerciseId);
    const saved = await write<{favorites:string[]}>('/api/favorites','PUT',{exerciseId,favorite});
    setFavorites(saved.favorites); setNotice(favorite ? 'התרגיל נשמר במועדפים.' : 'התרגיל הוסר מהמועדפים.');
    return true;
  });
  const start = async (requestId: string, before: number, dayId?:string) => {
    setStartError('');
    return mutate(async () => {
      const {session}=await write<{session:TrainingSession}>('/api/training','POST',{requestId,before,dayId});
      // A retry or another device can return an existing session. Only
      // dismiss the dialog if that snapshot confirms the current selection.
      if(!hasWorkoutRows(session)||session.before!==before||session.completedSets!==completion(session.items))throw unconfirmedWorkout();
      // Check the latest confirmed state, even for a retry captured before
      // a refresh. Only the original request can return a closed workout.
      const {session:active,closed,history,disputed}=currentServer.current;
      const revision=closed?.get(session.id);
      if(session.status==='active'){
        if(revision!==undefined||(active&&(active.id!==session.id||session.version<active.version)))throw unconfirmedWorkout();
      }else{
        const prior=active?.id===session.id?active:undefined;
        const finished=history?.find(row=>row.id===session.id)??disputed?.get(session.id);
        const valid=session.status==='cancelled'?!finished&&confirmedCancellation(session,prior):
          session.status==='completed'&&confirmedStartFinish(session,prior??finished);
        if(!valid||session.id!==requestId||(revision!==undefined&&session.version<revision))throw unconfirmedWorkout();
      }
      if(dayId!==undefined&&session.items.some(item=>workoutDayId(item)!==dayId)){
        throw new ApiError('כבר נפתח יום אימון אחר. היום שבחרתם לא נפתח. רעננו ובדקו את האימון הקיים.',409);
      }
      syncSession(session);
      return session;
    },error=>setStartError(error.message));
  };
  const draftContext=(item:SessionExercise,index:number):SetDraftContext|null=>feed.ownerId&&feed.active?{ownerId:feed.ownerId,sessionId:feed.active.id,exerciseId:item.exerciseId,occurrenceId:planItemKey(item),setIndex:index}:null;
  const currentSetSnapshot=(item:SessionExercise,index:number)=>{
    const ctx=draftContext(item,index),current=currentServer.current;
    if(!ctx||ctx.ownerId!==current.ownerId||ctx.sessionId!==current.session?.id)return null;
    const selected=current.session.items.find(i=>planItemKey(i)===ctx.occurrenceId&&i.exerciseId===ctx.exerciseId),result=selected?.results[index];
    return selected&&result?{...result,targetRpe:targetRpeForSet(selected,index)}:null;
  };
  const isDraftUnstored=(record:CachedSetDraft)=>blockedBase.current.has(pendingDrafts.current[record.key]);
  const recoverSetDraft=(item:SessionExercise,index:number)=>{const ctx=draftContext(item,index);return ctx&&!queueRef.current.some(q=>q.key===cachedSetKey(ctx))?cachedDrafts[cachedSetKey(ctx)]:undefined;};
  const writeDraft=(record:CachedSetDraft,previous:CachedSetDraft|undefined,synced:boolean)=>{
    const baseRevision=()=>previous?deviceRevision(previous):null;
    // Keep this row's transactions in input order. If a write aborts, every
    // pending correction must compare against the last committed revision.
    // Only order the puts. Cleanup checks its own revision and can finish
    // after a newer manual choice has already been stored.
    const prior=previous&&draftPuts.current.get(previous);
    let resolvePut!:()=>void;
    const put=new Promise<void>(resolve=>{resolvePut=resolve;});
    draftPuts.current.set(record,put);
    const release=()=>{
      if(draftPuts.current.get(record)===put)draftPuts.current.delete(record);
      resolvePut();
    };
    let committed=false;
    const saving=withDraftLock<boolean|null>(record.sessionId,'shared',async()=>{
      if(prior)await prior;
      const stored=await rememberWorkoutDraft(record,baseRevision());
      if(!stored){draftChanged();return false;}
      committed=true;
      blockedBase.current.delete(record);
      release();
      // Retire only the revision that reverted to the saved fields.
      return synced?forgetDraft(record):true;
    },otherTabBusy).catch(error=>{
      // A failure after the put (including cleanup) cannot undo that put.
      if(committed)throw error;
      setNotice('העריכה נשארה במסך אך לא נשמרה במכשיר. שמרו לשרת לפני יציאה.');
      return null;
    }).then(async result=>{
      // A busy or aborted lock can settle before the preceding keystroke.
      // Keep this edit only over the revision that actually reached storage.
      if(result===null){
        if(prior)await prior;
        blockedBase.current.set(record,previous?deviceBase(previous):null);
      }
      return result;
    });
    // A denied lock or an aborted put must also unblock the next edit.
    void saving.then(release,release);
    draftWrites.current.set(record,saving);
    return saving;
  };
  const rememberSetDraft=async(item:SessionExercise,index:number,fields:SetResult&{targetRpe:number|null},base:SetResult&{targetRpe:number|null},conflicted=false,incompleteEffort?:IncompleteEffort,review?:SetDraftReview)=>{
    const ctx=draftContext(item,index);if(!ctx||ctx.ownerId!==currentServer.current.ownerId||ctx.sessionId!==currentServer.current.session?.id||auth!=='ready'||queueRef.current.some(q=>q.key===cachedSetKey(ctx)))return false;
    const previous=pendingDrafts.current[cachedSetKey(ctx)];
    const snapshot={...ctx,sessionVersion:feed.active?.version};
    const record=makeWorkoutDraft(snapshot,base,fields,previous,conflicted,incompleteEffort,review);
    const mode=draftRecovery(record,snapshot,base);
    if(mode==='ignore')return false;
    pendingDrafts.current[record.key]=record;
    try {
      return await writeDraft(record,previous,mode==='synced')??false;
    }catch{setNotice('העריכה נשארה במסך אך לא נשמרה במכשיר. שמרו לשרת לפני יציאה.');return false;}
  };
  const forgetDraft=async(record:CachedSetDraft)=>{
    const base=deviceBase(record);
    const exact=await acknowledgeWorkoutDraft(record.key,base?.revision??record.revision);
    // Only our own confirmed cleanup establishes an empty base. Never
    // infer this from a missing row during refresh or a failed comparison.
    if(exact&&base)clearedDrafts.current.add(base);
    if(exact&&pendingDrafts.current[record.key]?.revision===record.revision){
      delete pendingDrafts.current[record.key];
      setCachedDrafts(old=>{if(!old[record.key])return old;const next={...old};delete next[record.key];return next;});
      return true;
    }
    return false;
  };
  const discardSetDraft=async(item:SessionExercise,index:number)=>{
    const ctx=draftContext(item,index),record=ctx?pendingDrafts.current[cachedSetKey(ctx)]:null;
    if(!record)return true;
    try {
      // Blur can start an IndexedDB write just before the discard click.
      // An empty store cannot confirm deletion until that write settles.
      const result=await draftWrites.current.get(record);
      if(result===false)return false;
      const remove=async()=>pendingDrafts.current[record.key]?.revision===record.revision&&await forgetDraft(record);
      const discarded=result===null?await withDraftLock<boolean|null>(record.sessionId,'shared',remove,otherTabBusy):await remove();
      if(discarded===null)return false;
      if(!discarded)setNotice('העריכה שבמכשיר השתנתה בזמן הפעולה. רעננו ובדקו לפני מחיקה.');
      return discarded;
    }catch{setNotice('לא ניתן למחוק כרגע את העריכה שבמכשיר. נסו שוב.');return false;}
  };
  const patch = async (action: Record<string, unknown>, onStarted?: () => void, beforeDraftDisplay?: () => void|Promise<void>,discard?:readonly DraftRevision[]) => {
   const closing=action.action==='finish'||action.action==='cancel';
   // Replacing a movement or removing a set can orphan a draft. An explicit
   // load adjustment can also invalidate the manual weight in the next row.
   const changesSet=action.action==='swap'||action.action==='removeSet'||action.action==='nextLoad';
   const commit=async()=>{
    const session=currentServer.current.session;
    if (!feed.active||!session||!feed.ownerId||currentServer.current.ownerId!==feed.ownerId||session.id!==feed.active.id) return null;
    if(!closing&&workoutPaused(session,currentServer.current.access)){setNotice(inactiveProgram);return null;}
    if(session.version!==feed.active.version){setNotice('גרסת האימון השתנתה. בדקו את הערכים המעודכנים לפני השמירה.');return null;}
    const explicitSet=action.action==='set'&&!onStarted;
    if(!explicitSet&&(offlineRef.current||queueRef.current.some(q=>q.sessionId===session.id))){setNotice('יש סטים הממתינים לסנכרון. סנכרנו לפני שינוי או סיום האימון.');return null;}
    // Every exercise write advances the workout revision. Even a reorder,
    // warm-up or cardio update can invalidate another tab's queued RPE
    // correction for the next load. Set writes check the queue separately.
    const affected=!closing&&action.action!=='set'?resolveSessionExercise(session.items,action):null;
    const reviewChange=(reason:ExerciseReviewReason)=>{
      if(affected)setReview({sessionId:session.id,occurrenceId:planItemKey(affected),reason});
      return null;
    };
    const checkedDrafts:CachedSetDraft[]=[];
    if(closing||affected){
      // Another tab can write after this tab opened the workout. Re-read
      // while holding the same workout lock used by offline set saves.
      try{
        const owner=feed.ownerId;
        const hasQueuedSets=(records:QueuedSet[])=>{
          replaceQueue(records);
          if(!records.some(q=>q.sessionId===session.id))return false;
          setNotice('יש סטים הממתינים לסנכרון. סנכרנו לפני שינוי או סיום האימון.');
          return true;
        };
        if(hasQueuedSets(await queuedWorkoutSets(owner,'if-supported')))return reviewChange('queued');
        // A failed or still-pending write can leave the only copy in this
        // tab. Include live edits alongside the device snapshot, without
        // reviving a previously restored draft deleted by another tab.
        const checkDrafts=closing||changesSet;
        const stored=checkDrafts?await loadWorkoutDrafts(owner,session.id,'if-supported'):[];
        // A tab denied lock access can queue a set while drafts load.
        if(checkDrafts&&hasQueuedSets(await queuedWorkoutSets(owner,'if-supported')))return reviewChange('queued');
        const revisions=new Map(stored.map(d=>[d.key,d.revision]));
        const live=Object.values(pendingDrafts.current).filter(d=>draftWrites.current.has(d)&&
          revisions.get(d.key)!==d.revision);
        const edits=[...stored,...live];
        if(changesSet&&affected){
          if(action.action==='nextLoad'){
            if(hasPendingPain(owner,session,edits,pendingDrafts.current))return reviewChange('pain');
            if(hasPendingTrend(owner,session,affected.exerciseId,planItemKey(affected),Number(action.setIndex),edits,pendingDrafts.current))return reviewChange('trend');
            if(pendingDestination(owner,session,affected.exerciseId,planItemKey(affected),Number(action.setIndex)+1,edits,pendingDrafts.current))return reviewChange('destination');
          }
          const atRisk=edits.some(draft=>{
            if(draft.occurrenceId!==planItemKey(affected))return false;
            if(action.action==='removeSet'&&draft.setIndex!==affected.results.length-1)return false;
            if(action.action==='nextLoad'&&draft.setIndex!==action.setIndex&&draft.setIndex!==Number(action.setIndex)+1)return false;
            const mode=sessionDraftMode(owner,session,draft);
            return mode==='restore'||mode==='conflict';
          });
          if(atRisk)return reviewChange('draft');
        }
        if(closing){
          const pending:DraftRevision[]=[];
          for(const draft of edits){
            const mode=sessionDraftMode(owner,session,draft);
            if(mode==='ignore')continue;
            // Only acknowledge revisions actually observed in storage.
            if(revisions.get(draft.key)===draft.revision)checkedDrafts.push(draft);
            if(mode!=='synced')pending.push({key:draft.key,revision:draft.revision});
          }
          // A confirmation applies only to the exact revisions shown earlier.
          if(pending.some(d=>!discard?.some(r=>r.key===d.key&&r.revision===d.revision))){
            setFinishDrafts(pending);
            return null;
          }
          setFinishDrafts([]);
        }
        // An unrelated exercise edit does not resolve pending fields in another tab.
        setReview(previous=>(previous?.reason==='pain'||previous?.reason==='destination')&&previous.sessionId===session.id&&action.action!=='nextLoad'?previous:null);
      }catch{
        setFinishDrafts([]);setSyncIssue(true);setStorageRetry(true);
        setNotice('לא ניתן לקרוא את תור הסנכרון במכשיר. בדקו את החיבור או שטח האחסון.');
        return reviewChange('unavailable');
      }
    }
    const item=action.action==='set'?session.items.find(i=>i.exerciseId===action.exerciseId&&i.occurrenceId===action.occurrenceId):null;
    const ctx=item?draftContext(item,Number(action.setIndex)):null;
    const cached=ctx?pendingDrafts.current[cachedSetKey(ctx)]:null;
    let deviceDrafts:CachedSetDraft[]|undefined;
    let pendingSets:QueuedSet[]=[];
    if(ctx){
      // A blur may still be writing this tab's revision. Check again before
      // either enqueueing a completion or sending an autosave to the server.
      try{
        if(cached){
          const result=await draftWrites.current.get(cached);
          if(result===false)return draftChanged();
          // A retry must replace our older draft before enqueueing. Otherwise
          // reconnect could restore the old weight over the new completion.
          if(result===null&&deviceRevision(cached)!==null){
            if(pendingDrafts.current[cached.key]!==cached)return draftChanged();
            try{if(!await writeDraft(cached,cached,false))return null;}
            catch{setNotice('לא ניתן לשמור במכשיר. הסט נשאר במסך; אל תסגרו את האפליקציה.');return null;}
          }
        }
        const key=cachedSetKey(ctx);
        deviceDrafts=await loadWorkoutDrafts(ctx.ownerId,ctx.sessionId,'if-supported');
        const stored=deviceDrafts.find(d=>d.key===key);
        if(stored&&stored.revision!==cached?.revision&&sessionDraftMode(ctx.ownerId,session,stored)!=='synced')return draftChanged();
      }catch{
        // Keep ordinary server saves available, but flag unverified drafts.
        setStorageRetry(true);
      }
    }
    // Both autosave and the online fallback bypass the queue's unique key.
    // A failed write transaction doesn't tell us whether another tab saved this set.
    const canSaveDirectly=async(ownerId:string,key:string)=>{
      try{
        const records=await queuedWorkoutSets(ownerId,'if-supported');
        pendingSets=records;
        if(records.some(q=>q.key===key)){
          replaceQueue(records);
          setNotice('הסט כבר נשמר במכשיר בחלון אחר. סנכרנו לפני עריכה.');
          return false;
        }
        // Even a different set advances the workout revision. Let a pending
        // next-load calculation use its original revision before a direct save.
        if(records.some(q=>q.sessionId===session.id&&q.nextLoad?.version===session.version&&
          matchQueuedSet(q,ownerId,session)==='pending')){
          replaceQueue(records);
          setNotice('יש סטים הממתינים לסנכרון. סנכרנו לפני שינוי או סיום האימון.');
          return false;
        }
        return true;
      }catch{
        // Mark this attempt failed so the debounce cannot retry indefinitely.
        onStarted?.();
        setSyncIssue(true);setStorageRetry(true);
        setNotice('לא ניתן לקרוא את תור הסנכרון במכשיר. בדקו את החיבור או שטח האחסון.');
        return false;
      }
    };
    let queued:QueuedSet|undefined;
    if(explicitSet){
      const owner=feed.ownerId;
      let prior=queueRef.current;
      let record=prepareQueuedSet(owner,session,action,prior);
      record.draftRevision=cached?.revision??null;
      if(prior.some(q=>q.key===record.key)){setNotice('הסט כבר ממתין לסנכרון. לא נשלחה פעולה כפולה.');return null;}
      try{
        if(!await queueWorkoutSet(record,entries=>{
          // Another tab can append or retire a set before this transaction.
          // Rebuild from the durable prefix so a lost reply can be verified.
          if(entries.length!==prior.length||entries.some((q,i)=>q.key!==prior[i].key||q.revision!==prior[i].revision)){
            record={...prepareQueuedSet(owner,session,action,entries),revision:record.revision,draftRevision:record.draftRevision};
            prior=entries;
          }
          return record;
        })){
          try{replaceQueue(await queuedWorkoutSets(feed.ownerId));}
          catch{setSyncIssue(true);setStorageRetry(true);}
          setNotice('הסט כבר נשמר במכשיר בחלון אחר. סנכרנו לפני עריכה.');
          return null;
        }
        queued=record;replaceQueue([...prior,record]);
      }catch{
        if(offlineRef.current||queueRef.current.some(q=>q.sessionId===session.id)){setNotice('לא ניתן לשמור במכשיר. הסט נשאר במסך; אל תסגרו את האפליקציה.');return null;}
        if(!ctx)return null;
      }
    }
    const attempt:FinishAttempt|null=action.action==='finish'&&isScore(action.after)
      ?{ownerId:feed.ownerId,id:session.id,version:session.version,after:action.after,feedback:finishFeedback(action.feedback)}:null;
    try{
      const payload:Record<string,unknown>={id:session.id,version:session.version,...action};
      const mustReplay=()=>offlineRef.current||queueRef.current.some(q=>q.sessionId===session.id&&q.key!==queued?.key);
      if(ctx&&item&&action.done===true&&action.autoNextLoad===true&&item.results[ctx.setIndex+1]){
        const source=action.trendSource===undefined?undefined:trendSourceForCorrection(item,ctx.setIndex);
        payload.autoNextLoad=(!queued||!mustReplay())&&source===action.trendSource&&
          await canAutofill(ctx.ownerId,session,ctx.exerciseId,ctx.occurrenceId,ctx.setIndex,source);
      }
      // Autosave and the online fallback have no queue entry of their own.
      // Check for a competing write after all asynchronous draft work.
      if(ctx&&!queued){
        if(!await canSaveDirectly(ctx.ownerId,cachedSetKey(ctx)))return null;
        if(explicitSet)setNotice('שמירה מקומית אינה זמינה. מנסים לשמור ישירות לשרת.');
        if(payload.autoNextLoad===true){
          const reason=queuedLoadReview(ctx,pendingSets,typeof payload.trendSource==='number'?payload.trendSource:undefined);
          if(reason){
            setReview({sessionId:session.id,occurrenceId:ctx.occurrenceId,reason});
            payload.autoNextLoad=false;
          }
        }
      }
      onStarted?.();
      // Reps and target edits can recalculate this row before it is performed.
      // Persist the edit, but keep the acknowledged weight if its inputs are in doubt.
      const saved=ctx&&item?.results[ctx.setIndex];
      if(ctx&&saved&&onStarted&&ctx.setIndex>0&&!saved.done&&action.done===false&&action.actualRpe==null&&
         action.weightSource==='automatic'&&(action.weight!==saved.weight||saved.weightSource!=='automatic')){
        const reason=deviceDrafts?pendingLoadReview(ctx.ownerId,session,ctx.exerciseId,ctx.occurrenceId,
          ctx.setIndex-1,ctx.setIndex,deviceDrafts,pendingDrafts.current,queuedLoadReview(ctx,pendingSets,ctx.setIndex-1)):'loadStorage';
        if(reason){
          setReview({sessionId:session.id,occurrenceId:ctx.occurrenceId,reason});
          payload.weight=saved.weight;
          payload.weightSource=saved.weightSource;
        }
      }
      // A tab without Web Locks can discard or replace this correction, or
      // queue a manual next set while canAutofill checks device drafts. Take
      // the queue snapshot after that await, immediately before sending.
      if(queued){
        const record=queued;
        let queueReadable=true;
        try{replaceQueue(await queuedWorkoutSets(feed.ownerId));}catch{
          queueReadable=false;
          setStorageRetry(true);
        }
        if(!queueRef.current.some(q=>q.key===record.key&&q.revision===record.revision)){
          setNotice('התור השתנה בחלון אחר. סנכרנו לפני עריכה.');return null;
        }
        if(!queueReadable||mustReplay()){
          setNotice('הסט נשמר במכשיר וממתין לסנכרון.');return localWorkoutView(session,feed.ownerId,queueRef.current);
        }
      }
      // A direct save must confirm the same fields as a queued replay. For
      // autosave compare against the payload after the manual load guard.
      const expected=action.action==='set'?queued??prepareQueuedSet(feed.ownerId,session,payload):null;
      const result=await write<{session:TrainingSession}>('/api/training','PATCH',payload).catch(error=>{
        // A concurrent finish can also arrive as a version conflict.
        if(attempt&&error instanceof ApiError&&error.status===409&&error.session?.status==='completed'){
          return {session:error.session};
        }
        throw error;
      });
      const receipt=result.session;
      if((action.action==='moveExercise'||action.action==='addSet'||action.action==='removeSet')&&
         !confirmsWorkoutStructure(session,receipt,payload))throw unconfirmedWorkout();
      if(action.action==='swap'&&(!affected||!confirmsExerciseSwap(session,receipt,affected,payload))){
        throw unconfirmedWorkout();
      }
      if(action.action==='cardio'&&(!affected||!confirmsCardioAction(session,receipt,affected,payload))){
        throw unconfirmedWorkout();
      }
      // Switching RPE/RIR changes only the display scale of one occurrence.
      // Preserve canonical RPE values and any manual load for the next set.
      if(action.action==='effortScale'){
        const scale=action.effortScale;
        if(!affected||(scale!=='rpe'&&scale!=='rir')||receipt?.status!=='active'||receipt.version!==session.version+1){
          throw unconfirmedWorkout();
        }
        const items:SessionExercise[]=session.items.map(row=>row===affected?{...row,effortScale:scale}:row);
        if(!sameWorkoutSets({...session,items},receipt))throw unconfirmedWorkout();
      }
      // A warm-up write can only change its own report. Keep the confirmed
      // effort, manual loads and pain hold until the server agrees.
      if(action.action==='warmupSet'&&(receipt?.status!=='active'||receipt.version!==session.version+1||
         !sameWorkoutSets({...session,items:updateWarmupSet(session.items,payload)},receipt))){
        throw unconfirmedWorkout();
      }
      if(action.action==='nextLoad'&&(!affected||!confirmsNextLoad(session,receipt,affected,Number(action.setIndex),action.step))){
        throw unconfirmedWorkout();
      }
      if(expected||closing){
        const valid=expected?hasWorkoutRows(receipt,session)&&receipt.status==='active'&&receipt.version>session.version:
          action.action==='cancel'?confirmedCancellation(receipt,session):completeFinish(receipt,session);
        if(!valid||
           (expected&&(receipt.version!==session.version+1||
             matchQueuedSet(expected,feed.ownerId,receipt)!=='acknowledged'||!preservesSetReports(session,receipt,expected,payload)))){
          throw unconfirmedWorkout();
        }
      }
      if(attempt){
        if(finishStatus(attempt,result.session)!=='confirmed'){
          setFinishAttempt({attempt,prior:session});
          syncSession(result.session);
          return null;
        }
      }
      if(closing)setFinishAttempt(null);
      if(onStarted&&beforeDraftDisplay)await beforeDraftDisplay();
      syncSession(result.session);
      try {
        if(queued){
          const submitted=queued;
          if(await acknowledgeQueuedSet(submitted)){
            replaceQueue(queueRef.current.filter(q=>q.key!==submitted.key||q.revision!==submitted.revision));
          }else{
            // The server accepted our set, but a second tab replaced its device
            // revision. Show the current edit without resending either write.
            try{
              const records=await queuedWorkoutSets(submitted.ownerId);
              replaceQueue(records);
              const replacement=records.find(q=>q.key===submitted.key);
              if(replacement&&matchQueuedSet(replacement,submitted.ownerId,receipt)==='conflict')setSyncIssue(true);
            }catch(error){
              setStorageRetry(true);
              setSyncIssue(true);
              throw error;
            }
          }
        }
        if(cached&&!cached.incompleteEffort&&item&&ctx){
          // Compare the submitted edit with the same completed row the form
          // recovered against. forgetDraft still checks the exact revision.
          const saved={...item.results[ctx.setIndex],targetRpe:targetRpeForSet(item,ctx.setIndex)};
          if(sameDraftFields(recoveredSetFields(cached,saved),action as Partial<SetResult>&{targetRpe?:number|null}))await forgetDraft(cached);
        }
        // Without Web Locks a second tab may have created or replaced a draft.
        if(closing)for(const draft of checkedDrafts){
          await acknowledgeWorkoutDraft(draft.key,draft.revision);
        }
      }catch{setNotice('האימון נשמר בשרת. ניקוי העריכה במכשיר ייבדק בטעינה הבאה.');}
      if(action.action==='finish')setNotice('האימון נשמר בהיסטוריה. כל הכבוד על ההתמדה!');
      else if(action.action==='cancel')setNotice('האימון בוטל. אפשר להתחיל אימון חדש.');
      return result.session;
    }catch(error){
      if(attempt&&error instanceof ApiError&&(error.status===0||error.status>=500)){
        // Keep only in memory. An owner-verified refresh can resolve a lost
        // response from history without sending a second finish request.
        setFinishAttempt({attempt,prior:session});
      }
      if(error instanceof ApiError&&error.status===0){
        setConnection(true);
        if(queued){setNotice('הסט נשמר במכשיר וממתין לסנכרון.');return localWorkoutView(session,feed.ownerId,queueRef.current);}
      }
      const current=currentServer.current;
      if(!closing&&error instanceof ApiError&&error.accessChanged&&current.access&&
         current.ownerId===feed.ownerId&&current.session?.id===session.id){
        current.access={...current.access,deniedWorkoutId:session.id};
        setAccess(current.access);
      }
      if(queued)setSyncIssue(true);
      throw error;
    }
   };
   const id=feed.active?.id;
   const work=(closing||changesSet)&&id?()=>withDraftLock(id,'exclusive',commit,otherTabBusy):commit;
   return mutate(work,undefined,action.action==='set'&&!onStarted,id);
  };
  const discardQueuedSet=async(q:QueuedSet)=>{
    if(lock.current||refreshInProgress.current||offlineRef.current||auth!=='ready'||q.ownerId!==currentServer.current.ownerId)return false;
    lock.current=true;setBusy(true);
    try{return await withWorkoutWriteLock(q.sessionId,async()=>{
      const changed=()=>{setNotice('העריכה שבמכשיר השתנתה בזמן הפעולה. רעננו ובדקו לפני מחיקה.');return false;};
      // These stores cannot share a transaction. Keep the queue entry until
      // the matching draft is gone so a failed discard cannot arm autosave.
      const current=(await queuedWorkoutSets(q.ownerId)).find(entry=>entry.key===q.key);
      if(!current||current.revision!==q.revision)return changed();
      const cached=pendingDrafts.current[q.key];
      // Paused access still permits local discard after a failed draft read.
      // An empty cache does not prove that the linked device draft is gone.
      // Only a matching revision can identify it outside the loaded view.
      const draft=cached??(current.draftRevision
        ?(await loadWorkoutDrafts(current.ownerId,current.sessionId)).find(d=>d.key===current.key)
        :undefined);
      if(draft&&!draft.incompleteEffort&&sameDraftFields(draft.fields,current.desired)&&
         (current.draftRevision===undefined||current.draftRevision===draft.revision)){
        const removed=cached?await forgetDraft(cached):await acknowledgeWorkoutDraft(draft.key,draft.revision);
        if(!removed)return changed();
      }
      if(!await acknowledgeQueuedSet(q))return changed();
      replaceQueue(queueRef.current.filter(x=>x.key!==q.key||x.revision!==q.revision));
      if(!queueRef.current.length)setSyncIssue(false);
      return true;
    },reason=>{otherTabBusy(reason);return false;});}catch{setNotice('לא ניתן למחוק כרגע את העריכה שבמכשיר. נסו שוב.');return false;}finally{lock.current=false;setBusy(false);}
  };
  // A retry can carry the version from before a lost reply. Compare its
  // result with the latest verified history, even for an older callback.
  function consistentHistoryReply(saved:TrainingSession){
    const {closed,history,disputed}=currentServer.current;
    if(saved.version<(closed?.get(saved.id)??0))return false;
    const latest=history?.find(row=>row.id===saved.id)??disputed?.get(saved.id);
    if(!latest||saved.version>latest.version)return true;
    return saved.version===latest.version&&sameWorkoutSummary(latest,saved)&&
      sameFollowup(latest,saved)&&hasWorkoutRows(latest)&&sameWorkoutSets(latest,saved);
  }
  const correctCompletedSet=async(payload:CompletedSetCorrection,onError?:(error:Error)=>void)=>mutate(async()=>{
    const prior=feed.history.find(row=>row.id===payload.sessionId);
    let saved:TrainingSession;
    try {
      saved=await write<TrainingSession>('/api/training/corrections','PATCH',payload);
    } catch(error) {
      // Keep unverified workout data out of the correction error callback.
      if(error instanceof ApiError&&error.session)throw new ApiError(error.message,error.status);
      throw error;
    }
    if(!prior||!confirmsHistoryCorrection(prior,saved,payload)||!consistentHistoryReply(saved)){
      throw new ApiError('לא ניתן לאשר את התיקון. טענו מחדש את האימון ובדקו את הסט.',409);
    }
    syncSession(saved);return saved;
  },onError);
  const followup=async(session:TrainingSession,pain:number)=>mutate(async()=>{
    let saved:TrainingSession;
    try {
      const result=await write<{session:TrainingSession}>('/api/training','PATCH',{action:'followup',id:session.id,version:session.version,pain});
      saved=result.session;
    } catch(error) {
      // A retry after a lost reply hits the version guard. Only the current
      // report on this exact workout and day can confirm the requested score.
      if(!(error instanceof ApiError)||error.status!==409||!error.session)throw error;
      saved=error.session;
    }
    const message='הדיווח לא אושר. בדקו את הערך השמור בהיסטוריית האימון.';
    // A check-in replaces the entire history entry, even on a conflicting
    // score. Only a later revision can also contain a separate set correction.
    if(!session.finishedAt||!completeFinish(saved,session)||!sameWorkoutSummary(session,saved)||
       !consistentHistoryReply(saved)||
       (saved.followup&&(saved.followup.day!==followupDay(session.finishedAt)||!isScore(saved.followup.pain)))){
      throw new ApiError(message,409);
    }
    syncSession(saved);
    if(!saved.followup||saved.followup.pain!==pain)throw new ApiError(message,409);
    setNotice('הדיווח ליום שאחרי נשמר באימון.');
    return saved;
  });
 const saveSplit=async(value:ProgramSplit)=>{let failure:Error|undefined;const saved=await mutate(async()=>{const result=await write<{split:ProgramSplit}>('/api/program','POST',{...value,action:'split'});setSplit(result.split);setSelectedPlanDay('1');setNotice('חלוקת האימונים נשמרה. כעת בחרו תרגילים לכל אימון.');return true;},error=>{failure=error;});if(failure)throw failure;return saved;};
  return {workoutAccessPaused:workoutPaused(feed.active,access),finishReview,dismissFinishReview,checkingFinish,exerciseReview,finishDrafts,resumeStatus,offline,queuedSets:queuedSets.filter(q=>q.ownerId===feed.ownerId),syncIssue,storageRetry,discardQueuedSet,split,saveSplit,selectedPlanDay,setSelectedPlanDay,workoutPreference,saveWorkoutPreference,access,plan,legacy,favorites,feed,auth,notice,startError,busy:busy||refreshing,notify,refresh,savePlan,add,remove,useTemplate,toggleFavorite,start,patch,followup,correctCompletedSet,recoverSetDraft,isDraftUnstored,rememberSetDraft,discardSetDraft,currentSetSnapshot};
}
export type TrainingController = ReturnType<typeof useTraining>;
