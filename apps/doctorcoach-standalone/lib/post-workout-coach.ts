import {targetRpeForSet,type PlanItem,type TrainingSession} from './training.ts';
import {workoutSection} from './workout-sections.ts';
import type {TrainingAccess} from './training-access.ts';
import type {WorkoutChoiceMode} from './workout-choice.ts';
import {workoutFinishSummary} from './workout-finish.ts';
import {workoutProgress} from './workout-progress.ts';
import {followupDay,israelDay} from './workout-context.ts';
import {homeWorkoutPreview} from './home-workout.ts';

const validTime=(value:string|null|undefined):value is string=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const score=(value:unknown,min=0)=>typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=10?value:null;
export type FollowupState={kind:'upcoming'|'due'|'recorded';day:string;pain:number|null};
export function postWorkoutFollowup(session:TrainingSession,now:string):FollowupState|null{
 if(session.status!=='completed'||!validTime(session.finishedAt)||!validTime(now)||Date.parse(session.finishedAt)>Date.parse(now))return null;
 const day=followupDay(session.finishedAt),today=israelDay(now);
 const recorded=session.followup?.day===day?score(session.followup.pain):null;
 return {kind:recorded!==null?'recorded':today>=day?'due':'upcoming',day,pain:recorded};
}
/** Only persisted completed sessions contribute. No medical inference or invented baseline. */
export function postWorkoutFeedback(session:TrainingSession,history:TrainingSession[],now:string){
 if(session.status!=='completed'||!validTime(session.finishedAt))return null;
 const summary=workoutFinishSummary(session,history),progress=workoutProgress(session);
 const best=summary.comparisons.flatMap(row=>row.records.map(record=>({...record,name:row.name})))[0]??null;
 const before=score(session.before),after=score(session.after),effort=score(session.finishFeedback?.effort,1);
 const painChange=before===null||after===null?'unknown':after>before?'higher':after<before?'lower':'same';
 // Both RPE and RIR use canonical stored RPE values; compare only recorded working sets with actual and target.
 const effortComparison={above:0,matched:0,below:0,total:0};
 for(const item of session.items){if(item.cardio||item.unit!=='reps'||workoutSection(item)!=='main')continue;
  item.results.forEach((set,index)=>{const actual=score(set.actualRpe,1),target=score(targetRpeForSet(item,index),1);if(!set.done||actual===null||target===null)return;effortComparison.total++;effortComparison[actual>target?'above':actual<target?'below':'matched']++;});
 }
 return {sets:summary.sets,plannedSets:session.plannedSets,cardio:progress.cardioCompleted,cardioPlanned:progress.cardioPlanned,complete:progress.allComplete,comparedExercises:summary.comparedExercises,recordCount:summary.recordCount,best,before,after,effort,effortComparison,painChange,followup:postWorkoutFollowup(session,now)};
}
export type NextWorkoutContext={profileReady:boolean;blocked:boolean;carePath:unknown};
export function postWorkoutNext(input:{context:NextWorkoutContext;access:TrainingAccess|null;plan:PlanItem[];history:TrainingSession[];choice:WorkoutChoiceMode;active:boolean}){
 const {context,access,plan,history,choice}=input;
 if(context.blocked)return {kind:'review' as const};
 if(!context.profileReady||!access)return {kind:'unavailable' as const};
 if(input.active)return {kind:'active' as const};
 if(access.canStart&&plan.length){
  const preview=homeWorkoutPreview(plan,history,access.mode,choice,access.programId);
  return {kind:preview.day?'ready' as const:'choose' as const,...preview};
 }
 if(access.canBuild)return {kind:'build' as const};
 if(access.mode==='self'||context.carePath==='independent'&&!access.programId&&!access.canStart)return {kind:'membership' as const};
 return {kind:'care' as const};
}
/** Offer one recent due report, without a new deadline or a second notification system. */
export type CheckInTarget={id:string;day:string};
export function recentWorkoutFollowup(history:TrainingSession[],now:string,editing?:CheckInTarget){
 if(!validTime(now))return null;
 const today=israelDay(now),todayTime=Date.parse(today+'T12:00:00Z');
 const eligible=history.flatMap(session=>{
  const status=postWorkoutFollowup(session,now);
  // Keep the current server record visible while the form compares a local
  // choice with a concurrent report. The same seven-day limit still applies.
  if(!status||status.kind==='upcoming')return [];
  if(status.kind==='recorded'&&(editing?.id!==session.id||editing.day!==status.day))return [];
  const age=(todayTime-Date.parse(status.day+'T12:00:00Z'))/86400000;
  return age>=0&&age<7?[{session,day:status.day}]:[];
 }).sort((a,b)=>b.session.finishedAt!.localeCompare(a.session.finishedAt!)||b.session.id.localeCompare(a.session.id));
 const current=editing&&eligible.find(row=>row.session.id===editing.id&&row.day===editing.day);
 return eligible.length?{...(current||eligible[0]),count:eligible.length}:null;
}
