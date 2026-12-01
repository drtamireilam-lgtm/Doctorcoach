'use client';
import {ArrowUpRight,FileText,FolderHeart,History} from 'lucide-react';
import {useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {CareGate} from './care-ui';
import {ConsultationPreparationPanel} from './consultation-preparation';
import {consultationFields} from '../lib/consultation-summary';
import {appointmentDate} from '../lib/appointments';
import {staffClientHref} from '../lib/staff-navigation';
import type {ConsultationWorkspaceContext} from '../lib/consultation-workspace';

export function ConsultationWorkspaceSidebar({appointmentId,clientId}:{appointmentId:string;clientId:string}){
 const {language}=useLanguage(),en=language==='en',t=(h:string,e:string)=>en?e:h;
 const r=useCareResource<ConsultationWorkspaceContext>('/api/consultation-workspace?'+new URLSearchParams({appointment:appointmentId,client:clientId}));
 const d=!r.loading&&!r.error&&r.data?.clientId===clientId&&r.data.appointmentId===appointmentId?r.data:null;
 const b=d?.background,previous=d?.previous;
 const fields=b?[[t('גיל','Age'),b.age],[t('מחלות רקע','Medical history'),b.history],[t('מידע רפואי נוסף','Additional history'),b.additionalHistory],[t('תרופות קבועות','Medications'),b.medications],[t('אלרגיות','Allergies'),b.allergies],[t('פציעות קודמות','Previous injuries'),b.priorInjuries],[t('ניתוחים קודמים','Previous surgeries'),b.priorSurgeries],[t('מגבלות פעילות','Activity restrictions'),b.restrictions],[t('אבחנה שנמסרה','Reported diagnosis'),b.reportedDiagnosis]]:[];
 return <div className="care-stack" data-consultation-workspace-context data-no-translate>
  <ConsultationPreparationPanel appointmentId={appointmentId} clientId={clientId} initialOpen embedded/>
  {!d?<CareGate {...r} section="appointments"/>:<>
   <section className="panel care-form" data-workspace-background>
    <div className="care-row"><h3><FolderHeart size={18} aria-hidden="true"/> {t('רקע רפואי ותרופות','Medical background and medications')}</h3><button className="text-button" type="button" onClick={r.reload}>{t('רענון','Refresh')}</button></div>
    <p className="care-muted">{t('מידע שמסר המטופל; לא אומת במסגרת הייעוץ הנוכחי.','Patient-reported information; not verified during the current visit.')}{b?.updatedAt?' · '+appointmentDate(b.updatedAt,language):''}</p>
    <dl className="consultation-summary-fields">{fields.map(([label,value])=><div key={label}><dt>{label}</dt><dd dir="auto">{value||t('לא נמסר','Not provided')}</dd></div>)}</dl>
    <a href={staffClientHref(clientId,'documents','medical-background')} target="_blank" rel="noopener noreferrer" className="button secondary">{t('פתיחת התיק המלא בחלון נוסף','Open full record in a new tab')} <ArrowUpRight size={16}/></a>
   </section>
   <section className="panel care-form" data-workspace-documents>
    <h3><FileText size={18} aria-hidden="true"/> {t('בדיקות ומסמכים אחרונים','Recent tests and documents')}</h3>
    {d.documents.length?d.documents.map(f=><article key={f.id} className="medical-record-entry"><strong dir="auto">{f.filename}</strong><small>{appointmentDate(f.createdAt,language)} · {f.reviewState==='reviewed'?t('נבדק','Reviewed'):f.reviewState==='in_review'?t('בבדיקה','In review'):t('ממתין לעיון','Awaiting review')}</small><a className="button secondary" href={'/api/documents/'+encodeURIComponent(f.id)+'?inline=1'} target="_blank" rel="noopener noreferrer"><ArrowUpRight size={16}/>{t('פתיחת מסמך','Open document')}</a></article>):<p className="care-muted">{t('אין מסמכים רפואיים זמינים בתיק.','No medical documents available.')}</p>}
    <a className="button secondary" href={staffClientHref(clientId,'documents','medical-documents')} target="_blank" rel="noopener noreferrer">{t('כל המסמכים בחלון נוסף','All documents in a new tab')} <ArrowUpRight size={16}/></a>
   </section>
   <section className="panel care-form" data-workspace-previous>
    <h3><History size={18} aria-hidden="true"/> {t('הייעוץ הקודם','Previous consultation')}</h3>
    {previous?<><strong dir="auto">{previous.title}</strong><small>{previous.startsAt?appointmentDate(previous.startsAt,language):appointmentDate(previous.summary.createdAt,language)} · {previous.summary.authorName} · {t('גרסה ששותפה','Shared version')} {previous.summary.version}</small>
    <dl className="consultation-summary-fields">{consultationFields.filter(f=>previous.summary.content[f.key]).map(f=><div key={f.key}><dt>{en?f.en:f.he}</dt><dd dir="auto">{previous.summary.content[f.key]}</dd></div>)}{previous.summary.content.followupDate&&<div><dt>{t('מועד מעקב','Follow-up date')}</dt><dd><bdi>{previous.summary.content.followupDate}</bdi></dd></div>}</dl>
    {!!previous.summary.content.actions?.length&&<><strong>{t('משימות שניתנו','Assigned tasks')}</strong><ul>{previous.summary.content.actions.map(a=><li key={a.id} dir="auto">{a.title}{a.dueDay&&' · '+a.dueDay}</li>)}</ul></>}
    <a className="button secondary" href={staffClientHref(clientId,'progress','visit',previous.appointmentId)} target="_blank" rel="noopener noreferrer">{t('סיכום קודם ודיווחי ביצוע בחלון נוסף','Previous summary and task reports in a new tab')} <ArrowUpRight size={16}/></a></>:<p className="care-muted">{t('אין סיכום קודם ששותף לפני ייעוץ זה.','No earlier shared summary for this visit.')}</p>}
   </section>
  </>}
 </div>;
}
