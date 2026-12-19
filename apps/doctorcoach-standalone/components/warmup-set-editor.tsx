'use client';
import {WarmupPlanAmount} from './warmup-amount-input';
import {WarmupPlanWeight} from './warmup-weight-input';
import {Localize,useLanguage} from './language-provider';
import {unitLabels,type PlanItem,type WarmupSetPrescription} from '../lib/training';
export function WarmupSetEditor({item,onChange,disabled}:{item:PlanItem;onChange:(sets:WarmupSetPrescription[])=>void;disabled?:boolean}){
 const english=useLanguage().language==='en';
 const sets=item.warmupSets??[];
 const update=(index:number,key:'amount'|'weight',value:number)=>onChange(sets.map((set,i)=>i===index?{...set,[key]:value}:set));
 return <Localize><fieldset className="care-form" disabled={disabled}><legend>סטים לחימום</legend>{sets.map((set,index)=><div className="care-grid" key={index}><label className="care-field"><span>חימום {index+1} · {unitLabels[item.unit]}</span><WarmupPlanAmount key={item.unit} unit={item.unit} amount={set.amount} onChange={n=>update(index,'amount',n)}/></label><WarmupPlanWeight kg={set.weight} onChange={kg=>update(index,'weight',kg)}/><button type="button" className="secondary" onClick={()=>onChange(sets.filter((_,i)=>i!==index))} aria-label={(english?'Remove warm-up set ':'הסרת סט חימום ')+(index+1)}>הסרה</button></div>)}<button type="button" className="secondary" disabled={sets.length>=20} onClick={()=>onChange([...sets,{amount:item.reps,weight:0}])}>הוספת סט חימום</button></fieldset></Localize>;
}
