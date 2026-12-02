'use client';
import {ArrowLeft,ArrowRight,CalendarDays,CheckCircle,HeartPulse,TrendingUp} from 'lucide-react';
import type {TrainingSession} from '../lib/training';
import type {TrainingController} from '../hooks/use-training';
import {postWorkoutFeedback,postWorkoutNext,type NextWorkoutContext} from '../lib/post-workout-coach';
import {useLanguage} from './language-provider';
import {WorkoutFollowupForm} from './workout-context';
import {exercises} from '../lib/content';
import {TrainingDeload} from './training-deload';
import {trainingDeloadSignal} from '../lib/training-deload';
import {workoutDayLabel} from '../lib/workout-days';

export type PostWorkoutSection='history'|'plan'|'readiness'|'messages'|'home'|'membership'|'care';
export function PostWorkoutCoach({session,controller,context,go}:{session:TrainingSession;controller:TrainingController;context:NextWorkoutContext;go:(section:PostWorkoutSection)=>void}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,Arrow=en?ArrowRight:ArrowLeft;
 const history=controller.feed.history;
 const saved=history.find(s=>s.id===session.id&&s.status==='completed')??session;
 const feedback=postWorkoutFeedback(saved,history,new Date().toISOString());
 if(!feedback||controller.auth!=='ready'||!controller.feed.ownerId)return null;
 const next=postWorkoutNext({context,access:controller.access,plan:controller.plan,history:[saved,...history.filter(s=>s.id!==saved.id)],choice:controller.workoutPreference.mode,active:!!controller.feed.active});
 const n=(value:number)=>new Intl.NumberFormat(en?'en-US':'he-IL',{maximumFractionDigits:4}).format(value);
 const pain=(value:number|null)=>value===null?t('לא דווח','Not reported'):`${n(value)}/10`;
 const day=(value:string)=>new Intl.DateTimeFormat(en?'en-GB':'he-IL',{dateStyle:'medium',timeZone:'Asia/Jerusalem'}).format(new Date(value+'T12:00:00Z'));
 const best=feedback.best;
 const deloads=context.blocked||!context.profileReady?[]:saved.items.flatMap(item=>{
  const signal=trainingDeloadSignal(item,saved,history);
  return signal?[{item,signal}]:[];
 });
 const nextDay=next.kind==='ready'&&next.day?(controller.access?.mode==='self'?controller.split?.days.find(d=>d.id===next.day)?.label:undefined)??(en?'Workout '+next.day:workoutDayLabel(next.day)):null;
 const nextCopy:Record<typeof next.kind,[string,string,string,string,PostWorkoutSection|null]> = {
  review:['ממתינים לבירור רפואי','Medical review pending','הצעד הבא אינו אימון חדש. אפשר לפנות לצוות דרך ההודעות.','The next step is not a new workout. Contact your team through messages.','messages'],
  unavailable:['בדיקת מצב החשבון','Check account status','לא ניתן לאמת כרגע תוכנית או הרשאה עדכנית. הנתונים השמורים נשארים בהיסטוריה.','Current program or access cannot be verified right now. Saved records remain in history.',null],
  active:['יש אימון פתוח בחשבון','There is an active workout','אפשר לחזור לדף הבית לצפייה במצב האימון.','Return home to view the active workout.','home'],
  ready:['האימון הבא בתוכנית','Next workout in your program','כשתהיו מוכנים לאימון הבא, פתחו את התוכנית ובדקו את ההנחיות.','When you are ready for the next workout, open the program and check the instructions.','plan'],
  choose:['בחירת האימון הבא','Choose your next workout','יש יותר מאפשרות אחת בתוכנית. בחרו את האימון המתאים לכם בעת ההתחלה.','There is more than one program option. Choose the workout you want when starting.','plan'],
  build:['עדכון התוכנית','Update your program','אין כרגע תרגילים זמינים בתוכנית. אפשר להכין אותה במסלול שלכם.','There are no exercises available in the program right now. Prepare it within your current access.','plan'],
  membership:['בדיקת מסלול האימון','Check your training access','אין כרגע הרשאה פעילה לאימון עצמאי. אפשר לבדוק את אפשרויות החשבון.','Independent training access is not currently active. Check your account options.','membership'],
  care:['חזרה לליווי האישי','Return to your care team','לא נמצאה תוכנית זמינה כרגע. אפשר לבדוק הנחיות ותוכניות בתיק האישי.','No program is currently available. Check instructions and programs in your personal file.','care'],
 };
 const c=nextCopy[next.kind];
 return <section className="dc-post-workout" data-no-translate dir={en?'ltr':'rtl'} aria-labelledby="dc-post-workout-title" data-post-workout-next={next.kind}>
  <header className="dc-post-workout-header"><span><TrendingUp size={23} aria-hidden="true"/></span><div><small>{t('משוב מהנתונים שנשמרו','Feedback from your saved data')}</small><h2 id="dc-post-workout-title">{t('מה לקחנו מהאימון?','What did this workout tell us?')}</h2></div></header>
  <div className="dc-post-workout-next"><div><span className="eyebrow">{t('הצעד הבא שלך','Your next step')}</span><h3>{c[en?1:0]}</h3><p>{c[en?3:2]}</p>{next.kind==='ready'&&<p className="dc-post-workout-plan">{nextDay&&<strong><bdi>{nextDay}</bdi> · </strong>}{next.exercises} {t('תרגילים','exercises')} · {next.sets} {t('סטים של התנגדות','resistance sets')}</p>}{next.kind==='choose'&&<p>{next.days} {t('אפשרויות אימון בתוכנית','workout options in the program')}</p>}</div>
   <div className="dc-post-workout-actions">{c[4]&&<button type="button" className="button secondary" data-post-workout-action={c[4]} onClick={()=>go(c[4]!)}>{next.kind==='review'?t('פנייה לצוות הרפואי','Contact the medical team'):next.kind==='ready'||next.kind==='choose'||next.kind==='build'?t('פתיחת התוכנית','Open program'):next.kind==='membership'?t('בדיקת המסלול','Check membership'):next.kind==='active'?t('לדף הבית','Return home'):t('לתיק האישי','Open my file')}<Arrow size={16} aria-hidden="true"/></button>}
    {(next.kind==='ready'||next.kind==='choose')&&<button type="button" className="button secondary" data-post-workout-action="readiness" onClick={()=>go('readiness')}>{t('עדכון מוכנות','Check readiness')}</button>}
   </div>
  </div>
  {deloads.map(({item,signal})=><TrainingDeload key={item.occurrenceId??item.exerciseId} signal={signal} name={en?(exercises.find(e=>e.id===item.exerciseId)?.en??item.name):item.name} scale={item.effortScale}/>)}
  <div className="dc-post-workout-grid">
   <article><CheckCircle size={19} aria-hidden="true"/><strong>{t('מה תועד','What was recorded')}</strong>
    {feedback.plannedSets>0&&<p><bdi>{feedback.sets}/{feedback.plannedSets}</bdi> {t('סטים נשמרו','sets saved')}</p>}{feedback.cardioPlanned>0&&<p><bdi>{feedback.cardio}/{feedback.cardioPlanned}</bdi> {t('פעילויות אירובי נשמרו','cardio activities saved')}</p>}
    <small>{feedback.complete?t('כל הביצועים המתוכננים לסיכום תועדו.','All planned summary activities were recorded.'):t('אימון חלקי נשמר; רק מה שתועד נכלל בסיכום.','A partial workout was saved; only recorded performance is included.')}</small>
   </article>
   <article><TrendingUp size={19} aria-hidden="true"/><strong>{t('התקדמות מתועדת','Recorded progress')}</strong>
    {best?<><p>{feedback.recordCount} {t('שיאים חדשים בהיסטוריה הזמינה','new bests in available history')}</p><small><bdi>{best.name}</bdi> · {best.metric==='estimate'?t('e1RM משוער','Estimated 1RM'):t('משקל מתועד','Recorded load')}: <bdi dir="ltr">{n(best.previousBest)} → {n(best.current)} kg</bdi></small></>:feedback.comparedExercises?<><p>{feedback.comparedExercises} {t('תרגילים בני־השוואה','comparable exercises')}</p><small>{t('השוואה מפורטת זמינה בסיכום; לא זוהה שיא חדש בנתונים הזמינים.','Detailed comparisons are in the summary; no new best was identified in available records.')}</small></>:<><p>{t('נתוני ביצוע נשמרו','Performance recorded')}</p><small>{t('אין עדיין נתון קודם תואם להשוואה.','No compatible earlier result is available for comparison yet.')}</small></>}
   </article>
   <article><HeartPulse size={19} aria-hidden="true"/><strong>{t('איך הרגשת?','How did you feel?')}</strong><dl><div><dt>{t('כאב לפני','Pain before')}</dt><dd>{pain(feedback.before)}</dd></div><div><dt>{t('כאב בסיום','Pain after')}</dt><dd>{pain(feedback.after)}</dd></div><div><dt>{t('מאמץ כללי','Overall effort')}</dt><dd>{pain(feedback.effort)}</dd></div></dl>
    {feedback.effortComparison.total>0&&<p data-post-workout-effort>{t(`מאמץ ב־${feedback.effortComparison.total} סטים עם דיווח ויעד: ${feedback.effortComparison.above} מעל, ${feedback.effortComparison.matched} תואמים, ${feedback.effortComparison.below} מתחת ליעד.`,`Effort across ${feedback.effortComparison.total} sets with actual and target values: ${feedback.effortComparison.above} above, ${feedback.effortComparison.matched} matched, ${feedback.effortComparison.below} below target.`)}</p>}
    <small>{feedback.painChange==='higher'?t('הדיווח בסיום גבוה מהדיווח לפני האימון. אם זה מטריד אתכם, אפשר לפנות לצוות.','The reported score after the workout is higher than before. Contact your team if you are concerned.'):feedback.painChange==='lower'?t('ערך הכאב המדווח בסיום נמוך מהערך לפני האימון. זהו דיווח עצמי, לא אישור רפואי.','The reported pain score after the workout is lower than before. This is a self-report, not medical clearance.'):feedback.painChange==='same'?t('ערכי הכאב המדווחים לפני האימון ואחריו שווים. זהו דיווח עצמי בלבד.','Reported pain before and after the workout is the same. This is self-reported information.'):t('אין דיווח מלא להשוואה; הנתונים המדווחים אינם הערכה או אישור רפואי.','A complete pair of reports is not available for comparison; reports are not a medical assessment or clearance.')}</small>
   </article>
  </div>
  {feedback.followup&&<div className="dc-post-workout-followup"><CalendarDays size={21} aria-hidden="true"/><div><strong>{t('בדיקה קצרה ביום שאחרי','Next-day check-in')}</strong>
   <p>{feedback.followup.kind==='recorded'?t(`הדיווח על ${day(feedback.followup.day)} נשמר.`,`Your check-in for ${day(feedback.followup.day)} is saved.`):feedback.followup.kind==='upcoming'?t(`דיווח אופציונלי על הכאב ביום שאחרי יהיה זמין מ־${day(feedback.followup.day)}.`,`An optional report about next-day pain will be available from ${day(feedback.followup.day)}.`):t(`אפשר לדווח על איך הרגשתם ב־${day(feedback.followup.day)}.`,`You can report how you felt on ${day(feedback.followup.day)}.`)}</p>
   {feedback.followup.kind==='recorded'&&<small>{t('כאב ביום שאחרי','Next-day pain')}: {pain(feedback.followup.pain)}</small>}
   {feedback.followup.kind==='due'&&context.profileReady&&<WorkoutFollowupForm session={saved} controller={controller}/>}
  </div></div>}

  <p className="dc-post-workout-note">{t('המשוב מבוסס על ביצועים ודיווחים שמורים. הוא אינו משנה את התוכנית, העומסים או הרשאות האימון.','Feedback is based on saved performance and reports. It does not change your program, loads or training access.')}</p>
 </section>;
}
