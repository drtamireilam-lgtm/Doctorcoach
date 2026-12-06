'use client';
import {useMemo} from 'react';
import {BrainCircuit} from 'lucide-react';
import {useLanguage} from './language-provider';
import {personalIntelligence,intelligenceActions} from '../lib/doctorcoach-intelligence';
import {exercises} from '../lib/content';
import {revealWorkoutHistory} from '../lib/workout-history-navigation';
import {requestProgressTopic} from '../lib/progress-topics';
import type {TrainingFeed} from '../lib/training';
import type {WellnessBundle} from '../lib/wellness';

export function DoctorCoachIntelligence({feed,wellness,go}:{feed:TrainingFeed;wellness:WellnessBundle|null;go:(section:string)=>void}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const report=useMemo(()=>personalIntelligence(feed,wellness),[feed,wellness]);
 const actions=intelligenceActions(report);
 const fmt=(n:number|null|undefined)=>n==null?'—':new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:1}).format(n);
 const sleep=report.readiness?.summary.sleep,energy=report.readiness?.summary.energy,fatigue=report.readiness?.summary.fatigue,recovery=report.readiness?.summary.recovery;
 return <section className="panel care-stack" data-no-translate data-doctorcoach-intelligence dir={en?'ltr':'rtl'}>
  <header className="section-heading compact"><div><span className="eyebrow">DoctorCoach Intelligence 2.0</span><h3>{t('התובנות שלי','My insights')}</h3><p>{t('אימון, התאוששות והתקדמות · לפי הנתונים שתועדו','Training, recovery and progress · recorded data only')}</p><small><bdi>{report.start} – {report.today}</bdi></small></div><BrainCircuit size={24} aria-hidden="true"/></header>
  <div className="training-metrics"><div><span>{t('אימונים ב־7 ימים','Workouts in 7 days')}</span><strong>{fmt(report.workouts)}</strong><small>{report.workoutChange==null?t('אין השוואה מלאה','Comparison unavailable'):t('שינוי לעומת 7 ימים קודמים: ','Change vs previous 7 days: ')+fmt(report.workoutChange)}</small></div><div><span>{t('שיאים מתועדים','Recorded personal bests')}</span><strong>{fmt(report.records)}</strong></div><div><span>{t('RPE יעד ← בפועל','Target → actual RPE')}</span><strong dir="ltr">{fmt(report.effort.target)} → {fmt(report.effort.actual)}</strong><small>{report.effort.paired}/{report.effort.completed} {t('סטים תואמים','paired sets')}</small></div></div>
  <div className="care-stack"><h4>{t('מוכנות והתאוששות','Readiness & recovery')}</h4>{report.wellnessAvailable?<p>{t('שינה אחרונה','Latest sleep')}: {fmt(sleep?.latest)} {sleep?.latestDay&&<bdi>({sleep.latestDay})</bdi>} · {t('אנרגיה אחרונה','Latest energy')}: {fmt(energy?.latest)} {energy?.latestDay&&<bdi>({energy.latestDay})</bdi>} · {t('עייפות אחרונה','Latest fatigue')}: {fmt(fatigue?.latest)} {fatigue?.latestDay&&<bdi>({fatigue.latestDay})</bdi>} · {t('התאוששות אחרונה','Latest recovery')}: {fmt(recovery?.latest)} {recovery?.latestDay&&<bdi>({recovery.latestDay})</bdi>} · {report.readiness?.reportDays}/14 {t('ימי דיווח','report days')}</p>:<p role="status">{t('נתוני המוכנות אינם זמינים כרגע.','Readiness data is currently unavailable.')}</p>}</div>
  {!!report.trends.length&&<div><h4>{t('מגמות כוח מתועדות','Recorded strength trends')}</h4>{report.trends.map(r=><p key={r.key}><bdi>{r.name}</bdi> · {t('e1RM משוער','Estimated e1RM')}: <bdi>{fmt(r.previous)} → {fmt(r.current)} kg</bdi> · {t('שינוי','Change')}: <bdi>{(r.change??0)>0?'+':''}{fmt(r.change)} kg</bdi>{exercises.some(e=>e.id===r.exerciseId)&&<> · <a href={'#library?exercise='+encodeURIComponent(r.exerciseId)}>{t('לתרגיל','Open exercise')}</a></>}</p>)}</div>}
  {!!report.reviews.length&&<div><h4>{t('ביצועים לבדיקה','Performance to review')}</h4>{report.reviews.map((r,i)=><p key={r.exerciseId+':'+r.dayId+':'+i}><bdi>{r.name}</bdi> · {r.kind==='decline'?t('ירידה חוזרת','Repeated decline'):t('ללא שיפור','Plateau')} · {r.workouts} {t('אימונים תואמים','comparable workouts')}</p>)}</div>}
  {!!report.painChanges.length&&<div><h4>{t('שינוי בדיווחי כאב לבדיקה','Pain report changes to review')}</h4>{report.painChanges.map((r,i)=><p key={i}><bdi>{r.region} · {r.side} · {r.motion}</bdi>: <bdi>{r.previous}/10 → {r.latest}/10</bdi> <small><bdi>{r.from} – {r.to}</bdi></small></p>)}</div>}
  <div className="care-stack" data-intelligence-actions><h4>{t('הפעולות שלי השבוע','My actions this week')}</h4>{actions.map((action,i)=>{
   if(action.kind==='pain')return <a key={i} className="button secondary" href={action.href}>{t('לסקירת דיווח הכאב: ','Review pain report: ')}<bdi>{action.label}</bdi></a>;
   const label=action.kind==='performance'?t('לביצועים ולהנחיות האימון הקיימות','Open performance & existing training guidance'):action.kind==='readiness'?t('להשלמת דיווח מוכנות','Complete readiness check-in'):action.kind==='workout'?t('לאימון האחרון שתועד השבוע','Open latest recorded workout'):t('להיסטוריית האימונים','Open workout history');
   return <button key={i} className="button secondary" type="button" onClick={()=>{if(action.kind==='readiness'){go('readiness');return;}requestProgressTopic('strength');if(action.sessionId){let attempts=0;const reveal=()=>{if(!revealWorkoutHistory(action.sessionId!)&&++attempts<30)requestAnimationFrame(reveal);};requestAnimationFrame(reveal);}}}>{label}</button>;
  })}</div>
  <p className="care-muted">{t('התובנות אינן אבחנה או אישור להתאמן. הן לא משנות משקלים, תוכנית או טיפול אוטומטית. דיווח חסר אינו נחשב לתוצאה תקינה.','Insights are not a diagnosis or clearance to train. They do not automatically change loads, programs or treatment. Missing reports are not treated as normal results.')}</p>
 </section>;
}
