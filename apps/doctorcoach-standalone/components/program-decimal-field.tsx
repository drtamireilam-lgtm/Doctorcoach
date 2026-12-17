'use client';
import {useLayoutEffect,useRef,useState,type Dispatch,type SetStateAction} from 'react';
import {effortName,effortValue} from '../lib/effort';
import {programDecimalPatch} from '../lib/program-decimal';
import {removeProgramDraft,setProgramDraftDirty} from '../lib/program-draft-navigation';
import type {PlanItem} from '../lib/training';
import {useLanguage} from './language-provider';

type Props={
  item:PlanItem;
  field:'weight'|'target';
  required?:boolean;
  setPending:Dispatch<SetStateAction<Set<object>>>;
  onChange:(patch:Partial<PlanItem>)=>void;
};

// Like quick dose fields, apply on blur or Enter. In particular a pause
// between "82" and ",5" must not put a partial prescription in autosave.
export function ProgramDecimalField({item,field,required,setPending,onChange}:Props){
  const english=useLanguage().language==='en';
  const token=useRef({});
  const [raw,setRaw]=useState<string|null>(null);
  const [invalid,setInvalid]=useState(false);
  const dirty=raw!==null;
  useLayoutEffect(()=>{
    if(!dirty)return;
    const id=token.current;
    setProgramDraftDirty(id,true);
    setPending(old=>new Set(old).add(id));
    return ()=>{
      removeProgramDraft(id);
      setPending(old=>{const next=new Set(old);next.delete(id);return next;});
    };
  },[dirty,setPending]);

  const weight=field==='weight';
  const current=weight?(item.weightUnspecified?'':item.weight):effortValue(item.targetRpe,item.effortScale);
  const range=item.effortScale==='rir'?'0–9':'1–10';
  function commit(){
    if(raw===null)return;
    const patch=programDecimalPatch(item,field,raw);
    if(!patch){setInvalid(true);return;}
    onChange(patch);
    setRaw(null);
    setInvalid(false);
  }
  return <label className="care-field" data-no-translate>
    <span>{weight?(english?'Opening weight (kg)':'משקל פתיחה (ק״ג)'):effortName(item.effortScale)+(english?' target':' יעד')}</span>
    <input type="text" inputMode="decimal" dir="ltr" autoComplete="off" data-program-decimal={field}
      placeholder={weight?(english?'Weight unspecified':'לא הוגדר משקל'):range}
      value={raw??current??''} required={required} aria-invalid={invalid}
      onChange={event=>{setRaw(event.target.value);setInvalid(false);}}
      onBlur={commit} onKeyDown={event=>{
        if(event.nativeEvent.isComposing)return;
        if(event.key==='Enter'){event.preventDefault();commit();}
        if(event.key==='Escape'){event.preventDefault();setRaw(null);setInvalid(false);}
      }}/>
    {invalid&&<small role="alert">{weight
      ?(english?'Enter 0–1000 kg or leave blank.':'הזינו 0 עד 1000 ק״ג או השאירו ריק.')
      :(english?'Enter a target in half steps within ':'הזינו יעד בקפיצות של חצי בטווח ')+range}</small>}
  </label>;
}
