'use client';
import {Activity,Dumbbell,CheckCircle2,ClipboardCheck} from 'lucide-react';
import type {WorkoutActionState} from '../lib/workout-action-state';
import type {SetResult} from '../lib/training';
import {effortName,effortValue} from '../lib/effort';
import {fromKg} from '../lib/load-units';
import {useLoadUnit} from './load-unit-picker';
import {useLanguage} from './language-provider';

export function WorkoutActionSnapshot({state,unconfirmed,exerciseName}:{state:WorkoutActionState;unconfirmed:boolean;exerciseName?:string}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,unit=useLoadUnit(),target=state.target;
 const number=(n:number|null|undefined)=>n==null||!Number.isFinite(n)?'—':new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:4}).format(n);
 if(!target)return <div className="dc-workout-action-snapshot dc-workout-action-complete" data-workout-action-kind="review"><CheckCircle2 size={25}/><div><strong>{state.canFinish?t('מוכנים לסיכום האימון','Ready to review your workout'):t('בדקו את הפעילויות באימון','Review workout activities')}</strong><small>{state.canFinish?t('רק הביצועים שנשמרו ייכללו בסיכום.','Only saved performance will be included in the summary.'):t('עדיין אין ביצוע שמור שאפשר לסכם.','No saved performance to summarize yet.')}</small></div></div>;
 const {item,index,kind}=target,cardio=kind==='cardio',warmup=kind==='warmup',saved=state.saved,scale=warmup?'kg':unit;
 const amountLabel=item.unit==='seconds'?t('שניות','Seconds'):item.unit==='minutes'?t('דקות','Minutes'):t('חזרות','Reps');
 const perSide=!warmup&&item.load?.basis==='per-side',assisted=!warmup&&item.exerciseId==='assisted-pull-up';
 const loadLabel=assisted?t('ערך סיוע','Assistance reading'):perSide?t('משקל לכל צד','Load per side'):t('משקל שמור','Saved load');
 const weight=(value:number|null|undefined)=>value==null?'—':number(fromKg(value,scale))+' '+scale;
 const displayResult=(result:SetResult)=>[result.weight!=null?weight(result.weight):null,result.amount!=null?number(result.amount)+' '+amountLabel:null,result.actualRpe!=null?effortName(item.effortScale)+' '+number(effortValue(result.actualRpe,item.effortScale)):null].filter(Boolean).join(' · ')||'—';
 const metrics=cardio?item.cardio?.targets:undefined;
 return <div className="dc-workout-action-snapshot" data-workout-action-kind={kind} data-workout-action-position={state.position??undefined} data-workout-action-anchor={target.anchor}>
  <div className="dc-workout-action-heading" role="status"><span className="dc-workout-action-icon">{cardio?<Activity size={25}/>:warmup?<ClipboardCheck size={25}/>:<Dumbbell size={25}/>}</span><div><small>{t('פעילות','Activity')} <bdi>{state.position}/{state.total}</bdi> · {cardio?t('אירובי','Cardio'):warmup?t('חימום','Warm-up'):t('סט','Set')+' '+(index+1)+'/'+item.results.length}</small><strong><bdi>{exerciseName??item.name}</bdi></strong>{warmup&&<small>{t('סט חימום','Warm-up set')} {index+1}/{item.warmupResults?.length}</small>}</div></div>
  {cardio?<div className="dc-workout-action-values"><article><small>{t('פעילות מתוכננת','Planned activity')}</small><strong>{item.cardio?.mode==='intervals'?t('אינטרוולים','Intervals'):t('רציפה','Steady')}</strong></article>{metrics?.durationSeconds!=null&&<article><small>{t('משך מתוכנן','Planned duration')}</small><strong><bdi>{number(metrics.durationSeconds)} {t('ש׳','sec')}</bdi></strong></article>}{metrics?.distanceMeters!=null&&<article><small>{t('מרחק מתוכנן','Planned distance')}</small><strong><bdi>{number(metrics.distanceMeters)} m</bdi></strong></article>}</div>:<><div className="dc-workout-action-values"><article data-workout-current-value="weight"><small>{loadLabel}</small><strong><bdi>{weight(saved?.weight)}</bdi></strong></article><article data-workout-current-value="amount"><small>{amountLabel}</small><strong><bdi>{number(saved?.amount)}</bdi></strong></article>{!warmup&&<article data-workout-current-value="effort"><small>{t('יעד','Target')} {effortName(item.effortScale)}</small><strong><bdi>{number(effortValue(state.targetRpe,item.effortScale))}</bdi></strong></article>}</div>
   <small className="dc-workout-action-caption">{unconfirmed?t('מוצגים הערכים שאושרו בשרת; ייתכנו עריכות שעדיין לא נשמרו.','Showing server-acknowledged values; there may be unsaved edits.'):t('ערכים שמורים לסט, לא דיווח ביצוע. אפשר לערוך בשדות הסט.','Saved set values, not a performance record. Edit them in the set fields.')}</small>
   {state.reviewLoad&&<p className="dc-workout-guide-status" role="status" data-workout-load-review>{t('המשקל השמור מבוסס על חישוב קודם. בדקו את המשקל בשדות הסט לפני הביצוע.','The saved load comes from an earlier calculation. Check the load in the set fields before lifting.')}</p>}
   {state.reference&&<div className="dc-workout-action-reference" data-workout-reference={state.reference.source}><strong>{state.reference.source==='saved-automatic'?t('משקל שמולא בחישוב הקיים','Load filled by the existing calculation'):t('הצעת פתיחה לפי היסטוריית אימונים','Opening reference from workout history')}</strong><bdi>{weight(state.reference.weight)}</bdi><small>{t('נקודת ייחוס בלבד; אינה שינוי אוטומטי נוסף.','A reference only; no additional automatic change.')}</small></div>}
   {(state.preceding||state.previous)&&<div className="dc-workout-action-previous">{state.preceding&&<p><span>{t('הסט הקודם באימון הזה','Previous set in this workout')}</span><bdi>{displayResult(state.preceding)}</bdi></p>}{state.previous&&<p><span>{t('ביצוע תואם מאימון קודם','Matching previous workout')}</span><bdi>{displayResult(state.previous)}</bdi></p>}</div>}
  </>}
 </div>;
}
