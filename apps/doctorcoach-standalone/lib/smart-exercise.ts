import type {Exercise} from './content.ts';
import type {PlanItem,SessionExercise} from './training.ts';
import {TrainingError,defaultPrescription} from './training.ts';
import {customId,customPrescription,type CustomExercise} from './custom-exercise-types.ts';
import {exerciseFamily} from './exercise-families.ts';
import {exerciseAnatomyLinks} from './anatomy-exercises.ts';
import {pickerEquipment} from './coach-exercise-picker.ts';
import {searchExerciseNames} from './exercise-search.ts';
import {programExerciseUnit} from './program-substitution.ts';
import {workoutSection} from './workout-sections.ts';
export type SwapReason='equipment-busy'|'equipment-unavailable'|'preference'|'other';
export const swapReasons=['equipment-busy','equipment-unavailable','preference','other'] as const;
export type SwapCandidate={exercise:Exercise;sameFamily:boolean;primaryOverlap:string[];sameGroup:boolean;equipment:string[];approved:boolean;score:number};
export type SwapFilter={query?:string;equipment?:string;match?:'similar'|'family'|'muscles'|'group'|'all'};
export const swapSectionCompatible=(item:PlanItem,e:Exercise)=>workoutSection(item)==='stretch'?e.kind==='מתיחה':e.kind!=='מתיחה';
const primary=(id:string)=>new Set(exerciseAnatomyLinks(id).filter(l=>l.role==='primary').map(l=>l.slug));
/** Catalog similarity, never a recommendation of equivalent load or medical safety. */
export function swapCandidates(item:PlanItem,catalog:readonly Exercise[],approvedOnly:boolean,filter:SwapFilter={}):SwapCandidate[]{
 if(item.cardio)return [];
 const source=catalog.find(e=>e.id===item.exerciseId)??item.customExercise,sourceFamily=source?exerciseFamily(source):'',sourceMuscles=primary(item.exerciseId),group=source?.group||source?.area;
 const allowed=new Set(item.approvedSubstitutions??[]);
 // Stretch is a distinct section; never rank a resistance movement as a stretch.
 const base=[...new Map(catalog.map(e=>[e.id,e])).values()].filter(e=>e.id!==item.exerciseId&&!e.id.startsWith('cardio:')&&programExerciseUnit(e)===item.unit&&(!approvedOnly||allowed.has(e.id))&&swapSectionCompatible(item,e));
 const searched=searchExerciseNames(base,filter.query??'');
 return searched.map(exercise=>{
  const sameFamily=!!sourceFamily&&exerciseFamily(exercise)===sourceFamily,primaryOverlap=[...primary(exercise.id)].filter(p=>sourceMuscles.has(p)).sort(),sameGroup=!!group&&(exercise.group||exercise.area)===group,equipment=pickerEquipment(exercise),approved=allowed.has(exercise.id);
  return {exercise,sameFamily,primaryOverlap,sameGroup,equipment,approved,score:(sameFamily?100:0)+primaryOverlap.length*12+(sameGroup?5:0)};
 }).filter(c=>(!filter.equipment||filter.equipment==='all'||c.equipment.includes(filter.equipment))&&(!filter.match||filter.match==='all'||filter.match==='family'&&c.sameFamily||filter.match==='muscles'&&c.primaryOverlap.length>0||filter.match==='group'&&c.sameGroup||filter.match==='similar'&&(c.sameFamily||c.primaryOverlap.length>0||c.sameGroup))).sort((a,b)=>b.score-a.score||a.exercise.en.localeCompare(b.exercise.en));
}
export function swapBlockedByResults(item:SessionExercise){return item.cardio?'cardio':item.results.some(r=>r.done)||item.warmupResults?.some(r=>r.done)?'recorded':item.results.some(r=>(r.painDuring??0)>0)||item.warmupResults?.some(r=>(r.painDuring??0)>0)?'pain':null;}
export function swapReason(value:unknown):SwapReason|undefined{if(value===undefined)return undefined;if(!swapReasons.includes(value as SwapReason))throw new TrainingError('בחרו סיבת החלפה תקינה.');return value as SwapReason;}
/** Session-only replacement; immutable prescribed snapshot and occurrence remain.
 * Never reuse starting weights, previous warmups, technique-specific instructions
 * or import provenance. Legacy self unit changes use the new exercise defaults. */
export function replaceSessionExercise(current:SessionExercise,replacement:Exercise,coached:boolean,reason?:SwapReason):SessionExercise{
 if(current.exerciseId===replacement.id)throw new TrainingError('בחרו תרגיל שונה.');
 if(swapBlockedByResults(current))throw new TrainingError('לא ניתן להחליף תרגיל לאחר תיעוד ביצוע או כאב.');
 const original=current.prescription;
 const {results:_results,warmupResults:_warmups,name:_name,cardioResult:_cardio,prescription:_prescription,prescribedPosition:_position,swappedFrom:_swapped,swappedFromExerciseId:_fromId,swapReason:_reason,...legacyPlan}=current;
 const baseline=original??(!current.swappedFrom?structuredClone(legacyPlan):undefined);
 const originalReplacement=original?.exerciseId===replacement.id&&original.customExercise?original:undefined;
 const defaults=originalReplacement??(customId(replacement.id)?customPrescription(replacement as CustomExercise):defaultPrescription(replacement.id));
 const unit=defaults.unit,same=unit===current.unit;
 if(coached&&(!current.approvedSubstitutions?.includes(replacement.id)||!same))throw new TrainingError('אפשר לבחור רק חלופה שהמאמן אישר באותה יחידת מידה.',403);
 if(replacement.id.startsWith('cardio:')||defaults.cardio||!swapSectionCompatible(current,replacement))throw new TrainingError('יש לבחור חלופה מתאימה לחלק האימון.');
 const approvedSubstitutions=coached?[...current.approvedSubstitutions!.filter(id=>id!==replacement.id),current.exerciseId]:undefined;
 const sets=same?current.sets:defaults.sets,reps=same?current.reps:defaults.reps;
 const from=current.swappedFrom??current.name;
 return {...current,prescription:baseline,customExercise:defaults.customExercise,exerciseId:replacement.id,name:replacement.name,unit,sets,reps,
  repsMax:same?current.repsMax:defaults.repsMax??null,setReps:same?current.setReps:defaults.setReps,targetRpe:same?current.targetRpe:defaults.targetRpe??null,targetRpes:same?current.targetRpes:defaults.targetRpes,
  effortScale:same?current.effortScale:defaults.effortScale,side:same?current.side:defaults.side,tempo:null,load:undefined,weight:0,weightUnspecified:true,restSeconds:same?current.restSeconds:defaults.restSeconds,
  warmupSets:[],warmupResults:[],approvedSubstitutions,importSource:undefined,swappedFrom:from,swappedFromExerciseId:current.swappedFromExerciseId??current.exerciseId,swapReason:reason,
  notes:'',results:Array.from({length:sets},(_,index)=>({done:false,amount:same?(current.setReps?.[index]?.min??reps):(defaults.setReps?.[index]?.min??reps),weight:null,actualRpe:null}))};
}
