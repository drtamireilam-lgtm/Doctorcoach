import {performedCardioSeconds,reportedCardioMinutes} from './cardio.ts';
import {hasTotalLoad,hasExternalResistance} from './load-units.ts';
import {TrainingError,type TrainingSession,type SessionExercise} from './training.ts';
import {setEstimated1RM} from './set-load.ts';
import {workoutDayId} from './workout-days.ts';
import {workoutSection} from './workout-sections.ts';
export type FinishFeedback={effort:number|null;note:string};
export function finishFeedback(value:unknown):FinishFeedback|null{
 if(value==null)return null;
 if(typeof value!=='object'||Array.isArray(value))throw new TrainingError('סיכום האימון אינו תקין.');
 const {effort=null,note=''}=value as Record<string,unknown>;
 if(effort!==null&&(typeof effort!=='number'||!Number.isFinite(effort)||effort<1||effort>10||!Number.isInteger(effort*2)))throw new TrainingError('המאמץ הכללי צריך להיות בין 1 ל־10.');
 if(typeof note!=='string'||note.length>500)throw new TrainingError('ההערה מוגבלת ל־500 תווים.');
 return {effort,note:note.trim()};
}
type WorkoutMetric='weight'|'reps'|'estimate';
export type WorkoutRecord={metric:Exclude<WorkoutMetric,'reps'>;current:number;previousBest:number;difference:number};
const validAmount=(value:number|null|undefined):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>0;
const validWeight=(value:number|null|undefined):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const maxOrNull=(values:number[])=>values.length?Math.max(...values):null;
export function workoutMetricDifference(current:number,prior:number){return Math.round((current-prior)*10000)/10000;}
function metrics(item:SessionExercise){
 const sets=item.results.filter(s=>s.done),amounts=sets.flatMap(s=>validAmount(s.amount)?[s.amount]:[]);
 const reps=item.unit==='reps'?maxOrNull(amounts):null;
 const weighted=item.unit==='reps'&&hasExternalResistance(item);
 const weights=hasTotalLoad(item)?sets.flatMap(s=>validWeight(s.weight)&&validAmount(s.amount)?[s.weight]:[]):[];
 const estimates=(weighted?sets:[]).map(s=>setEstimated1RM(s,item.unit)).filter((n):n is number=>n!==null&&Number.isFinite(n));
 return {weight:maxOrNull(weights),reps,estimate:maxOrNull(estimates)};
}
function sameWorkoutExercise(current:SessionExercise,prior:SessionExercise){
 return !prior.cardio&&prior.exerciseId===current.exerciseId&&(prior.occurrenceId??`${prior.dayId??'1'}:${prior.exerciseId}`)===(current.occurrenceId??`${current.dayId??'1'}:${current.exerciseId}`)&&prior.unit===current.unit&&workoutDayId(prior)===workoutDayId(current)&&prior.side===current.side&&(prior.load?.basis??'total')===(current.load?.basis??'total')&&workoutSection(prior)==='main'&&prior.results.some(r=>r.done);
}
export function workoutFinishSummary(session:TrainingSession,history:TrainingSession[]){
 const completed=session.items.filter(i=>!i.cardio&&i.results.some(s=>s.done));
 const start=Date.parse(session.startedAt);
 const previous=[...history].filter(s=>s.id!==session.id&&s.status==='completed'&&s.planMode===session.planMode&&s.programId===session.programId&&s.finishedAt&&Date.parse(s.finishedAt)<=start).sort((a,b)=>Date.parse(b.finishedAt!)-Date.parse(a.finishedAt!));
 const comparisons=completed.filter(item=>workoutSection(item)==='main').map(item=>{
  const matches=previous.flatMap(s=>{const match=s.items.find(i=>sameWorkoutExercise(item,i));return match?[{session:s,metrics:metrics(match)}]:[]});
  const current=metrics(item),prior=matches[0]?.metrics??null;
  const records:WorkoutRecord[]=[];
  for(const metric of ['weight','estimate'] as const){
   if(item.unit!=='reps'||!hasExternalResistance(item))continue;
   const value=current[metric],previousBest=maxOrNull(matches.flatMap(m=>validAmount(m.metrics[metric])?[m.metrics[metric]]:[]));
   if(value!==null&&previousBest!==null&&workoutMetricDifference(value,previousBest)>0)records.push({metric,current:value,previousBest,difference:workoutMetricDifference(value,previousBest)});
  }
  return {name:item.name,current,prior,previousAt:matches[0]?.session.finishedAt??null,records,assisted:item.exerciseId==='assisted-pull-up'};
 });
 const recordCount=comparisons.reduce((sum,row)=>sum+row.records.length,0);
 const comparedExercises=comparisons.filter(row=>row.prior&&(['weight','reps','estimate'] as const).some(key=>row.current[key]!==null&&row.prior![key]!==null)).length;
 const cardioItems=session.items.filter(i=>i.cardio&&i.cardioResult?.status==='completed');
 const volumeItems=completed.filter(i=>workoutSection(i)==='main');
 const volumeSets=volumeItems.filter(i=>i.unit==='reps'&&hasExternalResistance(i)).flatMap(i=>i.results.flatMap(s=>s.done&&s.weight!==null&&s.amount!==null?[{...s,weight:s.weight,amount:s.amount}]:[]));
 const volumeKg=volumeSets.length?Math.round(volumeSets.reduce((n,s)=>n+s.weight*s.amount,0)*10000)/10000:null;
 const volumeExcludedSets=volumeItems.filter(i=>i.unit!=='reps'||!hasExternalResistance(i)).reduce((n,i)=>n+i.results.filter(s=>s.done).length,0);
 const cardio={completed:cardioItems.length,minutes:reportedCardioMinutes(cardioItems),distanceMeters:cardioItems.some(i=>i.cardioResult!.metrics.distanceMeters!==undefined)?cardioItems.reduce((n,i)=>n+(i.cardioResult!.metrics.distanceMeters??0),0):null};
 return {exercises:completed.length+cardio.completed,strengthExercises:completed.length,completedExercises:completed.filter(i=>i.results.length>0&&i.results.every(r=>r.done)).length+cardio.completed,cardio,sets:completed.reduce((sum,i)=>sum+i.results.filter(s=>s.done).length,0),comparisons,recordCount,comparedExercises,volumeKg,volumeExcludedSets};
}
