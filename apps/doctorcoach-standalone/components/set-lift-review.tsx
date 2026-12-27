'use client';
import {useRef,useState,useSyncExternalStore} from 'react';
import {ScanLine} from 'lucide-react';
import {Dialog,DialogContent,DialogDescription,DialogTitle} from './ui/dialog';
import {useLanguage} from './language-provider';
import {planItemKey} from '../lib/workout-days';
import {judgeLaunchHref} from '../lib/judge-navigation';
import {parseReview,reviewKey,reviewLift,storedReview,type LiftKind,type LiftSummary} from '../lib/set-lift-review';
import type {SessionExercise} from '../lib/training';

type Props={owner?:string;session:string;item:SessionExercise;index:number;history?:boolean};
export function SetLiftReview({owner,session,item,index,history}:Props){
 const lift=reviewLift(item.exerciseId);
 if(!lift||item.cardio||item.unit!=='reps')return null;
 const id=reviewKey(owner,session,planItemKey(item),item.exerciseId,index);
 return id?<LocalReview key={id} id={id} lift={lift} name={item.name} number={index+1} history={history}/>:null;
}
function subscribe(update:()=>void){
 window.addEventListener('storage',update);
 window.addEventListener('dc:review-change',update);
 return ()=>{window.removeEventListener('storage',update);window.removeEventListener('dc:review-change',update);};
}
function read(id:string){
 try{return window.localStorage.getItem(id);}catch{return null;}
}
function LocalReview({id,lift,name,number,history}:{id:string;lift:LiftKind;name:string;number:number;history?:boolean}){
 const {language}=useLanguage(),en=language==='en';
 const t=(he:string,eng:string)=>en?eng:he;
 const frame=useRef<HTMLIFrameElement>(null);
 const [open,setOpen]=useState(false),[ready,setReady]=useState(false),[message,setMessage]=useState('');
 const raw=useSyncExternalStore(subscribe,()=>read(id),()=>null);
 const saved=storedReview(raw,lift);
 const set=t('סט ','Set ')+number;
 const title=name+' · '+set;
 const start=t('ניתוח ההרמה שלי','Analyze my lift');
 const unavailable=t('הנגן לא זמין כרגע. סגרו ונסו שוב.','Player unavailable. Close and try again.');
 function toggle(next:boolean){setMessage('');setReady(false);setOpen(next);}
 function write(summary:LiftSummary|null){
  try{
   if(summary)localStorage.setItem(id,JSON.stringify(summary));
   else localStorage.removeItem(id);
   window.dispatchEvent(new Event('dc:review-change'));
   setOpen(false);
   setMessage(summary?t('הסיכום נשמר בדפדפן הזה','Summary saved in this browser'):t('הסיכום נמחק','Summary deleted'));
  }catch{setMessage(t('אין גישה לאחסון המקומי. השינוי לא נשמר.','Browser storage unavailable. Changes were not saved.'));}
 }
 function save(){
  const doc=frame.current?.contentDocument;
  if(!doc||!ready){setMessage(unavailable);return;}
  let result:unknown=null;
  // Read the current selection synchronously. A new file, cancellation or open
  // editor cannot leave a previous preview queued for this set.
  doc.dispatchEvent(new CustomEvent('dc:read-set-review',{detail:(value:unknown)=>{result=value;}}));
  const summary=parseReview(result,lift);
  if(!summary){
   setMessage(result?t('התוצאה אינה מתאימה לסט הזה. בדקו את סוג ההרמה.','Result does not match this set. Check the lift.'):
    t('אין סיכום זמין. סיימו ניתוח או סימון וחכו לסיום הניגון המודרך.','No summary yet. Finish analysis or marking and let guided playback end.'));
   return;
  }
  write(summary);
 }
 return <div className="dc-lift-review" data-no-translate dir={en?'ltr':'rtl'}>
  <button type="button" className="text-button dc-lift-open" onClick={()=>toggle(true)} aria-label={start+' · '+title}>
   <ScanLine size={17} aria-hidden="true"/>{history?set+' · ':''}{saved?t('ניתוח סרטון נוסף','Analyze another video'):start}
  </button>
  {saved&&<details className="dc-lift-summary">
   <summary>{set} · {t('סיכום מקומי','Local review')} {saved.reps.length>0&&(' · '+saved.reps.length+' '+t('חזרות משוערות','estimated reps'))}</summary>
   <small>{t('מדידות מהצילום בלבד. אין הכרעת שיפוט.','Video estimates only. No competition ruling.')}</small>
   {saved.reps.map((r,i)=><p key={i}>{t('חזרה ','Rep ')}{i+1} · {t('עלייה ','Ascent ')}<bdi>{r.seconds.toFixed(2)} s</bdi>
    {r.knee!==null&&' · '+t('ברך ','Knee ')+r.knee+'°'}{r.hip!==null&&' · '+t('ירך ','Hip ')+r.hip+'°'}{r.elbow!==null&&' · '+t('מרפק ','Elbow ')+r.elbow+'°'}</p>)}
   {saved.marks.map((m,i)=><p key={i}>{t('סימון ידני','Manual mark')} · <bdi>{m.at} s</bdi> · {m.gap===0?t('בגובה קו הברך','Level with knee line'):
    t('נקודת הירך ','Hip point ')+Math.abs(m.gap)+'% '+t('מגובה התמונה ','of frame height ')+(m.gap>0?t('מתחת לקו הברך','below knee line'):t('מעל קו הברך','above knee line'))}</p>)}
   <button type="button" className="text-button danger-text" onClick={()=>{if(window.confirm(t('למחוק את הסיכום המקומי של הסט?','Delete this set’s local summary?')))write(null);}}>{t('מחיקת סיכום','Delete summary')}</button>
  </details>}
  {!open&&message&&<small role="status">{message}</small>}
  <Dialog open={open} onOpenChange={toggle}>
   {open&&<DialogContent className="dc-dialog dc-lift-dialog" showCloseButton={false} dir={en?'ltr':'rtl'} data-no-translate>
    <div><DialogTitle>{title}</DialogTitle>
     <DialogDescription>{t('ניתוח ניסיוני. רק הסיכום יישמר בדפדפן הזה, לפי בחירתך. הסרטון נשאר במכשיר.','Experimental analysis. Only the optional summary is saved in this browser. Video stays on your device.')}</DialogDescription></div>
    <iframe ref={frame} title={'Powerlifting Judge · '+title} src={judgeLaunchHref(language)+'&setReview=1'} referrerPolicy="no-referrer"
     onLoad={e=>{
      const doc=e.currentTarget.contentDocument;
      const available=!!doc?.querySelector('[data-set-review="1"]');
      doc?.getElementById('doctorcoach-home')?.remove();
      // A new selection or edit supersedes feedback for the previous attempt.
      if(available){
       doc?.addEventListener('change',()=>setMessage(''));
       doc?.addEventListener('click',()=>setMessage(''));
      }
      setReady(available);setMessage(available?'':unavailable);
     }}/>
    <div>{message&&<p role="status">{message}</p>}
     {/* Keep focus inside the player until click. Premature focus transfer
         starts the app account check between mousedown and click. */}
     <div className="dc-lift-actions" onMouseDown={event=>event.preventDefault()}>
      <button type="button" className="button secondary" onClick={()=>toggle(false)}>{history?t('חזרה להיסטוריה','Back to history'):t('חזרה לאימון','Back to workout')}</button>
      <button type="button" className="button" disabled={!ready} onClick={save}>{saved?t('החלפת הסיכום','Replace summary'):t('שמירת סיכום','Save summary')}</button>
     </div>
    </div>
   </DialogContent>}
  </Dialog>
 </div>;
}
