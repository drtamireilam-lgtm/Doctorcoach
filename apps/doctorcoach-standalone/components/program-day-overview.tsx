'use client';
import {CalendarDays,Check,Plus} from 'lucide-react';
import type {PlanItem} from '../lib/training';
import {workoutDayId} from '../lib/workout-days';
import {workoutSection,type WorkoutSection} from '../lib/workout-sections';
import {useLanguage} from './language-provider';

export const programSectionLabels:Record<WorkoutSection,[string,string]>={warmup:['חימום','Warmup'],main:['תרגילים','Exercises'],stretch:['מתיחות','Stretches']};
export function ProgramDayOverview({days,items,selectedDay,onDayChange,disabled=false,part,onPartChange}:{days:readonly {id:string;label:string}[];items:readonly PlanItem[];selectedDay:string;onDayChange:(id:string)=>void;disabled?:boolean;part?:WorkoutSection;onPartChange?:(part:WorkoutSection)=>void}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const counts=days.map(day=>({day,count:items.filter(item=>workoutDayId(item)===day.id).length}));
 const dayItems=items.filter(item=>workoutDayId(item)===selectedDay);
 const current=days.find(day=>day.id===selectedDay);
 return <section className="program-day-overview" aria-label={t('מבנה תוכנית האימונים','Program structure')}>
  <div className="program-day-heading"><span className="program-day-icon"><CalendarDays size={20} aria-hidden="true"/></span><div><h3>{t('ימי האימון','Workout sessions')}</h3><p>{t(`${counts.filter(d=>d.count>0).length} ימי אימון עם תרגילים · ${items.length} תרגילים בתוכנית`,`${counts.filter(d=>d.count>0).length} sessions with exercises · ${items.length} exercises in program`)}</p></div></div>
  <div className="program-day-grid" role="group" aria-label={t('בחירת יום אימון','Select workout session')}>
   {counts.map(({day,count})=><button key={day.id} type="button" className="program-day-option" data-program-day={day.id} aria-pressed={selectedDay===day.id} disabled={disabled} onClick={()=>{if(day.id!==selectedDay)onDayChange(day.id);}}><strong data-no-translate>{day.label}</strong><small>{count?t(`${count} תרגילים`,`${count} exercises`):t('ריק','Empty')}</small>{selectedDay===day.id&&<Check className="program-day-check" size={15} aria-hidden="true"/>}</button>)}
  </div>
  {current&&<div className="program-day-detail"><div className="program-day-current"><strong data-no-translate>{current.label}</strong><span>{t(`${dayItems.length} תרגילים ביום הנבחר`,`${dayItems.length} exercises in selected session`)}</span></div>{part!==undefined&&onPartChange?<><p className="program-day-caption"><Plus size={15} aria-hidden="true"/>{t('לאיזה חלק להוסיף תרגילים?','Where to add exercises?')}</p><div className="program-part-grid" role="group" aria-label={t('חלק בתוכנית להוספה','Section to add to')}>{(Object.keys(programSectionLabels) as WorkoutSection[]).map(section=><button key={section} type="button" data-program-part={section} className="program-part-option" aria-pressed={section===part} disabled={disabled} onClick={()=>{if(section!==part)onPartChange(section);}}><strong>{programSectionLabels[section][en?1:0]}</strong><small>{dayItems.filter(item=>workoutSection(item)===section).length}</small></button>)}</div></>:<div className="program-part-grid program-part-readonly">{(Object.keys(programSectionLabels) as WorkoutSection[]).map(section=><div key={section}><strong>{programSectionLabels[section][en?1:0]}</strong><small>{dayItems.filter(item=>workoutSection(item)===section).length}</small></div>)}</div>}</div>}
 </section>;
}
