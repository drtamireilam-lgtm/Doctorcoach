import {minutesToSeconds} from './rest-prescription.ts';
import {hasDetachedDecimal,massUnit as mass,normalizeSpokenLoads,spokenRir,spokenRpe,spokenNumber,spokenIntegerWords,spokenNumberPattern} from './program-dictation.ts';
import {hasAmbiguousLoadComma,toKg,type LoadUnit} from './load-units.ts';
import type {Unit} from './training.ts';

export type SetVoiceValues={weight:number;amount:number;actualRpe:number};
export type SetVoiceResult={ok:true;values:SetVoiceValues}|{ok:false;reason:'incomplete'|'unfinished'|'ambiguous'|'decimal'|'invalid'|'unit'|'massUnit'|'loadComma'|'basis'};
export type SetVoiceOptions={unit:Unit;displayUnit:LoadUnit;perSide?:boolean;requireMassUnit?:boolean};
type Field='weight'|'amount'|'effort';
type Match={field:Field;start:number;end:number;value:number;unit?:string;basis?:string;postfixRating?:boolean;reservePhrase?:'counted'|'reported'};
const limits={reps:100,seconds:3600,minutes:180};
const repetitions='reps?|repetitions?|חזרות|חזרה';
const seconds='seconds?|secs?|שניות|שנייה|שניה';
const minutes='minutes?|mins?|דקות|דקה';
const units=repetitions+'|'+seconds+'|'+minutes;
const acronym=spokenRpe+'|'+spokenRir;
const hebrewEffort='(?:רמת\\s+ה?)?מאמץ';
const plainEffort='effort|'+hebrewEffort;
const effort=acronym+'|'+plainEffort;
const needsScale=new RegExp('^(?:'+plainEffort+')$','iu');
const isRir=new RegExp('^(?:'+spokenRir+')$','iu');
const basis='per side|each side|לכל צד|total|כולל';
const before='(?<![\\p{L}\\p{N}.])',after='(?![\\p{L}\\p{N}])';
// Transcripts may separate the Hebrew conjunction or hyphenate an English
// half. Require a number so "8 reps and half a rep in reserve" stays intact.
const halfVariant=new RegExp('('+before+spokenIntegerWords+'|(?<![\\d.])\\d+)(?:(\\s+ו(?:[-־]|\\s+)חצי)|-and-(?:a|one)-half|\\s+and\\s+(?:one\\s+)?half)'+after,'giu');
// Keep a compact half in the same match as its integer. Do not join
// separated digits, or rewrite punctuation that the ambiguity checks need.
const num='(?:\\d*½|'+spokenNumberPattern+')';
const number=(s:string)=>{if(s.endsWith('½'))return Number(s.slice(0,-1))+0.5;const n=spokenNumber(s);return n===null?null:Number(n);};
const unitOf=(u:string):Unit=>/^(sec|שנ)/i.test(u)?'seconds':/^(min|דק)/i.test(u)?'minutes':'reps';
const massOf=(u:string):LoadUnit=>/^(lb|pound|פאונד|ליבר)/i.test(u)?'lb':'kg';
// Expand "kg × 8" only between an explicit mass and a labeled effort.
// A bare "3 × 8" could describe a plan. Leave it for the ambiguity check.
const multiplier='(?:\\s*[x×]\\s*|\\s+(?:times|כפול)\\s+)';
// A recognizer can finalize the count as a sentence. Only a space and
// an effort label can follow that period here, never a fractional count.
const beforeEffort='(?=\\s*(?:[,;@]\\s*|\\.\\s+|(?:at(?:\\s+an)?|ב)\\s+)?(?:'+effort+'))';
const product='('+mass+')'+multiplier+'('+num+')(?:\\s*(?:'+repetitions+'))?';
const setProduct=new RegExp(product+beforeEffort,'giu');
// A personal report can start with a pronoun or verb instead of the label.
// Preserve its separator for the reserve check. The full clause must still
// match a rating or reserve below, including the scale for plain effort.
const englishReport=String.raw`(?:and\s+)?(?:my|I\s+(?:got|had))\s+`;
const hebrewReport=String.raw`(?:ו(?:[-־]|\s+)?)?(?:(?:יצא|נשאר[וה])\s+לי\s+|ה[-־]?(?:${effort}))`;
const reportBreak=String.raw`(?:[,;]\s*|\.\s+|\s+)`;
// Keep past-tense phrases attached to a labelled result. A bare score might
// refer to pain, a goal or another repetition count.
const pastReport=String.raw`(?:(?:and\s+)?(?:(?:it|that)\s+was|I\s+was\s+at|(?:(?:it|that)\s+)?felt\s+like)(?:\s+an)?|(?:ו(?:[-־]|\s+)?)?(?:זה\s+(?:היה|יצא)|הייתי\s+(?:ב|על)|(?:זה\s+)?הרגיש\s+כמו))\s+`;
const afterSetReport=new RegExp('^'+reportBreak+pastReport+'$','iu');
const startsWithRating=new RegExp('^(?:'+acronym+')','iu');
// Keep the actual-effort cue intact when inferring reps. The Hebrew
// article belongs to the label in reports like "בפועל ה-RPE היה 6".
const actualCue=String.raw`(?:actual|ו?בפועל)\s+`;
const actualLabel=String.raw`(?:ה[-־]?)?(?:${acronym})`;
const afterActualCue=new RegExp('^'+reportBreak+actualCue+'$','iu');
const startsWithActualLabel=new RegExp('^'+actualLabel,'iu');
const beforeReport=String.raw`(?=${reportBreak}(?:${englishReport}|${hebrewReport}|${pastReport}(?:${acronym})|${actualCue}${actualLabel}))`;
// In rep mode, infer "reps" after a mass only when a direct rating
// or a personal report follows. Leave the entire report for validation.
const shortPrefix=String.raw`(${mass})\s+(?:for\s+|ל(?:[-־]|\s+)?)(${num})`;
// Speech can punctuate a pause between the count and "at RPE".
// Keep the separator in the gap so a decimal or another score cannot vanish.
const ratingConnector=String.raw`(?:at\s+(?:an\s+)?|ב\s+|@\s*)`;
const directRating='(?='+reportBreak+ratingConnector+'(?:'+acronym+'))';
const pausedRating=new RegExp('^'+reportBreak+ratingConnector+'$','iu');
const reportCue='(?:'+directRating+'|'+beforeReport+')';
const shortCount=new RegExp(shortPrefix+reportCue,'giu');
const reportedProduct=new RegExp(product+reportCue,'giu');
// Separate Hebrew prefixes like ל-8 and ב-80 for the field-order check.
// Do not consume a separate minus sign, e.g. ב -80.
const countPrefix=new RegExp('(^|[\\s,;])ל[-־]?(?='+num+'\\s*(?:'+units+')'+after+')','giu');
const singlePrefix=/(^|[\s,;])ל[-־]?(?=חזרה\s+(?:אחת|1)(?![\p{L}\p{N}]))/gu;
const effortPrefix=new RegExp('(^|[\\s,;])ב[-־]?(?=(?:'+effort+'))','giu');
// Separate before normalizing hundreds so במאה עשרים וחמש keeps its full value.
const loadPrefix=new RegExp('(^|[\\s,;])ב[-־]?(?=\\.?\\d|(?:משקל|'+spokenIntegerWords+')'+after+')','giu');
// A half directly between the mass and a time noun can refer to either.
// Require a boundary such as "for", ל or a comma before assigning it.
const unclearDuration=new RegExp('(?:'+mass+')\\s+(?:וחצי|and\\s+a\\s+half)\\s+(?:a\\s+)?(?:'+minutes+'|'+seconds+')'+after,'iu');
const massWithHalf='('+mass+')(\\s+(?:וחצי|and\\s+a\\s+half))?';
const normalizeHalf=(text:string)=>text.replace(halfVariant,(_match,whole,hebrew)=>whole+(hebrew?' וחצי':' and a half'));
const explicitMass=new RegExp(before+'('+num+')\\s*'+massWithHalf+after,'giu');

const normalizeAcronyms=(text:string)=>text.replace(/\bR\s*\.?\s*P\s*\.?\s*E\.?(?=\s|\d|:|$)/giu,'RPE').replace(/\bR\s*\.?\s*I\s*\.?\s*R\.?(?=\s|\d|:|$)/giu,'RIR');
// An explicit effort goal can lose its qualifier in a later speech result.
// Keep the two labels adjacent so a target weight or rep count is unrelated.
const goalLabel='(?:target|goal|planned|ו?[בהל]?(?:יעד|מטרה|מתוכנן))';
const effortLabel='(?:[בה][-־]?)?(?:'+effort+')';
const labelGap='[\\s:,־-]+';
const goalEffort=new RegExp(before+'(?:'+goalLabel+labelGap+effortLabel+'(?!\\p{L})|'+effortLabel+labelGap+goalLabel+after+')','iu');
export function recognitionEffortTarget(text:string){
 return text.length<=600&&goalEffort.test(normalizeAcronyms(text));
}
// Pain belongs in the manual set field. Keep only a flag if a recognizer
// revises a positive pain score into an otherwise usable effort report.
const painLabel=String.raw`(?:pain(?:\s+(?:level|score))?(?:\s+(?:was|is|of))?|ו?ה?כאב(?:\s+שלי)?(?:\s+(?:היה|הוא|של))?)`;
const scoredPain=new RegExp(before+painLabel+'\\s*[:=]?\\s*('+num+')'+after,'giu');
export function recognitionPainRisk(text:string){
 if(text.length>600)return false;
 for(const match of text.matchAll(scoredPain)){
  if(/(?:^|\s)(?:no|without|אין|ללא|בלי)\s+$/iu.test(text.slice(0,match.index)))continue;
  if((number(match[1])??0)>0)return true;
 }
 return false;
}
const spokenHalf=before+'(?:half|חצי|point\\s+(?:five|5)|נקודה\\s+(?:חמש|5))';
// Compare one explicit score in its original scale, before RIR is
// converted to actual RPE. A partial result can omit the load or count.
const scoreQualifier='(?:\\s*(?:actual|בפועל))?(?:\\s+(?:of|של)(?=\\s))?';
const scoreValue='\\s*[:=]?\\s*(?:('+num+')|'+spokenHalf+')';
const explicitScore=new RegExp(before+'('+acronym+')'+scoreQualifier+scoreValue+after,'giu');
const reportCueForEffort=new RegExp('(?:'+effort+'|in\\s+reserve|ברזרבה)','iu');
export function recognitionEffort(text:string,options:SetVoiceOptions={unit:'reps',displayUnit:'kg'}){
 if(text.length>600)return null;
 const normalized=normalizeHalf(normalizeAcronyms(text).replace(effortPrefix,'$1ב '));
 const [match,extra]=normalized.matchAll(explicitScore);
 if(extra)return null;
 if(!match){
  // Personal clauses, trailing labels and "half a rep in reserve" need
  // context. Only use them when the whole set report passes review parsing.
  // Never infer the scale from the converted RPE or reuse the parsed load.
  if(!reportCueForEffort.test(normalized))return null;
  const report=readSet(text,options);
  if(!report.ok)return null;
  const actual=report.values.actualRpe;
  return report.reserve?{value:10-actual,unit:'rir'}:{value:actual,unit:'rpe'};
 }
 const reserve=isRir.test(match[1]);
 const value=match[2]===undefined?(reserve?0.5:null):number(match[2]);
 if(value===null||!Number.isInteger(value*2)||value<(reserve?0:1)||value>(reserve?9:10))return null;
 return {value,unit:reserve?'rir':'rpe'};
}

// Compare a single spoken time unit across revisions. A compound hold
// ("one minute and ten seconds") is not a switch to seconds.
const timeLabel=new RegExp('(?<!\\p{L})(?:'+minutes+'|'+seconds+')'+after,'giu');
const partialTime=new RegExp(before+'('+num+')\\s*('+minutes+'|'+seconds+')'+after,'iu');
export function recognitionDuration(text:string,options:SetVoiceOptions){
 if(options.unit==='reps'||text.length>600)return null;
 const [label,extra]=text.matchAll(timeLabel);
 if(!label||extra)return null;
 const unit=unitOf(label[0]);
 const report=readSet(text,options);
 if(report.ok){
  const n=report.values.amount;
  return {unit,seconds:options.unit==='minutes'?minutesToSeconds(n):n};
 }
 // A partial hypothesis may not yet have a weight or effort. Use only
 // an explicit number and time unit as evidence, never as set input.
 const normalized=normalizeSpokenLoads(normalizeHalf(text.replace(countPrefix,'$1ל ')));
 const match=normalized&&partialTime.exec(normalized);
 if(!match)return null;
 const n=number(match[1]);
 if(n===null)return null;
 const duration=unit==='minutes'?minutesToSeconds(n):n;
 return Number.isInteger(duration)&&duration>0?{unit,seconds:duration}:null;
}

const labelledLoad='(?:weight|load|משקל)\\s*[:=]?\\s*('+num+')';
const basisCue=new RegExp(before+'(?:'+basis+')'+after,'iu');
const loadWithBasis=new RegExp(before+'(?:'+labelledLoad+'|'+num+'\\s*'+massWithHalf+')\\s+(?<basis>'+basis+')'+after,'iu');
const basisMismatch=(label:string,options:SetVoiceOptions)=>/^(per side|each side|לכל צד)$/iu.test(label)!==!!options.perSide;
// An interim result may stop after the load. Only an explicit weight
// qualifier counts here, not a phrase such as "8 reps total".
export function recognitionBasisConflict(text:string,options:SetVoiceOptions){
 if(text.length>600||!basisCue.test(text))return false;
 const normalized=normalizeSpokenLoads(normalizeHalf(text.replace(loadPrefix,'$1ב ')));
 const label=normalized&&loadWithBasis.exec(normalized)?.groups?.basis;
 return !!label&&basisMismatch(label,options);
}
const isolatedLoad=new RegExp('^'+labelledLoad+'$','iu');
// Only for comparing two speech revisions. A partial utterance can already
// contain a complete load. Never use this value to populate a set.
export function recognitionMass(text:string,options:SetVoiceOptions={unit:'reps',displayUnit:'kg'}){
 if(text.length>600)return null;
 const normalized=normalizeSpokenLoads(normalizeHalf(text.replace(loadPrefix,'$1ב ')));
 if(!normalized)return null;
 const [match,extra]=normalized.matchAll(explicitMass);
 if(extra)return null;
 if(!match){
  // A labelled weight can use the current display unit. Compare the
  // original number before kg conversion, including per-side pounds.
  // Accept an isolated label and number or a fully validated report.
  if(options.requireMassUnit||!/(?:weight|load|משקל)/iu.test(normalized))return null;
  const single=isolatedLoad.exec(normalized.trim());
  if(single){
   const value=number(single[1]);
   return value!==null&&Number.isFinite(value)?{value,unit:options.displayUnit,explicit:false}:null;
  }
  const report=readSet(text,options);
  return report.ok?{...report.mass,explicit:false}:null;
 }
 const [,raw,unit,half]=match;
 const value=number(raw+(half??''));
 return value!==null&&Number.isFinite(value)?{value,unit:massOf(unit),explicit:true}:null;
}

/** Interpret actual performed values only. No target, pain score or plan is modified. */
export function parseSetDictation(text:string,options:SetVoiceOptions):SetVoiceResult{
 const report=readSet(text,options);
 return report.ok?{ok:true,values:report.values}:report;
}
function readSet(text:string,options:SetVoiceOptions):Extract<SetVoiceResult,{ok:false}>|{ok:true;values:SetVoiceValues;reserve:boolean;mass:{value:number;unit:LoadUnit}}{
 if(!text.trim()||text.length>600)return {ok:false,reason:'incomplete'};
 // A dot between an acronym and a digit could be punctuation or a decimal.
 // Ask for clarification instead of turning RIR.5 into five reserves.
 if(/\bR\s*\.?\s*(?:P\s*\.?\s*E|I\s*\.?\s*R)\.\d/iu.test(text))return {ok:false,reason:'ambiguous'};
 // A keyboard may insert a space in "RIR.5". Check before stripping
 // punctuation, preserving dotted initials and explicit decimals like 0.5.
 if(/\bR\s*(?:P\s*E|I\s*R)\.\s+\d+(?!\d|[.,]\d|½)/iu.test(text))return {ok:false,reason:'decimal'};
 // Mobile dictation often adds punctuation to acronyms and attaches the
 // Hebrew conjunction to numbers/labels. Normalize only these explicit forms.
 text=normalizeAcronyms(text);
 text=text.replace(new RegExp('(^|[\\s,;])ו[-־]?('+num+')(?=\\s*(?:'+units+'|'+mass+'))','giu'),'$1$2');
 text=text.replace(new RegExp('(^|[\\s,;])ו[-־]?(?='+effort+')','giu'),'$1');
 text=text.replace(countPrefix,'$1ל ').replace(singlePrefix,'$1ל ').replace(effortPrefix,'$1ב ').replace(loadPrefix,'$1ב ');
 if(options.unit==='reps')text=text.replace(shortCount,'$1 $2 reps');
 else{
  if(unclearDuration.test(text))return {ok:false,reason:'ambiguous'};
  text=text.replace(/(^|[\s,;])ל[-־]?(?=(?:חצי\s+)?דקה(?![\p{L}\p{N}]))/gu,'$1ל ')
           .replace(/(^|[\s,;])ו[-־]?(?=דקה(?![\p{L}\p{N}]))/gu,'$1');
 }
 if(/[-−]\s*\.?[\d½]/u.test(text))return {ok:false,reason:'invalid'};
 text=normalizeHalf(text);
 if(options.unit==='reps')text=text.replace(setProduct,'$1 $2 reps ').replace(reportedProduct,'$1 $2 reps');
 // "80 point two hundred" must not turn a second load into 80.2.
 const normalized=normalizeSpokenLoads(text);
 if(normalized===null)return {ok:false,reason:'ambiguous'};
 text=normalized;
 const matches:Match[]=[];
 const scan=(pat:string,fn:(m:RegExpMatchArray)=>Omit<Match,'start'|'end'>|null)=>{for(const m of text.matchAll(new RegExp(before+pat+after,'giu'))){const result=fn(m);if(result&&m.index!==undefined)matches.push({...result,start:m.index,end:m.index+m[0].length});}};
 // "מאה קילו וחצי" places the half after the unit. Reuse spokenNumber's
 // whole-number guard and keep the original span for ambiguity checks.
 const weight=([,v,unit,half,basis]:RegExpMatchArray)=>{
  const n=number(v+(half??''));
  return n===null?null:{field:'weight' as const,value:n,unit,basis};
 };
 scan(labelledLoad+'(?:\\s*'+massWithHalf+')?(?:\\s+('+basis+'))?',weight);
 scan('('+num+')\\s*'+massWithHalf+'(?:\\s+('+basis+'))?',weight);
 const amount=(n:string,u:string)=>{const v=number(n);return v===null?null:{field:'amount' as const,value:v,unit:u};};
 scan('('+num+')\\s*('+units+')',m=>amount(m[1],m[2]));
 scan('('+units+')\\s*[:=]?\\s*('+num+')',m=>{
  const result=amount(m[2],m[1]);
  // "דקה 30" can mean a minute and thirty seconds. Require an
  // explicit unit instead of interpreting it as thirty minutes.
  if(/^(?:minute|min|דקה)$/iu.test(m[1])&&result&&Number.isInteger(result.value)&&result.value>1)return null;
  return result;
 });
 if(options.unit!=='reps'){
  // A standalone minute is a full duration. An unlabelled number after
  // it could be seconds, so never reuse that number as a trailing rating.
  scan('(?:a\\s+minute|דקה)(?!\\s*[:=]?\\s*'+num+')',()=>amount('1','minute'));
  // Keep the entire phrase in one span so competing fields and stray
  // decimal marks still go through the ordinary ambiguity checks.
  const minutePart='(?:('+num+')\\s*(?:'+minutes+')|a\\s+minute|דקה(?:\\s+אחת)?)';
  // A pause may insert a comma immediately after the minute unit.
  // Keep the space mandatory so a detached decimal cannot become seconds.
  scan(minutePart+',?\\s+(?:(?:and|ו)\\s+)?('+num+')\\s*(?:'+seconds+')',m=>{
   const min=m[1]?number(m[1]):1,sec=number(m[2]);
   if(min===null||sec===null||!Number.isInteger(min)||!Number.isInteger(sec)||sec>=60)return null;
   return amount(String(min*60+sec),'seconds');
  });
  scan(minutePart+'\\s+(?:and\\s+a\\s+half|ו(?:[-־]|\\s+)?חצי)',m=>{
   const min=m[1]?number(m[1]):1;
   return min!==null&&Number.isInteger(min)?amount(String(min*60+30),'seconds'):null;
  });
  scan('(?:half\\s+a\\s+minute|חצי\\s+דקה)',()=>amount('30','seconds'));
 }
 const singleRep='a\\s+single\\s+(?:rep|repetition)';
 scan(singleRep,()=>amount('1','rep'));
 const rpe=(n:string,label:string)=>{const v=number(n);return v===null?null:{field:'effort' as const,unit:label,value:isRir.test(label)?10-v:v};};
 // Keep the denominator inside a labeled RPE match. A reserve count,
 // pain score or stray fraction must never become a ten-point effort.
 const scale=String.raw`(?:\s*\/\s*10|\s+(?:out\s+of|מתוך)\s+(?:10|ten|עשר))`;
 const rating=(m:RegExpMatchArray)=>{
  // Plain "effort" is only a rating when the speaker supplies the scale.
  if(m[3]?isRir.test(m[1]):needsScale.test(m[1]))return null;
  // "Half" and "point five" both require a labelled reserve score.
  // Keep them inside the full report, away from weights and counts.
  if(m[2]===undefined)return options.unit==='reps'&&isRir.test(m[1])?rpe('0.5',m[1]):null;
  return rpe(m[2],m[1]);
 };
 const score=scoreValue+'('+scale+')?';
 scan('('+effort+')'+scoreQualifier+score,rating);
 // Keep the entire report in one match. Never strip verbs or pronouns
 // globally, which could join a target or a correction to another field.
 const label='('+acronym+')';
 // Keep the effort noun in the label capture so rating still requires
 // a ten-point scale, even when it arrives in a later speech segment.
 scan('(?:my\\s+)?(?:actual\\s+)?('+acronym+'|effort)\\s+(?:was|is)(?=\\s|:|=)'+score,rating);
 scan('(?:ו[-־]?)?(?:ה[-־]?)?('+acronym+'|'+hebrewEffort+')(?:\\s+שלי)?(?:\\s+בפועל)?\\s+(?:היה|היי?תה|הוא|היא|יצא(?:\\s+לי)?)(?=\\s|:|=)'+score,rating);
 // A personal report can omit the verb. Keep the possessive and any
 // actual marker attached to the acronym so targets and bare scores fail.
 scan('my\\s+(?:actual\\s+)?'+label+'(?=\\s|:|=)'+score,rating);
 scan('(?:ו[-־]?)?ה[-־]?'+label+'(?:\\s+שלי)?\\s+בפועל(?=\\s|:|=)'+score,rating);
 // Hebrew also permits a possessive without an actual marker.
 scan('(?:ו[-־]?)?(?:ה[-־]?)?('+acronym+'|'+hebrewEffort+')\\s+שלי(?=\\s|:|=)'+score,rating);
 scan('(?:ו(?:[-־]|\\s+)?)?יצא\\s+לי\\s+'+label+'(?:\\s+של(?=\\s))?'+score,rating);
 scan('I\\s+got\\s+(?:an\\s+)?'+label+'(?:\\s+of(?=\\s))?'+score,rating);
 scan('('+num+')\\s*('+acronym+')',m=>{
  const result=rpe(m[1],m[2]);
  return result&&{...result,postfixRating:true};
 });
 // A full reserve phrase is longer than the overlapping repetition count.
 // Keep its original span so punctuation and competing fields still get checked.
 if(options.unit==='reps'){
  const reserve=(value:string,reservePhrase:Match['reservePhrase']='counted')=>{
   const result=rpe(value,'RIR');
   return result&&{...result,reservePhrase};
  };
  const inReserve='\\s+(?:left\\s+)?in\\s+reserve';
  scan('('+num+')\\s*(?:(?:reps?|repetitions?)'+inReserve+'|(?:חזרות|חזרה)\\s+ברזרבה)',m=>reserve(m[1]));
  // "I had two in reserve" refers to the count already performed.
  // Require the first-person clause below for these abbreviated reports
  // and for a singular noun that could otherwise follow a fractional load.
  const shortReserve='(?:\\s+more(?:\\s+(?:reps?|repetitions?))?)?'+inReserve;
  scan('('+num+')(?:'+shortReserve+'|\\s+ברזרבה)',m=>reserve(m[1],'reported'));
  scan('(?:half'+inReserve+'|חצי\\s+ברזרבה)',()=>reserve('0.5','reported'));
  scan('(?:חזרה\\s+ברזרבה|a\\s+(?:rep|repetition)'+inReserve+')',()=>reserve('1','reported'));
  // In Hebrew the numeral one follows the noun. Match the complete
  // reserve phrase before the shorter "חזרה אחת" can count as performed.
  // Match the conjunction only inside a complete reserve phrase. Removing
  // it globally could split a fractional weight or a performed rep count.
  const conjunction='ו(?:[-־]|\\s+)?';
  const joined='(?:'+conjunction+')?';
  scan('(?:'+joined+'חזרה\\s+(?:אחת|1)\\s+ברזרבה|'+singleRep+inReserve+')',()=>reserve('1'));
  scan(joined+'חזרה\\s+(?:אחת\\s+)?'+conjunction+'חצי\\s+ברזרבה',()=>reserve('1.5'));
  // A standalone spoken half needs an explicit reserve label. Never
  // infer it from an unfinished repetition or an unlabeled correction.
  scan('(?:half\\s+a\\s+(?:rep|repetition)'+inReserve+'|'+joined+'חצי\\s+חזרה\\s+ברזרבה)',()=>reserve('0.5'));
 }
 const used:Match[]=[],fields=new Map<Field,Match>();
 for(const m of matches.sort((a,b)=>a.start-b.start||b.end-a.end)){
  if(used.some(x=>m.start<x.end&&m.end>x.start))continue;
  if(fields.has(m.field))return {ok:false,reason:'ambiguous'};used.push(m);fields.set(m.field,m);
 }
 if(used.some(m=>hasDetachedDecimal(text,m.start)))return {ok:false,reason:'decimal'};
 // Keep decimal commas (0,5) and compact field separators (80 kg,8 reps).
 // Both commas are stripped as punctuation below. A detached ,5 or ،5
 // would otherwise reach review as five.
 for(const comma of text.matchAll(/(?<!\d)[,،](?=\d)/g)){
  if(!used.some(field=>field.end===comma.index))return {ok:false,reason:'decimal'};
 }
 // Accept each connector only in its own gap between two recognized fields.
 let unmatched='',cursor=0;
 for(const [i,m] of used.entries()){
  const gap=text.slice(cursor,m.start),previous=used[i-1]?.field;
  // Only accept a reps-first load connector when the mass unit is spoken.
  const afterCountedLoad=previous==='weight'&&used[i-2]?.field==='amount'&&!!used[i-1].unit;
  const effortConnector=(previous==='amount'||afterCountedLoad)&&m.field==='effort'&&(/^\s*@\s*$/.test(gap)||/^(?:[,;]\s*|\s+)(?:at(?:\s+an)?|ב)\s+$/i.test(gap));
  // "1 minute 05 RPE" can be a duration followed by an unfinished
  // rating. Require a rating connector or explicit seconds in this order.
  if(m.postfixRating&&previous==='amount'&&unitOf(used[i-1].unit??'')==='minutes'&&
     Number.isInteger(used[i-1].value)&&!effortConnector)return {ok:false,reason:'ambiguous'};
  const reserveAfterSet=(previous==='amount'||afterCountedLoad)&&!!m.reservePhrase;
  const reportedReserve=reserveAfterSet&&/^(?:[;,]\s*|\.\s+|\s+)(?:(?:and\s+)?I\s+had|(?:ו(?:[-־]|\s+)?)?נשאר[וה]\s+לי(?:\s+עוד)?)\s+$/iu.test(gap);
  if(m.reservePhrase==='reported'&&!reportedReserve)return {ok:false,reason:'ambiguous'};
  // A first-person lift introduces the first explicit mass only. Removing
  // the verb elsewhere could hide an interrupted second report.
  const lift=i===0&&m.field==='weight'&&m.unit&&/^\s*(?:I\s+lifted|הרמתי)\s+$/iu.test(gap);
  const fullSet=afterCountedLoad||(previous==='amount'&&used[i-2]?.field==='weight'&&!!used[i-2].unit);
  const reportedRating=fullSet&&m.field==='effort'&&!m.reservePhrase&&(
   ((afterSetReport.test(gap)||pausedRating.test(gap))&&startsWithRating.test(text.slice(m.start,m.end)))||
   (afterActualCue.test(gap)&&startsWithActualLabel.test(text.slice(m.start,m.end))));
  const connector=lift||reportedRating||reportedReserve||(previous==='weight'&&m.field==='amount'&&/^(?:[,;]\s*|\s+)(?:for|ל)\s+$/i.test(gap))||
   (previous==='amount'&&m.field==='weight'&&m.unit&&/^(?:[,;]\s*|\s+)(?:with|at|עם|ב)\s+$/i.test(gap))||
   (reserveAfterSet&&/^(?:[,;]\s*|\s+)with\s+$/i.test(gap))||
   effortConnector;
  unmatched+=(connector?'':gap)+' ';
  cursor=m.end;
 }
 const tail=text.slice(cursor);
 const rest=(unmatched+tail)
  .replace(/(?:^|\s)(?:i did|i completed|did|completed|performed|עשיתי|ביצעתי|בצעתי|ביצוע|בפועל|actual|and|עם|של)(?=\s|$|[,.:])/giu,' ')
  .replace(/[,.:;!?\s،]/g,'').trim();
 if(rest)return {ok:false,reason:'ambiguous'};
 const w=fields.get('weight'),a=fields.get('amount'),e=fields.get('effort');
 if(!w||!a||!e)return {ok:false,reason:'incomplete'};
 // Connectors can introduce another field, but after the final value
 // "RPE seven and" or "RPE 8, בפועל" may be an interrupted correction.
 if(/\p{L}/u.test(tail))return {ok:false,reason:'unfinished'};
 if(w.basis&&basisMismatch(w.basis,options))return {ok:false,reason:'basis'};
 if(options.requireMassUnit&&!w.unit)return {ok:false,reason:'massUnit'};
 const loadUnit=w.unit?massOf(w.unit):options.displayUnit;
 if(hasAmbiguousLoadComma(text.slice(w.start,w.end),loadUnit))return {ok:false,reason:'loadComma'};
 const weightKg=toKg(w.value,loadUnit);
 const sourceUnit=unitOf(a.unit??'');let n=a.value;
 if(sourceUnit!==options.unit){if(sourceUnit==='reps'||options.unit==='reps')return {ok:false,reason:'unit'};n=sourceUnit==='minutes'?minutesToSeconds(n):n/60;}
 if(!Number.isFinite(weightKg)||weightKg<0||weightKg>1000||!Number.isInteger(n)||n<1||n>limits[options.unit]||!Number.isFinite(e.value)||e.value<1||e.value>10||!Number.isInteger(e.value*2))return {ok:false,reason:'invalid'};
 return {ok:true,reserve:isRir.test(e.unit??''),mass:{value:w.value,unit:loadUnit},values:{weight:weightKg,amount:n,actualRpe:e.value}};
}
