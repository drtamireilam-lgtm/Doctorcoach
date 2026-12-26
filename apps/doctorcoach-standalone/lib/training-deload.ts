import {exerciseOccurrenceKey,targetRpeForSet,type SessionExercise,type TrainingSession} from './training.ts';
import {workoutDayId} from './workout-days.ts';
import {supportedEffort,validWeight} from './high-rep-load.ts';
import {workoutOccurrence,workoutTimeline} from './workout-order.ts';
import {duringPain,israelDay} from './workout-context.ts';
import {compatible,historicalPain,limits,supported,time} from './session-opening-load.ts';

export type DeloadEvidence={id:string;day:string;sets:number;minWeight:number;maxWeight:number;reps:number;meanRpe:number;hardSets:number};
export type DeloadSignal={kind:'plateau'|'decline';evidence:DeloadEvidence[];spanDays:number};
export type Observed={weight:number;reps:number;rpe:number;hard:boolean};
const dayMs=86400000;
export function observe(item:SessionExercise):Observed[]|null{
 const observed:Observed[]=[];
 for(const [n,r] of item.results.entries()){
  const {min,max}=limits(item,n),target=targetRpeForSet(item,n);
  if(!r.done||!validWeight(r.weight)||!Number.isInteger(r.amount)||r.amount!<1||!supportedEffort(r.actualRpe)||!supportedEffort(target))return null;
  if(max>10?r.amount!==min:r.amount!>10)return null;
  observed.push({weight:r.weight,reps:r.amount!,rpe:r.actualRpe,hard:r.actualRpe>target+.5||r.amount!<min});
 }
 return observed;
}
export function deloadEvidence(id:string,day:string,sets:Observed[]):DeloadEvidence{
 return {id,day,sets:sets.length,minWeight:Math.min(...sets.map(x=>x.weight)),maxWeight:Math.max(...sets.map(x=>x.weight)),reps:sets.reduce((n,x)=>n+x.reps,0),meanRpe:sets.reduce((n,x)=>n+x.rpe,0)/sets.length,hardSets:sets.filter(x=>x.hard).length};
}
type TrendWorkout={s:TrainingSession;day:string;ms:number|null};
/** Check overlaps before discarding sessions outside the selected window.
 * A late entry can fall inside an overnight session on a different day,
 * or inside a workout that finished after the entry being reviewed. */
export function ambiguousTrendDays(recent:TrendWorkout[],eligible:TrendWorkout[],sameDayPlan:TrainingSession[]){
 const {overlaps}=workoutTimeline();
 return recent.some(a=>eligible.some(b=>a.s!==b.s&&a.day===b.day)||
  sameDayPlan.some(s=>overlaps(a.s,s)||overlaps(s,a.s)));
}
/** Four consecutive comparable workouts on distinct days over 14–60 days.
 * No proxy for physiological fatigue or medical clearance. No plan mutation.
 * The active session supplies the current prescription; the completed session
 * supplies the latest recorded performance when used on the finish screen. */
export function trainingDeloadSignal(item:SessionExercise,reference:TrainingSession,history:TrainingSession[]):DeloadSignal|null{
 if(!supported(item)||item.swappedFrom||!['self','coached'].includes(reference.planMode??'')||reference.status==='cancelled')return null;
 if(reference.before!==0||(reference.after??0)>0||(duringPain(reference.items)??0)>0||(reference.followup?.pain??0)>0)return null;
 const completed=reference.status==='completed';
 const anchor=completed?time(reference):workoutOccurrence(reference,true);
 if(!anchor||(!completed&&anchor.ms===null)||(completed&&historicalPain(reference)))return null;
 const cutoff=new Date(Date.parse(anchor.day)-60*dayMs).toISOString().slice(0,10);
 const seen=new Set<string>();
 const eligible:TrendWorkout[]=[];
 if(completed&&history.filter(s=>s.id===reference.id).length>1)return null;
 const source=completed?[reference,...history.filter(s=>s.id!==reference.id)]:history;
 const matching=source.filter(s=>s.status==='completed'&&s.planMode===reference.planMode&&s.programId===reference.programId&&
  s.items.some(i=>workoutDayId(i)===workoutDayId(item)));
 for(const s of matching){
  if(seen.has(s.id))return null;seen.add(s.id);
  const at=time(s);if(!at||at.ms!==null&&israelDay(new Date(at.ms).toISOString())!==at.day)return null;
  if(at.day<cutoff||at.day>anchor.day)continue;
  if(s.id!==reference.id&&at.day===anchor.day&&(anchor.ms===null||at.ms===null))return null;
  if(s.id!==reference.id&&at.ms!==null&&anchor.ms!==null&&at.ms>=anchor.ms){
   if(at.ms===anchor.ms)return null;
   continue;
  }
  eligible.push({s,...at});
 }
 eligible.sort((a,b)=>b.day.localeCompare(a.day)||(b.ms??0)-(a.ms??0));
 const recent=eligible.slice(0,4);
 if(recent.length!==4||completed&&recent[0].s.id!==reference.id)return null;
 if(ambiguousTrendDays(recent,eligible,matching))return null;
 const spanDays=(Date.parse(recent[0].day)-Date.parse(recent[3].day))/dayMs;
 if(spanDays<14||(Date.parse(anchor.day)-Date.parse(recent[0].day))/dayMs>21)return null;
 const rows:{sets:Observed[];evidence:DeloadEvidence}[]=[];
 for(const {s,day} of recent.reverse()){
  if(historicalPain(s)||s.retrospective?.source==='free')return null;
  const matches=s.items.filter(i=>exerciseOccurrenceKey(i)===exerciseOccurrenceKey(item)&&workoutDayId(i)===workoutDayId(item));
  if(matches.length!==1||!compatible(item,matches[0]))return null;
  const sets=observe(matches[0]);if(!sets)return null;
  rows.push({sets,evidence:deloadEvidence(s.id,day,sets)});
 }
 // Repeated above-target effort or shortfall in at least half of each of the
 // three latest workouts; merely maintaining a successful dose is not stagnation.
 if(!rows.slice(1).every(r=>r.evidence.hardSets>=Math.ceil(r.sets.length/2)))return null;
 // Compare corresponding sets, not volume or an extrapolated 1RM. A tradeoff
 // (e.g. more weight for fewer reps) is ambiguous and suppresses the advisory.
 const transitions=rows.slice(1).map((r,n)=>r.sets.map((x,j)=>{
  const old=rows[n].sets[j];
  return {nonImproving:x.weight<=old.weight&&x.reps<=old.reps&&x.rpe>=old.rpe,worse:x.weight<old.weight||x.reps<old.reps||x.rpe>old.rpe,samePerformance:x.weight===old.weight&&x.reps===old.reps};
 }));
 if(transitions.some(t=>t.some(x=>!x.nonImproving)))return null;
 const decline=transitions.slice(1).every(t=>t.some(x=>x.worse));
 const plateau=transitions.every(t=>t.every(x=>x.samePerformance));
 if(!decline&&!plateau)return null;
 return {kind:decline?'decline':'plateau',spanDays,evidence:rows.map(r=>r.evidence)};
}
