'use client';
import {useEffect,useRef,useState} from 'react';
import {inspectLocalRecognition,installLocalRecognition,joinDictation,readRecognitionEvent,
 type DictationLanguage,type LocalRecognition,type LocalRecognitionAvailability,type RecognitionHost} from '../lib/consultation-dictation';

type Stage='idle'|'checking'|'starting'|'recording'|'stopping';
type Attempt={engine?:LocalRecognition;timer?:ReturnType<typeof setTimeout>;stopping?:boolean};

// Clinical notes and program drafts only allow on-device speech. The editors
// own their review and save steps. This hook only changes the draft transcript.
export function useLocalDictation(en:boolean,initialTranscript=''){
 const t=(he:string,english:string)=>en?english:he;
 const root=useRef<HTMLElement|null>(null),entry=useRef<HTMLTextAreaElement|null>(null);
 const current=useRef<Attempt|null>(null);
 const [stage,setStage]=useState<Stage>('idle');
 const [language,setLanguage]=useState<DictationLanguage>(en?'en-US':'he-IL');
 const [transcript,setTranscript]=useState(initialTranscript),[partial,setPartial]=useState('');
 const [notice,setNotice]=useState(''),[localStatus,setLocalStatus]=useState<LocalRecognitionAvailability|null>(null);
 const hidden=()=>document.visibilityState==='hidden'||root.current?.closest('details:not([open]),[hidden]');

 function release(attempt:Attempt,cancel:boolean){
  if(current.current!==attempt)return;
  current.current=null;
  clearTimeout(attempt.timer);
  const r=attempt.engine;
  if(!r)return;
  r.onstart=r.onresult=r.onerror=r.onend=null;
  if(cancel)try{r.abort();}catch{/* Already ended. */}
 }
 function finish(attempt:Attempt,message='',cancel=true){
  if(current.current!==attempt)return;
  release(attempt,cancel);
  setStage('idle');setPartial('');setNotice(message);
 }
 function abort(){if(current.current)finish(current.current);}
 function interrupt(){
  if(current.current)finish(current.current,t('ההכתבה נעצרה כשהמסך הוסתר. הטקסט הסופי שהתקבל נשאר כאן.','Dictation stopped when the screen was hidden. Finalized text remains here.'));
 }
 useEffect(()=>{
  entry.current?.focus();
  const check=()=>{if(hidden())interrupt();};
  const observer=new MutationObserver(check);
  for(let parent=root.current?.parentElement;parent;parent=parent.parentElement)
   observer.observe(parent,{attributes:true,attributeFilter:['hidden','open']});
  document.addEventListener('visibilitychange',check);
  window.addEventListener('pagehide',interrupt);
  return()=>{
   observer.disconnect();
   document.removeEventListener('visibilitychange',check);
   window.removeEventListener('pagehide',interrupt);
   if(current.current)release(current.current,true);
  };
 },[]);

 function waitForSignal(attempt:Attempt,ms:number){
  clearTimeout(attempt.timer);
  attempt.timer=setTimeout(()=>finish(attempt,t('ההכתבה לא הגיבה. בדקו את הטקסט והשלימו במקלדת או נסו שוב.','Dictation timed out. Check the text and continue with the keyboard or retry.')),ms);
 }
 async function start(){
  if(current.current||hidden())return;
  const attempt:Attempt={};
  current.current=attempt;
  setStage('checking');setNotice('');setPartial('');
  waitForSignal(attempt,5000);
  try{
   const {status,recognition:r}=await inspectLocalRecognition(window as unknown as RecognitionHost,language);
   if(current.current!==attempt)return;
   setLocalStatus(status);
   if(hidden()){interrupt();return;}
   if(!r){
    finish(attempt,status==='downloadable'
     ?t('יש להוריד חבילת שפה מקומית לפני ההכתבה.','Download the local language pack before dictating.')
     :t('תמלול מקומי בשפה זו אינו זמין בדפדפן. אפשר להקליד כאן.','Local recognition in this language is unavailable. Type here instead.'));
    return;
   }
   attempt.engine=r;
   const seen=new Set<number>();
   const started=()=>{
    if(current.current!==attempt||attempt.stopping)return;
    clearTimeout(attempt.timer);setStage('recording');
   };
   r.onstart=started;
   r.onresult=event=>{
    if(current.current!==attempt)return;
    started();
    const result=readRecognitionEvent(event,seen);
    setPartial(result.partialText);
    if(result.finalText)setTranscript(old=>joinDictation(old,result.finalText,' '));
   };
   r.onend=()=>finish(attempt,'',false);
   r.onerror=()=>finish(attempt,t('ההכתבה המקומית נעצרה. אפשר לערוך את הטקסט או לנסות שוב.','Local dictation stopped. Edit the text or retry.'));
   setStage('starting');waitForSignal(attempt,12000);
   r.start();
  }catch{finish(attempt,t('לא ניתן להתחיל הכתבה מקומית. אפשר להקליד כאן.','Local dictation could not start. Type here instead.'));}
 }
 function stop(){
  const attempt=current.current;
  if(!attempt)return;
  if(stage!=='recording'||!attempt.engine){abort();return;}
  // stop() may emit a synchronous final result and never signal end.
  attempt.stopping=true;
  setStage('stopping');waitForSignal(attempt,5000);
  try{attempt.engine.stop();}catch{finish(attempt,t('בדקו את התמלול והשלימו במקלדת.','Check the transcript and finish with the keyboard.'));}
 }
 async function installPack(){
  if(current.current||localStatus!=='downloadable')return;
  const attempt:Attempt={};
  current.current=attempt;setStage('checking');setNotice('');
  const ok=await installLocalRecognition(window as unknown as RecognitionHost,language);
  if(current.current!==attempt)return;
  if(ok)setLocalStatus(null);
  finish(attempt,ok?t('חבילת השפה הותקנה. לחצו שוב על התחלת הכתבה מקומית.','Language pack installed. Start local dictation again.')
   :t('ההתקנה לא הושלמה. נסו שוב או הקלידו כאן.','Installation did not finish. Retry or type here.'));
 }
 function changeLanguage(value:DictationLanguage){
  setLanguage(value);setLocalStatus(null);setNotice('');
 }
 const status=stage==='checking'?t('בודק תמיכה מקומית…','Checking local support…'):
  stage==='starting'?t('מתחיל הכתבה…','Starting dictation…'):
  stage==='recording'?t('מקשיב עכשיו…','Listening…'):
  stage==='stopping'?t('מסיים תמלול…','Finishing transcription…'):notice;
 const action=stage==='idle'?t('התחלת הכתבה מקומית','Start local dictation'):
  stage==='recording'?t('עצירת הכתבה','Stop dictation'):t('ביטול','Cancel');
 return {root,entry,active:stage!=='idle',action,status,language,changeLanguage,transcript,setTranscript,
  partial,localStatus,start,stop,abort,installPack};
}
