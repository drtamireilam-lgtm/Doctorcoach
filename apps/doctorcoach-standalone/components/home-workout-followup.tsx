'use client';
import {useCallback,useEffect,useState} from 'react';
import {CalendarDays,ChevronDown,ArrowRight,ArrowLeft} from 'lucide-react';
import type {TrainingController} from '../hooks/use-training';
import {recentWorkoutFollowup,type CheckInTarget} from '../lib/post-workout-coach';
import {scheduleWorkoutHistoryReveal} from '../lib/workout-history-navigation';
import {useLanguage} from './language-provider';
import {WorkoutFollowupForm} from './workout-context';
export function HomeWorkoutFollowup({controller,go}:{controller:TrainingController;go:(section:'history')=>boolean}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,Arrow=en?ArrowRight:ArrowLeft;
 const [opened,setOpened]=useState<(CheckInTarget&{pending:boolean})|null>(null);
 const setPending=useCallback((pending:boolean)=>{
  setOpened(current=>current&&current.pending!==pending?{...current,pending}:current);
 },[]);
 const report=recentWorkoutFollowup(controller.feed.history,new Date().toISOString(),opened?.pending?opened:undefined);
 const open=!!report&&opened?.id===report.session.id&&opened.day===report.day;
 useEffect(()=>{if(!open)setOpened(null);},[open]);
 if(!report)return null;
 const {session,day,count}=report;
 const label=new Intl.DateTimeFormat(en?'en-GB':'he-IL',{dateStyle:'medium',timeZone:'Asia/Jerusalem'}).format(new Date(day+'T12:00:00Z'));
 return <section className="dc-home-followup" data-no-translate data-home-followup={session.id} aria-label={t('דיווח יום אחרי האימון','Next-day workout check-in')}>
  <div className="dc-home-followup-heading"><span className="dc-home-followup-icon"><CalendarDays size={23} aria-hidden="true"/></span><div><strong>{t('איך הרגשת ביום שאחרי האימון?','How did you feel the day after your workout?')}</strong><small>{t(`דיווח קצר על ${label} (רשות)`,`Optional check-in for ${label}`)}</small></div><button type="button" className="button secondary" aria-expanded={open} onClick={()=>setOpened(open?null:{id:session.id,day,pending:false})}>{open?t('סגירת הדיווח','Close check-in'):t('דיווח קצר','Quick check-in')}<ChevronDown size={16} aria-hidden="true"/></button></div>
  {open&&<div className="dc-home-followup-body"><WorkoutFollowupForm embeddedInHome session={session} controller={controller} onPendingChange={setPending}/><button type="button" className="text-button" data-nav-target="history" onClick={()=>{if(go('history'))scheduleWorkoutHistoryReveal(session.id);}}>{t('לפרטי האימון הזה','View this workout')}<Arrow size={16} aria-hidden="true"/></button>{count>1&&<p className="care-muted">{count-1} {t('דיווחים נוספים זמינים בהיסטוריה.','other recent check-ins are available in history.')}</p>}</div>}
 </section>;
}
