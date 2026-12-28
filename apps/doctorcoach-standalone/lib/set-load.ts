import {openingHistory} from './session-opening-load.ts';
import {hasTotalLoad,toKg} from './load-units.ts';
import {trendSourceForCorrection,exerciseOccurrenceKey,sameWorkoutSlot,sameEffortAndRest,targetRpeForSet,nextLoad} from './training.ts';
import type {SessionExercise,SetResult,TrainingSession} from './training.ts';
import {duringPain} from './workout-context.ts';
import {highReps,validWeight,supportedEffort,highRepRelative,highRepDecline,samePerformedLoad} from './high-rep-load.ts';
import {draftRecovery,recoveredSetFields,sameDraftFields,setDraftFields,type CachedSetDraft,type SetDraftContext} from './workout-drafts.ts';
import {workoutSection} from './workout-sections.ts';
export const loadSteps=[0.25,0.5,1,1.25,2.5,5];
// A local hold is separate from the recorded scores and never changes the session.
type LoadContext=Pick<TrainingSession,'before'|'after'>&Partial<Pick<TrainingSession,'items'>>&{hasDraftPain?:boolean;hasEarlierDraft?:boolean;storageRetry?:boolean};
// The preview and its confirmation must see the same workout-wide pain reports,
// including queued corrections projected into the current session.
export function hasReportedPain(session:LoadContext,item:SessionExercise){
 return !!session.hasDraftPain||(session.before??0)>0||(session.after??0)>0||(duringPain(session.items??[item])??0)>0;
}
// A draft replaces a row for calculation only. Either version's positive
// pain score must hold suggestions until the clearance has been saved.
function previewSession(session:LoadContext,item:SessionExercise,index:number,preview:SessionExercise){
 const items=(session.items??[item]).map(i=>exerciseOccurrenceKey(i)===exerciseOccurrenceKey(item)?preview:i);
 return {...session,items,hasDraftPain:session.hasDraftPain||(item.results[index]?.painDuring??0)>0};
}
function withPendingDraft(item:SessionExercise,index:number,session:LoadContext,draft:SetResult&{targetRpe:number|null}){
 const adjusted={...item,targetRpes:Array.from({length:item.results.length},(_,n)=>n===index?draft.targetRpe:targetRpeForSet(item,n)),results:item.results.map((r,n)=>n===index?draft:r)};
 return {adjusted,session:previewSession(session,item,index,adjusted)};
}
/** Recalculate the unperformed set from its saved predecessor, never from its own target as actual effort. */
export function automaticSetDraft(item:SessionExercise,index:number,session:LoadContext,draft:SetResult&{targetRpe:number|null},enabled=true,step=2.5){
 if(!enabled||session.hasEarlierDraft||draft.weightSource==='manual'||index<1||draft.done||draft.actualRpe!=null||(draft.painDuring??0)>0)return draft;
 const {adjusted,session:current}=withPendingDraft(item,index,session,draft);
 const {weight,unsupportedInput}=nextSetLoad(adjusted,index-1,current,step);
 if(weight!==null&&weight>0&&weight<=1000)return {...draft,weight,weightSource:'automatic' as const};
 // An intermediate slider value may have supplied a provisional load.
 // Without an estimate for the final inputs, keep the persisted load and its origin.
 const saved=item.results[index];
 return unsupportedInput&&saved&&draft.weightSource==='automatic'
  ?{...draft,weight:saved.weight,weightSource:saved.weightSource}:draft;
}
export type PendingSetLoadAssessment={state:'planned'|'manual'|'automatic'|'review'|'recorded';recommendation:number|null};
/** Read-only reconciliation. A stored automatic load may reflect an earlier rep/effort
 * target or a different equipment increment. Never silently reinterpret it as the
 * current recommendation. Preserve numeric entries and distinguish their provenance. */
export function pendingSetLoadStatus(item:SessionExercise,index:number,session:LoadContext,draft:SetResult&{targetRpe:number|null},step=0,equipment:'unknown'|'selected'='unknown'):PendingSetLoadAssessment{
 if(draft.done||draft.actualRpe!=null)return {state:'recorded',recommendation:null};
 if(draft.weightSource==='manual')return {state:'manual',recommendation:null};
 if(draft.weightSource!=='automatic')return {state:'planned',recommendation:null};
 // The saved predecessor may be superseded. Keep the field but withhold its estimate.
 if(session.hasEarlierDraft||index<1||!item.results[index])return {state:'review',recommendation:null};
 const {adjusted,session:current}=withPendingDraft(item,index,session,draft);
 const recommendation=nextSetLoad(adjusted,index-1,current,step).weight;
 // Older sessions can lack the equipment choice. Only in that case accept
 // a load calculated for another supported increment (including pounds).
 const matches=(value:number|null)=>value!==null&&Math.abs(value-draft.weight!)<1e-6;
 const compatible=validWeight(draft.weight)&&recommendation!==null&&(
  matches(recommendation)||equipment==='unknown'&&[0,...loadSteps,...loadSteps.map(n=>toKg(n,'lb'))]
   .some(n=>n!==step&&matches(nextSetLoad(adjusted,index-1,current,n).weight))
 );
 return {state:compatible?'automatic':'review',recommendation};
}
const effort=supportedEffort;
const factor=(reps:number,rpe:number)=>{const effective=reps+10-rpe;return effective===1?1:1+effective/30;};
/** RIR-adjusted Epley heuristic, not a validated individual 1RM measurement. */
export function setEstimated1RM(set:SetResult,unit:string):number|null{
 if(unit!=='reps'||set.weight===null||set.amount===null||!Number.isFinite(set.weight)||set.weight<=0||set.weight>1000||!Number.isInteger(set.amount)||set.amount<1||set.amount>10||!effort(set.actualRpe))return null;
 return Math.round(set.weight*factor(set.amount,set.actualRpe)*10)/10;
}
/** Read-only preview: never marks a set done or changes a stored load. */
export function previewNextSetLoad(item:SessionExercise,index:number,session:LoadContext&{hasNextDraft?:boolean;hasPendingSource?:boolean},draft:SetResult&{targetRpe?:number|null},step=2.5):ReturnType<typeof nextSetLoad>{
 const preview:SessionExercise={...item,results:item.results.map((result,n)=>n===index?{...draft,done:true}:result)};
 // Match the existing first-target behavior of independent sessions.
 if(!item.targetRpes&&item.targetRpe==null&&draft.targetRpe!=null)preview.targetRpe=draft.targetRpe;
 const result=nextSetLoad(preview,index,previewSession(session,item,index,preview),step);
 // This preview knows only its own draft. The next prescription and the
 // three-set trend still come from saved rows. Preserve any existing hold.
 const trendPending=session.hasPendingSource||index>=2&&session.hasEarlierDraft;
 if(result.calculatedWeight===null||(!session.hasNextDraft&&!trendPending))return result;
 const text=session.hasNextDraft?'שמרו או בטלו את השינויים בסט הבא כדי לעדכן את האומדן.':'שמרו או בטלו את השינויים בסט קודם כדי לעדכן את האומדן.';
 return {weight:null,calculatedWeight:null,relativePercent:null,estimate:result.estimate,text};
}
// The writer and the single-revision receipt check must agree on both
// the destination and the weight. Use the original row for manual choices.
export function automaticLoadAfterEdit(session:TrainingSession,prior:SessionExercise,items:SessionExercise[],item:SessionExercise,edited:number,payload:Record<string,unknown>){
 if(payload.autoNextLoad!==true||payload.done!==true)return null;
 const trend=payload.trendSource;
 const source=trend===undefined?edited:trendSourceForCorrection(prior,edited);
 if(source===undefined||(trend!==undefined&&trend!==source))return null;
 const next=prior.results[source+1];
 if(!next||next.done||next.weightSource==='manual'||next.actualRpe!=null||(next.painDuring??0)!==0)return null;
 // An earlier correction may only cancel an increase when it creates
 // a new declining trend. The hold is independent of equipment rounding.
 const step=source!==edited?0:typeof payload.step==='number'?payload.step:2.5;
 const suggestion=nextSetLoad(item,source,{...session,items},step);
 const weight=suggestion.weight;
 if(weight===null||weight<=0||weight>1000)return null;
 if(source!==edited){
  if(!suggestion.fatigueLimited)return null;
  const previous=nextSetLoad(prior,source,session,step);
  if(previous.weight===null||previous.fatigueLimited)return null;
 }
 return {index:source+1,weight};
}

export function nextSetLoad(item:SessionExercise,index:number,session:LoadContext,step=2.5):{weight:number|null;calculatedWeight:number|null;rawWeightKg?:number;relativePercent:number|null;text:string;estimate:number|null;unsupportedInput?:boolean;fatigueLimited?:boolean;method?:'e1rm'|'high-rep-effort'}{
 const target=targetRpeForSet(item,index+1);
 const source=item.results[index],next=item.results[index+1];const estimate=source&&item.exerciseId!=='assisted-pull-up'&&hasTotalLoad(item)&&workoutSection(item)==='main'?setEstimated1RM(source,item.unit):null;
 const none=(text:string)=>({weight:null,calculatedWeight:null,relativePercent:null,text,estimate});
 if(item.cardio)return none('אירובי אינו כולל הצעות משקל.');
 if(item.exerciseId==='assisted-pull-up')return none('משקל סיוע אינו עומס חיצוני; נדרשת התאמה מפורשת של המאמן.');
 if(!hasTotalLoad(item))return none('המשקל נמדד לכל צד; נדרש עומס כולל מפורש לחישובי כוח.');
 if(workoutSection(item)!=='main')return none('הצעת משקל זמינה לתרגילי האימון בלבד, לא לחימום או למתיחות.');
 if(!source?.done)return none('סמנו את הסט כבוצע כדי לחשב את המשקל לסט הבא.');
 if(!next)return none('זה הסט האחרון בתרגיל.');
 if(next.done||item.results.slice(index+1).some(s=>s.done))return none('כבר נשמר ביצוע בסט מאוחר יותר.');
 if(session.before!==0||(source.painDuring??0)>0||(next.painDuring??0)>0||hasReportedPain(session,item))return none('דווח כאב — התאמת העומס תיעשה עם הצוות.');
 if(next.actualRpe!=null)return none('כבר דווח מאמץ בפועל בסט הבא; המשקל שהוזן נשמר.');
 // A failed device read can hide a corrected effort or a manual next load.
 // Keep recorded values and e1RM visible until a successful retry.
 if(session.storageRetry)return none('יש לבדוק את השינויים במכשיר לפני חישוב המשקל הבא.');
 if(item.unit!=='reps')return none('אין המלצת משקל לסט לפי זמן. אפשר להזין משקל ידנית.');
 const high=highReps(source.amount);
 if(!validWeight(source.weight)||source.amount===null||!effort(source.actualRpe)||(!high&&estimate===null))return none(item.effortScale==='rir'?'לחישוב נדרשים משקל חיצוני, 1–35 חזרות ו־RIR בין 0 ל־4.':'לחישוב נדרשים משקל חיצוני, 1–35 חזרות ו־RPE בין 6 ל־10.');
 const unsupported=(text:string)=>({...none(text),unsupportedInput:true});
 if(!effort(target))return unsupported(item.effortScale==='rir'?'להתאמת משקל נדרש RIR יעד בין 0 ל־4.':'להתאמת משקל נדרש RPE יעד בין 6 ל־10.');
 if(high&&next.amount!==source.amount)return unsupported('בטווח 11–35 נדרשת אותה כמות חזרות בשני הסטים; אין המרה בין טווחים.');
 if(!high&&(next.amount===null||!Number.isInteger(next.amount)||next.amount<1||next.amount>10))return unsupported('בדקו את מספר החזרות בסט הבא.');
 const weight=source.weight;
 const method=high?'high-rep-effort' as const:'e1rm' as const;
 // Equal factors must return the original load exactly. Multiplying then
 // dividing by the same factor can otherwise trigger rounding or a trend hold.
 let raw:number;
 if(high)raw=weight*(1+highRepRelative(source.amount,source.actualRpe,target)!);
 else{
  const performed=factor(source.amount,source.actualRpe),planned=factor(next.amount!,target);
  raw=performed===planned?weight:weight*performed/planned;
 }
 const calculatedWeight=Math.round(raw*10)/10;
 const relativePercent=Math.round((raw/weight-1)*1000)/10;
 const text=relativePercent>0?`עלייה מחושבת של ${relativePercent}% מהסט הקודם.`:relativePercent<0?`ירידה מחושבת של ${Math.abs(relativePercent)}% מהסט הקודם.`:'המשקל המחושב נשאר כמו בסט הקודם.';
 if(!Number.isFinite(raw)||raw<=0)return none('לא ניתן לחשב משקל.');
 // Observed performance decline, not a physiological fatigue estimate. Only
 // three consecutive valid working sets of this occurrence can veto an increase.
 // Use unrounded estimates so display rounding cannot create or hide the trend.
 const prior=item.results.slice(Math.max(0,index-2),index+1);
 const estimates=prior.map(s=>s.done&&s.weight!==null&&s.amount!==null&&setEstimated1RM(s,item.unit)!==null?s.weight*factor(s.amount,s.actualRpe!):null);
 const declining=high?highRepDecline(prior,source.amount):estimates.length===3&&estimates.every(n=>n!==null)&&estimates[0]!>estimates[1]!+1e-8&&estimates[1]!>estimates[2]!+1e-8;
 const fatigueLimited=declining&&raw>weight;
 const guarded=fatigueLimited?weight:raw;
 const cap=high ? .025 : .05;
 const lower=weight*(1-cap),upper=weight*(1+cap);
 const bounded=Math.max(lower,Math.min(upper,guarded));
 // Explicit continuous mode keeps decimal loads; existing equipment modes and
 // the conservative 5% per-set guard remain unchanged.
 if(step===0){
  const precise=high?bounded:Math.round(bounded*10000)/10000;
  const result=bounded===weight?weight:Math.max(lower,Math.min(upper,precise));
  return {weight:result>0&&result<=1000?result:null,calculatedWeight,rawWeightKg:raw,relativePercent,text,estimate,fatigueLimited,method};
 }
 if(!loadSteps.some(n=>Math.abs(n-step)<1e-8||Math.abs(toKg(n,'lb')-step)<1e-8))return {weight:null,calculatedWeight,relativePercent,text,estimate,method};
 // The equipment step is already in kg. Rounding again to hundredths of a kg
 // can move a pound increment off-grid or reverse a held decimal load.
 const rounded=bounded>weight?Math.floor((bounded+1e-8)/step)*step:bounded<weight?Math.ceil((bounded-1e-8)/step)*step:weight;
 const directional=bounded>weight?Math.max(weight,rounded):Math.min(weight,rounded);
 const result=samePerformedLoad(directional,weight)?weight:Math.max(lower,Math.min(upper,directional));
 if(result<=0||result>1000)return {weight:null,calculatedWeight,relativePercent,estimate,text,method};
 return {weight:result,calculatedWeight,rawWeightKg:raw,relativePercent,estimate,text,fatigueLimited,method};
}

/** A read-only opening suggestion from the latest matching workout, never a plan edit. */
export function openingSetLoad(item:SessionExercise,history:TrainingSession[],active?:TrainingSession):{weight:number|null;text:string}{
 const none={weight:null,text:''};
 if(item.cardio||item.swappedFrom||workoutSection(item)!=='main'||item.exerciseId==='assisted-pull-up')return none;
 if(active&&(item.results[0]?.weightSource==='manual'||active.before!==0||(active.after??0)>0||(duringPain(active.items)??0)>0))return none;
 const session=openingHistory(item,history,active,1)?.[0]?.s;
 if(!session)return none;
 const matches=session.items.filter(i=>exerciseOccurrenceKey(i)===exerciseOccurrenceKey(item));
 if(matches.length!==1)return none;
 const previous=matches[0];
 if(previous.cardio||previous.swappedFrom||!sameWorkoutSlot(previous,item)||(previous.load?.sourceUnit??'kg')!==(item.load?.sourceUnit??'kg'))return none;
 if(previous.reps!==item.reps||previous.repsMax!==item.repsMax||JSON.stringify(previous.tempo??null)!==JSON.stringify(item.tempo??null)||!sameEffortAndRest(previous,item)||JSON.stringify(previous.setReps??null)!==JSON.stringify(item.setReps??null))return none;
 return nextLoad(previous,session);
}

// A rep or target edit can leave a provisional estimate in memory or on disk.
// Prefer a newer manual choice until the trainee edits the weight or reports effort.
export function reconcileManualLoad<T extends SetResult>(saved:SetResult,draft:T):T{
 if(!saved.done&&!draft.done&&saved.weightSource==='manual'&&draft.weightSource==='automatic'&&draft.actualRpe==null){
  return {...draft,weight:saved.weight,weightSource:saved.weightSource};
 }
 return draft;
}

type EffortRow=SetResult&{targetRpe:number|null};
// A device read may fail while a form remains open. Never silently attach
// a local effort to another performance or autosave over the newer report.
export function effortReportConflict(old:EffortRow,fresh:EffortRow,draft:EffortRow,reviewActual=false){
 if(reviewActual||draft.actualRpe==null||draft.actualRpe===old.actualRpe)return false;
 return (fresh.weight!==old.weight&&fresh.weight!==draft.weight)||
  (fresh.amount!==old.amount&&fresh.amount!==draft.amount);
}

/** Merge server acknowledgement without losing locally edited fields. */
export function mergeSetDraft(old:EffortRow,fresh:EffortRow,draft:EffortRow,reviewActual=false,
 recovery?:{record:CachedSetDraft;context:SetDraftContext;incompleteEffort?:CachedSetDraft['incompleteEffort']},reportConflict=effortReportConflict(old,fresh,draft,reviewActual)){
 // A server refresh may agree with only part of an outstanding edit.
 // Comparing the form to that intermediate row would lose the matching
 // fields on the next refresh. Reuse reload's per-field edit history only
 // while this exact draft was still unresolved on the previous row.
 // A paused effort must stay unconfirmed, but it does not cancel separate
 // edits to pain, reps or load. Only reuse a draft in the same review state.
 if(recovery){
  const {record,context}=recovery;
  const previous=draftRecovery(record,context,old);
  // Incomplete entries store server values in place of partial digits.
  // Only reuse them while the form still requires the same re-entry.
  if((previous==='restore'||previous==='conflict')&&record.incompleteEffort===recovery.incompleteEffort&&
     reviewActual===(record.reviewActual??false)&&
     sameDraftFields(draft,recoveredSetFields(record,old))){
   const fields=recoveredSetFields(record,fresh);
   return {...fresh,...fields,weightSource:fields.weightSource};
  }
 }
 // A matching rep count can retire the cached draft before the open form
 // sees the report. Reconcile here too, before autosave can be armed.
 if(reviewActual||reportConflict||(!old.done&&(fresh.done||fresh.actualRpe!=null))){
  const record={base:{...setDraftFields(old),done:old.done},fields:setDraftFields(draft),reviewActual,
   ...(reportConflict&&!reviewActual&&draft.actualRpe!=null?{actualEdited:true}:{})};
  return {...recoveredSetFields(record,fresh),done:fresh.done};
 }
 draft=reconcileManualLoad(fresh,draft);
 const editedWeight=draft.weight!==old.weight||draft.weightSource!==old.weightSource;
 // Recovery stores absent scores as null. Only a change in value should
 // override a newer report, including an explicit zero or a deliberate clear.
 const painEdited=(draft.painDuring??null)!==(old.painDuring??null);
 const effortEdited=(draft.actualRpe??null)!==(old.actualRpe??null);
 return {...fresh,amount:draft.amount!==old.amount?draft.amount:fresh.amount,
  weight:editedWeight?draft.weight:fresh.weight,weightSource:editedWeight?draft.weightSource:fresh.weightSource,
  actualRpe:effortEdited?draft.actualRpe:fresh.actualRpe,painDuring:painEdited?draft.painDuring:fresh.painDuring,
  targetRpe:draft.targetRpe!==old.targetRpe?draft.targetRpe:fresh.targetRpe};
}
