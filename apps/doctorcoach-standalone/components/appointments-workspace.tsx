'use client';
import {ConsultationJourney} from './consultation-journey';
import {ConsultationPreparationPanel} from './consultation-preparation';
import {ConsultationSummaryPanel} from './consultation-summary';
import {GoogleCalendarSettings} from './google-calendar-settings';
import {AppointmentFeedback} from './appointment-feedback';
import {translateText} from '../lib/localization';
import {appointmentGroups} from '../lib/appointment-navigation';
import {Localize,useLanguage} from "../components/language-provider";
import {requestId as createRequestId} from '../lib/request-id';
import {useEffect,useState} from 'react';
import {CalendarDays,Download,ExternalLink,Clock3} from 'lucide-react';
import {Checkbox} from './ui/checkbox';
import {careRequest,CareRequestError,useCareAction,useCareResource} from '../hooks/use-care';
import {useServiceCatalog} from '../hooks/use-services';
import {CareConfirm,CareFeedback,CareGate,CareSelect} from './care-ui';
import {unverifiedCalendarCancellation,canRecordAppointmentOutcome,traineeAppointmentPageSize,appointmentDate,appointmentStates,calendarEvent,israelAppointmentTime,paymentStates,calendarMutationFeedback,type AppointmentMutationResult} from '../lib/appointments';
import type {Appointment} from '../lib/appointments';
import {providerNames,servicePrice} from '../lib/services';
function saveCalendar(appointment:Appointment){const url=URL.createObjectURL(new Blob([calendarEvent(appointment)],{type:'text/calendar;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='DoctorCoach-appointment.ics';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);}
function AppointmentRequest({ownerId,onAccountChange,reload,initialServiceId=''}:{ownerId:string;onAccountChange:()=>void;reload:()=>void;initialServiceId?:string}){const catalog=useServiceCatalog();const [serviceId,setServiceId]=useState(initialServiceId);useEffect(()=>{if(initialServiceId)setServiceId(initialServiceId);},[initialServiceId]);const [clientName,setClientName]=useState('');const [preference,setPreference]=useState('');const [id,setId]=useState(()=>createRequestId());const action=useCareAction();const service=catalog.services.find(s=>s.id===serviceId);
 async function submit(expectedPrice:number){
  try{
   return await careRequest('/api/appointments',{action:'create',expectedOwnerId:ownerId,id,serviceId,clientName,preference,expectedPrice});
  }catch(error){
   if(error instanceof CareRequestError&&(error.status===401||error.status===403))onAccountChange();
   throw error;
  }
 }
 return <Localize>{<form className="panel care-form" onSubmit={async e=>{e.preventDefault();if(!service)return;if(await action.run(()=>submit(service.priceAgorot),'הבקשה נשלחה. אישור המועד יופיע ברשימת התורים שלך.')){setPreference('');setId(createRequestId());reload();}}}><h2>בקשה לתור</h2><p className="care-muted">בחרו שירות וכתבו מתי נוח לכם. הבקשה אינה אישור תור; הצוות יאשר את המועד כאן.</p>{catalog.state==='error'?<CareFeedback error={catalog.error}/>:<fieldset disabled={action.busy||catalog.state==='loading'}><div className="care-grid two"><CareSelect label="סוג המפגש" value={serviceId||'choose'} onChange={setServiceId} options={[{value:'choose',label:catalog.state==='loading'?'טוענים שירותים…':'בחירת שירות'},...catalog.services.map(s=>({value:s.id,label:`${s.title} · ${servicePrice(s.priceAgorot)}${s.priceConfirmed?'':' (מחיר מוצע)'}`}))]}/><label className="care-field">שם מלא<input required minLength={2} maxLength={100} autoComplete="name" value={clientName} onChange={e=>setClientName(e.target.value)}/></label></div><label className="care-field">ימים ושעות מועדפים<textarea required minLength={3} maxLength={600} rows={3} placeholder="למשל: ראשון או שלישי אחרי 17:00. פרטים רפואיים יש למלא בתיק האישי." value={preference} onChange={e=>setPreference(e.target.value)}/></label>{service&&<p className="care-muted">{providerNames[service.provider]} · {service.durationMinutes} דקות · {service.priceConfirmed?'מחיר':'מחיר מוצע'}: {servicePrice(service.priceAgorot)}</p>}<button className="button primary" disabled={!service}><CalendarDays size={18}/> שליחת בקשה לתור</button></fieldset>}<CareFeedback {...action}/></form>}</Localize>;}
export function AppointmentCard({appointment:a,viewerId,manage,reload,onDenied,onUnverifiedCancellation,canComplete=true}:{appointment:Appointment;viewerId:string;manage:boolean;onDenied:()=>void;reload:()=>void;onUnverifiedCancellation?:()=>void;canComplete?:boolean}){const {language}=useLanguage();const [editorOpen,setEditorOpen]=useState(false);const [reference,setReference]=useState('');const [confirmed,setConfirmed]=useState(false);const [startsAt,setStartsAt]=useState(()=>a.startsAt?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(a.startsAt)).replace(' ','T'):'');const [meetingUrl,setMeetingUrl]=useState(a.meetingUrl);const [staffNote,setStaffNote]=useState(a.staffNote);const [cancel,setCancel]=useState(false);const action=useCareAction();
 async function save(name:string,extra:Record<string,unknown>){
  try{
   return await careRequest<AppointmentMutationResult>('/api/appointments',{action:name,id:a.id,version:a.version,...extra,expectedViewerId:viewerId});
  }catch(error){
   if(error instanceof CareRequestError&&(error.status===401||error.status===403))onDenied();
   throw error;
  }
 }
 async function update(name:string,extra:Record<string,unknown>={}){
  const result=await action.run(()=>save(name,name==='schedule'?{startsAt:israelAppointmentTime(startsAt),meetingUrl,staffNote}:extra),value=>calendarMutationFeedback(value,name));
  if(result){
   if(manage&&name==='cancel'&&unverifiedCalendarCancellation(result.appointment,result.calendarSync?.status))onUnverifiedCancellation?.();
   setCancel(false);
   reload();
  }
  return result;
 }
 async function schedule(){
  await update('schedule');
 }
 const showOutcomeActions=canComplete&&canRecordAppointmentOutcome(a);
 const upcoming=a.startsAt&&a.state==='scheduled'&&new Date(a.startsAt).getTime()>Date.now()&&new Date(a.startsAt).getTime()-Date.now()<86400000;
 return <Localize>{<article className="panel care-form appointment-card"><div className="care-row"><div><span className="eyebrow" data-no-translate={manage}>{manage?a.clientName:providerNames[a.provider as keyof typeof providerNames]}</span><h3>{a.title}</h3></div><span className="care-pill">{appointmentStates[a.state]}</span></div>{a.startsAt&&<p className="appointment-time"><CalendarDays size={20}/>{appointmentDate(a.startsAt,language)} · שעון ישראל</p>}{upcoming&&<div className="care-success"><Clock3 size={18}/> המפגש שלך מתקיים ב־24 השעות הקרובות.</div>}{manage&&a.provider==='tamir'&&<p className="care-muted">סנכרון ליומן של תמיר: {a.calendarStatus==='synced'?'סונכרן':a.calendarStatus==='pending'?'ממתין לסנכרון':a.calendarStatus==='error'?'לא הושלם — נדרש ניסיון חוזר':a.calendarStatus==='disabled'?'היומן אינו מחובר':'אין עדכון לסנכרון'}</p>}{manage&&a.provider==='tamir'&&<>{a.state==='scheduled'&&['error','disabled'].includes(a.calendarStatus??'')&&<p role="alert">הייעוץ אושר, אך הסנכרון ל-Google Calendar נכשל.</p>}{a.calendarSync?.lastAttempt&&<p className="care-muted">ניסיון סנכרון אחרון: {appointmentDate(a.calendarSync.lastAttempt,language)}</p>}{a.calendarSync?.error&&<p role="alert">{a.calendarSync.error}</p>}{a.calendarStatus&&a.calendarStatus!=='none'&&<button className="button secondary" disabled={action.busy} onClick={()=>void update('retryCalendar')}>סנכרן שוב ליומן</button>}</>}<p>{a.duration} דקות · {servicePrice(a.priceAgorot)}</p><p className="care-muted">{paymentStates[a.paymentState]}</p><p className="care-preserve">העדפה שנשלחה: {a.preference}</p>{a.staffNote&&<div className="care-response"><strong>עדכון מהצוות</strong><p>{a.staffNote}</p></div>}{a.state==='scheduled'&&<div className="care-actions"><button className="button secondary" onClick={()=>saveCalendar(a)}><Download size={17}/> הוספה ליומן ותזכורות</button>{a.meetingUrl&&<a className="button secondary" href={a.meetingUrl} target="_blank" rel="noopener noreferrer">פרטי המפגש <ExternalLink size={17}/></a>}</div>}{!manage&&a.state==='scheduled'&&<p className="care-muted">קובץ היומן כולל תזכורות יום ושעה לפני המפגש. יש לייבא אותו ליומן ולהפעיל בו התראות. שינוי מועד או ביטול באתר דורשים עדכון גם ביומן האישי.</p>}{!manage&&a.state==='scheduled'&&a.paymentUrl&&<a className="button primary" href={a.paymentUrl} target="_blank" rel="noopener noreferrer">מעבר לתשלום {servicePrice(a.priceAgorot)} <ExternalLink size={17}/></a>}{a.paymentInstructions&&<p className="care-preserve care-muted">{a.paymentInstructions}</p>}{!manage&&a.state==='scheduled'&&a.paymentState==='unpaid'&&<form onSubmit={e=>{e.preventDefault();void update('reportPayment',{reference});}}><label className="care-field">כבר שילמתם? אסמכתת העסקה<input required minLength={3} maxLength={200} value={reference} onChange={e=>setReference(e.target.value)} placeholder="מספר עסקה בלבד, ללא פרטי כרטיס"/></label><button className="button secondary" disabled={action.busy}>דיווח תשלום לבדיקה</button></form>}{manage&&<div className="care-actions">{['requested','scheduled','followup'].includes(a.state)&&<button className="button secondary" onClick={()=>setEditorOpen(true)}>{a.state==='requested'?'תיאום מועד':'שינוי מועד'}</button>}{showOutcomeActions&&<button className="button secondary" disabled={action.busy} onClick={()=>update('complete')}>סימון המפגש כהסתיים</button>}{showOutcomeActions&&<button className="button secondary" disabled={action.busy} onClick={()=>update('noShow')}>סימון אי הגעה</button>}</div>}{manage&&<details className="care-appointment-editor" open={editorOpen} onToggle={e=>setEditorOpen(e.currentTarget.open)}><summary>עדכון מועד ומצב הבקשה</summary>{['requested','scheduled','followup'].includes(a.state)&&<form onSubmit={e=>{e.preventDefault();void schedule();}}><div className="care-grid two"><label className="care-field">מועד לפי שעון ישראל<input type="datetime-local" required value={startsAt} onChange={e=>setStartsAt(e.target.value)}/></label><p className="care-muted">שעון קיץ וחורף מחושבים אוטומטית לפי התאריך בישראל.</p></div><label className="care-field">קישור למפגש או להוראות הגעה<input type="url" dir="ltr" value={meetingUrl} maxLength={1500} onChange={e=>setMeetingUrl(e.target.value)}/></label>{canComplete&&<label className="care-field">הנחיות למתאמן<textarea rows={3} maxLength={1200} value={staffNote} onChange={e=>setStaffNote(e.target.value)}/></label>}<p className="care-muted">יש לוודא זמינות גם ביומן החיצוני לפני אישור. האתר בודק חפיפה רק מול התורים שאושרו בו.</p><button className="button primary" disabled={action.busy}>אישור ועדכון המועד</button></form>}{((['scheduled','completed','no_show'].includes(a.state)&&['unpaid','reported'].includes(a.paymentState))||a.paymentState==='refund_pending')&&<form onSubmit={e=>{e.preventDefault();void update(a.paymentState==='refund_pending'?'markRefunded':'verifyPayment',{reference,verified:confirmed});}}><p className="care-muted">אסמכתא שדווחה: {a.paymentReference||'טרם דווחה'}</p><label className="care-field">אסמכתא שנבדקה אצל ספק הסליקה<input required minLength={3} maxLength={200} value={reference} onChange={e=>{setReference(e.target.value);setConfirmed(false);}}/></label><label className="care-check"><Checkbox className="dc-checkbox" checked={confirmed} onCheckedChange={v=>setConfirmed(v===true)}/><span>בדקתי אצל ספק הסליקה שה{a.paymentState==='refund_pending'?'החזר בוצע':'תשלום התקבל'} ושפרטי העסקה תואמים למתאמן ולסכום.</span></label><button className="button secondary" disabled={!confirmed||action.busy}>{a.paymentState==='refund_pending'?'אישור החזר שבוצע':'אימות תשלום'}</button></form>}{showOutcomeActions&&<button className="button secondary" disabled={action.busy} onClick={()=>update('followup',{staffNote})}>סימון נדרש מעקב</button>}</details>}{['requested','scheduled',...(manage?['cancel_requested']:[])].includes(a.state)&&<button className="text-button danger-text" onClick={()=>setCancel(true)}>{manage?'ביטול הבקשה / המפגש':'בקשת ביטול'}</button>}{(!manage||canComplete)&&<AppointmentFeedback appointment={a} manage={manage} reload={reload} saveFeedback={(action,content)=>save(action,{content})}/>}{a.provider==='tamir'&&!manage&&<ConsultationJourney appointment={a}/>}{a.provider==='tamir'&&['scheduled','completed','followup'].includes(a.state)&&!manage&&<ConsultationPreparationPanel appointmentId={a.id} clientId={a.clientId} initialOpen={a.state==='scheduled'}/>}{a.provider==='tamir'&&['scheduled','completed','followup'].includes(a.state)&&(!manage||canComplete)&&<ConsultationSummaryPanel appointmentId={a.id} clientId={a.clientId} clinicianWorkspace={manage&&canComplete}/>}<CareFeedback {...action}/><CareConfirm open={cancel} onClose={()=>setCancel(false)} title={manage?'לבטל את המפגש?':'לשלוח בקשת ביטול?'} description={manage?'הביטול יוצג למתאמן. אם התקבל תשלום, יש לבצע את ההחזר אצל ספק הסליקה ולעדכן כאן את האסמכתא. בדקו את מצב סנכרון הביטול ליומן של תמיר לאחר השמירה.':'הבקשה תועבר לצוות. המפגש יתבטל רק לאחר אישור הצוות, בהתאם לתנאי ההזמנה.'} busy={action.busy} label={manage?'אישור ביטול':'שליחת בקשת ביטול'} onConfirm={()=>{void update(manage?'cancel':'requestCancel',manage?{staffNote}:{});}}/></article>}</Localize>;}
type AppointmentPage={ownerId?:string;viewerId?:string;appointments:Appointment[];canComplete?:boolean;canConfigureCalendar?:boolean;nextOffset?:number|null;pendingCount?:number};
function ConsultationHistory({viewerId,onDenied,onChanged}:{viewerId:string;onDenied:()=>void;onChanged:()=>void}){
 const {language}=useLanguage();
 const [query,setQuery]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[status,setStatus]=useState('all'),[offset,setOffset]=useState(0);
 const params=new URLSearchParams({manage:'1',view:'history',from,to,status,offset:String(offset)});
 const resource=useCareResource<AppointmentPage>('/api/appointments?'+params,query);
 const changed=!!resource.data&&resource.data.viewerId!==viewerId;
 useEffect(()=>{
  if(changed)onChanged();
  else if(resource.status===401||resource.status===403)onDenied();
 },[resource.status,changed,onChanged,onDenied]);
 if(changed)return null;
 function filter(set:(v:string)=>void,value:string){set(value);setOffset(0);}
 return <Localize><section className="care-stack" aria-label="היסטוריית ייעוצים"><h3>היסטוריית ייעוצים</h3><div className="panel care-grid two">
  <label className="care-field">חיפוש לפי שם מטופל<input type="search" value={query} maxLength={100} onChange={e=>filter(setQuery,e.target.value)}/></label>
  <CareSelect label="סטטוס הייעוץ" value={status} onChange={value=>filter(setStatus,value)} options={[{value:'all',label:translateText('כל הסטטוסים',language)},...['completed','cancelled','no_show'].map(value=>({value,label:translateText(appointmentStates[value],language)}))]}/>
  <label className="care-field">מתאריך<input type="date" value={from} onChange={e=>filter(setFrom,e.target.value)}/></label>
  <label className="care-field">עד תאריך<input type="date" value={to} min={from} onChange={e=>filter(setTo,e.target.value)}/></label>
 </div>{resource.error&&<CareFeedback error={resource.error}/>}{resource.loading&&<p role="status">טוענים היסטוריית ייעוצים…</p>}
 {resource.data?.appointments.map(a=><details className="panel" key={a.id+'-'+a.version}><summary><span data-no-translate>{a.clientName} · </span>{a.startsAt?appointmentDate(a.startsAt,language):'ללא מועד'} · {a.title} · {appointmentStates[a.state]}
  {unverifiedCalendarCancellation(a,a.calendarStatus)&&<strong data-calendar-cancellation="unverified" data-no-translate> · {language==='en'?'Cancellation unverified in Google Calendar':'הביטול ב־Google Calendar טרם אומת'}</strong>}
 </summary><AppointmentCard appointment={a} viewerId={viewerId} manage canComplete={resource.data?.canComplete??false} reload={resource.reload} onDenied={onDenied}/></details>)}
 {resource.data&&!resource.data.appointments.length&&<p className="panel care-empty">לא נמצאו ייעוצים בסינון הזה.</p>}
 <div className="care-actions">{offset>0&&<button className="button secondary" disabled={resource.loading} onClick={()=>setOffset(Math.max(0,offset-100))}>העמוד הקודם</button>}{resource.data?.nextOffset!=null&&<button className="button secondary" disabled={resource.loading} onClick={()=>setOffset(resource.data!.nextOffset!)}>העמוד הבא</button>}</div>
 </section></Localize>;
}
type WorkspaceProps={manage?:boolean;initialServiceId?:string};
export function AppointmentsWorkspace(props:WorkspaceProps){
 // Discard active and history snapshots together before attempting a fresh read.
 const [epoch,setEpoch]=useState(0);
 return <AppointmentList key={String(!!props.manage)+'-'+epoch} {...props} onDenied={()=>setEpoch(value=>value+1)}/>;
}
function AppointmentList({manage=false,initialServiceId='',onDenied}:WorkspaceProps&{onDenied:()=>void}){
 const {language}=useLanguage();
 const [checkCancellation,setCheckCancellation]=useState(false);
 const [view,setView]=useState('active'),[offset,setOffset]=useState(0);
 const [requestOpen,setRequestOpen]=useState(!!initialServiceId),[query,setQuery]=useState(''),[provider,setProvider]=useState('all');
 const activeParams=new URLSearchParams({manage:'1',view:'active',offset:String(offset),provider});
 const resource=useCareResource<AppointmentPage>('/api/appointments'+(manage?'?'+activeParams:offset?'?offset='+offset:''),manage?query:'');
 useEffect(()=>{if(initialServiceId)setRequestOpen(true);},[initialServiceId]);
 // Retain the verified identity across temporary empty states while paging.
 // Never rebind an unfinished form to a new account during a refresh.
 const [draftOwner,setDraftOwner]=useState<string>();
 const [expired,setExpired]=useState(false);
 const owner=manage?resource.data?.viewerId:resource.data?.ownerId;
 if(resource.data&&!draftOwner&&owner)setDraftOwner(owner);
 if(expired||(resource.data&&(!owner||(draftOwner&&draftOwner!==owner)))){
  return <section className="panel care-stack" data-appointment-account-changed>
   <p role="alert">{language==='en'?'Appointment access changed or your session expired. Reload and verify your account before continuing.':'הגישה לתורים השתנתה או שהחיבור פג. טענו מחדש ובדקו באיזה חשבון אתם לפני שתמשיכו.'}</p>
   <button className="button secondary" onClick={()=>window.location.reload()}>{language==='en'?'Reload':'טעינה מחדש'}</button>
  </section>;
 }
 const groups=appointmentGroups(resource.data?.appointments??[],query,provider);
 const history:Appointment[]=[],active:Appointment[]=[];
 if(!manage)for(const visit of resource.data?.appointments??[]){
  const closed=['completed','cancelled','no_show'].includes(visit.state);
  if(closed&&(!visit.feedbackRequestedAt||visit.feedbackRespondedAt))history.push(visit);
  else active.push(visit);
 }
 const renderCards=(rows:Appointment[])=>rows.map(a=><AppointmentCard key={a.id+'-'+a.version} appointment={a} viewerId={owner!} manage={manage} canComplete={resource.data?.canComplete??false} reload={resource.reload} onUnverifiedCancellation={()=>setCheckCancellation(true)} onDenied={manage?onDenied:()=>setExpired(true)}/>);
 return <Localize><section className="care-stack">{manage&&resource.data&&resource.data.canConfigureCalendar!==false&&<details className="panel"><summary>חיבור וסנכרון Google Calendar</summary><GoogleCalendarSettings/></details>}
 <div className="care-row"><h2><CalendarDays size={22}/>{manage?'ניהול בקשות ותורים':'התורים שלי'}</h2><button className="text-button" onClick={resource.reload} disabled={resource.loading}>רענון</button></div>
 {manage&&<><p className="care-pill" role="status">בקשות חדשות הממתינות לאישור: {resource.data?.pendingCount??(resource.data?groups.pending.length:'…')}</p><div className="care-actions" aria-label="תצוגת ייעוצים"><button className={'button '+(view==='active'?'primary':'secondary')} aria-pressed={view==='active'} onClick={()=>setView('active')}>ייעוצים פעילים</button><button className={'button '+(view==='history'?'primary':'secondary')} aria-pressed={view==='history'} onClick={()=>{setCheckCancellation(false);setView('history');}}>היסטוריית ייעוצים</button></div></>}
 {manage&&view==='active'&&checkCancellation&&resource.status!==401&&resource.status!==403&&<p role="alert" data-calendar-cancellation="review" data-no-translate>
  {language==='en'?'The appointment was cancelled here. Google Calendar cancellation is unverified. Open consultation history to check and retry.':'התור בוטל באפליקציה. הביטול ב־Google Calendar טרם אומת. פתחו את היסטוריית הייעוצים לבדיקה ולניסיון חוזר.'}
 </p>}
 {/* Keep an unfinished request mounted across page reads, hidden until the response is verified. */}
 {!manage&&draftOwner&&(resource.data||resource.loading)&&<details hidden={!resource.data} className="panel appointment-request-toggle" open={requestOpen} onToggle={e=>setRequestOpen(e.currentTarget.open)}><summary>בקשה לתור חדש</summary><AppointmentRequest ownerId={draftOwner} onAccountChange={()=>setExpired(true)} reload={()=>offset?setOffset(0):resource.reload()} initialServiceId={initialServiceId}/></details>}
 {manage&&view==='active'&&resource.status!==401&&resource.status!==403&&<div className="panel appointment-list-tools"><label className="care-field">חיפוש לפי מתאמן או שירות<input type="search" value={query} maxLength={100} onChange={e=>{setQuery(e.target.value);setOffset(0);}}/></label><CareSelect label="נותן השירות" value={provider} onChange={value=>{setProvider(value);setOffset(0);}} options={[{value:'all',label:language==='en'?'All':'כולם'},...Object.entries(providerNames).map(([value,label])=>({value,label:translateText(label,language)}))]}/></div>}
 {manage&&resource.data&&view==='history'?<ConsultationHistory viewerId={owner!} onDenied={onDenied} onChanged={()=>setExpired(true)}/>:!resource.data?<CareGate {...resource} section={manage?'team':'appointments'}/>:<>
 {resource.error&&<CareFeedback error={resource.error}/>}
 {manage?<>
 {([['pending','ממתינים לאישור'],['upcoming','ייעוצים קרובים'],['attention','דורשים טיפול']] as const).map(([group,label])=><section className="care-stack" key={group} aria-label={label}><h3>{label} ({groups[group].length})</h3>{renderCards(groups[group])}{!groups[group].length&&<p className="panel care-empty">אין ייעוצים בקטגוריה זו.</p>}</section>)}
 <div className="care-actions">{offset>0&&<button className="button secondary" onClick={()=>setOffset(Math.max(0,offset-100))}>העמוד הקודם</button>}{resource.data.nextOffset!=null&&<button className="button secondary" onClick={()=>setOffset(resource.data!.nextOffset!)}>העמוד הבא</button>}</div>
 </>:<>
 {(offset>0||resource.data.nextOffset!=null)&&<div className="care-actions">
  {offset>0&&<button className="button secondary" disabled={resource.loading} onClick={()=>setOffset(Math.max(0,offset-traineeAppointmentPageSize))}>העמוד הקודם</button>}
  {resource.data.nextOffset!=null&&<button className="button secondary" disabled={resource.loading} onClick={()=>setOffset(resource.data!.nextOffset!)}>העמוד הבא</button>}
 </div>}
 {renderCards(active)}
 {history.length>0&&<details className="panel browse-advanced" open={offset>0}><summary>תורים קודמים וביטולים</summary><div className="care-stack">{renderCards(history)}</div></details>}
 {offset===0&&!resource.data.appointments.length&&<p className="panel care-empty">התורים שלך יופיעו כאן לאחר שליחת בקשה.</p>}</>}
 </>}</section></Localize>;
}
