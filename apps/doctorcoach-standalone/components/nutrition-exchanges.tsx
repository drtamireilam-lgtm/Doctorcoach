'use client';
import {useState} from 'react';
import {useLanguage} from './language-provider';
import {useCareResource,useCareAction,careRequest} from '../hooks/use-care';
import {CareGate,CareFeedback} from './care-ui';
import {requestId} from '../lib/request-id';
import {exchangeCopy,feedbackCopy,feedbackChoices,type ExchangeKind,type FeedbackChoice,type NutritionExchange,type NutritionExchangeBundle} from '../lib/nutrition-exchanges';
type Act='reply'|'close'|'withdraw';
export function NutritionExchanges({clientId}:{clientId?:string}){
 const en=useLanguage().language==='en',t=(he:string,eng:string)=>en?eng:he,[offset,setOffset]=useState(0);
 const params=new URLSearchParams({offset:String(offset)});if(clientId)params.set('client',clientId);const url='/api/nutrition-exchanges?'+params,resource=useCareResource<NutritionExchangeBundle>(url),action=useCareAction(),b=resource.data;
 const [creating,setCreating]=useState(false),[selected,setSelected]=useState<{item:NutritionExchange;action:Act}|null>(null),[filter,setFilter]=useState('active');
 const states={open:t('ממתין למענה','Awaiting reply'),answered:t('נענה – ממתין לעיון','Answered – awaiting review'),closed:t('נסגר','Closed'),withdrawn:t('השיתוף בוטל','Sharing withdrawn')};
 const labels={reply:t('מענה','Reply'),close:t('סיום הפנייה','Close exchange'),withdraw:t('ביטול שיתוף','Withdraw sharing')};
 async function send(value:unknown){const result=await action.run(()=>careRequest<NutritionExchangeBundle>(url,value),t('העדכון נשמר.','Update saved.'));if(result)resource.setData(result);else void resource.reload();return !!result;}
 const live=selected&&b?.items.some(x=>x.id===selected.item.id&&x.version===selected.item.version&&(selected.action==='reply'?x.canReply:selected.action==='close'?x.canClose:x.canWithdraw))?selected:null;
 const items=b?.items.filter(x=>filter==='all'||filter==='active'&&['open','answered'].includes(x.state)||filter==='mine'&&x.author===b.viewer||filter==='history'&&['closed','withdrawn'].includes(x.state))??[];
 return <section className="panel care-stack" data-nutrition-exchanges dir={en?'ltr':'rtl'} aria-labelledby="nutrition-exchanges-title">
  <div className="care-row"><div><span className="eyebrow">{t('ליאור זליקסון · דיאטן קליני','Lior Zelikson · Clinical dietitian')}</span><h2 id="nutrition-exchanges-title" tabIndex={-1}>{t('תקשורת תזונתית פרטית','Private nutrition communication')}</h2></div><button className="button secondary" type="button" disabled={resource.loading||action.busy} onClick={()=>void resource.reload()}>{t('רענון','Refresh')}</button></div>
  <p className="care-muted">{t('שאלות, בקשות דיווח ומשוב מובנה בין המטופל לדיאטן המוגדר בלבד. השיתוף אינו כולל את הרופא או אנשי צוות אחרים. אין כאן ניטור בזמן אמת או מענה לשעת חירום.','Questions, check-in requests and structured feedback between the patient and designated dietitian only. This does not share content with the physician or other staff. This is not real-time monitoring or emergency support.')}</p>
  {!b||resource.error?<CareGate {...resource} section="nutrition"/>:<>
   {!b.canSend&&<p className="note">{t('שליחת פניות ומענה מחייבים שיוך, הסכמות ואימות הסמכה פעילים. הודעות קודמות נשמרות בתיק האישי; המטופל יכול לבטל שיתוף.','Sending and replying requires active assignment, consent and verified credentials. Prior exchanges remain in the patient file; the patient can withdraw sharing.')}</p>}
   {b.canSend&&<button className="button primary" type="button" disabled={action.busy} onClick={()=>{setSelected(null);setOffset(0);setCreating(v=>!v);}}>{b.viewer==='patient'?t('שאלה או משוב חדשים','New question or feedback'):t('בקשת דיווח או משוב','Request check-in or feedback')}</button>}
   {creating&&b.canSend&&<ExchangeForm key="new" viewer={b.viewer} en={en} today={b.today} busy={action.busy} onCancel={()=>setCreating(false)} onSave={async fields=>{if(await send({id:requestId(),action:'create',...fields,confirmed:true}))setCreating(false);}}/>}
   <label className="care-field">{t('סינון פניות','Filter exchanges')}<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="active">{t('פעילות וממתינות לעיון','Active and awaiting review')}</option><option value="mine">{t('הפניות שיצרתי','Created by me')}</option><option value="history">{t('היסטוריה','History')}</option><option value="all">{t('כל הפניות','All exchanges')}</option></select></label>
   {b.limited&&<p className="note">{t('מוצגות עד 100 פניות בעמוד, עם עדיפות לפעילות.','Up to 100 exchanges per page, with active items first.')}</p>}
   {(b.offset>0||b.limited)&&<div className="care-actions"><button type="button" className="button secondary" disabled={b.offset===0||action.busy} onClick={()=>{setSelected(null);setCreating(false);setOffset(Math.max(0,b.offset-100));}}>{t('עמוד קודם','Previous page')}</button><button type="button" className="button secondary" disabled={!b.limited||action.busy} onClick={()=>{setSelected(null);setCreating(false);setOffset(b.offset+100);}}>{t('עמוד הבא','Next page')}</button></div>}
   {!items.length&&<p>{t('אין פניות בתצוגה זו.','No exchanges in this view.')}</p>}
   {items.map(item=><article className="panel care-stack" key={item.id} data-nutrition-exchange={item.id}>
    <h3>{exchangeCopy[item.kind][en?'en':'he']}</h3><p>{item.author==='patient'?t('מהמטופל','From patient'):t('מהדיאטן','From dietitian')} · {states[item.state]} · {item.createdAt.slice(0,10)}</p><p dir="auto" data-no-translate className="care-preserve">{item.prompt}</p>
    {item.dueDay&&<p>{t('תאריך דיווח שנבחר ידנית','Manually selected check-in date')}: {item.dueDay}</p>}
    {item.feedbackChoice&&<p>{t('משוב המטופל','Patient feedback')}: {feedbackCopy[item.feedbackChoice][en?'en':'he']}</p>}
    {item.response&&<div><strong>{t('מענה','Reply')}</strong><p dir="auto" data-no-translate className="care-preserve">{item.response}</p></div>}
    <div className="care-actions">{([['reply',item.canReply],['close',item.canClose],['withdraw',item.canWithdraw]] as const).filter(([,show])=>show).map(([act])=><button type="button" key={act} className={act==='reply'?'button primary':'button secondary'} disabled={action.busy} onClick={()=>{setCreating(false);setSelected({item,action:act});}}>{labels[act]}</button>)}</div>
   </article>)}
   {live&&live.action==='reply'&&live.item.canReply&&b.canSend&&<ExchangeForm key={live.item.id+':reply'} viewer={b.viewer} item={live.item} en={en} today={b.today} busy={action.busy} onCancel={()=>setSelected(null)} onSave={async fields=>{if(await send({id:live.item.id,version:live.item.version,action:'reply',...fields,confirmed:true}))setSelected(null);}}/>}
   {live&&live.action!=='reply'&&<ConfirmExchange key={live.item.id+':'+live.action} item={live.item} act={live.action} en={en} busy={action.busy} onCancel={()=>setSelected(null)} onConfirm={async()=>{if(await send({id:live.item.id,version:live.item.version,action:live.action,confirmed:true}))setSelected(null);}}/>}
  </>}
  <CareFeedback {...action}/>
 </section>;
}
function ExchangeForm({viewer,item,en,today,busy,onCancel,onSave}:{viewer:NutritionExchangeBundle['viewer'];item?:NutritionExchange;en:boolean;today:string;busy:boolean;onCancel:()=>void;onSave:(v:Record<string,unknown>)=>Promise<void>}){
 const t=(he:string,eng:string)=>en?eng:he,[kind,setKind]=useState<ExchangeKind>(item?.kind??(viewer==='patient'?'question':'checkin')),[body,setBody]=useState(''),[dueDay,setDueDay]=useState(''),[feedbackChoice,setFeedbackChoice]=useState<FeedbackChoice|''>(''),[ack,setAck]=useState(false);
 const needsFeedback=kind==='feedback'&&viewer==='patient',kinds:ExchangeKind[]=viewer==='patient'?['question','feedback']:['checkin','feedback'];
 return <form className="panel care-form" aria-label={item?t('מענה לפנייה','Reply to exchange'):t('פנייה תזונתית חדשה','New nutrition exchange')} onSubmit={async e=>{e.preventDefault();if(!ack||needsFeedback&&!feedbackChoice)return;await onSave(item?{response:body,feedbackChoice:needsFeedback?feedbackChoice:undefined}:{kind,prompt:body,dueDay:dueDay||undefined,feedbackChoice:needsFeedback?feedbackChoice:undefined});}}>
  <h3>{item?t('מענה לפנייה','Reply to exchange'):t('פנייה חדשה','New exchange')}</h3>
  {item?<p dir="auto" data-no-translate className="care-preserve">{item.prompt}</p>:<label className="care-field">{t('סוג הפנייה','Exchange type')}<select value={kind} onChange={e=>{setKind(e.target.value as ExchangeKind);setFeedbackChoice('');}}>{kinds.map(v=><option key={v} value={v}>{exchangeCopy[v][en?'en':'he']}</option>)}</select></label>}
  {needsFeedback&&<label className="care-field">{t('בחירת משוב','Feedback choice')}<select required value={feedbackChoice} onChange={e=>setFeedbackChoice(e.target.value as FeedbackChoice)}><option value="">{t('בחרו','Choose')}</option>{feedbackChoices.map(v=><option key={v} value={v}>{feedbackCopy[v][en?'en':'he']}</option>)}</select></label>}
  <label className="care-field">{item?t('המענה שלך','Your reply'):t('תוכן הפנייה','Exchange text')}<textarea required minLength={2} maxLength={2000} rows={4} value={body} onChange={e=>setBody(e.target.value)}/></label>
  {!item&&viewer==='dietitian'&&<label className="care-field">{t('תאריך יעד לדיווח (רשות)','Check-in due date (optional)')}<input type="date" min={today} value={dueDay} onChange={e=>setDueDay(e.target.value)}/></label>}
  <label className="care-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{viewer==='patient'?t('אני מאשר/ת לשתף תוכן זה עם הדיאטן בלבד.','I explicitly agree to share this content with the dietitian only.'):t('אני מאשר/ת לשלוח תוכן זה למטופל המשויך בלבד.','I confirm sending this content to the assigned patient only.')}</span></label>
  <div className="care-actions"><button type="submit" className="button primary" disabled={!ack||busy||needsFeedback&&!feedbackChoice}>{t('אישור ושליחה','Confirm and send')}</button><button type="button" className="button secondary" onClick={onCancel}>{t('ביטול','Cancel')}</button></div>
 </form>;
}
function ConfirmExchange({item,act,en,busy,onCancel,onConfirm}:{item:NutritionExchange;act:'close'|'withdraw';en:boolean;busy:boolean;onCancel:()=>void;onConfirm:()=>Promise<void>}){
 const t=(he:string,eng:string)=>en?eng:he,[ack,setAck]=useState(false);
 return <form className="panel care-form" aria-label={t('אישור שינוי בפנייה','Confirm exchange change')} onSubmit={async e=>{e.preventDefault();if(ack)await onConfirm();}}>
  <h3>{act==='withdraw'?t('ביטול שיתוף הפנייה','Withdraw exchange sharing'):t('סיום הפנייה','Close exchange')}</h3>
  <p dir="auto" data-no-translate className="care-preserve">{item.prompt}</p>
  <p>{act==='withdraw'?t('התוכן יישמר בהיסטוריה האישית, אך יוסר מתצוגת הדיאטן ולא יישלחו לגביו תזכורות.','The content remains in your personal history, but is removed from the dietitian’s view and reminder counts.'):t('הפנייה תישמר בהיסטוריה ולא תופיע עוד כממתינה למענה או לעיון.','The exchange stays in history and will no longer await reply or review.')}</p>
  <label className="care-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/><span>{t('אני מאשר/ת את הפעולה','I confirm this action')}</span></label>
  <div className="care-actions"><button className="button primary" type="submit" disabled={!ack||busy}>{t('אישור','Confirm')}</button><button type="button" className="button secondary" onClick={onCancel}>{t('ביטול','Cancel')}</button></div>
 </form>;
}
