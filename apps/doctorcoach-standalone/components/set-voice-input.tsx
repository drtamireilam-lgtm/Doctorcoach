'use client';
import {useEffect,useRef,useState} from 'react';
import {Mic,Square,Check,X} from 'lucide-react';
import {prepareLocalRecognition,readRecognitionEvent,joinDictation,type DictationLanguage,type LocalRecognition,type RecognitionHost} from '../lib/consultation-dictation';
import {parseSetDictation,type SetVoiceValues} from '../lib/set-dictation';
import {fromKg,type LoadUnit} from '../lib/load-units';
import {effortValue,type EffortScale} from '../lib/effort';
import type {Unit} from '../lib/training';
type Props={english:boolean;index:number;name:string;unit:Unit;displayUnit:LoadUnit;perSide:boolean;scale?:EffortScale;busy:boolean;onClose:()=>void;onApply:(values:SetVoiceValues)=>Promise<string|null>};
export function SetVoiceInput({english:en,index,name,unit,displayUnit,perSide,scale,busy,onClose,onApply}:Props){
 const t=(he:string,english:string)=>en?english:he;
 const [language,setLanguage]=useState<DictationLanguage>(en?'en-US':'he-IL'),[stage,setStage]=useState<'idle'|'checking'|'recording'|'stopping'>('idle'),[text,setText]=useState(''),[partial,setPartial]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[review,setReview]=useState<SetVoiceValues|null>(null),[saving,setSaving]=useState(false);
 const root=useRef<HTMLElement|null>(null),entry=useRef<HTMLTextAreaElement|null>(null),recognizer=useRef<LocalRecognition|null>(null),token=useRef(0),pending=useRef(false),applying=useRef(false);
 const active=stage!=='idle',disabled=busy||saving;
 function abort(){token.current++;pending.current=false;const r=recognizer.current;recognizer.current=null;if(r){r.onresult=null;r.onend=null;r.onerror=null;try{r.abort();}catch{}}}
 useEffect(()=>{
  entry.current?.focus();const interrupt=()=>{if(pending.current||recognizer.current){abort();setStage('idle');setPartial('');setNotice(t('ההכתבה נעצרה כשהמסך הוסתר.','Dictation stopped when the screen was hidden.'));}};
  const toggle=()=>{if(root.current?.closest('details:not([open]),[hidden]'))interrupt();};const visibility=()=>{if(document.visibilityState==='hidden')interrupt();};
  const observer=new MutationObserver(toggle);for(let node=root.current?.parentElement;node;node=node.parentElement)observer.observe(node,{attributes:true,attributeFilter:['hidden','open']});
  document.addEventListener('toggle',toggle,true);document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',interrupt);
  return()=>{observer.disconnect();document.removeEventListener('toggle',toggle,true);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',interrupt);abort();};
 },[]);
 async function start(){
  if(active||disabled||review)return;const id=++token.current;pending.current=true;setStage('checking');setNotice('');setError('');setPartial('');
  const r=await prepareLocalRecognition(window as unknown as RecognitionHost,language);if(token.current!==id)return;pending.current=false;
  if(document.visibilityState==='hidden'||root.current?.closest('details:not([open]),[hidden]')){setStage('idle');return;}
  if(!r){setStage('idle');setNotice(t('תמלול מקומי לא זמין. אפשר להשתמש במיקרופון המקלדת או להקליד.','Local recognition is unavailable. Use the keyboard microphone or type.'));entry.current?.focus();return;}
  recognizer.current=r;const seen=new Set<number>(),current=()=>token.current===id&&recognizer.current===r;
  r.onresult=e=>{if(!current())return;const v=readRecognitionEvent(e,seen);setPartial(v.partialText);if(v.finalText)setText(old=>joinDictation(old,v.finalText,' '));};
  r.onend=()=>{if(!current())return;recognizer.current=null;setStage('idle');setPartial('');};
  r.onerror=()=>{if(!current())return;abort();setStage('idle');setPartial('');setNotice(t('ההכתבה נעצרה. אפשר לערוך או לנסות שוב.','Dictation stopped. Edit or try again.'));};
  try{r.start();if(current())setStage('recording');}catch{abort();setStage('idle');setNotice(t('לא ניתן להתחיל הכתבה מקומית.','Could not start local dictation.'));}
 }
 const stop=()=>{if(stage==='checking'||stage==='stopping'||!recognizer.current){abort();setStage('idle');setPartial('');return;}try{setStage('stopping');recognizer.current.stop();}catch{abort();setStage('idle');setPartial('');}};
 const close=()=>{if(disabled)return;if((text.trim()||active)&&!window.confirm(t('לבטל את הדיווח הקולי שלא נשמר?','Discard this unsaved voice report?')))return;abort();onClose();};
 const amountLabel=unit==='reps'?t('חזרות','Reps'):unit==='seconds'?t('שניות','Seconds'):t('דקות','Minutes');
 const parse=()=>{const parsed=parseSetDictation(text,{unit,displayUnit,perSide});if(parsed.ok){setReview(parsed.values);setError('');}else setError(({incomplete:t('יש לציין משקל, כמות ו־RPE או RIR.','Specify weight, amount and RPE or RIR.'),ambiguous:t('הדיווח אינו חד משמעי. השאירו ערך אחד לכל שדה.','Report is ambiguous. Use one value per field.'),invalid:t('אחד הערכים מחוץ לטווח התקין.','A value is outside the allowed range.'),unit:t('יחידת הכמות אינה מתאימה לתרגיל.','Amount unit does not match this exercise.'),basis:t('המשקל הכולל / לכל צד אינו תואם להגדרת התרגיל.','Total/per-side load does not match the exercise.')})[parsed.reason]);};
 async function apply(){if(!review||active||disabled||applying.current)return;applying.current=true;setSaving(true);try{const failure=await onApply(review);if(failure)setError(failure);}finally{applying.current=false;setSaving(false);}}
 return <section ref={root} className="panel care-form set-voice-input" data-set-voice-input data-no-translate>
  <div className="care-row"><strong>{t('דיווח קולי','Voice report')} · {t('סט','Set')} {index+1} · <bdi>{name}</bdi></strong><button className="button secondary" type="button" disabled={disabled} onClick={close}><X size={16}/>{t('סגירה','Close')}</button></div>
  {!review?<><p className="care-muted">{t('אמרו את המשקל, הכמות ו־RPE בפועל.','Say the weight, amount and actual RPE.')} {unit==='reps'?t('למשל: עשיתי 80 קילו, 8 חזרות, RPE 7.','Example: I did 80 kg, 8 reps, RPE 7.'):t('ציינו את יחידת הזמן במפורש.','Specify the time unit explicitly.')}</p><label className="care-field">{t('שפת ההכתבה','Dictation language')}<select value={language} disabled={active||disabled} onChange={e=>setLanguage(e.target.value==='en-US'?'en-US':'he-IL')}><option value="he-IL">עברית</option><option value="en-US">English</option></select></label><button type="button" className="button secondary" data-set-voice-start disabled={disabled} onClick={active?stop:()=>void start()}>{active?<Square size={16}/>:<Mic size={16}/>} {stage==='recording'?t('עצירת הכתבה','Stop dictation'):active?t('ביטול','Cancel'):t('התחלת הכתבה מקומית','Start local dictation')}</button><p role="status" className="care-muted">{stage==='recording'?t('מקשיב עכשיו…','Listening…'):stage==='checking'?t('בודק תמיכה מקומית…','Checking local support…'):stage==='stopping'?t('מסיים תמלול…','Finishing…'):notice}</p>
  <label className="care-field">{t('התמלול','Transcript')}<textarea ref={entry} data-set-voice-transcript dir="auto" rows={3} value={text} readOnly={active||disabled} onChange={e=>{setText(e.target.value);setError('');}}/></label>{text.length>600&&<p role="alert" className="care-error">{t('הדיווח ארוך מדי. קצרו אותו לסט אחד.','Report is too long. Limit it to one set.')}</p>}{partial&&<p className="care-muted">{t('תמלול זמני: ','Interim: ')}{partial}</p>}<p className="care-muted">{t('המיקרופון המובנה פועל רק בתמלול מקומי נתמך. אחרת השתמשו בהקלדה או במיקרופון המקלדת לפי הגדרות הפרטיות.','Built-in recognition is local only. Otherwise type or use the device keyboard microphone according to your privacy settings.')}</p><button type="button" className="button primary" data-set-voice-review disabled={active||disabled||!text.trim()||text.length>600} onClick={parse}>{t('בדיקת הערכים','Review values')}</button></>:<>
  <p className="care-muted">{t('בדקו את שלושת הערכים שזוהו. יעד ה־RPE ודיווח הכאב לא ישתנו.','Check the three recognized values. Target effort and pain report will not be changed.')}</p><div className="care-grid two" data-set-voice-values><div><small>{t('משקל','Weight')}</small><strong dir="ltr">{Number(fromKg(review.weight,displayUnit).toFixed(4))} {displayUnit}</strong>{perSide&&<small>{t('לכל צד','Per side')}</small>}</div><div><small>{amountLabel}</small><strong>{review.amount}</strong></div><div><small>{scale==='rir'?'RIR':'RPE'} {t('בפועל','actual')}</small><strong>{effortValue(review.actualRpe,scale)}</strong></div></div><p className="care-muted" dir="auto">{text}</p><div className="care-actions"><button type="button" className="button secondary" disabled={disabled} onClick={()=>{setReview(null);setError('');}}>{t('תיקון התמלול','Edit transcript')}</button><button type="button" className="button primary" data-set-voice-apply disabled={disabled} onClick={()=>void apply()}><Check size={17}/>{t('אישור וסיום סט','Confirm and finish set')}</button></div></>}
  {error&&<p role="alert" className="care-error">{error}</p>}
 </section>;
}
