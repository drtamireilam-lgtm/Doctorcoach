import {exerciseOccurrenceKey,sameEffortAndRest,targetRpeForSet,repRangeForSet,type SessionExercise,type SetResult,type TrainingSession} from './training.ts';
import {hasExternalResistance} from './load-units.ts';
import {workoutSection} from './workout-sections.ts';
import {workoutDayId} from './workout-days.ts';
import {workoutTimeline,workoutOccurrence} from './workout-order.ts';
import {duringPain} from './workout-context.ts';
import {supportedEffort,validWeight,highRepRelative,highRepDecline} from './high-rep-load.ts';

export type OpeningEvidence={id:string;day:string;weight:number;reps:number;actualRpe:number;change:number};
export type OpeningReason='increase'|'reduce'|'hold'|'insufficient'|'fatigue'|'decline'|'high-reps'|'no-history'|'incompatible'|'pain'|'ambiguous'|'unsupported'|'plan-limit'|'rep-range';
export type OpeningLoadTrend={weight:number|null;baseline:number|null;percent:number|null;reason:OpeningReason;evidence:OpeningEvidence[];readinessReported:boolean};
const equal=(a:unknown,b:unknown)=>JSON.stringify(a??null)===JSON.stringify(b??null);
export const limits=repRangeForSet;
export const supported=(i:SessionExercise)=>!i.cardio&&hasExternalResistance(i)&&!i.weightUnspecified&&validWeight(i.weight)&&i.unit==='reps'&&workoutSection(i)==='main'&&Number.isInteger(i.sets)&&i.sets>0&&i.sets===i.results.length&&i.results.every((_,n)=>{const r=limits(i,n);return Number.isInteger(r.min)&&Number.isInteger(r.max)&&r.min>=1&&r.max<=35&&r.min<=r.max&&(r.max<=10||r.min===r.max)&&supportedEffort(targetRpeForSet(i,n));});
export const compatible=(a:SessionExercise,b:SessionExercise)=>supported(b)&&!a.swappedFrom&&!b.swappedFrom&&a.exerciseId===b.exerciseId&&exerciseOccurrenceKey(a)===exerciseOccurrenceKey(b)&&workoutDayId(a)===workoutDayId(b)&&(a.side??'both')===(b.side??'both')&&(a.load?.basis??'total')===(b.load?.basis??'total')&&(a.load?.sourceUnit??'kg')===(b.load?.sourceUnit??'kg')&&a.weight===b.weight&&a.reps===b.reps&&(a.repsMax??a.reps)===(b.repsMax??b.reps)&&equal(a.setReps,b.setReps)&&equal(a.tempo,b.tempo)&&sameEffortAndRest(a,b)&&equal(a.customExercise,b.customExercise);
/** Only directly recorded pain; a missing pre/post report is not zero. */
export const historicalPain=(s:TrainingSession)=>s.before!==0||s.after!==0||(s.followup?.pain??0)>0||(duringPain(s.items)??0)>0;
const fatigue=(s:TrainingSession)=>!!s.readiness&&(s.readiness.data.energy<=3||s.readiness.data.stress>=8);
function validDate(day:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
 const stamp=Date.parse(day);
 return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===day;
}
export function time(s:TrainingSession){
 return sessionTime(s,workoutOccurrence);
}
function sessionTime(s:TrainingSession,read:typeof workoutOccurrence){
 if(!s.retrospective&&!s.finishedAt)return null;
 const {day,ms}=read(s);
 return validDate(day)?{day,ms}:null;
}

/** Select by performance time before comparing prescriptions. A tie with the
 * active start must not silently expose an older, easier workout. */
export function openingHistory(item:SessionExercise,history:TrainingSession[],active:TrainingSession|undefined,count:1|3){
 const {occurrence,overlaps}=workoutTimeline();
 const start=active?.startedAt?occurrence(active,true):null;
 if(start&&(start.ms===null||!validDate(start.day)))return null;
 const cutoff=start?new Date(Date.parse(start.day)-60*86400000).toISOString().slice(0,10):'';
 const seen=new Set<string>();
 const eligible:{s:TrainingSession;day:string;ms:number|null}[]=[];
 const rows=history.filter(s=>{
  if(s.status!=='completed')return false;
  if(active&&((active.id&&s.id===active.id)||s.planMode!==active.planMode||s.programId!==active.programId))return false;
  return s.items.some(i=>workoutDayId(i)===workoutDayId(item));
 });
 for(const s of rows){
  if(!active&&(s.planMode!==rows[0].planMode||s.programId!==rows[0].programId))return null;
  if(seen.has(s.id))return null;
  seen.add(s.id);
  const at=sessionTime(s,occurrence);
  // A single undated legacy calculation has no ordering decision to make.
  if(!at){
   if(count===1&&!start&&rows.length===1&&!s.finishedAt&&!s.retrospective)return [{s,day:'',ms:null}];
   return null;
  }
  if(start&&start.ms!==null){
   if(at.day<cutoff||at.day>start.day||at.ms!==null&&at.ms>start.ms)continue;
   if(at.ms===start.ms||at.day===start.day&&at.ms===null)return null;
  }
  eligible.push({s,...at});
 }
 eligible.sort((a,b)=>b.day.localeCompare(a.day)||(b.ms??0)-(a.ms??0));
 const examined=eligible.slice(0,count);
 if(examined.some(a=>eligible.some(b=>a!==b&&(
  (a.day===b.day&&(a.ms===null||b.ms===null||a.ms===b.ms))||overlaps(a.s,b.s)))))return null;
 return examined;
}
function analyze(i:SessionExercise):{first:SetResult;change:number}|null{
 if(i.results.length!==i.sets)return null;
 const changes:number[]=[];
 for(const [n,r] of i.results.entries()){
  const {min,max}=limits(i,n),target=targetRpeForSet(i,n);
  if(!r.done||!validWeight(r.weight)||!Number.isInteger(r.amount)||r.amount!<1||!supportedEffort(r.actualRpe)||!supportedEffort(target))return null;
  // No extrapolation across repetition ranges; low-rep shortfall can justify a conservative reduction.
  if(max>10){
   if(r.amount!==min)return null;
   changes.push(highRepRelative(min,r.actualRpe,target)!);
  }else{
   if(r.amount!>10)return null;
   changes.push(r.amount!<min||r.actualRpe>target+.5?-.025:r.amount!>=max&&r.actualRpe<target-.5 ? .025 : 0);
  }
 }
 // Match the progress and coach views. A decline in the last three
 // comparable high-rep sets can veto an increase, never a reduction.
 const change=Math.min(...changes);
 const hold=change>0&&highRepDecline(i.results.slice(-3),limits(i,i.sets-1).max);
 return {first:i.results[0],change:hold?0:change};
}
/** Read-only opening reference from up to three recent, consecutive compatible workouts.
 * Product guardrails, not a physiological fatigue diagnosis or clinical clearance.
 * A first-set reference is never applied or persisted without a separate user choice. */
export function sessionOpeningLoad(item:SessionExercise,active:TrainingSession,history:TrainingSession[]):OpeningLoadTrend{
 const evidence:OpeningEvidence[]=[];
 const readinessReported=!!active.readiness;
 const result=(reason:OpeningReason,weight:number|null=null,baseline:number|null=null):OpeningLoadTrend=>({reason,weight,baseline,percent:weight!==null&&baseline!==null?Math.round((weight/baseline-1)*10000)/100:null,evidence,readinessReported});
 if(active.status!=='active'||!supported(item)||item.swappedFrom||item.results.some(r=>r.done||r.actualRpe!=null)||item.results[0]?.weightSource==='manual')return result('unsupported');
 if(active.before!==0||(active.after??0)>0||(duringPain(active.items)??0)>0)return result('pain');
 // Autosave updates the pending count without changing the prescription
 // used to match history. Never carry that estimate across rep ranges.
 const {min,max}=limits(item,0);
 const amount=item.results[0].amount;
 if(amount===null||!Number.isInteger(amount)||amount<min||amount>max)return result('rep-range');
 if(!active.startedAt)return result('ambiguous');
 const examined=openingHistory(item,history,active,3);
 if(!examined)return result('ambiguous');
 if(!examined.length)return result('no-history');
 let latest:TrainingSession|null=null;
 for(const {s,day:performedDay} of examined){
  const matches=s.items.filter(i=>exerciseOccurrenceKey(i)===exerciseOccurrenceKey(item)&&workoutDayId(i)===workoutDayId(item));
  if(historicalPain(s)){if(!evidence.length)return result('pain');break;}
  if(matches.length!==1||!compatible(item,matches[0])){if(!evidence.length)return result('incompatible');break;}
  const observed=analyze(matches[0]);if(!observed){if(!evidence.length)return result('incompatible');break;}
  if(!latest)latest=s;
  evidence.push({id:s.id,day:performedDay,weight:observed.first.weight!,reps:observed.first.amount!,actualRpe:observed.first.actualRpe!,change:observed.change});
 }
 const base=evidence[0].weight;
 const rounded=(change:number)=>{const raw=base*(1+change);return change>0?Math.max(base,Math.floor(raw*10000+1e-7)/10000):Math.min(base,Math.ceil(raw*10000-1e-7)/10000);};
 const proposal=(reason:OpeningReason,change:number)=>{
  const weight=change===0?base:rounded(change);
  // Coached plans retain the prescribed value; don't suggest outside a 5% envelope.
  if(!validWeight(weight)||active.planMode==='coached'&&(weight>item.weight*1.05+1e-8||weight<item.weight*.95-1e-8))return result('plan-limit',null,base);
  return result(weight===base&&change!==0?'hold':reason,weight,base);
 };
 if(evidence[0].change<0)return proposal('reduce',evidence[0].change);
 if(fatigue(active)||latest?.finishFeedback?.effort!=null&&latest.finishFeedback.effort>=9)return proposal('fatigue',0);
 if(evidence.length<2)return proposal('insufficient',0);
 // A fall in recorded opening load or increased effort at like reps/load prevents an increase.
 if(evidence.slice(1).some((older,n)=>{const newer=evidence[n];return newer.reps===older.reps&&newer.weight<=older.weight&&newer.actualRpe>=older.actualRpe&&(newer.weight<older.weight||newer.actualRpe>older.actualRpe);}))return proposal('decline',0);
 if(item.results.some((_,n)=>limits(item,n).max>20))return proposal('high-reps',0);
 if(evidence.every(e=>e.change>0)&&evidence.every(e=>Math.abs(e.weight/base-1)<=.05))return proposal('increase',Math.min(...evidence.map(e=>e.change)));
 return proposal('hold',0);
}
