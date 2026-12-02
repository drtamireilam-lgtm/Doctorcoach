import {quickDoseBlocked,quickDosePatch,type QuickDoseField} from './program-quick-dose.ts';
import {programDosePatch} from './import-source.ts';
import {planItemKey,workoutDayId} from './workout-days.ts';
import {workoutSection} from './workout-sections.ts';
import {TrainingError,type PlanItem} from './training.ts';
export function batchDoseEligible(i:PlanItem,dayId:string,field:QuickDoseField){return workoutDayId(i)===dayId&&workoutSection(i)==='main'&&i.unit==='reps'&&!i.cardio&&!quickDoseBlocked(i,field);}
export function batchProgramDose(items:PlanItem[],dayId:string,keys:string[],field:QuickDoseField,value:string){
 const selected=new Set(keys);
 if(!selected.size||!['sets','reps','rest','effort'].includes(field)||keys.length!==selected.size||items.filter(i=>selected.has(planItemKey(i))).length!==selected.size)throw new TrainingError('בחרו תרגילים תקינים לעריכה.');
 // Validate every selected row before returning any edit; preserve per-set fields.
 return items.map(i=>{if(!selected.has(planItemKey(i)))return i;if(!batchDoseEligible(i,dayId,field))throw new TrainingError('יש לערוך את התרגיל הזה בנפרד.');const patch=quickDosePatch(field==='effort'?{...i,effortScale:'rpe'}:i,field,value);return {...i,...programDosePatch(i,patch)};});
}
