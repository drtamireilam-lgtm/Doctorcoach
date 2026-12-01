'use client';
import {useState} from 'react';
import {CalendarDays,CheckCircle2,ArrowUpRight,RefreshCw} from 'lucide-react';
import {useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest} from '../hooks/use-care';
import {CareFeedback} from './care-ui';
import {followupBucket,type MedicalFollowups,type MedicalFollowup} from '../lib/medical-followup';
import {staffClientHref} from '../lib/staff-navigation';
const endpoint='/api/medical-followups';
const date=(day:string,en:boolean)=>new Intl.DateTimeFormat(en?'en-GB':'he-IL',{dateStyle:'medium',timeZone:'Asia/Jerusalem'}).format(new Date(day+'T12:00:00Z'));
function FollowupRow({item,today,en,reload}:{item:MedicalFollowup;today:string;en:boolean;reload:()=>void}){
 const t=(h:string,e:string)=>en?e:h,[editing,setEditing]=useState(false),[due,setDue]=useState(item.dueDay),a=useCareAction();
 const change=async(action:'complete'|'reschedule')=>{if(action==='complete'&&!window.confirm(t('לסמן את המעקב הרפואי כהושלם ולסגור משימת תיאום פתוחה?','Complete the medical follow-up and close any open coordination task?')))return;if(await a.run(()=>careRequest(endpoint,{action,id:item.id,version:item.version,...(action==='reschedule'?{dueDay:due}:{})}),t('המעקב עודכן.','Follow-up updated.'))){setEditing(false);reload();}};
 const bucket=followupBucket(item.dueDay,today);
 return <article className="panel care-form" data-medical-followup={item.id}>
  <div className="care-row"><div><strong data-no-translate>{item.clientName}</strong><p>{t('מועד מעקב','Follow-up due')} · {date(item.dueDay,en)}</p></div><span className={bucket==='overdue'?'care-error':'care-pill'}>{bucket==='overdue'?t('באיחור','Overdue'):bucket==='today'?t('היום','Today'):t('עתידי','Upcoming')}</span></div>
  <p className="care-muted">{t('תיאום שירה: ','Shira coordination: ')}{item.coordination==='completed'?t('הושלם','Completed'):item.coordination==='in_progress'?t('בטיפול','In progress'):item.coordination==='open'?t('ממתין לטיפול','Pending'):t('לא נוצר / אין שיוך מורשה','Not created / no authorized connection')}</p>
  <div className="care-actions"><a className="button secondary" href={staffClientHref(item.clientId,'progress','visit',item.appointmentId)}><ArrowUpRight size={17}/>{t('פתיחת הייעוץ','Open consultation')}</a><button type="button" className="button secondary" disabled={a.busy} onClick={()=>setEditing(v=>!v)}><CalendarDays size={17}/>{t('קביעת מועד חדש','Reschedule')}</button><button type="button" className="button primary" disabled={a.busy} onClick={()=>void change('complete')}><CheckCircle2 size={17}/>{t('סימון כהושלם','Mark completed')}</button></div>
  {editing&&<div className="care-form"><label className="care-field">{t('מועד מעקב חדש','New follow-up date')}<input type="date" value={due} onChange={e=>setDue(e.target.value)} disabled={a.busy}/></label><p className="care-muted">{t('עדכון המועד יעדכן גם את משימת התיאום של שירה אם היא מורשית. הסיכום שכבר שותף לא יוחלף.','Rescheduling also updates Shira’s coordination task when authorized. The previously shared summary is unchanged.')}</p><button type="button" className="button primary" disabled={a.busy||!due||due===item.dueDay} onClick={()=>void change('reschedule')}>{t('שמירת מועד חדש','Save new date')}</button></div>}
  <CareFeedback {...a}/>
 </article>;
}
export function MedicalFollowupQueue({resource}:{resource:ReturnType<typeof useCareResource<MedicalFollowups>>}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,[filter,setFilter]=useState<'all'|'overdue'|'today'|'upcoming'>('all'),[limit,setLimit]=useState(10);
 const d=!resource.error&&!resource.loading?resource.data:null,items=d?.items??[],visible=items.filter(i=>filter==='all'||followupBucket(i.dueDay,d!.today)===filter);
 return <section id="doctor-followups" tabIndex={-1} className="panel care-form doctor-task-anchor" data-no-translate data-medical-followup-queue><div className="care-row"><div><h2>{t('מטופלים למעקב','Patients for follow-up')}</h2><p className="care-muted">{t('מועדים שנקבעו בסיכום ייעוץ ששיתפת, ללא קביעת תור אוטומטית.','Dates from shared consultation summaries. No visit is automatically booked.')}</p></div><button type="button" className="button secondary" disabled={resource.loading} onClick={resource.reload}><RefreshCw size={17}/>{t('רענון','Refresh')}</button></div>
 {resource.error&&<p role="alert" className="care-error">{t('לוח המעקבים אינו זמין כרגע.','The follow-up queue is currently unavailable.')}</p>}{resource.loading&&<p role="status">{t('טוען מעקבים…','Loading follow-ups…')}</p>}
 {d&&<><div className="care-actions">{(['all','overdue','today','upcoming'] as const).map(key=><button key={key} type="button" className={'button '+(filter===key?'primary':'secondary')} aria-pressed={filter===key} onClick={()=>{setFilter(key);setLimit(10);}}>{({all:t('כל המעקבים','All follow-ups'),overdue:t('באיחור','Overdue'),today:t('היום','Today'),upcoming:t('עתידיים','Upcoming')})[key]} · {key==='all'?items.length:items.filter(i=>followupBucket(i.dueDay,d.today)===key).length}</button>)}</div>
 {d.limited&&<p className="care-muted">{t('מוצגים 200 המעקבים הקרובים ביותר.','Showing the 200 nearest follow-ups.')}</p>}{visible.length?visible.slice(0,limit).map(item=><FollowupRow key={item.id+':'+item.version} item={item} today={d.today} en={en} reload={resource.reload}/>):<p className="care-muted">{t('אין מעקבים פתוחים בסינון הזה.','No open follow-ups in this filter.')}</p>}{visible.length>limit&&<button type="button" className="button secondary" onClick={()=>setLimit(n=>n+10)}>{t('הצגת מעקבים נוספים','Show more follow-ups')}</button>}</>}
 </section>;
}
