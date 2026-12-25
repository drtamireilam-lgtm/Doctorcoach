import {hasAmbiguousLoadComma} from './load-units.ts';
import {canonicalEffort,isRecordedRpe} from './effort.ts';
import {normalizeSetDecimal,parseSetAmount} from './set-decimal.ts';
import {resizedSetTargets,targetRpeForSet,unitMax,type PlanItem} from './training.ts';

export type ProgramField='sets'|'reps'|'repsMax'|'weight'|'target'|number;

export function programCountBounds(item:PlanItem,field:ProgramField){
  if(field==='sets')return {min:1,max:20};
  if(field==='reps')return {min:1,max:item.unit==='reps'?item.repsMax??unitMax.reps:unitMax[item.unit]};
  if(field==='repsMax')return {min:item.reps,max:unitMax.reps};
  return null;
}

export function programDecimalPatch(item:PlanItem,field:ProgramField,raw:string){
  const bounds=programCountBounds(item,field);
  if(bounds){
    if(field==='repsMax'&&item.unit!=='reps')return null;
    if(field==='repsMax'&&!raw.trim())return {repsMax:null};
    const count=parseSetAmount(raw,bounds.max);
    if(count===null||count<bounds.min)return null;
    if(field==='reps')return {reps:count};
    if(field==='repsMax')return {repsMax:count};
    const sets=count;
    // Resize once from the last committed prescription, preserving explicit blanks.
    return item.targetRpes?{sets,targetRpes:resizedSetTargets(item,sets)}:{sets};
  }
  const text=normalizeSetDecimal(raw);
  if(text===null)return null;
  if(field==='weight'){
    if(hasAmbiguousLoadComma(raw,'kg'))return null;
    const weight=Number(text);
    return weight<=1000?{weight,weightUnspecified:text===''}:null;
  }
  const targetRpe=canonicalEffort(text,item.effortScale);
  if(text!==''&&!isRecordedRpe(targetRpe))return null;
  if(typeof field==='number'){
    if(!Number.isInteger(field)||field<0||field>=item.sets)return null;
    return {targetRpes:Array.from({length:item.sets},(_,i)=>i===field?targetRpe:targetRpeForSet(item,i))};
  }
  // A uniform target replaces per-set targets, never the prescribed load.
  return {targetRpe,targetRpes:Array.from({length:item.sets},()=>targetRpe)};
}
