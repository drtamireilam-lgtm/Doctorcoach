import {workoutHistoryBefore} from './workout-order.ts';
import {exerciseOccurrenceKey,type SessionExercise,type TrainingSession} from './training.ts';
import {workoutDayId} from './workout-days.ts';
import {workoutSection} from './workout-sections.ts';
// Keep matches scoped to one workspace snapshot. Repeated exercises can
// have different occurrences, load bases and sides in the same workout.
export function previousSetLookup(active:TrainingSession,history:TrainingSession[]){
 const matching=workoutHistoryBefore(active,history);
 const matches=new Map<SessionExercise,SessionExercise|null>();
 return (item:SessionExercise,index:number)=>{
  if(!matches.has(item)){
   const {entries,orderUnknown}=matching(i=>i.exerciseId===item.exerciseId&&exerciseOccurrenceKey(i)===exerciseOccurrenceKey(item)&&i.unit===item.unit&&workoutDayId(i)===workoutDayId(item)&&i.load?.basis===item.load?.basis&&i.side===item.side&&workoutSection(i)===workoutSection(item));
   matches.set(item,orderUnknown?null:entries[0]?.item??null);
  }
  const set=matches.get(item)?.results[index];
  return set?.done?set:null;
 };
}

export function previousSetPerformance(item:SessionExercise,index:number,active:TrainingSession,history:TrainingSession[]){
 return previousSetLookup(active,history)(item,index);
}
