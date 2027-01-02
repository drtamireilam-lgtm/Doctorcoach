'use client';
import {PostWorkoutCoach,type PostWorkoutSection} from './post-workout-coach';
import type {NextWorkoutContext} from '../lib/post-workout-coach';
import {WorkoutSetReadback} from './workout-set-readback';
import {scheduleWorkoutHistoryReveal} from '../lib/workout-history-navigation';
import {recordedWorkoutDuration} from '../lib/retrospective-display';
import {WorkoutPainReport} from './workout-pain-report';
import {painContextForSession} from '../lib/anatomy-pain-context';
import {memo,useState} from 'react';
import {Localize,useLanguage} from './language-provider';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from './ui/dialog';
import {workoutFinishSummary,workoutMetricDifference} from '../lib/workout-finish';
import {durationLabel,type TrainingSession} from '../lib/training';
import type {TrainingController} from '../hooks/use-training';
import {VideoWorkspace} from './video-workspace';
import {cardioProgressLabel,workoutProgress} from '../lib/workout-progress';
import {CardioResultSummary} from './cardio-player';
const number=(n:number)=>new Intl.NumberFormat('he-IL',{maximumFractionDigits:1}).format(n);
import {Trophy,TrendingUp} from 'lucide-react';
const precise=(n:number,english:boolean)=>new Intl.NumberFormat(english?'en-US':'he-IL',{maximumFractionDigits:4}).format(n);
type FinishComparison=ReturnType<typeof workoutFinishSummary>['comparisons'][number];
function WorkoutAchievements({summary,english}:{summary:ReturnType<typeof workoutFinishSummary>;english:boolean}){
 const t=(he:string,en:string)=>english?en:he;
 const labels={weight:t('משקל מרבי מתועד','Heaviest recorded load'),reps:t('חזרות מרביות בסט','Most reps in a set'),estimate:t('e1RM משוער','Estimated 1RM')};
 const unit=(metric:keyof typeof labels)=>metric==='reps'?t('חזרות','reps'):'kg';
 const signed=(n:number)=>`${n>0?'+':''}${precise(n,english)}`;
 const recordRows=summary.comparisons.flatMap((row,index)=>row.records.map(record=>({name:row.name,index,...record})));
 const date=(value:string)=>new Intl.DateTimeFormat(english?'en-GB':'he-IL',{timeZone:'Asia/Jerusalem',dateStyle:'medium'}).format(new Date(value));
 function comparison(row:FinishComparison,index:number){
  const rows=(['weight','reps','estimate'] as const).flatMap(key=>row.current[key]!==null&&row.prior?.[key]!=null?[{key,current:row.current[key]!,prior:row.prior[key]!,difference:workoutMetricDifference(row.current[key]!,row.prior[key]!)}]:[]);
  return <article className="dc-finish-comparison" key={index} data-workout-comparison><header><strong><bdi>{row.name}</bdi></strong>{row.previousAt&&<small>{t('לעומת','Compared with')} {date(row.previousAt)}</small>}</header>{rows.length?<div className="dc-finish-metric-list">{rows.map(({key,current,prior,difference})=><div key={key} className="dc-finish-metric" data-metric={key}><span>{key==='weight'&&row.assisted?t('משקל סיוע מרבי מתועד','Highest recorded assistance'):labels[key]}</span><div><small>{t('קודם','Previous')} <bdi dir="ltr">{precise(prior,english)} {unit(key)}</bdi></small><strong><bdi dir="ltr">{precise(current,english)} {unit(key)}</bdi></strong></div><span className="dc-finish-delta" data-delta={row.assisted&&key==='weight'?'assistance':difference>0?'up':difference<0?'down':'same'}><bdi dir="ltr">{signed(difference)} {unit(key)}</bdi></span></div>)}</div>:<p>{row.orderUnknown?t('סדר האימונים אינו ידוע. בדקו את שעות הביצוע כדי להשוות לאימון הקודם.','Workout order is unknown. Check the times to compare with the previous workout.'):t('אין עדיין נתונים קודמים מתאימים להשוואה.','No comparable earlier measurements yet.')}</p>}{row.assisted&&<small>{t('משקל סיוע אינו עומס חיצוני ואינו שיא כוח.','Assistance is not external resistance or a strength record.')}</small>}</article>;
 }
 return <section className="dc-finish-achievements" data-no-translate aria-label={t('הישגים והשוואת אימון','Workout achievements and comparison')}>
  <header className="dc-finish-achievements-header"><div><span>{t('ההתקדמות שלך','Your progress')}</span><h2>{t('הישגים באימון','Workout achievements')}</h2></div><TrendingUp size={25} aria-hidden="true"/></header>
  {recordRows.length>0?<div className="dc-finish-records" data-record-count={recordRows.length}><h3><Trophy size={20} aria-hidden="true"/>{t('שיאים חדשים בהיסטוריה הזמינה','New bests in available history')} <bdi>{recordRows.length}</bdi></h3>{recordRows.map(({name,index,metric,current,previousBest,difference})=><article className="dc-finish-record" key={index+':'+metric} data-workout-record={metric}><div><strong><bdi>{name}</bdi></strong><small>{labels[metric]}</small></div><div className="dc-finish-record-value"><strong><bdi dir="ltr">{precise(current,english)} kg</bdi></strong><small>{t('שיא קודם','Previous best')} <bdi dir="ltr">{precise(previousBest,english)} kg</bdi></small><span><bdi dir="ltr">{signed(difference)} kg</bdi></span></div></article>)}</div>:<div className="dc-finish-record-empty" data-record-count="0"><Trophy size={22} aria-hidden="true"/><p>{summary.comparisons.some(row=>row.orderUnknown)?t('לא נקבע שיא חדש לפי זמני האימון הזמינים.','No new best could be confirmed from the available workout times.'):summary.comparedExercises?t('לא זוהה שיא חדש בנתונים הזמינים. כל אימון מתועד הוא חלק מהמעקב שלך.','No new best in the available records. Every logged workout contributes to your tracking.'):t('צריך לפחות ביצוע קודם מתאים כדי לזהות שיא חדש.','A comparable earlier performance is needed to identify a new best.')}</p></div>}
  <h3>{t('לעומת האימון הקודם','Compared with the previous workout')}</h3>
  {summary.comparisons.length? <><p className="dc-finish-context">{summary.comparedExercises}/{summary.comparisons.length} {t('תרגילי עבודה עם נתונים בני־השוואה','working exercises with comparable data')}</p>{summary.comparisons.slice(0,3).map(comparison)}{summary.comparisons.length>3&&<details><summary>{t('הצגת יתר התרגילים','Show remaining exercises')} ({summary.comparisons.length-3})</summary>{summary.comparisons.slice(3).map((row,i)=>comparison(row,i+3))}</details>}</>:<p>{t('אין תרגילי עבודה מתאימים להשוואה באימון הזה.','No eligible working exercises to compare in this workout.')}</p>}
  <p className="dc-finish-context">{t('ההשוואה כוללת רק סטים שבוצעו, באותו תרגיל, יום ושיוך תוכנית בהיסטוריה הזמינה. שינוי במשקל, בחזרות וב־RPE אינו בהכרח שינוי בכוח. e1RM הוא אומדן, לא מדידה של כוח מרבי.','Only recorded sets for the same exercise, workout day and program assignment in the available history are compared. Changes in load, repetitions or RPE do not necessarily mean a change in strength. e1RM is an estimate, not a measured maximum.')}</p>
 </section>;
}
export function WorkoutFinishSummary({session,history}:{session:TrainingSession;history:TrainingSession[]}){
 const {language}=useLanguage();
 const summary=workoutFinishSummary(session,history),english=language==='en';
 const duration=session.retrospective
  ? recordedWorkoutDuration(session,language)
  : durationLabel(session.startedAt,session.finishedAt??new Date().toISOString(),language);
 const progress=workoutProgress(session),showStrength=session.plannedSets>0||progress.cardioPlanned===0;
 const incompleteCardio=progress.cardioCompleted<progress.cardioPlanned;
 return <Localize><div className="finish-summary">
  {progress.cardioPlanned>0&&<p data-no-translate data-cardio-progress>{cardioProgressLabel(progress,language)}{summary.cardio.completed>0&&summary.cardio.minutes!==null&&<> · {number(summary.cardio.minutes)}{english?' min':' דק׳'}</>}</p>}
  {incompleteCardio?<p role="status" data-no-translate data-incomplete-cardio className="care-muted">{english?'Partial workout. Unfinished cardio activities are excluded from the total.':'אימון חלקי. פעילויות אירובי שלא הושלמו אינן נכללות בספירה.'}</p>
   :summary.sets<session.plannedSets&&<p className="care-muted" data-no-translate>{english?'Partial workout. Only sets marked as done count toward the set total.':'זהו אימון חלקי. רק סטים שסומנו כבוצעו נכללים בספירת הסטים.'}</p>}
  {summary.cardio.completed>0&&session.items.filter(i=>i.cardio).map(item=><CardioResultSummary key={item.occurrenceId??item.exerciseId} item={item}/>)}
  <div className="workout-finish-stats">
   <div><span>משך האימון</span><strong>{duration}</strong></div>
   <div><span>תרגילים שהושלמו</span><strong>{summary.completedExercises}</strong></div>
   {showStrength&&<>
    <div><span>סטים שבוצעו</span><strong><bdi dir="ltr">{summary.sets} / {session.plannedSets}</bdi></strong></div>
    <div><span>נפח עומס חיצוני</span><strong>{summary.volumeKg===null?"—":number(summary.volumeKg)} <small>{summary.volumeKg===null?"":"kg × reps"}</small></strong></div>
   </>}
  </div>
  {showStrength&&<>
   <p className="care-muted">הנפח כולל רק סטי עבודה שסומנו כבוצעו, בחזרות ועם עומס כולל ידוע. חימום, מתיחות ואירובי אינם נכללים.</p>{summary.volumeExcludedSets>0&&<p className="care-muted">סטים ללא עומס כולל ידוע לא נכללו בנפח: {summary.volumeExcludedSets}</p>}
   <WorkoutAchievements summary={summary} english={english}/><details className="finish-set-details"><summary>{english?'Recorded sets':'פירוט הסטים שבוצעו'}</summary>{session.items.filter(item=>!item.cardio).map((item,index)=><section key={item.occurrenceId??index}><h3 data-no-translate>{item.name}</h3>{!!item.warmupResults?.length&&<WorkoutSetReadback item={item} warmup/>}<WorkoutSetReadback item={item}/></section>)}</details>
  </>}
 </div></Localize>;
}
export function FinishReview({review,onDismiss,go}:{review:NonNullable<TrainingController['finishReview']>;onDismiss:()=>void;go:(section:'history')=>void}){
 const en=useLanguage().language==='en';
 const {saved,submitted,status}=review;
 const values=(after:number|null,feedback:TrainingSession['finishFeedback'])=><>
  <p>{en?'Pain after workout':'כאב אחרי האימון'} <bdi>{after??'—'}/10</bdi> · {en?'Effort':'מאמץ'} <bdi>{feedback?.effort??'—'}</bdi></p>
  {feedback?.note&&<p dir="auto" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{feedback.note}</p>}
 </>;
 return <section className="panel care-form" data-no-translate data-finish-review={status} dir={en?'ltr':'rtl'}>
  <h1>{en?'Workout summary':'סיכום האימון'}</h1>
  {status==='confirmed'?<p role="status">{en?'Your summary matches the workout saved in history.':'הסיכום תואם לאימון שנשמר בהיסטוריה.'}</p>
   :<p role="alert" className="care-error">{status==='different'
    ?(en?'This workout already has a different summary. Your changes below were not saved. Copy anything you need before leaving.':'לאימון כבר נשמר סיכום אחר. השינויים שלך לא נשמרו. אפשר להעתיק אותם לפני היציאה.')
    :(en?'The summary matches, but the workout changed. Review the saved sets in history.':'הסיכום תואם, אך האימון השתנה. בדקו את הסטים שנשמרו בהיסטוריה.')}</p>}
  {status==='different'&&<div><h2>{en?'Your unsaved entry':'הדיווח שלך שלא נשמר'}</h2>{values(submitted.after,submitted.feedback)}</div>}
  <div><h2>{en?'Saved in history':'נשמר בהיסטוריה'}</h2>{values(saved.after,saved.finishFeedback)}</div>
  <button className="button primary wide" type="button" onClick={()=>{onDismiss();go('history');scheduleWorkoutHistoryReveal(saved.id);}}>
   {en?'View this workout in history':'הצגת האימון בהיסטוריה'}
  </button>
  <button className="button secondary wide" type="button" data-dismiss-finish onClick={onDismiss}>{en?'Close':'סגירה'}</button>
 </section>;
}
export type FinishDraft={sessionId:string;after:string;effort:string;note:string};
export function UnsentSummary({draft,completed,onDismiss}:{draft:FinishDraft;completed:boolean;onDismiss:()=>void}){
 const en=useLanguage().language==='en';
 return <section className="panel care-form" data-no-translate data-unsent-summary={completed?'completed':'unavailable'} dir={en?'ltr':'rtl'}>
  <h1>{en?'Unsent workout summary':'סיכום אימון שלא נשלח'}</h1>
  <p role="alert">{completed
    ?(en?'This workout already appears in history. This draft was not added to it.':'האימון כבר מופיע בהיסטוריה. הטיוטה הזו לא נוספה אליו.')
    :(en?'The workout for this draft is no longer active.':'האימון שאליו שייכת הטיוטה כבר אינו פעיל.')}</p>
  {draft.after!==''&&<p>{en?'Pain after workout':'כאב אחרי האימון'} <bdi>{draft.after}</bdi></p>}
  {draft.effort!==''&&<p>{en?'Effort':'מאמץ'} <bdi>{draft.effort}</bdi></p>}
  {draft.note&&<p dir="auto" style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{draft.note}</p>}
  <p>{en?'Copy what you need before leaving. The draft will be discarded.':'אפשר להעתיק את הפרטים לפני היציאה. הטיוטה תימחק.'}</p>
  <button type="button" className="button secondary wide" onClick={onDismiss}>{en?'Discard draft and continue':'מחיקת הטיוטה והמשך'}</button>
 </section>;
}
// Refresh the summary and pain context when the controller or workout changes.
// Editing the note alone does not affect the comparison with prior workouts.
const FinishContext=memo(function FinishContext({session,controller,onDirty}:{
 session:TrainingSession;controller:TrainingController;onDirty:(dirty:boolean)=>void
}){
 return <>
  <WorkoutFinishSummary session={session} history={controller.feed.history}/>
  <WorkoutPainReport controller={controller} context={painContextForSession(session,undefined,'after')} onDirty={onDirty}
   disabled={controller.busy||controller.checkingFinish}/>
 </>;
});
export function FinishWorkoutDialog({controller,session,blocked=false,open=true,onClose,onSaved,draft,onDraft}:{draft:FinishDraft|null;onDraft:(draft:FinishDraft|null)=>void;controller:TrainingController;session:TrainingSession;blocked?:boolean;open?:boolean;onClose:()=>void;onSaved:(session:TrainingSession)=>void}){
 const [painPending,setPainPending]=useState(false);const discardPain=()=>!painPending||window.confirm(document.documentElement.lang==='en'?'This pain report is not confirmed saved. Continue and close the report draft?':'יש דיווח כאב שטרם נשמר. להמשיך ולסגור את טיוטת הדיווח?');
 const [error,setError]=useState('');
 const {after,effort,note}=draft?.sessionId===session.id?draft:{after:'',effort:'',note:''};
 function edit(field:'after'|'effort'|'note',value:string){
  const next={sessionId:session.id,after,effort,note,[field]:value};
  onDraft(next.after||next.effort||next.note?next:null);
 }
 const english=useLanguage().language==='en';
 const pending=controller.queuedSets?.some(q=>q.sessionId===session.id);
 const drafts=controller.finishDrafts;
 const review=!pending&&!!drafts?.length;
 const reviewWarning=review&&<div data-no-translate className="care-stack">
  <p role="alert" className="care-error">{blocked
    ?(english?'A local set edit is missing from this summary. Editing is paused. Finishing now saves the recorded sets and discards the local changes.':'עריכת סט מקומית חסרה בסיכום. העריכה מושהית. סיום כעת ישמור את הסטים הרשומים וימחק את השינויים המקומיים.')
    :(english?'A set edit on this device is missing from the summary. Return to the workout to restore it and review the values.':'עריכת סט במכשיר עדיין לא מופיעה בסיכום. חזרו לאימון לשחזור ולבדיקת הערכים.')}</p>
  <button type="button" className="button secondary wide" data-review-set-edits disabled={controller.busy}
   onClick={()=>{if(!controller.busy&&discardPain()){setError('');onClose();void controller.refresh();}}}>
   {english?'Return and check for edits':'חזרה לאימון ובדיקת העריכות'}
  </button>
 </div>;
 const syncMessage=pending
  ?(english?'A set is waiting to sync. Return to the workout, sync and review the updated summary.':'יש סט שממתין לסנכרון. חזרו לאימון, סנכרנו ובדקו את הסיכום המעודכן.')
  :error&&controller.syncIssue
   ?(english?'Check device storage and try again. Your summary is still here.':'בדקו את האחסון במכשיר ונסו שוב. הסיכום נשאר כאן.')
   :null;
 return <Localize><Dialog open={open} onOpenChange={open=>{if(!open&&!controller.busy&&discardPain())onClose();}}><DialogContent className="dc-dialog" dir="rtl" style={{maxHeight:'calc(100dvh - 32px)',overflowY:'auto'}} showCloseButton={false} onEscapeKeyDown={e=>{if(controller.busy)e.preventDefault();}} onInteractOutside={e=>{if(controller.busy)e.preventDefault();}}><button type="button" className="install-close" disabled={controller.busy} aria-label="סגירה" onClick={()=>{if(!controller.busy&&discardPain())onClose();}}>×</button><DialogTitle>מסכמים את האימון</DialogTitle><DialogDescription>בדקו מה בוצע והוסיפו דיווח סיום. נתוני הסטים כבר שמורים ואין צורך להזין אותם שוב. דיווח הסיום נשאר כטיוטה בסגירה ופתיחה של החלון כל עוד נשארים במסך האימון. הטיוטה טרם נשמרה בשרת ותימחק ברענון או ביציאה מהמסך.</DialogDescription><FinishContext session={session} controller={controller} onDirty={setPainPending}/><form className="care-form" onSubmit={async e=>{e.preventDefault();
  if(controller.busy||controller.checkingFinish||pending||(review&&!blocked)||!discardPain())return;
  if(review&&!window.confirm(english?'Discard the local set edits and finish with the values already saved?':'למחוק את עריכות הסט המקומיות ולסיים עם הערכים שכבר נשמרו?'))return;
  setError('');
  const saved=await controller.patch({action:'finish',after:Number(after),feedback:{effort:effort===''?null:Number(effort),note}},undefined,undefined,review?drafts:undefined);
  if(saved?.status==='completed')onSaved(saved);else setError('לא התקבל אישור שמירה. הסיכום נשאר כאן; בדקו את ההודעה ונסו שוב.');}}><label className="care-field">רמת כאב אחרי האימון (0–10)<input required type="number" min="0" max="10" step="1" value={after} disabled={controller.busy||controller.checkingFinish} onChange={e=>edit('after',e.target.value)}/></label><label className="care-field">מאמץ כללי באימון (1–10, רשות)<input type="number" min="1" max="10" step="0.5" value={effort} disabled={controller.busy||controller.checkingFinish} onChange={e=>edit('effort',e.target.value)}/></label><label className="care-field">הערה לצוות (רשות)<textarea rows={3} maxLength={500} value={note} disabled={controller.busy||controller.checkingFinish} onChange={e=>edit('note',e.target.value)}/><small>{note.length}/500 · נשמרת עם האימון לצוות המורשה לצפות בו.</small></label>{controller.checkingFinish&&<div data-no-translate>
  <p role="alert">{english?'No confirmation yet. Check history before resubmitting.':'עדיין אין אישור שמירה. בדקו את ההיסטוריה לפני שליחה חוזרת.'}</p>
  <button type="button" data-check-finish className="button secondary wide" disabled={controller.busy} onClick={()=>void controller.refresh()}>{english?'Check history':'בדיקת ההיסטוריה'}</button>
 </div>}{review?reviewWarning:syncMessage?<p role="alert" className="care-error" data-no-translate>{syncMessage}</p>:error&&!controller.checkingFinish&&<p role="alert" className="care-error">{error}</p>}<button type="button" className="button secondary wide" disabled={controller.busy} onClick={()=>{if(!controller.busy&&discardPain())onClose();}}>חזרה לאימון ללא סיום</button><button type="submit" className="button primary wide" disabled={controller.busy||controller.checkingFinish||pending||(review&&!blocked)||after===''}>{controller.busy?'שומרים…':'שמירה וסיום האימון'}</button></form></DialogContent></Dialog></Localize>;
}
export function SavedWorkout({session,controller,go,firstWorkout=false,postContext}:{firstWorkout?:boolean;postContext?:NextWorkoutContext;session:TrainingSession;controller:TrainingController;go:(section:PostWorkoutSection)=>void}){
 const [video,setVideo]=useState(false);const english=useLanguage().language==='en';
 return <Localize><section className="panel care-form workout-saved"><span className="workout-complete-mark" aria-hidden="true">✓</span><h1>האימון נשמר</h1><p role="status">האימון נשמר בהיסטוריה שלך.</p>{firstWorkout&&<div className="dc-first-workout-milestone" data-no-translate role="status"><strong>{english?'First workout saved!':'האימון הראשון נשמר!'}</strong><p>{english?'Your recorded performance is now in your history. Continue at your own pace.':'הביצועים שתיעדתם מופיעים בהיסטוריה שלכם. אפשר להמשיך בקצב שלכם.'}</p></div>}{postContext&&<PostWorkoutCoach session={session} controller={controller} context={postContext} go={go}/>}<WorkoutFinishSummary session={session} history={controller.feed.history}/><WorkoutPainReport controller={controller} context={painContextForSession(session,undefined,'after')}/>{session.finishFeedback?.effort!=null&&<p>מאמץ כללי: {session.finishFeedback.effort}/10</p>}{session.finishFeedback?.note&&<p data-no-translate>{session.finishFeedback.note}</p>}<div className="care-actions"><button className="button primary" onClick={()=>{go('history');scheduleWorkoutHistoryReveal(session.id);}}>{english?'View this workout in history':'הצגת האימון הזה בהיסטוריה'}</button><button className="button secondary" onClick={()=>setVideo(!video)}>{video?'סגירת הסרטונים':'צירוף סרטון לצוות'}</button>{!postContext&&<button className="text-button" onClick={()=>go('plan')}>לתוכנית שלי</button>}</div>{video&&<><p className="care-muted">בחרו את התרגיל מהאימון. הסרטון יישלח לצוות לפי הרשאות השיתוף הקיימות.</p><VideoWorkspace kind="review"/></>}</section></Localize>;
}
