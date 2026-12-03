'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest} from '../hooks/use-care';
import {CareGate,CareFeedback} from './care-ui';
import {conditions,conditionCopy,type Condition,type ConditionBundle,type ConditionPathway,type ConditionCheckin} from '../lib/condition-pathways';
import {requestId} from '../lib/request-id';
type Change={id:string;version:number;action:'share'|'decline'|'revoke'|'cancel'|'withdraw-checkin';label:string};
export function ConditionPathways({clientId}:{clientId?:string}){
 const en=useLanguage().language==='en',t=(he:string,eng:string)=>en?eng:he;
 const url='/api/condition-pathways'+(clientId?'?client='+encodeURIComponent(clientId):''),resource=useCareResource<ConditionBundle>(url),action=useCareAction(),data=resource.data;
 const [condition,setCondition]=useState<Condition>('diabetes'),[focus,setFocus]=useState(''),[dueDay,setDueDay]=useState(''),[createConfirmed,setCreateConfirmed]=useState(false);
 const [selected,setSelected]=useState<Change|null>(null),[ack,setAck]=useState(false);
 const states={pending:t('ממתין להסכמה','Awaiting consent'),shared:t('משותף','Shared'),declined:t('לא אושר','Declined'),revoked:t('השיתוף בוטל','Sharing withdrawn'),cancelled:t('הוסר מהמעקב','Removed')};
 const label=(c:Condition)=>conditionCopy[c][en?'en':'he'];
 async function send(body:unknown){const result=await action.run(()=>careRequest<ConditionBundle>(url,body),t('השינוי נשמר.','Change saved.'));if(result)resource.setData(result);return !!result;}
 const choose=(change:Change)=>{setSelected(change);setAck(false);};
 const choosePath=(p:ConditionPathway,next:Change['action'])=>choose({id:p.id,version:p.version,action:next,label:label(p.condition)+': '+p.focus});
 const chooseCheckin=(c:ConditionCheckin)=>choose({id:c.id,version:c.version,action:'withdraw-checkin',label:c.observations});
 return <section className="panel care-stack" data-condition-pathways dir={en?'ltr':'rtl'} aria-labelledby="condition-pathways-title">
  <div className="care-row"><div><span className="eyebrow">{t('ד״ר תמיר עילם וליאור זליקסון','Dr. Tamir Eilam and Lior Zelikson')}</span><h2 id="condition-pathways-title">{t('מסלולי מעקב לפי מצב רפואי','Condition-specific follow-up')}</h2></div><button type="button" className="button secondary" disabled={resource.loading} onClick={()=>void resource.reload()}>{t('רענון','Refresh')}</button></div>
  <p className="care-muted">{t('מסלול תיעוד נשבחר רק על ידי איש מקצוע בהתאם לנושא שסוכם. אינו אבחון, תפריט, המלצה טיפולית או ניהול מצב חירום.','A documentation pathway is selected by a professional based on an agreed topic. It is not a diagnosis, diet, treatment recommendation or emergency monitoring.')}</p>
  {!data||resource.error?<CareGate {...resource} section="nutrition"/>:data.viewer==='setup-pending'?<p className="note">{t('חשבון הדיאטן טרם הוגדר.','The dietitian account is not configured.')}</p>:<>
   {data.viewer!=='patient'&&!data.canCreate&&<p className="note">{t('נדרשים שיוך, הסכמה ואימות פעילים לשני אנשי המקצוע.','Both professionals require active assignments, consent and credential verification.')}</p>}
   {data.canCreate&&<form className="care-form" onSubmit={async e=>{e.preventDefault();if(await send({id:requestId(),action:'create',condition,focus,dueDay,confirmed:createConfirmed})){setFocus('');setDueDay('');setCreateConfirmed(false);}}}>
    <h3>{t('הצעת מסלול לעיון המטופל','Propose a pathway for patient review')}</h3>
    <label className="care-field">{t('סוג מסלול תיעוד','Documentation pathway')}<select value={condition} onChange={e=>setCondition(e.target.value as Condition)}>{conditions.map(c=><option key={c} value={c}>{label(c)}</option>)}</select></label>
    <label className="care-field">{t('נושא מוסכם לתיעוד ומעקב','Agreed documentation topic')}<textarea required minLength={2} maxLength={1500} value={focus} onChange={e=>setFocus(e.target.value)}/></label>
    <label className="care-field">{t('תאריך מעקב (רשות)','Follow-up date (optional)')}<input type="date" value={dueDay} onChange={e=>setDueDay(e.target.value)}/></label>
    <label className="care-check"><input type="checkbox" checked={createConfirmed} onChange={e=>setCreateConfirmed(e.target.checked)}/><span>{t('בדקתי את התוכן ואת התאמת מסלול התיעוד. אין בכך אבחון או אישור טיפול.','I reviewed the content and suitability of this documentation pathway. This does not establish a diagnosis or approve treatment.')}</span></label>
    <button type="submit" className="button primary" disabled={!createConfirmed||action.busy}>{t('שליחה לעיון המטופל','Send for patient review')}</button>
   </form>}
   {!data.pathways.length&&<p>{t('אין כרגע מסלולים מתועדים.','No documented pathways yet.')}</p>}
   {data.pathways.map(p=><article className="panel care-stack" key={p.id}><h3>{label(p.condition)}</h3><p>{states[p.consent]} · {t('נוצר על ידי','Authored by')} {p.author==='physician'?t('תמיר','Tamir'):t('ליאור','Lior')}</p><p className="care-preserve" dir="auto">{p.focus}</p>{p.dueDay&&<p>{t('תאריך מעקב:','Follow-up date:')} {p.dueDay}</p>}
    <div className="care-actions">{data.viewer==='patient'&&p.consent==='pending'&&<><button className="button primary" onClick={()=>choosePath(p,'share')}>{t('אישור שיתוף','Approve sharing')}</button><button className="button secondary" onClick={()=>choosePath(p,'decline')}>{t('לא לשתף','Do not share')}</button></>}{data.viewer==='patient'&&p.consent==='shared'&&<button className="button secondary" onClick={()=>choosePath(p,'revoke')}>{t('ביטול שיתוף המסלול','Withdraw pathway sharing')}</button>}{data.viewer===p.author&&['pending','shared'].includes(p.consent)&&<button className="button secondary" onClick={()=>choosePath(p,'cancel')}>{t('הסרה מהמעקב','Remove pathway')}</button>}</div>
    {data.viewer==='patient'&&p.consent==='shared'&&<CheckinForm key={p.id+':'+p.version} pathway={p} busy={action.busy} send={send} en={en}/>}
    {p.checkins.map(c=><section className="care-stack" key={c.id}><p><strong>{t('דיווח אישי','Personal check-in')}</strong> · {c.createdAt.slice(0,10)} · {c.state==='shared'?t('משותף','Shared'):t('השיתוף בוטל','Sharing withdrawn')}</p><p className="care-preserve" dir="auto">{c.observations}</p>{c.context&&<p className="care-preserve" dir="auto">{c.context}</p>}{c.questions&&<p className="care-preserve" dir="auto">{t('שאלות לצוות:','Questions for the team:')} {c.questions}</p>}{data.viewer==='patient'&&c.state==='shared'&&<button className="button secondary" onClick={()=>chooseCheckin(c)}>{t('ביטול שיתוף הדיווח','Withdraw check-in')}</button>}</section>)}
   </article>)}
   {selected&&<div className="panel care-form" role="group" aria-label={t('אישור פעולה במסלול','Confirm pathway action')}><strong>{selected.action==='share'?t('אישור שיתוף עם תמיר וליאור בלבד','Approve sharing with Tamir and Lior only'):t('אישור שינוי שיתוף','Confirm sharing change')}</strong><p className="care-preserve" dir="auto">{selected.label}</p><label className="care-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{t('אני מאשר/ת את הפעולה','I confirm this action')}</span></label><div className="care-actions"><button className="button primary" disabled={!ack||action.busy} onClick={async()=>{if(await send({id:selected.id,version:selected.version,action:selected.action,confirmed:true})){setSelected(null);setAck(false);}}}>{t('אישור','Confirm')}</button><button className="button secondary" onClick={()=>setSelected(null)}>{t('חזרה','Cancel')}</button></div></div>}
  </>}
  <CareFeedback {...action}/>
 </section>;
}
function CheckinForm({pathway,busy,send,en}:{pathway:ConditionPathway;busy:boolean;send:(body:unknown)=>Promise<boolean>;en:boolean}){
 const t=(he:string,eng:string)=>en?eng:he,[observations,setObservations]=useState(''),[context,setContext]=useState(''),[questions,setQuestions]=useState(''),[confirmed,setConfirmed]=useState(false);
 return <form className="care-form" onSubmit={async e=>{e.preventDefault();if(await send({id:requestId(),pathwayId:pathway.id,version:pathway.version,action:'submit',observations,context,questions,confirmed})){setObservations('');setContext('');setQuestions('');setConfirmed(false);}}}>
  <h4>{t('דיווח אישי חדש','New personal check-in')}</h4><label className="care-field">{conditionCopy[pathway.condition][en?'promptEn':'promptHe']}<textarea required minLength={2} maxLength={1500} value={observations} onChange={e=>setObservations(e.target.value)}/></label>
  <label className="care-field">{t('הקשר או מידע שנמסר על ידי הצוות (רשות)','Context or information provided by your care team (optional)')}<textarea maxLength={1500} value={context} onChange={e=>setContext(e.target.value)}/></label>
  <label className="care-field">{t('שאלות למעקב הבא (רשות)','Questions for the next review (optional)')}<textarea maxLength={1500} value={questions} onChange={e=>setQuestions(e.target.value)}/></label>
  <label className="care-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/><span>{t('אני מאשר/ת לשתף את הדיווח הזה עם תמיר וליאור. ניתן לבטל את השיתוף בהמשך.','I approve sharing this check-in with Tamir and Lior. Sharing can be withdrawn later.')}</span></label><button type="submit" className="button primary" disabled={!confirmed||busy}>{t('שיתוף הדיווח עם הצוות','Share check-in with care team')}</button>
 </form>;
}
