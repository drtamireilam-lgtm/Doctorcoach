'use client';
import type {TrainingSession,SessionExercise} from '../lib/training';
import {workoutNavigationTargets,workoutExerciseAnchor,workoutSetAnchor,revealWorkoutTarget} from '../lib/workout-navigation';
import {workoutGuideState,workoutGuideFinishAnchor} from '../lib/first-workout-guide';
import {Localize} from './language-provider';
export function NextWorkoutSet({session,busy}:{session:TrainingSession;busy:boolean}){
 const {target,canFinish}=workoutGuideState(session);
 return <Localize><section className="panel next-workout-set" aria-label="המשך האימון"><div role="status">{target?<><strong>הפעולה הבאה באימון</strong><p><span data-no-translate>{target.item.name}</span>{target.kind!=='cardio'&&<> · {target.kind==='warmup'?'חימום':'סט'} {target.index+1}</>}</p></>:<><strong>{canFinish?'אפשר לסכם את האימון':'בדקו את הפעילויות באימון'}</strong><p>רק הביצועים שנשמרו ייכללו בסיכום.</p></>}</div>{(target||canFinish)&&<button className="button primary" disabled={busy} onClick={()=>revealWorkoutTarget(target?.anchor??workoutGuideFinishAnchor)}>{target?'להמשך האימון':'לכפתור סיום האימון'}</button>}</section></Localize>;
}
export function ExerciseJumpLinks({session,item,busy}:{session:TrainingSession;item:SessionExercise;busy:boolean}){
 const {items}=workoutNavigationTargets(session),index=items.indexOf(item),previous=items[index-1],next=items[index+1];
 return <Localize><nav className="exercise-jump-links" aria-label="מעבר בין תרגילים">{previous&&<button type="button" className="button secondary" disabled={busy} onClick={()=>revealWorkoutTarget(workoutExerciseAnchor(session.id,previous))}>לתרגיל הקודם: <span data-no-translate>{previous.name}</span></button>}{next&&<button type="button" className="button secondary" disabled={busy} onClick={()=>revealWorkoutTarget(workoutExerciseAnchor(session.id,next))}>לתרגיל הבא: <span data-no-translate>{next.name}</span></button>}</nav></Localize>;
}
