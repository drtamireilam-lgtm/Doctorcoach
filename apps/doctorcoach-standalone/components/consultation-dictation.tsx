'use client';
import {useState} from 'react';
import {useLocalDictation} from '../hooks/use-local-dictation';
import {Mic,Square,X,CheckCircle2} from 'lucide-react';
import {consultationFields,type ConsultationContent,type ConsultationTextKey} from '../lib/consultation-summary';
import {DICTATION_LIMIT,dictationFits,dictationKeys,joinDictation,mergeDictation,proposedDictation,type DictationSections,type DictationTarget} from '../lib/consultation-dictation';

type Props={target:DictationTarget;content:ConsultationContent;en:boolean;onApply:(content:ConsultationContent)=>void;onClose:()=>void};
export function ConsultationDictation({target,content,en,onApply,onClose}:Props){
 const t=(he:string,english:string)=>en?english:he;
 const {root,entry,active,action,status,language,changeLanguage,transcript,setTranscript,partial,localStatus,start,stop,abort,installPack}=useLocalDictation(en);
 const [review,setReview]=useState<DictationSections|null>(null),[unassigned,setUnassigned]=useState(''),[destination,setDestination]=useState<ConsultationTextKey>('reason');
 const selected=consultationFields.find(f=>f.key===target);
 function close(){
  if((transcript.trim()||active||review)&&!window.confirm(t('לסגור ולבטל את ההכתבה שלא הוכנסה לסיכום?','Close and discard dictation not added to the summary?')))return;
  abort();onClose();
 }
 function makeReview(){
  if(active||!transcript.trim()||transcript.length>DICTATION_LIMIT)return;
  const proposal=proposedDictation(target,transcript);setReview(proposal.sections);setUnassigned(proposal.unassigned);
 }
 const valid=!!review&&dictationKeys.some(key=>review[key].trim())&&!unassigned.trim()&&dictationFits(content,review);
 function apply(){if(!review||!valid||active)return;onApply(mergeDictation(content,review));}
 return <section ref={root} className="panel care-form consultation-dictation" aria-label={t('הכתבה לסיכום ייעוץ','Consultation dictation')} data-consultation-dictation={target}>
  <div className="care-row"><div><span className="care-pill"><Mic size={15}/>{t('הכתבה','Dictation')}</span><h3>{selected?(en?selected.en:selected.he):t('הכתבת ייעוץ מלא','Dictate full consultation')}</h3></div><button type="button" className="button secondary" onClick={close}><X size={17}/>{t('סגירה','Close')}</button></div>
  {!review?<><p className="care-muted">{t('ההכתבה המובנית מופעלת רק כשהדפדפן מאשר תמלול מקומי במכשיר. במכשיר אחר השתמשו בהקלדה או במיקרופון של המקלדת, אם מדיניות הפרטיות של המכשיר מאפשרת זאת.','Built-in dictation starts only if the browser confirms on-device recognition. Otherwise type, or use the keyboard microphone if your device privacy policy permits it.')}</p>
  {target==='full'&&<p className="inline-note">{t('דברו בחופשיות. כדי לחלק אוטומטית לשדות אמרו למשל ״סעיף סיבת הפנייה״, ״סעיף ממצאים״, ״סעיף המלצות״, ״סעיף מגבלות אימון״ או ״סעיף בדיקות״. טקסט ללא כותרת ימתין לשיוך ידני.','Speak freely. For automatic section splitting say “section reason”, “section findings”, “section recommendations”, “section training restrictions”, or “section tests”. Unlabelled text waits for manual assignment.')}</p>}
  <label className="care-field">{t('שפת ההכתבה','Dictation language')}<select value={language} disabled={active} onChange={e=>changeLanguage(e.target.value==='en-US'?'en-US':'he-IL')}><option value="he-IL">עברית</option><option value="en-US">English</option></select></label>
  <div className="care-actions"><button type="button" data-dictation-start className="button primary" onClick={active?stop:()=>void start()}>{active?<Square size={18}/>:<Mic size={18}/>}{action}</button></div>
  <p role="status" aria-live="polite" className="care-muted">{status}</p>
  {localStatus==='downloadable'&&<button type="button" data-dictation-install className="button secondary" disabled={active} onClick={()=>void installPack()}>{t('הורדת חבילת שפה מקומית','Download local language pack')}</button>}
  <button type="button" data-dictation-keyboard className="button secondary" disabled={active} onClick={()=>{entry.current?.focus();entry.current?.scrollIntoView({block:'nearest'});}}>{t('פתיחת מקלדת להכתבה','Open keyboard for dictation')}</button>
  <p className="care-muted">{t('באייפון: הפעילו הכתבה בהגדרות המקלדת, פתחו את המקלדת ולחצו על המיקרופון שלה. השתמשו בה רק אם מדיניות הפרטיות של המכשיר מתאימה לתיעוד הרפואי.','On iPhone, enable Dictation in keyboard settings, open the keyboard and tap its microphone. Use it only if your device privacy policy is appropriate for medical records.')}</p>
  <label className="care-field">{t('תמלול הניתן לעריכה','Editable transcript')}<textarea ref={entry} data-dictation-transcript rows={6} dir="auto" value={transcript} readOnly={active} onChange={e=>setTranscript(e.target.value)} /></label>
  {partial&&<p className="care-muted" aria-live="off">{t('תמלול זמני:','Interim text:')} {partial}</p>}
  {transcript.length>DICTATION_LIMIT&&<p role="alert">{t('הטקסט ארוך מדי. קצרו אותו לפני המשך.','Transcript is too long. Shorten it before continuing.')}</p>}
  <div className="care-actions"><button type="button" data-dictation-review className="button primary" disabled={active||!transcript.trim()||transcript.length>DICTATION_LIMIT} onClick={makeReview}>{t('בדיקה לפני הכנסה לסיכום','Review before adding')}</button></div>
  </>:<>
  <p className="inline-note">{t('בדקו מונחים רפואיים, מספרים ושלילות. אפשר לערוך כל חלק. הטקסט יתווסף לתוכן הקיים, ללא דריסה, ללא שמירה וללא שיתוף אוטומטי.','Check medical terms, numbers and negations. Edit any section. Text is appended to existing content, never overwritten, saved or shared automatically.')}</p>
  {unassigned.trim()&&<section className="care-form"><label className="care-field">{t('טקסט שטרם שויך לשדה','Unassigned text')}<textarea data-dictation-unassigned rows={3} value={unassigned} onChange={e=>setUnassigned(e.target.value)}/></label><label className="care-field">{t('שיוך לשדה','Assign to section')}<select value={destination} onChange={e=>{const key=dictationKeys.find(k=>k===e.target.value);if(key)setDestination(key);}}>{consultationFields.map(f=><option key={f.key} value={f.key}>{en?f.en:f.he}</option>)}</select></label><button type="button" className="button secondary" data-dictation-assign onClick={()=>{setReview(r=>r?{...r,[destination]:joinDictation(r[destination],unassigned)}:r);setUnassigned('');}}>{t('הוספת הטקסט לשדה שנבחר','Add to selected section')}</button></section>}
  {consultationFields.filter(f=>target==='full'||target===f.key).map(f=><label className="care-field" key={f.key}>{en?f.en:f.he}<textarea data-dictation-review-field={f.key} rows={3} dir="auto" value={review[f.key]} onChange={e=>setReview(r=>r?{...r,[f.key]:e.target.value}:r)}/></label>)}
  {!dictationFits(content,review)&&<p role="alert">{t('אחד השדות יעבור את מגבלת 4,000 התווים לאחר ההוספה. ערכו את הטקסט כדי להמשיך.','A field would exceed 4,000 characters after appending. Edit the text to continue.')}</p>}
  <div className="care-actions"><button type="button" className="button secondary" onClick={()=>{if(window.confirm(t('לחזור לתמלול המקורי? שינויי השיוך והעריכה במסך הבדיקה יאבדו.','Return to the original transcript? Review edits and assignments will be lost.')))setReview(null);}}>{t('חזרה לתמלול','Back to transcript')}</button><button type="button" data-dictation-apply className="button primary" disabled={!valid} onClick={apply}><CheckCircle2 size={17}/>{t('אישור והכנסה לטיוטה','Confirm and add to draft')}</button></div>
  </>}
 </section>;
}

