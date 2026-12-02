'use client';
import {useState,useId} from 'react';
import {comparisonColors,comparisonDashes,comparisonPoints,toggleComparisonSlot,type ComparisonCard,type ComparisonMetric} from '../lib/progress-comparison';
export function ProgressComparisonChart({cards,initialKey,start,end,label,detail,english:en}:{cards:ComparisonCard[];initialKey:string;start:string;end:string;label:(c:ComparisonCard)=>string;detail:(c:ComparisonCard)=>string;english:boolean}){
 const t=(h:string,e:string)=>en?e:h,id=useId();
 const [slots,setSlots]=useState<(string|null)[]>(()=>[initialKey||null,...Array<string|null>(5).fill(null)]);
 const [metric,setMetric]=useState<ComparisonMetric>('weight'),[picked,setPicked]=useState<{key:string;day:string}|null>(null);
 const active=slots.map((key,i)=>({card:cards.find(c=>c.key===key),i})).flatMap(({card,i})=>card?[{card,i,points:comparisonPoints(card,metric)}]:[]);
 const presentSlots=slots.map(key=>cards.some(c=>c.key===key)?key:null);
 const full=active.length===comparisonColors.length;
 const values=active.flatMap(s=>s.points.flatMap(p=>p.value===null?[]:[p.value]));
 const lo=values.length?Math.min(...values):0,hi=values.length?Math.max(...values):1,pad=Math.max((hi-lo)*.12,metric==='rpe'?.5:1);
 const min=metric==='rpe'?1:metric==='percent'?Math.min(0,lo-pad):Math.max(0,lo-pad),max=metric==='rpe'?10:metric==='percent'?Math.max(0,hi+pad):hi+pad;
 const W=600,H=285,L=70,R=22,T=18,B=46,a=Date.parse(start+'T00:00:00Z'),b=Date.parse(end+'T00:00:00Z');
 const x=(time:number)=>b>a?L+(time-a)/(b-a)*(W-L-R):(L+W-R)/2,y=(v:number)=>T+(max-v)/(max-min)*(H-T-B);
 const fmt=(v:number)=>new Intl.NumberFormat(en?'en-GB':'he-IL',{maximumFractionDigits:2}).format(v);
 const date=(time:number)=>new Intl.DateTimeFormat(en?'en-GB':'he-IL',{timeZone:'UTC',day:'numeric',month:'short',year:'numeric'}).format(new Date(time));
 const unit=metric==='rpe'?'':metric==='percent'?' %':' kg';
 const metricText=metric==='weight'?t('משקל','Load'):metric==='estimate'?'e1RM':metric==='rpe'?'RPE':t('שינוי עומס באחוזים','Load change %');
 const chosen=active.find(s=>s.card.key===picked?.key),point=chosen?.points.find(p=>p.day===picked?.day&&p.value!==null);
 const select=(key:string)=>{setSlots(toggleComparisonSlot(presentSlots,key));setPicked(null)};
 return <section className="dc-progress-chart dc-comparison-chart" data-progress-multi aria-labelledby={id}>
  <h3 id={id}>{t('השוואה בין תרגילים','Compare exercises')}</h3>
  <p className="care-muted">{t('בחרו עד שישה תרגילים. לכל סדרה צבע וסגנון קו שונים.','Choose up to six exercises. Each series has its own color and line style.')}</p>
  <div className="dc-comparison-choices">{cards.map(c=>{const i=slots.indexOf(c.key);return <label key={c.key} className="dc-comparison-choice"><input type="checkbox" data-comparison-exercise={c.exerciseId} checked={i>=0} disabled={i<0&&full} onChange={()=>select(c.key)}/><svg className="dc-series-swatch" aria-hidden="true" viewBox="0 0 26 12"><line x1="0" x2="26" y1="6" y2="6" stroke={i>=0?comparisonColors[i]:'transparent'} strokeDasharray={i>=0?comparisonDashes[i]:undefined} strokeWidth="3"/></svg><span><bdi>{label(c)}</bdi><small>{detail(c)}</small></span></label>})}</div>
  <div className="dc-progress-chart-options" role="group" aria-label={t('מדד לגרף','Chart metric')}>{(['weight','estimate','rpe','percent'] as const).map(m=><button key={m} type="button" aria-pressed={metric===m} onClick={()=>{setMetric(m);setPicked(null)}}>{m==='weight'?t('משקל','Load'):m==='estimate'?'e1RM':m==='rpe'?'RPE':'%'}</button>)}</div>
  {values.length?<><div className="dc-body-plot dc-comparison-plot" dir="ltr" data-progress-comparison-metric={metric}><svg viewBox={'0 0 '+W+' '+H} role="group" aria-label={metricText}>
   {Array.from({length:5},(_,i)=>min+(max-min)*i/4).map(v=><g key={v}><line x1={L} x2={W-R} y1={y(v)} y2={y(v)} stroke="var(--dc-chart-grid)"/><text x={L-8} y={y(v)+4} textAnchor="end">{fmt(v)}</text></g>)}
   {[a,...(b>a?[b]:[])].map((time,i)=><text key={time} x={x(time)} y={H-12} textAnchor={i===0?'start':'end'}>{date(time)}</text>)}
   {active.map(({card,i,points})=>{const known=points.filter(p=>p.value!==null);return <g key={card.key} data-comparison-series={card.exerciseId}>{points.map((p,j)=>{const prev=points[j-1];return p.value!==null&&prev&&prev.value!==null?<line key={p.day} x1={x(prev.time)} y1={y(prev.value)} x2={x(p.time)} y2={y(p.value)} stroke={comparisonColors[i]} strokeDasharray={comparisonDashes[i]} strokeWidth="2.5" vectorEffect="non-scaling-stroke"/>:null})}{known.map(p=><g key={p.day} className="dc-body-point" role="button" tabIndex={0} aria-label={label(card)+' · '+date(p.time)+' · '+fmt(p.value!)+unit} data-comparison-point={p.day} aria-pressed={picked?.key===card.key&&picked.day===p.day} onClick={()=>setPicked({key:card.key,day:p.day})} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setPicked({key:card.key,day:p.day})}}}><circle cx={x(p.time)} cy={y(p.value!)} r="16" fill="transparent"/><circle cx={x(p.time)} cy={y(p.value!)} r="5" fill={comparisonColors[i]} stroke="var(--dc-surface,var(--card))" strokeWidth="2"/></g>)}</g>})}
  </svg></div>
  <div className="dc-chart-readout" aria-live="polite" data-comparison-readout>{chosen&&point?<><strong>{label(chosen.card)} · {date(point.time)}</strong><span><bdi>{fmt(point.value!)}{unit}</bdi> · {metricText}{metric==='percent'&&point.raw!==null?' · '+fmt(point.raw)+' kg':''}</span><small>{point.items.length} {t('אימונים מתועדים ביום','recorded workouts on this day')}{metric==='rpe'?' · '+point.reports+' '+t('סטים עם דיווח','reported sets'):''}</small>{point.items.length>1&&<div className="dc-comparison-session-list">{point.items.map((p,i)=><span key={p.id}>{t('אימון','Workout')} {i+1}: <bdi>{p[metric==='percent'?'weight':metric]===null?'—':fmt(p[metric==='percent'?'weight':metric]!)+(metric==='rpe'?'':' kg')}</bdi></span>)}</div>}</>:<span>{t('לחצו על נקודה להצגת הערך והתאריך.','Tap a point for its value and date.')}</span>}</div>
  <details><summary>{t('כל הערכים','All values')}</summary>{active.map(({card,points})=><div key={card.key}><strong>{label(card)} · {detail(card)}</strong><div className="dc-progress-point-list">{points.map(p=><div key={p.day}><button type="button" className="text-button" disabled={p.value===null} onClick={()=>setPicked({key:card.key,day:p.day})}>{date(p.time)}</button><bdi>{p.value===null?'—':fmt(p.value)+unit}</bdi></div>)}</div></div>)}</details></>:<p>{active.length?t('אין ערכים מתועדים למדד שנבחר.','No recorded values for the selected metric.'):t('בחרו תרגילים להצגת הגרף.','Select exercises to see the chart.')}</p>}
  <p className="dc-progress-context">{t('מרווחי הזמן הם לפי תאריכים אמיתיים. עומס ו־e1RM הם הערך המרבי ביום; RPE ממוצע של הסטים המדווחים. % הוא שינוי בעומס לעומת המדידה הראשונה של התרגיל בתקופה. אין השלמה של נתונים חסרים.','Spacing follows actual dates. Load and e1RM use the daily maximum; RPE uses the mean of reported sets. % is load change from the first recorded load in the period. Missing values are not filled.')}</p>
 </section>
}
