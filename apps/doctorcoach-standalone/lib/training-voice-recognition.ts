import {toKg} from './load-units.ts';
import {recognitionBasisConflict,recognitionDuration,recognitionEffort,recognitionEffortTarget,recognitionMass,recognitionPainRisk,type SetVoiceOptions} from './set-dictation.ts';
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
export function createSetRecognitionReader(options?:SetVoiceOptions){
 const seen=new Set<number>(),interim=new Map<number,string>();
 // One result can lose a suffix without changing index. Compare the
 // whole utterance so that a later final segment can supply it again.
 let finalized='',candidate='',basisRisk=false,targetRisk=false,painRisk=false;
 // A recognizer can first say "twelve point five kilos", then change
 // the wording, field order or result boundaries as it emits "125 kg".
 // Keep one explicit fractional mass while the next unit is incomplete.
 let priorDuration:ReturnType<typeof recognitionDuration>=null;
 let priorMass:ReturnType<typeof recognitionMass>=null;
 let fraction:ReturnType<typeof recognitionMass>=null;
 let effort:ReturnType<typeof recognitionEffort>=null;
 let priorScore:ReturnType<typeof recognitionEffort>=null;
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
   if(!painRisk) painRisk=recognitionPainRisk(current);
   // A final “RPE 8” might have started as “target RPE 8”. Keep only
   // the warning, never a target or an actual value from interim speech.
   if(v.partialText&&!targetRisk)targetRisk=recognitionEffortTarget(current);
   // If a conflicting "total" or "per side" disappears, the final
   // report will inherit the exercise setting. Never infer a conversion.
   if(options&&v.partialText&&!basisRisk)basisRisk=recognitionBasisConflict(current,options);
   // Preserve the last unambiguous time through repeated or split
   // revisions. Equivalent conversions like 120 sec → 2 min are safe.
   const duration=options&&(priorDuration||v.partialText)?recognitionDuration(current,options):null;
   const durationRisk=!!priorDuration&&!!duration&&priorDuration.unit!==duration.unit&&priorDuration.seconds!==duration.seconds;
   if(v.partialText&&duration&&!durationRisk)priorDuration=duration;
   const shortened=candidate.startsWith(current)&&/[\p{L}\p{N}]/u.test(candidate.slice(current.length));
   // Preserve the longer hypothesis through a shorter interim revision.
   // It is only evidence for a warning, never text for review or saving.
   let decimalRisk=lostDecimal(candidate,current);
   const hasFraction=/[.,]\d|point|נקודה|half|חצי|½/iu.test(v.partialText);
   // A bare "weight 100" may still acquire its first unit. Only an
   // explicit earlier unit can conflict with the revised load, including
   // a final labelled weight that falls back to the display unit.
   const mass=(priorMass||fraction||v.partialText)?recognitionMass(current,options):null;
   const unitRisk=!!priorMass&&!!mass&&mass.unit!==priorMass.unit&&
    Math.abs(toKg(mass.value,mass.unit)-toKg(priorMass.value,priorMass.unit))>1e-6;
   if(v.partialText&&mass?.explicit&&!unitRisk)priorMass=mass;
   if(fraction||hasFraction){
    if(fraction&&mass&&mass.unit===fraction.unit&&mass.value!==fraction.value){
     // Compare significant digits without multiplying floats. A moved
     // decimal can leave both readings fractional (1.25 → 12.5 kg).
     const digits=(value:number)=>value.toExponential().split('e')[0];
     if(digits(mass.value)===digits(fraction.value)||mass.value===Math.trunc(fraction.value))decimalRisk=true;
    }
    if(v.partialText&&mass&&!decimalRisk)fraction=Number.isInteger(mass.value)?null:mass;
   }
   // An interim RIR 2 can become RPE 2. Compare the actual effort,
   // so an equivalent conversion (RIR 2 to RPE 8) needs no warning.
   // Keep the earlier scale through repeated revisions until it resolves.
   const score=(priorScore||v.partialText)?recognitionEffort(current,options):null;
   const scaleRisk=!!priorScore&&!!score&&priorScore.unit!==score.unit&&priorScore.value+score.value!==10;
   if(v.partialText&&score&&!scaleRisk)priorScore=score;
   // A leading half reserve can become five even with an unchanged
   // prefix. Compare only the same scale across wording changes. An
   // exact shortened spoken suffix already has an incomplete warning.
   if(effort||hasFraction){
    if(effort&&score&&score.unit===effort.unit&&Number.isInteger(score.value)){
     const lost=score.value===Math.trunc(effort.value)||(effort.value===0.5&&score.value===5);
     if(lost&&!shortened)decimalRisk=true;
    }
    if(v.partialText&&score&&!shortened&&!decimalRisk)effort=Number.isInteger(score.value)?null:score;
   }
   if(v.partialText&&!shortened&&!decimalRisk)candidate=current;
   return {...v,incomplete:interim.size>0||shortened,decimalRisk,scaleRisk,unitRisk,basisRisk,durationRisk,targetRisk,painRisk};
 };
}
