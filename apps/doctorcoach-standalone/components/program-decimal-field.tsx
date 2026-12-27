'use client';
import {hasAmbiguousLoadComma,loadCommaHint} from '../lib/load-units';
import {useLayoutEffect,useRef,useState,type Dispatch,type SetStateAction} from 'react';
import {effortName,effortValue} from '../lib/effort';
import {openingWeightLabel} from '../lib/program-dose-display';
import {programCountBounds,programDecimalPatch,type ProgramField} from '../lib/program-decimal';
import {removeProgramDraft,setProgramDraftDirty} from '../lib/program-draft-navigation';
import {targetRpeForSet,unitLabels,type PlanItem} from '../lib/training';
import {useLanguage} from './language-provider';

export type ProgramDecimalProps={
  item:PlanItem;
  field:ProgramField; // A number is the zero-based set index.
  required?:boolean;
  setPending:Dispatch<SetStateAction<Set<object>>>;
  onChange:(patch:Partial<PlanItem>)=>void;
};

// Like quick dose fields, apply on blur or Enter. In particular a pause
// between "82" and ",5" must not put a partial prescription in autosave.
export function ProgramDecimalField({item,field,required,setPending,onChange}:ProgramDecimalProps){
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

  const bounds=programCountBounds(item,field);
  const weight=field==='weight';
  const setNumber=typeof field==='number'?field+1:null;
  const effort=effortName(item.effortScale);
  const target=typeof field==='number'?targetRpeForSet(item,field):item.targetRpe;
  const displayed=effortValue(target,item.effortScale);
  const current=field==='sets'||field==='reps'||field==='repsMax'?item[field]:weight?(item.weightUnspecified?'':item.weight):displayed;
  const label=field==='sets'?(english?'Sets':'סטים')
    :field==='reps'?(english?{reps:'Reps',seconds:'Seconds',minutes:'Minutes'}[item.unit]+' per set':unitLabels[item.unit]+' לכל סט')
    :field==='repsMax'?(english?'Upper rep limit (optional)':'גבול עליון לחזרות (אופציונלי)')
    :weight?openingWeightLabel(item,english)
    :setNumber?(english?`${effort} target for set ${setNumber}`:`${effort} יעד לסט ${setNumber}`)
    :effort+(english?' target':' יעד');
  const range=item.effortScale==='rir'?'0–9':'1–10';
  function apply(text:string){
    const patch=programDecimalPatch(item,field,text);
    if(!patch){setInvalid(true);return;}
    onChange(patch);
    setRaw(null);
    setInvalid(false);
  }
  function commit(){if(raw!==null)apply(raw);}
  return <>
  <label className="care-field" data-no-translate>
    <span>{label}</span>
    <input type="text" inputMode={bounds?"numeric":"decimal"} dir="ltr" autoComplete="off" data-program-decimal={field}
      placeholder={bounds?`${bounds.min}–${bounds.max}`:weight?(english?'Weight unspecified':'לא הוגדר משקל'):range}
      value={raw??current??''} required={required} aria-invalid={invalid}
      onChange={event=>{setRaw(event.target.value);setInvalid(false);}}
      onBlur={commit} onKeyDown={event=>{
        if(event.nativeEvent.isComposing)return;
        if(event.key==='Enter'){event.preventDefault();commit();}
        if(event.key==='Escape'){event.preventDefault();setRaw(null);setInvalid(false);}
      }}/>
    {invalid&&<small role="alert">{weight&&hasAmbiguousLoadComma(raw??'','kg')
      ?loadCommaHint(english)
      :bounds
      ?(english?`Enter a whole number from ${bounds.min} to ${bounds.max}.`:`הזינו מספר שלם בין ${bounds.min} ל־${bounds.max}.`)
      :weight
      ?(english?'Enter 0–1000 kg or leave blank.':'הזינו 0 עד 1000 ק״ג או השאירו ריק.')
      :(english?'Enter a target in half steps within ':'הזינו יעד בקפיצות של חצי בטווח ')+range}</small>}
  </label>
  {setNumber!==null&&<label className="care-field" data-no-translate>
    <span>{english?'Set':'סט'} {setNumber} · {effort} {displayed??(english?'Not set':'לא הוגדר')}</span>
    <input type="range" min={item.effortScale==='rir'?0:1} max={item.effortScale==='rir'?9:10}
      step="0.5" value={displayed??(item.effortScale==='rir'?3:7)} onChange={e=>apply(e.target.value)}
      aria-label={english?`Effort target slider for set ${setNumber}`:`סקאלת יעד מאמץ לסט ${setNumber}`}/>
  </label>}
  </>;
}
