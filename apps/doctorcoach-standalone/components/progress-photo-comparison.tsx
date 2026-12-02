'use client';
import {useEffect,useId,useRef,useState} from 'react';
import {useLanguage} from './language-provider';
import {israelDay} from '../lib/workout-context';
import {progressPhotoTypes,validPhotoDates,validProgressPhoto} from '../lib/progress-photo';
type Slot='earlier'|'later';
type Photo={url:string;date:string;error:boolean};
const slots:Slot[]=['earlier','later'];
const empty=():Photo=>({url:'',date:'',error:false});
export function ProgressPhotoComparison(){
 const en=useLanguage().language==='en',t=(h:string,e:string)=>en?e:h,id=useId(),today=israelDay(new Date().toISOString());
 const [photos,setPhotos]=useState<Record<Slot,Photo>>({earlier:empty(),later:empty()}),[error,setError]=useState<Slot|null>(null);
 const urls=useRef<Record<Slot,string>>({earlier:'',later:''});
 function release(slot:Slot){if(urls.current[slot])URL.revokeObjectURL(urls.current[slot]);urls.current[slot]='';}
 useEffect(()=>()=>{for(const slot of slots)release(slot);},[]);
 function choose(slot:Slot,file:File|undefined){
  if(!file)return;
  if(!validProgressPhoto(file)){setError(slot);return;}
  const url=URL.createObjectURL(file);release(slot);urls.current[slot]=url;
  setPhotos(prev=>({...prev,[slot]:{url,date:prev[slot].date,error:false}}));setError(null);
 }
 function remove(slot:Slot){release(slot);setPhotos(prev=>({...prev,[slot]:empty()}));setError(null);}
 function clear(){for(const slot of slots)release(slot);setPhotos({earlier:empty(),later:empty()});setError(null);}
 const validDates=validPhotoDates(photos.earlier.date,photos.later.date,today);
 return <section className="panel care-stack dc-photo-compare" data-no-translate data-photo-compare dir={en?'ltr':'rtl'} aria-labelledby={id}>
  <header className="dc-month-header"><h2 id={id}>{t('השוואת תמונות אישית','Personal photo comparison')}</h2>{slots.some(slot=>photos[slot].url)&&<button type="button" className="button secondary" onClick={clear}>{t('ניקוי תמונות','Clear photos')}</button>}</header>
  <p className="care-muted">{t('בחרו שתי תמונות מהמכשיר. הן מוצגות רק במסך זה, אינן נשלחות לשרת, אינן נשמרות בחשבון, ונמחקות מהתצוגה ביציאה ממסך ההתקדמות. אין ניתוח מבנה גוף או ציון לתמונות.','Choose two photos from your device. They stay in this view, are not uploaded or saved to your account, and are cleared on leaving the progress screen. No body analysis or photo score.')}</p>
  <div className="dc-photo-grid">{slots.map(slot=>{
   const p=photos[slot],label=slot==='earlier'?t('תמונה מוקדמת','Earlier photo'):t('תמונה מאוחרת','Later photo');
   return <article key={slot} className="dc-photo-slot">
    <strong>{label}</strong>
    <div className="dc-photo-frame">{p.url&&!p.error?<img src={p.url} alt={label} onError={()=>{if(urls.current[slot]===p.url){release(slot);setPhotos(prev=>({...prev,[slot]:{...prev[slot],url:'',error:true}}));}}}/>:<span>{t('טרם נבחרה תמונה','No photo selected')}</span>}</div>
    <label className="care-field">{t('בחירת תמונה','Choose photo')} · {label}<input aria-label={label} type="file" accept={progressPhotoTypes.join(',')} onChange={e=>{choose(slot,e.target.files?.[0]);e.target.value='';}}/></label>
    <label className="care-field">{t('תאריך צילום (רשות)','Photo date (optional)')}<input type="date" min="1900-01-01" max={today} value={p.date} onChange={e=>setPhotos(prev=>({...prev,[slot]:{...prev[slot],date:e.target.value}}))}/></label>
    {error===slot&&<p role="alert">{t('בחרו JPEG, PNG או WebP עד 15MB.','Choose JPEG, PNG or WebP up to 15 MB.')}</p>}
    {p.error&&<p role="alert">{t('לא ניתן לפתוח את התמונה.','The image could not be opened.')}</p>}
    {p.url&&<button type="button" className="button secondary" onClick={()=>remove(slot)}>{t('הסרת תמונה','Remove photo')}</button>}
   </article>;
  })}</div>
  {!validDates&&<p role="alert">{t('בדקו את התאריכים: תמונה מוקדמת צריכה להיות לפני התמונה המאוחרת, ללא תאריך עתידי.','Check dates: the earlier photo must not be after the later one, and neither can be in the future.')}</p>}
 </section>;
}
