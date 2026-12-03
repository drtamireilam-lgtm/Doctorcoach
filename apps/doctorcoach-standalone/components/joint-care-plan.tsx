'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {careRequest,useCareAction,useCareResource} from '../hooks/use-care';
import {CareGate,CareFeedback} from './care-ui';
import {careKinds,careRoles,careProgress,type JointKind,type JointRole,type JointProgress,type JointItem,type JointPlan,type JointConsent} from '../lib/joint-care-plan';
import {requestId} from '../lib/request-id';
type Change={item:JointItem;action:'share'|'decline'|'revoke'|'progress'|'cancel';progress?:JointProgress};
export function JointCarePlan({clientId}:{clientId?:string}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he;
 const url='/api/joint-care-plan'+(clientId?'?client='+encodeURIComponent(clientId):''),resource=useCareResource<JointPlan>(url),action=useCareAction();
 const [kind,setKind]=useState<JointKind>('goal'),[assignee,setAssignee]=useState<JointRole>('patient'),[title,setTitle]=useState(''),[detail,setDetail]=useState(''),[dueDay,setDueDay]=useState(''),[confirmed,setConfirmed]=useState(false);
 const [selected,setSelected]=useState<Change|null>(null),[ack,setAck]=useState(false);
 const roles:Record<JointRole,string>={patient:t('המטופל/ת','Patient'),physician:t('ד״ר תמיר עילם','Dr. Tamir Eilam'),dietitian:t('ליאור זליקסון','Lior Zelikson')};
 const kinds:Record<JointKind,string>={goal:t('יעד אישי','Personal goal'),task:t('משימת מעקב','Follow-up task')};
 const statuses:Record<JointProgress,string>={'not-started':t('טרם התחיל','Not started'),'in-progress':t('בתהליך','In progress'),'needs-review':t('מבקש/ת בדיקה','Review requested'),done:t('הושלם','Completed')};
 const consents:Record<JointConsent,string>={pending:t('ממתין להסכמה','Awaiting consent'),shared:t('משותף','Shared'),declined:t('לא אושר','Declined'),revoked:t('השיתוף בוטל','Sharing withdrawn'),cancelled:t('הוסר מהתוכנית','Removed from plan')};
 const data=resource.data,shared=data?.items.filter(i=>i.consent==='shared')??[],goals=shared.filter(i=>i.kind==='goal'),tasks=shared.filter(i=>i.kind==='task');
 const choose=(change:Change)=>{setSelected(change);setAck(false);};
 async function create(){
  const result=await action.run(()=>careRequest<JointPlan>(url,{id:requestId(),action:'create',kind,assignee,title,detail,dueDay,confirmed}),t('נשלח לעיון המטופל.','Sent for patient review.'));
  if(result){resource.setData(result);setTitle('');setDetail('');setDueDay('');setConfirmed(false);}
 }
 async function update(){
  if(!selected||!ack)return;
  const {item,action:next,progress}=selected;
  const result=await action.run(()=>careRequest<JointPlan>(url,{id:item.id,version:item.version,action:next,progress,confirmed:true}),t('השינוי נשמר.','Change saved.'));
  if(result){resource.setData(result);setSelected(null);setAck(false);}
 }
 return <section className="panel care-stack" data-joint-care-plan dir={en?'ltr':'rtl'} aria-labelledby="joint-care-title">
  <div className="care-row"><div><span className="eyebrow">{t('ד״ר תמיר עילם וליאור זליקסון','Dr. Tamir Eilam and Lior Zelikson')}</span><h2 id="joint-care-title" tabIndex={-1}>{t('תוכנית טיפול משותפת','Joint care plan')}</h2></div><button type="button" className="button secondary" onClick={()=>void resource.reload()} disabled={resource.loading}>{t('רענון','Refresh')}</button></div>
  <p className="care-muted">{t('יעדים ומשימות שנקבעו על ידי אנשי המקצוע. רק לאחר אישור המטופל הפריט וסטטוס ההתקדמות שלו יהיו משותפים לשניהם. אין המלצה או תוכנית טיפול אוטומטית.','Goals and tasks are authored by professionals. An item and its progress status are shared with both only after patient approval. No automatic clinical recommendations or plans.')}</p>
  {!data||resource.error?<CareGate {...resource} section="nutrition"/>:data.viewer==='setup-pending'?<p className="note">{t('חשבון הדיאטן טרם הוגדר.','The dietitian account is not configured yet.')}</p>:<>
   {data.viewer!=='patient'&&!data.canCreate&&<p className="note">{t('נדרש שיוך והרשאה תקפים לשני אנשי המקצוע, הסכמה ואימות הדיאטן.','Both professionals need active care access, patient consent and verified dietitian credentials.')}</p>}
   <div className="care-row" aria-label={t('סיכום פריטים משותפים','Shared item summary')}><p><strong>{goals.filter(i=>i.progress==='done').length}/{goals.length}</strong> {t('יעדים הושלמו','goals completed')}</p><p><strong>{tasks.filter(i=>i.progress==='done').length}/{tasks.length}</strong> {t('משימות הושלמו','tasks completed')}</p><p><strong>{shared.filter(i=>i.progress==='needs-review').length}</strong> {t('בקשות לבדיקה','review requests')}</p></div>
   {data.canCreate&&<form className="care-form" onSubmit={e=>{e.preventDefault();void create();}}>
    <h3>{t('הוספת יעד או משימה','Add a goal or task')}</h3>
    <label className="care-field">{t('סוג','Type')}<select value={kind} onChange={e=>setKind(e.target.value as JointKind)}>{careKinds.map(k=><option key={k} value={k}>{kinds[k]}</option>)}</select></label>
    <label className="care-field">{t('אחראי לביצוע','Assigned to')}<select value={assignee} onChange={e=>setAssignee(e.target.value as JointRole)}>{careRoles.map(r=><option key={r} value={r}>{roles[r]}</option>)}</select></label>
    <label className="care-field">{t('כותרת','Title')}<input required minLength={2} maxLength={180} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label className="care-field">{t('פירוט מוסכם לבדיקה ומעקב','Details for review and follow-up')}<textarea required rows={4} minLength={2} maxLength={2000} value={detail} onChange={e=>setDetail(e.target.value)}/></label>
    <label className="care-field">{t('תאריך יעד (רשות)','Due date (optional)')}<input type="date" min="1900-01-01" max="2200-01-01" value={dueDay} onChange={e=>setDueDay(e.target.value)}/></label>
    <label className="care-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/><span>{t('בדקתי את תוכן הפריט לפני שליחה לעיון המטופל.','I reviewed the item before sending it for patient review.')}</span></label>
    <button type="submit" className="button primary" disabled={!confirmed||action.busy}>{t('שליחה לעיון המטופל','Send for patient review')}</button>
   </form>}
   {!data.items.length&&<p>{t('אין יעדים או משימות מוצגים כרגע.','No goals or tasks are currently displayed.')}</p>}
   {data.items.map(i=><article className="panel care-stack" key={i.id}>
    <p><strong>{i.title}</strong> · {kinds[i.kind]}</p>
    <p>{t('אחראי:','Assigned:')} {roles[i.assignee]} · {t('נוצר על ידי:','Authored by:')} {roles[i.author]}</p>
    <p>{consents[i.consent]} · {statuses[i.progress]}{i.dueDay?' · '+t('יעד: ','Due: ')+i.dueDay:''}</p>
    <p className="care-preserve" dir="auto">{i.detail}</p>
    {i.progressAt&&<p className="care-muted">{t('עדכון התקדמות אחרון:','Last progress update:')} {i.progressAt.slice(0,10)}</p>}
    <div className="care-actions">
     {data.viewer==='patient'&&i.consent==='pending'&&<><button className="button primary" onClick={()=>choose({item:i,action:'share'})}>{t('אישור שיתוף','Approve sharing')}</button><button className="button secondary" onClick={()=>choose({item:i,action:'decline'})}>{t('לא לשתף','Do not share')}</button></>}
     {data.viewer==='patient'&&i.consent==='shared'&&<button className="button secondary" onClick={()=>choose({item:i,action:'revoke'})}>{t('ביטול שיתוף','Withdraw sharing')}</button>}
     {data.viewer===i.author&&['pending','shared'].includes(i.consent)&&<button className="button secondary" onClick={()=>choose({item:i,action:'cancel'})}>{t('הסרה מהתוכנית','Remove from plan')}</button>}
     {i.consent==='shared'&&i.assignee===data.viewer&&careProgress.filter(p=>p!==i.progress).map(p=><button key={p} className="button secondary" onClick={()=>choose({item:i,action:'progress',progress:p})}>{statuses[p]}</button>)}
    </div>
   </article>)}
   {selected&&<div className="panel care-form" role="group" aria-label={t('אישור פעולה בתוכנית','Confirm plan action')}>
    <strong>{selected.action==='share'?t('אישור שיתוף הפריט והתקדמותו עם תמיר וליאור','Approve sharing this item and its progress with Tamir and Lior'):t('אישור שינוי הפריט','Confirm item change')}</strong>
    <p><strong>{selected.item.title}</strong> · {roles[selected.item.assignee]} {selected.progress?' · '+statuses[selected.progress]:''}</p><p className="care-preserve" dir="auto">{selected.item.detail}</p>{selected.item.dueDay&&<p>{t('תאריך יעד:','Due date:')} {selected.item.dueDay}</p>}
    <label className="care-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{t('אני מאשר/ת את הפעולה','I confirm this action')}</span></label>
    <div className="care-actions"><button className="button primary" disabled={!ack||action.busy} onClick={()=>void update()}>{t('אישור','Confirm')}</button><button className="button secondary" disabled={action.busy} onClick={()=>setSelected(null)}>{t('חזרה','Cancel')}</button></div>
   </div>}
  </>}
  <CareFeedback {...action}/>
 </section>;
}
