import {readRecognitionEvent,recognitionConstructors,type DictationLanguage,type LocalRecognition,type RecognitionHost} from './consultation-dictation.ts';
/** Explicitly consented, one-utterance browser/provider speech. Only the active
 * workout set imports this helper; clinical and program text remain local-only.
 * No app microphone recording/upload, no implicit fallback from local speech. */
export function prepareWorkoutBrowserRecognition(host:RecognitionHost,language:DictationLanguage,consented:boolean):LocalRecognition|null{
 if(consented!==true)return null;
 for(const Ctor of recognitionConstructors(host)){
  try{
   const r=new Ctor();
   if(typeof r.start!=='function'||typeof r.stop!=='function'||typeof r.abort!=='function')continue;
   r.lang=language;r.continuous=false;r.interimResults=true;
   if('processLocally' in r)r.processLocally=false;
   return r;
  }catch{continue;}
 }
 return null;
}
export function recognitionFailure(error:string,english:boolean){
 const t=(he:string,en:string)=>english?en:he;
 if(error==='not-allowed'||error==='service-not-allowed')return t('גישה למיקרופון או לשירות הדיבור נחסמה. באייפון נסו לפתוח בספארי, בדקו שהמיקרופון ו-Siri מורשים, או השתמשו במיקרופון המקלדת.','Microphone or speech service access was blocked. On iPhone, try Safari, check microphone/Siri permissions, or use keyboard dictation.');
 if(error==='audio-capture')return t('המיקרופון אינו זמין. בדקו הרשאות וחיבור המיקרופון.','The microphone is unavailable. Check microphone permissions and connection.');
 if(error==='no-speech')return t('לא זוהה דיבור. נסו שוב, או השתמשו במיקרופון המקלדת.','No speech was detected. Try again or use keyboard dictation.');
 if(error==='language-not-supported')return t('שפת ההכתבה אינה נתמכת. נסו שפה אחרת או את המקלדת.','The dictation language is unsupported. Try another language or the keyboard.');
 if(error==='network')return t('שירות הדיבור של הדפדפן לא זמין כרגע. נסו שוב או השתמשו במקלדת.','Browser speech service is unavailable. Try again or use the keyboard.');
 return t('ההכתבה נעצרה. אפשר לערוך את הטקסט או לנסות שוב.','Dictation stopped. Edit the text or try again.');
}

// Compare only matching speech prefixes. Losing the separator in 12.5
// produces a valid but tenfold load. A dropped fraction can also change
// RPE or RIR. Ignore punctuation between fields and comma/dot formatting.
function lostDecimal(previous:string,current:string){
 if(!/\d[.,]\d/.test(previous))return false;
 const tokens=(s:string)=>s.replace(/(\d),(?=\d)/g,'$1.').match(/\d+(?:\.\d+)?|\p{L}+/gu)??[];
 const before=tokens(previous),after=tokens(current);
 for(let i=0;i<before.length&&i<after.length;i++){
  if(before[i]===after[i])continue;
  const [whole,fraction]=before[i].split('.');
  return !!fraction&&Number(before[i])!==Number(after[i])&&
   (after[i]===whole||after[i]===whole+fraction);
 }
 return false;
}

// Keep transient recognition state local to one workout recording.
export function createSetRecognitionReader(){
 const seen=new Set<number>(),interim=new Map<number,string>();
 // One result can lose a suffix without changing index. Compare the
 // whole utterance so that a later final segment can supply it again.
 let finalized='',candidate='';
 const normalize=(s:string)=>s.trim().replace(/\s+/g,' ').replace(/[.,،;:!?]+$/u,'').toLowerCase();
 return (e:Parameters<typeof readRecognitionEvent>[0])=>{
   const v=readRecognitionEvent(e,seen);
   // A final prefix and the removal of its interim suffix can arrive
   // together. Only retire nonempty finals at the matching indices, or
   // an exact merge of the pending words into a single final result.
   if(interim.size>1&&v.finalText&&!v.partialText&&v.finalText===[...interim.values()].join(' '))interim.clear();
   for(let i=0;i<e.results.length;i++){
    const result=e.results[i],words=result?.[0]?.transcript;
    if(typeof words!=='string'||!words.trim())continue;
    if(!result.isFinal)interim.set(i,words.trim());
    else if(seen.has(i))interim.delete(i);
   }
   if(v.finalText)finalized=normalize(finalized+' '+v.finalText);
   const current=normalize(finalized+' '+v.partialText);
   const shortened=candidate.startsWith(current)&&/[\p{L}\p{N}]/u.test(candidate.slice(current.length));
   // Preserve the longer hypothesis through a shorter interim revision.
   // It is only evidence for a warning, never text for review or saving.
   const decimalRisk=lostDecimal(candidate,current);
   if(v.partialText&&!shortened&&!decimalRisk)candidate=current;
   return {...v,incomplete:interim.size>0||shortened,decimalRisk};
 };
}
