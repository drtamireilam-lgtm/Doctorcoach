import {canonicalEffort,isRecordedRpe} from './effort.ts';
import {normalizeSetDecimal} from './set-decimal.ts';
import type {PlanItem} from './training.ts';

export function programDecimalPatch(item:PlanItem,field:'weight'|'target',raw:string){
  const text=normalizeSetDecimal(raw);
  if(text===null)return null;
  if(field==='weight'){
    const weight=Number(text);
    return weight<=1000?{weight,weightUnspecified:text===''}:null;
  }
  const targetRpe=canonicalEffort(text,item.effortScale);
  if(text!==''&&!isRecordedRpe(targetRpe))return null;
  // A uniform target replaces per-set targets, never the prescribed load.
  return {targetRpe,targetRpes:Array.from({length:item.sets},()=>targetRpe)};
}
