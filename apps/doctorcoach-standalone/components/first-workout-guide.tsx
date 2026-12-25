'use client';
import {useState} from 'react';
import {BookOpen,ChevronDown,Clock3,ClipboardCheck,HelpCircle,ArrowLeft,ArrowRight,Video,HeartPulse} from 'lucide-react';
import type {TrainingSession,SessionExercise} from '../lib/training';
import {workoutGuideVisibility,workoutGuideRestAnchor,workoutGuideFinishAnchor} from '../lib/first-workout-guide';
import {revealWorkoutTarget,revealWorkoutTool,workoutToolAnchor} from '../lib/workout-navigation';
import {workoutActionState} from '../lib/workout-action-state';
import {WorkoutActionSnapshot} from './workout-action-snapshot';
import {useLanguage} from './language-provider';

export function FirstWorkoutGuide({ownerId,session,history,completedWorkouts,busy,dirty,painAvailable,selectedStepKg,exerciseName}:{ownerId:string;session:TrainingSession;history:TrainingSession[];completedWorkouts:number;busy:boolean;dirty:boolean;painAvailable:boolean;selectedStepKg?:number;exerciseName?:(item:SessionExercise)=>string}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,Arrow=en?ArrowRight:ArrowLeft;
 const key='doctorcoach-workout-guide:'+encodeURIComponent(ownerId)+':'+encodeURIComponent(session.id);
 const [visible,setVisible]=useState(()=>{let stored:string|null=null;try{stored=sessionStorage.getItem(key);}catch{}return workoutGuideVisibility(stored,completedWorkouts);});
 const [topicOpen,setTopicOpen]=useState(false);
 const toggle=(value:boolean)=>{setVisible(value);try{sessionStorage.setItem(key,value?'show':'hide');}catch{}};
 const state=workoutActionState(session,history,busy||dirty,selectedStepKg),target=state.target;
 const first=completedWorkouts===0;
 const title=first?t('האימון הראשון שלך','Your first workout'):t('הפעולה הבאה באימון','Your next workout action');
 const amount=target?.item.unit==='seconds'?t('שניות','Seconds'):target?.item.unit==='minutes'?t('דקות','Minutes'):t('חזרות','Reps');
 const warmup=target?.kind==='warmup',cardio=target?.kind==='cardio',rir=target?.item.effortScale==='rir';
 const load=warmup?t('משקל בק״ג לפי מה שבוצע בפועל.','Record the actual load in kg.'):target?.item.exerciseId==='assisted-pull-up'?t('בדקו את הערך וההנחיות במכשיר הסיוע; סיוע אינו עומס חיצוני.','Check the assistance-machine reading and instructions; assistance is not external resistance.'):target?.item.load?.basis==='per-side'?t('הזינו את המשקל לכל צד, ביחידה המוצגת.','Enter the load per side in the displayed unit.'):t('הזינו את המשקל שבוצע, ביחידה המוצגת. 0 מציין ללא משקל חיצוני.','Enter the load actually used in the displayed unit. 0 means no external load.');
 const effort=rir&&target?.item.unit==='reps'?t('RIR הוא מספר החזרות הנוספות שאתם מעריכים שנותרו. יעד הוא התכנון; בפועל הוא מה שהרגשתם.','RIR is the number of additional reps you estimate remained. Target is the plan; actual is what you experienced.'):rir?t('דיווח מאמץ הוא רשות. אם סולם החזרות ברזרבה אינו מתאים לפעילות, אפשר להשאירו ריק.','Effort is optional. If reps in reserve does not suit the activity, leave it blank.'):t('RPE הוא דירוג המאמץ הנתפס בסולם 1–10. יעד הוא התכנון; בפועל הוא מה שהרגשתם.','RPE rates perceived effort on a 1–10 scale. Target is the plan; actual is what you experienced.');
 const points=[{id:'record',label:t('תיעוד ביצוע','Log performance')},{id:'continue',label:t('מנוחה והמשך','Rest & continue')},{id:'finish',label:t('סיכום ושמירה','Review & save')}];
 const phaseIndex=state.phase==='finish'||state.phase==='review'?2:state.phase==='continue'?1:0;
 return <section className="dc-workout-guide panel" data-no-translate dir={en?'ltr':'rtl'} data-workout-guide={visible?'open':'closed'} data-guide-phase={state.phase} aria-labelledby="workout-guide-title">
  <header className="dc-workout-guide-header"><span className="dc-workout-guide-icon"><BookOpen size={21} aria-hidden="true"/></span><div><h2 id="workout-guide-title">{title}</h2><small>{t('הביצוע השמור והפעולה הבאה, במקום אחד','Saved performance and your next action in one place')}</small></div><button type="button" className="button secondary dc-workout-guide-toggle" aria-expanded={visible} onClick={()=>toggle(!visible)}>{visible?t('הסתרת הדרכה','Hide guide'):t('פתיחת הדרכה','Show guide')}<ChevronDown size={16} aria-hidden="true"/></button></header>
  <WorkoutActionSnapshot state={state} unconfirmed={busy||dirty} exerciseName={target&&exerciseName?exerciseName(target.item):undefined}/>
  {(busy||dirty)&&<p className="dc-workout-guide-status" role="status">{busy?t('ממתינים לאישור השמירה. הפעולה מתעדכנת לפי הביצוע השמור.','Waiting for save confirmation. The next action follows saved performance.'):t('יש עריכות שטרם אושרו. בדקו אותן לפני סיום.','Some edits are not yet confirmed. Check them before finishing.')}</p>}
  <div className="dc-workout-guide-actions dc-workout-action-controls">
   {target&&<button type="button" className="button primary" disabled={busy} data-guide-action="target" onClick={()=>revealWorkoutTarget(target.anchor)}>{cardio?t('לפעילות האירובית','Go to cardio'):warmup?t('לסט החימום','Go to warm-up'):t('לשדות הסט','Go to set fields')}<Arrow size={16} aria-hidden="true"/></button>}
   {!cardio&&target&&<button type="button" className="button secondary" data-guide-action="rest" onClick={()=>revealWorkoutTarget(workoutGuideRestAnchor)}><Clock3 size={17} aria-hidden="true"/>{t('טיימר מנוחה','Rest timer')}</button>}
   {target&&!cardio&&<button type="button" className="button secondary" data-guide-action="demo" onClick={()=>revealWorkoutTool(workoutToolAnchor(session.id,target.item,'demo'),'demo')}><Video size={17} aria-hidden="true"/>{t('הדגמה והגדרות','Demo & settings')}</button>}
   {target&&painAvailable&&<button type="button" className="button secondary" data-guide-action="pain" onClick={()=>revealWorkoutTool(workoutToolAnchor(session.id,target.item,'pain'),'pain')}><HeartPulse size={17} aria-hidden="true"/>{t('דיווח כאב · רשות','Pain report · optional')}</button>}
   {state.canFinish&&<button type="button" className={target?'button secondary':'button primary'} disabled={busy||dirty} data-guide-action="finish" onClick={()=>revealWorkoutTarget(workoutGuideFinishAnchor)}>{t('לכפתור סיום האימון','Go to finish controls')}<Arrow size={16} aria-hidden="true"/></button>}
  </div>
  {visible&&<div className="dc-workout-guide-body">
   <ol className="dc-workout-guide-steps" aria-label={t('שלבי ההדרכה','Guide steps')}>{points.map((point,i)=><li key={point.id} data-current={i===phaseIndex} aria-current={i===phaseIndex?'step':undefined}><span>{i+1}</span>{point.label}</li>)}</ol>
   {target&&<>{state.hasRecorded&&!cardio&&<p className="dc-workout-guide-rest"><Clock3 size={17} aria-hidden="true"/>{t('קחו מנוחה לפי התוכנית וההנחיות שלכם. הטיימר הוא כלי עזר, לא הוראה להמשיך.','Rest according to your program and guidance. The timer is a convenience, not an instruction to resume.')}</p>}
    {cardio?<div className="dc-workout-guide-fields" data-guide-kind="cardio"><article><strong>{t('תיעוד אירובי','Cardio logging')}</strong><p>{t('השתמשו בבקרות התחלה, השהיה והמשך של הפעילות. בסיום שמרו רק נתונים שנמדדו.','Use the activity’s start, pause and resume controls. At the end, save only measured results.')}</p></article></div>:<div className="dc-workout-guide-fields" data-guide-kind={warmup?'warmup':'set'}>
     <article><strong>{t('משקל','Weight')}</strong><p>{load}</p></article><article><strong>{amount}</strong><p>{t('רשמו את הכמות שביצעתם, לא את היעד המתוכנן.','Record the amount actually performed, not the planned target.')}</p></article>
     {!warmup&&<article><strong>{rir?'RIR':'RPE'} · {t('מאמץ','Effort')}</strong><p>{effort} {t('אם אינכם בטוחים, אפשר להשאיר את הדיווח בפועל ריק.','If unsure, leave actual effort blank.')}</p></article>}
    </div>}
    <p className="dc-workout-guide-save"><ClipboardCheck size={17} aria-hidden="true"/>{cardio?t('סיום אירובי ותיעוד ביצוע — אשרו את השמירה רק אחרי ביצוע.','Finish cardio and record results — confirm saving only after performing the activity.'):warmup?t('סמנו את החימום כבוצע רק לאחר שבוצע.','Mark the warm-up complete only after performing it.'):t('לחצו על ״סיום סט״ רק אחרי ביצועו ובדקו שמופיע ״נשמר״.','Tap Complete set only after performing it, then check for the saved confirmation.')}</p></>}
   {state.canFinish&&<p className="dc-workout-guide-save"><ClipboardCheck size={17} aria-hidden="true"/>{target?t('אפשר לסכם גם אימון חלקי עם הביצועים ששמרתם בלבד.','You can also summarize a partial workout with saved performance only.'):t('בדקו את הסיכום ואשרו את השמירה.','Review the summary and confirm saving.')}</p>}
   <button className="text-button dc-workout-guide-more" type="button" aria-expanded={topicOpen} onClick={()=>setTopicOpen(!topicOpen)}><HelpCircle size={17} aria-hidden="true"/>{t('מה עושה ההמלצה לסט הבא?','How does the next-set suggestion work?')}</button>
   {topicOpen&&<p className="dc-workout-guide-explainer">{t('כאשר המערכת מחשבת המלצה על סמך הביצוע והמאמץ שדווחו, היא משמשת נקודת ייחוס בלבד. בדקו את המשקל וההנחיות שלכם; לא חייבים ליישם את ההמלצה. ההדרכה לא משנה נתונים, משקל או יעד מאמץ.','When the app calculates a suggestion from recorded performance and reported effort, it is a reference only. Check your load and guidance; you do not have to use it. This guide does not change your records, load or effort target.')}</p>}
  </div>}
 </section>;
}
