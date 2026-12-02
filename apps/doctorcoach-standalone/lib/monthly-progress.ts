import {TrainingError,type TrainingSession} from './training.ts';
import {israelDay} from './workout-context.ts';
import {hasExternalResistance} from './load-units.ts';
import {workoutSection} from './workout-sections.ts';
import {completedMuscleSessions} from './completed-muscle-map.ts';
import {isRecordedRpe} from './effort.ts';
export type MonthWindow={start:string;end:string;days:number}; // end exclusive
export type MonthMetrics={window:MonthWindow;complete:boolean;workouts:number;workingSets:number;volumeKg:number|null;quantifiedSets:number;effortReports:number};
export type MonthlyReport={ownerId:string;month:string;current:MonthMetrics;previous:MonthMetrics;changes:{workouts:number|null;sets:number|null;volumeKg:number|null}};
const shift=(day:string,n:number)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const days=(start:string,end:string)=>(Date.parse(end)-Date.parse(start))/86400000;
const monthShift=(month:string,n:number)=>{const d=new Date(month+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,10);};
export function monthWindows(month:unknown,now=new Date()){
 const today=israelDay(now.toISOString()),currentMonth=today.slice(0,7),chosen=month===undefined||month===null?currentMonth:month;
 if(typeof chosen!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(chosen)||chosen<'1900-01'||chosen>currentMonth)throw new TrainingError('בחרו חודש תקין שאינו בעתיד.');
 const start=chosen+'-01',next=monthShift(chosen,1),end=chosen===currentMonth?shift(today,1):next;
 const preceding=monthShift(chosen,-1),priorEnd=chosen===currentMonth?shift(preceding,Math.min(days(start,end),days(preceding,start))):start;
 return {month:chosen,current:{start,end,days:days(start,end)},previous:{start:preceding,end:priorEnd,days:days(preceding,priorEnd)}};
}
/** Recorded activity, not effort prescription or body-composition inference. */
export function monthMetrics(history:TrainingSession[],window:MonthWindow,complete=true):MonthMetrics{
 const sessions=completedMuscleSessions(history).filter(x=>x.day>=window.start&&x.day<window.end);
 let workingSets=0,volume=0,quantifiedSets=0,effortReports=0;
 for(const {session} of sessions)for(const item of session.items){
  if(item.cardio||workoutSection(item)!=='main')continue;
  for(const set of item.results){
   if(!set.done)continue;workingSets++;
   if(isRecordedRpe(set.actualRpe))effortReports++;
   if(item.unit==='reps'&&hasExternalResistance(item)&&typeof set.weight==='number'&&Number.isFinite(set.weight)&&set.weight>=0&&set.weight<=1000&&typeof set.amount==='number'&&Number.isInteger(set.amount)&&set.amount>=1&&set.amount<=100){quantifiedSets++;volume+=set.weight*set.amount;}
  }
 }
 return {window,complete,workouts:sessions.length,workingSets,volumeKg:quantifiedSets?Math.round(volume*100)/100:null,quantifiedSets,effortReports};
}
export function monthlyComparison(ownerId:string,month:string,current:MonthMetrics,previous:MonthMetrics):MonthlyReport{
 const comparable=current.complete&&previous.complete&&current.window.days===previous.window.days;
 // Only claim a volume difference when every recorded working set on both sides is quantified.
 const volumeComparable=comparable&&current.quantifiedSets===current.workingSets&&previous.quantifiedSets===previous.workingSets&&current.volumeKg!==null&&previous.volumeKg!==null;
 return {ownerId,month,current,previous,changes:{workouts:comparable?current.workouts-previous.workouts:null,sets:comparable?current.workingSets-previous.workingSets:null,volumeKg:volumeComparable?Math.round((current.volumeKg!-previous.volumeKg!)*100)/100:null}};
}
