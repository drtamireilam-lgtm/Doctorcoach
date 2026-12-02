import type {TrainingSession,SessionExercise} from './training.ts';
import {workoutSection} from './workout-sections.ts';
import {hasExternalResistance} from './load-units.ts';
import {workoutDayId} from './workout-days.ts';
import {israelDay} from './workout-context.ts';
import {setEstimated1RM} from './set-load.ts';
import {isRecordedRpe} from './effort.ts';
import {completedMuscleSessions} from './completed-muscle-map.ts';
import {workoutFinishSummary,workoutMetricDifference} from './workout-finish.ts';
export type ProgressPeriod=7|30|90;
const shift=(day:string,n:number)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const max=(values:(number|null)[])=>{const known=values.filter(positive);return known.length?Math.max(...known):null;};
const keyFor=(session:TrainingSession,item:SessionExercise)=>JSON.stringify(session.retrospective?.source==='free'
 ?['free-retrospective',item.exerciseId,item.side??null,item.load?.basis??'total',item.tempo??null]
 :[session.planMode===undefined?'__unassigned-mode':session.planMode,session.programId===undefined?'__unassigned-program':session.programId,item.exerciseId,item.occurrenceId??workoutDayId(item)+':'+item.exerciseId,workoutDayId(item),item.side??null,item.load?.basis??'total',item.tempo??null]);
const priority=(id:string)=>['back-squat','barbell-bench','bench','deadlift'].includes(id)?0:1;
export function progressDashboard(history:TrainingSession[],total:number,days:ProgressPeriod,now=new Date()){
 const today=israelDay(now.toISOString()),start=shift(today,1-days),previousStart=shift(start,-days),end=shift(today,1);
 // The feed is newest-first and bounded. Never imply a truncated window is a complete count.
 const sessions=completedMuscleSessions(history).filter(({session,day})=>{
  const at=session.retrospective?session.retrospective.performedAt:session.finishedAt;
  return day<=today&&(!at||Number.isFinite(Date.parse(at))&&Date.parse(at)<=now.getTime())&&(session.retrospective||!!session.finishedAt);
 }).map(({session:s,day})=>({s,day})).sort((a,b)=>{const day=a.day.localeCompare(b.day);if(day)return day;const aAt=a.s.retrospective?a.s.retrospective.performedAt:a.s.finishedAt,bAt=b.s.retrospective?b.s.retrospective.performedAt:b.s.finishedAt;return aAt&&bAt?Date.parse(aAt)-Date.parse(bAt)||a.s.id.localeCompare(b.s.id):aAt? -1:bAt?1:a.s.id.localeCompare(b.s.id);});
 const oldest=sessions[0]?.day,allAvailable=total<=sessions.length;
 const covers=(boundary:string)=>allAvailable||!!oldest&&oldest<boundary;
 const period=sessions.filter(x=>x.day>=start&&x.day<end),previous=sessions.filter(x=>x.day>=previousStart&&x.day<start);
 const currentComplete=covers(start),previousComplete=covers(previousStart);
 // Use the exact same recorded-set personal best definition as the finish screen.
 const recordCount=period.reduce((sum,{s})=>sum+workoutFinishSummary(s,sessions.map(x=>x.s)).recordCount,0);
 type Point={id:string;at:string;day:string;weight:number|null;estimate:number|null;rpe:number|null;rpeReports:number;rpeSum:number;performedSets:number};
 type Entry={key:string;exerciseId:string;name:string;dayId:string;side:SessionExercise['side'];planMode:TrainingSession['planMode'];free:boolean;points:Point[]};
 const groups=new Map<string,Entry>();
 for(const {s,day} of sessions){
  for(const item of s.items){
   if(item.cardio||item.unit!=='reps'||workoutSection(item)!=='main'||!hasExternalResistance(item))continue;
   const done=item.results.filter(r=>r.done),results=done.filter(r=>positive(r.weight)&&r.weight<=1000&&Number.isInteger(r.amount)&&positive(r.amount)&&r.amount<=100);
   if(!done.length)continue;
   const rpes=done.map(r=>r.actualRpe).filter(isRecordedRpe),rpeSum=rpes.reduce((a,b)=>a+b,0);
   const key=keyFor(s,item),weight=max(results.map(r=>r.weight)),estimate=max(results.map(r=>setEstimated1RM(r,'reps')));
   const entry=groups.get(key)??{key,exerciseId:item.exerciseId,name:item.name,dayId:workoutDayId(item),side:item.side,planMode:s.planMode,free:s.retrospective?.source==='free',points:[]};
   const last=entry.points.at(-1);
   if(last?.id===s.id){last.weight=max([last.weight,weight]);last.estimate=max([last.estimate,estimate]);last.rpeSum+=rpeSum;last.rpeReports+=rpes.length;last.performedSets+=done.length;last.rpe=last.rpeReports?last.rpeSum/last.rpeReports:null;}
   else entry.points.push({id:s.id,at:s.retrospective?.performedAt??s.finishedAt??s.startedAt,day,weight,estimate,rpe:rpes.length?rpeSum/rpes.length:null,rpeReports:rpes.length,rpeSum,performedSets:done.length});
   entry.name=item.name;groups.set(key,entry);
  }
 }
 const cards=[...groups.values()].flatMap(entry=>{
  const points=entry.points.filter(p=>p.day>=start&&p.day<end),prior=entry.points.filter(p=>p.day>=previousStart&&p.day<start);
  const weight=max(points.map(p=>p.weight)),previousWeight=max(prior.map(p=>p.weight)),estimate=max(points.map(p=>p.estimate)),previousEstimate=max(prior.map(p=>p.estimate));
  const rpeReports=points.reduce((n,p)=>n+p.rpeReports,0),rpe=rpeReports?points.reduce((n,p)=>n+p.rpeSum,0)/rpeReports:null;
  if(weight===null&&rpe===null)return [];
  return [{...entry,points,weight,estimate,rpe,rpeReports,previousWeight,previousEstimate,weightChange:currentComplete&&previousComplete&&weight!==null&&previousWeight!==null?workoutMetricDifference(weight,previousWeight):null,estimateChange:currentComplete&&previousComplete&&estimate!==null&&previousEstimate!==null?workoutMetricDifference(estimate,previousEstimate):null,lastAt:points.at(-1)!.at}];
 }).sort((a,b)=>priority(a.exerciseId)-priority(b.exerciseId)||Date.parse(b.lastAt)-Date.parse(a.lastAt)||a.key.localeCompare(b.key));
 return {start,end:today,previousStart,previousEnd:shift(start,-1),workouts:period.length,priorWorkouts:previous.length,workoutChange:currentComplete&&previousComplete?period.length-previous.length:null,currentComplete,previousComplete,recordCount,cards,availableSessions:sessions.length};
}
