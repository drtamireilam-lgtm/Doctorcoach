import {workoutOrder} from './workout-order.ts';
import {assignedDays,workoutDayId} from './workout-days.ts';
import type {PlanItem,TrainingSession} from './training.ts';
export type WorkoutChoiceMode='fixed'|'flexible';
export type WorkoutPreference={mode:WorkoutChoiceMode;version:number};
// Only completed sessions from this exact assignment advance the fixed sequence.
export function nextAssignedWorkout(items:PlanItem[],history:TrainingSession[],programId:string|null):string|undefined {
 const days=assignedDays(items);
 if(days.length<2)return days[0];
 const completed=history.filter(s=>s.status==='completed'&&s.planMode==='coached'&&s.programId===programId&&s.items.length);
 const {entries,ambiguous}=workoutOrder(completed);
 const latest=entries[0];
 if(!latest)return days[0];
 const nextAfter=(s:TrainingSession)=>days[(days.indexOf(workoutDayId(s.items[0]))+1)%days.length];
 const next=nextAfter(latest.session);
 // Only a tied finish, an untimed workout on the latest date or a missing
 // date could change the next slot. Earlier known times cannot be last.
 if(ambiguous&&entries.some(({day,ms,session})=>
  (!day||(day===latest.day&&(ms===null||ms===latest.ms)))&&nextAfter(session)!==next
 ))return undefined;
 return next;
}
export function startWorkoutChoice(mode:WorkoutChoiceMode,days:string[],fixedDay:string|undefined,chosen:string|undefined){
 if(mode==='fixed'&&fixedDay)return days.includes(fixedDay)?fixedDay:days[0];
 return chosen&&days.includes(chosen)?chosen:undefined;
}
