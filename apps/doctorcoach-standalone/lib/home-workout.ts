import {assignedDays,workoutDayId} from './workout-days.ts';
import {nextAssignedWorkout,type WorkoutChoiceMode} from './workout-choice.ts';
import type {PlanItem,TrainingSession} from './training.ts';

// Never choose a flexible/self-training day on the trainee's behalf.
export function homeWorkoutPreview(plan:PlanItem[],history:TrainingSession[],mode:'self'|'coached',choice:WorkoutChoiceMode,programId:string|null){
 const days=assignedDays(plan);
 const day=days.length===1?days[0]:mode==='coached'&&choice==='fixed'?nextAssignedWorkout(plan,history,programId):undefined;
 const items=day?plan.filter(item=>workoutDayId(item)===day):[];
 return {day,days:days.length,exercises:items.length,sets:items.reduce((sum,item)=>sum+(item.cardio?0:item.sets),0)};
}

/** Preview only the explicitly selected or deterministically assigned workout. */
export function todayWorkoutItems(plan:PlanItem[],history:TrainingSession[],mode:'self'|'coached',choice:WorkoutChoiceMode,programId:string|null,active:TrainingSession|null|undefined){
 const preview=homeWorkoutPreview(plan,history,mode,choice,programId);
 if(active)return {kind:'active' as const,day:active.items[0]?workoutDayId(active.items[0]):undefined,days:preview.days,items:active.items,sets:active.plannedSets};
 const items=preview.day?plan.filter(item=>workoutDayId(item)===preview.day):[];
 return {kind:preview.day?'ready' as const:preview.days?'choose' as const:'empty' as const,day:preview.day,days:preview.days,items,sets:preview.sets};
}
