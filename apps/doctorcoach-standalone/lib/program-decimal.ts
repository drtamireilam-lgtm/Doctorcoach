import {hasAmbiguousLoadComma} from './load-units.ts';
import {canonicalEffort,isRecordedRpe} from './effort.ts';
import {normalizeSetDecimal} from './set-decimal.ts';
import {resizedSetTargets,targetRpeForSet,type PlanItem} from './training.ts';

export function programDecimalPatch(item:PlanItem,field:'sets'|'weight'|'target'|number,raw:string){
  if(field==='sets'){
    const sets=Number(raw);
    if(!/^\d+$/.test(raw.trim())||sets<1||sets>20)return null;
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
