'use client';
import {useEffect,useRef,useState} from 'react';
import {parseSetAmount} from '../lib/set-decimal';
import {WarmupAmountInput} from './warmup-amount-input';
import {warmupWeight} from '../lib/warmup-weight';
import {WarmupWeightInput} from './warmup-weight-input';
import {Localize,useLanguage} from './language-provider';
import {workoutWarmupAnchor} from '../lib/workout-navigation';
import {exerciseOccurrenceKey,unitLabels,unitMax,type SessionExercise,type SetResult} from '../lib/training';
export type WarmupSetPatch={action:'warmupSet';exerciseId:string;occurrenceId?:string;setIndex:number;done:boolean;amount:number;weight:number};
type Props={sessionId?:string;item:SessionExercise;onSave:(payload:WarmupSetPatch)=>Promise<unknown>;disabled?:boolean;onDraftChange?:(key:string,dirty:boolean)=>void};
export function WarmupSets({item,sessionId,onSave,disabled,onDraftChange}:Props){
 if(!item.warmupResults?.length)return null;
 return <Localize><section aria-label="סטים לחימום" className="care-form"><h4>סטים לחימום</h4>{item.warmupResults.map((set,index)=><WarmupRow key={`${exerciseOccurrenceKey(item)}:warmup:${index}`} item={item} sessionId={sessionId} saved={set} index={index} onSave={onSave} disabled={disabled} onDraftChange={onDraftChange}/>)}</section></Localize>;
}
function WarmupRow({item,sessionId,saved,index,onSave,disabled,onDraftChange}:Props&{saved:SetResult;index:number}){
 const [amount,setAmount]=useState(String(saved.amount)),[weight,setWeight]=useState(String(saved.weight)),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const key=`${exerciseOccurrenceKey(item)}:warmup:${index}`;
 const notify=useRef(onDraftChange);
 useEffect(()=>{notify.current=onDraftChange;},[onDraftChange]);
 const dirty=amount!==String(saved.amount)||weight!==String(saved.weight);
 useEffect(()=>{notify.current?.(key,dirty);return()=>notify.current?.(key,false);},[key,dirty]);
 // Refreshes/conflicts retain a user's draft, while accepted values become clean.
 const previous=useRef(saved);
 useEffect(()=>{if(amount===String(previous.current.amount))setAmount(String(saved.amount));if(weight===String(previous.current.weight))setWeight(String(saved.weight));previous.current=saved;},[saved,amount,weight]);
 const english=useLanguage().language==='en';
 const kg=warmupWeight(weight);
 const count=parseSetAmount(amount,unitMax[item.unit]);
 async function save(done:boolean){
  if(count===null||kg===null||busy)return;
  setBusy(true);setError('');
  const failure=english?'Set not saved. Try again.':'הסט לא נשמר. נסו שוב.';
  try{
   const result=await onSave({action:'warmupSet',exerciseId:item.exerciseId,occurrenceId:item.occurrenceId,setIndex:index,done,amount:count,weight:kg});
   if(result===null||result===false){setError(failure);return;}
   // Match the server's numeric representation only after acknowledgement.
   setWeight(String(kg));
   setAmount(String(count));
  }catch{setError(failure);}finally{setBusy(false);}
 }
 return <Localize><fieldset id={sessionId?workoutWarmupAnchor(sessionId,item,index):undefined} tabIndex={sessionId?-1:undefined} className="care-grid" disabled={disabled||busy}><legend>חימום {index+1}{saved.done&&(english?' · Completed':' · בוצע')}</legend><label className="care-field"><span>{unitLabels[item.unit]}</span><WarmupAmountInput unit={item.unit} value={amount} onChange={setAmount}/></label><WarmupWeightInput value={weight} onChange={setWeight}/><button type="button" className="primary" disabled={count===null||kg===null} onClick={()=>void save(dirty?true:!saved.done)}>{busy?'שומר…':dirty?'שמירת ביצוע חימום':saved.done?'ביטול ביצוע חימום':'סימון חימום כבוצע'}</button>{error&&<p role="alert">{error}</p>}</fieldset></Localize>;
}
