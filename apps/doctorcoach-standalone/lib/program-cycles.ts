import {inputRecord,parseAssignedItems,integerField,textField,validId} from './care.ts';
import {programItemsForWrite,type CustomExercise} from './custom-exercise-types.ts';
import {TrainingError,type PlanItem} from './training.ts';
import {planItemKey,assignedDays} from './workout-days.ts';
import {israelDay} from './workout-context.ts';
export const cycleLimits={cycles:20,blocks:12,weeks:52,blockWeeks:26,bytes:256000} as const;
export const cycleFocus=['general','volume','strength','technique','peak','deload','custom'] as const;
export type CycleFocus=typeof cycleFocus[number];
export type CycleBlock={id:string;title:string;weeks:number;focus:CycleFocus;notes:string;items:PlanItem[];programId:string|null;programTitle:string|null};
export type ProgramCycle={id:string;title:string;startDay:string;blocks:CycleBlock[];version:number;updatedAt:string|null};
export type CycleSummary=Pick<ProgramCycle,'id'|'title'|'startDay'|'version'|'updatedAt'>&{weeks:number;blockCount:number};
export function cycleDate(s:unknown){if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<'2000-01-01'||s>'2099-12-31'||!Number.isFinite(Date.parse(s+'T12:00:00Z'))||new Date(s+'T12:00:00Z').toISOString().slice(0,10)!==s)throw new TrainingError('בחרו תאריך התחלה תקין.');return s;}
export function cycleShift(day:string,days:number){return new Date(Date.parse(day+'T12:00:00Z')+days*86400000).toISOString().slice(0,10);}
export function cycleTimeline(cycle:Pick<ProgramCycle,'startDay'|'blocks'>,today=israelDay(new Date().toISOString())){
 let week=1;
 return cycle.blocks.map(block=>{const firstWeek=week,lastWeek=week+block.weeks-1,start=cycleShift(cycle.startDay,(firstWeek-1)*7),end=cycleShift(cycle.startDay,lastWeek*7-1);week=lastWeek+1;return {block,firstWeek,lastWeek,start,end,status:today<start?'upcoming':today>end?'past':'current',currentWeek:today>=start&&today<=end?firstWeek+Math.floor((Date.parse(today)-Date.parse(start))/86400000/7):null};});
}
export function cycleSummary(c:ProgramCycle):CycleSummary{return {id:c.id,title:c.title,startDay:c.startDay,version:c.version,updatedAt:c.updatedAt,weeks:c.blocks.reduce((n,b)=>n+b.weeks,0),blockCount:c.blocks.length};}
export function blankCycleBlock(id:string,title:string):CycleBlock{return {id,title,weeks:4,focus:'general',notes:'',items:[],programId:null,programTitle:null};}
export function copyCycleBlock(block:CycleBlock,id:string,title:string):CycleBlock{return {...structuredClone(block),id,title,programId:null,programTitle:null};}
export function parseCycle(input:unknown,customs:CustomExercise[]=[]):ProgramCycle{
 const p=inputRecord(input),id=validId(p.id),title=textField(p.title,'שם מחזור',100,3),startDay=cycleDate(p.startDay),version=integerField(p.version,'גרסת מחזור',0,1000000);
 if(!Array.isArray(p.blocks)||!p.blocks.length||p.blocks.length>cycleLimits.blocks)throw new TrainingError('יש לבחור 1–12 בלוקים.');
 const ids=new Set<string>();
 const blocks=p.blocks.map(raw=>{const b=inputRecord(raw),bid=validId(b.id);if(ids.has(bid))throw new TrainingError('מזהה בלוק כפול.');ids.add(bid);
  if(!cycleFocus.includes(b.focus as CycleFocus))throw new TrainingError('בחרו מיקוד בלוק תקין.');
  if(!Array.isArray(b.items)||b.items.length>30)throw new TrainingError('עד 30 תרגילים בכל בלוק.');
  // A linked published program is always resolved by the server; never trust an arbitrary linked snapshot.
  const programId=b.programId==null?null:textField(b.programId,'גרסת תוכנית',120,1);
  return {id:bid,title:textField(b.title,'שם בלוק',100,1),weeks:integerField(b.weeks,'שבועות',1,cycleLimits.blockWeeks),focus:b.focus as CycleFocus,notes:textField(b.notes??'','הערות בלוק',1000),items:programId?[]:b.items.length?programItemsForWrite(parseAssignedItems(b.items,customs)):[],programId,programTitle:null};
 });
 if(blocks.reduce((n,b)=>n+b.weeks,0)>cycleLimits.weeks)throw new TrainingError('מחזור יכול לכלול עד 52 שבועות.');
 return {id,title,startDay,blocks,version,updatedAt:null};
}
const dose=(i:PlanItem)=>JSON.stringify([i.exerciseId,i.side??null,i.dayId??'1',i.workoutSection??'main',i.sets,i.reps,i.repsMax??null,i.unit,i.weight,i.weightUnspecified??false,i.targetRpe??null,i.targetRpes??null,i.setReps??null,i.restSeconds??null,i.tempo??null,i.cardio??null,i.load??null,i.warmupSets??null,i.effortScale??null,i.approvedSubstitutions??null,i.notes??'',i.customExercise??null]);
/** Match stable occurrence keys first, never aggregate unrelated exercises. */
export function compareCycleItems(from:readonly PlanItem[],to:readonly PlanItem[]){
 const before=new Map(from.map(i=>[planItemKey(i),i])),after=new Map(to.map(i=>[planItemKey(i),i]));
 const added=to.filter(i=>!before.has(planItemKey(i))),removed=from.filter(i=>!after.has(planItemKey(i))),changed=to.flatMap(i=>{const old=before.get(planItemKey(i));return old&&dose(old)!==dose(i)?[{before:old,after:i}]:[];});
 return {added,removed,changed,unchanged:to.length-added.length-changed.length,fromDays:assignedDays([...from]).length,toDays:assignedDays([...to]).length};
}
