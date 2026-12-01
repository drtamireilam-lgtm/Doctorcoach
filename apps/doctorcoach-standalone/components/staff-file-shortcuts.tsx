'use client';
import {ArrowUpRight,CalendarDays,ClipboardList,Film,HeartPulse,MessageSquare,NotebookPen,Stethoscope,TrendingUp} from 'lucide-react';
import {useLanguage} from './language-provider';
import type {CareBundle} from '../lib/care';

export type OpenStaffFile=(tab:string,focus?:string,record?:string)=>void;
export function StaffFileShortcuts({data,pendingVideos,onOpen}:{data:CareBundle;pendingVideos:number;onOpen:OpenStaffFile}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const active=data.programs.find(p=>p.id===data.activeProgramId),latest=data.training.history[0];
 const cards=[
  {id:'active-program',Icon:ClipboardList,title:t('התוכנית הפעילה','Active program'),value:active?.title??t('אין תוכנית פעילה','No active program'),tab:'programs',focus:'active-program',record:active?.id,detail:t('פתיחת התוכנית','Open program')},
  {id:'workouts-week',Icon:CalendarDays,title:t('אימונים השבוע','Workouts this week'),value:data.training.stats.week,tab:'progress',focus:'week',detail:t('אימונים שנשמרו השבוע','Recorded this week')},
  {id:'workouts-total',Icon:TrendingUp,title:t('אימונים בסך הכול','Total workouts'),value:data.training.stats.total,tab:'progress',focus:'workouts',detail:t('היסטוריית אימונים','Workout history')},
  {id:'latest-workout',Icon:TrendingUp,title:t('אימון אחרון','Latest workout'),value:latest?new Intl.DateTimeFormat(en?'en-GB':'he-IL',{dateStyle:'short',timeZone:'Asia/Jerusalem'}).format(new Date(latest.startedAt)):t('טרם נשמר אימון','No recorded workout'),tab:'progress',focus:latest?'session':'workouts',record:latest?.id,detail:t('פתיחת האימון שנשמר','Open recorded workout')},
  {id:'checkins',Icon:ClipboardList,title:t('דיווחים למענה','Reports to review'),value:data.checkins.filter(c=>!c.reviewedAt).length,tab:'checkins',focus:'pending',detail:t('מתוך הדיווחים שנטענו','Among loaded reports')},
  {id:'videos',Icon:Film,title:t('סרטונים למשוב','Videos to review'),value:pendingVideos,tab:'videos',focus:'pending',detail:t('סרטוני המתאמן','Trainee videos')},
  {id:'notes',Icon:NotebookPen,title:t('הערות והנחיות','Notes and guidance'),value:data.notes.length,tab:'summary',focus:'notes',detail:t('קריאה וכתיבת הערות','Read and add notes')},
 ];
 const quick=[{id:'messages',Icon:MessageSquare,title:t('הודעות','Messages'),tab:'messages'}, ...(data.canViewMedical?[{id:'timeline',Icon:CalendarDays,title:t('ציר זמן רפואי','Medical timeline'),tab:'progress',focus:'timeline'},{id:'medical',Icon:Stethoscope,title:t('תיק רפואי','Medical record'),tab:'documents',focus:'medical-background'},{id:'documents',Icon:HeartPulse,title:t('מסמכים ובדיקות','Documents and tests'),tab:'documents',focus:'medical-documents'},{id:'recommendations',Icon:Stethoscope,title:t('המלצות הרופא','Medical recommendations'),tab:'documents',focus:'medical-recommendations'}]:[])];
 return <section className="panel staff-file-shortcuts" data-no-translate><div><h2>{t('סקירה וקיצורי דרך','Overview and shortcuts')}</h2><p className="care-muted">{t('לחצו על כל נתון כדי לפתוח את האזור המתאים בתיק הזה.','Select any metric to open its relevant section in this file.')}</p></div><div className="staff-file-shortcut-grid">{cards.map(({id,Icon,title,value,tab,focus,record,detail})=><button type="button" data-staff-metric={id} className="staff-file-metric" key={id} onClick={()=>onOpen(tab,focus,record)}><Icon size={21} aria-hidden="true"/><ArrowUpRight className="staff-file-arrow" size={16} aria-hidden="true"/><span>{title}</span><strong className={typeof value==='number'?'staff-file-metric-number':'staff-file-metric-value'} data-no-translate>{value}</strong><small>{detail}</small></button>)}</div><div className="care-actions staff-file-quick-links">{quick.map(({id,Icon,title,tab,focus})=><button key={id} type="button" className="button secondary" data-staff-action={id} onClick={()=>onOpen(tab,focus)}><Icon size={18} aria-hidden="true"/>{title}<ArrowUpRight size={14} aria-hidden="true"/></button>)}</div></section>;
}
