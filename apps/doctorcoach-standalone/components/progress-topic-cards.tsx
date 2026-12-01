'use client';
import {Check,ChartNoAxesCombined,Dumbbell,Ruler,HeartPulse} from 'lucide-react';
import {useLanguage} from './language-provider';
import type {ProgressTopic} from '../lib/progress-topics';
const topics={
 overview:{he:'סקירה כללית',en:'Overview',detailHe:'מגמות האימון לאורך זמן',detailEn:'Training trends over time',art:'progress-overview-cover.webp',icon:ChartNoAxesCombined},
 strength:{he:'כוח ואימונים',en:'Strength & workouts',detailHe:'ביצועים והיסטוריית אימונים',detailEn:'Exercise performance and history',art:'progress-strength-cover.webp',icon:Dumbbell},
 body:{he:'מדידות גוף',en:'Body measurements',detailHe:'משקל והיקפים לפי תאריך',detailEn:'Dated weight and circumferences',art:'progress-body-cover.webp',icon:Ruler},
 activity:{he:'פעילות ושיקום',en:'Activity & recovery',detailHe:'אירובי, צעדים וכאב',detailEn:'Cardio, steps and pain tracking',art:'progress-activity-cover.webp',icon:HeartPulse},
};
export function ProgressTopicCards({order,active,onSelect,disabled=false}:{order:ProgressTopic[];active:ProgressTopic;onSelect:(topic:ProgressTopic)=>void;disabled?:boolean}){
 const en=useLanguage().language==='en';
 return <nav className="dc-progress-topic-nav" aria-label={en?'Progress sections':'אזורי ההתקדמות'} data-no-translate>{order.map(id=>{
  const item=topics[id],Icon=item.icon,selected=id===active;
  return <button key={id} type="button" className="dc-progress-topic-card" data-progress-topic={id} aria-pressed={selected} disabled={disabled} onClick={()=>onSelect(id)}>
   <span className="dc-progress-topic-art"><img src={'/doctorcoach-clear/'+item.art} alt="" width="959" height="540" loading="eager"/><span className="dc-progress-topic-icon"><Icon size={19} aria-hidden="true"/></span>{selected&&<span className="dc-progress-topic-selected"><Check size={18} aria-hidden="true"/></span>}</span>
   <span className="dc-progress-topic-copy"><strong>{en?item.en:item.he}</strong><small>{en?item.detailEn:item.detailHe}</small></span>
  </button>;
 })}</nav>
}
