'use client';
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Mic,Square,Check,X} from 'lucide-react';
import {inspectLocalRecognition,recognitionConstructors,joinDictation,type DictationLanguage,type LocalRecognition,type RecognitionHost} from '../lib/consultation-dictation';
import {useLocalLanguagePack} from '../hooks/use-local-dictation';
import {createSetRecognitionReader,prepareWorkoutBrowserRecognition,recognitionFailure} from '../lib/training-voice-recognition';
import {parseSetDictation,type SetVoiceValues} from '../lib/set-dictation';
import {fromKg,loadCommaHint,type LoadUnit} from '../lib/load-units';
import {effortValue,type EffortScale} from '../lib/effort';
import type {Unit} from '../lib/training';
type Props={english:boolean;index:number;name:string;unit:Unit;displayUnit:LoadUnit;perSide:boolean;scale?:EffortScale;busy:boolean;checkingSession:boolean;anchor:string;stale:boolean;onPendingChange:(anchor:string|null)=>void;onClose:()=>void;onApply:(values:SetVoiceValues)=>Promise<string|null>};
export function SetVoiceInput({english:en,index,name,unit,displayUnit,perSide,scale,busy,checkingSession,anchor,stale,onPendingChange,onClose,onApply}:Props){
 const t=(he:string,english:string)=>en?english:he;
 const [language,setLanguage]=useState<DictationLanguage>(en?'en-US':'he-IL'),[stage,setStage]=useState<'idle'|'checking'|'starting'|'recording'|'stopping'>('idle'),[text,setText]=useState(''),[partial,setPartial]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState(''),[review,setReview]=useState<SetVoiceValues|null>(null),[saving,setSaving]=useState(false);
 const {localStatus,setPack,resetPack,installPack}=useLocalLanguagePack(en,setNotice);
 const [incompleteSpeech,setIncompleteSpeech]=useState(false);
 const [decimalRisk,setDecimalRisk]=useState(false),[scaleRisk,setScaleRisk]=useState(false);
 const [unitRisk,setUnitRisk]=useState(false);
 const [durationRisk,setDurationRisk]=useState(false);
 const [painRisk,setPainRisk]=useState(false);
 const [targetRisk,setTargetRisk]=useState(false);
 const [basisRisk,setBasisRisk]=useState(false);
 const [valuesChecked,setValuesChecked]=useState(false);
 const [providerConsent,setProviderConsent]=useState(false),[providerAvailable,setProviderAvailable]=useState(false);
 const timeout=useRef<ReturnType<typeof setTimeout>|null>(null),stopping=useRef(false);
 const root=useRef<HTMLElement|null>(null),entry=useRef<HTMLTextAreaElement|null>(null),recognizer=useRef<LocalRecognition|null>(null),token=useRef(0),pending=useRef(false),applying=useRef(false);
 const active=stage!=='idle',disabled=busy||saving;
 // Only share whether leaving would interrupt a report. The transcript
 // stays in this editor until the user confirms or discards it.
 const unsaved=active||!!text.trim();
 useEffect(()=>{
  if(!unsaved)return;
  onPendingChange(anchor);
  return()=>onPendingChange(null);
 },[unsaved,anchor,onPendingChange]);
 // Display preferences can change in a different tab while speech is pending.
 // Keep a reviewed mass in kg. Re-parsing an existing transcript after a
 // switch needs an explicit unit, even if the display later switches back.
 const implicitUnit=useRef<LoadUnit|null>(displayUnit);
 useEffect(()=>{
  if(!active&&!text.trim())implicitUnit.current=displayUnit;
  else if(implicitUnit.current!==displayUnit)implicitUnit.current=null;
 },[active,text,displayUnit]);
 function clearRecognitionTimeout(){stopping.current=false;if(timeout.current!==null){clearTimeout(timeout.current);timeout.current=null;}}
 function abort(){clearRecognitionTimeout();token.current++;pending.current=false;const r=recognizer.current;recognizer.current=null;if(r){r.onresult=null;r.onend=null;r.onerror=null;r.onstart=null;try{r.abort();}catch{}}}
 function interrupt(){
  // Hiding the report also ends an unused opt-in. Preserve any typed text.
  setProviderConsent(false);
  if(!pending.current&&!recognizer.current)return;
  abort();setStage('idle');setPartial('');
  setNotice(t('ההכתבה נעצרה כשהמסך הוסתר.','Dictation stopped when the screen was hidden.'));
 }
 // A focus-only account check covers the workout without hiding the tab.
 // Cancel pending startup too, and require fresh consent before a retry.
 useLayoutEffect(()=>{
  if(!checkingSession)return;
  interrupt();
 },[checkingSession]);
 useEffect(()=>{
  entry.current?.focus();setProviderAvailable(recognitionConstructors(window as unknown as RecognitionHost).length>0);
  const toggle=()=>{if(root.current?.closest('details:not([open]),[hidden]'))interrupt();};const visibility=()=>{if(document.visibilityState==='hidden')interrupt();};
  const observer=new MutationObserver(toggle);for(let node=root.current?.parentElement;node;node=node.parentElement)observer.observe(node,{attributes:true,attributeFilter:['hidden','open']});
  document.addEventListener('toggle',toggle,true);document.addEventListener('visibilitychange',visibility);window.addEventListener('pagehide',interrupt);
  return()=>{observer.disconnect();document.removeEventListener('toggle',toggle,true);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('pagehide',interrupt);abort();};
 },[]);
 // If another tab changed this set, keep finalized text available to
 // copy. Never let a late callback append to it or apply it to a new row.
 useEffect(()=>{
  if(!stale)return;
  abort();
  setStage('idle');
  setPartial('');
  setProviderConsent(false);
  if(!text.trim())onClose();
 },[stale,text,onClose]);
 function runRecognition(r:LocalRecognition,id:number){
  recognizer.current=r;const readResult=createSetRecognitionReader({unit,displayUnit,perSide}),current=()=>token.current===id&&recognizer.current===r;let heard=false;
  const markStarted=()=>{if(!current()||stopping.current)return;clearRecognitionTimeout();setStage('recording');};
  r.onstart=markStarted;
  // A complete-looking result (e.g. RPE 6) can still have an interim
  // suffix ("and a half"). Only a final result from this run can resolve it.
  const earlierDecimalRisk=decimalRisk&&!!text.trim();
  const earlierScaleRisk=scaleRisk&&!!text.trim();
  const earlierUnitRisk=unitRisk&&!!text.trim();
  const earlierDurationRisk=durationRisk&&!!text.trim();
  const earlierPainRisk=painRisk&&!!text.trim();
  const earlierTargetRisk=targetRisk&&!!text.trim();
  const earlierBasisRisk=basisRisk&&!!text.trim();
  const earlierGap=incompleteSpeech&&!!text.trim();
  r.onresult=e=>{
   if(!current())return;
   markStarted();
   const v=readResult(e);
   setPartial(v.partialText);
   setDecimalRisk(earlierDecimalRisk||v.decimalRisk);
   setScaleRisk(earlierScaleRisk||v.scaleRisk);
   setUnitRisk(earlierUnitRisk||v.unitRisk);
   setDurationRisk(earlierDurationRisk||v.durationRisk);
   setPainRisk(earlierPainRisk||v.painRisk);
   setTargetRisk(earlierTargetRisk||v.targetRisk);
   setBasisRisk(earlierBasisRisk||v.basisRisk);
   setIncompleteSpeech(earlierGap||v.incomplete);
   if(v.finalText){heard=true;setText(old=>joinDictation(old,v.finalText,' '));}
  };
  r.onend=()=>{if(!current())return;clearRecognitionTimeout();recognizer.current=null;setStage('idle');setPartial('');if(!heard)setNotice(t('לא התקבל תמלול. בדקו את הרשאות המיקרופון או השתמשו במקלדת.','No transcript received. Check microphone permissions or use the keyboard.'));};
  r.onerror=e=>{if(!current())return;abort();setStage('idle');setPartial('');setNotice(recognitionFailure(e.error,en));};
  try{
   // start() can return before the engine has actually started listening.
   // Arm this first so even synchronous start/result events cancel it.
   setStage('starting');
   timeout.current=setTimeout(()=>{
    if(!current())return;
    abort();setStage('idle');setPartial('');
    setNotice(t('ההכתבה לא התחילה. אפשר לנסות שוב או להשתמש במקלדת.','Dictation did not start. Try again or use the keyboard.'));
   },12000);
   r.start();
  }catch{abort();setStage('idle');setNotice(recognitionFailure('service-not-allowed',en));}
 }
 async function start(){
  if(active||disabled||review)return;const id=++token.current;pending.current=true;resetPack();setStage('checking');setNotice('');setError('');setPartial('');setProviderConsent(false);
  timeout.current=setTimeout(()=>{
   if(token.current!==id||!pending.current)return;
   abort();setStage('idle');
   setNotice(t('בדיקת התמיכה המקומית התעכבה. אפשר להמשיך במקלדת או לנסות שוב.','Local speech check timed out. Use the keyboard or try again.'));
  },5000);
  const result=await inspectLocalRecognition(window as unknown as RecognitionHost,language);
  // A late availability result must never cancel a retry or start its microphone.
  if(token.current!==id)return;
  clearRecognitionTimeout();pending.current=false;
  if(document.visibilityState==='hidden'||root.current?.closest('details:not([open]),[hidden]')){setStage('idle');return;}
  setPack(result.pack??null);
  if(!result.recognition){setStage('idle');setNotice(result.status==='downloadable'?t('חבילת השפה המקומית עדיין לא הותקנה. אפשר להוריד אותה.','The local language pack is not installed. Download it first.'):t('תמלול מקומי לא זמין. אפשר לבחור הכתבת דפדפן או מיקרופון מקלדת.','Local recognition is unavailable. Choose browser dictation or keyboard microphone.'));return;}
  runRecognition(result.recognition,id);
 }
 function startProvider(){
  if(active||disabled||review||!providerConsent||!providerAvailable)return;
  if(document.visibilityState==='hidden'||root.current?.closest('details:not([open]),[hidden]')){interrupt();return;}
  const id=++token.current;resetPack();setProviderConsent(false);setNotice('');setError('');setPartial('');
  const r=prepareWorkoutBrowserRecognition(window as unknown as RecognitionHost,language,true);
  if(!r){setNotice(t('מנגנון הדיבור אינו זמין בדפדפן הזה. השתמשו במיקרופון המקלדת.','Speech recognition is unavailable in this browser. Use keyboard dictation.'));return;}
  // No await between direct approved gesture and the browser start call.
  runRecognition(r,id);
 }
 const stop=()=>{
  const r=recognizer.current;
  if(stage!=='recording'||!r){abort();setStage('idle');setPartial('');return;}
  // stop() can emit final text synchronously or never deliver an end event.
  // Keep accepting final chunks without returning to the recording state.
  const id=token.current;
  const recover=()=>{
   if(token.current!==id||recognizer.current!==r)return;
   abort();setStage('idle');setPartial('');
   setNotice(t('ההכתבה נעצרה. בדקו את התמלול והשלימו במקלדת את מה שחסר.','Dictation stopped. Check the transcript and use the keyboard to fill in anything missing.'));
  };
  stopping.current=true;
  setStage('stopping');
  timeout.current=setTimeout(recover,5000);
  try{r.stop();}catch{recover();}
 };
 const close=()=>{if(disabled)return;if((text.trim()||active)&&!window.confirm(t('לבטל את הדיווח הקולי שלא נשמר?','Discard this unsaved voice report?')))return;abort();onClose();};
 const amountLabel=unit==='reps'?t('חזרות','Reps'):unit==='seconds'?t('שניות','Seconds'):t('דקות','Minutes');
 const example=unit==='seconds'?t('לדוגמה, 0 קילו, דקה וחצי, RPE 7. אפשר גם לכתוב 90 שניות.','For example, 0 kg, a minute and a half, RPE 7. You can also enter 90 seconds.'):
  unit==='minutes'?t('ציינו דקות שלמות, למשל 0 קילו, 2 דקות, RPE 7.','Use whole minutes, for example 0 kg, 2 minutes, RPE 7.'):
  scale==='rir'?t('לדוגמה, עשיתי 80 קילו, 8 חזרות עם שתי חזרות ברזרבה.','For example, I did 80 kg, 8 reps with two reps in reserve.'):
  t('לדוגמה, עשיתי 80 קילו, 8 חזרות, מאמץ 7 מתוך 10.','For example, I did 80 kg, 8 reps, effort 7 out of 10.');
 const parse=()=>{if(painRisk)return;const parsed=parseSetDictation(text,{unit,displayUnit,perSide,requireMassUnit:implicitUnit.current!==displayUnit});if(parsed.ok){setProviderConsent(false);setValuesChecked(false);setReview(parsed.values);setError('');}else setError(({
  loadComma:loadCommaHint(en),
  massUnit:t('יחידת התצוגה השתנתה. הוסיפו קילו או פאונד אחרי המשקל ובדקו שוב.','The display unit changed. Add kg or lb after the weight and review again.'),
  unfinished:t('סוף הדיווח לא ברור. השלימו או תקנו את התמלול והשאירו רק את המאמץ בפועל.','The report ends mid-phrase. Finish or edit the transcript and keep only the actual effort.'),
  incomplete:t('יש לציין משקל, כמות ו־RPE או RIR.','Specify weight, amount and RPE or RIR.'),decimal:t('בדקו את הנקודה או הפסיק. לחצי כתבו 0.5. בין שדות הצמידו את הפסיק לשדה הקודם והוסיפו רווח אחריו.','Check the decimal mark. Write 0.5 for half. Between fields, place the comma directly after the previous field and follow it with a space.'),ambiguous:unit==='seconds'?t('הדיווח אינו חד משמעי. כתבו משך אחד בשניות, למשל 90 שניות, ומשקל ומאמץ פעם אחת כל אחד.','Report is ambiguous. Enter one duration in seconds, such as 90 seconds, and one weight and effort rating.'):t('הדיווח אינו חד משמעי. השאירו ערך אחד לכל שדה.','Report is ambiguous. Use one value per field.'),invalid:t('אחד הערכים מחוץ לטווח התקין.','A value is outside the allowed range.'),unit:t('יחידת הכמות אינה מתאימה לתרגיל.','Amount unit does not match this exercise.'),basis:t('המשקל הכולל / לכל צד אינו תואם להגדרת התרגיל.','Total/per-side load does not match the exercise.')})[parsed.reason]);};
 const requiresCheck=targetRisk||decimalRisk||scaleRisk||unitRisk||basisRisk||durationRisk;
 const needsReviewCheck=requiresCheck&&!valuesChecked;
 async function apply(){if(!review||needsReviewCheck||active||disabled||applying.current)return;applying.current=true;setSaving(true);try{const failure=await onApply(review);if(failure)setError(failure);}finally{applying.current=false;setSaving(false);}}
 const decimalNotice=!stale&&!active&&decimalRisk&&!!text.trim()&&<p role="alert" className="care-error" data-set-voice-decimal>
   {t('ייתכן שהנקודה העשרונית זזה או שחלק מהמספר נשמט בהכתבה. בדקו את המשקל ואת המאמץ, למשל 12.5 לעומת 125 ק״ג או RIR 0.5 לעומת RIR 5.','Dictation may have moved the decimal point or dropped part of a number. Check load and effort, for example 12.5 versus 125 kg or RIR 0.5 versus RIR 5.')}
  </p>;
 const painNotice=!stale&&!active&&painRisk&&!!text.trim()&&<p role="alert" className="care-error" data-set-voice-pain>
   {t('ייתכן שזוהה דירוג כאב בהכתבה. כדי למנוע בלבול עם מאמץ, סגרו את הדיווח והזינו את הסט ידנית. לכאב יש שדה נפרד. אם זו טעות, מחקו את כל התמלול ונסו שוב.','Dictation may have picked up a pain score. Close this report and enter the set manually, using the separate pain and effort fields. If this was a mistake, clear the entire transcript and try again.')}
  </p>;
 const targetNotice=!stale&&!active&&targetRisk&&!!text.trim()&&<p role="alert" className="care-error" data-set-voice-target>
   {t('בהכתבה זוהה יעד מאמץ. בדקו שהדירוג משקף את המאמץ בפועל. למשל, אם היעד היה RPE 8 וביצעתם ב־RPE 6, דווחו 6.','Dictation picked up an effort target. Check your actual effort. For example, if you aimed for RPE 8 and felt RPE 6, report 6.')}
  </p>;
 const scaleNotice=!stale&&!active&&scaleRisk&&!!text.trim()&&<p role="alert" className="care-error" data-set-voice-scale>
   {t('ההכתבה החליפה בין RPE ל־RIR. בדקו את המאמץ בפועל לפני השמירה. למשל, RIR 2 שקול ל־RPE 8.','Dictation switched between RPE and RIR. Check your actual effort before saving. For example, RIR 2 means RPE 8.')}
  </p>;
 const unitNotice=!stale&&!active&&unitRisk&&!!text.trim()&&<p role="alert" className="care-error" data-set-voice-unit>
   {t('יחידת המשקל השתנתה בהכתבה בין ק״ג לפאונד. בדקו את המשקל ואת היחידה לפני השמירה.','Dictation switched between kg and lb. Check the weight and unit before saving.')}
  </p>;
 const durationNotice=!stale&&!active&&durationRisk&&!!text.trim()&&<p role="alert" className="care-error" data-set-voice-duration>
   {t('ההכתבה החליפה בין שניות לדקות. בדקו את משך הסט לפני השמירה.','Dictation switched between seconds and minutes. Check the set duration before saving.')}
  </p>;
 const basisNotice=!stale&&!active&&basisRisk&&!!text.trim()&&<p role="alert" className="care-error" data-set-voice-basis>
   {perSide?t('בהכתבה זוהה משקל כולל. בתרגיל הזה מדווחים משקל לכל צד. בדקו את המשקל לפני השמירה.','Dictation picked up a total weight. This exercise uses weight per side. Check the weight before saving.'):
    t('בהכתבה זוהה משקל לכל צד. בתרגיל הזה מדווחים משקל כולל. בדקו את המשקל לפני השמירה.','Dictation picked up a weight per side. This exercise uses total weight. Check the weight before saving.')}
  </p>;
 const incompleteNotice=!stale&&!active&&!decimalRisk&&incompleteSpeech&&!!text.trim()&&<p role="alert" className="care-error" data-set-voice-incomplete>
   {t('ייתכן שחלק מההכתבה לא נקלט בתמלול הסופי. בדקו את המשקל, הכמות והמאמץ ותקנו במקלדת לפני האישור.','Part of your dictation may be missing from the final transcript. Check the weight, amount and effort. Correct any missing details before confirming.')}
  </p>;
 return <section ref={root} className="panel care-form set-voice-input" data-set-voice-input data-no-translate>
  <div className="care-row"><strong>{t('דיווח קולי','Voice report')} · {t('סט','Set')} {index+1} · <bdi>{name}</bdi></strong><button className="button secondary" type="button" disabled={disabled} onClick={close}><X size={16}/>{t('סגירה','Close')}</button></div>
  {stale?<div>
   <p role="alert" className="care-error">{t('הסט השתנה. הדיווח לא נשמר. אפשר להעתיק את התמלול לפני הסגירה ולבדוק את הסט המעודכן.','This set changed. Your report was not saved. Copy the transcript before closing if needed, then check the updated set.')}</p>
   <label className="care-field">{t('התמלול המקורי','Original transcript')}<textarea data-set-voice-stale dir="auto" rows={3} readOnly value={text}/></label>
  </div>:!review?<><p className="care-muted">{t('אמרו את המשקל, הכמות והמאמץ בפועל.','Say the weight, amount and actual effort.')} {example}</p><label className="care-field">{t('שפת ההכתבה','Dictation language')}<select value={language} disabled={active||disabled} onChange={e=>{setLanguage(e.target.value==='en-US'?'en-US':'he-IL');resetPack();setProviderConsent(false);setNotice('');}}><option value="he-IL">עברית</option><option value="en-US">English</option></select></label><button type="button" className="button secondary" data-set-voice-start disabled={!active&&disabled} onClick={active?stop:()=>void start()}>{active?<Square size={16}/>:<Mic size={16}/>} {stage==='recording'?t('עצירת הכתבה','Stop dictation'):active?t('ביטול','Cancel'):t('התחלת הכתבה מקומית','Start local dictation')}</button><p role="status" className="care-muted">{stage==='recording'?t('מקשיב עכשיו…','Listening…'):stage==='checking'?t('בודק תמיכה מקומית…','Checking local support…'):stage==='starting'?t('מתחיל הכתבה…','Starting dictation…'):stage==='stopping'?t('מסיים תמלול…','Finishing…'):notice}</p>
    {localStatus==='downloadable'&&<button type="button" className="button secondary" data-set-voice-install disabled={active||disabled} onClick={()=>{setProviderConsent(false);void installPack();}}>{t('הורדת חבילת שפה מקומית','Download local language pack')}</button>}
  {!active&&providerAvailable&&<div className="panel care-form" data-set-voice-provider><strong>{t('הכתבת דפדפן / מכשיר','Browser / device dictation')}</strong><p className="care-muted">{t('מתאים גם לדפדפנים שאין בהם תמלול מקומי. ייתכן שהשמע יעובד אצל ספק הדפדפן או המכשיר. אמרו רק משקל, חזרות ומאמץ, בלי שמות, פרטי זיהוי או מידע רפואי.','Works with browsers lacking local speech. The device or browser provider may process audio remotely. Say only weight, reps and effort; no names, identifiers or medical information.')}</p><label className="care-check"><input type="checkbox" data-set-voice-provider-consent checked={providerConsent} disabled={disabled} onChange={e=>setProviderConsent(e.target.checked)}/>{t('אני מאשר שימוש במנגנון הדיבור של הדפדפן לדיווח זה','I agree to browser speech processing for this report')}</label><button type="button" className="button primary" data-set-voice-provider-start disabled={disabled||!providerConsent} onClick={startProvider}><Mic size={17}/>{t('התחלת הכתבת דפדפן','Start browser dictation')}</button></div>}
  <button type="button" className="button secondary" data-set-voice-keyboard disabled={active||disabled} onClick={()=>{setProviderConsent(false);entry.current?.focus();entry.current?.scrollIntoView({block:'nearest'});}}>{t('פתיחת מקלדת להכתבה 🎙','Open keyboard for dictation')}</button>
<label className="care-field">{t('התמלול','Transcript')}<textarea ref={entry} data-set-voice-transcript dir="auto" rows={3} value={text} readOnly={active||disabled} onChange={e=>{setText(e.target.value);if(!text.trim()||!e.target.value.trim())setPainRisk(false);if(!e.target.value.trim()){setDecimalRisk(false);setScaleRisk(false);setUnitRisk(false);setBasisRisk(false);setDurationRisk(false);setTargetRisk(false);}setIncompleteSpeech(false);setError('');}}/></label>{painNotice}{targetNotice}{decimalNotice}{scaleNotice}{unitNotice}{basisNotice}{durationNotice}{incompleteNotice}{text.length>600&&<p role="alert" className="care-error">{t('הדיווח ארוך מדי. קצרו אותו לסט אחד.','Report is too long. Limit it to one set.')}</p>}{partial&&<p className="care-muted">{t('תמלול זמני: ','Interim: ')}{partial}</p>}<p className="care-muted">{t('הכתבה מקומית אינה שולחת שמע לשירות חיצוני. באייפון, אפשר ללחוץ על מיקרופון המקלדת לאחר פתיחתה; יש להפעיל הכתבה בהגדרות המקלדת.','Local dictation does not send audio to an external service. On iPhone, open the keyboard and tap its microphone; enable Dictation in keyboard settings if needed.')}</p><button type="button" className="button primary" data-set-voice-review disabled={active||disabled||painRisk||!text.trim()||text.length>600} onClick={parse}>{t('בדיקת הערכים','Review values')}</button></>:<>
  {targetNotice}{decimalNotice}{scaleNotice}{unitNotice}{basisNotice}{durationNotice}{incompleteNotice}<p className="care-muted">{t('בדקו את שלושת הערכים שזוהו. יעד ה־RPE ודיווח הכאב לא ישתנו.','Check the three recognized values. Target effort and pain report will not be changed.')}</p><div className="care-grid two" data-set-voice-values><div><small>{t('משקל','Weight')}</small><strong dir="ltr">{Number(fromKg(review.weight,displayUnit).toFixed(4))} {displayUnit}</strong>{perSide&&<small>{t('לכל צד','Per side')}</small>}</div><div><small>{amountLabel}</small><strong>{review.amount}</strong></div><div><small>{scale==='rir'?'RIR':'RPE'} {t('בפועל','actual')}</small><strong>{effortValue(review.actualRpe,scale)}</strong></div></div><p className="care-muted" dir="auto">{text}</p>
  {requiresCheck&&<label className="care-check"><input type="checkbox" data-set-voice-decimal-check={decimalRisk||undefined} data-set-voice-scale-check={scaleRisk||undefined} data-set-voice-target-check={targetRisk||undefined} data-set-voice-unit-check={unitRisk||undefined} data-set-voice-duration-check={durationRisk||undefined} data-set-voice-basis-check={basisRisk||undefined} checked={valuesChecked} disabled={disabled} onChange={e=>setValuesChecked(e.target.checked)}/>{targetRisk?t('בדקתי את המשקל והכמות, והדירוג משקף את המאמץ בפועל','I checked the weight and amount, and the rating reflects my actual effort'):t('בדקתי שהמשקל, הכמות והמאמץ נכונים','I checked the weight, amount and effort')}</label>}
  <div className="care-actions"><button type="button" className="button secondary" disabled={disabled} onClick={()=>{setReview(null);setError('');}}>{t('תיקון התמלול','Edit transcript')}</button><button type="button" className="button primary" data-set-voice-apply disabled={disabled||needsReviewCheck} onClick={()=>void apply()}><Check size={17}/>{t('אישור וסיום סט','Confirm and finish set')}</button></div></>}
  {!stale&&error&&<p role="alert" className="care-error">{error}</p>}
 </section>;
}

