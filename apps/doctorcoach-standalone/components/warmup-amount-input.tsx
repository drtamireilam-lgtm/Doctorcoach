'use client';
import {useId,useState} from 'react';
import {parseSetAmount} from '../lib/set-decimal';
import {unitMax,type Unit} from '../lib/training';
import {useLanguage} from './language-provider';

type Props={unit:Unit;value:string;onChange:(raw:string)=>void};

export function WarmupAmountInput({unit,value,onChange}:Props){
  const english=useLanguage().language==='en';
  const id=useId();
  const [blurred,setBlurred]=useState(false);
  const max=unitMax[unit];
  const invalid=parseSetAmount(value,max)===null;
  const showError=invalid&&(blurred||value!=='');
  const hint=english?`Enter a whole number from 1 to ${max}.`:`יש להזין מספר שלם בין 1 ל־${max}.`;
  return <>
    <input type="text" inputMode="numeric" dir="ltr" autoComplete="off" required
      ref={node=>{node?.setCustomValidity(invalid?hint:'');}}
      value={value} aria-invalid={showError} aria-describedby={showError?id:undefined}
      onBlur={()=>setBlurred(true)}
      onChange={event=>{setBlurred(false);onChange(event.target.value);}}/>
    {showError&&<small data-no-translate id={id} role="alert">{hint}</small>}
  </>;
}

// Keep invalid text visible while the numeric plan carries an unsavable value.
export function WarmupPlanAmount({unit,amount,onChange}:{unit:Unit;amount:number;onChange:(n:number)=>void}){
  const [entry,setEntry]=useState<{raw:string;amount:number}|null>(null);
  const current=entry&&Object.is(entry.amount,amount)?entry:null;
  if(entry&&!current)setEntry(null);
  return <WarmupAmountInput unit={unit} value={current?.raw??(Number.isFinite(amount)?String(amount):'')}
    onChange={raw=>{
      const next=parseSetAmount(raw,unitMax[unit])??NaN;
      setEntry({raw,amount:next});
      onChange(next);
    }}/>;
}
