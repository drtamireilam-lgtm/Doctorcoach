'use client';
import {useEffect,useState} from 'react';
import {useLocalDictation} from '../hooks/use-local-dictation';
import {Mic,Square,ClipboardCheck,X} from 'lucide-react';
import {PROGRAM_DICTATION_LIMIT,parseProgramDictation,type ProgramDictationResult} from '../lib/program-dictation';
import type {WorkoutSection} from '../lib/workout-sections';
type Props={english:boolean;day:string;section:WorkoutSection;initialTranscript?:string;onClose:()=>void;onParsed:(parsed:ProgramDictationResult,transcript:string)=>boolean};
export function ProgramVoiceInput({english:en,day,section,initialTranscript='',onClose,onParsed}:Props){
 const t=(he:string,english:string)=>en?english:he;
 const {root,entry,active,action,status,language,changeLanguage,transcript,setTranscript,partial,localStatus,start,stop,abort,installPack}=useLocalDictation(en,initialTranscript);
 const [error,setError]=useState('');
 useEffect(()=>{root.current?.scrollIntoView({block:'nearest'});},[root]);
 const close=()=>{if((transcript.trim()||active)&&!window.confirm(t('לסגור ולבטל את ההכתבה שטרם הועברה לבדיקה?','Close and discard this unreviewed dictation?')))return;abort();onClose();};
 const parse=()=>{if(active||!transcript.trim()||transcript.length>PROGRAM_DICTATION_LIMIT)return;try{const result=parseProgramDictation(transcript,{language:en?'en':'he',defaultDay:day,defaultSection:section});if(result.unassigned.length){setError(t('יש שורות ללא יום אימון תקין. תקנו את התמלול לפני ההמשך: ','Some lines have an invalid workout day. Correct the transcript: ')+result.unassigned.join(' · ').slice(0,350));return;}if(!result.rows.length){setError(t('לא נמצאו תרגילים. הכתיבו תרגיל בכל שורה או משפט.','No exercises found. Dictate an exercise per sentence or line.'));return;}if(onParsed(result,transcript)){setError('');}}catch(e){setError((e as Error).message);}};
 return <section ref={root} className="panel care-form program-voice-input" data-program-voice-input data-no-translate>
  <div className="care-row"><div><span className="care-pill"><Mic size={15}/>{t('הכתבה קולית','Voice dictation')}</span><h3>{t('הכתיבו תוכנית אימון','Dictate a workout program')}</h3></div><button type="button" className="button secondary" onClick={close}><X size={17}/>{t('סגירה','Close')}</button></div>
  <p className="care-muted">{t('הכתיבו שם תרגיל, סטים, חזרות או משך, RPE/RIR, משקל, מנוחה וטמפו. ציינו יום או מספר אימון (1–7), וחימום או מתיחות. ללא יום מפורש ישמש האימון הנבחר. כל הערכים יעברו בדיקה לפני שמירת טיוטה.','Dictate the exercise, sets, reps or duration, RPE/RIR, weight, rest and tempo. Specify a weekday or session (1–7), warm-up or stretches. Without an explicit day the selected session is used. All values require review before draft save.')}</p>
  <p className="inline-note">{t('לדוגמה: יום ראשון. לחיצת חזה במוט, ארבעה סטים, שמונה חזרות, RPE 8, משקל 60 ק״ג, מנוחה שתי דקות. לאחר מכן סקוואט, שלושה סטים, שש עד שמונה חזרות, RPE 7.','Example: Sunday. Barbell bench press, four sets, eight reps, RPE 8, weight 60 kg, rest two minutes. Next exercise squat, three sets, six to eight reps, RPE 7.')}</p>
  <label className="care-field">{t('שפת ההכתבה','Dictation language')}<select value={language} disabled={active} onChange={e=>changeLanguage(e.target.value==='en-US'?'en-US':'he-IL')}><option value="he-IL">עברית</option><option value="en-US">English</option></select></label>
  <div className="care-actions"><button type="button" className="button primary" data-program-voice-start onClick={active?stop:()=>{setError('');void start();}}>{active?<Square size={17}/>:<Mic size={17}/>}{action}</button></div>
  <p className="care-muted">{t('התמלול המובנה נעשה רק כאשר הדפדפן מאשר תמלול מקומי. בשאר המכשירים אפשר להשתמש במיקרופון המקלדת בהתאם להגדרות הפרטיות, או להקליד.','Built-in speech starts only when the browser confirms on-device recognition. Otherwise use keyboard dictation according to device privacy settings, or type.')}</p>
  <p role="status" aria-live="polite" className="care-muted">{status}</p>
  {localStatus==='downloadable'&&<button type="button" data-program-voice-install className="button secondary" disabled={active} onClick={()=>void installPack()}>{t('הורדת חבילת שפה מקומית','Download local language pack')}</button>}
  <button type="button" data-program-voice-keyboard className="button secondary" disabled={active} onClick={()=>{entry.current?.focus();entry.current?.scrollIntoView({block:'nearest'});}}>{t('פתיחת מקלדת להכתבה','Open keyboard for dictation')}</button>
  <label className="care-field">{t('תמלול הניתן לעריכה','Editable transcript')}<textarea ref={entry} dir="auto" rows={7} data-program-voice-transcript value={transcript} readOnly={active} onChange={e=>{setTranscript(e.target.value);setError('');}}/></label>
  {partial&&<p className="care-muted">{t('תמלול זמני: ','Interim text: ')}{partial}</p>}
  {transcript.length>PROGRAM_DICTATION_LIMIT&&<p role="alert">{t('הטקסט ארוך מדי. קצרו אותו לפני ההמשך.','The transcript is too long. Shorten it before continuing.')}</p>}
  {error&&<p role="alert" className="care-error">{error}</p>}
  <div className="care-actions"><button data-program-voice-review type="button" className="button primary" disabled={active||!transcript.trim()||transcript.length>PROGRAM_DICTATION_LIMIT} onClick={parse}><ClipboardCheck size={17}/>{t('פענוח ובדיקת תוכנית','Parse and review program')}</button></div>
 </section>;
}

