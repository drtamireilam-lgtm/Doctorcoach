export type LoadUnit='kg'|'lb';
export type LoadMetadata={sourceValue:number;sourceUnit:LoadUnit;basis:'total'|'per-side'};
const poundsToKg=0.45359237;
export const toKg=(value:number,unit:LoadUnit)=>unit==='lb'?value*poundsToKg:value;
// Check the original weight field before replacing the decimal comma.
// 1,250 lb can mean two valid loads. 96,375 kg can only be a decimal.
export function hasAmbiguousLoadComma(field:string,unit:LoadUnit){
 const group=/(?<![\d.])([1-9]\d{0,2}),(\d{3})(?!\d)/.exec(field);
 return !!group&&toKg(Number(group[1]+group[2]),unit)<=1000;
}
export const loadCommaHint=(english:boolean)=>english
 ?'The comma in the weight is ambiguous. Enter thousands without a comma (1000) or use a decimal point (1.25).'
 :'הפסיק במשקל אינו ברור. כתבו אלפים בלי פסיק (1000) או השתמשו בנקודה עשרונית (1.25).';
export const fromKg=(value:number,unit:LoadUnit)=>unit==='lb'?value/poundsToKg:value;
export const displayLoad=(weight:number,unit:LoadUnit)=>fromKg(weight,unit);
export const hasTotalLoad=(item:{load?:LoadMetadata})=>item.load?.basis!=='per-side';
/** Assistance-machine values are ambiguous and cannot represent external resistance in derived metrics. */
export const hasExternalResistance=(item:{exerciseId?:string;load?:LoadMetadata})=>hasTotalLoad(item)&&item.exerciseId!=='assisted-pull-up';
export function parseLoadMetadata(raw:unknown,weight:number):LoadMetadata|undefined{
 if(raw==null)return undefined;
 if(typeof raw!=='object'||Array.isArray(raw))throw new Error('Invalid load metadata.');
 const {sourceValue,sourceUnit,basis}=raw as Record<string,unknown>;
 if(typeof sourceValue!=='number'||!Number.isFinite(sourceValue)||sourceValue<0||(sourceUnit!=='kg'&&sourceUnit!=='lb')||(basis!=='total'&&basis!=='per-side'))throw new Error('Invalid load metadata.');
 const canonical=toKg(sourceValue,sourceUnit);
 if(canonical>1000||!Number.isFinite(weight)||Math.abs(canonical-weight)>1e-6)throw new Error('Load metadata does not match the recorded weight.');
 return {sourceValue,sourceUnit,basis};
}
