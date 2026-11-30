'use client';
import {Check,ArrowLeft,ArrowRight,Compass,HeartPulse} from 'lucide-react';
import type {WeekAction,WeekJourney,WeekTask} from '../lib/first-week';
import {useLanguage} from './language-provider';
const labels:Record<WeekTask,[string,string]>={profile:['פרופיל ושאלון היכרות','Profile & questionnaire'],connection:['חיבור לאיש צוות מטפל','Connect with a care professional'],program:['תוכנית אימון זמינה','Training program available'],workout:['אימון ראשון שנשמר','First saved workout'],tour:['סיור היכרות באפליקציה','Explore the app tour']};
const actions:Record<WeekAction,[string,string,string,string]>={
 onboarding:['השלמת ההיכרות','Complete my introduction','כל מה שכבר שמרת יחכה לך בשאלון.','Your saved answers will be waiting in the questionnaire.'],
 care:['בדיקת החיבור לצוות','Check my care connection','בתיק האישי, בחרו בצוות שלי כדי לבדוק את החיבור או להשתמש בקוד הזמנה.','In your personal file, choose My team to check connections or use an invitation code.'],
 membership:['בדיקת מסלול האימון','Explore my training access','בדקו את אפשרויות המסלול; אין צורך לרכוש דבר כדי להמשיך להכיר את האפליקציה.','Explore the available plans; no purchase is needed to keep exploring the app.'],
 plan:['הכנה לאימון הראשון','Prepare for my first workout','התוכנית והמוכנות שלך יקבעו כיצד להתחיל. אין צורך למהר.','Your program and readiness determine how to begin. There is no need to rush.'],
 workout:['חזרה לאימון הפתוח','Return to my active workout','אפשר לחזור לאימון הפתוח בלי להתחיל אימון נוסף.','Return to the active workout instead of starting another one.'],
 messages:['בירור מול הצוות הרפואי','Contact the medical team','בקשת הבדיקה ממתינה למענה. אין להתחיל אימון חדש עד לבירור; במצב חירום אין להמתין למענה באפליקציה.','Your medical review is pending. Do not start a new workout before review; in an emergency do not wait for an app response.'],
 tour:['התחלת סיור היכרות','Start my app tour','ארבע תחנות קצרות להיכרות עם האפשרויות שלך.','Four short stops to explore your options.'],
 contact:['בדיקת אפשרויות הליווי','Explore coaching options','אם יש לך מאמן, אפשר לפנות אליו בנוגע לתוכנית.','If you have a coach, contact them about your program.']
};
export function FirstWeekGuide({journey,go,onTour}:{journey:WeekJourney;go:(section:string)=>void;onTour:()=>void}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,Arrow=en?ArrowRight:ArrowLeft;
 const {path,day,tasks,done,total,complete,blocked,action,tourDone}=journey;
 const title=path==='patient'?t('מתחברים לליווי שלך','Connect with your care team'):path==='independent'?t('בדרך לאימון הראשון','Your first workout journey'):path==='unsure'?t('מכירים את האפשרויות','Explore your options'):t('מתחילים יחד','Let’s get started');
 const next=action?actions[action]:null;
 const cover=path==='patient'?'onboarding-patient':path==='independent'?'onboarding-independent':'support-cover';
 const perform=(target:WeekAction)=>target==='tour'?onTour():go(target);
 return <section className="dc-first-week" dir={en?'ltr':'rtl'} data-no-translate data-first-week-path={path} data-first-week-blocked={blocked} aria-labelledby="dc-first-week-title">
  <div className="dc-first-week-art"><img src={`/doctorcoach-clear/${cover}.webp`} alt="" width={480} height={320} loading="lazy"/><span><Compass size={18} aria-hidden="true"/>{t('השבוע הראשון','Your first week')}</span></div>
  <div className="dc-first-week-copy">
   <div className="dc-first-week-heading"><div><span className="eyebrow">{day?t(`יום ${day} מתוך 7 מתחילת השאלון`,`Day ${day} of 7 since starting your questionnaire`):t('בקצב שלך','At your own pace')}</span><h2 id="dc-first-week-title">{title}</h2></div><span className="dc-first-week-count"><bdi>{done}/{total}</bdi> {t('שלבים','steps')}</span></div>
   <progress max={total} value={done} aria-label={t('שלבי ההתחלה שהושלמו','Getting started steps completed')}/>
   <p className="dc-first-week-intro">{t('שלבי היכרות, לא לוח אימונים מחייב. אפשר להמשיך גם אחרי השבוע הראשון.','Getting started steps, not a required workout schedule. Continue even after the first week.')}</p>
   <ol className="dc-first-week-tasks">{tasks.map(task=><li key={task.id} data-week-task={task.id} data-complete={task.done}><span className="dc-first-week-marker">{task.done?<Check size={16} aria-hidden="true"/>:null}</span><span>{labels[task.id][en?1:0]}</span><small>{task.done?t('הושלם','Done'):t('טרם הושלם','To do')}</small></li>)}</ol>
   {blocked?<p className="dc-first-week-hold" role="status"><HeartPulse size={18} aria-hidden="true"/> {next?.[en?3:2]}</p>:complete?<p className="dc-first-week-complete"><Check size={19} aria-hidden="true"/>{t('אבן הדרך הראשונה הושלמה! אפשר להמשיך מכאן בקצב שלך.','Your first milestone is complete! Continue at your own pace.')}</p>:next?<p className="dc-first-week-next">{next[en?3:2]}</p>:null}
   <div className="dc-first-week-actions">{action&&next&&<button type="button" className="button primary" data-week-action={action} data-nav-target={action==='tour'?undefined:action} onClick={()=>perform(action)}>{next[en?1:0]}<Arrow size={17} aria-hidden="true"/></button>}
    {!blocked&&tasks[0].done&&!tourDone&&action!=='tour'&&<button type="button" className="button secondary" data-week-action="tour" onClick={onTour}>{t('סיור קצר (רשות)','Quick tour (optional)')}</button>}
    {!blocked&&path==='unsure'&&action!=='onboarding'&&<button type="button" className="button secondary" data-nav-target="onboarding" onClick={()=>go('onboarding')}>{t('עדכון המסלול שלי','Update my path')}</button>}
   </div>
  </div>
 </section>;
}
