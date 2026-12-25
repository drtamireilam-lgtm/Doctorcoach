'use client';
import {useState} from 'react';
import {CalendarRange,ChevronLeft,ChevronRight} from 'lucide-react';
import {translateText} from '../lib/localization';
import {useLanguage} from './language-provider';
import {careRequest,useCareAction,useCareResource} from '../hooks/use-care';
import {calendarToday,calendarViewRange,shiftCalendarDay,calendarStatus,type CalendarData,type CalendarEntry} from '../lib/training-calendar';
const base='/api/training-calendar';
type Props={clientId?:string;workspaceId?:string};
export function TrainingCalendar(props:Props){
 const [open,setOpen]=useState(false),en=useLanguage().language==='en';
 return <section className="panel no-print" data-no-translate><button type="button" className="button secondary" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><CalendarRange size={19}/>{en?'Training calendar':'יומן אימונים חכם'} {open?'−':'+'}</button>{open&&<CalendarBody key={(props.clientId??'self')+':'+(props.workspaceId??'')} {...props}/>}</section>;
}
function CalendarBody({clientId,workspaceId}:Props){
 const {language}=useLanguage(),en=language==='en',t=(h:string,e:string)=>en?e:h,locale=en?'en-GB':'he-IL';
 const [selected,setSelected]=useState(calendarToday),[view,setView]=useState<'day'|'week'|'month'>('week');
 const {start,end}=calendarViewRange(selected,view);
 const resource=useCareResource<CalendarData>(base+'?from='+start+'&to='+end+(clientId?'&client='+encodeURIComponent(clientId):'')+(workspaceId?'&workspace='+encodeURIComponent(workspaceId):''));
 const action=useCareAction(),data=resource.error?null:resource.data;
 const dates=Array.from({length:Math.round((Date.parse(end)-Date.parse(start))/86400000)+1},(_,i)=>shiftCalendarDay(start,i));
 const date=(d:string,opts:Intl.DateTimeFormatOptions)=>new Date(d+'T12:00:00Z').toLocaleDateString(locale,{...opts,timeZone:'UTC'});
 const navigate=(n:number)=>{if(view!=='month')setSelected(shiftCalendarDay(selected,n*(view==='week'?7:1)));else{const d=new Date(selected.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);setSelected(d.toISOString().slice(0,10));}};
 const labels={planned:t('מתוכנן','Planned'),completed:t('בוצע','Recorded'),unrecorded:t('לא תועד','Not recorded'),rest:t('מנוחה','Rest')};
 const colors={planned:'#2563eb',completed:'#15803d',unrecorded:'#b45309',rest:'#64748b'};
 const dayLabel=(id:string|null)=>data?.days.find(d=>d.id===id)?.label??(id?t('אימון '+id,'Workout '+id):t('אימון','Workout'));
 const entry=data?.entries.find(e=>e.day===selected);
 const actual=data?.actual.filter(a=>a.day===selected)??[];
 const editable=!!data&&!clientId&&selected>=data.today&&selected<=shiftCalendarDay(data.today,365)&&(!entry||calendarStatus(entry,data.actual,data.today)!=='completed');
 async function save(payload:unknown){if(!data||clientId)return false;const result=await action.run(()=>careRequest(base,{...(payload as object),expectedOwnerId:data.ownerId,entryId:entry?.id}),t('היומן עודכן.','Calendar updated.'));await resource.reload();return !!result;}
 return <div className="care-stack" style={{marginTop:12}} dir={en?'ltr':'rtl'}>
  <div className="section-heading compact"><div><span className="eyebrow">Smart Calendar 10.0</span><h3>{t('תכנון מול ביצוע','Planned vs recorded')}</h3><p>{t('לחצו על יום להצגת הפרטים. האימון בפועל נמשך מההיסטוריה, ללא דיווח כפול.','Select a day for details. Recorded workouts come from your history.')}</p></div></div>
  <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>{(['day','week','month'] as const).map(v=><button type="button" key={v} className={'button '+(view===v?'primary':'secondary')} aria-pressed={view===v} disabled={action.busy} onClick={()=>setView(v)}>{v==='day'?t('יום','Day'):v==='week'?t('שבוע','Week'):t('חודש','Month')}</button>)}<button type="button" className="button secondary" disabled={action.busy} onClick={()=>setSelected(calendarToday())}>{t('היום','Today')}</button></div>
  <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}><button type="button" className="button secondary" aria-label={t('תקופה קודמת','Previous period')} disabled={action.busy} onClick={()=>navigate(-1)}>{en?<ChevronLeft size={18}/>:<ChevronRight size={18}/>}</button><strong>{view==='month'?date(selected,{month:'long',year:'numeric'}):date(start,{day:'numeric',month:'short',year:'numeric'})+(view==='week'?' – '+date(end,{day:'numeric',month:'short'}):'')}</strong><button type="button" className="button secondary" aria-label={t('תקופה הבאה','Next period')} disabled={action.busy} onClick={()=>navigate(1)}>{en?<ChevronRight size={18}/>:<ChevronLeft size={18}/>}</button></div>
  {resource.error?<div role="alert">{resource.error} <button type="button" className="text-button" onClick={()=>void resource.reload()}>{t('ניסיון נוסף','Retry')}</button></div>:resource.loading&&!data?<p role="status">{t('טוענים יומן…','Loading calendar…')}</p>:data&&<>
   <div style={{display:'grid',gridTemplateColumns:view==='day'?'1fr':'repeat(7,minmax(0,1fr))',gap:4}}>
    {dates.map(d=>{const e=data.entries.find(x=>x.day===d),status=e?calendarStatus(e,data.actual,data.today):null,n=data.actual.filter(a=>a.day===d).length,ap=data.appointments.filter(a=>a.day===d).length;return <button type="button" key={d} aria-pressed={selected===d} aria-label={date(d,{weekday:'long',day:'numeric',month:'long'})+' '+(status?labels[status]:'')+' '+(n?t(n+' אימונים תועדו',n+' recorded workouts'):'')+' '+(ap?t('מפגש','Appointment'):'')} disabled={action.busy} onClick={()=>setSelected(d)} style={{minWidth:0,minHeight:view==='month'?54:76,padding:'6px 2px',border:selected===d?'2px solid #2563eb':'1px solid var(--border,#64748b)',borderRadius:8,background:selected===d?'#2563eb12':'transparent',opacity:view==='month'&&d.slice(0,7)!==selected.slice(0,7)?.55:1,display:'flex',flexDirection:'column',alignItems:'center',gap:3}}><small>{date(d,{weekday:'short'})}</small><b>{Number(d.slice(-2))}</b><span style={{display:'flex',gap:3,flexWrap:'wrap',justifyContent:'center'}}>{status&&<span title={labels[status]} style={{width:9,height:9,borderRadius:9,background:colors[status]}}/>}{n>0&&<span style={{color:'#15803d',fontSize:11}}>✓{n}</span>}{ap>0&&<span title={t('מפגש','Appointment')} style={{color:'#9333ea',fontSize:12}}>◆</span>}</span></button>;})}
   </div>
   <div style={{display:'flex',gap:10,flexWrap:'wrap',fontSize:12}}>{Object.entries(labels).map(([k,v])=><span key={k}><span style={{color:colors[k as keyof typeof colors]}}>●</span> {v}</span>)}{!clientId&&<span style={{color:'#9333ea'}}>◆ {t('מפגש','Appointment')}</span>}</div>
   <div className="panel care-stack"><strong>{date(selected,{weekday:'long',day:'numeric',month:'long',year:'numeric'})}</strong>
    {data.phases.filter(p=>p.start<=selected&&p.end>=selected).map((p,i)=><p key={i}>{p.title} · {p.block} ({p.start} – {p.end})</p>)}
    <p>{t('תכנון:','Plan:')} {entry?(entry.kind==='rest'?labels.rest:dayLabel(entry.dayId)+' · '+labels[calendarStatus(entry,data.actual,data.today)]):t('לא נקבע אימון','Nothing scheduled')}</p>
    {entry&& !clientId&&(entry.planMode!==data.mode||entry.programId!==data.programId)&&<p className="care-muted">{t('התכנון שייך לתוכנית קודמת.','This entry belongs to a previous program.')}</p>}
    <p>{t('ביצוע בפועל:','Recorded:')} {actual.length?actual.map(a=>dayLabel(a.dayId)).join(' · '):t('אין אימונים מתועדים','No recorded workouts')}</p>
    {data.appointments.filter(a=>a.day===selected).map(a=><p key={a.id}>◆ {t('מפגש מתוכנן','Scheduled appointment')} · {new Date(a.at).toLocaleTimeString(locale,{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit'})}</p>)}
    {editable&&<CalendarEditor key={data.ownerId+':'+selected+':'+(entry?.id??'new')+':'+(entry?.version??0)+':'+(data.programId??'self')} day={selected} entry={entry} data={data} busy={action.busy||resource.loading} onSave={save}/>}
    {clientId&&<p className="care-muted">{t('תצוגת מאמן: אימונים מתוכניות ששויכו על ידך בלבד.','Coach view: workouts from programs assigned by you only.')}</p>}
   </div>
   {action.message&&<p role="status">{action.message}</p>}{action.error&&<p role="alert">{translateText(action.error,language)}</p>}
  </>}
 </div>;
}
function CalendarEditor({day,entry,data,busy,onSave}:{day:string;entry?:CalendarEntry;data:CalendarData;busy:boolean;onSave:(p:unknown)=>Promise<boolean>}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h;
 const [choice,setChoice]=useState(entry?.kind==='rest'?'rest':entry?.dayId??''),[reminder,setReminder]=useState(entry?.reminder??false),[target,setTarget]=useState('');
 const eligible=data.canSchedule&&(choice==='rest'||data.days.some(d=>d.id===choice));
 const current=entry?.planMode===data.mode&&entry?.programId===data.programId;
 return <div className="care-stack">
  <label>{t('יום אימון / מנוחה','Workout / rest')}<select className="care-input" value={choice} disabled={busy||!data.canSchedule} onChange={e=>setChoice(e.target.value)}><option value="">{t('בחרו יום','Choose a day')}</option>{data.days.map(d=><option key={d.id} value={d.id}>{d.label}</option>)}<option value="rest">{t('מנוחה','Rest')}</option></select></label>
  {choice&&choice!=='rest'&&<label><input type="checkbox" checked={reminder} disabled={busy} onChange={e=>setReminder(e.target.checked)}/> {t('תזכורת באפליקציה ביום האימון','In-app reminder on workout day')}</label>}
  <button type="button" className="button primary" disabled={busy||!eligible} onClick={()=>void onSave({action:'schedule',day,version:entry?.version??0,kind:choice==='rest'?'rest':'workout',dayId:choice,reminder,planMode:data.mode,programId:data.programId})}>{t('שמירת תכנון','Save plan')}</button>
  {entry&&<><label>{t('העברה לתאריך אחר','Move to another date')}<input type="date" className="care-input" min={data.today} max={shiftCalendarDay(data.today,365)} value={target} disabled={busy||!current} onChange={e=>setTarget(e.target.value)}/></label><button type="button" className="button secondary" disabled={busy||!target||target===day||!current} onClick={()=>void onSave({action:'move',day,target,version:entry.version})}>{t('העברת אימון / מנוחה','Move entry')}</button><button type="button" className="button secondary" disabled={busy} onClick={()=>{if(window.confirm(t('להסיר את התכנון מהיומן?','Remove this planned entry?')))void onSave({action:'delete',day,version:entry.version,confirmed:true});}}>{t('הסרת תכנון','Remove plan')}</button></>}
 </div>;
}
