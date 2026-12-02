'use client';
import {useState,useRef} from 'react';
import {FileText,Download,Share2,ChevronDown} from 'lucide-react';
import {LineChart,Line,ResponsiveContainer,CartesianGrid,XAxis,YAxis,Tooltip,Legend} from 'recharts';
import {useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {calendarToday} from '../lib/training-calendar';
import type {SmartReport,ReportMetric,ReportPeriod,ReportKind} from '../lib/smart-reports';
import {reportSectionTitle,reportTitle,reportValue,reportNum,reportNotes} from '../lib/smart-report-presentation';
import {makeSmartReportFile} from '../lib/smart-report-pdf';
type Props={ownerId?:string;clientId?:string;workspaceId?:string;canTrain?:boolean;canRehab?:boolean};
type Request={kind:ReportKind;period:ReportPeriod;anchor:string;metrics:ReportMetric[]};
const allPersonal:ReportMetric[]=['attendance','strength','cardio','recovery','goals'],coached:ReportMetric[]=['attendance','strength','goals'];
export function SmartReports(props:Props){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,[open,setOpen]=useState(false);
 return <section className="panel dc-reports-shell" data-no-translate dir={en?'ltr':'rtl'} data-smart-reports><button type="button" className="dc-recovery-toggle" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><FileText size={24}/><span><strong>Smart Reports 14.0</strong><small>{t('דוחות התקדמות · PDF ושיתוף','Progress reports · PDF and sharing')}</small></span><ChevronDown size={20}/></button>{open&&<ReportBuilder key={(props.clientId??props.ownerId??'self')+':'+(props.workspaceId??'')} {...props}/>}</section>;
}
function ReportBuilder({ownerId,clientId,workspaceId,canTrain=true,canRehab=true}:Props){
 const language=useLanguage().language==='en'?'en':'he',en=language==='en',t=(h:string,e:string)=>en?e:h,today=calendarToday();
 const [kind,setKind]=useState<ReportKind>(canTrain?'training':'rehab'),[period,setPeriod]=useState<ReportPeriod>('month'),[anchor,setAnchor]=useState(today),[metrics,setMetrics]=useState<ReportMetric[]>(clientId?[...coached]:[...allPersonal]),[request,setRequest]=useState<Request|null>(null),[revision,setRevision]=useState(0);
 const choices=clientId?coached:allPersonal,selected=kind==='rehab'?['rehab'] as ReportMetric[]:metrics;
 function change(fn:()=>void){setRequest(null);fn();}
 return <div className="dc-reports-content">
  <p>{t('בחרו את התקופה ואת המדדים שתרצו לכלול. רק הנתונים שנבחרו ייכללו בקובץ.','Choose a period and metrics. Only the selected information is included in the file.')}</p>
  {canTrain&&canRehab&&!workspaceId&&<div className="dc-report-options" role="group" aria-label={t('סוג דוח','Report type')}>{(['training','rehab'] as const).map(v=><button key={v} type="button" className={'button '+(kind===v?'primary':'secondary')} aria-pressed={kind===v} onClick={()=>change(()=>setKind(v))}>{v==='training'?t('אימונים','Training'):t('שיקום','Rehabilitation')}</button>)}</div>}
  <div className="dc-report-options" role="group" aria-label={t('תקופת דוח','Report period')}>{(['week','month','year'] as const).map(v=><button key={v} type="button" className={'button '+(period===v?'primary':'secondary')} aria-pressed={period===v} onClick={()=>change(()=>setPeriod(v))}>{v==='week'?t('שבועי','Weekly'):v==='month'?t('חודשי','Monthly'):t('שנתי','Annual')}</button>)}</div>
  <label className="care-field">{t('בחרו תאריך בתוך התקופה הרצויה','Choose a date in the desired period')}<input type="date" min="2000-01-01" max={today} value={anchor} onChange={e=>change(()=>setAnchor(e.target.value))}/></label>
  {kind==='training'&&<div className="dc-report-options" role="group" aria-label={t('בחירת מדדים','Select metrics')}>{choices.map(m=><label className="care-check" key={m}><input type="checkbox" checked={metrics.includes(m)} onChange={e=>change(()=>setMetrics(old=>e.target.checked?[...old,m]:old.filter(x=>x!==m)))}/><span>{reportSectionTitle(m,language)}</span></label>)}</div>}
  <button type="button" className="button primary" disabled={!anchor||anchor>today||!selected.length} data-report-generate onClick={()=>{setRequest({kind,period,anchor,metrics:selected});setRevision(v=>v+1);}}><FileText size={18}/>{t('הפקת דוח','Generate report')}</button>
  {request&&<ReportResource key={revision} request={request} ownerId={ownerId} clientId={clientId} workspaceId={workspaceId}/>}
 </div>;
}
function ReportResource({request,ownerId,clientId,workspaceId}:{request:Request;ownerId?:string;clientId?:string;workspaceId?:string}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h;
 const q=new URLSearchParams({kind:request.kind,period:request.period,anchor:request.anchor,metrics:request.metrics.join(',')});
 if(clientId)q.set('client',clientId);if(workspaceId)q.set('workspace',workspaceId);
 const r=useCareResource<SmartReport>('/api/progress/reports?'+q.toString()),b=r.data;
 const valid=!r.error&&!r.loading&&b&&b.ownerId===(clientId??ownerId??b.ownerId)&&(!clientId?b.scope==='personal'&&b.viewerId===b.ownerId:b.scope===(request.kind==='rehab'?'clinical':'coached'))&&b.kind===request.kind&&b.period===request.period&&b.anchor===request.anchor&&b.metrics.join(',')===request.metrics.join(',');
 if(r.loading)return <p role="status">{t('מכינים את הדוח…','Preparing report…')}</p>;
 if(!valid)return <p role="alert">{r.error||t('הדוח אינו זמין כרגע.','Report unavailable.')} <button type="button" className="text-button" onClick={()=>void r.reload()}>{t('ניסיון נוסף','Retry')}</button></p>;
 return <ReportResult key={b.generatedAt+':'+b.ownerId+':'+b.metrics.join(',')} report={b}/>;
}
function ReportResult({report:r}:{report:SmartReport}){
 const language=useLanguage().language==='en'?'en':'he',en=language==='en',t=(h:string,e:string)=>en?e:h;
 const [prepared,setFile]=useState<{file:File;language:'he'|'en'}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),lock=useRef(false);
 const file=prepared?.language===language?prepared.file:null;
 const colors=['#2563eb','#0f766e','#b45309'],dates=[...new Set(r.strengthSeries.flatMap(s=>s.points.map(p=>p.day)))].sort(),points=dates.map(day=>({day,...Object.fromEntries(r.strengthSeries.map((s,i)=>['s'+i,s.points.find(p=>p.day===day)?.value??null]))}));
 async function prepare(){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');setFile(null);
  try{setFile({file:await makeSmartReportFile(r,language),language});}catch{setError(t('לא ניתן להכין PDF במכשיר הזה כרגע. ניתן לנסות שוב.','PDF could not be prepared on this device. Please retry.'));}finally{lock.current=false;setBusy(false);}
 }
 function download(){if(!file)return;const url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download=file.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}
 async function share(){
  if(!file)return;setError('');
  try{if(!navigator.share||!navigator.canShare?.({files:[file]})){setError(t('שיתוף קבצים אינו נתמך בדפדפן הזה. הורידו את ה־PDF וצרפו אותו לוואטסאפ או למייל.','File sharing is unavailable here. Download the PDF and attach it in WhatsApp or email.'));return;}await navigator.share({files:[file],title:reportTitle(r,language)});}catch(e){if((e as Error)?.name!=='AbortError')setError(t('השיתוף לא הושלם. אפשר להוריד את הקובץ.','Sharing was not completed. You can download the file.'));}
 }
 return <article className="dc-report-paper" data-report-result>
  <header><img src="/branding/doctorcoach-original.png" alt="DoctorCoach" width={150}/><div><h3>{reportTitle(r,language)}</h3><p><bdi>{r.current.start} – {r.current.end}</bdi> · {r.current.days} {t('ימים','days')}</p><p>{t('מול','vs')} <bdi>{r.previous.start} – {r.previous.end}</bdi> · {r.previous.days} {t('ימים','days')}</p></div></header>
  {r.sections.map(s=><section key={s.metric} data-report-section={s.metric}><h4>{reportSectionTitle(s.metric,language)}</h4>{s.partial&&<p className="care-muted">{t('נתונים חלקיים','Partial data')}</p>}{s.rows.length?<div className="dc-report-table-wrap"><table className="dc-report-table"><thead><tr><th>{t('מדד','Metric')}</th><th>{t('נוכחי','Current')}</th><th>{t('קודם','Previous')}</th><th>{t('שינוי','Change')}</th></tr></thead><tbody>{s.rows.map(row=><tr key={row.key}><th scope="row">{en?row.en:row.he}</th><td><bdi>{reportValue(row.current,row,language,row.currentCount)}</bdi></td><td><bdi>{reportValue(row.previous,row,language,row.previousCount)}</bdi></td><td><bdi>{row.change!==null&&row.change>0?'+':''}{reportNum(row.change,language)}</bdi></td></tr>)}</tbody></table></div>:<p>{t('אין תיעוד זמין בתקופה.','No recorded data in the period.')}</p>}</section>)}
  {!!r.strengthSeries.length&&<section><h4>{t('מגמת משקל מתועד','Recorded load trend')}</h4><div dir="ltr" role="img" aria-label={t('גרף משקלי עבודה','Working load chart')} style={{height:250,minWidth:0}}><ResponsiveContainer width="100%" height="100%"><LineChart data={points}><CartesianGrid strokeDasharray="3 3" opacity={.3}/><XAxis dataKey="day" tickFormatter={d=>d.slice(5)} minTickGap={30}/><YAxis domain={['auto','auto']}/><Tooltip/><Legend/>{r.strengthSeries.map((s,i)=><Line type="linear" key={s.key} dataKey={'s'+i} name={en?s.en:s.he} stroke={colors[i]} connectNulls={false} dot={{r:3}} isAnimationActive={false}/>)}</LineChart></ResponsiveContainer></div></section>}
  <div className="dc-report-notes">{reportNotes(r,language).map((note,i)=><p key={i}>{note}</p>)}</div>
  <div className="dc-report-options"><button type="button" className="button primary" disabled={busy} onClick={()=>void prepare()}>{busy?t('מכינים PDF…','Preparing PDF…'):file?t('הכנת PDF מחדש','Prepare PDF again'):t('הכנת PDF','Prepare PDF')}</button>{file&&<><button type="button" className="button secondary" onClick={download}><Download size={18}/>{t('הורדת PDF','Download PDF')}</button><button type="button" className="button secondary" onClick={()=>void share()}><Share2 size={18}/>{t('שיתוף PDF','Share PDF')}</button></>}</div>
  <small>{t('הקובץ נוצר במכשיר ונשאר אצלכם עד שתבחרו לשתף אותו. בדקו את הנתונים לפני שיתוף.','The file is created on your device and stays there until you choose to share it. Review the data before sharing.')}</small>
  {error&&<p role="alert">{error}</p>}
 </article>;
}
