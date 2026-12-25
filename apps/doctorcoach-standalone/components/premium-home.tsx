'use client';
import {lazy,Suspense,useState,useEffect,useRef,type ReactNode} from 'react';
import type {HomeArrangement,HomePrimary,HomeSecondary} from '../lib/home-layout';
import {ArrowLeft,ArrowRight,HeartPulse,FolderHeart,UserRound,Watch,MessagesSquare,CalendarDays,Stethoscope,TrendingUp,Dumbbell,BookOpen,Accessibility,Gavel,Utensils} from 'lucide-react';
import {WhatsAppBooking} from './whatsapp-booking';
import {useCareResource} from '../hooks/use-care';
import type {ActivityFeed} from '../lib/activity';
import type {WellnessBundle} from '../lib/wellness';
import type {TeamPhoto} from '../lib/team-photo-store';
import {anatomy3dLabEnabled} from '../lib/anatomy-lab';
import {homeSummary} from '../lib/home-summary';
import {ownedWellness,type PersonalHomeActions} from '../lib/home-actions';
import {SmartGoals} from './smart-goals';
import {HomeActionUpdates,HomeWeeklyPreview} from './home-action-updates';
import {useLanguage} from './language-provider';
import {PremiumCard,ProgressRing} from './premium-ui';
import {PatientConsultationReminders} from './consultation-reminders';
import {TeamPortrait} from './team-profiles';

export type DashboardProps={personalActions?:PersonalHomeActions;firstWeekPrimary?:boolean;followupContent?:ReactNode;firstWeekContent?:ReactNode;arrangement?:HomeArrangement;layoutControl?:ReactNode;todayWorkoutContent?:ReactNode;nextStepContent?:ReactNode;go:(section:string)=>void;completed:boolean;returning:boolean;weeklyWorkouts:number|null;activeWorkout:boolean;trainingBlocked:boolean;workoutAction?:ReactNode;exerciseCount?:number;name?:string;programTitle?:string|null;workoutProgress?:{completed:number;planned:number}|null};
const HomeStepsPanel=lazy(()=>import('./activity-dashboard').then(m=>({default:m.ActivityDashboard})));
export function PremiumHome({go,completed,returning,weeklyWorkouts,activeWorkout,trainingBlocked,workoutAction,exerciseCount,name,programTitle,workoutProgress,nextStepContent,todayWorkoutContent,firstWeekContent,followupContent,firstWeekPrimary,personalActions,arrangement,layoutControl}:DashboardProps){
 const english=useLanguage().language==='en',Arrow=english?ArrowRight:ArrowLeft;
 const t=(he:string,en:string)=>english?en:he;
 const activity=useCareResource<ActivityFeed>('/api/activity'),wellness=useCareResource<WellnessBundle>('/api/wellness'),photos=useCareResource<{photos:TeamPhoto[]}>('/api/team-photos');
 // Keep the visual shell mounted during initial account verification; reload
 // private resources only when an already verified account really changes.
 const owner=personalActions?.ownerId,lastOwner=useRef(owner);
 useEffect(()=>{if(owner){if(lastOwner.current&&lastOwner.current!==owner){void activity.reload();void wellness.reload();}lastOwner.current=owner;}},[owner,activity.reload,wellness.reload]);
 const tamirPhoto=!photos.error?photos.data?.photos?.find(p=>p.memberId==='tamir'):undefined;
 const personalWellness=personalActions&&wellness.status===200&&!wellness.loading&&!wellness.error?ownedWellness(personalActions.ownerId,wellness.data):null;
 const [expandedScope,setExpandedScope]=useState<string|null>(null);
 const stepsButton=useRef<HTMLButtonElement>(null);
 const availableActivity=returning&&!activity.loading&&!activity.error&&(!owner||activity.data?.accountScope===owner)?activity.data:null;
 const stepScope=returning?(owner??availableActivity?.accountScope??null):null;
 const stepsOpen=!!stepScope&&stepScope===expandedScope;
 const showSteps=()=>{
  if(!stepScope){void activity.reload();return;}
  setExpandedScope(stepScope);
  requestAnimationFrame(()=>stepsButton.current?.scrollIntoView({block:'start'}));
 };
 const hideSteps=()=>{setExpandedScope(null);void activity.reload();};
 useEffect(()=>{setExpandedScope(null);},[stepScope]);
 useEffect(()=>{
  if(!returning||stepsOpen)return;
  const refresh=()=>{if(document.visibilityState==='visible')void activity.reload();};
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('online',refresh);
  return()=>{document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh);};
 },[returning,stepsOpen,activity.reload]);
 const summary=homeSummary(availableActivity,returning&&!wellness.error?(personalActions?personalWellness:wellness.data):null);
 const next=trainingBlocked?'messages':activeWorkout?'workout':completed?'plan':'onboarding';
 const connection=availableActivity?.connection??null;
 const primaryOrder:HomePrimary[]=arrangement?.primary??['training','progress','consult'];
 const secondaryOrder:HomeSecondary[]=arrangement?.secondary??['metrics','learning','support'];
 const chapterShortcuts:Record<HomeSecondary,{icon:typeof TrendingUp;title:string;description:string}>={
  metrics:{icon:TrendingUp,title:t('מדדים','Metrics'),description:t('מדדים ופעילות','Metrics and activity')},
  learning:{icon:BookOpen,title:t('למידה','Learning'),description:t('אנטומיה וספריית תרגילים','Anatomy and exercise library')},
  support:{icon:FolderHeart,title:t('ליווי','Support'),description:t('תיק אישי, צוות ותורים','Personal file, team and appointments')},
 };
 function jumpToChapter(id:HomeSecondary){
  // This is an in-page jump, not SPA navigation: preserve #home and the current action state.
  const heading=document.getElementById('dc-home-'+id);
  if(!heading)return;
  heading.focus({preventScroll:true});
  heading.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
 }

 const updates=personalActions?.profileReady?<HomeActionUpdates key={personalActions.ownerId} context={personalActions} wellness={personalWellness} go={go}/>:null;
 const carePrimary=personalActions?.primaryTarget==='care'||personalActions?.primaryTarget==='messages';
 const primaryTitle=carePrimary?t('הליווי שלי','My care and support'):personalActions?.primaryTarget==='onboarding'?t('מתחילים יחד','Let’s get started'):personalActions?.primaryTarget==='membership'||personalActions?.primaryTarget==='contact'?t('הצעד הבא שלי','My next step'):t('האימונים שלי','My training');
 const taskReminders=owner?<PatientConsultationReminders key={'consultation-tasks:'+owner} ownerId={owner}/>:null;
 const dailyActions=(updates||followupContent||taskReminders)?<div className="dc-home-daily-actions">{followupContent}{taskReminders}{updates}</div>:null;
 const primaryCards:Record<HomePrimary,ReactNode>={training:firstWeekPrimary&&firstWeekContent?<div key="training" data-home-destination="plan" className="dc-home-journey-primary">{firstWeekContent}{dailyActions}</div>:<PremiumCard key="training" className="dc-premium-hero dc-home-training-card">
     <div className="dc-home-art dc-home-training-art">{carePrimary?<img className="dc-ui3-hero-image" src="/doctorcoach-clear/support-cover.webp" alt="" width="1080" height="608" fetchPriority="high"/>:<img className="dc-ui3-hero-image" src="/doctorcoach-clear/training-cover.webp" alt="" width="1439" height="810" fetchPriority="high"/>}<span className="dc-home-art-symbol">{carePrimary?<HeartPulse size={25} aria-hidden="true"/>:<Dumbbell size={25} aria-hidden="true"/>}</span></div>
     <div className="dc-premium-hero-content dc-home-card-copy" data-home-destination="plan">
      <h2>{primaryTitle}</h2>
      {nextStepContent??<><span className="dc-premium-kicker">{trainingBlocked?t('ממתינים למענה רפואי','Medical review pending'):programTitle||t('האימון הבא שלך','Your next workout')}</span><p>{trainingBlocked?t('ממתינים לבירור רפואי לפני אימון חדש','Medical review required before a new workout'):activeWorkout?t('ממשיכים מאיפה שעצרת','Continue where you left off'):exerciseCount?`${exerciseCount} ${t('תרגילים בתוכנית','exercises in your program')}`:t('התוכנית האישית, בחירת האימון ודיווח סטים','Your personal program, workout selection and set logging')}</p>
      {todayWorkoutContent}
      {activeWorkout&&workoutProgress&&workoutProgress.planned>0&&!trainingBlocked&&<div className="dc-ui3-workout-progress"><label htmlFor="home-workout-progress"><bdi dir="ltr">{workoutProgress.completed} / {workoutProgress.planned}</bdi> {t('סטים הושלמו','sets complete')}</label><progress id="home-workout-progress" value={workoutProgress.completed} max={workoutProgress.planned}/></div>}
      {workoutAction&&!trainingBlocked?workoutAction:<button type="button" className="button primary" data-nav-target={next} onClick={()=>go(next)}>{trainingBlocked?t('לשליחת הודעה לצוות הרפואי','Message the medical team'):activeWorkout?t('המשך אימון','Resume workout'):completed?t('לתוכנית האימון','My program'):t('מתחילים בהיכרות','Get started')}<Arrow size={18}/></button>}</>}
     </div>
     {personalActions&&dailyActions}
    </PremiumCard>,progress:<button key="progress" type="button" className="dc-home-visual-card dc-home-progress-card" data-home-destination="history" data-nav-target="history" onClick={()=>go('history')}>
     <div className="dc-home-art dc-home-progress-art" aria-hidden="true"><img src="/doctorcoach-clear/progress-cover.webp" alt="" width="1080" height="608" loading="lazy" decoding="async"/><span className="dc-home-art-symbol"><TrendingUp size={25}/></span></div>
     <span className="dc-home-card-copy"><strong>{t('ההתקדמות שלי','My progress')}</strong><small>{t('היסטוריית אימונים, משקלים, גרפים ופעילות','Workout history, weights, charts and activity')}</small>{personalActions?.profileReady&&<HomeWeeklyPreview key={personalActions.ownerId} ownerId={personalActions.ownerId}/>}<span className="dc-home-card-action">{t('לצפייה בהתקדמות','View my progress')}<Arrow size={19} aria-hidden="true"/></span></span>
    </button>,consult:<button key="consult" type="button" className="dc-home-visual-card dc-home-consult-card" data-home-destination="consult" data-nav-target="consult" aria-label={t('ייעוץ רפואי עם ד״ר תמיר עילם — מידע וקביעת ייעוץ','Medical consultation with Dr. Tamir Eilam — details and booking')} onClick={()=>go('consult')}>
     <div className="dc-home-art dc-home-medical-art"><img className="dc-home-consult-cover" src="/doctorcoach-clear/consult-cover.webp" alt="" width="1080" height="608" loading="lazy" decoding="async"/>{tamirPhoto&&<div className="dc-home-medical-portrait"><TeamPortrait photo={tamirPhoto} name={t('ד״ר תמיר עילם','Dr. Tamir Eilam')} initials="TE" fallback={<Stethoscope size={30} strokeWidth={1.5} aria-hidden="true"/>}/></div>}<span className="dc-home-art-symbol"><Stethoscope size={25} aria-hidden="true"/></span></div>
     <span className="dc-home-card-copy"><strong>{t('ייעוץ רפואי עם ד״ר תמיר עילם','Medical consultation with Dr. Tamir Eilam')}</strong><small>{t('ליווי רפואי אישי, פציעות והתאמת פעילות גופנית','Personal medical guidance, injuries and adapted activity')}</small><span className="dc-home-card-action">{t('מידע וקביעת ייעוץ','Consultation details & booking')}<Arrow size={19} aria-hidden="true"/></span></span>
    </button>};
 const chapters:Record<HomeSecondary,ReactNode>={metrics:<section key="metrics" id="dc-home-section-metrics" className="dc-home-chapter" aria-labelledby="dc-home-metrics">
   <header className="dc-home-chapter-heading"><span aria-hidden="true">{String(secondaryOrder.indexOf('metrics')+2).padStart(2,'0')}</span><div><h2 id="dc-home-metrics" tabIndex={-1}>{t('איך אני מתקדם?','How am I doing?')}</h2><p>{t('הנתונים שלך, במבט אחד','Your data at a glance')}</p></div></header>
   <PremiumCard className="dc-ui3-week"><h2>{personalActions?t('מדדים ופעילות','Metrics & activity'):t('ההתקדמות השבועית','Weekly progress')}</h2><div className="dc-ui3-rings">
    <button type="button" data-nav-target="history" onClick={()=>go('history')}><ProgressRing value={weeklyWorkouts===null?'—':String(weeklyWorkouts)} label={t('אימונים שבוצעו','Workouts done')} detail={t('ב־7 הימים האחרונים','Last 7 days')}/></button>
    <button type="button" onClick={()=>returning?showSteps():go('history')}><ProgressRing value={summary.steps===null?'—':summary.steps.toLocaleString(english?'en-US':'he-IL')} label={t('צעדים היום','Steps today')} progress={summary.steps!==null&&summary.stepGoal?summary.steps/summary.stepGoal*100:null} detail={summary.steps===null?t('אין נתון זמין','No data available'):t('מהמקור המאושר שלך','From your authorized source')}/></button>
    <button type="button" data-nav-target="readiness" onClick={()=>go('readiness')}><ProgressRing value={summary.energy===null?'—':`${summary.energy}/10`} label={summary.energy===null?t('מוכנות','Readiness'):t('אנרגיה מדווחת','Reported energy')} detail={summary.energyDay??t('לבדיקת מוכנות','Check readiness')}/></button>
    <button type="button" data-nav-target="recovery" onClick={()=>go('recovery')}><ProgressRing value={summary.recoveryPain===null?'—':`${summary.recoveryPain}/10`} label={t('מעקב כאב','Pain tracking')} detail={summary.recoveryDay?`${t('דיווח עצמי','Self-report')} · ${summary.recoveryDay}`:t('אין דיווח שיקום זמין','No recovery report available')}/></button>
   </div></PremiumCard>
   <PremiumCard className="dc-ui3-activity"><div className="dc-ui3-activity-heading"><Watch size={22} aria-hidden="true"/><div><h2>{t('הפעילות שלך, מסונכרנת','Your connected activity')}</h2><p>{!returning?t('לצפייה בפעילות, התחברו לחשבון','Sign in to view activity'):activity.error?t('מצב החיבור אינו זמין','Connection status unavailable'):activity.loading?t('בודקים את החיבור…','Checking connection…'):connection?`${connection.platform==='apple_shortcuts'?'Apple Shortcuts':connection.platform==='healthkit'?'Apple Health':'Health Connect'} · ${connection.status==='connected'?t('מחובר','Connected'):t('נדרשת בדיקת החיבור','Check connection')}`:t('אין מכשיר מחובר','No device connected')}</p></div></div>
    {returning&&activity.loading&&<p role="status">{t('טוענים את נתוני הפעילות…','Loading activity…')}</p>}
    {returning&&activity.error&&<div role="alert"><p>{t('נתוני הפעילות אינם זמינים כרגע.','Activity data is currently unavailable.')}</p><button type="button" className="button secondary" onClick={()=>void activity.reload()}>{t('ניסיון נוסף','Try again')}</button></div>}
    {connection?.lastSyncAt&&<p className="care-muted">{t('סנכרון אחרון','Last synced')}: <time dateTime={connection.lastSyncAt}>{new Date(connection.lastSyncAt).toLocaleString(english?'en-GB':'he-IL')}</time></p>}
    <p>{t('באייפון אפשר לשלוח את סך הצעדים דרך ״קיצורים״. פתחו את ״צעדים היום״ כדי להתחבר.','On iPhone, open Steps today to connect Apple Shortcuts.')}</p><button type="button" className="button secondary" onClick={()=>go('history')}>{t('פעילות, חיבורים ואימוני אירובי','Activity, connections & cardio')}<Arrow size={16}/></button>
   </PremiumCard>
   {returning&&wellness.error&&<p className="dc-ui3-data-notice" role="alert">{t('לא ניתן לטעון דיווחי מוכנות ושיקום כרגע.','Readiness and recovery reports are currently unavailable.')} <button type="button" className="text-button" onClick={()=>void wellness.reload()}>{t('ניסיון נוסף','Try again')}</button></p>}
  </section>,learning:<section key="learning" id="dc-home-section-learning" className="dc-home-chapter" aria-labelledby="dc-home-learning">
   <header className="dc-home-chapter-heading"><span aria-hidden="true">{String(secondaryOrder.indexOf('learning')+2).padStart(2,'0')}</span><div><h2 id="dc-home-learning" tabIndex={-1}>{t('לומדים ומתרגלים','Learn & practice')}</h2><p>{t('מכירים את הגוף ומשפרים את הביצוע','Understand the body and improve your technique')}</p></div></header>
   <div className="dc-home-learning-grid">
    <button type="button" className="dc-home-visual-card" data-home-destination="learn" data-nav-target="learn" onClick={()=>go('learn')}><div className="dc-home-art dc-home-anatomy-art"><img src="/doctorcoach-clear/anatomy-cover.webp" alt="" width="1080" height="608" loading="lazy" decoding="async"/><span className="dc-home-art-symbol"><Accessibility size={25} aria-hidden="true"/></span></div><span className="dc-home-card-copy"><strong>{t('אנטומיה ולמידה','Anatomy & learning')}</strong><small>{t('מפת הגוף, שרירים, מפרקים ותנועה','Explore the body, muscles, joints and movement')}</small><span className="dc-home-card-action">{t('למפת הגוף','Explore anatomy')}<Arrow size={19} aria-hidden="true"/></span></span></button>
    <button type="button" className="dc-home-visual-card" data-home-destination="library" data-nav-target="library" onClick={()=>go('library')}><div className="dc-home-art dc-home-exercise-art"><img src="/doctorcoach-clear/exercises-cover.webp" alt="" loading="lazy" decoding="async" width="1080" height="608"/><span className="dc-home-art-symbol"><BookOpen size={25} aria-hidden="true"/></span></div><span className="dc-home-card-copy"><strong>{t('ספריית תרגילים ומתיחות','Exercise & stretch library')}</strong><small>{t('בחרו תרגיל, ראו הדגמה והכירו את השרירים הפעילים','Find an exercise, watch the demo and see which muscles work')}</small><span className="dc-home-card-action">{t('למציאת תרגיל','Find an exercise')}<Arrow size={19} aria-hidden="true"/></span></span></button>
   </div>
  </section>,support:<section key="support" id="dc-home-section-support" className="dc-home-chapter" aria-labelledby="dc-home-support">
   <header className="dc-home-chapter-heading"><span aria-hidden="true">{String(secondaryOrder.indexOf('support')+2).padStart(2,'0')}</span><div><h2 id="dc-home-support" tabIndex={-1}>{t('הליווי שלך','Your support')}</h2><p>{t('התיק האישי, הצוות והתורים שלך','Your file, team and appointments')}</p></div></header>
   <div className="dc-home-support-panel"><div className="dc-home-art dc-home-support-art"><img src="/doctorcoach-clear/support-cover.webp" alt="" width="1080" height="608" loading="lazy" decoding="async"/><span className="dc-home-art-symbol"><FolderHeart size={25} aria-hidden="true"/></span></div>
   <nav className="dc-home-support-list" aria-label={t('הליווי שלך','Your support')}>{[
    {id:'care',icon:FolderHeart,label:t('התיק שלי','My file')},{id:'messages',icon:MessagesSquare,label:t('הודעות לצוות','Team messages')},{id:'appointments',icon:CalendarDays,label:t('התורים שלי','My appointments')},{id:'nutrition',icon:Utensils,label:t('תזונה קלינית · ליאור זליקסון','Clinical nutrition · Lior Zelikson')},{id:'recovery',icon:HeartPulse,label:t('שיקום ומעקב כאב','Recovery & pain tracking')}
   ].map(({id,icon:Icon,label})=><button type="button" key={id} data-nav-target={id} onClick={()=>go(id)}><Icon size={24} aria-hidden="true"/><strong>{label}</strong><Arrow size={18} aria-hidden="true"/></button>)}</nav>
   </div>
   <button type="button" className="button secondary dc-home-all-tools" onClick={()=>go('more')}>{t('לכל הכלים והאפשרויות','All tools and actions')}<Arrow size={18}/></button>
  </section>};
 return <div className="dc-premium dc-ui3-home dc-home-story" dir={english?'ltr':'rtl'}>
  <header className="dc-ui3-greeting"><div><span className="dc-premium-kicker">DoctorCoach</span><h1>{t('שלום','Hello')}{name?', '+name:''}</h1><p>{returning?t('מה תרצו לעשות היום?','What would you like to do today?'):t('האימון, הבריאות והלמידה שלך — במקום אחד','Your training, health and learning — together')}</p></div>
   <div className="dc-home-quick-links">
    <button type="button" className="dc-icon-button dc-home-profile" onClick={()=>go('care')} aria-label={t('התיק שלי','My file')} data-nav-target="care"><UserRound size={22} aria-hidden="true"/><span>{t('התיק שלי','My file')}</span></button>
    <WhatsAppBooking/>
   </div>
  </header>
  {returning&&<section data-home-steps="" style={{minWidth:0,gridColumn:'1 / -1'}} aria-label={t('מד צעדים','Step counter')}>
   <button ref={stepsButton} className="button secondary" type="button" style={{width:'100%',display:'flex',flexWrap:'wrap',gap:'0.65rem',alignItems:'center',justifyContent:'space-between',minHeight:52,scrollMarginTop:96,whiteSpace:'normal'}} disabled={!stepScope&&activity.loading} aria-expanded={stepsOpen} aria-controls="dc-today-steps" onClick={stepsOpen?hideSteps:showSteps}>
    <span style={{display:'inline-flex',alignItems:'center',gap:'0.5rem'}}><Watch size={20} aria-hidden="true"/>{t('צעדים היום','Steps today')}</span>
    {!stepsOpen&&<bdi dir="ltr" style={{fontVariantNumeric:'tabular-nums'}}>{activity.loading?'…':summary.steps===null?'—':summary.steps.toLocaleString(english?'en-US':'he-IL')}{summary.stepGoal?' / '+summary.stepGoal.toLocaleString(english?'en-US':'he-IL'):''}</bdi>}
    <span>{stepsOpen?t('סגירה','Close'):!stepScope?t(activity.loading?'בטעינה…':'ניסיון נוסף',activity.loading?'Loading…':'Retry'):t('פירוט וחיבור','Details & sync')}</span>
   </button>
   <div id="dc-today-steps" hidden={!stepsOpen}>{stepsOpen&&<Suspense fallback={<p role="status">{t('טוענים נתוני צעדים…','Loading steps…')}</p>}><HomeStepsPanel key={stepScope} expanded/></Suspense>}</div>
  </section>}
  <nav className="dc-home-section-index" aria-label={t('קפיצה בתוך דף הבית','Jump within home')}>
   <span className="dc-home-section-index-label">{t('קפיצה לאזור בדף','Jump to a section')}</span>
   <div className="dc-home-section-index-items">{secondaryOrder.map(id=>{const shortcut=chapterShortcuts[id],Icon=shortcut.icon;return <button type="button" key={id} data-home-jump={id} aria-controls={'dc-home-section-'+id} aria-label={t('קפיצה לאזור: ','Jump to section: ')+shortcut.description} onClick={()=>jumpToChapter(id)}><Icon size={19} strokeWidth={1.8} aria-hidden="true"/><span>{shortcut.title}</span></button>;})}</div>
  </nav>
  <section className="dc-home-chapter dc-home-action-center" data-home-action-center={personalActions?'personal':'general'} aria-labelledby="dc-home-start">
   <header className="dc-home-chapter-heading"><span aria-hidden="true">01</span><div><h2 id="dc-home-start">{personalActions?t('מה עושים היום?','Your actions today'):t('מתחילים מכאן','Start here')}</h2><p>{personalActions?t('הצעד הבא, עדכוני הצוות וההתקדמות שלך במקום אחד','Your next step, team updates and progress in one place'):t('שלוש הפעולות המרכזיות שלך','Your three main actions')}</p></div></header>
   <div className="dc-home-primary-grid" data-home-primary-first={primaryOrder[0]}>{primaryOrder.map(id=>primaryCards[id])}</div>
  </section>
  {!firstWeekPrimary&&firstWeekContent}
  {!personalActions&&followupContent}
  {owner&&returning&&<SmartGoals key={'goals:'+owner} ownerId={owner}/>}
  {layoutControl}
  {anatomy3dLabEnabled&&<section className="dc-judge-shortcut-area" aria-label="Powerlifting Judge"><button type="button" className="dc-judge-shortcut" data-nav-target="judge" onClick={()=>go('judge')} aria-label="Powerlifting Judge"><span className="dc-judge-art"><img src="/doctorcoach-clear/judge-cover.webp" alt="" width="1080" height="608" loading="lazy" decoding="async"/><span className="dc-judge-symbol"><Gavel size={26} strokeWidth={1.8} aria-hidden="true"/></span></span><span className="dc-judge-copy"><strong dir="ltr">Powerlifting Judge</strong><small>{t('סקוואט, בנץ׳ ודדליפט · ניתוח סרטון ותרגול פקודות','Squat, bench & deadlift · video review and command practice')}</small><span className="dc-judge-badge">{t('LAB · ניסיוני','LAB · Experimental')}</span></span><Arrow size={23} aria-hidden="true"/></button></section>}
  {secondaryOrder.map(id=>chapters[id])}
 </div>;
}
