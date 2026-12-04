'use client';
import {JointCareReviews} from './joint-care-reviews';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest} from '../hooks/use-care';
import {CareGate,CareFeedback} from './care-ui';
import {appointmentDate} from '../lib/appointments';
import {staffClientHref} from '../lib/staff-navigation';
import type {ClinicalWorkspaceBundle,JointPeriodReport,NutritionAppointmentSummary} from '../lib/clinical-workspace';
type Update='schedule'|'complete'|'noShow';
export function ClinicalWorkspace({clientId}:{clientId?:string}){
 const en=useLanguage().language==='en',t=(he:string,eng:string)=>en?eng:he;
 const [period,setPeriod]=useState<{from:string;to:string}|null>(null),[draftFrom,setDraftFrom]=useState(''),[draftTo,setDraftTo]=useState('');
 const params=new URLSearchParams();if(clientId)params.set('client',clientId);if(period){params.set('from',period.from);params.set('to',period.to);}
 const url='/api/clinical-workspace?'+params,resource=useCareResource<ClinicalWorkspaceBundle>(url),action=useCareAction(),b=resource.data;
 const [selected,setSelected]=useState<{appointment:NutritionAppointmentSummary;action:Update}|null>(null),[localTime,setLocalTime]=useState(''),[ack,setAck]=useState(false);
 const reportLabels:Record<Exclude<keyof JointPeriodReport,'nextDueDay'>,string>={openGoals:t('יעדים פתוחים כעת','Currently open goals'),openTasks:t('משימות פתוחות כעת','Currently open tasks'),reviewRequests:t('בקשות לבדיקה כעת','Current review requests'),activePathways:t('מסלולים משותפים כעת','Currently shared pathways'),completedItems:t('פריטים שהושלמו בתקופה','Items completed in period'),completedReferrals:t('הפניות שהושלמו בתקופה','Referrals completed in period'),sharedCheckins:t('דיווחים משותפים שנוצרו בתקופה','Shared check-ins created in period'),updatedItems:t('פריטים שעודכנו בתקופה','Items updated in period')};
 const states:Record<string,string>={requested:t('ממתין לתיאום','Awaiting scheduling'),scheduled:t('נקבע','Scheduled'),cancel_requested:t('בקשת ביטול','Cancellation requested'),cancelled:t('בוטל','Cancelled'),completed:t('בוצע','Completed'),followup:t('נדרש תיאום מעקב','Follow-up requested'),no_show:t('לא התקיים','No show')};
 const actionLabels={schedule:t('קביעת מועד מוסכם','Set agreed time'),complete:t('סימון מפגש שבוצע','Mark completed'),noShow:t('סימון אי הגעה','Mark no show')};
 const choose=(appointment:NutritionAppointmentSummary,act:Update)=>{setSelected({appointment,action:act});setLocalTime('');setAck(false);};
 const format=(v:string|null)=>v&&Number.isFinite(Date.parse(v))?appointmentDate(v,en?'en':'he'):'—';
 return <section className="panel care-stack" data-clinical-workspace dir={en?'ltr':'rtl'} aria-labelledby="clinical-workspace-title">
  <div className="care-row"><div><span className="eyebrow">{t('ד״ר תמיר עילם וליאור זליקסון','Dr. Tamir Eilam and Lior Zelikson')}</span><h2 id="clinical-workspace-title">{t('סביבת עבודה קלינית משותפת','Joint clinical workspace')}</h2></div><button type="button" className="button secondary" disabled={resource.loading||action.busy} onClick={()=>void resource.reload()}>{t('רענון','Refresh')}</button></div>
  {!b||resource.error?<CareGate {...resource} section="nutrition"/>:b.viewer==='unavailable'||!b.report?<p className="note">{t('הסביבה זמינה רק לאחר אימות הצוות, שיוך לשני אנשי המקצוע והסכמות תקפות.','This workspace requires verified staff, assignment to both professionals and current consent.')}</p>:<>
   <p className="care-muted">{t('מעקב תיעודי בלבד, לפי ההרשאות הנוכחיות. סיכומי ביקור, בדיקות ויומן נשארים בתצוגת התזונה המורשית שלהם.','Documentation only, based on current access. Visit summaries, test results and the journal remain in their existing authorized nutrition views.')}</p>
   {clientId&&<div className="care-actions"><button type="button" className="button secondary" onClick={()=>document.getElementById('staff-file-referrals')?.scrollIntoView({block:'start'})}>{t('הפניות','Referrals')}</button><button type="button" className="button secondary" onClick={()=>document.getElementById('staff-file-joint-plan')?.scrollIntoView({block:'start'})}>{t('יעדים ומשימות','Goals and tasks')}</button><button type="button" className="button secondary" onClick={()=>document.getElementById('staff-file-pathways')?.scrollIntoView({block:'start'})}>{t('מסלולי מעקב','Follow-up pathways')}</button></div>}
   <h3>{t('דוח מעקב לתקופה','Periodic follow-up report')}</h3>
   <form className="care-form" onSubmit={e=>{e.preventDefault();const from=draftFrom||b.from,to=draftTo||b.to;if(from>to||Date.parse(to)-Date.parse(from)>365*86400000){action.setError(t('יש לבחור תקופה תקינה של עד 366 ימים.','Choose a valid period of up to 366 days.'));return;}action.setError('');setSelected(null);setPeriod({from,to});}}>
    <div className="care-columns"><label className="care-field">{t('מתאריך','From')}<input type="date" required min="1900-01-01" max={b.today} value={draftFrom||b.from} onChange={e=>setDraftFrom(e.target.value)}/></label><label className="care-field">{t('עד תאריך','Through')}<input type="date" required min="1900-01-01" max={b.today} value={draftTo||b.to} onChange={e=>setDraftTo(e.target.value)}/></label></div>
    <div className="care-actions"><button type="submit" className="button secondary" disabled={resource.loading||action.busy}>{t('הצגת התקופה','Show period')}</button><button type="button" className="button secondary" disabled={action.busy} onClick={()=>{setPeriod(null);setDraftFrom('');setDraftTo('');setSelected(null);}}>{t('30 הימים האחרונים','Last 30 days')}</button></div>
   </form>
   <p>{b.from} – {b.to}</p>
   <div className="training-metrics" data-period-report>{(Object.keys(reportLabels) as (keyof typeof reportLabels)[]).map(key=><div key={key} data-report-metric={key}><span>{reportLabels[key]}</span><strong>{b.report![key]}</strong></div>)}</div>
   <p>{t('תאריך יעד פתוח ראשון','First open due date')}: {b.report.nextDueDay??'—'}</p>
   <p className="care-muted">{t('המצב הנוכחי של פריטים ששיתופם עדיין תקף בלבד. ספירות התקופה משקפות תאריכי עדכון, השלמה או דיווח; אינן משחזרות מצב עבר ואינן מדד הצלחה רפואי.','Only currently shared items are counted. Period totals use update, completion or submission dates; they do not reconstruct historical status or measure clinical success.')}</p>
   <h3>{t('תורים תזונתיים קיימים','Existing nutrition appointments')}</h3>
   <p className="care-muted">{t('מוצגים תורים פעילים ותורים שמועדיהם בתקופה; ללא פרטי תשלום, קישורי מפגש או הערות פרטיות. קביעת מועד אינה פותחת שירות חדש או שולחת הזמנה אוטומטית.','Active appointments and appointments dated within the period are shown without payment details, meeting links or private notes. Scheduling does not enable a service or send an invitation automatically.')}</p>
   {b.limited&&<p className="note">{t('מוצגים עד 100 תורים.','Up to 100 appointments are displayed.')}</p>}
   {!b.appointments.length&&<p>{t('אין תורים תזונתיים קיימים בתצוגה.','No existing nutrition appointments in this view.')}</p>}
   {b.appointments.map(a=><article className="care-note" key={a.id} data-clinical-appointment={a.id}><h4 dir="auto" data-no-translate>{a.title}</h4><p>{states[a.state]??a.state} · {a.duration} {t('דקות','minutes')}</p><p>{t('מועד בישראל','Israel time')}: {format(a.startsAt)} – {format(a.endsAt)}</p>
    {b.canManageAppointments&&<div className="care-actions">{['requested','scheduled','followup'].includes(a.state)&&<button type="button" className="button secondary" onClick={()=>choose(a,'schedule')}>{actionLabels.schedule}</button>}{a.state==='scheduled'&&a.endsAt&&new Date(a.endsAt).getTime()<=Date.now()&&<><button type="button" className="button secondary" onClick={()=>choose(a,'complete')}>{actionLabels.complete}</button><button type="button" className="button secondary" onClick={()=>choose(a,'noShow')}>{actionLabels.noShow}</button></>}</div>}
   </article>)}
   {selected&&b.canManageAppointments&&<form className="panel care-form" aria-label={t('אישור שינוי תור תזונתי','Confirm nutrition appointment change')} onSubmit={async e=>{e.preventDefault();if(!ack)return;const result=await action.run(()=>careRequest<ClinicalWorkspaceBundle>(url,{id:selected.appointment.id,version:selected.appointment.version,action:selected.action,localTime,confirmed:true}),t('המועד או הסטטוס עודכנו.','Appointment updated.'));if(result){resource.setData(result);setSelected(null);setAck(false);}else void resource.reload();}}>
    <h3>{actionLabels[selected.action]}</h3><p dir="auto">{selected.appointment.title}</p>
    {selected.action==='schedule'&&<label className="care-field">{t('תאריך ושעה מקומית בישראל','Local date and time in Israel')}<input type="datetime-local" required value={localTime} onChange={e=>setLocalTime(e.target.value)}/></label>}
    <label className="care-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{selected.action==='schedule'?t('תיאמתי את המועד עם המטופל, ואני מאשר/ת את העדכון.','I agreed this time with the patient and confirm the update.'):t('אני מאשר/ת שהסטטוס משקף את מה שהתרחש בפועל.','I confirm the status reflects what actually occurred.')}</span></label>
    <div className="care-actions"><button className="button primary" type="submit" disabled={!ack||action.busy}>{t('אישור ועדכון','Confirm and update')}</button><button className="button secondary" type="button" onClick={()=>setSelected(null)}>{t('ביטול','Cancel')}</button></div>
   </form>}
   {b.viewer==='dietitian'&&clientId&&<a className="button secondary" href={staffClientHref(clientId,'nutrition','followup')}>{t('פתיחת סיכומי ביקור ומעקב קליני','Open visit summaries and clinical follow-up')}</a>}
   {b.viewer==='dietitian'&&<p className="care-muted">{t('ביטולים, חיובים וסליקה נשארים במסלול התיאום הקיים. לאחר מפגש ניתן לתעד את סיכומו בלשונית המעקב הקליני.','Cancellations, charges and payments remain in the existing coordination workflow. Document visit summaries in the Clinical follow-up tab.')}</p>}
  </>}
  <JointCareReviews key={clientId??'self'} clientId={clientId}/>
  <CareFeedback {...action}/>
 </section>;
}
