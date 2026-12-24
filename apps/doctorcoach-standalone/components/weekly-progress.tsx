'use client';
import {useCallback,useEffect,useState} from 'react';
import {Localize,useLanguage} from './language-provider';
import {currentWeek} from '../lib/care';
import {shiftDay,type WeeklyProgress} from '../lib/weekly-progress';
import {useCareResource,useCareAction,careRequest} from '../hooks/use-care';
import {CareFeedback,CareGate} from './care-ui';
import {printReport} from '../lib/print-report';
import {translateText} from '../lib/localization';
import {ActivityDashboard} from './activity-dashboard';
import {WeeklyActivitySummary,type ActivityPrintSection} from './weekly-activity-summary';
import {currentWeeklyActivitySections} from '../lib/activity-weekly-summary';
type Report=WeeklyProgress&{goalVersion:number;self:boolean;activityScopes?:{steps:boolean;cardio:boolean;heartRate:boolean}};
export function WeeklyProgressCard({clientId}:{clientId?:string}){
 // A coach's selected trainee is part of the private report identity even when
 // both trainees share the same week and the browser viewer ID is unchanged.
 return <WeeklyProgressCardView key={clientId===undefined?'self':'client:'+clientId} clientId={clientId}/>;
}
function WeeklyProgressCardView({clientId}:{clientId?:string}){
 const {language}=useLanguage(),[week,setWeek]=useState(currentWeek()),[details,setDetails]=useState(false),[target,setTarget]=useState(''),[activityEpoch,setActivityEpoch]=useState(0),[activityPaused,setActivityPaused]=useState(false);
 const changeWeek=useCallback((value:string)=>{setWeek(value);setActivityEpoch(e=>e+1);},[]);
 useEffect(()=>{const apply=(value:unknown)=>{if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value>='2020-01-01'&&value<=currentWeek()&&new Date(value+'T12:00:00Z').getUTCDay()===0&&shiftDay(value,0)===value)changeWeek(value);};const open=(event:Event)=>{apply((event as CustomEvent<{week?:unknown}>).detail?.week);try{sessionStorage.removeItem('doctorcoach-weekly-report');}catch{}};try{const saved=sessionStorage.getItem('doctorcoach-weekly-report');if(saved){apply(saved);sessionStorage.removeItem('doctorcoach-weekly-report');}}catch{}window.addEventListener('doctorcoach-weekly-report',open);return()=>window.removeEventListener('doctorcoach-weekly-report',open);},[changeWeek]);
 const r=useCareResource<Report>('/api/progress?week='+week+(clientId?'&client='+encodeURIComponent(clientId):'')),a=useCareAction(),d=r.data;
 // Revalidate both progress and separately authorized activity on explicit
 // refresh, visible app return and connection recovery. Old activity data is
 // not printable while either report is being refreshed.
 const reloadReport=useCallback(()=>{setActivityEpoch(e=>e+1);void r.reload();},[r.reload]);
 useEffect(()=>{
  // Hide independently shared activity and disable print as soon as the
  // coach view loses foreground/connectivity. An earlier response cannot
  // unlock printing: recovery starts a new report and activity epoch.
  const suspendSharedActivity=()=>{if(!clientId)return;setActivityPaused(true);setActivityEpoch(e=>e+1);};
  const reloadVisible=()=>{
   if(document.visibilityState!=='visible'||clientId&&navigator.onLine===false){suspendSharedActivity();return;}
   setActivityPaused(false);reloadReport();
  };
  if(clientId&&(document.visibilityState!=='visible'||navigator.onLine===false))suspendSharedActivity();
  document.addEventListener('visibilitychange',reloadVisible);window.addEventListener('online',reloadVisible);window.addEventListener('offline',suspendSharedActivity);
  return()=>{document.removeEventListener('visibilitychange',reloadVisible);window.removeEventListener('online',reloadVisible);window.removeEventListener('offline',suspendSharedActivity);};
 },[clientId,reloadReport]);
 const [activityReport,setActivityReport]=useState<{report:Report|null;epoch:number;sections:ActivityPrintSection[]}|null>(null);
 const receiveActivity=useCallback((sections:ActivityPrintSection[])=>setActivityReport({report:d,epoch:activityEpoch,sections}),[d,activityEpoch]);
 const reportReady=!activityPaused&&!!d&&!r.loading&&!r.error&&d.week===week;
 const printableActivity=currentWeeklyActivitySections(d,activityEpoch,activityReport);
 const printReady=reportReady&&printableActivity!==null;
 const t=(text:string)=>translateText(text,language),n=(value:number|null)=>value===null?t('אין מספיק נתונים'):String(value),delta=(value:number|null)=>value===null?'—':(value>0?'+':'')+value;
 const metrics=d?[
  {label:'אימונים שבוצעו',current:d.current.completed,previous:d.previous.completed},
  {label:'סטים שהושלמו',current:d.current.sets,previous:d.previous.sets},
  ...((d.self||d.activityScopes?.cardio)&&d.current.cardio&&d.previous.cardio?[
   {label:'אימוני אירובי שהושלמו',current:d.current.cardio.sessions,previous:d.previous.cardio.sessions},
   {label:'דקות אירובי שבוצעו',current:d.current.cardio.minutes,previous:d.previous.cardio.minutes},
   {label:'מרחק אירובי שנמדד (מטרים)',current:d.current.cardio.distanceMeters,previous:d.previous.cardio.distanceMeters},
   {label:'RPE אירובי ממוצע',current:d.current.cardio.averageRpe,previous:d.previous.cardio.averageRpe}
  ]:[]),
  {label:'אימונים מתוכננים',current:d.current.planned,previous:d.previous.planned},
  {label:'התמדה (%)',current:d.current.adherence,previous:d.previous.adherence},
  {label:'נפח חיצוני (ק״ג × חזרות)',current:d.current.volume,previous:d.previous.volume},
  {label:'ממוצע כאב בדיווחי שיקום (0–10)',current:d.current.pain,previous:d.previous.pain},
  {label:'ממוצע משקל גוף מדווח (ק״ג)',current:d.current.bodyWeight,previous:d.previous.bodyWeight},
  {label:'שעות שינה מדווחות',current:d.current.sleep,previous:d.previous.sleep},
  {label:'אנרגיה מדווחת (0–10)',current:d.current.energy,previous:d.previous.energy},
  {label:'עומס מורגש מדווח (0–10)',current:d.current.stress,previous:d.previous.stress},
 ]:[];
 const painRows=d?([['before','כאב לפני אימון'],['during','כאב במהלך אימון'],['after','כאב אחרי אימון'],['nextDay','כאב למחרת אימון']] as const).map(([key,label])=>({label,current:d.current.workoutPain[key],previous:d.previous.workoutPain[key]})):[];
 function exportPdf(){if(!d||!printReady)return;const sections=[...printableActivity,{title:t('השוואה לשבוע הקודם'),rows:metrics.map(m=>({label:t(m.label),value:n(m.current)+' / '+n(m.previous)}))},{title:t('כאב באימונים (0–10)'),rows:painRows.map(m=>({label:t(m.label),value:n(m.current.average)+' / '+n(m.previous.average)+' · '+t('דיווחים')+' '+m.current.reported+'/'+d.current.completed+' / '+m.previous.reported+'/'+d.previous.completed}))},{title:t('משקלי עבודה ו־e1RM'),rows:d.exerciseChanges.map(e=>({label:t(e.name),value:`${e.weight} kg · e1RM ${n(e.e1rm)} kg · Δ ${delta(e.e1rmChange)}`}))},{title:t('טווחי תנועה שנמדדו'),rows:d.romChanges.map(m=>({label:[m.region,m.side,m.motion,m.response].map(t).join(' · '),value:`${m.value}° · Δ ${delta(m.change)}°`}))},{title:t('השוואת שלבי שיקום'),rows:d.rehabStageChanges.map(s=>({label:t('שלב מתועד'),value:t(s.stage)+' / '+(s.previousStage===null?t('אין מספיק נתונים'):t(s.previousStage))}))},{title:t('הערות לדוח'),rows:[{label:t('תוקף הנתונים'),value:t('הדוח מבוסס על דיווחים שנשמרו. היעדר דיווח אינו אפס; שינוי במדד אינו קובע שיפור רפואי או כשירות לאימון.')}]}];if(!printReport(t('סיכום התקדמות שבועי')+' · '+week,sections,language))a.setError(t('הדפדפן חסם את חלון ההדפסה. אפשרו חלונות קופצים ונסו שוב.'));}
 return <Localize><section className="panel care-form weekly-progress"><div className="section-heading compact"><div><h2>סיכום התקדמות שבועי</h2><p>דיווחים שנשמרו בפועל, בהשוואה לשבוע הקודם.</p></div><button className="text-button" onClick={reloadReport} disabled={r.loading}>רענון</button></div><div className="care-actions"><button className="button secondary" onClick={()=>changeWeek(shiftDay(week,-7))}>שבוע קודם</button><time>{week} — {shiftDay(week,6)}</time><button className="button secondary" disabled={week===currentWeek()} onClick={()=>changeWeek(shiftDay(week,7))}>שבוע הבא</button></div>{r.error&&<p role="alert">{r.error}</p>}{!d?<CareGate {...r} reload={reloadReport} section="history"/>:<><p className="care-muted">{week===currentWeek()?'השבוע עדיין בתהליך; הסיכום מתעדכן בעת פתיחה.':'סיכום שבוע שהסתיים.'} היעדר דיווח אינו ערך אפס.</p>{week===currentWeek()&&<p className="note">השוואה בין שבוע חלקי לשבוע מלא אינה משקפת בהכרח ירידה בהתמדה או בביצועים.</p>}<div className="weekly-bars" aria-label="השוואת מספר האימונים"><span>שבוע קודם: {d.previous.completed}</span><meter min="0" max={Math.max(1,d.current.completed,d.previous.completed)} value={d.previous.completed}/><span>השבוע הנבחר: {d.current.completed}</span><meter min="0" max={Math.max(1,d.current.completed,d.previous.completed)} value={d.current.completed}/></div><div className="table-scroll"><table className="weekly-table"><thead><tr><th>מדד</th><th>השבוע הנבחר</th><th>שבוע קודם</th><th>שינוי</th></tr></thead><tbody>{metrics.slice(0,details?metrics.length:6).map(m=><tr key={m.label}><th>{m.label}</th><td>{n(m.current)}</td><td>{n(m.previous)}</td><td>{m.current!==null&&m.previous!==null?delta(Math.round((m.current-m.previous)*10)/10):'—'}</td></tr>)}</tbody></table></div>{d.self&&<form className="care-actions" onSubmit={async e=>{e.preventDefault();if(await a.run(()=>careRequest('/api/progress',{week,planned:Number(target),version:d.goalVersion}),'התכנון נשמר.')){setTarget('');reloadReport();}}}><label className="care-field">מספר אימונים שתוכנן לשבוע זה<input type="number" min="0" max="21" required value={target} onChange={e=>setTarget(e.target.value)}/></label><button className="button secondary" disabled={a.busy}>שמירת תכנון שבועי</button></form>}<p className="care-muted">תוכנית ללא תאריכי אימון אינה לוח זמנים. אחוז ההתמדה מחושב רק מול מספר אימונים שנרשם במפורש לשבוע זה.</p><div className="care-actions"><button className="button secondary" onClick={()=>setDetails(!details)} aria-expanded={details}>{details?'סגירת הדוח המפורט':'פתיחת דוח מפורט'}</button><button className="button secondary" onClick={exportPdf} disabled={!printReady}>הדפסה / שמירה כ־PDF</button>{!printReady&&!r.error&&<small role="status" data-no-translate>{activityPaused?(language==='en'?'Return online and open this report to verify shared activity.':'יש לחזור לחיבור ולפתוח את הדוח כדי לאמת את שיתוף הפעילות.'):(language==='en'?'Waiting for updated activity before printing.':'ממתינים לנתוני פעילות מעודכנים לפני ההדפסה.')}</small>}</div><div hidden={!details}>{reportReady&&<WeeklyActivitySummary key={week+':'+activityEpoch} report={d} clientId={clientId} onSections={receiveActivity}/>}</div>{details&&<><ActivityDashboard clientId={clientId} expanded/><p>מספר דיווחי משקל גוף: {d.current.bodyWeightReports} · שבוע קודם: {d.previous.bodyWeightReports}.</p><h3>כאב באימונים (0–10)</h3><div className="table-scroll"><table className="weekly-table"><thead><tr><th>מדד</th><th>השבוע הנבחר</th><th>שבוע קודם</th><th>דיווחים</th></tr></thead><tbody>{painRows.map(m=><tr key={m.label}><th>{m.label}</th><td>{n(m.current.average)}</td><td>{n(m.previous.average)}</td><td>{m.current.reported}/{d.current.completed} · {m.previous.reported}/{d.previous.completed}</td></tr>)}</tbody></table></div><p className="care-muted">דיווחים: מספר האימונים עם דיווח מתוך האימונים שבוצעו, בשבוע הנבחר ובשבוע הקודם. במהלך אימון מוצג ממוצע הכאב המרבי בסטים שהושלמו בכל אימון. דיווח למחרת משויך לאימון המקורי גם אם נמסר בשבוע הבא.</p><h3>משקלי עבודה ו־e1RM</h3>{!d.exerciseChanges.length?<p>אין סטים מתועדים להשוואה.</p>:d.exerciseChanges.map(e=><p key={e.id}>{e.name}: {e.weight} ק״ג · שינוי עומס {delta(e.weightChange)} · e1RM {n(e.e1rm)} · שינוי e1RM {delta(e.e1rmChange)}</p>)}<h3>טווחי תנועה שנמדדו</h3>{!d.romChanges.length?<p>אין מדידות ROM להשוואה.</p>:d.romChanges.map(m=><p key={m.key}>{m.region} · {m.side} · {m.motion} · {m.response}: {m.value}° · שינוי {delta(m.change)}°</p>)}<h3>שלבי שיקום שתועדו</h3>{!d.rehabStageChanges.length?<p>אין שלבי שיקום מתועדים לשבוע זה.</p>:d.rehabStageChanges.map((s,i)=><p key={String(s.episodeId??i)}>{s.stage} · {s.updatedAt.slice(0,10)} · שבוע קודם: {s.previousStage??'אין מספיק נתונים'}</p>)}<p className="care-muted">השוואת השלבים מציגה תיעוד מקצועי בלבד ואינה קובעת כשירות או שיפור רפואי.</p><p>דיווחי שיקום: {d.current.rehabReports}. ימים עם דיווח מוכנות: {d.current.readinessDays}.</p><p>השלמת תרגילי שיקום ואיכות שינה או עייפות אינן מחושבות כשלא קיים דיווח מובנה מתאים. e1RM הוא אומדן, לא בדיקת כוח מרבי.</p></>}<p className="note">הדוח מבוסס על דיווחים שנשמרו. היעדר דיווח אינו אפס; שינוי במדד אינו קובע שיפור רפואי או כשירות לאימון.</p></>}<CareFeedback {...a}/></section></Localize>;
}
