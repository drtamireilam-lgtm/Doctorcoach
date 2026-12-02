import {calendarDate,shiftCalendarDay} from './training-calendar.ts';
import {completedMuscleSessions} from './completed-muscle-map.ts';
import {hasExternalResistance} from './load-units.ts';
import {workoutSection} from './workout-sections.ts';
import {performedCardioSeconds,cardioActivity} from './cardio.ts';
import {TrainingError,type TrainingSession,type PlanItem} from './training.ts';
import {inputRecord} from './care.ts';
import type {WellnessRecord} from './wellness.ts';
export type GoalKind='strength'|'workouts'|'duration'|'distance'|'rom';
export type GoalSelector={exerciseId?:string;activityId?:string;region?:string;episodeId?:string;side?:string;motion?:string;response?:string};
export type PersonalGoal={id:string;kind:GoalKind;selector:GoalSelector;target:number;startDay:string;endDay:string;status:'active'|'proposed'|'archived';version:number;shared:boolean;programId:string|null;shareAvailable:boolean};
export type GoalProgress={current:number|null;percent:number|null;milestone:number|null;achievementDay:string|null;latestDay:string|null;state:'pending'|'archived'|'upcoming'|'no-data'|'in-progress'|'achieved'|'ended';partial:boolean};
export type GoalView=PersonalGoal&{progress:GoalProgress};
export type GoalChoice={key:string;label:string;labelEn?:string;selector:GoalSelector};
export type GoalBundle={ownerId:string;today:string;goals:GoalView[];strength:GoalChoice[];rom:GoalChoice[];canCreate:boolean;coach:boolean};
export const goalKinds=['strength','workouts','duration','distance','rom'] as const;
export const goalLimit=20;
export const resistanceGoalItem=(i:PlanItem)=>i.unit==='reps'&&!i.cardio&&!i.exerciseId.startsWith('cardio:')&&workoutSection(i)==='main'&&hasExternalResistance(i)&&(!i.customExercise||i.customExercise.kind==='רגיל');
export function goalDates(start:unknown,end:unknown,today:string){
 const startDay=calendarDate(start),endDay=calendarDate(end);
 if(startDay<shiftCalendarDay(today,-365)||startDay>shiftCalendarDay(today,365)||endDay<today||endDay<startDay||endDay>shiftCalendarDay(startDay,365)||endDay>shiftCalendarDay(today,365))throw new TrainingError('בחרו תקופה של עד שנה, עם תאריך יעד מהיום ועד שנה קדימה.');
 return {startDay,endDay};
}
export function goalTarget(kind:GoalKind,value:unknown){
 const max={strength:1000,workouts:730,duration:1440,distance:1000000,rom:360}[kind];
 if(typeof value!=='number'||!Number.isFinite(value)||value<=0||value>max||(kind==='workouts'&&!Number.isInteger(value)))throw new TrainingError('ערך יעד לא תקין.');
 return value;
}
export function parseGoal(input:unknown,today:string){
 const p=inputRecord(input);const kind=p.kind as GoalKind;
 if(!goalKinds.includes(kind))throw new TrainingError('בחרו סוג יעד.');
 return {kind,target:goalTarget(kind,p.target),...goalDates(p.startDay,p.endDay,today),choice:typeof p.choice==='string'?p.choice:'',id:p.id};
}
export function romSelector(r:WellnessRecord):GoalSelector{return {region:String(r.data.region??''),episodeId:String(r.data.episodeId??''),side:String(r.data.side??''),motion:String(r.data.motion??''),response:String(r.data.response??'')};}
export const selectorKey=(s:GoalSelector)=>JSON.stringify(s);
export const cardioChoices=(kind:'duration'|'distance')=>Object.values(importedCardio).filter(a=>kind==='duration'||a.metrics.includes('distanceMeters')).map(a=>({key:a.id,label:a.name,labelEn:a.nameEn,selector:{activityId:a.id}}));
import {cardioActivities as importedCardio} from './cardio.ts';
const number=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
export function goalProgress(g:PersonalGoal,history:readonly TrainingSession[],measurements:readonly WellnessRecord[],today:string,partial=false,now=new Date().toISOString()):GoalProgress{
 const blank={current:null,percent:null,milestone:null,achievementDay:null,latestDay:null,partial};
 if(g.status==='proposed')return {...blank,state:'pending'};
 if(g.status==='archived')return {...blank,state:'archived'};
 if(today<g.startDay)return {...blank,state:'upcoming'};
 const end=today<g.endDay?today:g.endDay,points:{day:string;value:number}[]=[];
 if(g.kind==='rom'){
  for(const r of measurements){if(r.kind==='rehab'&&r.day>=g.startDay&&r.day<=end&&selectorKey(romSelector(r))===selectorKey(g.selector)&&number(r.data.rom)&&Number(r.data.rom)<=360)points.push({day:r.day,value:Number(r.data.rom)});}
 }else{
  let count=0;
  const sessions=completedMuscleSessions(history).slice().reverse();
  for(const {session:s,day} of sessions){
   const at=s.retrospective?s.retrospective.performedAt:s.finishedAt;
   if(day<g.startDay||day>end||at&&(!Number.isFinite(Date.parse(at))||Date.parse(at)>Date.parse(now))||!s.retrospective&&!s.finishedAt||g.shared&&(s.planMode!=='coached'||s.programId!==g.programId||s.retrospective?.source==='free'))continue;
   if(g.kind==='workouts'){
    const actual=s.items.some(i=>g.shared?resistanceGoalItem(i)&&i.results.some(r=>r.done===true):i.cardio?i.cardioResult?.status==='completed':i.results.some(r=>r.done===true));
    if(actual)points.push({day,value:++count});continue;
   }
   for(const i of s.items){
    if(g.kind==='strength'&&i.exerciseId===g.selector.exerciseId&&resistanceGoalItem(i)&&(i.side??'both')==='both'){
     for(const r of i.results)if(r.done===true&&number(r.weight)&&r.weight!>0&&number(r.amount)&&r.amount!>=1)points.push({day,value:r.weight!});
    }else if((g.kind==='duration'||g.kind==='distance')&&i.cardio&&i.cardio.activityId===g.selector.activityId&&cardioActivity(i.cardio.activityId)&&i.cardioResult?.status==='completed'){
     const v=g.kind==='duration'?performedCardioSeconds(i.cardioResult):i.cardioResult.metrics.distanceMeters;
     if(number(v))points.push({day,value:g.kind==='duration'?v!/60:v!});
    }
   }
  }
 }
 // ROM tracks the latest saved observation, not the highest angle ever recorded.
 // Same-day conflicting measurements are not ordered by an invented time.
 points.sort((a,b)=>a.day.localeCompare(b.day));
 const latestDay=points.at(-1)?.day??null;
 let current:number|null=g.kind==='workouts'?points.at(-1)?.value??(partial?null:0):g.kind==='rom'?(points.length&&new Set(points.filter(p=>p.day===latestDay).map(p=>p.value)).size===1?points.at(-1)!.value:null):points.length?Math.max(...points.map(p=>p.value)):null;
 if(g.kind==='rom'&&partial)current=null;
 const achievementDay=current!==null&&current>=g.target?(g.kind==='rom'?latestDay:points.find(p=>p.value>=g.target)?.day??null):null;
 const percent=current===null?null:Math.min(100,current/g.target*100),milestone=percent===null?null:Math.floor(percent/25)*25;
 return {current,percent,milestone,achievementDay,latestDay,partial,state:achievementDay?'achieved':today>g.endDay?'ended':current===null?'no-data':'in-progress'};
}
