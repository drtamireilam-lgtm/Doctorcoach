import {currentWeek} from './care.ts';
import {shiftDay} from './weekly-progress.ts';
import {israelDay} from './workout-context.ts';
import {targetRpeForSet,type TrainingSession,type SessionExercise} from './training.ts';
import {workoutFinishSummary,workoutMetricDifference} from './workout-finish.ts';
import {workoutSection} from './workout-sections.ts';
import {hasExternalResistance} from './load-units.ts';
import {workoutDayId} from './workout-days.ts';
import {progressMuscleMap} from './progress-muscle-map.ts';

const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const score=(n:unknown,min=0):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=10;
const seriesKey=(s:TrainingSession,i:SessionExercise)=>JSON.stringify([s.planMode===undefined?'__unassigned-mode':s.planMode,s.programId===undefined?'__unassigned-program':s.programId,i.exerciseId,i.occurrenceId??workoutDayId(i)+':'+i.exerciseId,workoutDayId(i),i.side??null,i.load?.basis??'total']);
function weeklyLoads(sessions:TrainingSession[]){
 const groups=new Map<string,{name:string;exerciseId:string;weight:number}>();
 for(const s of sessions)for(const i of s.items){
  if(i.cardio||i.unit!=='reps'||workoutSection(i)!=='main'||!hasExternalResistance(i))continue;
  const weights=i.results.filter(r=>r.done&&positive(r.weight)&&positive(r.amount)).map(r=>r.weight!);
  if(!weights.length)continue;
  const key=seriesKey(s,i),weight=Math.max(...weights),old=groups.get(key);
  if(!old||weight>old.weight)groups.set(key,{name:i.name,exerciseId:i.exerciseId,weight});
 }
 return groups;
}
function reportedPain(sessions:TrainingSession[]){
 const values=sessions.map(s=>s.after).filter((v):v is number=>score(v));
 return {average:values.length?Math.round(values.reduce((n,v)=>n+v,0)/values.length*10)/10:null,count:values.length};
}
function effortCounts(sessions:TrainingSession[]){
 const result={above:0,matched:0,below:0,total:0};
 for(const s of sessions)for(const i of s.items){
  if(i.cardio||i.unit!=='reps'||workoutSection(i)!=='main')continue;
  i.results.forEach((r,index)=>{const target=targetRpeForSet(i,index);if(!r.done||!score(r.actualRpe,1)||!score(target,1))return;result.total++;result[r.actualRpe!>target?'above':r.actualRpe!<target?'below':'matched']++;});
 }
 return result;
}
/** Calendar-week narrative; matched weekdays, known data and compatible exercise slots only. */
export function weeklySmartSummary(sessions:TrainingSession[],week:string,planned:number|null,olderBaselineTruncated:boolean,now=new Date()){
 const today=israelDay(now.toISOString()),partial=week===currentWeek(now),end=partial?today:shiftDay(week,6),previousStart=shiftDay(week,-7),previousEnd=shiftDay(end,-7);
 const unique=new Map<string,TrainingSession>();
 for(const s of sessions){const old=unique.get(s.id);if(!old||s.version>old.version)unique.set(s.id,s);}
 const known=[...unique.values()].filter(s=>s.status==='completed'&&typeof s.finishedAt==='string'&&Number.isFinite(Date.parse(s.finishedAt))&&Date.parse(s.finishedAt)<=now.getTime());
 const day=(s:TrainingSession)=>israelDay(s.finishedAt!);
 const current=known.filter(s=>day(s)>=week&&day(s)<=end),previous=known.filter(s=>day(s)>=previousStart&&day(s)<=previousEnd);
 const currentLoads=weeklyLoads(current),previousLoads=weeklyLoads(previous);
 const comparisons=[...currentLoads].flatMap(([key,v])=>{const prior=previousLoads.get(key);return prior?[{...v,prior:prior.weight,change:workoutMetricDifference(v.weight,prior.weight)}]:[];});
 const higher=comparisons.filter(v=>v.change>0),lower=comparisons.filter(v=>v.change<0);
 const highlight=[...higher].sort((a,b)=>b.change-a.change||a.exerciseId.localeCompare(b.exerciseId))[0]??null;
 const recordCount=current.reduce((sum,s)=>sum+workoutFinishSummary(s,known).recordCount,0);
 const map=progressMuscleMap(known,{start:week,end},{start:previousStart,end:previousEnd},true,true);
 const groups=map.groups.filter(g=>g.counts.primary>0).sort((a,b)=>b.counts.primary-a.counts.primary||a.id.localeCompare(b.id)).slice(0,3).map(g=>({id:g.id,he:g.he,en:g.en,sets:g.counts.primary}));
 return {week,end,previousStart,previousEnd,partial,workouts:current.length,previousWorkouts:previous.length,planned,recordCount,olderBaselineTruncated,load:{compared:comparisons.length,higher:higher.length,lower:lower.length,highlight},muscles:{groups,mappedSets:map.current.mappedSets,unmappedSets:map.current.unmappedSets},effort:effortCounts(current),previousEffort:effortCounts(previous),pain:reportedPain(current),previousPain:reportedPain(previous)};
}
export type WeeklySmartSummary=ReturnType<typeof weeklySmartSummary>;
export type NextWeeklyGoal={week:string;planned:number|null;version:number};
