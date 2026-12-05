'use client';
import {CalendarDays,ClipboardList,FileText,HeartPulse,MessageCircle,Users,Dumbbell,ArrowUpRight} from 'lucide-react';
import {useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {doctorHomeCounts} from '../lib/doctor-home';
import {israelDay} from '../lib/workout-context';
import type {StaffActivity} from '../lib/staff-activity';
import type {DocumentReviewQueue as Queue} from '../lib/document-review-types';
import {MedicalFollowupQueue} from './medical-followup-queue';
import type {MedicalFollowups} from '../lib/medical-followup';
import {ConsultationRemindersPanel} from './consultation-reminders';
import type {ConsultationReminders} from '../lib/consultation-reminders';
import {MedicalLabQueue} from './medical-lab-center';
import type {LabQueue} from '../lib/integrated-care';
import {DocumentReviewQueueView} from './document-review';

type ClientSummary={appointments:{id:string;state:string;startsAt:string|null}[];activity?:StaffActivity|null};
export function jumpToDoctorTask(id:string){
 const node=document.getElementById(id);
 if(!node)return;
 node.focus({preventScroll:true});
 node.scrollIntoView({block:'start',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
}

export function DoctorHomeDashboard({clients,unread,medicalRequests,go,onReports,refresh,loading}:{clients:ClientSummary[]|null;unread:number|null;medicalRequests:number|null;go:(section:string)=>void;onReports:()=>void;refresh:()=>void;loading:boolean}){
 const {language}=useLanguage(),en=language==='en',t=(he:string,english:string)=>en?english:he;
 const today=israelDay(new Date().toISOString());
 const appointments=useCareResource<{appointments:ClientSummary['appointments'];nextOffset?:number|null}>('/api/appointments?manage=1&view=active&from='+today+'&to='+today);
 const followups=useCareResource<MedicalFollowups>('/api/medical-followups');
 const documents=useCareResource<Queue>('/api/documents/reviews'),counts=clients===null?null:doctorHomeCounts(clients);
 const appointmentCount=appointments.data&&!appointments.error&&!appointments.loading?String(doctorHomeCounts([{appointments:appointments.data.appointments}]).today)+(appointments.data.nextOffset!=null?'+':''):'—';
 const docCount=documents.data&&!documents.error&&!documents.loading?String(documents.data.items.length)+(documents.data.limited?'+':''):'—';
 const overdue=useCareResource<ConsultationReminders>('/api/consultation-reminders?view=overdue');
 const labs=useCareResource<LabQueue>('/api/medical-labs?queue=1');
 const messages=useCareResource<{threads:{unread:number}[]}>('/api/messages');
 const messageCount=messages.data&&!messages.loading&&!messages.error?messages.data.threads.reduce((sum,thread)=>sum+thread.unread,0):unread;
 const pending=[documents,appointments,followups,overdue,labs,messages];
 const tiles=[
  {id:'lab-results',Icon:HeartPulse,title:t('בדיקות לעיון','Lab results to review'),value:labs.data&&!labs.loading&&!labs.error?String(labs.data.items.reduce((s,x)=>s+x.pending,0))+(labs.data.limited?'+':''):'—',detail:t('ממתינות לעיון הרופא','Awaiting clinician review'),open:()=>jumpToDoctorTask('doctor-labs')},
  {id:'followups',Icon:CalendarDays,title:t('מטופלים למעקב','Patients for follow-up'),value:followups.data&&!followups.loading&&!followups.error?String(followups.data.items.length)+(followups.data.limited?'+':''):'—',detail:t('מעקבים רפואיים פתוחים','Open medical follow-ups'),open:()=>jumpToDoctorTask('doctor-followups')},
  {id:'overdue-tasks',Icon:ClipboardList,title:t('משימות באיחור','Overdue tasks'),value:overdue.data&&!overdue.loading&&!overdue.error?String(overdue.data.items.length)+(overdue.data.limited?'+':''):'—',detail:t('ממתינות לדיווח מטופל','Awaiting patient report'),open:()=>jumpToDoctorTask('doctor-overdue-tasks')},
  {id:'appointments',Icon:CalendarDays,title:t('תורים היום','Visits today'),value:appointmentCount,detail:appointments.error?t('לא זמין כרגע','Currently unavailable'):t('תורים מתואמים','Scheduled visits'),open:()=>go('appointments')},
  {id:'messages',Icon:MessageCircle,title:t('הודעות שלא נקראו','Unread messages'),value:messageCount??'—',detail:messages.error&&messageCount===null?t('לא זמין כרגע','Currently unavailable'):t('לפתיחת ההודעות','Open conversations'),open:()=>go('messages')},
  {id:'documents',Icon:FileText,title:t('מסמכים לעיון','Documents to review'),value:docCount,detail:documents.error?t('לא זמין כרגע','Currently unavailable'):t('ממתינים / בבדיקה','Pending / in review'),open:()=>jumpToDoctorTask('doctor-documents')},
  {id:'reports',Icon:ClipboardList,title:t('דיווחים שבועיים למענה','Weekly reports to review'),value:counts?.pendingReports==null?'—':String(counts.pendingReports)+(counts.partialReports?'+':''),detail:t('בתיקים ששיתפו פעילות','Files with shared activity'),open:onReports},
  {id:'medical',Icon:HeartPulse,title:t('בקשות לבדיקה רפואית','Medical review requests'),value:medicalRequests??'—',detail:t('בקשות שטרם נסגרו','Open requests'),open:()=>jumpToDoctorTask('doctor-medical-requests')},
 ];
 return <>
  <section className="doctor-work-center" data-doctor-home data-no-translate>
   <div className="doctor-work-center-intro"><div><span className="eyebrow">DoctorCoach · {t('רופא מטפל','Clinician')}</span><h1>{t('לוח העבודה הרפואי','Medical workspace')}</h1><p>{t('התורים, ההודעות והמעקב שלך במקום אחד.','Your appointments, messages and follow-up in one place.')}</p><small>{new Intl.DateTimeFormat(en?'en-GB':'he-IL',{dateStyle:'full',timeZone:'Asia/Jerusalem'}).format(new Date())}</small></div><button type="button" className="button secondary" disabled={loading&&pending.every(r=>r.loading)} onClick={()=>{if(!loading)refresh();for(const r of pending)if(!r.loading)void r.reload();}}>{t('רענון','Refresh')}</button></div>
   <div className="doctor-work-metrics" aria-label={t('תמונת מצב רפואית','Medical overview')}>{tiles.map(({id,Icon,title,value,detail,open})=><button type="button" className="doctor-work-metric" data-doctor-metric={id} key={id} onClick={open}><span className="doctor-work-metric-icon"><Icon size={21} aria-hidden="true"/></span><span className="doctor-work-metric-number">{value}</span><strong>{title}</strong><small>{detail}</small><ArrowUpRight size={15} className="doctor-work-arrow" aria-hidden="true"/></button>)}</div>
   <div className="doctor-work-actions"><button type="button" className="button primary" data-doctor-action="patients" onClick={()=>go('team')}><Users size={19}/>{t('פתיחת תיק מטופל','Open patient file')}</button><button type="button" className="button secondary" data-doctor-action="personal" onClick={()=>go('home')}><Dumbbell size={19}/>{t('הבית האישי שלי','My personal home')}</button></div>
   <p className="care-muted">{t('הסיכום מבוסס על המידע המורשה הזמין בלוח. דיווחים כוללים רק מידע ששותף. סימן + מציין נתונים חלקיים; אפשר לפתוח את הרשימות.','Summary reflects the authorized data available on this dashboard. Reports include shared activity only. A + indicates partial counts; open the lists for details.')}</p>
  </section>
  <MedicalLabQueue data={labs.data} error={labs.error} loading={labs.loading} reload={()=>void labs.reload()}/>
  <MedicalFollowupQueue resource={followups}/>
  <ConsultationRemindersPanel resource={overdue} clinician/>
  <div id="doctor-documents" className="doctor-task-anchor" tabIndex={-1}><DocumentReviewQueueView resource={documents}/></div>
 </>;
}

