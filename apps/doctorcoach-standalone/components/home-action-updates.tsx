'use client';
import {useEffect} from 'react';
import {ArrowLeft,ArrowRight,CalendarDays,ClipboardCheck,ClipboardList,HeartPulse,MessagesSquare} from 'lucide-react';
import {useCareResource} from '../hooks/use-care';
import {useLanguage} from './language-provider';
import {homeActionItems,homeWeeklyProgress,type PersonalHomeActions,type HomeActionItem,type HomeMessageFeed,type HomeWeeklyReport} from '../lib/home-actions';
import {todayIsrael,type WellnessBundle} from '../lib/wellness';
import {currentWeek} from '../lib/care';

const icons={messages:MessagesSquare,program:ClipboardList,appointment:CalendarDays,checkin:ClipboardCheck,recovery:HeartPulse,readiness:ClipboardCheck};
export function HomeActionUpdates({context,wellness,go}:{context:PersonalHomeActions;wellness:WellnessBundle|null;go:(section:string)=>void}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,Arrow=en?ArrowRight:ArrowLeft;
 const resource=useCareResource<HomeMessageFeed>('/api/messages');
 useEffect(()=>{const refresh=()=>{if(document.visibilityState==='visible')void resource.reload();};window.addEventListener('focus',refresh);document.addEventListener('visibilitychange',refresh);return()=>{window.removeEventListener('focus',refresh);document.removeEventListener('visibilitychange',refresh);};},[resource.reload]);
 const rows=homeActionItems(context,wellness,!resource.error&&resource.status===200&&!resource.loading?resource.data:null,todayIsrael());
 const unavailable=context.primaryTarget!=='messages'&&(!!resource.error||!!resource.data&&resource.data.ownerId!==context.ownerId);
 if(!rows.length&&!unavailable)return null;
 function copy(item:HomeActionItem):[string,string]{
  switch(item.kind){
   case 'messages':return [item.trainingChannel?t('הודעות חדשות בערוץ האימון','New training-channel messages'):t('הודעות חדשות מהצוות','New team messages'),t(`${item.count} הודעות שלא נקראו`,`${item.count} unread messages`)];
   case 'program':return [t('תוכנית מהצוות ממתינה לאישור','Program awaiting your review'),t('לפתיחת התוכנית בתיק האישי','Review the program in your file')];
   case 'appointment':return [t('מפגש קרוב','Upcoming appointment'),new Intl.DateTimeFormat(en?'en-GB':'he-IL',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Jerusalem'}).format(new Date(item.at!))];
   case 'checkin':return [t('דיווח שבועי לצוות','Weekly team check-in'),t('הדיווח זמין בתיק האישי','Your check-in is available in your file')];
   case 'recovery':return [t('מעקב שיקום וכאב','Recovery & pain tracking'),t('צפייה במעקב ובהנחיות שנשמרו','Review saved tracking and guidance')];
   case 'readiness':return item.reported?[t('דיווח מוכנות נשמר היום','Readiness report saved today'),t('אפשר לצפות ולעדכן את הדיווח','View or update your report')]:[t('איך אתם מרגישים היום?','How are you feeling today?'),t('עדכון מוכנות לאימון (רשות)','Optional readiness check-in')];
  }
 }
 return <section data-no-translate className="dc-home-action-updates" aria-label={t('עדכונים ופעולות אישיות','Personal updates & actions')}><header><strong>{t('עוד דברים שחשוב לדעת','Also on your radar')}</strong><small>{t('לפי המידע שנשמר בחשבון שלך','Based on saved account data')}</small></header>
  <div className="dc-home-action-list">{rows.map(item=>{const [title,description]=copy(item),Icon=icons[item.kind];return <button type="button" data-home-action={item.kind} data-nav-target={item.target} key={item.target} onClick={()=>go(item.target)}><span className="dc-home-action-icon"><Icon size={21} aria-hidden="true"/></span><span className="dc-home-action-text"><strong>{title}</strong><small>{description}</small></span>{item.kind==='messages'&&<span className="dc-home-action-count" aria-label={t('הודעות שלא נקראו','Unread messages')}><bdi>{item.count!>99?'99+':item.count}</bdi></span>}<Arrow size={18} aria-hidden="true"/></button>})}</div>
  {unavailable&&<p role="status">{t('מצב ההודעות אינו זמין כרגע.','Message status is temporarily unavailable.')} <button type="button" className="text-button" onClick={()=>void resource.reload()}>{t('ניסיון נוסף','Try again')}</button></p>}
 </section>;
}

export function HomeWeeklyPreview({ownerId}:{ownerId:string}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,week=currentWeek();
 const report=useCareResource<HomeWeeklyReport>('/api/progress?week='+week);
 const value=!report.error&&report.status===200&&!report.loading?homeWeeklyProgress(report.data,ownerId,week):null;
 if(!value)return null;
 const {completed,planned}=value;
 return <span className="dc-home-weekly-preview" data-home-weekly={week} data-no-translate><span><strong><bdi>{completed}{planned!==null&&planned>0?'/'+planned:''}</bdi></strong><small>{planned!==null&&planned>0?t('אימונים מתוך היעד השבועי','Workouts toward your weekly goal'):planned===0?t('אימונים השבוע · יעד שנקבע: 0','Workouts this week · saved goal: 0'):t('אימונים השבוע · טרם הוגדר יעד','Workouts this week · no saved goal')}</small></span>{planned!==null&&planned>0&&<progress max={planned} value={Math.min(completed,planned)} aria-label={t('התקדמות ליעד האימונים השבועי','Progress toward the weekly workout goal')}/>}</span>;
}
