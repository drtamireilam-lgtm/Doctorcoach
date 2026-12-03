'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {useCareResource} from '../hooks/use-care';
import {CareGate} from './care-ui';
import {filterNutritionWorklist,type NutritionWorklist,type NutritionWorklistFilter} from '../lib/nutrition-worklist';
import {staffClientHref} from '../lib/staff-navigation';
export function DietitianWorklist(){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,resource=useCareResource<NutritionWorklist>('/api/nutrition-worklist');
 const [query,setQuery]=useState(''),[filter,setFilter]=useState<NutritionWorklistFilter>('all'),data=resource.data;
 return <section className="panel care-stack" data-dietitian-worklist dir={en?'ltr':'rtl'} aria-labelledby="dietitian-worklist-title">
  <div className="care-row"><div><span className="eyebrow">{t('סביבת הדיאטן הקליני','Clinical dietitian workspace')}</span><h2 id="dietitian-worklist-title" tabIndex={-1}>{t('תיקי תזונה ומעקב','Nutrition worklist')}</h2></div><button type="button" className="button secondary" disabled={resource.loading} onClick={()=>void resource.reload()}>{t('רענון','Refresh')}</button></div>
  {!data||resource.error?<CareGate {...resource} section="dashboard"/>:data.state==='verification-required'?<p className="note">{t('החשבון טרם השלים אימות הסמכה. לא מוצגים תיקי מטופלים.','Professional credential verification is pending. No patient files are displayed.')}</p>:<>
   <p className="care-muted">{t('רק מטופלים משויכים עם הסכמת שיתוף תקפה. סדר הרשימה משקף תיעוד ומענה, לא דחיפות רפואית.','Only assigned patients with current sharing consent. Order reflects documentation and replies, not medical urgency.')}</p>
   <div className="training-metrics"><div><span>{t('תיקים ברשימה','Listed files')}</span><strong>{data.clients.length}</strong></div><div><span>{t('דיווחים למענה','Reports awaiting reply')}</span><strong>{data.clients.reduce((sum,c)=>sum+c.pendingReviews,0)}</strong></div><div><span>{t('ללא הערכה ראשונית','No assessment recorded')}</span><strong>{data.clients.filter(c=>!c.assessmentRecorded).length}</strong></div></div>
   {data.limited&&<p className="care-muted">{t('מוצגים עד 100 תיקים. הנתונים אינם ספירה כוללת.','Up to 100 files are shown; counts are not total caseload counts.')}</p>}
   <label className="care-field">{t('חיפוש לפי שם','Search by name')}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
   <label className="care-field">{t('סינון תיקים','Filter files')}<select value={filter} onChange={e=>setFilter(e.target.value as NutritionWorklistFilter)}><option value="all">{t('כל התיקים','All files')}</option><option value="awaiting-review">{t('ממתינים למענה','Awaiting reply')}</option><option value="assessment-missing">{t('ללא הערכה','No assessment')}</option>{data.clients.some(c=>c.communicationPending!==undefined)&&<option value="communication">{t('תקשורת תזונתית למענה ולעיון','Nutrition communication awaiting reply or review')}</option>}<option value="plan-missing">{t('ללא תוכנית מתועדת','No recorded plan')}</option></select></label>
   <div className="care-stack">{filterNutritionWorklist(data.clients,query,filter).map(c=><article className="panel care-stack" key={c.id}><h3 dir="auto">{c.name}</h3><p>{t('הערכה','Assessment')}: {c.assessmentRecorded?t('קיימת','Recorded'):t('טרם תועדה','Not recorded')} · {t('תוכנית','Plan')}: {c.planRecorded?t('קיימת','Recorded'):t('טרם תועדה','Not recorded')}</p><p>{t('דיווחים ללא מענה','Pending reports')}: {c.pendingReviews} · {t('דיווח אחרון','Last report')}: {c.lastWeekly??'—'}</p>{c.communicationPending!==undefined&&<><p>{t('פניות ללא מענה','Unanswered exchanges')}: {c.communicationPending} · {t('תשובות לעיון','Replies to review')}: {c.communicationReplies??0}</p><a className="button secondary" href={staffClientHref(c.id,'nutrition','communication')}>{t('פתיחת תקשורת פרטית','Open private communication')}</a></>}<a className="button primary" href={staffClientHref(c.id,'nutrition',c.pendingReviews?'weekly':undefined)}>{t('פתיחת תיק התזונה','Open nutrition file')}</a></article>)}
   {!filterNutritionWorklist(data.clients,query,filter).length&&<p role="status">{t('אין תיקים תואמים ברשימה.','No matching files in this list.')}</p>}</div>
  </>}
 </section>
}
