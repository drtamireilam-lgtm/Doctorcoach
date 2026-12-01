import {recognitionConstructors,type DictationLanguage,type LocalRecognition,type RecognitionHost} from './consultation-dictation.ts';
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
