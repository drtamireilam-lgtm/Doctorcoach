'use client';
import {Localize,useLanguage} from "../components/language-provider";
import {SetValueSlider} from './set-value-slider';
import {CareSelect} from './care-ui';
import {canonicalEffort,effortName,effortValue} from '../lib/effort';
import type {EffortScale} from '../lib/effort';
export function EffortScaleSelect({value,onChange,disabled=false}:{value?:EffortScale;onChange:(v:EffortScale)=>void;disabled?:boolean}){return <Localize>{<CareSelect label="שיטת דיווח מאמץ" value={value??'rpe'} onChange={v=>onChange(v as EffortScale)} disabled={disabled} options={[{value:'rpe',label:'RPE — מאמץ נתפס'},{value:'rir',label:'RIR — חזרות ברזרבה'}]}/>}</Localize>;}
function EffortError({min,max}:{min:number;max:number}){
 const english=useLanguage().language==='en';
 return <small role="alert">{english?'Enter a value in steps of 0.5':'יש להזין ערך בקפיצות של חצי נקודה'} <bdi dir="ltr">({min}–{max})</bdi></small>;
}
type EffortEntry={value:string;invalid:boolean;blocked:boolean;edit:(raw:string)=>void;blur:()=>void};
export function EffortInput({scale,value,onChange,target=false,required=false,disabled=false,ariaLabel,enterKeyHint,slider=false,entry}:{
 scale?:EffortScale;value:number|null|undefined;onChange:(v:number|null)=>void;target?:boolean;required?:boolean;
 disabled?:boolean;ariaLabel?:string;enterKeyHint?:'next'|'done';slider?:boolean;entry?:EffortEntry
}){
 const min=scale==='rir'?0:1,max=scale==='rir'?9:10;
 const displayed=entry?.blocked?null:effortValue(value,scale);
 const common={enterKeyHint,disabled,required,'aria-label':ariaLabel,placeholder:min+'–'+max};
 const field=<label className="care-field">
  <span>{effortName(scale)} {target?'יעד':'בפועל'}</span>
  {entry?<input {...common} type="text" inputMode="decimal" dir="ltr" autoComplete="off"
    value={entry.value} aria-invalid={entry.invalid} onChange={e=>entry.edit(e.target.value)} onBlur={entry.blur}/>
   :<input {...common} type="number" inputMode="decimal" min={min} max={max} step="0.5"
    value={displayed??''} onChange={e=>onChange(canonicalEffort(e.target.value,scale))}/>}
  {entry?.invalid&&<EffortError min={min} max={max}/>}
 </label>;
 return <Localize>{slider?<div className="effort-entry">{field}
  <SetValueSlider label={ariaLabel?ariaLabel+' · מחוון':effortName(scale)+' '+(target?'יעד':'בפועל')}
   labelEn={effortName(scale)+' '+(target?'target':'actual')+' slider'} value={displayed}
   min={min} max={max} step={.5} disabled={disabled} onChange={n=>onChange(canonicalEffort(String(n),scale))}/>
 </div>:field}</Localize>;
}
