'use client';
import {useState} from 'react';
import {useCareResource} from '../hooks/use-care';
import {useLanguage} from './language-provider';
import {israelDay} from '../lib/workout-context';
import type {MonthlyReport,MonthMetrics} from '../lib/monthly-progress';

export function MonthlyProgressSummary({ownerId}:{ownerId:string}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,today=israelDay(new Date().toISOString()).slice(0,7);
 const [month,setMonth]=useState(today);
 const r=useCareResource<MonthlyReport>('/api/progress/monthly?month='+encodeURIComponent(month));
 const report=!r.loading&&!r.error&&r.data?.ownerId===ownerId&&r.data.month===month?r.data:null;
 const number=(n:number)=>new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:2}).format(n);
 const endDate=(s:string)=>new Date(Date.parse(s)-86400000).toISOString().slice(0,10);
 const range=(m:MonthMetrics)=>m.window.start+' – '+endDate(m.window.end);
 const display=(m:MonthMetrics,v:number|null)=>v===null?'—':(m.complete?'':'≥')+number(v);
 const delta=(n:number|null)=>n===null?'—':(n>0?'+':'')+number(n);
 return <section className="panel care-stack dc-month-summary" data-no-translate data-month-summary dir={en?'ltr':'rtl'} aria-label={t('סיכום חודשי','Monthly summary')}>
  <header className="dc-month-header"><div><span className="eyebrow">Smart Progress</span><h2>{t('סיכום חודשי','Monthly summary')}</h2></div><button type="button" className="button secondary" disabled={r.loading} onClick={()=>void r.reload()}>{t('רענון','Refresh')}</button></header>
  <label className="care-field">{t('חודש להצגה','Month')}<input type="month" min="1900-01" max={today} value={month} onChange={e=>{if(/^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value)&&e.target.value>= '1900-01'&&e.target.value<=today)setMonth(e.target.value)}}/></label>
  {r.loading?<p role="status">{t('טוענים את האימונים המתועדים…','Loading recorded workouts…')}</p>:!report?<p role="alert">{t('לא ניתן להציג דוח עדכני לחשבון כרגע.','A current report for this account is unavailable.')}</p>:<>
   <p className="dc-month-range"><bdi>{range(report.current)}</bdi> ({report.current.window.days} {t('ימים','days')})<br/>{t('מול','vs')} <bdi>{range(report.previous)}</bdi> ({report.previous.window.days} {t('ימים','days')})</p>
   {!report.current.complete||!report.previous.complete?<p role="status">{t('חלק מההיסטוריה חורג ממגבלת הדוח; מוצגים נתונים חלקיים ללא הפרשים.','Some history exceeds the report limit; partial values are shown without differences.')}</p>:null}
   <div className="dc-month-metrics">
   {([{label:t('אימונים שנשמרו','Saved workouts'),key:'workouts',change:report.changes.workouts},{label:t('סטי עבודה','Working sets'),key:'workingSets',change:report.changes.sets},{label:t('נפח חיצוני · ק״ג×חזרות','External volume · kg×reps'),key:'volumeKg',change:report.changes.volumeKg}] as const).map(metric=><article key={metric.key}><small>{metric.label}</small><strong><bdi>{display(report.current,report.current[metric.key])}</bdi></strong><span>{t('תקופה קודמת','Previous period')}: <bdi>{display(report.previous,report.previous[metric.key])}</bdi></span><span>{t('הפרש','Difference')}: <bdi>{delta(metric.change)}</bdi></span></article>)}
   </div>
   <p>{t('סטים עם מאמץ מדווח','Sets with reported effort')}: <bdi>{display(report.current,report.current.effortReports)}</bdi> / <bdi>{display(report.current,report.current.workingSets)}</bdi> · {t('סטים בנפח החיצוני','Sets included in external volume')}: <bdi>{display(report.current,report.current.quantifiedSets)}</bdi></p>
   {report.current.window.days!==report.previous.window.days&&<small>{t('התקופות באורכים שונים; לא מוצג הפרש ישיר.','Periods differ in length; direct differences are withheld.')}</small>}
   <small>{t('הדוח מתעד אימונים שנשמרו בלבד, לפי תאריך הביצוע בישראל. חודש נוכחי עשוי להיות חלקי; חסר נתון עומס אינו אפס. נפח חיצוני אינו מדידת הפעלת שרירים.','Saved workouts only, using performed dates in Israel. The current month may be partial; unknown loads are not zero. External volume does not measure muscle activation.')}</small>
  </>}
 </section>;
}
