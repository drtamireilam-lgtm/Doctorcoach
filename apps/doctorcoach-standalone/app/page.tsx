'use client';
import {anatomy3dLabEnabled} from '../lib/anatomy-lab';
import {judgeLaunchHref} from '../lib/judge-navigation';


import {homeWorkoutActionAllowed} from '../lib/home-summary';

import {exerciseReturnPath,readExerciseSelection} from '../lib/anatomy-exercise-navigation';
import {allowProgramDraftLeave} from '../lib/program-draft-navigation';
import {useCustomExercises} from '../hooks/use-custom-exercises';
import type {CustomExercise} from '../lib/custom-exercise-types';
import {TeamProfiles} from '../components/team-profiles';



import {feedbackRegion} from '../lib/feedback-topics';
import {Localize, LanguageToggle, useLanguage} from "../components/language-provider";
import {ThemeToggle} from '../components/theme-provider';
import {translateText} from '../lib/localization';
import {recoveryTarget} from '../lib/recovery-navigation';


import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {createPortal,flushSync} from 'react-dom';
import {listenForSessionChange} from '../lib/session-signal';
import {WorkspaceLoadBoundary,WorkspaceLoading} from '../components/workspace-load-boundary';
import {workoutNavigation} from '../lib/workout-navigation';
import { ArrowLeft, ArrowRight, CalendarDays, Check, ClipboardList, Dumbbell, HeartPulse, Home, History, Menu, Play, Settings2, ShieldCheck, UserRound, Users, Film, Gavel, X } from 'lucide-react';
import { exercises, guides } from '../lib/content';






import { AppInstall } from '../components/app-install';
import { WhatsAppBooking } from '../components/whatsapp-booking';
import {AccountShortcut,SearchShortcut,StaffHomeShortcuts,HowItWorks,MoreArea,AreaNavigation,AreaMobileNav,HomeIntroduction,ContactArea,SettingsArea} from '../components/site-areas';
import { useTraining } from '../hooks/use-training';
import {StartButton} from '../components/start-workout-button';


import { FeedbackWorkspace, FeedbackButton, HomeStories, StoriesWorkspace } from '../components/community-entry';

import { useStaffAccess } from '../hooks/use-services';

import {careRequest,useCareResource} from '../hooks/use-care';
import type {OnboardingData} from '../lib/intake';
import {NotificationBell} from '../components/notification-bell';


import {NavigationTour} from '../components/navigation-tour';
import {tourPreference} from '../lib/navigation-tour';
import {TraineeStart} from '../components/trainee-start';
import {FirstWeekGuide} from '../components/first-week-guide';
import {HomeWorkoutFollowup} from '../components/home-workout-followup';
import {firstWeekJourney} from '../lib/first-week';
import {onboardingProfileComplete,traineeNextStep} from '../lib/trainee-next-step';
import {TodayWorkoutPreview} from '../components/today-workout-preview';
import {homePrimaryTarget,hasPendingHomeProgram,type HomeNotificationFeed,type PersonalHomeActions} from '../lib/home-actions';
import {directoryLabel} from '../lib/navigation-directory';
import {doctorHomeEnabled,doctorInitialDestination} from '../lib/doctor-home';
import {isSimpleTrainee,traineeAreas,traineePrimaryNav,mobileTabFor,areaFor,staffDestinations} from '../lib/mobile-navigation';

// Keep secondary workspaces out of the initial home module graph.
const WorkoutPainReport=lazy(()=>import('../components/workout-pain-report').then(m=>({default:m.WorkoutPainReport})));
const ExerciseProgramAction=lazy(()=>import('../components/exercise-program-action').then(m=>({default:m.ExerciseProgramAction})));
const UserManagement=lazy(()=>import('../components/user-management').then(m=>({default:m.UserManagement})));
const ExerciseCatalogMuscleNotes=lazy(()=>import('../components/exercise-muscle-summary').then(m=>({default:m.ExerciseCatalogMuscleNotes})));
const ExerciseAnatomyLinks=lazy(()=>import('../components/exercise-anatomy-links').then(m=>({default:m.ExerciseAnatomyLinks})));
const ExerciseAnatomicalDemo=lazy(()=>import('../components/exercise-anatomical-demo').then(m=>({default:m.ExerciseAnatomicalDemo})));
const InjuryFile=lazy(()=>import('../components/injury-file').then(m=>({default:m.InjuryFile})));
const MembershipWorkspace=lazy(()=>import('../components/membership-workspace').then(m=>({default:m.MembershipWorkspace})));
const DetailPreview=lazy(()=>import('../components/exercise-preview').then(m=>({default:m.DetailPreview})));
const ExerciseLibrary=lazy(()=>import('../components/exercise-library').then(m=>({default:m.ExerciseLibrary})));
const FavoriteButton=lazy(()=>import('../components/exercise-library').then(m=>({default:m.FavoriteButton})));
const InjuryWorkspace=lazy(()=>import('../components/injury-workspace').then(m=>({default:m.InjuryWorkspace})));
const CareWorkspace=lazy(()=>import('../components/care-workspace').then(m=>({default:m.CareWorkspace})));
const TeamWorkspace=lazy(()=>import('../components/care-workspace').then(m=>({default:m.TeamWorkspace})));
const VideoWorkspace=lazy(()=>import('../components/video-workspace').then(m=>({default:m.VideoWorkspace})));
const AppointmentsWorkspace=lazy(()=>import('../components/appointments-workspace').then(m=>({default:m.AppointmentsWorkspace})));
const TrainingDashboard=lazy(()=>import('../components/training-workspace').then(m=>({default:m.TrainingDashboard})));
const PlanWorkspace=lazy(()=>import('../components/training-workspace').then(m=>({default:m.PlanWorkspace})));
const WorkoutWorkspace=lazy(()=>import('../components/training-workspace').then(m=>({default:m.WorkoutWorkspace})));
const HistoryWorkspace=lazy(()=>import('../components/training-history-workspace').then(m=>({default:m.HistoryWorkspace})));
const ConsultationWorkspace=lazy(()=>import('../components/service-workspace').then(m=>({default:m.ConsultationWorkspace})));
const ServiceAdminWorkspace=lazy(()=>import('../components/service-workspace').then(m=>({default:m.ServiceAdminWorkspace})));
const WellnessWorkspace=lazy(()=>import('../components/wellness-workspace').then(m=>({default:m.WellnessWorkspace})));
const LearningArea=lazy(()=>import('../components/learning-area').then(m=>({default:m.LearningArea})));
const OnboardingFlow=lazy(()=>import('../components/onboarding-workspace').then(m=>({default:m.OnboardingFlow})));
const MessagesWorkspace=lazy(()=>import('../components/core-workspaces').then(m=>({default:m.MessagesWorkspace})));
const PrivacyWorkspace=lazy(()=>import('../components/core-workspaces').then(m=>({default:m.PrivacyWorkspace})));
const TeamDashboard=lazy(()=>import('../components/core-workspaces').then(m=>({default:m.TeamDashboard})));


type Section = 'users'|'contact'|'settings'|'onboarding'|'membership'|'home'|'library'|'injuries'|'plan'|'workout'|'history'|'consult'|'pro'|'admin'|'care'|'team'|'videos'|'appointments'|'nutrition'|'recovery'|'feedback'|'learn'|'stories'|'messages'|'privacy'|'dashboard'|'more'|'readiness'|'judge';
const nav: {id: Section; label: string; icon: typeof Home}[] = [
  {id:'users',label:'ניהול משתמשים ומתאמנים',icon:Users},{id:'contact',label:'יצירת קשר',icon:Users},{id:'settings',label:'הגדרות וחשבון',icon:Settings2},{id:'more',label:'עוד',icon:Menu},{id:'judge',label:'Powerlifting Judge',icon:Gavel},{id:'readiness',label:'מוכנות לאימון',icon:HeartPulse},{id:'home',label:'סקירה כללית',icon:Home},{id:'onboarding',label:'היכרות ושאלון',icon:ClipboardList},{id:'library',label:'ספריית תרגילים',icon:Dumbbell},{id:'injuries',label:'אימון סביב פציעה',icon:HeartPulse},{id:'plan',label:'התוכנית שלי',icon:ClipboardList},{id:'membership',label:'מסלול ומנוי',icon:ShieldCheck},{id:'workout',label:'אימון פעיל',icon:Play},{id:'history',label:'היסטוריה והתקדמות',icon:History},{id:'nutrition',label:'תזונה ומדידות',icon:ClipboardList},{id:'recovery',label:'שיקום ומוכנות',icon:HeartPulse},{id:'learn',label:'אנטומיה ולמידה',icon:Film},{id:'feedback',label:'משוב והצעות',icon:Users},{id:'stories',label:'סיפורי התקדמות',icon:History},{id:'care',label:'התיק האישי',icon:UserRound},{id:'messages',label:'הודעות לצוות',icon:Users},{id:'privacy',label:'פרטיות והסכמות',icon:ShieldCheck},{id:'dashboard',label:'לוח הצוות',icon:ClipboardList},{id:'appointments',label:'התורים שלי',icon:CalendarDays},{id:'videos',label:'סרטוני הדרכה',icon:Film},{id:'team',label:'ניהול מתאמנים',icon:Users},{id:'consult',label:'ייעוץ וליווי',icon:CalendarDays},{id:'pro',label:'לאנשי מקצוע',icon:UserRound},{id:'admin',label:'ניהול שירותים',icon:Settings2}
];
function Brand({compact=false,onHome}:{compact?:boolean;onHome:()=>void}) {const {language}=useLanguage();return <Localize><button type="button" className={`brand dc-brand-home ${compact?'brand-compact':'brand-full'}`} onClick={onHome} aria-label={language==='en'?'DoctorCoach — back to home':'DoctorCoach — חזרה לדף הבית'}><img className="brand-art" src="/branding/doctorcoach-drc-v1.webp" width={compact?40:176} height={compact?40:176} alt=""/>{!compact&&<small className="brand-tagline">להמשיך לנוע. בצורה חכמה.</small>}</button></Localize>}
export default function HomePage(){
  // Retire the entire old controller, including outstanding requests and portals.
  // Leave the owner-scoped offline queue intact for the next verified sign-in.
  const [generation,setGeneration]=useState(0);
  useLayoutEffect(()=>listenForSessionChange(()=>flushSync(()=>setGeneration(n=>n+1))),[]);
  return <SessionWorkspace key={generation}/>;
}
function SessionWorkspace(){
  const controller=useTraining();
  const owner=controller.feed.ownerId;
  const identity=owner?'owner:'+owner:controller.auth==='loading'?undefined:controller.auth;
  // Private resources can share a URL across accounts. Reset the whole workspace
  // on a confirmed change, keeping the session listener and same-user drafts alive.
  const [scope,setScope]=useState({identity,epoch:0});
  if(identity!==scope.identity){
    setScope({identity,epoch:scope.identity===undefined?scope.epoch:scope.epoch+1});
  }
  return <AccountWorkspace key={scope.epoch} controller={controller}/>;
}
function SessionCheck({controller}:{controller:ReturnType<typeof useTraining>}){
  const en=useLanguage().language==='en';
  useLayoutEffect(()=>{
    document.documentElement.setAttribute('data-session-check','');
    return ()=>{document.documentElement.removeAttribute('data-session-check');};
  },[]);
  const retry=controller.resumeStatus==='retry'&&!controller.busy;
  return createPortal(<div id="dc-session-check" dir={en?'ltr':'rtl'}>
    <p role="status">{retry
      ?en?'Could not verify your account. Check your connection.':'לא ניתן לאמת את החשבון. בדקו את החיבור.'
      :en?'Checking your account…':'מאמתים את החשבון…'}</p>
    {retry&&<button type="button" className="button primary" onClick={()=>void controller.refresh()}>{en?'Try again':'ניסיון נוסף'}</button>}
  </div>,document.body);
}
function AccountWorkspace({controller}:{controller:ReturnType<typeof useTraining>}){
 const customCatalog=useCustomExercises();const exById=useMemo(()=>new Map(customCatalog.exercises.map(e=>[e.id,e])),[customCatalog.exercises]);
  const {language}=useLanguage();
  const navigation=useRef(workoutNavigation());
  const workoutDirty=useRef(false),painDrafts=useRef(new Set<object>());
 const onWorkoutDraftChange=useCallback((dirty:boolean)=>{workoutDirty.current=dirty;navigation.current.setDirty(dirty||painDrafts.current.size>0);},[]);
 useEffect(()=>{const changed=(event:Event)=>{const {token,dirty}=(event as CustomEvent<{token:object;dirty:boolean}>).detail;if(dirty)painDrafts.current.add(token);else painDrafts.current.delete(token);navigation.current.setDirty(workoutDirty.current||painDrafts.current.size>0);};window.addEventListener('dc-pain-draft',changed);return()=>window.removeEventListener('dc-pain-draft',changed);},[]);
  // The history listener mounts before the language preference is applied.
  const confirmLeave=()=>window.confirm(document.documentElement.lang==='en'?'There are unsaved workout changes or pain reports. Leaving discards these drafts. Leave anyway?':'יש שינויים שטרם נשמרו באימון או בדיווח הכאב. יציאה תמחק את הטיוטות האלה. לצאת בכל זאת?');
  const [recovery,setRecovery]=useState(()=>recoveryTarget(''));
  const [section,setSection]=useState<Section>('home');const [onboardingOpened,setOnboardingOpened]=useState(false);useEffect(()=>{if(section==='onboarding')setOnboardingOpened(true);},[section]); const [resolvingHome,setResolvingHome]=useState(true); const [focusSearch,setFocusSearch]=useState(false); const [selected,setSelected]=useState<string|null>(null); const [menu,setMenu]=useState(false); const [injury,setInjury]=useState(guides[0].name);
  useEffect(()=>{
    if(!menu)return;
    const previous=document.activeElement as HTMLElement|null;
    const sidebar=document.getElementById('site-sidebar');
    const focusable=()=>Array.from(sidebar?.querySelectorAll<HTMLElement>('button,a[href]')??[]).filter(el=>el.offsetParent!==null);
    focusable()[0]?.focus();
    const keydown=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){event.preventDefault();setMenu(false);}
      if(event.key==='Tab'){
        const items=focusable(),first=items[0],last=items[items.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    };
    document.addEventListener('keydown',keydown);
    return()=>{document.removeEventListener('keydown',keydown);previous?.focus({preventScroll:true});};
  },[menu]);
  const staff = useStaffAccess();
  const onboarding=useCareResource<OnboardingData>('/api/onboarding');
  const [homeNotifications,setHomeNotifications]=useState<HomeNotificationFeed|null>(null);
  // The offline exception belongs to the workout alone. Unmount the bell
  // (including its body portal) and forget its home feed until revalidation.
  const notificationOwner=controller.auth==='ready'&&!controller.resumeStatus?controller.feed.ownerId:undefined;
  if(homeNotifications&&homeNotifications.ownerId!==notificationOwner)setHomeNotifications(null);
  const [flowChecked,setFlowChecked]=useState(false);const [tour,setTour]=useState(false);
  useEffect(()=>{if(flowChecked||onboarding.loading)return;if(onboarding.status===401||onboarding.data){setFlowChecked(true);}},[onboarding.data,onboarding.status,onboarding.loading,flowChecked]);
  const { plan, auth, busy, notice: toast, add } = controller;
  // An already-open workout remains usable after connection loss: warm only its module while online.
  useEffect(()=>{if(auth==='ready'&&controller.feed.active&&!controller.offline)void import('../components/training-workspace').catch(()=>{});},[auth,controller.feed.active?.id,controller.offline]);
  useEffect(() => {
    const syncSection = (event?:Event) => {
      // Back can fire popstate followed by hashchange. After a canceled
      // traversal the restored hash lacks the in-memory exercise selection.
      // Reapplying it would unmount the detail view and its unsaved report.
      if(event&&window.location.hash===navigation.current.current())return;
      if(!navigation.current.accept(window.location.hash,confirmLeave)){
        window.history.replaceState(null,'',window.location.pathname+window.location.search+navigation.current.current());
        return;
      }
      const hash = window.location.hash.slice(1).split('?')[0];
      if(window.location.hash&&window.location.hash!=='#launch')setResolvingHome(false);
      setRecovery(recoveryTarget(window.location.hash));
      setSection(nav.some(n => n.id === hash) ? hash as Section : 'home');setFocusSearch(false);
      setSelected(readExerciseSelection(window.location.hash,new Set(exById.keys())));
      setMenu(false);
    };
    syncSection();
    window.addEventListener('popstate', syncSection);
    window.addEventListener('hashchange', syncSection);
    return () => { window.removeEventListener('popstate', syncSection); window.removeEventListener('hashchange', syncSection); };
  }, []);
  const doctorHome=doctorHomeEnabled(staff);
  useEffect(()=>{
    if(!resolvingHome||staff.access==='loading')return;
    setResolvingHome(false);
    const destination=doctorInitialDestination(window.location.hash,staff);
    if(destination&&navigation.current.accept('#'+destination,confirmLeave)){
      window.history.replaceState(null,'','#'+destination);
      setSection(destination);setSelected(null);setMenu(false);
    }
  },[resolvingHome,staff.access,staff.careRole]);
  const homeDestination:Section=doctorHome?'dashboard':'home';
  const go=(s:Section)=>{if(s==='judge'&&!anatomy3dLabEnabled)return false;
    const closingExercise=s==='library'&&s===section&&!!selected;
    if(window.location.hash!=='#'+s&&!allowProgramDraftLeave())return false;
    if(!navigation.current.accept('#'+s,confirmLeave,closingExercise))return false;
    if(s==='judge'){window.location.assign(judgeLaunchHref(language));return true;}
    if(window.location.hash !== '#'+s){
      // Closing a deep link must also retire it on reload and browser Back.
      if(closingExercise)window.history.replaceState(window.history.state,'','#library');
      else window.history.pushState(null,'','#'+s);
    }
    setResolvingHome(false);setRecovery(recoveryTarget('#'+s));setSection(s);setSelected(null);setMenu(false);setFocusSearch(false);window.scrollTo({top:0,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});return true};
  const simpleTrainee=isSimpleTrainee({auth,staffAccess:staff.access,staffRole:staff.careRole??onboarding.data?.staffRole,canAdmin:onboarding.data?.canAdmin,completed:onboarding.data?.intake?.completed});
  const visibleNav=[...(doctorHome?[{id:'dashboard' as const,label:'לוח עבודה רפואי'},{id:'team' as const,label:'מטופלים'},{id:'messages' as const,label:'הודעות'},{id:'appointments' as const,label:'תורים'}]:[]),...traineeAreas,...(anatomy3dLabEnabled?[{id:'judge' as const,label:'Powerlifting Judge'}]:[]),{id:'more' as const,label:'כל הכלים'}].map(a=>({...a,icon:nav.find(n=>n.id===a.id)!.icon}));
  const desktopArea=doctorHome&&['dashboard','team','messages','appointments'].includes(section)?section:areaFor(section);
  const management=useCareResource<{permission:string}>('/api/user-management');
  const staffLinks=[...staffDestinations(staff),...(auth==='ready'&&['member','staff'].includes(staff.access)&&!management.loading&&!management.error&&management.status===200&&management.data?.permission?['users' as Section,'appointments' as Section]:[])];
  const staffNav=nav.filter(n=>staffLinks.includes(n.id));
  const navLabel=(id:string,label:string)=>doctorHome&&id==='dashboard'?(language==='en'?'Medical workspace':'לוח עבודה רפואי'):doctorHome&&id==='team'?(language==='en'?'Patients':'מטופלים'):doctorHome&&id==='home'?(language==='en'?'Personal home':'הבית האישי'):directoryLabel(id,language)??label;
  const otherStaffNav=doctorHome?staffNav.filter(n=>!['dashboard','team','messages','appointments'].includes(n.id)):staffNav;
  const personalHome=auth==='ready'&&staff.access==='member'&&!staff.careRole&&!onboarding.data?.staffRole&&!onboarding.data?.canAdmin;
  const profileForTraining=onboardingProfileComplete(onboarding.data);
  const verifiedOnboarding=auth==='ready'&&onboarding.status===200&&!onboarding.loading&&!onboarding.error&&!!controller.feed.ownerId&&(!onboarding.data?.firstWeek||onboarding.data.firstWeek.ownerId===controller.feed.ownerId);
  const verifiedPersonalProfile=verifiedOnboarding&&profileForTraining;
  const postContext={profileReady:verifiedPersonalProfile,blocked:verifiedOnboarding&&!!onboarding.data?.trainingBlocked,carePath:verifiedOnboarding?onboarding.data?.intake?.answers?.care_path:undefined};
  const showHomeFollowup=personalHome&&verifiedPersonalProfile&&!controller.feed.active;
  const homeActionReady=personalHome&&simpleTrainee&&verifiedPersonalProfile&&homeWorkoutActionAllowed({auth,status:onboarding.status,loading:onboarding.loading,error:onboarding.error,completed:profileForTraining,blocked:!!onboarding.data?.trainingBlocked})&&!!controller.access?.canStart&&(plan.length>0||!!controller.feed.active);

  const showPersonalStep=personalHome&&!homeActionReady&&!postContext.blocked;
  const previousHomeSection=useRef(section);
  useEffect(()=>{const previous=previousHomeSection.current;previousHomeSection.current=section;if(section==='home'&&previous!=='home'&&auth==='ready')void onboarding.reload();},[section,auth,onboarding.reload]);
  const firstWeek=personalHome&&verifiedOnboarding&&onboarding.data&&controller.access?firstWeekJourney({ownerId:controller.feed.ownerId,data:onboarding.data,access:controller.access,planCount:plan.length,active:!!controller.feed.active,completedWorkouts:controller.feed.stats.total,now:Date.now()}):null;
  const pendingHomeProgram=!!controller.feed.ownerId&&verifiedPersonalProfile&&hasPendingHomeProgram(controller.feed.ownerId,homeNotifications);
  const personalStep=verifiedOnboarding&&onboarding.data&&controller.access?traineeNextStep({onboarding:onboarding.data,access:controller.access,planCount:plan.length,active:!!controller.feed.active,completedWorkouts:controller.feed.stats.total,pendingProgram:pendingHomeProgram}).next:null;
  const personalActions:PersonalHomeActions|undefined=personalHome&&controller.feed.ownerId?{ownerId:controller.feed.ownerId,profileReady:verifiedPersonalProfile,blocked:postContext.blocked,canTrain:verifiedPersonalProfile&&!postContext.blocked&&!!controller.access?.canStart&&plan.length>0,active:!!controller.feed.active,primaryTarget:homePrimaryTarget(personalStep,firstWeek?.action??null,postContext.blocked),notifications:homeNotifications?.ownerId===controller.feed.ownerId?homeNotifications:null}:undefined;

  // Keep the existing offline workout usable after a network failure. Other
  // workspaces stay covered until the account can be checked.
  const openWorkout=auth==='ready'&&section==='workout'?controller.feed.active?.id:undefined;
  const [verifiedWorkout,setVerifiedWorkout]=useState<string>();
  if(!controller.resumeStatus&&verifiedWorkout!==openWorkout)setVerifiedWorkout(openWorkout);
  const offlineWorkout=controller.resumeStatus==='retry'&&controller.offline&&openWorkout&&verifiedWorkout===openWorkout;
  const inlineBooking=!selected&&(section==='home'||section==='history');
  return <Localize>{controller.resumeStatus&&!offlineWorkout&&<SessionCheck controller={controller}/>}{<div className={`app-shell dc-ui3 ${simpleTrainee?'trainee-simple':''} ${section==='home'?'premium-home-shell':''}`} dir="rtl"><aside id="site-sidebar" className={`sidebar ${menu?'open':''}`}><div className="sidebar-top"><Brand onHome={()=>go(homeDestination)}/><button className="mobile-close" aria-label="סגירת תפריט" onClick={()=>setMenu(false)}><X size={20}/></button></div><LanguageToggle className="sidebar-language-toggle"/><div className="side-label">הניווט שלך</div><nav aria-label="ניווט ראשי">{visibleNav.map(n=><button key={n.id} data-nav-target={n.id} onClick={()=>go(n.id)} aria-current={desktopArea===n.id?'page':undefined} className={`nav-link ${desktopArea===n.id?'active':''}`}><n.icon size={19} strokeWidth={1.8}/><span data-no-translate>{navLabel(n.id,n.label)}</span>{n.id==='plan'&&plan.length>0&&<em>{plan.length}</em>}</button>)}</nav>{otherStaffNav.length>0&&<><div className="side-label">סביבת הצוות</div><nav aria-label="כלי צוות">{otherStaffNav.map(n=><button key={n.id} className={`nav-link ${section===n.id?'active':''}`} onClick={()=>go(n.id)}><n.icon size={19}/><span data-no-translate>{navLabel(n.id,n.label)}</span></button>)}</nav></>}<div className="sidebar-foot"><div className="side-support"><div className="support-icon"><ShieldCheck size={20}/></div><strong>מתקדמים בקצב שלך</strong><p>אימון מותאם מתחיל בהקשבה לגוף ובבחירה מודעת של העומס.</p><button onClick={()=>go('pro')}>לפגוש את ד״ר תמיר <ArrowLeft size={15}/></button></div><div className="side-credit"><span>© DoctorCoach 2026</span></div></div></aside><div className="main-area"><header className="topbar"><div className="topbar-start"><div className="breadcrumb"><button type="button" className="dc-topbar-home" onClick={()=>go(homeDestination)} aria-label={language==='en'?'DoctorCoach — back to home':'DoctorCoach — חזרה לדף הבית'}><img className="topbar-logo" src="/branding/doctorcoach-drc-v1.webp" alt="" width="36" height="36"/></button>DoctorCoach <span>/</span> <strong data-no-translate>{navLabel(section,nav.find(n=>n.id===section)?.label??'')}</strong></div></div><div className="topbar-end"><SearchShortcut open={()=>{if(section==='more'){document.querySelector<HTMLInputElement>('.dc-directory-search input')?.focus();return;}if(go('more'))setFocusSearch(true)}}/><AccountShortcut section={section} go={s=>go(s as Section)}/>{auth!=='ready'&&<><LanguageToggle className="header-language-toggle"/><ThemeToggle/></>}{notificationOwner&&<NotificationBell key={notificationOwner} ownerId={notificationOwner} onFeed={setHomeNotifications} refreshKey={section} go={s=>go(s as Section)}/>}</div></header><main className={`content view-${section}`}><AreaNavigation section={section} go={s=>go(s as Section)} doctorHome={doctorHome}/>
  {verifiedOnboarding&&!(doctorHome&&section==='dashboard')&&onboarding.data?.trainingBlocked&&<div className="safety-notice" role="status"><HeartPulse size={23}/><div><strong>ממתינה בדיקה רפואית לפני המשך אימון</strong><p>בקשת הבדיקה נשמרה. במקרה חירום פנו לטיפול מיד ואל תמתינו למענה כאן.</p><button className="text-button" data-nav-target="messages" onClick={()=>go('messages')} data-no-translate>{language==='en'?'Message the medical team':'לשליחת הודעה לצוות הרפואי'}</button></div></div>}

  {verifiedOnboarding&&!controller.resumeStatus&&!(doctorHome&&section==='dashboard')&&onboarding.data?.reviews.filter(r=>r.response).slice(0,1).map(r=><div className="note" key={r.id}><strong>{r.reviewer}: </strong>{r.response}</div>)}
  {!['home','contact','settings','onboarding','consult','pro','admin','care','team','appointments','videos','nutrition','recovery','learn','feedback','stories','dashboard'].includes(section)&&auth==='required'&&<div className="auth-note"><ShieldCheck size={18}/><span>לשמירת מועדפים, תוכנית ומעקב אימונים יש להתחבר לחשבון.</span><a href={`/signin-with-chatgpt?return_to=${encodeURIComponent(exerciseReturnPath(section,selected,exercises))}`} target="_top">התחברות <ArrowLeft size={15}/></a></div>}
  {!['home','contact','settings','onboarding','consult','pro','admin','care','team','appointments','videos','nutrition','recovery','learn','feedback','stories','dashboard'].includes(section)&&auth==='loading'&&<div className="auth-note" role="status">טוענים את התוכנית ואת האימונים שלך…</div>}
  {!['home','contact','settings','onboarding','consult','pro','admin','care','team','appointments','videos','nutrition','recovery','learn','feedback','stories','dashboard'].includes(section)&&auth==='error'&&<div className="auth-note" role="alert"><span>לא ניתן לטעון את הנתונים כרגע.</span><button className="text-button" disabled={busy} onClick={()=>controller.refresh()}>ניסיון נוסף</button></div>}
  {controller.feed.active && section === 'plan' && <div className="active-workout-strip"><Play size={21}/><div><strong>יש לך אימון בתהליך</strong><span>{controller.feed.active.completedSets} מתוך {controller.feed.active.plannedSets} סטים הושלמו</span></div><button className="button primary" onClick={()=>go('workout')}>להמשך האימון <ArrowLeft size={16}/></button></div>}
  <div hidden={section!=='onboarding'}>{(onboardingOpened||section==='onboarding')&&<WorkspaceLoadBoundary><Suspense fallback={<WorkspaceLoading/>}>{flowChecked&&(onboarding.data||onboarding.status===401)?<OnboardingFlow key={onboarding.data?.firstWeek?.ownerId??'anonymous'} canBuildProgram={!!controller.access?.canBuild} go={s=>go(s as Section)} hasProgram={!!controller.access?.canStart&&controller.plan.length>0} data={onboarding.data} active={section==='onboarding'} anonymous={onboarding.status===401} onSaved={d=>{onboarding.setData(d);void controller.refresh();}} onClose={()=>go('home')} onTour={()=>setTour(true)}/>:section==='onboarding'?<div className="panel care-empty" role="status">{onboarding.loading?'טוענים את השאלון שלך…':<><p>לא ניתן לטעון את השאלון כרגע.</p><button className="button secondary" onClick={onboarding.reload}>ניסיון נוסף</button></>}</div>:null}</Suspense></WorkspaceLoadBoundary>}</div>
  {section==='library'&&<div hidden={!!selected}><WorkspaceLoadBoundary><Suspense fallback={<WorkspaceLoading/>}><ExerciseLibrary controller={controller} onDetails={setSelected}/></Suspense></WorkspaceLoadBoundary></div>}
  {section==='plan'&&auth==='ready'&&<WorkspaceLoadBoundary><Suspense fallback={<WorkspaceLoading/>}><InjuryFile context="plan"/></Suspense></WorkspaceLoadBoundary>}
  <WorkspaceLoadBoundary key={section+':'+(selected??'')}><Suspense fallback={<WorkspaceLoading/>}>{section==='onboarding'?null:selected?(()=>{const e=exById.get(selected);if(!e)return <div className="panel"><p>התרגיל אינו זמין כרגע. רעננו את הספרייה או חזרו לתוכנית.</p><button className="button secondary" onClick={()=>go('library')}>חזרה</button></div>;return <><button className="back-link" onClick={()=>go('library')}><ArrowRight size={17}/> חזרה</button><div className="page-heading"><span className="eyebrow">מדריך תרגילים / {e.area}</span><h1>{e.name}</h1><p>{e.en}</p></div><div className="detail-grid"><div className="panel detail-main"><div className="detail-visual"><DetailPreview exerciseId={e.id} symbol={e.symbol} linkedUrl={(e as CustomExercise).videoUrl}/><span>{e.kind}</span></div><VideoWorkspace kind="demo" exerciseId={e.id}/>{(e as CustomExercise).videoUrl&&<a href={(e as CustomExercise).videoUrl} target="_blank" rel="noopener noreferrer">צפייה בסרטון הביצוע</a>}<h2>על התרגיל</h2><p>{e.desc}</p><ExerciseCatalogMuscleNotes primary={e.primary} secondary={e.secondary}/><ExerciseAnatomicalDemo key={e.id} exerciseId={e.id}/><ExerciseAnatomyLinks exerciseId={e.id} includePainLink={false}/><WorkoutPainReport controller={controller} context={{exerciseId:e.id,timing:'other',items:[{exerciseId:e.id,name:e.name,en:e.en}]}}/><h3>דגשים לביצוע</h3><ul className="cue-list">{e.cues.map(c=><li key={c}><Check size={17}/>{c}</li>)}</ul><div className="detail-adjust"><div><span>אפשר להתחיל עם</span><strong>{e.easier}</strong></div><div><span>ולהתקדם אל</span><strong>{e.harder}</strong></div></div></div><div className="detail-side"><div className="panel"><span className="eyebrow">{e.dose==='בהתאמה אישית'?'מינון התרגיל':'מינון התחלתי לדוגמה'}</span><h2>{e.dose}</h2><p>רמת קושי: {e.level}</p><ExerciseProgramAction key={(controller.feed.ownerId??controller.auth)+':'+e.id} exerciseId={e.id} controller={controller}/><FavoriteButton exercise={e} controller={controller} inline/></div><FeedbackButton key={e.id} context={'תרגיל: '+e.name} section="exercises" bodyRegion={feedbackRegion(e.group+' '+e.area)}/><div className="note">המינון וההתאמות הם מידע כללי. תרגול סביב פציעה דורש התאמה אישית לפי בדיקה ותגובה לאימון.</div></div></div></>})():section==='users'?<UserManagement/>:section==='more'?<MoreArea go={s=>go(s as Section)} staffLinks={staffNav} signedIn={auth==='ready'} activeWorkout={auth==='ready'&&!!controller.feed.active} focusSearch={focusSearch}/>:section==='membership'?<MembershipWorkspace onChange={()=>{void controller.refresh();}}/>:section==='messages'?<MessagesWorkspace/>:section==='privacy'?<PrivacyWorkspace data={onboarding.data} refresh={onboarding.reload} editProfile={()=>go('onboarding')}/>:section==='dashboard'?<TeamDashboard go={s=>go(s as Section)} clinicianLanding={doctorHome}/>:section==='contact'?<ContactArea go={s=>go(s as Section)}/>:section==='settings'?<SettingsArea go={s=>go(s as Section)} onTour={()=>setTour(true)} canAdmin={staff.access==='staff'}/>:section==='home'&&resolvingHome?<div className="panel care-empty" role="status">{language==='en'?'Loading your workspace…':'טוענים את סביבת העבודה שלך…'}</div>:section==='home'?<>{staffNav.length>0&&!doctorHome&&<StaffHomeShortcuts go={s=>go(s as Section)} staffLinks={staffNav}/>}<HomeIntroduction personalActions={personalActions} firstWeekPrimary={!!firstWeek?.action&&firstWeek.action===personalActions?.primaryTarget} followupContent={showHomeFollowup?<HomeWorkoutFollowup key={'home-followup:'+controller.feed.ownerId} controller={controller} go={go}/>:undefined} firstWeekContent={firstWeek?<FirstWeekGuide journey={firstWeek} go={s=>go(s as Section)} onTour={()=>setTour(true)}/>:undefined} personalizationEnabled personalizeOwnerId={personalHome?controller.feed.ownerId:undefined} todayWorkoutContent={homeActionReady?<TodayWorkoutPreview controller={controller} exerciseName={id=>language==='en'?exById.get(id)?.en:exById.get(id)?.name}/>:undefined} nextStepContent={showPersonalStep?<TraineeStart embedded pendingProgram={pendingHomeProgram} showChecklist={!firstWeek} controller={controller} data={verifiedOnboarding?onboarding.data:null} loading={onboarding.loading} status={onboarding.status} retry={()=>{void onboarding.reload();void controller.refresh();}} go={s=>go(s as Section)}/>:undefined} go={s=>go(s as Section)} completed={!!onboarding.data?.intake?.completed} returning={auth==='ready'} weeklyWorkouts={auth==='ready'?controller.feed.stats.week:null} activeWorkout={!!controller.feed.active} trainingBlocked={personalHome?postContext.blocked:!!onboarding.data?.trainingBlocked} programTitle={controller.access?.programTitle} workoutProgress={controller.feed.active?{completed:controller.feed.active.completedSets,planned:controller.feed.active.plannedSets}:null} exerciseCount={auth==='ready'?plan.length:undefined} name={verifiedOnboarding&&typeof onboarding.data?.intake?.answers?.name==='string'?onboarding.data.intake.answers.name:undefined} workoutAction={verifiedPersonalProfile&&homeWorkoutActionAllowed({auth,status:onboarding.status,loading:onboarding.loading,error:onboarding.error,completed:profileForTraining,blocked:!!onboarding.data?.trainingBlocked})?<StartButton controller={controller} go={go}/>:undefined}/>{auth==='ready'&&staff.access==='loading'&&<p role="status">טוענים את החשבון שלך…</p>}{auth==='ready'&&staff.access==='error'&&<div className="panel" role="alert"><p>לא ניתן לטעון את החשבון כרגע.</p><button className="button secondary" onClick={staff.reload}>ניסיון נוסף</button></div>}{auth!=='ready'&&<HomeStories/>}{staffNav.length>0&&<TrainingDashboard controller={controller} go={go}/>}</>:section==='library'?null:section==='injuries'?<InjuryWorkspace controller={controller} onDetails={setSelected} selection={injury} onSelect={setInjury}/>:section==='nutrition'?<WellnessWorkspace/>:section==='readiness'?<WellnessWorkspace key="readiness" mode="recovery" initialTab="readiness"/>:section==='recovery'?<><button className="back-link" onClick={()=>go(recovery.from)}><ArrowRight size={18}/> {recovery.from==='plan'?'חזרה לתוכנית שלי':recovery.from==='care'?'חזרה לתיק שלי':'חזרה להתקדמות'}</button><WellnessWorkspace key={JSON.stringify(recovery)} mode="recovery" initialTab={recovery.tab} initialEpisodeId={recovery.episodeId} initialRecordId={recovery.recordId}/></>:section==='feedback'?<FeedbackWorkspace/>:section==='learn'?<LearningArea planItems={controller.feed.active?.items??controller.plan} trainingBlocked={onboarding.data?.trainingBlocked!==false} ownerId={controller.feed.ownerId} auth={controller.auth} onExercise={id=>{if(go('library'))setSelected(id);}}/>:section==='stories'?<StoriesWorkspace feed={controller.feed}/>:section==='plan'&&onboarding.data?.trainingBlocked?<div className="panel care-empty"><HeartPulse size={28}/><h2>התוכנית ממתינה למענה הרופא</h2><p>אפשר להמשיך בלמידה וביצירת קשר עם הצוות.</p></div>:section==='plan'?<PlanWorkspace controller={controller} go={go}/>:section==='workout'?<WorkoutWorkspace controller={controller} go={go} onDraftChange={onWorkoutDraftChange} postContext={postContext} guideAvailable={onboarding.status===200&&!onboarding.loading&&!onboarding.error&&profileForTraining&&(!onboarding.data?.firstWeek||onboarding.data.firstWeek.ownerId===controller.feed.ownerId)} blocked={!!onboarding.data?.trainingBlocked}/>:section==='history'?<HistoryWorkspace controller={controller} go={go} weeklyPlanReady={verifiedPersonalProfile&&!postContext.blocked&&!!controller.access?.canStart&&plan.length>0} weeklyBlocked={postContext.blocked}/>:section==='judge'?<section className="panel care-stack"><h1>Powerlifting Judge</h1><p data-no-translate>{anatomy3dLabEnabled?(language==='en'?'Open the experimental video review tool.':'פתיחת כלי ניסיוני לניתוח סרטוני הרמה.'):(language==='en'?'Available in the LAB only.':'זמין בסביבת LAB בלבד.')}</p>{anatomy3dLabEnabled&&<button className="button primary" type="button" onClick={()=>go('judge')} data-no-translate>{language==='en'?'Open Powerlifting Judge':'פתיחת Powerlifting Judge'}</button>}</section>:section==='consult'?<><ConsultationWorkspace canManage={staff.access==='staff'} openAdmin={()=>go('admin')}/></>:section==='care'?<CareWorkspace onEditProfile={()=>go('onboarding')} onPlanChanged={()=>controller.refresh()}/>:section==='team'?<TeamWorkspace/>:section==='videos'?<><div className="workspace-heading"><div><span className="eyebrow">לומדים את התנועה</span><h1>סרטוני הדרכה</h1><p>הדגמות והסברים מהצוות של DoctorCoach.</p></div></div><VideoWorkspace kind="demo"/></>:section==='appointments'?<><div className="workspace-heading"><div><span className="eyebrow">נפגשים ומתקדמים</span><h1>{management.data?.permission?'ניהול ייעוצים':'התורים שלי'}</h1></div></div><AppointmentsWorkspace manage={!!management.data?.permission}/></>:section==='admin'?<ServiceAdminWorkspace access={staff.access} retryAccess={staff.reload} viewCatalog={()=>go('consult')}/>:<><div className="page-heading"><span className="eyebrow">הרופא והמאמן</span><h1>הכירו את ד״ר תמיר עילם</h1><p>DoctorCoach מחברת בין עולם אימוני הכוח לבין חשיבה רפואית על תנועה ועומס.</p></div><TeamProfiles/><HowItWorks go={s=>go(s as Section)}/><div className="info-band"><UserRound size={28}/><div><h3>כלים לאנשי מקצוע</h3><p>הצוות יכול לשייך תוכניות, לעקוב אחר דיווחים ולתת משוב על סרטונים. כל תיק משותף בהזמנה ובאישור המתאמן, עם הרשאות נפרדות למידע רפואי.</p></div></div></>}
  </Suspense></WorkspaceLoadBoundary>
  <footer className="footer"><Brand compact onHome={()=>go(homeDestination)}/><span>DoctorCoach · ד״ר תמיר עילם</span><span>מידע כללי בלבד; אינו תחליף לאבחון רפואי אישי.</span></footer></main></div>{menu&&<button className="mobile-overlay" aria-label="סגירת תפריט" onClick={()=>setMenu(false)}/>}<AreaMobileNav section={section} doctorHome={doctorHome} go={s=>go(s as Section)} openMenu={()=>setMenu(true)}/>{!inlineBooking&&!(doctorHome&&section==='dashboard')&&<WhatsAppBooking/>}{tour&&<NavigationTour key={controller.feed.ownerId??auth} preference={tourPreference({path:onboarding.data?.intake?.answers.care_path,completed:profileForTraining,blocked:!!onboarding.data?.trainingBlocked,personal:personalHome&&onboarding.status===200&&!onboarding.loading&&!onboarding.error})} simpleTrainee={simpleTrainee} activeWorkout={!!controller.feed.active} go={s=>go(s as Section)} done={completed=>{setTour(false);if(completed&&onboarding.data)void careRequest<OnboardingData>('/api/onboarding',{action:'tour',expectedOwnerId:onboarding.data.firstWeek?.ownerId}).then(onboarding.setData).catch(()=>controller.notify('הסיור הסתיים, אך לא הצלחנו לשמור את סימון ההשלמה. אפשר להפעיל אותו שוב בכל עת.'));}}/>}<div className={`toast ${toast?'show':''}`} role="status">{toast}</div></div>}</Localize>
}
