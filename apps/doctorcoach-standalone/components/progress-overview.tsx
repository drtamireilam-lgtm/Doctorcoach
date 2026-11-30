'use client';
import {useState,type ReactNode} from 'react';
import {ProgressCardLayout} from './progress-card-layout';
import {Localize,useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {CareGate,CareSelect} from './care-ui';
import {TrackingChart} from './wellness-workspace';
import {BodyMeasurementChart} from './body-measurement-chart';
import {ProgressTimeline} from './progress-timeline';
import {revealWorkoutHistoryList} from '../lib/workout-history-navigation';
import {progressMeasurementKey,progressMeasurementLabel} from '../lib/progress-measurements';
import type {WellnessBundle} from '../lib/wellness';
import type {TrainingController} from '../hooks/use-training';
export function ProgressOverview({controller,go,painChart,overviewContent,activityContent,children}:{controller:TrainingController;go:(section:string)=>void;painChart:ReactNode;overviewContent?:ReactNode;activityContent?:ReactNode;children:ReactNode}){
 const english=useLanguage().language==='en',t=(he:string,en:string)=>english?en:he;
 const [measurement,setMeasurement]=useState(''),[rehabMetric,setRehabMetric]=useState('pain');
 const r=useCareResource<WellnessBundle>('/api/wellness'),records=r.data?.records??[],daily=records.filter(x=>x.kind==='daily'),rehab=records.filter(x=>x.kind==='rehab');
 const keys=[...new Set(rehab.map(progressMeasurementKey))],selected=keys.includes(measurement)?measurement:keys[0]??'',rows=rehab.filter(x=>progressMeasurementKey(x)===selected);
 const last=[...records].filter(x=>['daily','rehab','readiness','weekly'].includes(x.kind)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))[0];
 const recovery=[{value:'pain',label:'כאב לאורך הזמן',unit:'0–10'},{value:'rom',label:'טווח תנועה',unit:'מעלות'},{value:'functionScore',label:'תפקוד',unit:'0–10'}],recoverySelected=recovery.find(x=>x.value===rehabMetric)!;
 return <Localize><section className="care-stack progress-overview"><ProgressCardLayout topicMode>{id=>{
 if(id==='consistency')return <div className="care-stack">{overviewContent}<details className="panel browse-advanced dc-progress-consistency-details"><summary>{t('סיכום התמדה ודיווחים','Consistency and check-in summary')}</summary><div className="training-metrics"><div><span>{t('אימונים ב־7 הימים האחרונים','Workouts in the past 7 days')}</span><strong>{controller.feed.stats.week}</strong></div><div><span>{t('אימון אחרון שהושלם','Last completed workout')}</span><strong className="metric-date">{controller.feed.history[0]?new Intl.DateTimeFormat(english?'en-GB':'he-IL',{timeZone:'Asia/Jerusalem',dateStyle:'short'}).format(new Date(controller.feed.history[0].finishedAt??controller.feed.history[0].startedAt)):'—'}</strong></div><div><span>{t('דיווח אחרון','Latest check-in')}</span><strong className="metric-date">{r.error?'—':last?.day??'—'}</strong>{r.loading&&<small>{t('טוענים דיווחים…','Loading check-ins…')}</small>}</div><div><span>{t('אימונים שהושלמו בסך הכול','Total completed workouts')}</span><strong>{controller.feed.stats.total}</strong></div></div></details></div>;
 if(id==='performance')return <div>{children}</div>;
 if(id==='body')return !r.data||r.error?<CareGate {...r} section="history"/>:!r.data.self||controller.auth!=='ready'||!controller.feed.ownerId||r.data.ownerId!==controller.feed.ownerId?<p role="status">{t('טוענים מדידות מהחשבון הנוכחי…','Loading measurements from the current account…')}</p>:<section className="care-stack"><BodyMeasurementChart key={r.data.ownerId??'self'} rows={daily}/><a className="button primary" href="#nutrition?tab=daily">{t('הזנת משקל או מדידה','Record weight or a measurement')}</a></section>;
 if(id==='recovery')return <section className="care-stack">{activityContent}{!r.data||r.error?<CareGate {...r} section="history"/>:<section className="care-stack"><h2>{t('כאב ושיקום','Pain & rehabilitation')}</h2>{keys.length?<><CareSelect label="תנועה ופציעה למעקב" value={selected} onChange={setMeasurement} options={keys.map(value=>({value,label:progressMeasurementLabel(rehab.find(x=>progressMeasurementKey(x)===value)!,records)}))}/><CareSelect label="מדידה להצגה" value={rehabMetric} onChange={setRehabMetric} options={recovery}/><TrackingChart rows={rows} metric={rehabMetric} title={recoverySelected.label} unit={recoverySelected.unit}/><p className="care-muted">{t('משווים רק את אותה פציעה, תנועה, צד ומועד ביחס לאימון.','Only the same injury, movement, side and timing relative to a workout are compared.')}</p></>:<div className="panel care-empty"><h3>{t('מדידת השיקום הראשונה תופיע כאן','Your first rehabilitation measurement will appear here')}</h3><p>{t('תעדו כאב, תנועה וצד כדי להתחיל מעקב.','Record pain, movement and side to start tracking.')}</p></div>}<a className="button primary" href="#recovery?tab=rehab&from=history">{t('הזנת מדידת שיקום','Record a rehabilitation measurement')}</a><details className="panel browse-advanced"><summary>{t('כאב סביב האימונים','Pain around workouts')}</summary>{painChart||<p>{t('ההשוואה תופיע לאחר שני אימונים שנשמרו.','A comparison appears after two saved workouts.')}</p>}</details><p className="care-muted">{t('המדידות אינן קובעות כשירות לאימון.','Measurements do not determine fitness to train.')}</p></section>}</section>;
 return <>
 <details className="panel browse-advanced"><summary>{t('כל הדיווחים לפי תאריך','All check-ins by date')}</summary><ProgressTimeline feed={controller.feed} go={go} onWorkoutHistory={()=>{let attempts=0;const reveal=()=>{if(!revealWorkoutHistoryList()&&++attempts<12)window.requestAnimationFrame(reveal);};window.requestAnimationFrame(reveal);}}/></details></>;
 }}</ProgressCardLayout></section></Localize>;
}
