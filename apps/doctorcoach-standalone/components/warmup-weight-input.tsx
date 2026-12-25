'use client';
import {hasAmbiguousLoadComma,loadCommaHint} from '../lib/load-units';
import {useState} from 'react';
import {warmupWeight} from '../lib/warmup-weight';
import {useLanguage} from './language-provider';

export function WarmupWeightInput({value,onChange}:{value:string;onChange:(raw:string)=>void}){
  const english=useLanguage().language==='en';
  const [blurred,setBlurred]=useState(false);
  const invalid=warmupWeight(value)===null;
  const showError=invalid&&(blurred||!/^\d*[.,]?$/.test(value));
  const hint=hasAmbiguousLoadComma(value,'kg')?loadCommaHint(english)
    :english?'Enter 0–1000 kg, e.g. 32.5 or 32,5.':'יש להזין משקל בין 0 ל־1000 ק״ג, למשל 32.5 או 32,5.';
  return <label className="care-field" data-no-translate>
    <span>{english?'Weight (kg)':'משקל בק״ג'}</span>
    <input type="text" inputMode="decimal" dir="ltr" autoComplete="off" required
      ref={node=>{node?.setCustomValidity(invalid?hint:'');}}
      value={value} aria-invalid={showError} onBlur={()=>setBlurred(true)}
      onChange={event=>{setBlurred(false);onChange(event.target.value);}}/>
    {showError&&<small role="alert">{hint}</small>}
  </label>;
}

// Keep partial keystrokes local. The plan editor already uses NaN for an
// unfinished numeric field, which prevents a valid prescription being saved.
export function WarmupPlanWeight({kg,onChange}:{kg:number;onChange:(kg:number)=>void}){
  const [entry,setEntry]=useState<{raw:string;kg:number}|null>(null);
  const current=entry&&Object.is(entry.kg,kg)?entry:null;
  if(entry&&!current)setEntry(null);
  return <WarmupWeightInput value={current?.raw??(Number.isFinite(kg)?String(kg):'')}
    onChange={raw=>{
      const next=warmupWeight(raw)??NaN;
      setEntry({raw,kg:next});
      onChange(next);
    }}/>;
}
