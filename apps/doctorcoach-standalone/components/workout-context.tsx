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
type CheckInProps={session:TrainingSession;controller:TrainingController;embeddedInHome?:boolean;onPendingChange?:(pending:boolean)=>void};
export function WorkoutFollowupForm(props:CheckInProps){
 return <NextDayCheckIn key={props.controller.feed.ownerId+':'+props.session.id} {...props}/>;
}
function NextDayCheckIn({session,controller,embeddedInHome,onPendingChange}:CheckInProps){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const saved=String(session.followup?.pain??'none');
 const [draft,setDraft]=useState<{base:string;value:string}|null>(null);
 const [today,setToday]=useState(''),[error,setError]=useState(false);
 const pain=draft?.value??saved;
 const conflict=draft!==null&&draft.base!==saved&&pain!==saved;
 useEffect(()=>{setToday(israelDay(new Date().toISOString()));},[]);
 useEffect(()=>{
  if(draft?.value===saved){setDraft(null);setError(false);onPendingChange?.(false);}
 },[draft,saved,onPendingChange]);
 if(!session.finishedAt||!today||today<followupDay(session.finishedAt))return null;
 const day=followupDay(session.finishedAt);
 const disabled=controller.auth!=='ready'||controller.busy;
 const discard=()=>{setDraft(null);setError(false);onPendingChange?.(false);};
 return <div className="care-form" data-no-translate data-workout-followup={session.id}>
  {!embeddedInHome&&<h3>{t('איך הרגשת ביום שאחרי האימון?','How did you feel the day after the workout?')}</h3>}
  <p>{t(`דיווח על ${day}. אם לא זכור לך, אפשר להשאיר ללא דיווח.`,`Report for ${day}. If you do not remember, leave it unreported.`)}</p>
  <CareSelect label={t('כאב ביום שאחרי (0–10)','Next-day pain (0–10)')} value={pain} disabled={disabled||conflict}
   onChange={value=>{
    if(value===saved){discard();return;}
    setDraft({base:saved,value});setError(false);onPendingChange?.(value!=='none');
   }}
   options={[{value:'none',label:t('לא דווח','Not reported')},...Array.from({length:11},(_,n)=>({value:String(n),label:String(n)}))]}/>
  <button className="button secondary" data-followup-save type="button" disabled={disabled||conflict||pain==='none'||pain===saved}
   onClick={async()=>{setError(false);if(!await controller.followup(session,Number(pain)))setError(true);}}>
   {session.followup?t('עדכון הדיווח','Update check-in'):t('שמירת הדיווח','Save check-in')}
  </button>
  {conflict?<div>
   <p role="alert" className="care-error">{t('הדיווח השתנה. הבחירה שלך לא נשמרה. הערך השמור כעת','The check-in changed. Your selection was not saved. Current value')} <bdi>{saved==='none'?t('לא דווח','Not reported'):saved+'/10'}</bdi></p>
   <button className="button secondary" type="button" data-followup-discard disabled={disabled} onClick={discard}>
    {embeddedInHome?t('ביטול הבחירה שלי','Discard my selection'):t('ביטול הבחירה והצגת הערך השמור','Discard selection and show saved value')}
   </button>
  </div>:error&&<p role="alert" className="care-error">{t('הדיווח טרם אושר. בדקו את החיבור ונסו שוב.','The report has not been confirmed. Check your connection and try again.')}</p>}
 </div>;
}
