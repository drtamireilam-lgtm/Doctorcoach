'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest} from '../hooks/use-care';
import {CareGate,CareFeedback} from './care-ui';
import {knowledgeTopics,knowledgeTopicCopy,type KnowledgeTopic,type KnowledgeBundle,type KnowledgeDraft,type KnowledgeMaterial} from '../lib/nutrition-knowledge';
import {requestId} from '../lib/request-id';
type Act='approve'|'return'|'publish'|'withdraw'|'revise';
const url='/api/nutrition-knowledge';
const isDraft=(m:KnowledgeMaterial|KnowledgeDraft):m is KnowledgeDraft=>'state' in m;
export function NutritionKnowledge(){
 const en=useLanguage().language==='en',t=(he:string,eng:string)=>en?eng:he,resource=useCareResource<KnowledgeBundle>(url),action=useCareAction(),data=resource.data;
 const [query,setQuery]=useState(''),[topic,setTopic]=useState('all'),[edit,setEdit]=useState<KnowledgeDraft|null>(null),[creating,setCreating]=useState(false),[selected,setSelected]=useState<{item:KnowledgeDraft;action:Act}|null>(null),[ack,setAck]=useState(false);
 const staff=data?.viewer==='physician'||data?.viewer==='dietitian';
 const roleName=(r:KnowledgeMaterial['authorRole'])=>r==='physician'?t('ד״ר תמיר עילם','Dr. Tamir Eilam'):t('ליאור זליקסון','Lior Zelikson');
 const labels={approve:t('אישור מקצועי','Approve material'),return:t('ביטול אישור','Return to draft'),publish:t('פרסום למטופלים','Publish to patients'),withdraw:t('הסרת פרסום','Withdraw publication'),revise:t('טיוטת גרסה חדשה','Create revision')};
 const states={draft:t('טיוטה פרטית','Private draft'),approved:t('אושר – לא פורסם','Approved – not published'),published:t('פורסם','Published'),withdrawn:t('הוסר מפרסום','Withdrawn')};
 const match=(m:KnowledgeMaterial)=>(topic==='all'||m.topic===topic)&&[m.title,m.body,m.sources].some(s=>s.toLowerCase().includes(query.trim().toLowerCase()));
 async function send(body:unknown){const r=await action.run(()=>careRequest<KnowledgeBundle>(url,body),t('השינוי נשמר.','Change saved.'));if(r)resource.setData(r);return !!r;}
 const select=(item:KnowledgeDraft,act:Act)=>{setAck(false);setSelected({item,action:act});};
 const items:(KnowledgeMaterial|KnowledgeDraft)[]=staff?data?.drafts??[]:data?.materials??[];
 return <section className="panel care-stack" data-nutrition-knowledge dir={en?'ltr':'rtl'} aria-labelledby="nutrition-knowledge-title">
  <div className="care-row"><div><span className="eyebrow">{t('הצוות המקצועי של DoctorCoach','DoctorCoach clinical team')}</span><h2 id="nutrition-knowledge-title">{t('מרכז ידע תזונתי','Nutrition knowledge center')}</h2></div><button className="button secondary" disabled={resource.loading||action.busy} onClick={()=>void resource.reload()}>{t('רענון','Refresh')}</button></div>
  <p className="care-muted">{t('חומרי הדרכה כלליים שנכתבו ונבדקו על ידי הצוות. אינם תחליף לייעוץ אישי או לתוכנית טיפול.','General educational materials authored and reviewed by the team. They do not replace individual advice or a treatment plan.')}</p>
  {!data||resource.error?<CareGate {...resource} section="nutrition"/>:data.viewer==='unavailable'?<p className="note">{t('מרכז הידע זמין כאשר הרשאות הצוות, אימות ההסמכה והשיוך הנדרש פעילים.','The knowledge center becomes available when the necessary team access, credential and assignment are active.')}</p>:<>
   {staff&&<><p className="note">{t('טיוטות גלויות רק לתמיר וליאור. יש להזין מידע כללי בלבד, ללא שמות מטופלים, פרטים מזהים או הוראות טיפול אישיות. רק איש המקצוע השני יכול לאשר, והפרסום דורש פעולה נפרדת.','Drafts are visible only to Tamir and Lior. Enter general education only, with no patient names, identifiers or individualized treatment instructions. The other professional must approve, and publication is a separate action.')}</p>
    <div className="care-actions"><button className="button primary" disabled={action.busy} onClick={()=>{setCreating(true);setEdit(null);}}>{t('חומר הדרכה חדש','New educational material')}</button></div>
    {(creating||edit)&&<KnowledgeEditor key={edit?edit.id+':'+edit.version:'new'} item={edit} en={en} busy={action.busy} onCancel={()=>{setCreating(false);setEdit(null);}} onSave={async values=>{if(await send({...values,id:edit?.id??requestId(),version:edit?.version,action:edit?'edit':'create',confirmed:true})){setCreating(false);setEdit(null);}}}/>}
   </>}
   <div className="care-columns"><label className="care-field">{t('חיפוש בחומרי הדרכה','Search educational materials')}<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label><label className="care-field">{t('נושא','Topic')}<select value={topic} onChange={e=>setTopic(e.target.value)}><option value="all">{t('כל הנושאים','All topics')}</option>{knowledgeTopics.map(v=><option value={v} key={v}>{knowledgeTopicCopy[v][en?'en':'he']}</option>)}</select></label></div>
   {!items.filter(match).length&&<p>{t('אין חומרי הדרכה זמינים בתצוגה זו.','No educational materials in this view.')}</p>}
   {items.filter(match).map(m=><article key={m.id} className="panel care-stack"><h3 dir="auto">{m.title}</h3><p className="care-muted">{knowledgeTopicCopy[m.topic][en?'en':'he']} · {roleName(m.authorRole)}{isDraft(m)?' · '+states[m.state]:''}</p>
    <p className="care-preserve" dir="auto">{m.body}</p><div><strong>{t('מקורות ואסמכתאות','Sources and references')}</strong><p className="care-preserve" dir="auto">{m.sources}</p></div>
    {m.reviewerRole&&m.reviewedAt&&<p>{t('נבדק על ידי','Reviewed by')} {roleName(m.reviewerRole)} · {m.reviewedAt.slice(0,10)}</p>}{m.publishedAt&&<p>{t('תאריך פרסום','Publication date')}: {m.publishedAt.slice(0,10)}</p>}
    {isDraft(m)&&<>{m.publisherRole&&<p>{t('פורסם על ידי','Published by')} {roleName(m.publisherRole)}</p>}{m.withdrawerRole&&m.withdrawnAt&&<p>{t('הוסר על ידי','Withdrawn by')} {roleName(m.withdrawerRole)} · {m.withdrawnAt.slice(0,10)}</p>}<p className="care-muted">{t('גרסת רשומה','Record version')} {m.version}{m.previousId?' · '+t('מהדורה חדשה','New edition'):''}</p><div className="care-actions">
     {m.authorRole===data.viewer&&['draft','approved'].includes(m.state)&&<button className="button secondary" onClick={()=>{setCreating(false);setEdit(m);}}>{t('עריכת טיוטה','Edit draft')}</button>}
     {m.state==='draft'&&m.authorRole!==data.viewer&&<button className="button primary" onClick={()=>select(m,'approve')}>{labels.approve}</button>}
     {m.state==='approved'&&<>{m.reviewerRole===data.viewer&&<button className="button secondary" onClick={()=>select(m,'return')}>{labels.return}</button>}<button className="button primary" onClick={()=>select(m,'publish')}>{labels.publish}</button></>}
     {m.state==='published'&&<button className="button secondary" onClick={()=>select(m,'withdraw')}>{labels.withdraw}</button>}
     {m.state==='withdrawn'&&!m.revised&&<button className="button secondary" onClick={()=>select(m,'revise')}>{labels.revise}</button>}
    </div></>}
   </article>)}
   {selected&&<div className="panel care-form" role="group" aria-label={t('אישור פעולה במרכז הידע','Confirm knowledge action')}><h3>{labels[selected.action]}</h3><p dir="auto">{selected.item.title}</p><p className="care-preserve" dir="auto">{selected.item.body}</p><p className="care-preserve" dir="auto">{selected.item.sources}</p><p>{selected.action==='publish'?t('לאחר האישור, חומר זה יהיה זמין למטופלים המשויכים לשני אנשי המקצוע עם הסכמות פעילות.','After confirmation this material will be visible to patients assigned to both professionals with active consent.'):selected.action==='approve'?t('בדקתי את מלוא התוכן, המקורות והתאמתו להדרכה כללית ללא פרטים מזהים. אישור זה אינו פרסום.','I reviewed the full content, references and suitability as general education without identifiers. Approval does not publish it.'):t('השינוי אינו מפרסם תוכן חדש.','This action does not publish new content.')}</p>
    <label className="care-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{t('אני מאשר/ת את הפעולה','I confirm this action')}</span></label><div className="care-actions"><button className="button primary" disabled={!ack||action.busy} onClick={async()=>{const {item,action:act}=selected;if(await send({action:act,id:act==='revise'?requestId():item.id,previousId:act==='revise'?item.id:undefined,version:item.version,confirmed:true})){setSelected(null);setAck(false);}}}>{t('אישור','Confirm')}</button><button className="button secondary" onClick={()=>setSelected(null)}>{t('ביטול','Cancel')}</button></div></div>}
  </>}
  <CareFeedback {...action}/>
 </section>;
}
function KnowledgeEditor({item,en,busy,onSave,onCancel}:{item:KnowledgeDraft|null;en:boolean;busy:boolean;onSave:(v:{title:string;topic:KnowledgeTopic;body:string;sources:string})=>Promise<void>;onCancel:()=>void}){
 const t=(he:string,eng:string)=>en?eng:he,[title,setTitle]=useState(item?.title??''),[topic,setTopic]=useState<KnowledgeTopic>(item?.topic??'general'),[body,setBody]=useState(item?.body??''),[sources,setSources]=useState(item?.sources??''),[ack,setAck]=useState(false);
 return <form className="care-form" onSubmit={async e=>{e.preventDefault();if(ack)await onSave({title,topic,body,sources});}}>
  <h3>{item?t('עריכת חומר הדרכה','Edit material'):t('טיוטת הדרכה חדשה','New education draft')}</h3>
  <label className="care-field">{t('כותרת','Title')}<input required minLength={2} maxLength={160} value={title} onChange={e=>setTitle(e.target.value)}/></label>
  <label className="care-field">{t('קטגוריה','Category')}<select value={topic} onChange={e=>setTopic(e.target.value as KnowledgeTopic)}>{knowledgeTopics.map(v=><option value={v} key={v}>{knowledgeTopicCopy[v][en?'en':'he']}</option>)}</select></label>
  <label className="care-field">{t('תוכן הדרכה כללי','General education text')}<textarea required rows={7} minLength={2} maxLength={8000} value={body} onChange={e=>setBody(e.target.value)}/></label>
  <label className="care-field">{t('מקורות ואסמכתאות','Sources and references')}<textarea required minLength={2} maxLength={1500} value={sources} onChange={e=>setSources(e.target.value)}/></label>
  <label className="care-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{t('זהו חומר הדרכה כללי ללא פרטי מטופלים. שמירה אינה פרסום; עריכה מבטלת אישור קודם.','This is general education without patient identifiers. Saving does not publish it; edits reset previous approval.')}</span></label>
  <div className="care-actions"><button type="submit" className="button primary" disabled={!ack||busy}>{t('שמירת טיוטה','Save draft')}</button><button type="button" className="button secondary" onClick={onCancel}>{t('ביטול','Cancel')}</button></div>
 </form>;
}
