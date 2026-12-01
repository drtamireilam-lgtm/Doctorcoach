'use client';
import {Localize,useLanguage} from "../components/language-provider";
import {useEffect,useState} from 'react';
import type {TrainingSession} from '../lib/training';
import type {TrainingController} from '../hooks/use-training';
import {duringPain,followupDay,israelDay} from '../lib/workout-context';
import {CareSelect} from './care-ui';

export function WorkoutContext({session}:{session:TrainingSession}){
 const ready=session.readiness;
 return <Localize>{<section className="care-form workout-context"><h3>מוכנות וכאב באימון הזה</h3>
  {ready?<><p>מוכנות מ־{ready.day}, כפי שנשמרה בתחילת האימון: שינה {ready.data.sleep} שעות · אנרגיה {ready.data.energy}/10 · עומס מורגש {ready.data.stress}/10</p>{ready.data.note&&<p className="session-notes">{ready.data.note}</p>}</>:<p className="care-muted">לא נשמר דיווח מוכנות עם תחילת האימון הזה.</p>}
  <p>כאב לפני: {session.before===null?'לא דווח':session.before+'/10'} · במהלך הסטים: {duringPain(session.items)===null?'לא דווח':duringPain(session.items)+'/10 (הגבוה שדווח)'} · בסיום: {session.after===null?'לא דווח':session.after+'/10'}</p>
  <p>ביום שאחרי: {session.followup?`${session.followup.pain}/10 · מתייחס ל־${session.followup.day}`:'לא דווח'}</p>
  {session.finishFeedback?.effort!=null&&<p>מאמץ כללי בסיום: {session.finishFeedback.effort}/10</p>}{session.finishFeedback?.note&&<p className="session-notes" data-no-translate>הערה בסיום: {session.finishFeedback.note}</p>}
  <small className="care-muted">דיווח עצמי לעיון הצוות. אינו אישור רפואי או שינוי אוטומטי בתוכנית.</small>
 </section>}</Localize>;
}
export function WorkoutFollowupForm({session,controller}:{session:TrainingSession;controller:TrainingController}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const [pain,setPain]=useState(session.followup?String(session.followup.pain):'none');
 const [today,setToday]=useState(''),[error,setError]=useState(false);
 useEffect(()=>{setToday(israelDay(new Date().toISOString()));},[]);
 useEffect(()=>{setPain(session.followup?String(session.followup.pain):'none');setError(false);},[session.followup?.pain]);
 if(!session.finishedAt||!today||today<followupDay(session.finishedAt))return null;
 const day=followupDay(session.finishedAt);
 return <div className="care-form" data-no-translate data-workout-followup={session.id}><h3>{t('איך הרגשת ביום שאחרי האימון?','How did you feel the day after the workout?')}</h3><p>{t(`דיווח על ${day}. אם לא זכור לך, אפשר להשאיר ללא דיווח.`,`Report for ${day}. If you do not remember, leave it unreported.`)}</p><CareSelect label={t('כאב ביום שאחרי (0–10)','Next-day pain (0–10)')} value={pain} disabled={controller.busy} onChange={v=>{setPain(v);setError(false);}} options={[{value:'none',label:t('לא דווח','Not reported')},...Array.from({length:11},(_,n)=>({value:String(n),label:String(n)}))]}/><button className="button secondary" data-followup-save type="button" disabled={controller.auth!=='ready'||controller.busy||pain==='none'||Number(pain)===session.followup?.pain} onClick={async()=>{setError(false);if(!await controller.followup(session,Number(pain)))setError(true);}}>{session.followup?t('עדכון הדיווח','Update check-in'):t('שמירת הדיווח','Save check-in')}</button>{error&&<p role="alert" className="care-error">{t('הדיווח טרם אושר. בדקו את החיבור ונסו שוב.','The report has not been confirmed. Check your connection and try again.')}</p>}</div>;
}
