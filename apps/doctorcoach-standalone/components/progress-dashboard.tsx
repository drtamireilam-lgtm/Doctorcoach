'use client';
import {useMemo,useState} from 'react';
import {CalendarDays,Trophy,Dumbbell,TrendingUp,ChevronDown} from 'lucide-react';
import {CartesianGrid,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {progressDashboard,type ProgressPeriod} from '../lib/progress-dashboard';
import type {TrainingController} from '../hooks/use-training';
import {exercises} from '../lib/content';
import {builtInDemos} from './exercise-preview';
import {useLanguage} from './language-provider';
import {ProgressMuscleMap} from './progress-muscle-map';
import {completedMuscleDisplayHistory} from '../lib/completed-muscle-map';

const catalog=new Map(exercises.map(e=>[e.id,e]));
const periods=[7,30,90] as const;
const number=(value:number,en:boolean)=>new Intl.NumberFormat(en?'en-US':'he-IL',{maximumFractionDigits:2}).format(value);
type Card=ReturnType<typeof progressDashboard>['cards'][number];
function CardArt({id}:{id:string}){
 const [failed,setFailed]=useState(false),poster=builtInDemos.get(id)?.posterPath;
 return <span className="dc-progress-exercise-art" aria-hidden="true">{poster&&!failed?<img src={poster} alt="" loading="lazy" decoding="async" onError={()=>setFailed(true)}/>:<Dumbbell size={34}/>}</span>;
}
export function ProgressDashboard({controller}:{controller:TrainingController}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const [period,setPeriod]=useState<ProgressPeriod>(30),[selected,setSelected]=useState(''),[metric,setMetric]=useState<'weight'|'estimate'>('weight'),[expanded,setExpanded]=useState(false);
 const report=useMemo(()=>progressDashboard(completedMuscleDisplayHistory(controller.feed.history),controller.feed.stats.total,period),[controller.feed.history,controller.feed.stats.total,period]);
 const card=report.cards.find(c=>c.key===selected)??report.cards[0];
 const date=(day:string)=>new Intl.DateTimeFormat(en?'en-GB':'he-IL',{timeZone:'UTC',day:'numeric',month:'short',year:'2-digit'}).format(new Date(day+'T12:00:00Z'));
 const shortDate=(day:string)=>new Intl.DateTimeFormat(en?'en-GB':'he-IL',{timeZone:'UTC',day:'numeric',month:'short'}).format(new Date(day+'T12:00:00Z'));
 const label=(c:Card)=>en?catalog.get(c.exerciseId)?.en??c.name:c.name;
 const detail=(c:Card)=>{const same=report.cards.filter(r=>r.exerciseId===c.exerciseId&&r.dayId===c.dayId&&r.side===c.side&&r.planMode===c.planMode);return [c.planMode==='coached'?t('תוכנית מאמן','Coached'):t('אימון אישי','Personal'),t('יום','Day')+' '+c.dayId,c.side==='left'?t('שמאל','Left'):c.side==='right'?t('ימין','Right'):c.side==='both'?t('שני הצדדים','Both sides'):null,same.length>1?t('סדרת מעקב','Series')+' '+(same.findIndex(r=>r.key===c.key)+1):null].filter(Boolean).join(' · ');};
 const signed=(value:number)=>`${value>0?'+':''}${number(value,en)}`;
 const range=`${date(report.start)} – ${date(report.end)}`,priorRange=`${date(report.previousStart)} – ${date(report.previousEnd)}`;
 const visible=expanded?report.cards:report.cards.slice(0,3);
 const hasMetric=!!card?.points.some(p=>p[metric]!==null);
 if(controller.auth!=='ready')return null;
 return <section className="dc-progress-dashboard" data-no-translate aria-label={t('לוח ההתקדמות האישי','Personal progress dashboard')}>
  <header className="dc-progress-dashboard-header"><div><span>{t('הנתונים שלך','Your data')}</span><h2>{t('ההתקדמות שלך במבט אחד','Your progress at a glance')}</h2></div><TrendingUp size={26} aria-hidden="true"/></header>
  <div className="dc-progress-period" role="group" aria-label={t('תקופת מעקב','Tracking period')}>{periods.map(days=><button type="button" key={days} aria-pressed={period===days} onClick={()=>{setPeriod(days);setExpanded(false);setSelected('')}}>{days} {t('ימים','days')}</button>)}</div>
  <p className="dc-progress-date"><bdi>{range}</bdi> · {t('מול','vs')} <bdi>{priorRange}</bdi></p>
  <div className="dc-progress-kpis">
   <article data-progress-kpi="workouts"><CalendarDays size={22} aria-hidden="true"/><span>{t('אימונים שנשמרו','Saved workouts')}</span><strong><bdi>{report.currentComplete?'':'≥'}{number(report.workouts,en)}</bdi></strong><small>{report.workoutChange===null?t('היסטוריה חלקית · ללא השוואת כמות','Limited history · count comparison unavailable'):<><bdi>{signed(report.workoutChange)}</bdi> {t('מהתקופה הקודמת','vs previous period')}</>}</small></article>

  </div>
  <details className="dc-progress-record-details"><summary>{t('פרטי שיאים מתועדים','Recorded bests details')}</summary><div className="dc-progress-kpis">   <article data-progress-kpi="records"><Trophy size={22} aria-hidden="true"/><span>{t('שיאים חדשים','New recorded bests')}</span><strong><bdi>{number(report.recordCount,en)}</bdi></strong><small>{t('לפי ביצועים קודמים זמינים','Based on available prior results')}</small></article></div></details>
  <div className="dc-progress-lifts-heading"><h3>{t('התרגילים שלי','My exercises')}</h3><small>{t('העומס המרבי שתועד בתקופה · בחרו תרגיל להצגת הגרף','Heaviest recorded load in the period · choose an exercise to see its chart')}</small></div>
  {report.cards.length?<><div className="dc-progress-exercise-grid">{visible.map(c=><button key={c.key} className="dc-progress-exercise-card" type="button" aria-pressed={card?.key===c.key} aria-label={t('הצגת גרף של','Show chart for')+' '+label(c)+' · '+detail(c)} onClick={()=>{setSelected(c.key);setMetric('weight')}} data-progress-exercise={c.exerciseId}><CardArt id={c.exerciseId}/><span className="dc-progress-exercise-copy"><strong><bdi>{label(c)}</bdi></strong><small>{detail(c)}</small><span className="dc-progress-exercise-value"><bdi dir="ltr">{number(c.weight,en)} kg</bdi></span><span className="dc-progress-exercise-change">{c.weightChange===null?t('אין בסיס השוואה מלא','No complete comparison baseline'):<><bdi dir="ltr">{signed(c.weightChange)} kg</bdi> {t('מהתקופה הקודמת','vs previous period')}</>}</span></span></button>)}</div>{report.cards.length>3&&<button type="button" className="button secondary dc-progress-show-all" aria-expanded={expanded} onClick={()=>{if(expanded&&!report.cards.slice(0,3).some(c=>c.key===selected))setSelected('');setExpanded(!expanded)}}>{expanded?t('הצגת פחות תרגילים','Show fewer exercises'):t('כל התרגילים','All exercises')+' ('+report.cards.length+')'}<ChevronDown size={16} aria-hidden="true"/></button>}
  {card&&<section className="dc-progress-chart" aria-label={t('גרף התקדמות','Progress chart')}><header><div><h3><bdi>{label(card)}</bdi></h3><small>{detail(card)}</small></div><div className="dc-progress-chart-options" role="group" aria-label={t('מדד לגרף','Chart metric')}><button type="button" aria-pressed={metric==='weight'} onClick={()=>setMetric('weight')}>{t('משקל','Load')}</button><button type="button" aria-pressed={metric==='estimate'} onClick={()=>setMetric('estimate')}>e1RM</button></div></header>
   <div className="dc-progress-chart-summary"><strong>{(metric==='weight'?card.weight:card.estimate)===null?'—':<bdi dir="ltr">{number((metric==='weight'?card.weight:card.estimate)!,en)} kg</bdi>}</strong><small>{t('מרבי בתקופה','Period best')}</small>{(metric==='weight'?card.weightChange:card.estimateChange)!==null&&<span><bdi dir="ltr">{signed((metric==='weight'?card.weightChange:card.estimateChange)!)} kg</bdi> {t('מהתקופה הקודמת','vs previous period')}</span>}</div>
   {hasMetric?<><div className="dc-progress-line" dir="ltr" data-progress-chart={metric}><ResponsiveContainer width="100%" height={210}><LineChart data={card.points.map(p=>({...p,label:shortDate(p.day)}))} margin={{top:12,right:20,bottom:8,left:2}}><CartesianGrid stroke="var(--dc-chart-grid,var(--line))" strokeDasharray="3 4"/><XAxis dataKey="label" tick={{fill:'var(--dc-card-muted,var(--muted))',fontSize:11}} minTickGap={14}/><YAxis domain={['auto','auto']} tick={{fill:'var(--dc-card-muted,var(--muted))',fontSize:11}} width={47}/><Tooltip formatter={value=>[typeof value==='number'?number(value,en)+' kg':value,metric==='weight'?t('משקל','Load'):'e1RM']}/><Line type="linear" dataKey={metric} stroke="var(--dc-chart-1,var(--text))" strokeWidth={2.5} dot={{r:4}} isAnimationActive={false} connectNulls={false}/></LineChart></ResponsiveContainer></div><details><summary>{t('הצגת נתוני הגרף','View chart data')}</summary><div className="dc-progress-point-list">{card.points.map(p=><div key={p.id}><span>{date(p.day)}</span><strong><bdi dir="ltr">{p[metric]===null?'—':number(p[metric]!,en)+' kg'}</bdi></strong></div>)}</div></details></>:<p>{t('אין נתוני מאמץ מתאימים לאומדן e1RM בתקופה.','No suitable effort data for an e1RM estimate in this period.')}</p>}
   <p className="dc-progress-context">{t('כל נקודה היא הערך המרבי באימון שבוצע. השוואת עומס אינה בהכרח שינוי בכוח; e1RM הוא אומדן בלבד.','Each point is the highest recorded value in a saved workout. Load change is not necessarily strength change; e1RM is an estimate.')}</p>
  </section>}</>:<div className="dc-progress-empty"><Dumbbell size={28} aria-hidden="true"/><strong>{t('עדיין אין ביצועי עומס מתועדים בתקופה','No recorded load results in this period yet')}</strong><p>{t('לאחר שמירת סט עם משקל חיצוני כולל, התרגיל יופיע כאן.','Once a set with known total external load is saved, its exercise will appear here.')}</p></div>}
  <ProgressMuscleMap history={controller.feed.history} current={{start:report.start,end:report.end}} previous={{start:report.previousStart,end:report.previousEnd}} currentComplete={report.currentComplete} previousComplete={report.previousComplete} language={en?'en':'he'}/>
  <p className="dc-progress-context">{t('החישוב מבוסס על עד 50 אימונים שמורים. השיאים וההשוואות הם לפי אותו תרגיל, שיוך ויום תוכנית; חימום, משקל סיוע ועומס לכל צד אינם נכללים.','Computed from up to 50 saved workouts. Bests and comparisons use the same exercise, assignment and workout day; warmups, assistance and per-side loads are excluded.')}</p>
 </section>;
}
