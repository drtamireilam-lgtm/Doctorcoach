'use client';
import {useEffect,useRef,useState} from 'react';
import {Mic,Square,ClipboardCheck,X} from 'lucide-react';
import {inspectLocalRecognition,installLocalRecognition,readRecognitionEvent,joinDictation,type LocalRecognition,type RecognitionHost,type DictationLanguage,type LocalRecognitionAvailability} from '../lib/consultation-dictation';
import {PROGRAM_DICTATION_LIMIT,parseProgramDictation,type ProgramDictationResult} from '../lib/program-dictation';
import type {WorkoutSection} from '../lib/workout-sections';
type Props={english:boolean;day:string;section:WorkoutSection;initialTranscript?:string;onClose:()=>void;onParsed:(parsed:ProgramDictationResult,transcript:string)=>boolean};
type Stage='idle'|'checking'|'recording'|'stopping';
export function ProgramVoiceInput({english:en,day,section,initialTranscript='',onClose,onParsed}:Props){
 const t=(he:string,english:string)=>en?english:he;
 const [language,setLanguage]=useState<DictationLanguage>(en?'en-US':'he-IL'),[stage,setStage]=useState<Stage>('idle'),[transcript,setTranscript]=useState(initialTranscript),[partial,setPartial]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[localStatus,setLocalStatus]=useState<LocalRecognitionAvailability|null>(null);
 const root=useRef<HTMLElement|null>(null),input=useRef<HTMLTextAreaElement|null>(null),instance=useRef<LocalRecognition|null>(null),token=useRef(0),pending=useRef(false);
 const active=stage!=='idle';
 function abort(){token.current++;pending.current=false;const r=instance.current;instance.current=null;if(r){r.onresult=null;r.onend=null;r.onerror=null;try{r.abort();}catch{/* Already ended. */}}}
 useEffect(()=>{
  input.current?.focus();root.current?.scrollIntoView({block:'nearest'});
  const interrupt=()=>{if(instance.current||pending.current){abort();setStage('idle');setPartial('');setNotice(t('ההכתבה נעצרה כשהמסך הוסתר.','Dictation stopped when the screen was hidden.'));}};
  const toggle=()=>{if(root.current?.closest('details:not([open])'))interrupt();};
  const visibility=()=>{if(document.visibilityState==='hidden')interrupt();};
  document.addEventListener('toggle',toggle,true);document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',interrupt);
  return()=>{document.removeEventListener('toggle',toggle,true);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',interrupt);abort();};
 },[]);
 async function start(){
  if(active)return;const id=++token.current;pending.current=true;setStage('checking');setNotice('');setError('');setPartial('');
  const checked=await inspectLocalRecognition(window as unknown as RecognitionHost,language),r=checked.recognition;if(token.current!==id)return;
  pending.current=false;setLocalStatus(checked.status);
  if(document.visibilityState==='hidden'||root.current?.closest('details:not([open])')){setStage('idle');return;}
  if(!r){setStage('idle');setNotice(checked.status==='downloadable'?t('יש להוריד חבילת שפה מקומית לפני ההכתבה.','Download the local language pack before dictating.'):t('תמלול מקומי בשפה זו אינו זמין בדפדפן. אפשר להשתמש במיקרופון המקלדת או להקליד כאן.','Local recognition in this language is unavailable. Use the keyboard microphone or type here.'));return;}
  instance.current=r;const seen=new Set<number>(),current=()=>token.current===id&&instance.current===r;
  r.onresult=e=>{if(!current())return;const next=readRecognitionEvent(e,seen);setPartial(next.partialText);if(next.finalText)setTranscript(s=>joinDictation(s,next.finalText,' '));};
  r.onend=()=>{if(!current())return;instance.current=null;setStage('idle');setPartial('');};
  r.onerror=()=>{if(!current())return;abort();setStage('idle');setPartial('');setNotice(t('ההכתבה המקומית לא הצליחה. אפשר לערוך או לנסות שוב.','Local dictation could not continue. Edit or try again.'));};
  try{r.start();if(current())setStage('recording');}catch{abort();setStage('idle');setNotice(t('לא ניתן היה להתחיל הכתבה מקומית.','Could not start local dictation.'));}
 }
 async function installPack(){if(active||localStatus!=='downloadable')return;const id=++token.current;pending.current=true;setStage('checking');setNotice('');const ok=await installLocalRecognition(window as unknown as RecognitionHost,language);if(token.current!==id)return;pending.current=false;setStage('idle');setLocalStatus(ok?null:'downloadable');setNotice(ok?t('חבילת השפה הותקנה. לחצו שוב על הכתבה מקומית.','Language pack installed. Start local dictation again.'):t('התקנת השפה לא הושלמה. נסו שוב או השתמשו במקלדת.','Language installation did not finish. Retry or use the keyboard.'));}
 const stop=()=>{if(stage==='checking'||stage==='stopping'||!instance.current){abort();setStage('idle');setPartial('');return;}try{setStage('stopping');instance.current.stop();}catch{abort();setStage('idle');setPartial('');}};
 const close=()=>{if((transcript.trim()||active)&&!window.confirm(t('לסגור ולבטל את ההכתבה שטרם הועברה לבדיקה?','Close and discard this unreviewed dictation?')))return;abort();onClose();};
 const parse=()=>{if(active||!transcript.trim()||transcript.length>PROGRAM_DICTATION_LIMIT)return;try{const result=parseProgramDictation(transcript,{language:en?'en':'he',defaultDay:day,defaultSection:section});if(result.unassigned.length){setError(t('יש שורות ללא יום אימון תקין. תקנו את התמלול לפני ההמשך: ','Some lines have an invalid workout day. Correct the transcript: ')+result.unassigned.join(' · ').slice(0,350));return;}if(!result.rows.length){setError(t('לא נמצאו תרגילים. הכתיבו תרגיל בכל שורה או משפט.','No exercises found. Dictate an exercise per sentence or line.'));return;}if(onParsed(result,transcript)){setError('');}}catch(e){setError((e as Error).message);}};
 return <section ref={root} className="panel care-form program-voice-input" data-program-voice-input data-no-translate>
  <div className="care-row"><div><span className="care-pill"><Mic size={15}/>{t('הכתבה קולית','Voice dictation')}</span><h3>{t('הכתיבו תוכנית אימון','Dictate a workout program')}</h3></div><button type="button" className="button secondary" onClick={close}><X size={17}/>{t('סגירה','Close')}</button></div>
  <p className="care-muted">{t('הכתיבו שם תרגיל, סטים, חזרות או משך, RPE/RIR, משקל, מנוחה וטמפו. ציינו יום או מספר אימון (1–7), וחימום או מתיחות. ללא יום מפורש ישמש האימון הנבחר. כל הערכים יעברו בדיקה לפני שמירת טיוטה.','Dictate the exercise, sets, reps or duration, RPE/RIR, weight, rest and tempo. Specify a weekday or session (1–7), warm-up or stretches. Without an explicit day the selected session is used. All values require review before draft save.')}</p>
  <p className="inline-note">{t('לדוגמה: יום ראשון. לחיצת חזה במוט, ארבעה סטים, שמונה חזרות, RPE 8, משקל 60 ק״ג, מנוחה שתי דקות. לאחר מכן סקוואט, שלושה סטים, שש עד שמונה חזרות, RPE 7.','Example: Sunday. Barbell bench press, four sets, eight reps, RPE 8, weight 60 kg, rest two minutes. Next exercise squat, three sets, six to eight reps, RPE 7.')}</p>
  <label className="care-field">{t('שפת ההכתבה','Dictation language')}<select value={language} disabled={active} onChange={e=>setLanguage(e.target.value==='he-IL'?'he-IL':'en-US')}><option value="he-IL">עברית</option><option value="en-US">English</option></select></label>
  <div className="care-actions"><button type="button" className="button primary" data-program-voice-start onClick={active?stop:()=>void start()}>{active?<Square size={17}/>:<Mic size={17}/>}{stage==='checking'?t('ביטול בדיקת תמיכה','Cancel support check'):stage==='recording'?t('עצירת הכתבה','Stop dictation'):stage==='stopping'?t('ביטול המתנה','Cancel finishing'):t('התחלת הכתבה מקומית','Start local dictation')}</button></div>
  <p className="care-muted">{t('התמלול המובנה נעשה רק כאשר הדפדפן מאשר תמלול מקומי. בשאר המכשירים אפשר להשתמש במיקרופון המקלדת בהתאם להגדרות הפרטיות, או להקליד.','Built-in speech starts only when the browser confirms on-device recognition. Otherwise use keyboard dictation according to device privacy settings, or type.')}</p>
  <p role="status" aria-live="polite" className="care-muted">{stage==='checking'?t('בודק תמיכה מקומית…','Checking local support…'):stage==='recording'?t('מקשיב עכשיו…','Listening…'):stage==='stopping'?t('מסיים תמלול…','Finishing…'):notice}</p>
  {localStatus==='downloadable'&&<button type="button" data-program-voice-install className="button secondary" disabled={active} onClick={()=>void installPack()}>{t('הורדת חבילת שפה מקומית','Download local language pack')}</button>}
  <button type="button" data-program-voice-keyboard className="button secondary" disabled={active} onClick={()=>{input.current?.focus();input.current?.scrollIntoView({block:'nearest'});}}>{t('פתיחת מקלדת להכתבה','Open keyboard for dictation')}</button>
  <label className="care-field">{t('תמלול הניתן לעריכה','Editable transcript')}<textarea ref={input} dir="auto" rows={7} data-program-voice-transcript value={transcript} readOnly={active} onChange={e=>{setTranscript(e.target.value);setError('');}}/></label>
  {partial&&<p className="care-muted">{t('תמלול זמני: ','Interim text: ')}{partial}</p>}
  {transcript.length>PROGRAM_DICTATION_LIMIT&&<p role="alert">{t('הטקסט ארוך מדי. קצרו אותו לפני ההמשך.','The transcript is too long. Shorten it before continuing.')}</p>}
  {error&&<p role="alert" className="care-error">{error}</p>}
  <div className="care-actions"><button data-program-voice-review type="button" className="button primary" disabled={active||!transcript.trim()||transcript.length>PROGRAM_DICTATION_LIMIT} onClick={parse}><ClipboardCheck size={17}/>{t('פענוח ובדיקת תוכנית','Parse and review program')}</button></div>
 </section>;
}

