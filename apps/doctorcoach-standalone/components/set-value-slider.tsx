'use client';
import {useId,type KeyboardEvent,type PointerEvent} from 'react';
import {useLanguage} from './language-provider';

/** A companion range, not a replacement for editable/nullable saved numbers.
 * Moving a thumb is an explicit edit; mounting or changing locale is not. */
export function SetValueSlider({label,labelEn,value,min,max,step=1,disabled=false,onChange}:{label:string;labelEn:string;value:number|null|undefined;min:number;max:number;step?:number;disabled?:boolean;onChange:(value:number)=>void}){
 const id=useId(),{language}=useLanguage(),en=language==='en';
 const inRange=typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;
 const shown=inRange?value!:Math.min(max,Math.max(min,typeof value==='number'&&Number.isFinite(value)?value:min));
 // The native thumb starts at min even when the report is empty. Selecting
 // that same value emits no change. Ignore focus and label-forwarded clicks.
 function selectMinimum(event:PointerEvent<HTMLInputElement>|KeyboardEvent<HTMLInputElement>){
  if(disabled||value!=null||event.currentTarget.valueAsNumber!==min)return;
  if('key' in event){
   if(event.key!=='Home'||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
  }else{
   if(!event.isPrimary||event.button!==0)return;
   // Only the left edge of the LTR track is an explicit minimum tap.
   const box=event.currentTarget.getBoundingClientRect();
   if(event.clientX<box.left||event.clientX>box.left+10||event.clientY<box.top||event.clientY>box.bottom)return;
  }
  onChange(min);
 }
 return <div className="dc-set-range" data-set-slider>
  <div className="dc-set-range-label"><label htmlFor={id}>{en?labelEn:label}</label><output htmlFor={id} dir="ltr">{value==null?'—':String(value)}</output></div>
  <input id={id} type="range" dir="ltr" min={min} max={max} step={step} disabled={disabled} value={shown} onPointerUp={selectMinimum} onKeyDown={selectMinimum} aria-valuetext={value==null?(en?'Not entered; move to set value':'טרם הוזן; הזיזו לבחירה'):inRange?String(value):(en?'Outside slider range; use numeric field':'מחוץ לטווח המחוון; השתמשו בשדה המספרי')} onChange={e=>{const n=Number(e.currentTarget.value);if(Number.isFinite(n)&&n>=min&&n<=max)onChange(n);}}/>
  <div className="dc-set-range-ticks" dir="ltr" aria-hidden="true"><span>{min}</span><span>{max}</span></div>
 </div>;
}
