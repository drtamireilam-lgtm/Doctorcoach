'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {CareGate,CareFeedback} from './care-ui';
import {useCareAction,useCareResource,careRequest} from '../hooks/use-care';
import {requestId} from '../lib/request-id';
import {shiftCalendarDay} from '../lib/training-calendar';
import {journalSummary,type JournalEntry,type NutritionJournalBundle} from '../lib/nutrition-journal';
export function NutritionJournal({clientId,onEditDay}:{clientId?:string;onEditDay?:(day:string)=>void}){
 const en=useLanguage().language==='en',t=(he:string,eng:string)=>en?eng:he;
 const [period,setPeriod]=useState<{from:string;to:string}|null>(null),[draftFrom,setDraftFrom]=useState(''),[draftTo,setDraftTo]=useState(''),[pendingOnly,setPendingOnly]=useState(false),[selected,setSelected]=useState<JournalEntry|null>(null);
 const q=new URLSearchParams();if(clientId)q.set('client',clientId);if(period){q.set('from',period.from);q.set('to',period.to);}
 const url='/api/nutrition-journal?'+q,resource=useCareResource<NutritionJournalBundle>(url),action=useCareAction(),b=resource.data;
 const labels:Record<string,string>={mealDescription:t('ארוחות','Meals'),mealTiming:t('זמני ארוחות','Meal timing'),appetiteContext:t('תחושת רעב ושובע','Hunger and fullness observations'),toleranceNotes:t('סבילות למזון','Food tolerance'),hydrationContext:t('שתייה','Drinks'),note:t('הערות אישיות','Personal notes')};
 const appetite:Record<string,string>={usual:t('רגיל','Usual'),reduced:t('מופחת','Reduced'),increased:t('מוגבר','Increased'),variable:t('משתנה','Variable')};
 const summary=journalSummary(b?.entries??[]),live=selected&&b?.entries.find(x=>x.id===selected.id&&x.version===selected.version&&!x.reviewed);
 return <section className="panel care-stack" data-nutrition-journal dir={en?'ltr':'rtl'} aria-labelledby="nutrition-journal-title">
  <div className="care-row"><div><span className="eyebrow">{t('מעקב תזונתי ואימונים','Nutrition and training')}</span><h2 id="nutrition-journal-title">{t('יומן תזונה חכם','Smart nutrition journal')}</h2></div><button type="button" className="button secondary" disabled={resource.loading||action.busy} onClick={()=>void resource.reload()}>{t('רענון','Refresh')}</button></div>
  {!b||resource.error?<CareGate {...resource} section="nutrition"/>:!b.available?<p className="note">{t('סקירת היומן מחייבת שיוך, אימות הדיאטן והסכמות תקפות.','Journal review requires active assignment, verified credentials and current consent.')}</p>:<>
   <p className="care-muted">{t('תיעוד אישי ומענה מקצועי בלבד. אין ספירת קלוריות מתמונות, חישוב יעדי ירידה במשקל, דירוג אכילה או פרשנות אוטומטית.','Personal documentation and human feedback only. No calorie estimates from photos, weight-loss targets, eating scores or automated interpretation.')}</p>
   {b.viewer==='patient'&&<div className="care-actions">{onEditDay&&<button type="button" className="button primary" onClick={()=>onEditDay(b.today)}>{t('תיעוד הארוחות היום','Log today’s meals')}</button>}<a className="button secondary" href="#messages?channel=nutrition">{t('תיעוד תמונת ארוחה בערוץ התזונה','Share meal photo in nutrition channel')}</a></div>}
   {b.viewer==='patient'&&<p className="care-muted">{t('תמונה נשלחת רק לאחר בחירה ואישור בערוץ התזונה הקיים, לא כחלק משמירת היומן. היא זמינה לצוות התזונה שהרשית. ניתן לצרף תאריך ותיאור של הארוחה להודעה.','A photo is sent only after selection and confirmation in the existing nutrition channel, not when saving the journal. It is available to your authorized nutrition team. Add the meal date and description to the message.')}</p>}
   <form className="care-form" onSubmit={e=>{e.preventDefault();const from=draftFrom||b.from,to=draftTo||b.to;if(from>to||to>b.today||from<shiftCalendarDay(to,-89)){action.setError(t('בחרו עד 90 ימים, עד היום.','Choose up to 90 days through today.'));return;}setSelected(null);action.setError('');setPeriod({from,to});}}>
    <div className="care-columns"><label className="care-field">{t('מתאריך','From')}<input type="date" required min="2000-01-01" max={b.today} value={draftFrom||b.from} onChange={e=>setDraftFrom(e.target.value)}/></label><label className="care-field">{t('עד תאריך','Through')}<input type="date" required min="2000-01-01" max={b.today} value={draftTo||b.to} onChange={e=>setDraftTo(e.target.value)}/></label></div>
    <div className="care-actions"><button type="submit" className="button secondary" disabled={resource.loading||action.busy}>{t('הצגת תקופה','Show period')}</button><button type="button" className="button secondary" disabled={action.busy} onClick={()=>{setPeriod(null);setDraftFrom('');setDraftTo('');setSelected(null);action.setError('');}}>{t('30 ימים אחרונים','Last 30 days')}</button></div>
   </form>
   <div className="training-metrics" data-journal-summary><div><span>{t('ימי תיעוד','Journal days')}</span><strong>{summary.days}</strong></div><div><span>{t('נבדקו בגרסה הנוכחית','Current versions reviewed')}</span><strong>{summary.reviewed}</strong></div><div><span>{t('ללא בדיקה בגרסה הנוכחית','Current versions not reviewed')}</span><strong>{summary.awaiting}</strong></div></div>
   <div className="care-stack"><h3>{t('תיאבון לפי דיווח יומי','Reported appetite')}</h3>{Object.entries(summary.appetite).map(([k,n])=><div className="care-row" key={k}><span>{appetite[k]} · {n}</span><meter min={0} max={Math.max(summary.days,1)} value={n} aria-label={appetite[k]} style={{width:'50%'}}/></div>)}
    <p className="care-muted">{t('סוג יום שדווח','Reported day type')}: {summary.trainingDays} {t('אימון','training')} · {summary.restDays} {t('מנוחה','rest')}. {t('אין הסקת קשר סיבתי או דירוג; דיווח חסר אינו אפס.','No causal inference or scoring; missing reports are not zero.')}</p>
   </div>
   {b.viewer==='patient'&&<details><summary>{t('הקשר אישי של אימון והתאוששות (רק עבורך)','Personal training and recovery context (only you)')}</summary><p className="care-muted">{t('נתונים מתועדים לפי תאריך בלבד, ללא שיתוף אוטומטי עם הדיאטן או חישובי תזונה.','Recorded data aligned by date only, without automatic sharing or nutrition calculations.')}</p>{!b.context.length?<p>{t('אין דיווחים בתקופה.','No records in this period.')}</p>:<div className="care-stack">{b.context.map(c=><article key={c.day} className="care-note"><strong>{c.day}</strong><p>{t('אימונים שהושלמו','Completed workouts')}: {c.completedWorkouts} · {t('שינה (שעות)','Sleep (hours)')}: {c.sleep??'—'} · {t('אנרגיה מדווחת','Reported energy')}: {c.energy??'—'}</p></article>)}</div>}<a className="button secondary" href="#progress">{t('פתיחת ההתקדמות באימונים','Open training progress')}</a></details>}
   {b.canReview&&<label className="care-check"><input type="checkbox" checked={pendingOnly} onChange={e=>{setPendingOnly(e.target.checked);setSelected(null);}}/><span>{t('רק רשומות שטרם נבדקו','Only entries awaiting review')}</span></label>}
   {!b.entries.filter(x=>!pendingOnly||!x.reviewed).length&&<p>{t('אין רשומות יומן בתצוגה זו.','No journal entries in this view.')}</p>}
   {b.entries.filter(x=>!pendingOnly||!x.reviewed).map(x=><article className="care-note care-stack" key={x.id} data-journal-entry={x.id}><div className="care-row"><strong>{x.day}</strong><span>{x.reviewed?t('נבדק','Reviewed'):t('ללא בדיקה','Not reviewed')}</span></div>
    {x.appetiteDaily&&<p>{t('תיאבון','Appetite')}: {appetite[x.appetiteDaily]}</p>}
    {Object.keys(labels).map(k=>{const value=x[k as keyof JournalEntry];return typeof value==='string'&&value?<div key={k}><strong>{labels[k]}</strong><p dir="auto" data-no-translate className="care-preserve">{value}</p></div>:null;})}
    {onEditDay&&<button type="button" className="button secondary" onClick={()=>onEditDay(x.day)}>{t('עריכת הרשומה שלי','Edit my entry')}</button>}
    {b.canReview&&!x.reviewed&&<button type="button" className="button secondary" disabled={action.busy} onClick={()=>setSelected(x)}>{t('הוספת משוב מקצועי','Add professional feedback')}</button>}
    {live?.id===x.id&&b.canReview&&<ReviewForm key={x.id+':'+x.version} en={en} busy={action.busy} onCancel={()=>setSelected(null)} onSave={async note=>{const result=await action.run(()=>careRequest<NutritionJournalBundle>(url,{id:requestId(),recordId:x.id,recordVersion:x.version,note,confirmed:true}),t('המשוב נשמר.','Feedback saved.'));if(result){resource.setData(result);setSelected(null);}else void resource.reload();}}/>}
   </article>)}
   <h3>{t('היסטוריית משוב מקצועי','Professional feedback history')}</h3>
   {b.reviewHistoryLimited&&<p className="care-muted">{t('מוצגים עד 200 מענים בתקופה. בחרו תקופה קצרה יותר.','Up to 200 reviews displayed. Choose a shorter period.')}</p>}
   {!b.reviews.length&&<p>{t('טרם תועד משוב בתקופה.','No feedback recorded in this period.')}</p>}
   {b.reviews.map(x=><article className="care-note" key={x.id}><strong>{x.day} · {t('גרסת יומן','Journal version')} {x.recordVersion}</strong><p>{b.entries.some(e=>e.id===x.recordId&&e.version===x.recordVersion)?t('תואם לרשומה הנוכחית','Matches current entry'):t('משוב לגרסה קודמת או רשומה שאינה בתצוגה','Feedback for an older or unavailable entry')}</p><p dir="auto" data-no-translate className="care-preserve">{x.note}</p></article>)}
  </>}
  <CareFeedback {...action}/>
 </section>;
}
function ReviewForm({en,busy,onCancel,onSave}:{en:boolean;busy:boolean;onCancel:()=>void;onSave:(note:string)=>Promise<void>}){
 const [note,setNote]=useState(''),[ack,setAck]=useState(false);
 return <form className="care-form" aria-label={en?'Professional journal review':'משוב מקצועי ליומן'} onSubmit={async e=>{e.preventDefault();if(ack)await onSave(note);}}>
  <label className="care-field">{en?'Human-authored feedback or clarification':'משוב או הבהרה מקצועית'}<textarea required minLength={2} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)}/></label>
  <p className="care-muted">{en?'This adds feedback to the selected revision. It never changes the patient’s original entry.':'המשוב מצורף לגרסה שנבחרה ואינו משנה את הדיווח המקורי של המטופל.'}</p>
  <label className="care-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{en?'I reviewed this entry and confirm sharing my feedback with this patient.':'עיינתי ברשומה ואני מאשר/ת שיתוף המשוב עם המטופל הזה.'}</span></label>
  <div className="care-actions"><button type="submit" className="button primary" disabled={!ack||busy}>{en?'Confirm feedback':'אישור משוב'}</button><button type="button" className="button secondary" onClick={onCancel} disabled={busy}>{en?'Cancel':'ביטול'}</button></div>
 </form>;
}
