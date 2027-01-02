import {parseImportSource,parseSetReps,type ImportSource} from './import-source.ts';
import {parseCardioPrescription,isCardioExerciseId,type CardioPrescription} from './cardio.ts';
import type {CardioExecution} from './cardio-player.ts';
import {parseLoadMetadata,fromKg,hasExternalResistance,type LoadMetadata} from './load-units.ts';
import {effortName,effortValue,effortTarget,type EffortScale} from './effort.ts';
import type {CustomExercise} from './custom-exercise-types.ts';
import {defaultWorkoutSection,workoutSection,type WorkoutSection} from './workout-sections.ts';
import {highReps,comparableHighRep,highRepRelative,highRepDecline,declineAtSameReps,samePerformedLoad,supportedEffort,validWeight} from './high-rep-load.ts';
import {duringPain,workoutTimestamp} from './workout-context.ts';
export type Unit = 'reps' | 'seconds' | 'minutes';
export type ExerciseTempo={eccentric:number;bottom:number;concentric:number;top:number};
export type WarmupSetPrescription = {amount:number;weight:number};
export type PlanItem = { setReps?:{min:number;max:number}[];importSource?:ImportSource; load?:LoadMetadata; warmupSets?:WarmupSetPrescription[]; side?:'left'|'right'|'both'; exerciseId: string; cardio?:CardioPrescription; occurrenceId?:string; customExercise?:CustomExercise;sets: number; reps: number; repsMax?:number|null; unit: Unit; weight: number; weightUnspecified?:boolean; notes: string; restSeconds?:number|null; tempo?:ExerciseTempo|null; targetRpe?: number|null; targetRpes?:(number|null)[]; effortScale?:EffortScale; approvedSubstitutions?:string[]; dayId?:string; workoutSection?:WorkoutSection };
export type SetResult = { weightSource?:'manual'|'automatic'; done: boolean; amount: number|null; weight: number|null; actualRpe?: number|null; painDuring?:number|null };
export type ReadinessSnapshot={id:string;day:string;version:number;capturedAt:string;data:{sleep:number;energy:number;stress:number;note:string;sleepQuality?:number|null;recovery?:number|null;soreness?:number|null;fatigue?:number|null}};
export type WorkoutFollowup={day:string;pain:number;recordedAt:string};
export type SessionExercise = PlanItem & { prescription?:PlanItem; prescribedPosition?:number; name: string; cardioResult?:CardioExecution; results: SetResult[]; warmupResults?:SetResult[]; swappedFrom?:string;swappedFromExerciseId?:string;swapReason?:import('./smart-exercise.ts').SwapReason };
export type TrainingSession = {
  id: string; planMode?:'legacy'|'self'|'coached'; programId?:string|null; status: 'active' | 'completed' | 'cancelled'; items: SessionExercise[];
  startedAt: string; finishedAt: string | null; before: number|null; after: number | null;
  plannedSets: number; completedSets: number; version: number;
  retrospective?:import('./retrospective-workout.ts').RetrospectiveMetadata|null;
  readiness?:ReadinessSnapshot|null; followup?:WorkoutFollowup|null;
  finishFeedback?:{effort:number|null;note:string}|null;
};
export type TrainingStats = { total: number; week: number; sets: number };
export type TrainingFeed = { ownerId?:string; active: TrainingSession | null; history: TrainingSession[]; stats: TrainingStats };
export type LegacyLog = { id: number; exerciseCount: number; before: number; after: number; createdAt: string };
export const unitLabels: Record<Unit, string> = { reps: 'חזרות', seconds: 'שניות', minutes: 'דקות' };
export const unitMax: Record<Unit, number> = { reps: 100, seconds: 3600, minutes: 180 };

export class TrainingError extends Error {
  status: number;
  session?: TrainingSession;
  constructor(message: string, status = 400, session?: TrainingSession) {
    super(message); this.status = status; this.session = session;
  }
}

export class WorkoutAccessChanged extends TrainingError {
  readonly code = 'workout_access_changed';
  constructor() {
    super('האימון אינו שייך למסלול או לתוכנית הפעילים. אפשר לסיים או לבטל אותו.', 403);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function isScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10;
}
export function defaultPrescription(exerciseId: string): PlanItem {
  if(isCardioExerciseId(exerciseId))return {exerciseId,sets:1,reps:1,unit:'seconds',weight:0,notes:'',cardio:{activityId:exerciseId.slice(7) as CardioPrescription['activityId'],mode:'steady',targets:{durationSeconds:600}}};
  if(exerciseId==='suitcase-carry')return {exerciseId,sets:2,reps:25,unit:'seconds',weight:0,notes:'זמן לכל צד; יש להחליף יד.',workoutSection:'main'};
  if(exerciseId==='assisted-pull-up')return {exerciseId,sets:2,reps:10,unit:'reps',weight:0,notes:'ציינו כאן את משקל הסיוע במכונה. שדה המשקל מיועד לעומס חיצוני, ולא למשקל הסיוע.',workoutSection:'main'};
  return { exerciseId, sets: exerciseId === 'walk' ? 1 : 2, reps: exerciseId === 'walk' ? 10 : exerciseId === 'balance' ? 25 : 10,
    unit: exerciseId === 'walk' ? 'minutes' : exerciseId === 'balance'||exerciseId.startsWith('stretch-') ? 'seconds' : 'reps', weight: 0, notes: '',workoutSection:defaultWorkoutSection(exerciseId) };
}

export function parsePlanItem(value: unknown, fallback?: PlanItem): PlanItem {
  if (!isRecord(value) || typeof value.exerciseId !== 'string') throw new TrainingError('פרטי התרגיל אינם תקינים.');
  const cardio=value.cardio===undefined?fallback?.cardio:parseCardioPrescription(value.cardio);
  if(value.exerciseId.startsWith('cardio:')&&(!cardio||!isCardioExerciseId(value.exerciseId)||value.exerciseId!==`cardio:${cardio.activityId}`)||cardio&&!value.exerciseId.startsWith('cardio:'))throw new TrainingError('פעילות אירובית לא תקינה.');
  const defaults = fallback ?? defaultPrescription(value.exerciseId);
  const unit = value.unit ?? defaults.unit;
  const sets = value.sets ?? defaults.sets;
  const reps = value.reps ?? defaults.reps;
  const weight = value.weight ?? defaults.weight;
  let load:LoadMetadata|undefined;
  try{load=parseLoadMetadata(value.load===undefined&&defaults.load?{...defaults.load,sourceValue:weight===defaults.weight?defaults.load.sourceValue:fromKg(weight as number,defaults.load.sourceUnit)}:value.load,weight as number);}catch{throw new TrainingError('פרטי יחידת המשקל אינם תקינים.');}
  const notes = value.notes ?? defaults.notes;
  const workoutSection=value.workoutSection??defaults.workoutSection??'main';
  if(!['warmup','main','stretch'].includes(workoutSection as string))throw new TrainingError('בחרו חימום, תרגילי אימון או מתיחות.');
  const effortScale=value.effortScale??defaults.effortScale??'rpe';if(effortScale!=='rpe'&&effortScale!=='rir')throw new TrainingError('שיטת מאמץ לא תקינה.');
  const targetRpe = value.targetRpe === undefined ? (defaults.targetRpe ?? null) : parseRpe(value.targetRpe);
  if (!['reps','seconds','minutes'].includes(unit as string)) throw new TrainingError('בחרו יחידת מידה תקינה.');
  if (typeof sets !== 'number' || !Number.isInteger(sets) || sets < 1 || sets > 20) throw new TrainingError('מספר הסטים צריך להיות בין 1 ל־20.');
  if (typeof reps !== 'number' || !Number.isInteger(reps) || reps < 1 || reps > unitMax[unit as Unit]) throw new TrainingError('הכמות לתרגיל אינה בטווח המותר.');
  const repsMax=value.repsMax===undefined?defaults.repsMax:value.repsMax;
  if(repsMax!=null&&(unit!=='reps'||typeof repsMax!=='number'||!Number.isInteger(repsMax)||repsMax<reps||repsMax>100))throw new TrainingError('טווח החזרות צריך להיות בין 1 ל־100, והגבול העליון לא קטן מהתחתון.');
  const weightUnspecified=value.weightUnspecified===undefined?(value.weight===undefined?defaults.weightUnspecified:false):value.weightUnspecified;
  if(weightUnspecified!==undefined&&(typeof weightUnspecified!=='boolean'||weightUnspecified&&weight!==0))throw new TrainingError('משקל שלא הוגדר אינו יכול לכלול ערך מספרי.');
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1000) throw new TrainingError('המשקל צריך להיות בין 0 ל־1,000 ק״ג.');
  if (typeof notes !== 'string' || notes.length > 500) throw new TrainingError('אפשר לכתוב עד 500 תווים בהערה.');
  const restSeconds=value.restSeconds===undefined?defaults.restSeconds:value.restSeconds;
  if(restSeconds!==undefined&&restSeconds!==null&&(typeof restSeconds!=='number'||!Number.isInteger(restSeconds)||restSeconds<0||restSeconds>1800))throw new TrainingError('מנוחה צריכה להיות בין 0 ל־1800 שניות.');
  const rawTempo=value.tempo===undefined?defaults.tempo:value.tempo;
  let tempo:ExerciseTempo|null|undefined;
  if(rawTempo===null)tempo=null;
  else if(rawTempo!==undefined){
   if(unit!=='reps'||!isRecord(rawTempo))throw new TrainingError('טמפו זמין לתרגילים הנמדדים בחזרות.');
   const keys=['eccentric','bottom','concentric','top'] as const;
   if(keys.some(k=>typeof rawTempo[k]!=='number'||!Number.isFinite(rawTempo[k])||Number(rawTempo[k])<0||Number(rawTempo[k])>60||!Number.isInteger(Number(rawTempo[k])*10))||keys.every(k=>rawTempo[k]===0))throw new TrainingError('יש להגדיר זמן לכל שלב בטמפו, בין 0 ל־60 שניות, ולפחות שלב אחד מעל אפס.');
   tempo=Object.fromEntries(keys.map(k=>[k,rawTempo[k]])) as ExerciseTempo;
  }
  const rawTargets=value.targetRpes===undefined?defaults.targetRpes:value.targetRpes;
  let targetRpes:(number|null)[]|undefined;
  if(rawTargets!==undefined&&rawTargets!==null){
   if(!Array.isArray(rawTargets)||rawTargets.length>20||(value.targetRpes!==undefined&&rawTargets.length!==sets))throw new TrainingError('יש להגדיר יעד מאמץ לכל סט בתרגיל.');
   targetRpes=Array.from({length:sets},(_,i)=>i<rawTargets.length?parseRpe(rawTargets[i]):targetRpe);
  }
  const rawWarmups=value.warmupSets===undefined?defaults.warmupSets:value.warmupSets;
  let warmupSets:WarmupSetPrescription[]|undefined;
  if(rawWarmups!==undefined){
   if(!Array.isArray(rawWarmups)||rawWarmups.length>20)throw new TrainingError('אפשר להגדיר עד 20 סטים לחימום.');
   warmupSets=rawWarmups.map(set=>{
    if(!isRecord(set)||typeof set.amount!=='number'||!Number.isInteger(set.amount)||set.amount<1||set.amount>unitMax[unit as Unit]||typeof set.weight!=='number'||!Number.isFinite(set.weight)||set.weight<0||set.weight>1000)throw new TrainingError('פרטי סט החימום אינם תקינים.');
    return {amount:set.amount,weight:set.weight};
   });
  }
  const side=value.side===undefined?defaults.side:value.side===null?undefined:value.side;
  if(side!==undefined&&!['left','right','both'].includes(String(side)))throw new TrainingError('יש לבחור צד שמאל, ימין או שני הצדדים.');
  const occurrenceId=value.occurrenceId??defaults.occurrenceId;
  if(occurrenceId!==undefined&&(typeof occurrenceId!=='string'||!/^[a-zA-Z0-9:_-]{1,160}$/.test(occurrenceId)))throw new TrainingError('מזהה הופעת התרגיל אינו תקין.');
  const setReps=parseSetReps(value.setReps===undefined?defaults.setReps:value.setReps,sets,unit);
  const importSource=parseImportSource(value.importSource??defaults.importSource,value.exerciseId,sets);
  return { exerciseId: value.exerciseId,...(restSeconds===undefined?{}:{restSeconds}),...(setReps?{setReps}:{}),...(importSource?{importSource}:{}),...(cardio?{cardio}:{}),...(load?{load}:{}),...(warmupSets===undefined?{}:{warmupSets}),...(side===undefined?{}:{side:side as PlanItem['side']}),...(occurrenceId===undefined?{}:{occurrenceId}),...(defaults.customExercise?{customExercise:defaults.customExercise}:{}),sets, reps, unit: unit as Unit, weight, notes: notes.trim(), targetRpe, effortScale,workoutSection:workoutSection as WorkoutSection,...(targetRpes?{targetRpes}:{}),...(tempo===undefined?{}:{tempo}),...(repsMax===undefined?{}:{repsMax:repsMax as number|null}),...(weightUnspecified===undefined?{}:{weightUnspecified:weightUnspecified as boolean}) };
}

type RepetitionDose=Pick<PlanItem,'reps'|'repsMax'|'setReps'>;
const rangeLabel=(min:number,max?:number|null)=>max!=null&&max!==min?`${min}–${max}`:String(min);
function repetitionLabels(item:RepetitionDose){
 const ranges=item.setReps;
 if(!ranges?.length)return [rangeLabel(item.reps,item.repsMax)];
 const labels=ranges.map(({min,max})=>rangeLabel(min,max));
 return labels.every(label=>label===labels[0])?[labels[0]]:labels;
}
export const repetitionLabel=(item:RepetitionDose)=>repetitionLabels(item).join(' / ');
export function setDoseLabel(item:RepetitionDose & Pick<PlanItem,'sets'>,showSets=false){
 const labels=repetitionLabels(item);
 if(labels.length===1)return `${item.sets}${showSets?' סטים':''} × ${labels[0]}`;
 // Isolate the ordered list so RTL text cannot reverse the sets or range endpoints.
 return `${item.sets} סטים · \u2066${labels.join(' / ')}\u2069`;
}

export function completion(items: SessionExercise[]) {
  return items.reduce((sum, item) => sum + (item.cardio?0:item.results.filter(set => set.done).length), 0);
}

/** Patch exactly one saved set, never accept arbitrary snapshots from the browser. */
export function updateSet(items: SessionExercise[], value: Record<string, unknown>): SessionExercise[] {
  const selected=resolveSessionExercise(items,value);
  if(selected.cardio)throw new TrainingError('יש להשתמש בנגן האירובי.');
  const index = items.indexOf(selected);
  if (index < 0 || !Number.isInteger(value.setIndex) || Number(value.setIndex) < 0 || Number(value.setIndex) >= items[index].results.length) throw new TrainingError('הסט לא נמצא באימון.');
  if (typeof value.done !== 'boolean') throw new TrainingError('יש לציין אם הסט בוצע.');
  const amount = value.amount; const weight = value.weight;
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 1 || amount > unitMax[items[index].unit]) throw new TrainingError('כמות הביצוע אינה תקינה.');
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0 || weight > 1000) throw new TrainingError('משקל הביצוע אינו תקין.');
  const actualRpe = value.actualRpe === undefined ? (items[index].results[Number(value.setIndex)].actualRpe ?? null) : parseRpe(value.actualRpe);
  const painDuring=value.painDuring===undefined?items[index].results[Number(value.setIndex)].painDuring:value.painDuring;
  if(painDuring!==undefined&&painDuring!==null&&!isScore(painDuring))throw new TrainingError('כאב במהלך הסט צריך להיות בין 0 ל־10.');
  return items.map((item, i) => i !== index ? item : { ...item, results: item.results.map((set, j) => j !== value.setIndex ? set : { done: value.done as boolean, amount, weight, actualRpe,weightSource:set.weightSource==='manual'||value.weightSource==='manual'||weight!==set.weight&&value.weightSource!=='automatic'?'manual':value.weightSource==='automatic'?'automatic':set.weightSource,...(painDuring===undefined?{}:{painDuring:painDuring as number|null}) }) });
}

// A correction can change the three-set decline check for an already
// suggested increase. Only the first open row can inherit a hold.
export function trendSourceForCorrection(item:SessionExercise,edited:number):number|undefined{
 const open=item.results.findIndex(r=>!r.done),source=open-1;
 if(source<2||edited<source-2||edited>=source||!item.results[edited]?.done)return;
 const next=item.results[open],last=item.results[source];
 if(next.weightSource!=='automatic'||next.actualRpe!=null||next.weight==null||last.weight==null||
    next.weight<=last.weight||item.results.slice(open+1).some(r=>r.done))return;
 return source;
}

const workoutCalendars = new Map<'he' | 'en', Intl.DateTimeFormat>();

export function formatDate(value: string, language: 'he' | 'en' = 'he'): string {
  const date = new Date(workoutTimestamp(value));
  if (Number.isNaN(date.getTime())) return language === 'en' ? 'Date unavailable' : 'תאריך לא זמין';

  let calendar = workoutCalendars.get(language);
  if (!calendar) {
    calendar = new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'he-IL', {
      timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'short', year: 'numeric',
    });
    workoutCalendars.set(language, calendar);
  }
  return calendar.format(date);
}

export function workoutMinutesLabel(minutes: number, language: 'he' | 'en'): string {
  if (language === 'en') return `${minutes} min`;
  if (minutes === 1) return 'דקה אחת';
  if (minutes === 2) return 'שתי דקות';
  return `${minutes} דקות`;
}

export function durationLabel(start: string, end: string, language: 'he' | 'en' = 'he'): string {
  const minutes = Math.round((Date.parse(workoutTimestamp(end)) - Date.parse(workoutTimestamp(start))) / 60000);
  if (!Number.isFinite(minutes) || minutes < 0) return language === 'en' ? 'Duration unavailable' : 'משך לא זמין';
  if (minutes === 0) return language === 'en' ? 'Less than a minute' : 'פחות מדקה';
  if (minutes < 60) return workoutMinutesLabel(minutes, language);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const label = language === 'en' ? `${hours} h` : hours === 1 ? 'שעה' : hours === 2 ? 'שעתיים' : `${hours} שעות`;
  if (!rest) return label;
  const join = language === 'en' ? ' ' : rest <= 2 ? ' ו' : ' ו־';
  return label + join + workoutMinutesLabel(rest, language);
}

export function parseRpe(value: unknown): number|null {
  if(value === null || value === '') return null;
  if(typeof value !== 'number' || !Number.isFinite(value) || value < 1 || value > 10 || !Number.isInteger(value*2)) throw new TrainingError('RPE צריך להיות בין 1 ל־10, בקפיצות של חצי נקודה.');
  return value;
}
/** Epley estimate for loaded sets of 1–10 reps only; not a measured maximum. */
export function estimated1RM(weight:number|null,reps:number|null):number|null {
  if(weight===null||reps===null||!Number.isFinite(weight)||weight<=0||!Number.isInteger(reps)||reps<1||reps>10)return null;
  return Math.round((reps===1?weight:weight*(1+reps/30))*10)/10;
}
/** Both progress and the opening guide call this after validating the working sets.
 * For low reps compare the same actual count and target. A planned
 * effort ramp is not evidence that performance fell. */
export function holdLoadIncrease(item:SessionExercise){
  const start=item.results.length-3;
  if(start<0)return false;
  const sets=item.results.slice(start);
  const reps=repRangeForSet(item,start+2).max;
  if(highReps(reps))return highRepDecline(sets,reps);
  const amount=sets[0].amount,target=targetRpeForSet(item,start);
  return amount!==null&&Number.isInteger(amount)&&amount>=1&&amount<=10&&
    sets.every((_,n)=>targetRpeForSet(item,start+n)===target)&&declineAtSameReps(sets,amount);
}
export function nextLoad(item:SessionExercise,session:TrainingSession):{weight:number|null;text:string} {
  if(item.cardio)return {weight:null,text:'אירובי אינו כולל הצעות משקל.'};
  if(!hasExternalResistance(item))return {weight:null,text:'יש להזין עומס כולל במפורש לפני חישוב עומס.'};
  if(workoutSection(item)!=='main')return {weight:null,text:'הצעת משקל זמינה לתרגילי האימון בלבד, לא לחימום או למתיחות.'};
  const sets=item.results.filter(s=>s.done);
  if(session.before===null)return {weight:null,text:'לא דווח כאב לפני האימון; אין מספיק מידע להצעת עומס.'};
  if(session.before>0||(session.after??0)>0||(duringPain(session.items??[item])??0)>0||(session.followup?.pain??0)>0)return {weight:null,text:'דווח כאב. יש להתייעץ עם הצוות לפני שינוי עומס.'};
  // A retrospective entry may omit the final score. Match the opening
  // load check without treating the unfinished session as missing data.
  if(session.status==='completed'&&session.after==null)return {weight:null,text:'חסר דיווח על רמת הכאב אחרי האימון. אין הצעת משקל.'};
  if(item.unit!=='reps'||item.results.length!==item.sets||!sets.length||sets.length!==item.sets||
     sets.some((s,i)=>!supportedEffort(targetRpeForSet(item,i))||!supportedEffort(s.actualRpe)||!validWeight(s.weight)||s.amount===null))return {weight:null,text:'הצעה תוצג לאחר השלמת כל הסטים עם משקל ויעד מאמץ ודיווח מאמץ בפועל.'};
  const weight=sets[0].weight;
  if(weight===null||sets.some(s=>s.amount===null))return {weight:null,text:"חסרים נתוני ביצוע לחישוב."};
  if(!sets.every(s=>s.weight!==null&&samePerformedLoad(s.weight,weight)))return {weight:null,text:'נרשמו משקלים שונים. בחרו עומס להמשך יחד עם המאמן.'};
  // The exercise-level count may describe only the first imported set.
  const ranges=sets.map((_,i)=>repRangeForSet(item,i));
  // High repetitions use observed effort at an identical rep count, never extrapolated e1RM.
  if(ranges.some(r=>r.max>10)||sets.some(s=>s.amount!>10)){
   if(!highReps(item.reps)||(item.repsMax!=null&&item.repsMax!==item.reps)||item.setReps?.some(r=>r.min!==item.reps||r.max!==item.reps)||!sets.every((s,i)=>comparableHighRep(s,item.reps)&&supportedEffort(targetRpeForSet(item,i))))return {weight:null,text:'בטווח 11–35 נדרשים סטים עם אותו מספר חזרות ויעדי מאמץ תקינים.'};
   const adjustments=sets.map((s,i)=>highRepRelative(item.reps,s.actualRpe!,targetRpeForSet(item,i)!)!);
   // Only unanimous easier sets justify an increase; a difficult set can veto it.
   const change=adjustments.some(n=>n<0)?Math.min(...adjustments):adjustments.every(n=>n>0)&&!holdLoadIncrease(item)?Math.min(...adjustments):0;
   const result=weight*(1+change);
   return {weight:result>0&&result<=1000?result:null,text:change>0?'הצעה שמרנית לפי מאמץ מדווח: עלייה של עד 2.5%.':change<0?'הצעה שמרנית לפי מאמץ מדווח: הפחתה של עד 2.5%.':'הצעה שמרנית לפי מאמץ מדווח: אותו עומס.'};
  }
  const reduce=sets.some((s,i)=>s.amount!<ranges[i].min||s.actualRpe!>targetRpeForSet(item,i)!+0.5);
  const increase=sets.every((s,i)=>s.amount!>=ranges[i].max&&s.actualRpe!<targetRpeForSet(item,i)!-0.5)&&!holdLoadIncrease(item);
  // Round toward the recorded load. A nearest quarter can double a light
  // decimal load. Keep the exact entry if no step fits within 2.5%.
  const change=weight/40;
  const rounded=reduce?Math.ceil((weight-change)*4)/4:increase?Math.floor((weight+change)*4)/4:weight;
  const result=validWeight(rounded)&&(reduce?rounded<weight:increase&&rounded>weight)?rounded:weight;
  return {weight:result,text:result>weight?'הצעה לדיון עם המאמן: עלייה של עד 2.5%':result<weight?'הצעה לדיון עם המאמן: הפחתה של עד 2.5%':'הצעה לדיון עם המאמן: אותו עומס'};
}

export function repRangeForSet(item:Pick<PlanItem,'setReps'|'reps'|'repsMax'>,index:number){
  return item.setReps?.[index]??{min:item.reps,max:item.repsMax??item.reps};
}
export function targetRpeForSet(item:Pick<PlanItem,'targetRpe'|'targetRpes'>,index:number):number|null{return item.targetRpes&&index<item.targetRpes.length?item.targetRpes[index]:item.targetRpe??null;}

// Retrospective entries expand a shared target to one value per set.
// Compare prescribed effort in canonical RPE, keeping zero rest distinct
// from an unspecified interval. A partial target list cannot establish a match.
export function sameEffortAndRest(a:PlanItem,b:PlanItem):boolean{
 if(!Number.isInteger(a.sets)||a.sets<1||a.sets>20||a.sets!==b.sets||(a.restSeconds??null)!==(b.restSeconds??null))return false;
 if((a.targetRpes&&a.targetRpes.length!==a.sets)||(b.targetRpes&&b.targetRpes.length!==b.sets))return false;
 for(let n=0;n<a.sets;n++)if(targetRpeForSet(a,n)!==targetRpeForSet(b,n))return false;
 return true;
}
type EffortDose=Pick<PlanItem,'sets'|'targetRpe'|'targetRpes'|'effortScale'>;
/** A card has its own target heading. Inline summaries need an explicit target label. */
export function setEffortLabel(item:EffortDose,format:'inline'|'card-he'|'value'='inline'):string|null{
 const targets=Array.from({length:item.sets},(_,index)=>targetRpeForSet(item,index));
 const first=targets[0];
 const scale=effortName(item.effortScale);
 if(targets.every(value=>value===first)){
  if(first==null)return null;
  return format==='value'?`${scale} ${effortValue(first,item.effortScale)}`:effortTarget({targetRpe:first,effortScale:item.effortScale});
 }
 const list=targets.map(value=>effortValue(value,item.effortScale)??'—').join(' / ');
 return format==='inline'?`${scale} יעד \u2066${list}\u2069`:`${scale} ${list}`;
}
export function effortSuffix(item:EffortDose){
 const label=setEffortLabel(item);
 return label?` · ${label}`:'';
}

export function resizedSetTargets(item:PlanItem,sets:number):(number|null)[]|undefined{return item.targetRpes?Array.from({length:Math.max(0,Math.min(20,sets))},(_,i)=>targetRpeForSet(item,i)):undefined;}

/** Stable occurrence identity; old stored plans/sessions keep their original exercise links. */
export const exerciseOccurrenceKey=(item:PlanItem)=>item.occurrenceId??`${item.dayId??'1'}:${item.exerciseId}`;
// Normalized weights are in kg. Only compare the same execution and catalog snapshot.
// Keep this key internal, since a custom definition can include private details.
export function exerciseVariantKey(item:PlanItem){
 return JSON.stringify([item.exerciseId,item.unit,item.side??'both',item.load?.basis??'total',workoutSection(item),item.customExercise??null]);
}
export function sameWorkoutSlot(a:PlanItem,b:PlanItem){
 return (a.dayId??'1')===(b.dayId??'1')&&exerciseOccurrenceKey(a)===exerciseOccurrenceKey(b)&&exerciseVariantKey(a)===exerciseVariantKey(b);
}
export function withOccurrenceIds<T extends PlanItem>(items:T[]):T[]{
 const used=new Set(items.flatMap(i=>i.occurrenceId?[i.occurrenceId]:[]));
 return items.map(item=>{if(item.occurrenceId)return item;const base=`${item.dayId??'1'}:${item.exerciseId}`;let id=base,n=1;while(used.has(id))id=`${base}:${++n}`;used.add(id);return {...item,occurrenceId:id};});
}
/** Legacy exercise-only requests remain valid only when they address exactly one occurrence. */
export function resolveSessionExercise<T extends PlanItem>(items:T[],value:Record<string,unknown>):T{
 const found=items.filter(item=>value.occurrenceId!==undefined?exerciseOccurrenceKey(item)===value.occurrenceId&&item.exerciseId===value.exerciseId:item.exerciseId===value.exerciseId);
 if(found.length!==1)throw new TrainingError('יש לבחור הופעת תרגיל אחת מהאימון.');
 return found[0];
}

/** Warmup results use a separate array and the same strict occurrence/set validation. */
export function updateWarmupSet(items:SessionExercise[],value:Record<string,unknown>):SessionExercise[]{
 const selected=resolveSessionExercise(items,value);
 if(!selected.warmupSets||selected.warmupResults?.length!==selected.warmupSets.length)throw new TrainingError('סט החימום לא נמצא באימון.');
 const updated=updateSet([{...selected,results:selected.warmupResults}],value)[0];
 return items.map(item=>item!==selected?item:{...item,warmupResults:updated.results});
}

/** Strength statistics count work results only; workout task completion remains section-inclusive. */
export const workCompletion=(items:SessionExercise[])=>completion(items.filter(item=>workoutSection(item)==='main'));
