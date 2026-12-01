import type {SessionExercise,TrainingSession} from './training.ts';
import {workoutNavigationTargets,workoutExerciseAnchor,workoutSetAnchor,workoutWarmupAnchor} from './workout-navigation.ts';
import {workoutProgress} from './workout-progress.ts';

export const workoutGuideRestAnchor='workout-rest-timer';
export const workoutGuideFinishAnchor='workout-finish-card';
export type WorkoutGuideTarget={kind:'warmup'|'set'|'cardio';item:SessionExercise;index:number;anchor:string};
export type WorkoutGuideState={phase:'record'|'continue'|'finish'|'review';target:WorkoutGuideTarget|null;hasRecorded:boolean;canFinish:boolean};
/** Use server-confirmed results, never a draft, a suggested value, or timer elapsed time. */
export function workoutGuideState(session:TrainingSession):WorkoutGuideState{
 const {items}=workoutNavigationTargets(session);
 const progress=workoutProgress(session);
 const canFinish=session.completedSets>0||progress.cardioCompleted>0;
 const hasRecorded=canFinish||items.some(item=>item.warmupResults?.some(set=>set.done));
 let target:WorkoutGuideTarget|null=null;
 if(!progress.allComplete)for(const item of items){
  const anchor=workoutExerciseAnchor(session.id,item);
  if(item.cardio){
   if(item.cardioResult?.status!=='completed'){target={kind:'cardio',item,index:0,anchor};break;}
   continue;
  }
  const index=item.results.findIndex(set=>!set.done);
  if(index<0)continue;
  const warmup=item.warmupResults?.findIndex(set=>!set.done)??-1;
  // After a working set is recorded, don't send the user backwards to an optional unsaved warm-up.
  if(warmup>=0&&!item.results.some(set=>set.done)){target={kind:'warmup',item,index:warmup,anchor:workoutWarmupAnchor(session.id,item,warmup)};break;}
  target={kind:'set',item,index,anchor:workoutSetAnchor(session.id,item,index)};break;
 }
 return {phase:progress.allComplete&&canFinish?'finish':!target?'review':hasRecorded?'continue':'record',target,hasRecorded,canFinish};
}
export function workoutGuideVisibility(stored:unknown,completedWorkouts:number){return stored==='show'||stored!=='hide'&&completedWorkouts===0;}
