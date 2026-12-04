'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {CareGate} from './care-ui';
import {boardFilters,type BoardFilter,type ClinicalBoard,type ClinicalBoardRow} from '../lib/clinical-board';
import {appointmentDate} from '../lib/appointments';
import {staffClientHref} from '../lib/staff-navigation';

export function ClinicalBoardWorkspace(){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const [draft,setDraft]=useState(''),[query,setQuery]=useState(''),[filter,setFilter]=useState<BoardFilter>('all');
 const params=new URLSearchParams({q:query,filter}),resource=useCareResource<ClinicalBoard>('/api/clinical-board?'+params),data=resource.data;
 const filters:Record<BoardFilter,string>={all:t('כל התיקים המשותפים','All joint files'),'my-work':t('באחריותי','My assigned work'),referrals:t('הפניות פתוחות','Open referrals'),tasks:t('יעדים ומשימות פתוחים','Open goals & tasks'),review:t('בקשות לבדיקה','Review requests'),due:t('תאריכי יעד קרובים או שעברו','Upcoming or past due'),consent:t('הפריטים שלי שממתינים להסכמה','My items awaiting consent'),appointments:t('תורים תזונתיים פעילים','Active nutrition appointments'),pathways:t('מסלולי מעקב משותפים','Shared pathways'),summaries:t('סיכומים משותפים למעקב','Joint summaries awaiting action')};
 const states={ 'setup-pending':t('חשבון ליאור טרם הוגדר. לוח התיקים המשותפים ייפתח לאחר הגדרת החשבון וההרשאות.','Lior’s account is not configured yet. The joint board opens after account and access setup.'),'verification-required':t('נדרש אימות הסמכת הדיאטן לפני הצגת תיקים משותפים.','Dietitian credentials must be verified before joint files are shown.'),'team-unavailable':t('הרשאת אחד משני אנשי המקצוע אינה פעילה. לא מוצגים תיקים משותפים.','One professional’s access is not active. No joint files are shown.')};
 const count=(key:Exclude<keyof ClinicalBoardRow,'id'|'name'|'nextDueDay'|'nextNutritionAt'>)=>data?.clients.reduce((sum,c)=>sum+(c[key]??0),0)??0;
 return <section className="panel care-stack" data-clinical-board dir={en?'ltr':'rtl'} aria-labelledby="clinical-board-title">
  <div className="care-row"><div><span className="eyebrow">{t('ד״ר תמיר עילם וליאור זליקסון','Dr. Tamir Eilam and Lior Zelikson')}</span><h2 id="clinical-board-title" tabIndex={-1}>{t('לוח בקרה קליני משותף','Joint clinical board')}</h2></div><button type="button" className="button secondary" onClick={()=>void resource.reload()} disabled={resource.loading}>{t('רענון','Refresh')}</button></div>
  {!data||resource.error?<CareGate {...resource} section="dashboard"/>:data.state!=='ready'?<p className="note">{states[data.state]}</p>:<>
   <p className="care-muted">{t('מוצגים רק תיקים המשויכים לשניכם בהסכמה תקפה. הספירות כוללות הפניות ופריטי טיפול משותפים, מסלולים ששיתופם תקף ותורים תזונתיים פעילים. זהו לוח מעקב תיעודי, לא הערכת דחיפות רפואית.','Only files assigned to both with current consent are shown. Counts refer to shared referrals and plan items, currently shared pathways and active nutrition appointments. This is a documentation queue, not medical triage.')}</p>
   <form className="care-form" onSubmit={e=>{e.preventDefault();if(draft===query)void resource.reload();else setQuery(draft);}}>
    <label className="care-field">{t('חיפוש לפי שם','Search by name')}<input type="search" maxLength={100} value={draft} onChange={e=>setDraft(e.target.value)}/></label>
    <div className="care-actions"><button className="button secondary" type="submit">{t('חיפוש','Search')}</button>{(draft||query)&&<button type="button" className="button secondary" onClick={()=>{setDraft('');setQuery('');}}>{t('ניקוי','Clear')}</button>}</div>
   </form>
   <label className="care-field">{t('סינון תיקים','Filter files')}<select value={filter} onChange={e=>setFilter(e.target.value as BoardFilter)}>{boardFilters.map(f=><option key={f} value={f}>{filters[f]}</option>)}</select></label>
   <div className="training-metrics" aria-label={t('סיכום התיקים המוצגים','Displayed file summary')}>
    <div><span>{t('תיקים מוצגים','Listed files')}</span><strong>{data.clients.length}</strong></div>
    <div><span>{t('הפניות לטיפולי','Incoming referrals')}</span><strong>{count('incomingReferrals')}</strong></div>
    <div><span>{t('פריטים באחריותי','Items assigned to me')}</span><strong>{count('myOpenItems')}</strong></div>
    <div><span>{t('בקשות לבדיקה','Review requests')}</span><strong>{count('reviewRequests')}</strong></div>
    <div><span>{t('תאריכי יעד עד 7 ימים','Due within 7 days')}</span><strong>{count('dueSoon')}</strong></div>
    <div><span>{t('תאריכי יעד שעברו','Past due dates')}</span><strong>{count('overdue')}</strong></div>
    <div><span>{t('תורים תזונתיים פעילים','Active nutrition appointments')}</span><strong>{count('activeNutritionAppointments')}</strong></div>
    <div><span>{t('סיכומים הממתינים לאישורי','Summaries awaiting my review')}</span><strong>{count('summaryReviewPending')}</strong></div>
    <div><span>{t('מסלולים משותפים','Shared pathways')}</span><strong>{count('activePathways')}</strong></div>
   </div>
   <p className="care-muted">{t('תאריכי היעד נקבעו ידנית בתוכנית הטיפול, ואינם מועדי תור או סיווג סיכון. פריטים הממתינים להסכמה מוצגים רק למחבר שלהם.','Due dates are manually assigned in the care plan, not appointment times or risk categories. Items awaiting consent are counted only for their author.')}</p>
   {data.limited&&<p className="note">{t('מוצגים עד 100 תיקים תואמים. השתמשו בחיפוש ובסינון; הסיכום מתייחס לרשימה המוצגת בלבד.','Up to 100 matching files are displayed. Use search and filters; totals apply only to this displayed list.')}</p>}
   {data.clients.map(c=><article className="panel care-stack" key={c.id}>
    <h3 dir="auto" data-no-translate>{c.name}</h3>
    <p>{t('הפניות פתוחות','Open referrals')}: {c.openReferrals} · {t('לטיפולי','Incoming')}: {c.incomingReferrals}</p>
    <p>{t('יעדים פתוחים','Open goals')}: {c.openGoals} · {t('משימות פתוחות','Open tasks')}: {c.openTasks} · {t('באחריותי','Assigned to me')}: {c.myOpenItems}</p>
    <p>{t('בקשות לבדיקה','Review requests')}: {c.reviewRequests} · {t('הפריטים שלי שממתינים לאישור המטופל','My items awaiting patient approval')}: {c.awaitingPatientApproval}</p>
    <p>{t('תאריך יעד פתוח ראשון','First open due date')}: {c.nextDueDay??'—'} · {t('עד 7 ימים','Within 7 days')}: {c.dueSoon} · {t('עברו','Past due')}: {c.overdue}</p>
    <p>{t('תורים תזונתיים פעילים','Active nutrition appointments')}: {c.activeNutritionAppointments} · {t('תור עתידי קרוב','Next appointment')}: {c.nextNutritionAt?appointmentDate(c.nextNutritionAt,en?'en':'he'):'—'} · {t('מסלולים משותפים','Shared pathways')}: {c.activePathways}</p>
    <p>{t('סיכומים הממתינים לאישורי','Summaries awaiting my review')}: {c.summaryReviewPending??0} · {t('ממתינים להסכמת המטופל','Awaiting patient consent')}: {c.summaryConsentPending??0}</p>
    <div className="care-actions"><a className="button primary" href={staffClientHref(c.id,'nutrition','joint-workspace')}>{t('סביבת העבודה','Open clinical workspace')}</a><a className="button secondary" href={staffClientHref(c.id,'nutrition','joint-reviews')}>{t('פתיחת סיכומים משותפים','Open joint summaries')}</a><a className="button secondary" href={staffClientHref(c.id,'nutrition','joint-plan')}>{t('תוכנית הטיפול','Open care plan')}</a><a className="button secondary" href={staffClientHref(c.id,'nutrition','referrals')}>{t('פתיחת הפניות','Open referrals')}</a></div>
   </article>)}
   {!data.clients.length&&<p role="status">{t('אין תיקים משותפים התואמים לחיפוש ולסינון.','No joint files match this search and filter.')}</p>}
  </>}
 </section>;
}
