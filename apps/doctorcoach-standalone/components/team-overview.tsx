'use client';
import {ArrowUpRight} from 'lucide-react';
import {Localize,useLanguage} from "./language-provider";
import {translateText} from "../lib/localization";
import {useCareResource} from '../hooks/use-care';
import {CareFeedback} from './care-ui';
import type {WellnessBundle} from '../lib/wellness';
import type {OpenStaffFile} from './staff-file-shortcuts';
export function TeamOverview({clientId,onOpen}:{clientId:string;onOpen:OpenStaffFile}){
 const r=useCareResource<WellnessBundle>('/api/wellness?client='+encodeURIComponent(clientId)),b=r.data;
 const {language}=useLanguage(),t=(he:string,en:string)=>language==='en'?en:he;
 if(!b)return <Localize>{<CareFeedback error={r.error}/>}</Localize>;
 const pain=b.records.filter(x=>x.kind==='rehab').sort((a,c)=>c.day.localeCompare(a.day)||c.updatedAt.localeCompare(a.updatedAt))[0],ready=b.records.filter(x=>x.kind==='readiness').sort((a,c)=>c.day.localeCompare(a.day))[0],stage=b.records.find(x=>x.kind==='return');
 const pending=b.canNutrition?b.records.filter(x=>x.kind==='weekly'&&!b.records.some(y=>y.kind==='weeklyReview'&&y.slot===x.slot)).length:0;
 const tiles=[
  {id:'readiness',title:t('אימון ומוכנות','Training readiness'),value:ready?`${ready.data.energy}/10 ${t('אנרגיה','energy')}`:t('אין דיווח מוכנות','No readiness report'),detail:ready?`${ready.day} · ${ready.data.sleep} ${t('שעות שינה','hours sleep')}`:undefined,open:()=>onOpen('recovery','readiness')},
  {id:'rehab',title:t('כאב ושיקום','Pain and rehabilitation'),value:pain?`${pain.data.pain}/10 · ${translateText(String(pain.data.region),language)}`:t('אין דיווח כאב','No pain report'),detail:pain?.day,open:()=>onOpen('recovery','rehab',pain?.id)},
  {id:'return',title:t('חזרה לפעילות','Return to activity'),value:stage?translateText(String(stage.data.stage),language):t('טרם נקבע שלב חזרה','No return stage assigned'),open:()=>onOpen('recovery','return')},
  {id:'nutrition',title:t('תזונה ומדידות','Nutrition and measurements'),value:b.summary?.weight!==null&&b.summary?.weight!==undefined?`${b.summary.weight} ${t('ק״ג','kg')}`:b.nutritionShared?t('טרם נרשמה מדידה','No recorded measurement'):t('ללא סיכום משותף','No shared summary'),detail:b.summary?`${t('התמדה','Adherence')} ${b.summary.adherence??'—'}/10 · ${b.summary.lastDay}`:undefined,open:()=>onOpen('nutrition',b.canNutrition?'daily':undefined)}
 ];
 return <Localize><section className="panel team-overview"><h2>תמונת מצב משותפת</h2><div className="team-overview-grid staff-wellness-shortcuts">{tiles.map(({id,title,value,detail,open})=><button type="button" data-staff-wellness={id} data-no-translate key={id} className="staff-file-metric" onClick={open}><ArrowUpRight className="staff-file-arrow" size={16} aria-hidden="true"/><span>{title}</span><strong>{value}</strong>{detail&&<small>{detail}</small>}</button>)}</div>{pending>0&&<button type="button" className="button secondary staff-indicator-link" data-staff-wellness="nutrition-weekly" onClick={()=>onOpen('nutrition','weekly')}>{pending} דיווחי תזונה שבועיים ממתינים למענה <ArrowUpRight size={15}/></button>}{pain&&Number(pain.data.pain)>=7&&<button type="button" className="care-error staff-indicator-link" onClick={()=>onOpen('recovery','rehab',pain.id)}>דווח כאב גבוה במדידה מ־{pain.day}. הדיווח ממתין להתייחסות מקצועית; אין כאן קביעה של דחיפות רפואית. <ArrowUpRight size={15}/></button>}{ready&&(Number(ready.data.energy)<=3||Number(ready.data.stress)>=8)&&<button type="button" className="inline-note staff-indicator-link" onClick={()=>onOpen('recovery','readiness')}>בדיווח המוכנות מ־{ready.day} צוינו אנרגיה נמוכה או עומס מורגש גבוה. <ArrowUpRight size={15}/></button>}</section></Localize>;
}
