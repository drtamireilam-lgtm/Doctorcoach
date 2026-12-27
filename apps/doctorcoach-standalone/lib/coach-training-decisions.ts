import type {CoachRecoverySummary} from './smart-recovery.ts';
import {exerciseOccurrenceKey,targetRpeForSet,type PlanItem,type SessionExercise,type TrainingSession} from './training.ts';
import {workoutDayId} from './workout-days.ts';
import {workoutSection} from './workout-sections.ts';
import {compatible,historicalPain,limits,supported,time} from './session-opening-load.ts';
import {ambiguousTrendDays,observe,deloadEvidence,trainingDeloadSignal,type DeloadEvidence,type Observed} from './training-deload.ts';
import {israelDay,workoutTimestamp} from './workout-context.ts';
import type {EffortScale} from './effort.ts';

export type DecisionKind='decline'|'plateau'|'progressing'|'stable'|'unknown';
export type DecisionReason='decline'|'plateau'|'progressing'|'stable'|'insufficient'|'incompatible'|'unsupported'|'mixed'|'stale'|'history-limit';
export type DecisionEvidence=Omit<DeloadEvidence,'id'>;
export type ExerciseDecision={key:string;exerciseId:string;name?:string;nameEn?:string;dayId:string;side:'both'|'left'|'right';scale?:EffortScale;kind:DecisionKind;reason:DecisionReason;evidence:DecisionEvidence[]};
// A calendar snapshot contains only due strength workout slots, never appointment or reminder data.
export type CoachCalendarSummary={from:string;to:string;planned:number;recorded:number;unrecorded:number;lastUnrecordedDay:string|null};
export type ClientDecision={calendar?:CoachCalendarSummary|null;recovery?:CoachRecoverySummary|null;clientId:string;programId:string|null;kind:DecisionKind;exercises:ExerciseDecision[];reason?:'no-program'|'no-strength'};
export type DecisionPage={clients:ClientDecision[];page:number;pageSize:number;total:number};
export const decisionPriority:Record<DecisionKind,number>={decline:0,plateau:1,unknown:2,progressing:3,stable:4};
export const decisionKinds:DecisionKind[]=['decline','plateau','progressing','stable','unknown'];
const dayMs=86400000;
export const decisionPageSize=50;
export function parseDecisionPage(value:string|null){return value===null?0:/^(0|[1-9][0-9]{0,5})$/.test(value)?Number(value):null;}
const eraseId=({id:_,...e}:DeloadEvidence):DecisionEvidence=>e;
export const isDecisionExercise=(i:PlanItem)=>!i.cardio&&!i.exerciseId.startsWith('cardio:')&&workoutSection(i)==='main';

/** Coach triage, not a diagnosis or a training clearance. The signal refers only
 * to current-version comparable saved resistance sets, never a fabricated workout. */
export function exerciseDecision(plan:PlanItem,programId:string,history:TrainingSession[],now:string,historyLimited=false):ExerciseDecision{
 const item:SessionExercise={...plan,name:plan.customExercise?.name??plan.exerciseId,results:Array.from({length:plan.sets},()=>({done:false,amount:null,weight:null}))};
 const base={key:exerciseOccurrenceKey(plan),exerciseId:plan.exerciseId,name:plan.customExercise?.name,nameEn:plan.customExercise?.en,dayId:workoutDayId(plan),side:plan.side??'both',scale:plan.effortScale};
 const result=(kind:DecisionKind,reason:DecisionReason,evidence:DecisionEvidence[]=[]):ExerciseDecision=>({...base,kind,reason,evidence});
 if(!supported(item))return result('unknown','unsupported');
 if(historyLimited)return result('unknown','history-limit');
 const start=Date.parse(workoutTimestamp(now));if(!Number.isFinite(start))return result('unknown','incompatible');
 const today=israelDay(now),cutoff=new Date(Date.parse(today)-60*dayMs).toISOString().slice(0,10);
 // Never inspect unshared cardio details, even when the session is mixed.
 const source=history.filter(s=>s.status==='completed'&&s.planMode==='coached'&&s.programId===programId).map(s=>({...s,items:s.items.filter(i=>!i.cardio&&!i.exerciseId.startsWith('cardio:'))}));
 const candidates:{s:TrainingSession;day:string;ms:number|null}[]=[],seen=new Set<string>();
 const matching=source.filter(s=>s.items.some(i=>workoutDayId(i)===workoutDayId(item)));
 for(const s of matching){
  if(seen.has(s.id))return result('unknown','incompatible');seen.add(s.id);
  const at=time(s);if(!at||at.ms!==null&&israelDay(new Date(at.ms).toISOString())!==at.day)return result('unknown','incompatible');
  if(at.day<cutoff||at.day>today||at.ms!==null&&at.ms>start)continue;
  if(at.ms===start||at.day===today&&at.ms===null)return result('unknown','incompatible');
  candidates.push({s,...at});
 }
 candidates.sort((a,b)=>b.day.localeCompare(a.day)||(b.ms??0)-(a.ms??0));
 if(!candidates.length)return result('unknown','insufficient');
 if((Date.parse(today)-Date.parse(candidates[0].day))/dayMs>21)return result('unknown','stale');
 const recent=candidates.slice(0,4);
 if(ambiguousTrendDays(recent,candidates,matching))return result('unknown','incompatible');
 const observed:{sets:Observed[];evidence:DecisionEvidence;item:SessionExercise}[]=[];
 for(const {s,day} of recent){
  if(historicalPain(s)||s.retrospective?.source==='free')break;
  const matches=s.items.filter(i=>exerciseOccurrenceKey(i)===exerciseOccurrenceKey(item)&&workoutDayId(i)===workoutDayId(item));
  if(matches.length!==1||!compatible(item,matches[0]))break;
  const sets=observe(matches[0]);if(!sets)break;
  observed.push({sets,evidence:eraseId(deloadEvidence(s.id,day,sets)),item:matches[0]});
 }
 const evidence=observed.map(r=>r.evidence).reverse();
 if(observed.length<Math.min(3,recent.length))return result('unknown','incompatible',evidence);
 // Reuse the 5.4 exact plateau/decline rule anchored to the latest real workout.
 if(observed.length===4){
  const signal=trainingDeloadSignal(observed[0].item,recent[0].s,source);
  if(signal)return result(signal.kind,signal.kind,signal.evidence.map(eraseId));
 }
 if(observed.length<3)return result('unknown','insufficient',evidence);
 const rows=observed.slice(0,3).reverse(),lastThree=rows.map(r=>r.evidence);
 if((Date.parse(rows[2].evidence.day)-Date.parse(rows[0].evidence.day))/dayMs<7)return result('unknown','insufficient',lastThree);
 const inTarget=rows.every(r=>r.sets.every((s,n)=>s.reps>=limits(item,n).min&&s.rpe<=targetRpeForSet(item,n)!+.5));
 if(!inTarget)return result('unknown','mixed',lastThree);
 const transitions=rows.slice(1).flatMap((r,n)=>r.sets.map((s,j)=>{
  const old=rows[n].sets[j];
  return {nonWorse:s.weight>=old.weight&&s.reps>=old.reps&&s.rpe<=old.rpe,better:s.weight>old.weight||s.reps>old.reps||s.rpe<old.rpe,same:s.weight===old.weight&&s.reps===old.reps&&s.rpe===old.rpe};
 }));
 if(transitions.every(t=>t.nonWorse)&&transitions.some(t=>t.better))return result('progressing','progressing',lastThree);
 if(transitions.every(t=>t.same))return result('stable','stable',lastThree);
 return result('unknown','mixed',lastThree);
}

export function clientDecision(clientId:string,programId:string|null,plan:PlanItem[],history:TrainingSession[],now:string,historyLimited=false):ClientDecision{
 const exercises=programId?plan.filter(isDecisionExercise).map(item=>exerciseDecision(item,programId,history,now,historyLimited)):[];
 const kind=exercises.length?exercises.reduce((best,r)=>decisionPriority[r.kind]<decisionPriority[best]?r.kind:best,exercises[0].kind):'unknown';
 return {clientId,programId,kind,exercises,...(!programId?{reason:'no-program' as const}:!exercises.length?{reason:'no-strength' as const}:{})};
}
