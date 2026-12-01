'use client';
import {useEffect} from 'react';
import {useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {appointmentDate} from '../lib/appointments';
import type {ConsultationActionList} from '../lib/consultation-patient-progress';
import {ConsultationSummaryPanel} from './consultation-summary';
export function ConsultationActionsInbox({clientId,initialAppointmentId}:{clientId:string;initialAppointmentId?:string}){
 const {language}=useLanguage(),en=language==='en',t=(h:string,e:string)=>en?e:h,r=useCareResource<ConsultationActionList>('/api/consultation-patient-progress?client='+encodeURIComponent(clientId)+(initialAppointmentId?'&focus='+encodeURIComponent(initialAppointmentId):'')),d=!r.error?r.data:null;
 useEffect(()=>{if(d?.items.some(i=>i.appointmentId===initialAppointmentId)){const frame=requestAnimationFrame(()=>{const node=document.getElementById('consultation-action-'+initialAppointmentId);node?.focus({preventScroll:true});node?.scrollIntoView({block:'start'});});return()=>cancelAnimationFrame(frame);}},[!!d,initialAppointmentId]);
 return <section className="care-form panel" data-consultation-actions-inbox data-no-translate><div className="care-row"><h3>{t('סיכומי ייעוץ ומשימות אישיות','Consultation summaries and personal tasks')}</h3><button type="button" className="text-button" disabled={r.loading} onClick={r.reload}>{t('רענון','Refresh')}</button></div>
 {r.error&&<p role="alert" className="care-error">{t('לא ניתן לטעון משימות כרגע.','Unable to load tasks.')}</p>}{r.loading&&!d&&<p role="status">{t('טוען…','Loading…')}</p>}
 {d&&<>{d.items.length?d.items.map(item=><article className="care-form" key={item.appointmentId} id={'consultation-action-'+item.appointmentId} tabIndex={-1}><div className="care-row"><strong data-no-translate>{item.title}</strong><small>{item.startsAt?appointmentDate(item.startsAt,language):t('ללא מועד','No date')}</small></div><p className="care-muted">{item.acknowledgedAt?t('קריאה אושרה','Reading acknowledged'):t('קריאה טרם אושרה','Reading not acknowledged')} · {item.reportedCount}/{item.taskCount} {t('משימות דווחו כבוצעו','tasks reported completed')}</p><ConsultationSummaryPanel appointmentId={item.appointmentId} clientId={clientId} initialOpen={item.appointmentId===initialAppointmentId} onProgressChanged={r.reload}/></article>):<p className="care-muted">{t('טרם שותפו סיכומי ייעוץ.','No shared consultation summaries yet.')}</p>}{d.limited&&<p className="care-muted">{t('מוצגים 30 הסיכומים האחרונים; סיכומים נוספים זמינים בתורים ובהיסטוריה.','Showing the 30 most recent summaries; older summaries are available in appointments and history.')}</p>}</>}
 </section>;
}
