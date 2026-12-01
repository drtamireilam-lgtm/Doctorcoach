'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {PersonalHomeActions} from '../lib/home-actions';
import {PremiumHome} from './premium-home';
import {PersonalizedHome} from './personalized-home';
import {Localize,useLanguage} from "../components/language-provider";
import {ArrowRight,HelpCircle,ArrowLeft,Home,UserRound,ClipboardList,History,Menu,BookOpen,Accessibility,MessagesSquare,Settings2,Users,CalendarDays,HeartPulse,Film,Search,Play,ShieldCheck,FolderHeart,Utensils,Dumbbell,X,Stethoscope,Gauge,Phone,UserRoundCog,Gavel} from 'lucide-react';
import {areaFor,areaLinks,mobileTabFor,traineeAreas,isAccountSection,traineePrimaryNav} from '../lib/mobile-navigation';
import {directoryGroups,directoryLabel,searchDirectory,visibleDirectory,type DirectoryEntry,type DirectoryGroup} from '../lib/navigation-directory';
import {anatomy3dLabEnabled} from '../lib/anatomy-lab';
import {TeamProfiles} from './team-profiles';
type Go=(section:string)=>void;
export function AccountShortcut({section,go}:{section:string;go:Go}){
 const english=useLanguage().language==='en',label=english?'Settings & account':'הגדרות וחשבון';
 return <button type="button" className="account-shortcut" data-nav-target="settings" aria-label={label} title={label} aria-current={isAccountSection(section)?'page':undefined} onClick={()=>go('settings')}><Settings2 size={20} aria-hidden="true"/><span>{label}</span></button>;
}
export function HomeIntroduction({go,completed,returning,weeklyWorkouts=null,activeWorkout=false,trainingBlocked=false,workoutAction,exerciseCount,name,programTitle,workoutProgress,nextStepContent,todayWorkoutContent,firstWeekContent,followupContent,firstWeekPrimary=false,personalActions,personalizeOwnerId,personalizationEnabled=false}:{personalActions?:PersonalHomeActions;firstWeekPrimary?:boolean;followupContent?:ReactNode;firstWeekContent?:ReactNode;personalizationEnabled?:boolean;personalizeOwnerId?:string;todayWorkoutContent?:ReactNode;nextStepContent?:ReactNode;programTitle?:string|null;workoutProgress?:{completed:number;planned:number}|null;workoutAction?:ReactNode;exerciseCount?:number;name?:string;go:Go;completed:boolean;returning:boolean;weeklyWorkouts?:number|null;activeWorkout?:boolean;trainingBlocked?:boolean}){
 const props={todayWorkoutContent,nextStepContent,firstWeekContent,followupContent,firstWeekPrimary,personalActions,go,completed,returning,weeklyWorkouts,activeWorkout,trainingBlocked,workoutAction,exerciseCount,name,programTitle,workoutProgress};
 return personalizationEnabled?<PersonalizedHome ownerId={personalizeOwnerId} {...props}/>:<PremiumHome {...props}/>;
}
const directoryIcons:Record<string,typeof Home>={home:Home,training:Dumbbell,play:Play,heart:HeartPulse,readiness:Gauge,consult:Stethoscope,contact:Phone,permissions:UserRoundCog,judge:Gavel,progress:History,nutrition:Utensils,book:BookOpen,anatomy:Accessibility,video:Film,file:FolderHeart,clipboard:ClipboardList,messages:MessagesSquare,calendar:CalendarDays,users:Users,settings:Settings2,shield:ShieldCheck,help:HelpCircle};
export function SearchShortcut({open}:{open:()=>void}){
 const en=useLanguage().language==='en',label=en?'Find anything':'חיפוש באפליקציה';
 return <button type="button" className="dc-find-shortcut" data-nav-target="more" aria-label={label} title={label} onClick={open}><Search size={20} aria-hidden="true"/><span>{en?'Search':'חיפוש'}</span></button>;
}
export function AreaNavigation({section,go,doctorHome=false}:{section:string;go:Go;doctorHome?:boolean}){
 const {language}=useLanguage(),en=language==='en',Arrow=en?ArrowLeft:ArrowRight;
 const area=areaFor(section),links=area&&areaLinks[area];
 if(section==='home'||section==='more'||section==='history'||doctorHome&&section==='dashboard')return null;
 const back=(id:string,label:string)=><button type="button" className="back-link" data-nav-target={id} onClick={()=>go(id)}><Arrow size={18} aria-hidden="true"/>{label}</button>;
 if(isAccountSection(section))return <nav className="dc-section-path" aria-label={en?'Page location':'מיקום באפליקציה'}>{back(section==='settings'?'more':'settings',section==='settings'?(en?'All tools':'כל הכלים'):(en?'Settings':'הגדרות'))}</nav>;
 if(['library','learn','videos'].includes(section))return <nav className="dc-section-tabs" aria-label={en?'Exercises and learning':'תרגילים ולמידה'}>{['library','learn','videos'].map(id=><button type="button" key={id} aria-current={section===id?'page':undefined} className={section===id?'selected':''} data-nav-target={id} onClick={()=>go(id)}>{directoryLabel(id,language)}</button>)}</nav>;
 if(!area)return <nav className="dc-section-path" aria-label={en?'Page location':'מיקום באפליקציה'}>{back('more',en?'All tools':'כל הכלים')}</nav>;
 if(section!==area)return <nav className="dc-section-path" aria-label={en?'Page location':'מיקום באפליקציה'}>{back(area,directoryLabel(area,language)??'')}{<span className="dc-path-current">{directoryLabel(section,language)}</span>}</nav>;
 const secondary=links?.filter(link=>link.id!==section);
 if(!secondary?.length||['home','care','contact'].includes(section))return null;
 return <nav className="dc-section-tabs" aria-label={en?'Related tools':'כלים קשורים'}>{[section,...secondary.map(l=>l.id)].map(id=><button type="button" key={id} aria-current={id===section?'page':undefined} className={id===section?'selected':''} data-nav-target={id} onClick={()=>go(id)}>{directoryLabel(id,language)}</button>)}</nav>;
}
export function AreaMobileNav({section,go,doctorHome=false}:{section:string;go:Go;openMenu?:()=>void;doctorHome?:boolean}){
 const {language}=useLanguage(),en=language==='en',current=mobileTabFor(section),icons={home:Home,plan:Dumbbell,history:History,library:BookOpen,more:Menu};
 const enLabels={home:'Home',plan:'Training',history:'Progress',library:'Library',more:'Tools'};
 if(doctorHome){const items=[{id:'dashboard',he:'בית רפואי',en:'Medical home',Icon:Home},{id:'team',he:'מטופלים',en:'Patients',Icon:Users},{id:'messages',he:'הודעות',en:'Messages',Icon:MessagesSquare},{id:'appointments',he:'תורים',en:'Visits',Icon:CalendarDays},{id:'more',he:'כלים',en:'Tools',Icon:Menu}];return <nav className="mobile-bottom-nav streamlined-bottom dc-task-nav dc-doctor-task-nav" aria-label={en?'Medical navigation':'ניווט רפואי'}>{items.map(({id,he,en:label,Icon})=>{const active=id===section||id==='more'&&!items.some(i=>i.id===section);return <button type="button" key={id} data-nav-target={id} aria-current={active?'page':undefined} className={active?'active':''} onClick={()=>go(id)}><Icon size={22} aria-hidden="true"/><span>{en?label:he}</span></button>})}</nav>;}

 return <nav className="mobile-bottom-nav streamlined-bottom dc-task-nav" aria-label={en?'Main navigation':'ניווט ראשי'}>{traineePrimaryNav.map(item=>{const Icon=icons[item.id],active=current===(item.id==='more'?'menu':item.id);return <button type="button" key={item.id} className={active?'active':''} aria-current={active?'page':undefined} data-nav-target={item.id} onClick={()=>go(item.id)}><Icon size={22} aria-hidden="true"/><span>{en?enLabels[item.id]:item.label}</span></button>})}</nav>;
}
function DirectoryRow({entry,go}:{entry:DirectoryEntry;go:Go}){
 const en=useLanguage().language==='en',Icon=directoryIcons[entry.icon]??Menu,Arrow=en?ArrowRight:ArrowLeft;
 return <button type="button" className="dc-directory-row" data-nav-target={entry.id} onClick={()=>go(entry.id)}><span className="dc-directory-icon"><Icon size={22} aria-hidden="true"/></span><span><strong>{en?entry.en:entry.he}</strong><small>{en?entry.detailEn:entry.detailHe}</small></span><Arrow size={17} aria-hidden="true"/></button>;
}
export function StaffHomeShortcuts({go,staffLinks}:{go:Go;staffLinks:{id:string;label:string}[]}){
 const en=useLanguage().language==='en',entries=visibleDirectory({staffIds:staffLinks.map(l=>l.id)}).filter(e=>e.group==='staff'||e.id==='appointments'&&staffLinks.some(l=>l.id==='appointments'));
 if(!entries.length)return null;
 return <section className="dc-staff-home"><div className="workspace-heading"><div><span className="eyebrow">DoctorCoach</span><h1>{en?'Your team workspace':'סביבת העבודה של הצוות'}</h1><p>{en?'Go straight to the people and tasks you manage.':'גישה ישירה למתאמנים ולמשימות שבטיפולכם.'}</p></div></div><nav className="dc-directory-list" aria-label={en?'Staff shortcuts':'קיצורי הצוות'}>{entries.map(entry=><DirectoryRow key={entry.id} entry={entry} go={go}/>)}</nav></section>;
}
export function MoreArea({go,staffLinks=[],activeWorkout=false,focusSearch=false}:{go:Go;staffLinks?:{id:string;label:string}[];signedIn?:boolean;activeWorkout?:boolean;focusSearch?:boolean}){
 const {language}=useLanguage(),en=language==='en',input=useRef<HTMLInputElement>(null),[query,setQuery]=useState(''),[group,setGroup]=useState<DirectoryGroup|null>(null);
 const entries=visibleDirectory({staffIds:staffLinks.map(l=>l.id),activeWorkout,judgeAvailable:anatomy3dLabEnabled}),results=searchDirectory(query,entries);
 useEffect(()=>{if(focusSearch){setGroup(null);input.current?.focus({preventScroll:true});}},[focusSearch]);
 const searchActive=!!query.trim(),currentGroup=directoryGroups.find(g=>g.id===group),groupRows=entries.filter(e=>e.group===group);
 const groupIcons={training:Dumbbell,progress:History,learning:BookOpen,personal:FolderHeart,team:MessagesSquare,account:Settings2,staff:Users};
 const Arrow=en?ArrowLeft:ArrowRight;
 return <section className="navigation-hub dc-directory" dir={en?'ltr':'rtl'}><div className="workspace-heading"><div><span className="eyebrow">DoctorCoach</span><h1>{en?'Find anything':'כל הכלים'}</h1><p>{en?'Search for a task or browse by topic.':'מה תרצו לעשות? חפשו פעולה או בחרו נושא.'}</p></div></div>
 <div className="dc-directory-search"><Search size={21} aria-hidden="true"/><input ref={input} type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder={en?'e.g. squat, coach, pain, payments':'למשל: סקוואט, תור, כאב, מנוי'} aria-label={en?'Search tools':'חיפוש כלים'}/>{query&&<button type="button" onClick={()=>{setQuery('');input.current?.focus();}} aria-label={en?'Clear search':'נקה חיפוש'}><X size={19}/></button>}</div>
 {searchActive?<section className="dc-directory-group"><h2 role="status">{en?'Search results':'תוצאות חיפוש'} · {results.length}</h2>{results.length?<nav className="dc-directory-list" aria-label={en?'Search results':'תוצאות חיפוש'}>{results.map(entry=><DirectoryRow key={entry.id} entry={entry} go={go}/>)}</nav>:<p>{en?'No match. Try another word or browse all topics.':'לא נמצאו תוצאות. נסו מילה אחרת או עברו בין הנושאים.'}</p>}</section>:currentGroup&&groupRows.length?<section className="dc-directory-group"><button type="button" className="back-link dc-directory-back" onClick={()=>{setGroup(null);window.scrollTo({top:0,behavior:'auto'});}}><Arrow size={18} aria-hidden="true"/>{en?'All categories':'כל הקטגוריות'}</button><h2>{en?currentGroup.en:currentGroup.he}</h2><nav className="dc-directory-list" aria-label={en?currentGroup.en:currentGroup.he}>{groupRows.map(entry=><DirectoryRow key={entry.id} entry={entry} go={go}/>)}</nav></section>:<nav className="dc-directory-categories" aria-label={en?'Browse categories':'בחירה לפי נושא'}>{directoryGroups.map(category=>{const rows=entries.filter(e=>e.group===category.id),Icon=groupIcons[category.id];if(!rows.length)return null;return <button type="button" key={category.id} data-category={category.id} data-nav-target={'category:'+category.id} onClick={()=>{setGroup(category.id);window.scrollTo({top:0,behavior:'auto'});}}><span className="dc-directory-icon"><Icon size={23} aria-hidden="true"/></span><span><strong>{en?category.en:category.he}</strong><small>{rows.slice(0,2).map(e=>en?e.en:e.he).join(' · ')}</small></span><span className="dc-category-count" aria-hidden="true">{rows.length}</span></button>;})}</nav>}
 </section>;
}
export function SiteIntroduction({go,completed}:{go:Go;completed:boolean}){
 const english=useLanguage().language==='en';
 return <Localize>{<div className="care-stack site-introduction"><section className="panel care-form"><span className="eyebrow">DoctorCoach · להמשיך לנוע בצורה חכמה</span><h1>אימון וליווי רפואי — במקום אחד</h1><p>תוכנית אישית, מעקב אחר האימונים וקשר עם הצוות לאורך הדרך.</p><div className="care-actions"><button className="button primary" onClick={()=>go(completed?'plan':'onboarding')}>{completed?'לתוכנית שלי':'הרשמה והיכרות'} <ArrowLeft size={18}/></button><button className="button secondary" onClick={()=>go('consult')} data-no-translate>{english?'Medical consultation with Dr. Tamir Eilam':'ייעוץ רפואי עם ד״ר תמיר עילם'}</button></div></section>
 <TeamProfiles/>
 <section className="panel care-form"><h2>איך זה עובד?</h2><ol className="intro-steps"><li><strong>מכירים אותך</strong><p>ממלאים פרטים ושאלון, ובוחרים אילו נתונים לשתף עם הצוות.</p></li><li><strong>בונים דרך אישית</strong><p>במסלול ליווי מתאמנים בתוכנית שהוקצתה לך. בנייה עצמאית זמינה במנוי אישי פעיל.</p></li><li><strong>מתאמנים ועוקבים</strong><p>מדווחים סטים ומאמץ, רואים התקדמות ונשארים בקשר עם הצוות.</p></li></ol><div className="care-actions"><button className="text-button" onClick={()=>go('stories')}>לסיפורי התקדמות שאושרו לשיתוף</button><button className="text-button" onClick={()=>go('membership')}>מידע על מנוי אישי</button></div></section></div>}</Localize>;
}
export {ContactHub as ContactArea} from './contact-hub';
export {AccountSettingsHub as SettingsArea} from './account-settings-hub';

export function HowItWorks({go}:{go:Go}){return <Localize><section className="panel care-form"><h2>איך זה עובד?</h2><ol className="intro-steps"><li><strong>מכירים אותך</strong><p>ממלאים פרטים ושאלון, ובוחרים אילו נתונים לשתף עם הצוות.</p></li><li><strong>בונים דרך אישית</strong><p>במסלול ליווי מתאמנים בתוכנית שהוקצתה לך. בנייה עצמאית זמינה במנוי אישי פעיל.</p></li><li><strong>מתאמנים ועוקבים</strong><p>מדווחים סטים ומאמץ, רואים התקדמות ונשארים בקשר עם הצוות.</p></li></ol><button className="text-button" onClick={()=>go('stories')}>לסיפורי התקדמות שאושרו לשיתוף</button></section></Localize>;}
