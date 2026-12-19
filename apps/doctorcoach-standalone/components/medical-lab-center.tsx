'use client';
import {useEffect,useRef,useState} from 'react';
import {useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest,CareRequestError} from '../hooks/use-care';
import {CareGate,CareFeedback} from './care-ui';
import {requestId} from '../lib/request-id';
import {labSeries,type LabBundle,type LabRecord,type LabQueue} from '../lib/integrated-care';
import {staffClientHref} from '../lib/staff-navigation';
import {ResponsiveContainer,LineChart,Line,XAxis,YAxis,Tooltip,CartesianGrid} from 'recharts';
export function MedicalLabCenter({clientId,viewerId,onDenied,onDocuments}:{clientId:string;viewerId:string;onDenied?:(()=>void)|null;onDocuments?:()=>void}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,[offset,setOffset]=useState(0),[analyte,setAnalyte]=useState(''),[day,setDay]=useState(''),[kind,setKind]=useState('numeric'),[value,setValue]=useState(''),[unit,setUnit]=useState(''),[sourceNote,setSourceNote]=useState(''),[ack,setAck]=useState(false),[editing,setEditing]=useState<LabRecord|null>(null),[reviewNote,setReviewNote]=useState(''),[confirm,setConfirm]=useState(false),[seriesKey,setSeriesKey]=useState('');
 const q=new URLSearchParams({offset:String(offset),client:clientId,expectedViewerId:viewerId});const r=useCareResource<LabBundle>('/api/medical-labs?'+q),a=useCareAction(),b=r.data,series=labSeries(b?.items??[]),selected=series.find(x=>x.key===seriesKey)??series[0];
 useEffect(()=>{
  if(r.status===401||r.status===403)onDenied?.();
 },[r.status,onDenied]);
 // Keep the request key in this form only. Identical results entered after
 // an acknowledged save are separate observations.
 const pending=useRef<{fields:string;id:string}|null>(null);
 async function send(payload:Record<string,unknown>){
  if(a.busy)return;
  const next=await a.run(async()=>{
   try{
    return await careRequest<LabBundle>('/api/medical-labs?client='+encodeURIComponent(clientId),{...payload,expectedViewerId:viewerId});
   }catch(error){
    if(error instanceof CareRequestError&&(error.status===401||error.status===403))onDenied?.();
    else void r.reload();
    throw error;
   }
  },t('העדכון נשמר.','Update saved.'));
  if(!next)return;
  if(offset)setOffset(0);else r.setData(next);
  if(payload.action==='create'){
   pending.current=null;
   setAck(false);
   setValue('');
  }else{
   setEditing(null);
   setConfirm(false);
   setReviewNote('');
  }
 }
 async function createResult(today:string){
  if(!ack||a.busy)return;
  const reportedDay=day||today;
  if(!day)setDay(reportedDay);
  const entry={analyte,day:reportedDay,kind,value:kind==='numeric'?Number(value):value,unit,sourceNote};
  const fields=JSON.stringify([clientId,entry]);
  if(pending.current?.fields!==fields)pending.current={fields,id:requestId()};
  await send({action:'create',id:pending.current.id,...entry,confirmed:true});
 }
 const status=(x:LabRecord)=>x.state==='pending'?t('דיווח עצמי — טרם עוין','Self-reported — not yet reviewed'):x.state==='reviewed'?t('עיון הרופא תועד','Clinician review recorded'):t('בוטל — לא נכלל בגרפים','Withdrawn — excluded from charts');
 return <section className="panel care-stack" data-medical-labs dir={en?'ltr':'rtl'}>
  <div className="care-row"><h2>{t('מרכז תוצאות בדיקות','Medical lab center')}</h2><button type="button" className="button secondary" disabled={r.loading||a.busy} onClick={()=>void r.reload()}>{t('רענון','Refresh')}</button></div>
  <p className="care-muted">{t('תוצאות מוקלדות כפי שנמסרו בדוח. אין פענוח אוטומטי, טווחי ייחוס, סימון חריגות או המלצות טיפול ממוחשבות. רופא רשאי לתעד התייחסות לאחר עיון.','Results are transcribed as supplied on the report. No automatic interpretation, reference ranges, abnormal flags or treatment recommendations. A clinician can document a review.')}</p>
  {onDocuments&&<button type="button" className="button secondary" onClick={onDocuments}>{t('מסמכים והעלאת דוח מקור','Documents and upload source report')}</button>}
  {!b||r.error?<CareGate {...r} section="care"/>:<>
   {b.viewer==='patient'&&offset===0&&<form className="care-form" data-lab-entry-form onSubmit={async e=>{e.preventDefault();await createResult(b.today);}}>
    <h3>{t('הזנת תוצאה מהדוח','Enter a reported result')}</h3><div className="care-columns"><label className="care-field">{t('שם הבדיקה כפי שמופיע בדוח','Test name as reported')}<input disabled={a.busy} required maxLength={100} value={analyte} onChange={e=>setAnalyte(e.target.value)}/></label><label className="care-field">{t('תאריך הבדיקה','Test date')}<input disabled={a.busy} type="date" min="1900-01-01" max={b.today} required value={day||b.today} onChange={e=>setDay(e.target.value)}/></label></div>
    <label className="care-field">{t('סוג תוצאה','Result type')}<select disabled={a.busy} value={kind} onChange={e=>{setKind(e.target.value);setValue('');}}><option value="numeric">{t('מספרית','Numeric')}</option><option value="text">{t('טקסטואלית','Text')}</option></select></label>
    <div className="care-columns"><label className="care-field">{t('תוצאה','Result')}<input disabled={a.busy} required type={kind==='numeric'?'number':'text'} step={kind==='numeric'?'any':undefined} maxLength={300} value={value} onChange={e=>setValue(e.target.value)}/></label><label className="care-field">{t('יחידה מהדוח','Reported unit')}<input disabled={a.busy} required={kind==='numeric'} maxLength={50} value={unit} onChange={e=>setUnit(e.target.value)}/></label></div>
    <label className="care-field">{t('מקור או הערה (רשות)','Source or note (optional)')}<textarea disabled={a.busy} maxLength={500} value={sourceNote} onChange={e=>setSourceNote(e.target.value)}/></label><label className="care-check"><input disabled={a.busy} type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{t('העתקתי את התוצאה, התאריך והיחידה מהדוח.','I transcribed the result, date and unit from the report.')}</span></label><button type="submit" className="button primary" disabled={!ack||a.busy||!value}>{t('שמירת תוצאה','Save result')}</button>
   </form>}
   {series.length>0&&<div className="care-stack"><h3>{t('השוואת תוצאות מדווחות','Comparison of reported results')}</h3><label className="care-field">{t('שם בדיקה ויחידה זהים','Same test name and unit')}<select value={selected?.key??''} onChange={e=>setSeriesKey(e.target.value)}>{series.map(g=><option key={g.key} value={g.key}>{g.label} · {g.unit}</option>)}</select></label><p className="care-muted">{t('הגרף כולל את הרשומות המספריות בתצוגה הנוכחית, גם לפני בדיקת הרופא. יחידות שונות אינן משולבות.','Chart uses numeric records in the current page, including unreviewed entries. Different units are never combined.')}</p><div style={{height:220,minWidth:0}} dir="ltr"><ResponsiveContainer width="100%" height="100%"><LineChart data={selected?.points??[]}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="day"/><YAxis domain={['auto','auto']}/><Tooltip/><Line type="linear" dataKey="value" stroke="#0f766e" dot isAnimationActive={false}/></LineChart></ResponsiveContainer></div><details><summary>{t('טבלת תוצאות הגרף','Chart results table')}</summary>{selected?.points.map(p=><p key={p.id}>{p.day}: {p.value} {selected.unit} · {p.reviewed?t('עיון תועד','Reviewed'):t('טרם עוין','Unreviewed')}</p>)}</details></div>}
   <h3>{t('תוצאות ותיעוד עיון','Results and review history')}</h3>{!b.items.length&&<p>{t('אין תוצאות מתועדות.','No recorded results.')}</p>}
   {b.items.map(x=><article className="care-note care-stack" data-lab-record={x.id} key={x.id}><strong dir="auto" data-no-translate>{x.analyte}</strong><p>{x.day} · <span dir="auto">{x.numericValue??x.textValue} {x.unit}</span></p><p>{status(x)}</p>{x.sourceNote&&<p dir="auto" data-no-translate>{x.sourceNote}</p>}{x.reviewedAt&&<div><strong>{t('התייחסות הרופא','Clinician note')} · {x.reviewedAt.slice(0,10)}</strong><p dir="auto" data-no-translate>{x.reviewNote||'—'}</p></div>}
    {b.viewer==='physician'&&x.state==='pending'&&<button className="button secondary" type="button" onClick={()=>{setEditing(x);setReviewNote('');setConfirm(false);}}>{t('תיעוד עיון רפואי','Record clinician review')}</button>}{b.viewer==='patient'&&x.state!=='withdrawn'&&<button className="button secondary" type="button" onClick={()=>{setEditing(x);setConfirm(false);}}>{t('ביטול רשומה שגויה','Withdraw incorrect entry')}</button>}
    {editing?.id===x.id&&<form className="care-form" onSubmit={async e=>{e.preventDefault();if(confirm)await send({action:b.viewer==='patient'?'withdraw':'review',id:x.id,version:x.version,note:reviewNote,confirmed:true});}}>{b.viewer==='physician'?<label className="care-field">{t('התייחסות לשיתוף עם המטופל','Note shared with patient')}<textarea maxLength={4000} value={reviewNote} onChange={e=>setReviewNote(e.target.value)}/></label>:<p>{t('הנתון יוסר מהגרף ומתצוגת הרופא, ויישמר בהיסטוריה האישית. אפשר להזין תוצאה מתוקנת כרשומה חדשה.','The value will be removed from charts and clinician view, and retained in your personal history. Enter any corrected result as a new record.')}</p>}
     <label className="care-check"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/><span>{b.viewer==='physician'?t('עיינתי בדוח המקורי ומאשר/ת שיתוף ההתייחסות.','I reviewed the source report and confirm sharing this note.'):t('אני מאשר/ת ביטול רשומה זו.','I confirm withdrawing this entry.')}</span></label><div className="care-actions"><button type="submit" disabled={!confirm||a.busy} className="button primary">{t('אישור','Confirm')}</button><button type="button" className="button secondary" onClick={()=>setEditing(null)}>{t('ביטול','Cancel')}</button></div></form>}
   </article>)}
   {(b.limited||offset>0)&&<div className="care-actions"><button type="button" className="button secondary" disabled={!offset||a.busy} onClick={()=>{setEditing(null);setOffset(Math.max(0,offset-200));}}>{t('עמוד קודם','Previous page')}</button><button type="button" className="button secondary" disabled={!b.limited||a.busy} onClick={()=>{setEditing(null);setOffset(offset+200);}}>{t('עמוד הבא','Next page')}</button></div>}
  </>}<CareFeedback {...a}/>
 </section>;
}
export function MedicalLabQueue({data,error,loading,reload}:{data:LabQueue|null;error:string;loading:boolean;reload:()=>void}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,[query,setQuery]=useState('');
 return <section className="panel care-stack" id="doctor-labs" tabIndex={-1} data-medical-lab-queue><div className="care-row"><h2>{t('בדיקות שממתינות לעיון','Lab results awaiting review')}</h2><button className="button secondary" type="button" disabled={loading} onClick={reload}>{t('רענון','Refresh')}</button></div><p className="care-muted">{t('הרשימה משקפת תיעוד שנשמר, לא קביעה על דחיפות רפואית.','The queue reflects saved records, not medical urgency.')}</p>{error?<p role="alert">{error}</p>:!data?<p>{t('טוען…','Loading…')}</p>:<><label className="care-field">{t('חיפוש מטופל','Search patient')}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>{data.items.filter(x=>x.clientName.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())).map(x=><article key={x.clientId} className="care-note"><strong dir="auto">{x.clientName}</strong><p>{t('ממתינות לעיון','Awaiting review')}: {x.pending} · {t('תאריך תוצאה אחרונה','Latest result date')}: {x.latestDay}</p><a className="button secondary" href={staffClientHref(x.clientId,'documents','medical-labs')}>{t('פתיחת מרכז הבדיקות','Open lab center')}</a></article>)}{!data.items.length&&<p>{t('אין תוצאות שממתינות לעיון.','No results awaiting review.')}</p>}{data.limited&&<p>{t('הרשימה מוגבלת ל־100 תיקים.','List limited to 100 files.')}</p>}</>}</section>;
}
