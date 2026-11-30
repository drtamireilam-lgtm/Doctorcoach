'use client';
import {useState,useId} from 'react';
import {bodyMetrics,bodyMeasurementPoints,bodyMeasurementComparison,type BodyMetric,type BodyMeasurementPoint} from '../lib/body-measurements';
import type {WellnessRecord} from '../lib/wellness';
import {useLanguage} from './language-provider';

export function BodyMeasurementChart({rows}:{rows:WellnessRecord[]}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,id=useId();
 const [metric,setMetric]=useState<BodyMetric>('weight');
 return <section className="panel dc-body-measurements" data-no-translate aria-labelledby={id}>
  <h2 id={id}>{t('משקל והיקפי גוף','Weight & body measurements')}</h2>
  <label className="care-field">{t('מדידה להצגה','Measurement')}<select className="dc-body-select" data-body-metric value={metric} onChange={e=>setMetric(e.target.value as BodyMetric)}>{bodyMetrics.map(m=><option key={m.key} value={m.key}>{en?m.en:m.he}</option>)}</select></label>
  <BodyMeasurementPlot key={metric} points={bodyMeasurementPoints(rows,metric)} metric={metric} english={en}/>
 </section>;
}
export function BodyMeasurementPlot({points,metric,english:en}:{points:BodyMeasurementPoint[];metric:BodyMetric;english:boolean}){
 const t=(he:string,english:string)=>en?english:he,meta=bodyMetrics.find(m=>m.key===metric)!;
 const [startDate,setStartDate]=useState(''),[endDate,setEndDate]=useState('');
 const [pickEnd,setPickEnd]=useState(false),id=useId();
 const last=points.at(-1),first=points[0],to=points.find(p=>p.date===endDate)??last;
 const from=points.find(p=>p.date===startDate&&to&&p.time<to.time)??points.find(p=>to&&p.time<to.time)??to;
 const comparison=bodyMeasurementComparison(from,to);
 const unit=meta.unit==='kg'?t('ק״ג','kg'):t('ס״מ','cm');
 const digits=new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:2});
 const date=(d:string)=>new Intl.DateTimeFormat(en?'en-GB':'he-IL',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
 const axisDigits=new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:1});
 const number=(v:number)=>digits.format(v);const signed=(v:number)=>Math.abs(v)<.005?'0':(v>0?'+':'−')+number(Math.abs(v));
 const rapidWeightLoss=metric==='weight'&&comparison?.weekly!==null&&comparison?.weekly!==undefined&&comparison.weekly< -1;
 function choose(p:BodyMeasurementPoint){
  if(points.length<2)return;
  if(pickEnd){if(from&&p.time>from.time)setEndDate(p.date);setPickEnd(false);return;}
  if(to&&p.time<to.time)setStartDate(p.date);
  else if(last&&p.time===last.time)setEndDate(p.date);
 }
 if(!first||!last)return <div className="care-empty" data-body-empty><p>{t('הגרף יופיע לאחר המדידה הראשונה.','Your chart will appear after the first measurement.')}</p></div>;
 const W=600,H=270,L=80,R=18,T=23,B=47,values=points.map(p=>p.value),lo=Math.min(...values),hi=Math.max(...values),pad=Math.max((hi-lo)*.15,meta.step*3),min=Math.max(0,lo-pad),max=hi+pad,span=last.time-first.time;
 const x=(p:BodyMeasurementPoint)=>span?L+(p.time-first.time)/span*(W-L-R):(L+W-R)/2;
 const y=(v:number)=>T+(max-v)/(max-min)*(H-T-B);
 const ticks=Array.from({length:4},(_,i)=>min+(max-min)*i/3);
 const dateTicks=points.length<=3?points:[first,points[Math.floor((points.length-1)/2)],last];
 return <>
  <div className="dc-body-measurements-heading"><strong>{en?meta.en:meta.he}</strong><span><bdi dir="ltr">{number(last.value)}</bdi> {unit} · <bdi dir="ltr">{date(last.date)}</bdi></span></div>
  <p className="care-muted">{t('כל נקודה היא מדידה שנשמרה. המרווחים משקפים את הזמן שעבר בפועל.','Each dot is a saved measurement. Spacing reflects the actual elapsed time.')}</p>
  <div className="dc-body-plot" dir="ltr"><svg viewBox={'0 0 '+W+' '+H} aria-labelledby={id} role="group">
   <title id={id}>{en?meta.en:meta.he}</title>
   {ticks.map(v=><g key={v}><line x1={L} x2={W-R} y1={y(v)} y2={y(v)} stroke="var(--dc-chart-grid)"/><text x={L-8} y={y(v)+4} textAnchor="end">{axisDigits.format(v)}</text></g>)}
   {from&&to&&comparison&&<rect x={x(from)} y={T} width={x(to)-x(from)} height={H-T-B} fill="var(--dc-chart-1)" opacity=".07"/>}
   <polyline points={points.map(p=>x(p)+','+y(p.value)).join(' ')} stroke="var(--dc-chart-1)" strokeWidth="2.5" strokeLinejoin="round" fill="none" vectorEffect="non-scaling-stroke"/>
   {dateTicks.map(p=><text key={p.date} className={p!==first&&p!==last?"dc-body-middle-tick":undefined} x={x(p)} y={H-13} textAnchor={p===first&&span?'start':p===last&&span?'end':'middle'}>{date(p.date)}</text>)}
   {points.map(p=><g key={p.date} role={points.length>1?"button":"img"} tabIndex={points.length>1?0:undefined} className="dc-body-point" data-body-point={p.date} aria-label={date(p.date)+': '+number(p.value)+' '+unit} aria-pressed={points.length>1?(p.date===from?.date||p.date===to?.date):undefined} onClick={()=>choose(p)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();choose(p);}}}>
    <circle cx={x(p)} cy={y(p.value)} r="17" fill="transparent"/><circle cx={x(p)} cy={y(p.value)} r={p.date===from?.date||p.date===to?.date?6:4} fill="var(--dc-chart-1)" stroke="var(--dc-surface,var(--card))" strokeWidth="2"/><title>{date(p.date)} · {number(p.value)} {unit}</title>
   </g>)}
  </svg></div>
  {points.length>1?<div className="dc-body-comparison" data-body-comparison>
   <h3>{t('השוואה בין תאריכים','Compare dates')}</h3><p className="care-muted">{t('לחצו על נקודה מוקדמת לבחירת תאריך ההתחלה, או בחרו את שני התאריכים.','Tap an earlier dot to choose the start date, or choose both dates below.')}</p>
   <div className="dc-body-date-selects">
    <label className="care-field">{t('מתאריך','From')}<select className="dc-body-select" data-body-from value={from?.date??''} onChange={e=>setStartDate(e.target.value)}>{points.filter(p=>to&&p.time<to.time).map(p=><option key={p.date} value={p.date}>{date(p.date)} · {number(p.value)} {unit}</option>)}</select></label>
    <label className="care-field">{t('עד תאריך','To')}<select className="dc-body-select" data-body-to value={to?.date??''} onChange={e=>setEndDate(e.target.value)}>{points.filter(p=>from&&p.time>from.time).map(p=><option key={p.date} value={p.date}>{date(p.date)} · {number(p.value)} {unit}</option>)}</select></label>
   </div>
   <button type="button" className="text-button dc-body-pick-end" aria-pressed={pickEnd} onClick={()=>setPickEnd(v=>!v)}>{pickEnd?t('בחרו נקודת סיום בגרף','Choose the end dot on the chart'):t('בחירת תאריך סיום בגרף','Pick end date on chart')}</button>
   {comparison&&<dl className="dc-body-comparison-stats" aria-live="polite"><div><dt>{t('שינוי בתקופה','Change in period')}</dt><dd><bdi dir="ltr" data-body-delta>{signed(comparison.delta)}</bdi> {unit}</dd><small>{comparison.days} {t('ימים','days')}</small></div><div><dt>{t('שינוי ממוצע לשבוע','Average weekly change')}</dt><dd>{rapidWeightLoss||comparison.weekly===null?<span data-body-weekly>—</span>:<><bdi dir="ltr" data-body-weekly>{signed(comparison.weekly)}</bdi> {unit}</>}</dd><small>{rapidWeightLoss?t('שינוי מהיר — כדאי לבדוק עם הצוות','Rapid change — consider checking with your care team'):comparison.weekly===null?t('נדרש מרווח של שבוע לפחות','At least 7 days between measurements'):t('לפי המדידות בפועל','Based on recorded measurements')}</small></div></dl>}
  </div>:<p className="care-muted">{t('נדרשת מדידה נוספת בתאריך אחר כדי להשוות.','A second measurement on another date is needed for comparison.')}</p>}
  <details className="chart-values"><summary>{t('כל המדידות בטבלה','All measurements in a table')}</summary><div className="table-scroll"><table><thead><tr><th>{t('תאריך','Date')}</th><th>{unit}</th></tr></thead><tbody>{points.map(p=><tr key={p.date}><td><button type="button" className="text-button" onClick={()=>choose(p)}>{date(p.date)}</button></td><td><bdi>{number(p.value)}</bdi></td></tr>)}</tbody></table></div></details>
 </>;
}
