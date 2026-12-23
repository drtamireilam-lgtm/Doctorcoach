/** Only route/dirty metadata is retained here, never unsaved set values. */
export function workoutNavigation(){
 let current='',dirty=false;
 return {
  setDirty(value:boolean){dirty=value;},
  // A library card can be open in memory while the URL still says #library.
  accept(target:string,confirmLeave:()=>boolean,closingExercise=false){
   if(dirty&&(closingExercise||target!==current)&&!confirmLeave())return false;
   current=target;return true;
  },
  current(){return current;},
 };
}

import type {TrainingSession,SessionExercise} from './training.ts';
import {workoutSection} from './workout-sections.ts';
import {planItemKey} from './workout-days.ts';
export const workoutExerciseAnchor=(sessionId:string,item:SessionExercise)=>`workout-exercise-${encodeURIComponent(sessionId)}-${encodeURIComponent(planItemKey(item))}`;
export const workoutSetAnchor=(sessionId:string,item:SessionExercise,index:number)=>`${workoutExerciseAnchor(sessionId,item)}-set-${index}`;
export const workoutWarmupAnchor=(sessionId:string,item:SessionExercise,index:number)=>`${workoutExerciseAnchor(sessionId,item)}-warmup-${index}`;
export const workoutToolAnchor=(sessionId:string,item:SessionExercise,tool:'demo'|'pain')=>`${workoutExerciseAnchor(sessionId,item)}-${tool}`;
export function workoutNavigationTargets(session:TrainingSession){
 const items=[...session.items.filter(item=>workoutSection(item)!=='main'),...session.items.filter(item=>workoutSection(item)==='main')];
 const pending=items.map(item=>({item,index:item.results.findIndex(set=>!set.done)})).find(target=>target.index>=0)??null;
 return {items,pending};
}
/** Explicit navigation only: reveal a collapsed exercise, then focus without editing any field. */
export function revealWorkoutTarget(id:string,doc:Pick<Document,'getElementById'>=document,schedule:(callback:()=>void)=>void=requestAnimationFrame){
 const target=doc.getElementById(id);if(!target)return false;
 const exercise=target.closest('.exercise-disclosure');
 const toggle=exercise?.querySelector<HTMLButtonElement>('.exercise-disclosure-toggle');
 if(toggle?.getAttribute('aria-expanded')==='false')toggle.click();
 schedule(()=>{if(!target.isConnected)return;target.focus({preventScroll:true});target.scrollIntoView({behavior:'smooth',block:'start'});});
 return true;
}

/** Open the existing exercise tool and focus it. No save/complete button is invoked. */
export function revealWorkoutTool(id:string,tool:'demo'|'pain',doc:Pick<Document,'getElementById'>=document,schedule:(callback:()=>void)=>void=requestAnimationFrame){
 const target=doc.getElementById(id);if(!target)return false;
 const toggle=target.closest('.exercise-disclosure')?.querySelector<HTMLButtonElement>('.exercise-disclosure-toggle');
 if(toggle?.getAttribute('aria-expanded')==='false')toggle.click();
 if(tool==='demo'){
  (target as HTMLDetailsElement).open=true;
  const demo=target.querySelector<HTMLDetailsElement>('details.workout-demo');if(demo)demo.open=true;
 }else{
  const opener=target.querySelector<HTMLButtonElement>('button[aria-expanded]');
  if(opener?.getAttribute('aria-expanded')==='false')opener.click();
 }
 schedule(()=>{if(!target.isConnected)return;target.focus({preventScroll:true});target.scrollIntoView({behavior:'smooth',block:'start'});});
 return true;
}
