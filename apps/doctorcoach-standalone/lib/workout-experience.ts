import {workoutHistoryBefore} from './workout-order.ts';
import {exerciseOccurrenceKey,type SessionExercise,type TrainingSession} from './training.ts';
import {workoutDayId} from './workout-days.ts';
import {workoutSection} from './workout-sections.ts';
export function previousSetPerformance(item:SessionExercise,index:number,active:TrainingSession,history:TrainingSession[]){
 const matching=workoutHistoryBefore(active,history);
 const {entries,orderUnknown}=matching(i=>i.exerciseId===item.exerciseId&&exerciseOccurrenceKey(i)===exerciseOccurrenceKey(item)&&i.unit===item.unit&&workoutDayId(i)===workoutDayId(item)&&i.load?.basis===item.load?.basis&&i.side===item.side&&workoutSection(i)===workoutSection(item));
 const set=entries[0]?.item.results[index];
 return !orderUnknown&&set?.done?set:null;
}
