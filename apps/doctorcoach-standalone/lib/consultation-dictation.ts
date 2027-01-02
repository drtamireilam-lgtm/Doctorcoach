import type {ConsultationContent,ConsultationTextKey} from './consultation-summary';

export type DictationLanguage='he-IL'|'en-US';
export type DictationTarget=ConsultationTextKey|'full';
export type DictationSections=Record<ConsultationTextKey,string>;
export const DICTATION_LIMIT=20000;
export const DICTATION_FIELD_LIMIT=4000;
export const dictationKeys=['reason','findings','recommendations','trainingLimitations','tests'] as const satisfies readonly ConsultationTextKey[];
const emptySections=():DictationSections=>({reason:'',findings:'',recommendations:'',trainingLimitations:'',tests:''});
export const joinDictation=(a:string,b:string,separator='\n')=>a.trim()&&b.trim()?a.trimEnd()+separator+b.trim():a.trim()?a:b.trim();

// Only explicitly dictated section markers are recognized. Never infer a diagnosis,
// treatment, examination, future appointment or any other clinical fact.
const aliases:Record<ConsultationTextKey,string[]>={
 reason:['סיבת הפנייה','סיבת הפניה','תלונה עיקרית','reason for consultation','reason'],
 findings:['ממצאים והערכה רפואית','ממצאים','הערכה רפואית','findings and medical assessment','findings','assessment'],
 recommendations:['המלצות להמשך','המלצות','recommendations','follow-up recommendations'],
 trainingLimitations:['מגבלות והתאמות באימונים','מגבלות אימון','מגבלות באימונים','התאמות באימונים','training restrictions and adaptations','training restrictions','training limitations'],
 tests:['בדיקות להשלמה','בדיקות','investigations to complete','investigations','tests'],
};
const markers=dictationKeys.flatMap(key=>aliases[key].map(label=>({key,label}))).sort((a,b)=>b.label.length-a.label.length);
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const labels=markers.map(m=>escape(m.label)).join('|');
// Spoken "section findings" / "סעיף ממצאים" anywhere; unprefixed headings
// require a line/sentence boundary and a colon to avoid matching clinical prose.
const sectionPattern=new RegExp('(?:^|[\\s])(?:סעיף|section)\\s+('+labels+')(?=$|[\\s:：,.!?;])\\s*[:：]?|(?:^|[\\n.!?;])\\s*('+labels+')\\s*[:：]','giu');
export function splitDictation(transcript:string):{sections:DictationSections;unassigned:string}{
 const sections=emptySections(); let unassigned='',cursor=0,current:ConsultationTextKey|null=null;
 const add=(value:string)=>{if(current)sections[current]=joinDictation(sections[current],value);else unassigned=joinDictation(unassigned,value);};
 for(const match of transcript.matchAll(sectionPattern)){
  const key=markers.find(m=>m.label.toLocaleLowerCase()===(match[1]??match[2]).toLocaleLowerCase())?.key;
  if(!key||match.index===undefined)continue;
  // Preserve a preceding sentence punctuation character, if present.
  const prefix=/^[.!?;]/.test(match[0])?1:0;
  add(transcript.slice(cursor,match.index+prefix));current=key;cursor=match.index+match[0].length;
 }
 add(transcript.slice(cursor));return {sections,unassigned};
}
export function proposedDictation(target:DictationTarget,transcript:string){
 if(target==='full')return splitDictation(transcript);
 return {sections:{...emptySections(),[target]:transcript.trim()},unassigned:''};
}
export function mergeDictation(existing:ConsultationContent,sections:DictationSections):ConsultationContent{
 const merged={...existing};for(const key of dictationKeys)if(sections[key].trim())merged[key]=joinDictation(merged[key],sections[key]);return merged;
}
export function dictationFits(existing:ConsultationContent,sections:DictationSections){
 const next=mergeDictation(existing,sections);return dictationKeys.every(key=>next[key].length<=DICTATION_FIELD_LIMIT);
}

type RecognitionResult={isFinal:boolean;0?:{transcript:string}};
type RecognitionEvent={resultIndex:number;results:ArrayLike<RecognitionResult>};
export type LocalRecognition={
 processLocally?:boolean; lang:string; continuous:boolean; interimResults:boolean;
 onresult:((event:RecognitionEvent)=>void)|null; onend:(()=>void)|null;
 onerror:((event:{error:string})=>void)|null;
 onstart?:(()=>void)|null;
 start:()=>void;stop:()=>void;abort:()=>void;
};
export type RecognitionConstructor={
 new():LocalRecognition;
 available?:(options:{langs:string[];processLocally:true})=>Promise<string>;
 install?:(options:{langs:string[];processLocally:true})=>Promise<boolean>;
};
export type RecognitionHost={SpeechRecognition?:RecognitionConstructor;webkitSpeechRecognition?:RecognitionConstructor};

export type LocalRecognitionAvailability='available'|'downloadable'|'downloading'|'unavailable'|'unsupported';
export function recognitionConstructors(host:RecognitionHost){
 const engines=new Set<RecognitionConstructor>();
 for(const key of ['SpeechRecognition','webkitSpeechRecognition'] as const){
  // Reading either browser property can itself throw. Keep the editor
  // usable even when the host blocks both APIs.
  try{
   const engine=host[key];
   if(typeof engine==='function')engines.add(engine);
  }catch{continue;}
 }
 return [...engines];
}
// Fail closed. Local recognition is only prepared after explicit local support,
// installed language and successful processLocally=true readback.
export type LocalPack={install:()=>Promise<boolean>};
export async function inspectLocalRecognition(host:RecognitionHost,language:DictationLanguage):Promise<{status:LocalRecognitionAvailability;recognition:LocalRecognition|null;pack?:LocalPack}>{
 let status:LocalRecognitionAvailability='unsupported';
 let pack:LocalPack|undefined;
 for(const Ctor of recognitionConstructors(host)){
  try{
   if(typeof Ctor.available!=='function')continue;
   const instance=new Ctor();if(!('processLocally' in instance))continue;
   const availability=await Ctor.available({langs:[language],processLocally:true});
   if(availability==='downloading'){status='downloading';continue;}
   if(availability!=='available'&&availability!=='downloadable'){if(status==='unsupported')status='unavailable';continue;}
   instance.processLocally=true;if(instance.processLocally!==true)continue;
   if(availability==='downloadable'){
    // Keep the exact engine and language for a later explicit user gesture.
    // Continue checking for another engine with an already installed pack.
    const install=Ctor.install;
    if(typeof install==='function')pack??={install:()=>install.call(Ctor,{langs:[language],processLocally:true})};
    continue;
   }
   instance.lang=language;instance.continuous=true;instance.interimResults=true;
   return {status:'available',recognition:instance};
  }catch{continue;}
 }
 return pack&&status!=='downloading'?{status:'downloadable',recognition:null,pack}:{status,recognition:null};
}
export async function prepareLocalRecognition(host:RecognitionHost,language:DictationLanguage):Promise<LocalRecognition|null>{return (await inspectLocalRecognition(host,language)).recognition;}
// Final chunks only; interim recognition is for display and never applied.
// A result event can repeat earlier final results, so respect resultIndex and
// deduplicate indices within each individual recognition session.
export function readRecognitionEvent(event:RecognitionEvent,seen:Set<number>){
 const finals:string[]=[],partial:string[]=[];
 for(let i=0;i<event.results.length;i++){
  const r=event.results[i],value=r?.[0]?.transcript;if(typeof value!=='string')continue;
  if(r.isFinal){if(i>=event.resultIndex&&!seen.has(i)){seen.add(i);finals.push(value);}}
  else partial.push(value);
 }
 return {finalText:finals.join(' ').trim(),partialText:partial.join(' ').trim()};
}

