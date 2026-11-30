'use client';
import {useState,useRef} from 'react';
import {ArrowDown,ArrowUp,SlidersHorizontal,Check} from 'lucide-react';
import {PremiumHome,type DashboardProps} from './premium-home';
import {careRequest,useCareResource} from '../hooks/use-care';
import {useLanguage} from './language-provider';
import {defaultHomeArrangement,effectiveHomeArrangement,moveHomeEntry,parseHomeLayout,type HomeArrangement,type HomeLayout,type HomePrimary,type HomeSecondary} from '../lib/home-layout';
const labels:Record<HomePrimary|HomeSecondary,[string,string]>={training:['האימונים שלי','My training'],progress:['ההתקדמות שלי','My progress'],consult:['ייעוץ רפואי','Medical consultation'],metrics:['מדדים ופעילות','Metrics & activity'],learning:['אנטומיה ותרגילים','Anatomy & exercises'],support:['ליווי, תיק ותורים','Support, file & appointments']};
export function PersonalizedHome({ownerId,...props}:DashboardProps&{ownerId:string}){
 const en=useLanguage().language==='en',t=(he:string,english:string)=>en?english:he,label=(id:HomePrimary|HomeSecondary)=>labels[id][en?1:0];
 const resource=useCareResource<HomeLayout>('/api/preferences/home');
 const [draft,setDraft]=useState<HomeArrangement|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const lock=useRef(false);let saved:HomeLayout|null=null;
 if(resource.data)try{saved=parseHomeLayout(resource.data,ownerId)}catch{/* Never render another account's preference. */}
 const ready=!!saved&&!resource.loading&&!resource.error;
 const pin=props.activeWorkout||props.trainingBlocked||!!props.nextStepContent;
 const arrangement=effectiveHomeArrangement(!resource.error&&saved?saved.arrangement:defaultHomeArrangement(),pin);
 const dirty=!!draft&&!!saved&&JSON.stringify(draft)!==JSON.stringify(saved.arrangement);
 async function save(){
  if(!draft||!saved||!ready||lock.current||!dirty)return;
  lock.current=true;setBusy(true);setError('');setMessage('');
  try{const next=parseHomeLayout(await careRequest<HomeLayout>('/api/preferences/home',{arrangement:draft,version:saved.version,expectedOwnerId:ownerId}),ownerId);resource.setData(next);setDraft(null);setMessage(t('סדר דף הבית נשמר בחשבון שלך.','Your home layout was saved to your account.'));}catch(err){setError((err as Error).message);}finally{lock.current=false;setBusy(false);}
 }
 function rows<T extends HomePrimary|HomeSecondary>(order:T[],update:(next:T[])=>void){
  return <ol className="dc-home-layout-list">{order.map((id,index)=><li key={id} data-home-layout-entry={id}><span><bdi>{index+1}</bdi><strong>{label(id)}</strong></span><div><button type="button" disabled={busy||index===0} aria-label={t('הזזה למעלה:','Move up:')+' '+label(id)} onClick={()=>update(moveHomeEntry(order,id,-1))}><ArrowUp size={18} aria-hidden="true"/></button><button type="button" disabled={busy||index===order.length-1} aria-label={t('הזזה למטה:','Move down:')+' '+label(id)} onClick={()=>update(moveHomeEntry(order,id,1))}><ArrowDown size={18} aria-hidden="true"/></button></div></li>)}</ol>;
 }
 const control=<section className="dc-home-personalization" data-no-translate aria-label={t('התאמה אישית של דף הבית','Personalize home')}>
  <div className="dc-home-personalization-heading"><div><strong>{t('דף הבית, בסדר שלך','Home, your way')}</strong><small>{t('בחרו מה יופיע ראשון','Choose what appears first')}</small></div><button type="button" className="button secondary" aria-expanded={!!draft} disabled={!ready||busy} onClick={()=>{if(draft){setDraft(null);setError('')}else if(saved){setDraft(saved.arrangement);setError('');setMessage('')}}}><SlidersHorizontal size={18} aria-hidden="true"/>{draft?t('סגירת התאמה','Close customization'):t('התאמה אישית','Personalize')}</button></div>
  {resource.loading&&!saved&&<p role="status">{t('טוענים את הסדר השמור…','Loading saved layout…')}</p>}
  {!ready&&!resource.loading&&<p role="status">{t('הסדר האישי אינו זמין כרגע. מוצג הסדר הרגיל.','Personal layout unavailable. The default order is shown.')} <button type="button" className="text-button" onClick={()=>void resource.reload()}>{t('ניסיון נוסף','Try again')}</button></p>}
  {draft&&<div className="dc-home-layout-editor"><p>{t('הזיזו את הכרטיסים למעלה או למטה. כל האזורים נשארים זמינים. השינויים יחולו לאחר שמירה.','Move cards up or down. All areas remain available. Changes apply when saved.')}</p>
   {pin&&<p className="dc-home-layout-pin">{t('כשיש אימון פעיל או פעולה נדרשת, כרטיס האימון נשאר ראשון זמנית. הסדר שבחרתם יישמר.','When a workout or required action is active, training temporarily stays first. Your chosen order is still saved.')}</p>}
   <h3>{t('שלוש הפעולות המרכזיות','Three main actions')}</h3>{rows(draft.primary,primary=>setDraft({...draft,primary}))}
   <h3>{t('שאר אזורי דף הבית','Other home sections')}</h3>{rows(draft.secondary,secondary=>setDraft({...draft,secondary}))}
   <div className="dc-home-layout-actions"><button type="button" className="button secondary" disabled={busy} onClick={()=>setDraft(defaultHomeArrangement())}>{t('סדר מקורי','Restore default order')}</button><button type="button" className="button primary" disabled={!ready||busy||!dirty} onClick={()=>void save()}><Check size={18} aria-hidden="true"/>{busy?t('שומרים…','Saving…'):t('שמירת סדר דף הבית','Save home order')}</button><button type="button" className="text-button" disabled={busy} onClick={()=>{setDraft(null);setError('')}}>{t('ביטול שינויים','Cancel changes')}</button></div>
   {error&&<p role="alert">{error} <button type="button" className="text-button" disabled={busy} onClick={()=>{setDraft(null);setError('');void resource.reload()}}>{t('טעינת הסדר השמור','Load saved order')}</button></p>}
  </div>}
  {message&&<p role="status">{message}</p>}
 </section>;
 return <PremiumHome {...props} arrangement={arrangement} layoutControl={control}/>;
}
