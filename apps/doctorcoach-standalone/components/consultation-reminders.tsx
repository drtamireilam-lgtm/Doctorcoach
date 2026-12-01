'use client';
import {useState} from 'react';
import {ArrowUpRight,ClipboardList} from 'lucide-react';
import {useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {patientMedicalHref} from '../lib/medical-timeline-navigation';
import {staffClientHref} from '../lib/staff-navigation';
import type {ConsultationReminders} from '../lib/consultation-reminders';
export function ConsultationRemindersPanel({resource,clinician=false,ownerId}:{resource:ReturnType<typeof useCareResource<ConsultationReminders>>;clinician?:boolean;ownerId?:string}){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,[limit,setLimit]=useState(5);
 const d=!resource.loading&&!resource.error&&(!ownerId||resource.data?.ownerId===ownerId)?resource.data:null;
 if(!clinician&&!resource.error&&(!d||!d.items.length))return null;
 return <section className="panel care-form doctor-task-anchor" id={clinician?'doctor-overdue-tasks':'patient-open-tasks'} tabIndex={-1} data-consultation-reminders data-no-translate>
 <div className="care-row"><h2><ClipboardList size={19} aria-hidden="true"/> {clinician?t('משימות רפואיות שחלף מועדן','Overdue medical tasks'):t('המשימות האישיות שלי','My personal tasks')}</h2><button type="button" className="text-button" disabled={resource.loading} onClick={resource.reload}>{t('רענון','Refresh')}</button></div>
 {resource.error&&<p role="alert" className="care-error">{t('לא ניתן לטעון משימות כרגע.','Unable to load tasks right now.')}</p>}
 {resource.loading&&<p role="status">{t('טוען…','Loading…')}</p>}
 {d&&<><p className="care-muted">{t('משימות ששותפו בסיכום ייעוץ וטרם דווחו כבוצעו.','Shared consultation tasks not yet reported complete.')}</p>
 {!d.items.length&&<p>{t('אין משימות שחלף מועדן.','No overdue tasks.')}</p>}
 {d.items.slice(0,limit).map(item=><article key={item.appointmentId+':'+item.itemId} className="panel care-form" data-open-consultation-task={item.itemId}><div className="care-row"><strong dir="auto">{clinician?item.clientName+': ':''}{item.title}</strong><span className={item.dueDay&&item.dueDay<d.today?'care-error':'care-pill'}>{item.dueDay?item.dueDay<d.today?t('חלף המועד','Overdue'):item.dueDay===d.today?t('היום','Today'):t('בהמשך','Upcoming'):t('ללא מועד יעד','No due date')}</span></div>{item.dueDay&&<small><bdi>{item.dueDay}</bdi></small>}<a className="button secondary" href={clinician?staffClientHref(item.clientId,'progress','visit',item.appointmentId):patientMedicalHref('professional',item.appointmentId)}><ArrowUpRight size={16}/>{t('פתיחת הסיכום','Open summary')}</a></article>)}
 {d.items.length>limit&&<button type="button" className="button secondary" onClick={()=>setLimit(n=>n+5)}>{t('הצגת משימות נוספות','Show more tasks')}</button>}
 {d.limited&&<p className="care-muted">{t('מוצגות 50 המשימות הראשונות.','Showing the first 50 tasks.')}</p>}</>}
 </section>;
}
export function PatientConsultationReminders({ownerId}:{ownerId:string}){
 const r=useCareResource<ConsultationReminders>('/api/consultation-reminders');
 return <ConsultationRemindersPanel resource={r} ownerId={ownerId}/>;
}
