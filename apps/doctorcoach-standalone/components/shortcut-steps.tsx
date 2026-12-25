'use client';
import {useEffect,useRef,useState} from 'react';
import type {ActivityFeed} from '../lib/activity';

type Pair={id:string;key:string;expires:number};
const endpoint='https://doctorcoach-isolated-staging.dr-tamireilam.workers.dev/shortcuts/steps';
export function ShortcutSteps({feed,en,busy,refresh}:{feed:ActivityFeed;en:boolean;busy:boolean;refresh:()=>Promise<void>}){
 const t=(he:string,english:string)=>en?english:he;
 const [approved,setApproved]=useState(false),[saving,setSaving]=useState(false),[pair,setPair]=useState<Pair|null>(null),[notice,setNotice]=useState('');
 const lock=useRef(false),action=useRef<AbortController|null>(null);
 const c=feed.connection,active=c?.platform==='apple_shortcuts'&&c.status!=='disconnected';
 const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
 const allowed=feed.collectionAllowed===true&&(!c||c.status==='disconnected'||active&&zone===c.timezone);
 useEffect(()=>()=>action.current?.abort(),[]);
 useEffect(()=>{setApproved(false);},[feed.collectionAllowed,c?.id,c?.version]);
 useEffect(()=>{if(!pair)return;const id=setTimeout(()=>setPair(null),300000);return()=>clearTimeout(id);},[pair]);
 useEffect(()=>{if(!allowed||c?.status==='disconnected'&&pair?.id===c.id)setPair(null);},[allowed,c?.status,c?.id,pair?.id]);
 async function issue(){
  if(lock.current||!allowed||busy||!approved)return;
  lock.current=true;setSaving(true);setPair(null);setNotice('');
  const control=new AbortController();action.current=control;
  try{
   const response=await fetch('/api/activity',{method:'POST',credentials:'same-origin',cache:'no-store',signal:control.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'pair-shortcut',consent:true,timezone:zone,accountScope:feed.accountScope,expectedSource:c?{id:c.id,generation:c.generation,version:c.version}:null})});
   if(!response.ok)throw Error();
   const result=await response.json() as Pair;
   if(!result.key?.startsWith('dc1.'))throw Error();
   if(!control.signal.aborted){setPair(result);setApproved(false);await refresh();}
  }catch{if(!control.signal.aborted)setNotice(t('לא ניתן ליצור מפתח. יש לרענן ולבדוק את החיבור וההסכמות.','Could not pair. Refresh and check consent and connection.'));}
  finally{lock.current=false;if(!control.signal.aborted)setSaving(false);}
 }
 async function copy(value:string){
  try{await navigator.clipboard.writeText(value);setNotice(t('הועתק. הדביקו ישירות בקיצור האישי.','Copied. Paste into your private shortcut.'));}
  catch{setNotice(t('בחרו את הטקסט והעתיקו ידנית.','Select the text and copy it manually.'));}
 }
 return <details className="activity-settings" style={{minWidth:0,overflowWrap:'anywhere'}}>
  <summary style={{paddingBlock:12,fontWeight:700}}>{t('חיבור iPhone דרך ״קיצורים״','Connect iPhone with Shortcuts')}</summary>
  <p>{t('הקיצור שולח רק תאריך וסך צעדים יומי. בחרו מקור אחד בלבד, אייפון או שעון. ייתכן הבדל מהסכום המשולב ב״בריאות״.','Send just the date and daily total from one source, iPhone or Watch. The combined Health total may differ.')}</p>
  {!allowed?<p>{feed.collectionAllowed?t('נתקו את המקור הקיים לפני החלפה או שינוי אזור זמן.','Disconnect the existing source before switching or changing time zones.'):t('עדכנו הרשאות בתיק שלי.','Review consent in My File.')}</p>:<>
   <p>{t('המפתח מאפשר לעדכן את הצעדים של היום למשך 30 יום, גם כשהאתר סגור. אין לו גישה לקריאת נתונים. שמרו אותו פרטי ואל תשתפו את הקיצור. שיתוף עם מאמן מנוהל בנפרד.','This private write-only key updates today’s steps for 30 days, even when the website is closed. Do not share the shortcut or key. Coach sharing is separate.')}</p>
   {!pair&&<><label className="activity-consent"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)} disabled={busy||saving}/>{active?t('אני מאשר/ת להחליף את המפתח ולבטל את הקודם','Replace this key and invalidate the old one'):t('אני מאשר/ת לקיצור לשמור את הצעדים בחשבון שלי','Allow this shortcut to save steps to my account')}</label>
   <button type="button" className="button primary" onClick={()=>void issue()} disabled={!approved||busy||saving}>{saving?t('בהכנה…','Preparing…'):active?t('החלפת מפתח','Replace key'):t('יצירת מפתח אישי','Create personal key')}</button></>}
   {pair&&active&&c.id===pair.id&&<div className="care-form"><label>{t('המפתח מוצג לחמש דקות. תקף עד','Shown for five minutes. Valid through')} {new Date(pair.expires).toLocaleDateString(en?'en-US':'he-IL')}
    <input dir="ltr" type="password" autoComplete="off" readOnly value={pair.key} onFocus={e=>e.currentTarget.select()} style={{maxWidth:'100%',width:'100%'}}/></label>
    <button className="button primary" type="button" onClick={()=>void copy(pair.key)}>{t('העתקת המפתח','Copy key')}</button>
    <button className="text-button" type="button" onClick={()=>setPair(null)}>{t('הסתרת המפתח','Hide key')}</button></div>}
  </>}
  <p role="status">{notice}</p>
  <ol style={{paddingInlineStart:'1.4em',lineHeight:1.65}}>
   <li>{t('פתחו ״קיצורים״, צרו קיצור ובחרו Find Health Samples. הגדירו Steps, תאריך התחלה היום, מקור אחד בלבד וקיבוץ לפי יום. אל תפעילו מגבלת דגימות.','In Shortcuts create a shortcut. Find Health Samples, type Steps, Start Date is today, one Source only, Group by Day, no limit.')}</li>
   <li>{t('בחרו Get Details of Health Samples ואז Value. אם אין תוצאה, עצרו את הקיצור. עגלו למספר שלם ושמרו במשתנה Steps.','Get Details of Health Samples → Value. Stop if empty. Round to a whole number and set variable Steps.')}</li>
   <li>{t('הוסיפו Format Date לתאריך הנוכחי בתבנית מותאמת yyyy-MM-dd. שמרו במשתנה Day.','Format Current Date with custom format yyyy-MM-dd. Set variable Day.')}</li>
   <li>{t('הוסיפו Get Contents of URL לכתובת שמתחת להוראות. בחרו POST. ב־Headers הוסיפו X-DoctorCoach-Key והדביקו את המפתח האישי.','Get Contents of URL at the address below. Choose POST. Add a header named X-DoctorCoach-Key with your private key.')}</li>
   <li>{t('בגוף הבקשה בחרו JSON. הוסיפו steps מסוג מספר עם המשתנה Steps, ו־date מסוג טקסט עם Day. הריצו, אשרו גישה לצעדים ובדקו את הסכום.','Set Request Body to JSON. Add steps as Number using Steps and date as Text using Day. Run, allow step access and compare the total.')}</li>
  </ol>
  <code dir="ltr" style={{display:'block',whiteSpace:'normal',overflowWrap:'anywhere'}}>{endpoint}</code>
  <div className="care-actions"><button type="button" className="button secondary" onClick={()=>void copy(endpoint)}>{t('העתקת כתובת','Copy URL')}</button>
  <button type="button" className="button secondary" disabled={busy||saving} onClick={()=>void refresh()}>{t('רענון צעדים','Refresh steps')}</button></div>
  <p>{t('לאחר בדיקה אפשר להפעיל אוטומציה יומית ב״קיצורים״. ניתוק מקור הצעדים מבטל מיד את המפתח.','After testing, optionally schedule a daily personal automation. Disconnecting the steps source revokes this key immediately.')}</p>
 </details>;
}
