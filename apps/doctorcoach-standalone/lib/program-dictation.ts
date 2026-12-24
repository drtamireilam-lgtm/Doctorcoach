import {minutesToSeconds,parseRestSeconds} from './rest-prescription.ts';
import {hasAmbiguousLoadComma,loadCommaHint} from './load-units.ts';
import type {ImportRow} from './program-import.ts';
import type {WorkoutSection} from './workout-sections.ts';

export const PROGRAM_DICTATION_LIMIT=20000;
type ParsedRow=Omit<ImportRow,'exerciseId'|'matchStatus'|'matchConfidence'|'matchConfirmed'>;
type Field='sets'|'reps'|'weight'|'rpe'|'rir'|'rest'|'tempo'|'duration';
type Capture={start:number;end:number;field:Field;value:string;unit?:string;basis?:string;combinedReps?:string};
const hebrewNumbers:Record<string,number>={'אפס':0,'אחת':1,'אחד':1,'שתיים':2,'שתים':2,'שתי':2,'שניים':2,'שנים':2,'שני':2,'שלוש':3,'שלושה':3,'ארבע':4,'ארבעה':4,'חמש':5,'חמישה':5,'שש':6,'שישה':6,'שבע':7,'שבעה':7,'שמונה':8,'תשע':9,'תשעה':9,'עשר':10,'עשרה':10,'אחת עשרה':11,'אחד עשר':11,'שתים עשרה':12,'שתיים עשרה':12,'שנים עשר':12,'שניים עשר':12,'שלוש עשרה':13,'שלושה עשר':13,'ארבע עשרה':14,'ארבעה עשר':14,'חמש עשרה':15,'חמישה עשר':15,'שש עשרה':16,'שישה עשר':16,'שבע עשרה':17,'שבעה עשר':17,'שמונה עשרה':18,'שמונה עשר':18,'תשע עשרה':19,'תשעה עשר':19,'עשרים':20,'שלושים':30,'ארבעים':40,'חמישים':50,'שישים':60,'שבעים':70,'שמונים':80,'תשעים':90,'מאה':100,'מאתיים':200};
const englishNumbers:Record<string,number>={zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13,fourteen:14,fifteen:15,sixteen:16,seventeen:17,eighteen:18,nineteen:19,twenty:20,thirty:30,forty:40,fifty:50,sixty:60,seventy:70,eighty:80,ninety:90,hundred:100};
const aliases={...hebrewNumbers,...englishNumbers};
const escape=(s:string)=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const word=Object.keys(aliases).sort((a,b)=>b.length-a.length).map(escape).join('|');
const tens='עשרים|שלושים|ארבעים|חמישים|שישים|שבעים|שמונים|תשעים|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';
const single=Object.entries(aliases).filter(([,n])=>n>=1&&n<=9).map(([v])=>escape(v)).join('|');
const compound='(?:'+tens+')(?:[ -]+(?:ו[ ]*)?(?:'+single+'))';
export const spokenIntegerWords='(?:'+compound+'|'+word+')';
const whole='(?:\\d+(?:[.,]\\d+)?|\\.\\d+|'+spokenIntegerWords+')';
const halfSuffix='\\s+(?:וחצי|and\\s+a\\s+half)';
const halfEnd=new RegExp(halfSuffix+'$','iu');
const num='(?:'+whole+'(?:(?:\\s+(?:point|נקודה)\\s+'+whole+')|'+halfSuffix+')?)';
// Use identical labels for matching a report and deciding which scale it uses.
export const spokenRir='rir|אר\\s*איי?\\s*אר';
export const spokenRpe='rpe|אר\\s*פי\\s*איי?';
export const spokenNumberPattern=num;
const rangeSeparator='\\s*(?:[-–—]|עד|to)\\s*';
const range=num+'(?:'+rangeSeparator+num+')?';
const repLabel='חזרות|חזרה|reps?|repetitions?';
const before='(?<![\\p{L}\\p{N}.])',after='(?![\\p{L}\\p{N}])';
const durationUnit='minutes?|mins?|דקות|דקה|seconds?|secs?|שניות|שנייה|שניה';
export const massUnit='kg|kgs|kilos?|kilograms?|ק[״"׳\']?ג|קילו(?:גרם)?|lb|lbs|pounds?|פאונד|ליברות';
const dayNames:Record<string,string>={sunday:'1',monday:'2',tuesday:'3',wednesday:'4',thursday:'5',friday:'6',saturday:'7',ראשון:'1',שני:'2',שלישי:'3',רביעי:'4',חמישי:'5',שישי:'6',שבת:'7'};
const dayPattern=new RegExp('^(?:יום\\s+|day\\s+|session\\s+|אימון\\s+)?('+Object.keys(dayNames).join('|')+')(?=$|[\\s,:])|^(?:יום(?:\\s+אימון)?|day|session|אימון)\\s+('+num+')(?=$|[\\s,:])','iu');
const sectionPattern=/^(?:חימום|warm[- ]?up|מתיחות|stretch(?:ing|es)?|תרגילי האימון|אימון עיקרי|main(?: exercises)?)(?=$|[\s,:])/iu;
const tidy=(s:string)=>s.trim().replace(/^[\s,;:–—-]+|[\s,;:.–—-]+$/g,'').trim();
// Mobile keyboards may add whitespace after punctuation. A detached
// mark before a suffix value (", 75 kg") needs clarification. Keep
// "reps, 75 kg" and ".75 kg" intact.
export function hasDetachedDecimal(text:string,start:number){
 if(!/\d/.test(text[start]))return false;
 let mark=start-1;
 while(mark>=0&&/\s/.test(text[mark]))mark--;
 return mark>=0&&/[.,،]/.test(text[mark])&&!/[\p{L}\p{N}]/u.test(text[mark-1]??'');
}
export function spokenNumber(raw:string):string|null{
 const v=raw.trim().toLowerCase().replace(/\s+/g,' ');
 if(/^\.\d+$/.test(v))return '0'+v;
 if(halfEnd.test(v)){
  const base=v.replace(halfEnd,'');
  if(halfEnd.test(base))return null;
  const n=spokenNumber(base);
  return n!==null&&/^\d+$/.test(n)?n+'.5':null;
 }
 if(/^\d+(?:[.,]\d+)?$/.test(v))return v.replace(',','.');
 const decimal=v.split(/\s+(?:point|נקודה)\s+/);
 if(decimal.length===2){const a=spokenNumber(decimal[0]),b=spokenNumber(decimal[1]);return a!==null&&b!==null&&/^\d+$/.test(a)&&/^\d+$/.test(b)?a+'.'+b:null;}
 if(v in aliases)return String(aliases[v]);
 const m=new RegExp('^('+tens+')[ -]+(?:ו[ ]*)?('+single+')$','iu').exec(v);
 if(m)return String(aliases[m[1]]+aliases[m[2]]);
 return null;
}
// Fold hundreds only when the entire phrase ends in a mass unit. A count
// following a bare weight label may belong to the next field instead.
const hundred='(?:one|two|three|four|five|six|seven|eight|nine)\\s+hundred|מאה|מאתיים|(?:שלוש|ארבע|חמש|שש|שבע|שמונה|תשע)\\s+מאות';
// Join individual digits only between a decimal marker and an explicit
// mass unit. Keep leading zeros and leave unrelated counts untouched.
const digitWords=new RegExp(before+'(point|נקודה)\\s+(\\p{L}+(?:\\s+\\p{L}+){1,2})(?=\\s+(?:'+massUnit+')'+after+')','giu');
function normalizeLoadDigits(text:string){
 return text.replace(digitWords,(raw:string,marker:string,words:string)=>{
  if(/[a-z]/i.test(words)&&/[א-ת]/.test(words))return raw;
  const digits=words.split(/\s+/).map(word=>spokenNumber(word));
  if(!digits.every(d=>d!==null&&/^\d$/.test(d)))return raw;
  return marker+' '+digits.join('');
 });
}
// Never turn a second load after a comma into decimal digits of the first.
const ambiguousHundreds=new RegExp(before+'(?:point|נקודה)\\s+(?:'+hundred+'|hundred)'+after,'iu');
const fraction='(?:and\\s+a\\s+half|וחצי|(?:point|נקודה)\\s+(?:\\d+|'+spokenIntegerWords+'))';
const spokenLoad=new RegExp(before+'(?<!\\d,)'+'('+hundred+')(?:\\s+(?:and\\s+|ו[-־ ]?)?('+spokenIntegerWords+'))?(?=(?:\\s+'+fraction+')?\\s+(?:'+massUnit+')'+after+')','giu');
export function normalizeSpokenLoads(text:string){
 if(ambiguousHundreds.test(text))return null;
 text=normalizeLoadDigits(text);
 return text.replace(spokenLoad,(raw:string,base:string,tail?:string)=>{
  const [first,scale]=base.split(/\s+/);
  const count=spokenNumber(first);
  const remainder=tail?spokenNumber(tail):'0';
  if(count===null||remainder===null||Number(remainder)>=100||
     (tail&&(Number(remainder)===0||/[א-ת]/.test(base)!==/[א-ת]/.test(tail))))return raw;
  return String(Number(count)*(scale?100:1)+Number(remainder));
 });
}
// Unmatched load words can otherwise become part of a custom exercise name.
const strayLoad=new RegExp(before+'(?:'+massUnit+'|hundred|מאה|מאתיים|מאות)'+after,'iu');
const trailingNumber=new RegExp(before+'(?:'+num+'|נקודה|point)(?:\\s+and)?[\\s,]*$','iu');
// Match complete numbers on both sides so twenty-five stays a single count.
const endpoints=new RegExp('^('+num+')'+rangeSeparator+'('+num+')$','iu');
function spokenRange(raw:string):string|null{
 const count=spokenNumber(raw);
 if(count!==null)return count;
 const pair=endpoints.exec(raw);
 if(!pair)return null;
 const low=spokenNumber(pair[1]),high=spokenNumber(pair[2]);
 return low===null||high===null?null:low+'-'+high;
}
const timeUnit=(raw:string)=>/^(min|דק)/i.test(raw)?'minutes':'seconds';
function captures(text:string):Capture[]{
 const found:Capture[]=[];
 function scan(pattern:string,fn:(m:RegExpMatchArray)=>Omit<Capture,'start'|'end'>|null){for(const m of text.matchAll(new RegExp(before+pattern+after,'giu'))){const value=fn(m);if(value&&m.index!==undefined)found.push({...value,start:m.index,end:m.index+m[0].length});}}
 function field(label:string,key:Field,numberPattern=num){
  const convert=key==='reps'?spokenRange:spokenNumber;
  scan('('+numberPattern+')\\s+(?:'+label+')',m=>{const value=convert(m[1]);return value===null?null:{field:key,value};});
  scan('(?:'+label+')\\s*[:=]?\\s*('+numberPattern+')',m=>{const value=convert(m[1]);return value===null?null:{field:key,value};});
 }
 field('סטים|סט|sets?','sets');field(repLabel,'reps',range);field(spokenRpe+'|מאמץ','rpe');field(spokenRir,'rir');
 // Combined dose is explicit; the two captures have the same span and are applied together below.
 scan('('+num+')\\s*[x×*]\\s*('+range+')(?:\\s*(?:('+repLabel+')|('+durationUnit+')))?',m=>{
  const sets=spokenNumber(m[1]),reps=spokenRange(m[2]);
  return sets!==null&&reps!==null?{field:'sets',value:sets,combinedReps:reps,unit:m[3]?'reps':m[4]?timeUnit(m[4]):undefined}:null;
 });
 const restValue=(raw:string,u:string)=>{const n=spokenNumber(raw);return n===null?null:String(timeUnit(u)==='minutes'?minutesToSeconds(Number(n)):Number(n));};
 scan('(?:rest|מנוחה)\\s*[:=]?\\s*('+num+')\\s*('+durationUnit+')',m=>{const value=restValue(m[1],m[2]);return value===null?null:{field:'rest',value,unit:timeUnit(m[2])};});
 // Reserve the whole clock, including malformed extra components. Otherwise
 // the last number in "rest 0:01:30 kg" can become a prescribed load.
 const clockPattern=/(?<![\p{L}\p{N}.])(?:rest|מנוחה)\s*[:=]?\s*(\d+(?:\s*:+\s*\d+)+(?:[.,]\d+)?)/giu;
 for(const match of text.matchAll(clockPattern)){
  const start=match.index!,end=start+match[0].length;
  const clock=match[1].replace(/\s/g,'');
  try{
   parseRestSeconds(clock);
   found.push({start,end,field:'rest',value:clock});
  }catch{
   found.push({start,end,field:'rest',value:'',unit:'invalid-clock'});
  }
 }
 // In "30 seconds rest 2 minutes", the rest instruction owns the second
 // duration. Keep suffix forms such as "8 reps 30 seconds rest" too.
 const restStarts=new Set(found.filter(c=>c.field==='rest').map(c=>c.start));
 scan('('+num+')\\s*('+durationUnit+')\\s+(rest|מנוחה)',m=>{
  if(m.index!==undefined&&restStarts.has(m.index+m[0].length-m[3].length))return null;
  const value=restValue(m[1],m[2]);
  return value===null?null:{field:'rest',value};
 });
 scan('(?:rest|מנוחה)\\s*[:=]?\\s*('+num+')',m=>{const n=spokenNumber(m[1]);return n===null?null:{field:'rest',value:n,unit:'unspecified'};});
 scan('(?:weight|load|משקל)\\s*[:=]?\\s*('+num+')(?:\\s*('+massUnit+'))?(?:\\s+(per side|each side|לכל צד))?',m=>{
  // A name can end in "weight". Leave its following count for the dose
  // matcher. Explicit mass suffixes and later load labels still apply.
  const prefix=text.slice(0,m.index);
  if((/^משקל/u.test(m[0])&&/(?:שיווי|שווי)[\s־-]+$/u.test(prefix))||
     (/^weight/i.test(m[0])&&/\bbody[\s-]+$/i.test(prefix)))return null;
  const value=spokenNumber(m[1]);
  return value===null?null:{field:'weight',value,unit:m[2],basis:m[3]?'per-side':undefined};
 });
 scan('('+num+')\\s*('+massUnit+')(?:\\s+(per side|each side|לכל צד))?',m=>{const value=spokenNumber(m[1]);return value===null?null:{field:'weight',value,unit:m[2],basis:m[3]?'per-side':undefined};});
 scan('('+num+')\\s*('+durationUnit+')',m=>{const value=spokenNumber(m[1]);return value===null?null:{field:'duration',value,unit:timeUnit(m[2])};});
 scan('(?:tempo|טמפו)\\s*[:=]?\\s*('+num+')[ -–—]+('+num+')[ -–—]+('+num+')[ -–—]+('+num+')',m=>{const v=m.slice(1,5).map(spokenNumber);return v.every(x=>x!==null)?{field:'tempo',value:v.join('-')}:null;});
 return found.sort((a,b)=>a.start-b.start||b.end-a.end);
}
const startsWithNumber=new RegExp('^(?:[.0-9]|'+spokenIntegerWords+after+')','iu');
const sourceLabel=(language:'he'|'en')=>language==='he'?'הכתבת תוכנית':'Program dictation';
function rowFromText(source:string,dayId:string,sourceDay:string,section:WorkoutSection,index:number,language:'he'|'en'):ParsedRow{
 const normalized=normalizeSpokenLoads(source);
 const raw=normalized??source;
 const proposed=captures(raw),used:Capture[]=[],values:Partial<Record<Field,string>>={},issues:string[]=[];
 const issue=(he:string,en:string)=>issues.push(language==='he'?he:en);
 const assign=(field:Field,value:string)=>{if(values[field]!==undefined&&values[field]!==value){values[field]='';issue('ערכים סותרים: '+field,'Conflicting values: '+field);}else values[field]=value;};
 let weightUnit='',loadBasis='',unit='';
 // Bare 3x8 inherits the library unit. Explicit repetitions must survive
 // exercise matching even for library entries normally timed in seconds.
 function dose(value:string,explicitUnit:string){
  if((explicitUnit==='minutes'||explicitUnit==='seconds')&&value.includes('-')){
   issue('בחרו משך אחד לכל סט.','Choose one duration per set.');
   values.reps='';unit='';return;
  }
  if(values.reps!==undefined&&(unit||'reps')!==(explicitUnit||'reps')){
   values.reps='';unit='';
   issue('יחידות סותרות. בחרו חזרות, שניות או דקות.','Conflicting units. Choose repetitions, seconds or minutes.');
   return;
  }
  assign('reps',value);
  unit=values.reps?(explicitUnit||unit):'';
 }
 for(const c of proposed){
  if(used.some(a=>c.start<a.end&&c.end>a.start))continue;
  used.push(c);
  if(c.field==='sets'&&c.combinedReps){assign('sets',c.value);dose(c.combinedReps,c.unit??'');continue;}
  if(c.field==='rest'&&c.unit==='invalid-clock'){
   values.rest='';
   issue('זמן מנוחה לא תקין. הזינו דקות ושניות, למשל 1:30.','Invalid rest time. Enter minutes and seconds, e.g. 1:30.');
   continue;
  }
  if(c.field==='rest'&&c.unit==='unspecified'){issue('זמן מנוחה ללא יחידה: יש לבחור שניות או דקות.','Rest has no explicit unit; choose seconds or minutes.');continue;}
  if(c.field==='reps'){dose(c.value,'reps');continue;}
  if(c.field==='duration'&&c.unit){
   // A second duration can duplicate the work value and silently disappear
   // from "rest 2 minutes 30 seconds". Require a single rest value instead.
   const prev=used[used.length-2];
   if(prev?.field==='rest'&&prev.unit==='minutes'&&c.unit==='seconds'&&/^\s+$/u.test(raw.slice(prev.end,c.start))){
    values.rest='';values.reps='';unit='';
    issue('הזינו זמן מנוחה אחד, למשל 2:30.','Enter one rest time, e.g. 2:30.');
    continue;
   }
   dose(c.value,c.unit);continue;
  }
  if(c.field==='weight'){
   const nextUnit=c.unit?(/^(lb|pound|פאונד|ליבר)/i.test(c.unit)?'lb':'kg'):'';
   const nextBasis=c.basis??'';
   if(values.weight!==undefined&&(weightUnit!==nextUnit||loadBasis!==nextBasis)){
    values.weight='';issue('יחידות משקל או משקל לכל צד סותרים. בדקו את התמלול.','Conflicting weight units or per-side instructions. Check the transcript.');continue;
   }
   weightUnit=nextUnit;loadBasis=nextBasis;
  }
  assign(c.field,c.value);
 }
 // Suffix captures start after a sign or detached comma. Clear them
 // after resolving overlaps so repetition cannot restore a bad value.
 // Preserve a spaced separator ("Squat - 3x8") and internal ranges.
 const signedStarts=new Set<number>();
 let ambiguousComma=false,groupedLoad=false;
 for(const c of used){
  const beforeValue=raw.slice(0,c.start);
  const signed=/[-−]\s*$/u.test(beforeValue)&&(
   c.field==='weight'||(startsWithNumber.test(raw.slice(c.start,c.end))&&
    !(c===used[0]&&/\s-\s+$/u.test(beforeValue)))
  );
  if(signed)signedStarts.add(c.start);
  else if(c.field==='weight'&&hasAmbiguousLoadComma(raw.slice(c.start,c.end),weightUnit==='lb'?'lb':'kg'))groupedLoad=true;
  else if(hasDetachedDecimal(raw,c.start))ambiguousComma=true;
  else continue;
  const field=c.field==='duration'?'reps':c.field;
  values[field]='';
  if(field==='reps'||c.combinedReps){values.reps='';unit='';}
 }
 if(signedStarts.size)issue('ערך שלילי לא תקין. בדקו את סימן המינוס בתמלול.','Invalid negative value. Check the minus sign in the transcript.');
 if(groupedLoad)issues.push(loadCommaHint(language==='en'));
 if(ambiguousComma)issue('פסיק לא ברור. לשבר כתבו 0,75 ק״ג. בין שדות כתבו למשל 8 חזרות, 75 ק״ג.','Ambiguous comma. For a fraction write 0.75 kg. For separate fields write “8 reps, 75 kg”.');
 const first=used[0]?.start??raw.length;
 let name=tidy(raw.slice(0,first)).replace(/^(?:תרגיל(?: הבא)?|exercise|next exercise|לאחר מכן|then|next)\s*[:,-]?\s*/iu,'').trim();
 if(normalized===null||strayLoad.test(name)||(used[0]?.field==='weight'&&trailingNumber.test(name))){
  values.weight='';issue('משקל לא ברור. בדקו את התמלול והזינו משקל ויחידה.','Unclear weight. Check the transcript and enter a weight and unit.');
 }
 if(!name)issue('שם התרגיל חסר.','Exercise name is missing.');
 const tail=used.length?tidy(raw.slice(first).split('').map((ch,i)=>used.some(c=>i+first>=c.start&&i+first<c.end)?' ':ch).join('').replace(/\s+/g,' ')):'';
 // Unknown words are retained for review rather than interpreted as exercise parameters.
 if(tail&&/[\p{L}\p{N}]/u.test(tail))issue('טקסט שלא פוענח בשורה — בדקו והעבירו להערות או ערכים: '+tail.slice(0,220),'Unparsed wording — review and move to notes or values: '+tail.slice(0,220));
 if(!values.sets)issue('מספר סטים חסר או לא זוהה.','Sets missing or not recognized.');
 if(!values.reps)issue('חזרות או משך חסרים או לא זוהו.','Reps or duration missing or not recognized.');
 if(section==='main'&&!values.rpe&&!values.rir)issue('יעד RPE/RIR חסר. הזינו יעד או בדקו שהיעד ייקבע בהמשך בטיוטה.','RPE/RIR target missing. Enter it or explicitly confirm it will be set later in the draft.');
 if(values.rpe&&values.rir)issue('יש לבחור RPE או RIR.','Choose RPE or RIR.');
 const superset=/(?:סופר[ -]?סט|super[ -]?set)/iu.test(raw);
 if(superset)issue('סופר־סט: בדקו את ההוראה בהערות; אין קיבוץ אוטומטי.','Superset: review notes; automatic grouping is not supported.');
 const notes=[/[\p{L}\p{N}]/u.test(tail)?tail:'',superset?(language==='he'?'הוראת סופר־סט: ':'Superset instruction: ')+source:''].filter(Boolean).join('\n').slice(0,500);
 const negative=/(weight|load|משקל|rpe|rir|sets|סטים|reps|חזרות|rest|מנוחה)\s*[:=]?\s*[-−]\d/giu;
 for(const m of raw.matchAll(negative)){
  // In "8 reps -2 RIR" the sign belongs to the reserve count.
  if(signedStarts.has(m.index+m[0].length-1))continue;
  const v=m[1].toLowerCase(),key:Field=/^(weight|load|משקל)$/.test(v)?'weight':/^(sets|סטים)$/.test(v)?'sets':/^(reps|חזרות)$/.test(v)?'reps':/^(rest|מנוחה)$/.test(v)?'rest':v==='rir'?'rir':'rpe';values[key]='';issue('ערך שלילי לא תקין — בדקו במקור.','Negative value — check the original.');}
 if(values.weight===''){weightUnit='';loadBasis='';}
 if(source.length>500||name.length>200||notes.length>500)issue('שורה ארוכה: פצלו או בדקו את הטקסט המקורי.','Long row: split or review original text.');
 return {row:index+1,name:name.slice(0,200),originalName:name.slice(0,200),sourceDay,dayId,sourceSheet:sourceLabel(language),sourceKey:'voice:'+index,sourceRow:[source.slice(0,500)],sets:values.sets??'',reps:values.reps??'',weight:values.weight??'',weightUnit,loadBasis,rpe:values.rpe??'',rir:values.rir??'',rest:values.rest??'',tempo:values.tempo??'',notes,unit,section,issues,ignored:false};
}
export type ProgramDictationResult={rows:ParsedRow[];unassigned:string[]};
/** Explicit, local parsing only. No exercise names or prescription values invented. */
export function parseProgramDictation(input:string,{language='he',defaultDay='1',defaultSection='main'}:{language?:'he'|'en';defaultDay?:string;defaultSection?:WorkoutSection}={}):ProgramDictationResult{
 if(input.length>PROGRAM_DICTATION_LIMIT)throw Error(language==='he'?'ההכתבה ארוכה מדי.':'Dictation is too long.');
 const rows:ParsedRow[]=[],unassigned:string[]=[];let dayId=/^[1-7]$/.test(defaultDay)?defaultDay:'1',sourceDay=language==='he'?'אימון '+dayId:'Session '+dayId,section=defaultSection;let group='',groupNo=0;
 const chunks=input.replace(/\r/g,'').split(/\n+|[;!?]+|(?<!\d)\.(?=\s|$)|\.(?=\s+(?:יום|אימון|תרגיל|לאחר מכן|day|session|exercise|next|then|[\p{L}]))|\s+(?:לאחר מכן|תרגיל הבא|ואז|next exercise|then exercise|then)\s+/iu).map(tidy).filter(Boolean);
 for(let raw of chunks){
  const day=dayPattern.exec(raw);
  if(day){const id=day[1]?dayNames[day[1].toLowerCase()]:spokenNumber(day[2]);if(!id||!(/^[1-7]$/.test(id))){unassigned.push(raw);continue;}
   dayId=id;sourceDay=day[0].trim();section='main';group='';raw=tidy(raw.slice(day[0].length));
   if(!raw)continue;
   if(!captures(raw).length&&/^(?:אימון|workout|training)\b|^אימון(?:\s|$)/iu.test(raw)){sourceDay=[sourceDay,raw].join(' · ').slice(0,100);continue;}
   // If title and first exercise were combined, let the coach correct the name.
  }
  if(/^(?:סיום סופר[ -]?סט|end super[ -]?set)$/iu.test(raw)){group='';continue;}
  const superMarker=/^(?:סופר[ -]?סט|super[ -]?set)(?:\s+([A-Z0-9א-ת]))?\s*(?::|$)/iu.exec(raw);
  if(superMarker){groupNo++;group=(language==='he'?'סופר־סט ':'Superset ')+(superMarker[1]??groupNo);raw=tidy(raw.slice(superMarker[0].length));if(!raw)continue;}
  const part=sectionPattern.exec(raw);
  if(part){group='';section=/^(?:חימום|warm)/iu.test(part[0])?'warmup':/^(?:מתיחות|stretch)/iu.test(part[0])?'stretch':'main';raw=tidy(raw.slice(part[0].length));if(!raw)continue;}
  if(!raw)continue;
  if(rows.length>=60)throw Error(language==='he'?'ניתן לבדוק עד 60 שורות. פצלו את ההכתבה.':'Review up to 60 rows; split the dictation.');
  const row=rowFromText(raw,dayId,sourceDay,section,rows.length,language);
  if(group){row.notes=[group,row.notes].filter(Boolean).join(' · ').slice(0,500);}
  rows.push(row);
 }
 return {rows,unassigned};
}
