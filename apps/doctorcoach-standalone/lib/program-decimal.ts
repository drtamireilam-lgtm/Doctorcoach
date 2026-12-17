import {canonicalEffort,isRecordedRpe} from './effort.ts';
import {normalizeSetDecimal} from './set-decimal.ts';
import {targetRpeForSet,type PlanItem} from './training.ts';

export function programDecimalPatch(item:PlanItem,field:'weight'|'target'|number,raw:string){
  const text=normalizeSetDecimal(raw);
  if(text===null)return null;
  if(field==='weight'){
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
