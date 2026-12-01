'use client';
import {useLanguage} from './language-provider';
import type {TrainingController} from '../hooks/use-training';
import {todayWorkoutItems} from '../lib/home-workout';
import {planItemKey,workoutDayLabel} from '../lib/workout-days';
import {planExerciseName} from '../lib/custom-exercise-types';

export function TodayWorkoutPreview({controller,exerciseName}:{controller:TrainingController;exerciseName:(id:string)=>string|undefined}){
 const english=useLanguage().language==='en',t=(he:string,en:string)=>english?en:he;
 if(!controller.access?.canStart)return null;
 const preview=todayWorkoutItems(controller.plan,controller.feed.history,controller.access.mode,controller.workoutPreference.mode,controller.access.programId??null,controller.feed.active);
 if(preview.kind==='empty')return null;
 const day=preview.day?(controller.access.mode==='self'?controller.split?.days.find(d=>d.id===preview.day)?.label:undefined)??(english?'Workout '+preview.day:workoutDayLabel(preview.day)):null;
 return <section className="dc-today-workout" data-today-workout={preview.kind} data-no-translate aria-label={t('האימון הבא שלי','My next workout')}>
  <div className="dc-today-title"><strong>{preview.kind==='active'?t('האימון הפעיל','Workout in progress'):preview.kind==='choose'?t('בחרו את האימון הבא','Choose your next workout'):t('האימון הבא שלך','Your next workout')}</strong>{day&&<span>{day}</span>}</div>
  {preview.kind==='choose'?<p>{preview.days} {t('ימי אימון לבחירה במסך ההתחלה','workout days to choose from on the start screen')}</p>:<>
   <p>{preview.items.length} {t('תרגילים','exercises')} · {preview.sets} {t('סטים של התנגדות','resistance sets')}</p>
   <ol className="dc-today-exercises">{preview.items.slice(0,3).map(item=><li key={planItemKey(item)}><span>{planExerciseName(item,exerciseName(item.exerciseId))}</span>{!item.cardio&&<small>{item.sets} {t('סטים','sets')}</small>}</li>)}</ol>
   {preview.items.length>3&&<details><summary>{t('עוד','Show')} {preview.items.length-3} {t('תרגילים','more exercises')}</summary><ol className="dc-today-exercises" start={4}>{preview.items.slice(3).map(item=><li key={planItemKey(item)}><span>{planExerciseName(item,exerciseName(item.exerciseId))}</span>{!item.cardio&&<small>{item.sets} {t('סטים','sets')}</small>}</li>)}</ol></details>}
  </>}
 </section>;
}
