'use client';
import {useState} from 'react';
import {Activity,ChevronDown} from 'lucide-react';
import {CartesianGrid,LineChart,Line,ResponsiveContainer,Tooltip,XAxis,YAxis,Legend} from 'recharts';
import {useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {recoveryReadiness,recoveryMetrics,recoveryEffort,recoveryDeloadReviews,type RecoveryMetric} from '../lib/smart-recovery';
import {progressMuscleMap} from '../lib/progress-muscle-map';
import {progressDashboard} from '../lib/progress-dashboard';
import {israelDay} from '../lib/workout-context';
import type {WellnessBundle,WellnessRecord} from '../lib/wellness';
import type {TrainingFeed} from '../lib/training';
const fmt=(n:number|null,locale:string)=>n==null?'—':new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(n);
export function RecoveryReadinessPanel({records,today}:{records:WellnessRecord[];today:string}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,locale=en?'en-GB':'he-IL';
 const [metric,setMetric]=useState<RecoveryMetric>('energy'),report=recoveryReadiness(records,today),selected=recoveryMetrics.find(m=>m.key===metric)!,s=report.summary[metric];
 return <section className="dc-recovery-panel" data-no-translate dir={en?'ltr':'rtl'} data-recovery-readiness>
  <header><div><span className="eyebrow">Smart Recovery 12.0</span><h3>{t('מגמות התאוששות','Recovery trends')}</h3><p>{t('14 ימים · דיווח עצמי, לא ציון כשירות','14 days · self-report, not a clearance score')}</p></div><Activity size={23}/></header>
  <div className="dc-recovery-metrics" role="group" aria-label={t('בחירת מדד','Choose metric')}>{recoveryMetrics.map(m=>{const v=report.summary[m.key];return <button type="button" key={m.key} data-recovery-metric={m.key} aria-pressed={metric===m.key} onClick={()=>setMetric(m.key)}><small>{en?m.en:m.he}</small><strong><bdi>{fmt(v.latest,locale)}{v.latest!==null&&m.key!=='sleep'?'/10':''}</bdi></strong><small>{v.latestDay??t('לא דווח','Not reported')}</small></button>})}</div>
  <div className="dc-recovery-averages"><div><small>{t('7 ימים אחרונים','Recent 7 days')}</small><strong>{fmt(s.recent,locale)}</strong><small>{s.recentDays}/7 {t('דיווחים','reports')}</small></div><div><small>{t('7 ימים קודמים','Previous 7 days')}</small><strong>{fmt(s.previous,locale)}</strong><small>{s.previousDays}/7 {t('דיווחים','reports')}</small></div><div><small>{t('שינוי ממוצע','Mean change')}</small><strong>{s.change!==null&&s.change>0?'+':''}{fmt(s.change,locale)}</strong><small>{s.change===null?t('נדרשים 3 דיווחים בכל תקופה','3 reports per period needed'):t('לפי דיווחים בלבד','Reported values only')}</small></div></div>
  {s.latest!==null?<div dir="ltr" role="img" aria-label={(en?selected.en:selected.he)+' · '+t('גרף דיווחים','reports chart')} style={{height:220,minWidth:0}}><ResponsiveContainer width="100%" height="100%"><LineChart data={report.points}><CartesianGrid strokeDasharray="3 3" opacity={.25}/><XAxis dataKey="day" tickFormatter={d=>d.slice(5)} minTickGap={20}/><YAxis domain={[0,selected.max]} allowDecimals={false}/><Tooltip formatter={v=>[fmt(Number(v),locale),en?selected.en:selected.he]}/><Line type="linear" dataKey={metric} name={en?selected.en:selected.he} stroke="#2563eb" strokeWidth={2} dot connectNulls={false} isAnimationActive={false}/></LineChart></ResponsiveContainer></div>:<p className="care-muted">{t('עדיין לא נשמר דיווח למדד זה.','No reports for this metric yet.')}</p>}
  <p className="care-muted">{t('הנתונים חסרים בימים שלא דווחו. שינוי בדיווח אינו אבחון או המלצה לשינוי עומס.','Unreported days are missing, not zero. A change in reports is not a diagnosis or a recommendation to change load.')}</p>
 </section>;
}
type Props={feed:TrainingFeed;ownerId?:string;clientId?:string;program?:{id:string|null;mode:'self'|'coached'};workoutOnly?:boolean;onOpenReadiness?:()=>void};
export function SmartRecovery({feed,ownerId,clientId,program,workoutOnly=false,onOpenReadiness}:Props){
 const [open,setOpen]=useState(false),en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h;
 return <section className="panel dc-recovery-shell" data-no-translate dir={en?'ltr':'rtl'}><button type="button" className="dc-recovery-toggle" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><Activity size={23}/><span><strong>Smart Recovery 12.0</strong><small>{t('התאוששות, מאמץ ועומס מתועד','Recovery, effort and recorded workload')}</small></span><ChevronDown size={20} aria-hidden="true"/></button>{open&&<div className="dc-recovery-stack">{!workoutOnly&&<RecoveryReadinessResource key={clientId??ownerId??'self'} ownerId={ownerId} clientId={clientId} onOpenReadiness={onOpenReadiness}/>}<RecoveryTrainingPanel feed={feed} program={program}/></div>}</section>;
}
function RecoveryReadinessResource({ownerId,clientId,onOpenReadiness}:{ownerId?:string;clientId?:string;onOpenReadiness?:()=>void}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h;
 const r=useCareResource<WellnessBundle>('/api/wellness'+(clientId?'?client='+encodeURIComponent(clientId):''));
 if(r.loading&&!r.data)return <p role="status">{t('טוענים דיווחי התאוששות…','Loading recovery reports…')}</p>;
 if(r.error||!r.data||(clientId?r.data.self:!r.data.self||!!ownerId&&r.data.ownerId!==ownerId))return <p role="alert">{t('דיווחי התאוששות אינם זמינים.','Recovery reports unavailable.')} <button type="button" className="text-button" onClick={()=>void r.reload()}>{t('רענון','Refresh')}</button></p>;
 return <><RecoveryReadinessPanel records={r.data.records} today={r.data.today}/>{onOpenReadiness&&<button type="button" className="button secondary" onClick={onOpenReadiness}>{t('לדיווח היומי שלי','Open my daily check-in')}</button>}</>;
}
function RecoveryTrainingPanel({feed,program}:{feed:TrainingFeed;program?:Props['program']}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,locale=en?'en-GB':'he-IL';
 const now=new Date(),today=israelDay(now.toISOString()),effort=recoveryEffort(feed.history,today,now.toISOString()),bounds=progressDashboard(feed.history,feed.stats.total,7,now);
 const muscles=progressMuscleMap(feed.history,{start:bounds.start,end:bounds.end},{start:bounds.previousStart,end:bounds.previousEnd},bounds.currentComplete,bounds.previousComplete);
 const groups=muscles.groups.filter(g=>g.counts.primary||g.counts.secondary||g.counts.stabilizer||g.previous.primary||g.previous.secondary||g.previous.stabilizer).sort((a,b)=>b.counts.primary-a.counts.primary);
 const reviews=program&&feed.stats.total<=feed.history.length?recoveryDeloadReviews(feed.history,today,program):[],[more,setMore]=useState(false);
 const effortStats=effort.recent;
 return <section className="dc-recovery-panel" data-recovery-training data-no-translate>
  <h3>{t('RPE מתוכנן מול בפועל','Prescribed vs actual RPE')}</h3><p>{t('ממוצע סטים תואמים בשבעת הימים האחרונים · RPE גם כשבוצע דיווח RIR','Matched set averages over the last seven days · RPE including converted RIR')}</p>
  <div className="dc-recovery-averages"><div><small>{t('יעד מקורי','Original target')}</small><strong>{fmt(effortStats.target,locale)}</strong></div><div><small>{t('מאמץ בפועל','Actual effort')}</small><strong>{fmt(effortStats.actual,locale)}</strong></div><div><small>{t('כיסוי זוגות','Paired sets')}</small><strong>{effortStats.paired}/{effortStats.completed}</strong></div></div>
  {effort.points.some(p=>p.paired)?<div dir="ltr" role="img" aria-label={t('יעד RPE מול בפועל','Target and actual RPE')} style={{height:220,minWidth:0}}><ResponsiveContainer width="100%" height="100%"><LineChart data={effort.points}><CartesianGrid strokeDasharray="3 3" opacity={.25}/><XAxis dataKey="day" tickFormatter={d=>d.slice(5)} minTickGap={20}/><YAxis domain={[0,10]}/><Tooltip formatter={(v,k)=>[fmt(Number(v),locale),String(k)]}/><Legend/><Line type="linear" dataKey="target" name={t('יעד','Target')} stroke="#2563eb" strokeWidth={2} connectNulls={false} isAnimationActive={false}/><Line type="linear" dataKey="actual" name={t('בפועל','Actual')} stroke="#d97706" strokeWidth={2} connectNulls={false} isAnimationActive={false}/></LineChart></ResponsiveContainer></div>:<p className="care-muted">{t('נדרשים סטים שמורים עם יעד מקורי ו־RPE בפועל.','Saved sets need an original target and actual RPE.')}</p>}
  {effortStats.paired>0&&<p>{effortStats.above}/{effortStats.paired} {t('סטים תואמים היו מעל היעד ביותר מ־0.5 RPE.','paired sets exceeded target by more than 0.5 RPE.')}</p>}
  {(!bounds.currentComplete||!bounds.previousComplete)&&<p role="status" className="care-muted">{t('היסטוריה חלקית · לא כל הסטים בהכרח זמינים.','Limited history · not all sets may be available.')}</p>}
  <h3>{t('נפח עבודה שבועי לפי קבוצות שרירים','Weekly recorded sets by muscle group')}</h3><p>{t('7 ימים מול 7 ימים קודמים · סטים שבוצעו, לא עומס פיזיולוגי','7 days vs previous 7 · completed sets, not physiological load')}</p>
  {groups.length?<><div className="dc-recovery-groups">{(more?groups:groups.slice(0,5)).map(g=><div key={g.id}><strong>{en?g.en:g.he}</strong><span>{t('עיקריים','Primary')}: <bdi>{g.counts.primary}</bdi> · {t('מסייעים','Assisting')}: <bdi>{g.counts.secondary}</bdi></span><small>{g.primaryChange===null?t('השוואה חלקית','Comparison unavailable'):t('עיקריים בשבוע הקודם','Previous primary')+': '+g.previous.primary+' · '+(g.primaryChange>0?'+':'')+g.primaryChange}</small></div>)}</div>{groups.length>5&&<button type="button" className="button secondary" onClick={()=>setMore(v=>!v)}>{more?t('פחות קבוצות','Fewer groups'):t('כל הקבוצות','All groups')}</button>}</>:<p className="care-muted">{t('אין עדיין סטים ממופים בטווח.','No mapped sets in this range yet.')}</p>}
  {muscles.current.unmappedSets>0&&<small>{muscles.current.unmappedSets} {t('סטים ללא מיפוי אנטומי לא שויכו לקבוצה.','sets without anatomical mappings were excluded from groups.')}</small>}
  <h3>{t('בדיקת צורך בשבוע קל (Deload)','Deload review')}</h3>
  {reviews.length>0&&bounds.previousComplete?<div className="dc-recovery-review"><strong>{t('מגמה חוזרת לבדיקה עם המאמן','Repeated trend for coach review')}</strong>{reviews.slice(0,4).map((r,i)=><p key={i}><bdi>{r.name}</bdi> · {r.kind==='decline'?t('ירידה','Decline'):t('ללא שיפור','Plateau')} · {r.workouts} {t('אימונים תואמים','comparable workouts')} ({r.from} – {r.to})</p>)}</div>:<p className="care-muted">{t('אין אות מבוסס מספיק להצגת בדיקת Deload עבור התוכנית הנוכחית. אין בכך אישור להגדיל עומס.','No sufficient signal for a deload review of the current plan. This is not clearance to increase load.')}</p>}
  <p className="care-muted">{t('אין שינוי אוטומטי בתוכנית או קביעה רפואית.','No automatic program changes or medical clearance.')}</p>
 </section>;
}
