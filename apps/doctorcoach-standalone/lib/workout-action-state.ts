import {workoutGuideState} from './first-workout-guide.ts';
import {workoutNavigationTargets} from './workout-navigation.ts';
import {previousSetPerformance} from './workout-experience.ts';
import {pendingSetLoadStatus} from './set-load.ts';
import {sessionOpeningLoad} from './session-opening-load.ts';
import {targetRpeForSet,type TrainingSession, type SetResult} from './training.ts';

/** The action overview reads the same persisted snapshot and recommendation engine as the existing set editor.
 * It never changes a set, releases a timer, or treats prefilled values as completed.
 */
export function workoutActionState(session:TrainingSession,history:TrainingSession[],unconfirmed=false,selectedStepKg?:number){
 const guide=workoutGuideState(session),target=guide.target,{items}=workoutNavigationTargets(session);
 if(!target)return {...guide,position:null,total:items.length,saved:null,previous:null,preceding:null,targetRpe:null,reference:null,reviewLoad:false};
 const {item,index,kind}=target;
 const saved=kind==='cardio'?null:kind==='warmup'?item.warmupResults?.[index]??null:item.results[index]??null;
 const previous=kind==='set'?previousSetPerformance(item,index,session,history):null;
 const earlier=kind==='set'&&index>0&&item.results[index-1]?.done?item.results[index-1]:null;
 // We display the persisted automatic value, not a new rounded number that may disagree
 // with the user's equipment selection. Manual values remain manual.
 let reviewLoad=false;
 let reference:null|{weight:number;source:'saved-automatic'|'opening'}=null;
 if(!unconfirmed&&kind==='set'&&saved&&saved.actualRpe==null){
  if(index>0&&saved.weightSource==='automatic'&&saved.weight!==null){
   // Zero is a deliberate continuous setting. Only absent choices allow a legacy grid.
   const assessment=pendingSetLoadStatus(item,index,session,{...saved,targetRpe:targetRpeForSet(item,index)},
    selectedStepKg??0,selectedStepKg===undefined?'unknown':'selected');
   reviewLoad=assessment.state==='review';
   if(assessment.state==='automatic')reference={weight:saved.weight,source:'saved-automatic'};
  }else if(index===0&&saved.weightSource!=='manual'){
   const proposal=sessionOpeningLoad(item,session,history);if(proposal.weight!==null)reference={weight:proposal.weight,source:'opening'};
  }
 }
 const recorded=(r:SetResult|null)=>r&&r.done?r:null;
 return {...guide,position:items.indexOf(item)+1,total:items.length,saved,previous:recorded(previous),preceding:recorded(earlier),targetRpe:kind==='set'?targetRpeForSet(item,index):null,reference,reviewLoad};
}
export type WorkoutActionState=ReturnType<typeof workoutActionState>;
