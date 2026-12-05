'use client';
import {Localize,useLanguage} from "./language-provider";
import {useMemo,useState} from 'react';
import {ArrowUpRight,CalendarDays,FileText,HeartPulse,ClipboardList,Activity,Dumbbell,Apple} from 'lucide-react';
import type {TrainingFeed} from '../lib/training';
import type {WellnessBundle} from '../lib/wellness';
import type {MedicalTimeline,MedicalVisitResponse} from '../lib/medical-timeline';
import {combinedProgressTimeline,filterProgress,type ProgressCategory,type ProgressEvent} from '../lib/progress-timeline';
import {medicalPassportFocus,patientMedicalHref} from '../lib/medical-timeline-navigation';
import {recoveryHref} from '../lib/recovery-navigation';
import {appointmentDate,appointmentStates} from '../lib/appointments';
import {translateText} from '../lib/localization';
import {useCareResource} from '../hooks/use-care';
import {CareGate} from './care-ui';
import {ConsultationPreparationPanel} from './consultation-preparation';
import {ConsultationSummaryPanel} from './consultation-summary';
type Props={feed:TrainingFeed;go?:(section:string)=>void;clientId?:string;onWorkoutHistory?:(sessionId?:string)=>void;initialCategory?:ProgressCategory;initialFrom?:string;initialVisitId?:string;includeMedical?:boolean;onOpen?:(event:ProgressEvent)=>void};
type ClinicalResource=ReturnType<typeof useCareResource<MedicalTimeline>>;
const categories:{id:ProgressCategory|'all';he:string;en:string}[]=[
 {id:'all',he:'כל התחומים',en:'All categories'},{id:'visits',he:'ייעוצים ותורים',en:'Medical visits'},{id:'documents',he:'מסמכים ובדיקות',en:'Medical documents'},{id:'medical',he:'מעקב רפואי',en:'Medical follow-up'},{id:'training',he:'אימונים',en:'Workouts'},{id:'nutrition',he:'תזונה ומדידות',en:'Nutrition and measurements'},{id:'recovery',he:'שיקום וכאב',en:'Rehabilitation and pain'},{id:'readiness',he:'מוכנות',en:'Readiness'}
];
const icons={visits:CalendarDays,documents:FileText,medical:HeartPulse,training:Dumbbell,nutrition:Apple,recovery:Activity,readiness:ClipboardList};
function VisitDetail({id,clientId,expected,showSummary=false}:{id:string;clientId?:string;expected?:string;showSummary?:boolean}){
 const {language}=useLanguage(),en=language==='en',t=(he:string,english:string)=>en?english:he;
 const p=new URLSearchParams({visit:id});if(clientId)p.set('client',clientId);
 const r=useCareResource<MedicalVisitResponse>('/api/medical-timeline?'+p);
 const v=!r.loading&&!r.error&&r.data?.clientId===expected&&r.data?.visit.id===id?r.data.visit:null;
 return <div className="medical-timeline-visit" data-medical-visit={id}>
 {r.error||!v?<CareGate {...r} section="care"/>:<><h4>{t('פרטי הייעוץ המתועד','Recorded visit details')}</h4><strong data-no-translate>{v.title}</strong><p>{translateText(appointmentStates[v.state]??v.state,language)} · {v.startsAt?appointmentDate(v.startsAt,language):t('טרם נקבע מועד','No scheduled date')}</p>
 {v.staffNote&&<><h5>{t('עדכון מהצוות','Team update')}</h5><p data-no-translate className="care-preserve">{v.staffNote}</p></>}
 {v.feedbackResponse&&<><h5>{t('משוב שנשלח לאחר הייעוץ','Feedback after the visit')}</h5><p data-no-translate className="care-preserve">{v.feedbackResponse}</p></>}
 {!v.staffNote&&!v.feedbackResponse&&<p>{t('לא נשמר עדכון נוסף בפרטי התור.','No additional update was saved in the appointment record.')}</p>}{!clientId&&expected&&['scheduled','completed','followup'].includes(v.state)&&<ConsultationPreparationPanel appointmentId={id} clientId={expected} initialOpen={v.state==='scheduled'}/>}{expected&&<ConsultationSummaryPanel appointmentId={id} clientId={expected} initialOpen={showSummary} clinicianWorkspace={!!clientId}/>}</>}
 </div>;
}
export function ProgressTimeline(props:Props){return (props.includeMedical??!props.clientId)?<ClinicalTimelineResource {...props}/>:<TimelineBody {...props}/>;}
function ClinicalTimelineResource(props:Props){
 const medical=useCareResource<MedicalTimeline>('/api/medical-timeline'+(props.clientId?'?client='+encodeURIComponent(props.clientId):''));
 return <TimelineBody {...props} medical={medical}/>;
}
function TimelineBody({feed,go,clientId,onWorkoutHistory,initialCategory,initialFrom,initialVisitId,onOpen,medical}:Props&{medical?:ClinicalResource}){
 const {language}=useLanguage(),en=language==='en',t=(he:string,english:string)=>en?english:he;
 const resource=useCareResource<WellnessBundle>('/api/wellness'+(clientId?'?client='+encodeURIComponent(clientId):''));
 const [category,setCategory]=useState<ProgressCategory|'all'>(initialCategory??'all'),[from,setFrom]=useState(initialFrom??''),[to,setTo]=useState(''),[limit,setLimit]=useState(20),[visit,setVisit]=useState<string|null>(null);
 const invalid=!!from&&!!to&&from>to,expected=clientId??feed.ownerId;
 const clinical=medical&&!medical.error&&!medical.loading&&expected&&medical.data?.clientId===expected?medical.data.events:[];
 const timeline=useMemo(()=>combinedProgressTimeline(feed,resource.data?.records??[],clinical,resource.data?.returnHistory??[]),[feed,resource.data,clinical]);
 const events=useMemo(()=>invalid?[]:filterProgress(timeline,category,from,to),[invalid,timeline,category,from,to]);
 function open(event:ProgressEvent){
  if(event.destination==='appointment'){setVisit(v=>v===event.id?null:event.id);return;}
  if(onOpen){onOpen(event);return;}
  if(event.destination==='passport'){window.location.hash=patientMedicalHref(medicalPassportFocus(event.medicalKind),event.recordId);return;}
  if(event.destination==='return'){window.location.hash=recoveryHref({tab:'return',from:'history',episodeId:event.recordId});return;}
  if(event.destination==='history'){onWorkoutHistory?.(event.id.slice(event.id.indexOf(':')+1));return;}
  if(event.destination==='nutrition'){window.location.hash='#nutrition?tab=daily';return;}
  if(event.destination==='recovery'){window.location.hash=recoveryHref({tab:'rehab',from:'history',recordId:event.id.startsWith('wellness:')?event.id.slice(9):undefined});return;}
  go?.(event.destination);
 }
 const available=categories.filter(c=>medical||!['medical','documents','visits'].includes(c.id));
 return <Localize><section className="panel care-form progress-timeline" aria-labelledby="progress-timeline-title">{initialVisitId&&medical&&expected&&<div className="panel care-form" data-followup-visit><VisitDetail id={initialVisitId} clientId={clientId} expected={expected} showSummary/></div>}<div className="section-heading compact"><div><h2 id="progress-timeline-title" data-no-translate>{medical?t('ציר זמן רפואי והתקדמות','Medical and progress timeline'):t('התקדמות המתאמן במקום אחד','Progress timeline')}</h2><p data-no-translate>{medical?t('ייעוצים, מסמכים, המלצות, שיקום ואימונים לפי תאריך.','Visits, documents, recommendations, rehabilitation and workouts by date.'):t('אימונים, תזונה, מוכנות וכאב לפי תאריך הדיווח.','Workouts, nutrition, readiness and pain by report date.')}</p></div><button className="text-button" disabled={resource.loading||medical?.loading} onClick={()=>{void resource.reload();void medical?.reload();}} data-no-translate>{t('רענון ציר הזמן','Refresh timeline')}</button></div>
 <div className="medical-timeline-filter"><label className="care-field" data-no-translate>{t('תחום','Category')}<select value={category} onChange={e=>{setCategory(e.target.value as ProgressCategory|'all');setLimit(20);setVisit(null);}}>{available.map(({id,he,en:english})=><option key={id} value={id}>{en?english:he}</option>)}</select></label><details open={!!initialFrom} className="medical-timeline-dates"><summary data-no-translate>{t('סינון לפי תאריכים','Filter by dates')}{from||to?' · '+(from||'—')+' – '+(to||'—'):''}</summary><div className="care-grid two"><label className="care-field">מתאריך<input type="date" value={from} onChange={e=>{setFrom(e.target.value);setLimit(20);setVisit(null);}}/></label><label className="care-field">עד תאריך<input type="date" value={to} onChange={e=>{setTo(e.target.value);setLimit(20);setVisit(null);}}/></label></div></details></div>
 {invalid&&<p role="alert">תאריך ההתחלה צריך להיות לפני תאריך הסיום.</p>}
 {(resource.loading||medical?.loading)&&<p role="status" data-no-translate>{t('טוענים דיווחים ואירועים…','Loading check-ins and events…')}</p>}
 {resource.error&&<p role="alert">{resource.error} {resource.data?'מוצגים הדיווחים האחרונים שנטענו.':'כרגע מוצגים רק נתוני האימונים הזמינים.'}</p>}
 {medical?.error&&<p role="alert" data-no-translate>{t('האירועים הרפואיים אינם זמינים כרגע. לא מוצגים נתונים רפואיים שמורים מהטעינה הקודמת.','Medical events are currently unavailable. Prior medical results are not displayed.')}</p>}
 <details className="medical-timeline-context"><summary data-no-translate>{t('מקורות המידע והיקף התצוגה','Data sources and display limits')}</summary>{clientId&&<p className="care-muted">מוצגים רק הדיווחים הזמינים להרשאה שלך. סיכום תזונה משותף אינו מעניק גישה למדידות ולשאלון המלאים.</p>}
 <p className="care-muted" data-no-translate>{medical?t('מוצגים אירועים מהנתונים המורשים הזמינים: עד 300 אירועים רפואיים, 100 מסמכים, 100 המלצות ו־50 בקשות בדיקה אחרונות; בנוסף עד 50 אימונים ורשומות המעקב הזמינות. מועד תור הוא המועד שנשמר; סטטוס עיון משקף את הפעולה שתועדה.','Shows authorized available data: up to 300 medical events, 100 documents, 100 recommendations and 50 latest review requests, plus up to 50 workouts and available tracking records. Visit dates are recorded appointment dates; review status reflects the documented action.'):t('התצוגה כוללת עד 50 אימונים ו־730 רשומות מדידה אחרונות שנשמרו. היעדר דיווח אינו ערך אפס. המדידות אינן קובעות כשירות לאימון.','Includes up to 50 workouts and 730 recent measurement records. Missing data is not zero. Measurements do not establish fitness to train.')}</p></details>
 {medical?.data?.limited&&!medical.error&&<p className="care-muted" data-no-translate>{t('מוצגים 300 האירועים הרפואיים האחרונים; היסטוריה נוספת נמצאת באזורי המקור.','Showing the latest 300 medical events; more history is available in the original sections.')}</p>}
 {!invalid&&!events.length&&!resource.loading&&!medical?.loading&&<p className="care-empty">אין דיווחים להצגה בטווח ובתחום שנבחרו.</p>}
 <ol className="progress-events medical-timeline-events">{events.slice(0,limit).map(event=>{const Icon=icons[event.category],clickable=event.destination==='appointment'||event.destination==='passport'||event.destination==='return'||!!onOpen||!!go||!!onWorkoutHistory,selected=event.destination==='appointment'&&visit===event.id;const content=<><span className="medical-timeline-icon"><Icon size={20} aria-hidden="true"/></span><span className="medical-timeline-event-text"><time dateTime={event.day}>{event.day}</time><strong data-no-translate={!!event.titleEn}>{en?event.titleEn??event.title:event.title}</strong>{event.details.length>0&&<span className="medical-timeline-details" data-no-translate={!!event.detailsEn}>{(en?event.detailsEn??event.details:event.details).join(' · ')}</span>}<small data-no-translate>{clickable?event.medicalKind==='consultation_summary'?t('פתיחת סיכום הייעוץ','Open consultation summary'):t(event.destination==='appointment'?'פרטי הייעוץ':'לפרטים ולמעקב',event.destination==='appointment'?'Visit details':'Open details'):''}</small></span>{clickable&&<ArrowUpRight size={16} aria-hidden="true"/>}</>;
 return <li key={event.id} data-timeline-event={event.id} data-timeline-category={event.category}><article>{clickable?<button type="button" className="medical-timeline-event" onClick={()=>open(event)} aria-expanded={event.destination==='appointment'?selected:undefined}>{content}</button>:<div className="medical-timeline-event">{content}</div>}{selected&&event.recordId&&<VisitDetail key={event.recordId} id={event.recordId} clientId={clientId} expected={expected} showSummary={event.medicalKind==='consultation_summary'}/>}</article></li>;})}</ol>
 {events.length>limit&&<button className="button secondary" onClick={()=>setLimit(n=>n+20)}>הצגת דיווחים נוספים ({events.length-limit})</button>}
 </section></Localize>;
}

