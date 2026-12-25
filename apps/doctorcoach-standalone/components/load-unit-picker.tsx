'use client';
import {useSyncExternalStore} from 'react';
import {useLanguage} from './language-provider';
import type {LoadUnit} from '../lib/load-units';
const event='doctorcoach-load-unit',key='doctorcoach:display-load-unit';
const subscribe=(notify:()=>void)=>{window.addEventListener(event,notify);window.addEventListener('storage',notify);return()=>{window.removeEventListener(event,notify);window.removeEventListener('storage',notify);};};
// Keep snapshots stable for React. Only the display unit is shared, never a set value.
type Preference={unit:LoadUnit;temporary:boolean};
const kg:Preference={unit:'kg',temporary:false},lb:Preference={unit:'lb',temporary:false};
let pageChoice:Preference|null=null;
function snapshot():Preference{
 if(pageChoice)return pageChoice;
 try{return localStorage.getItem(key)==='lb'?lb:kg;}catch{return kg;}
}
function choose(unit:LoadUnit){
 try{
  localStorage.setItem(key,unit);
  pageChoice=localStorage.getItem(key)===unit?null:{unit,temporary:true};
 }catch{pageChoice={unit,temporary:true};}
 window.dispatchEvent(new Event(event));
}
function usePreference(){return useSyncExternalStore(subscribe,snapshot,()=>kg);}
export function useLoadUnit(){return usePreference().unit;}
export function LoadUnitPicker(){
 const {unit,temporary}=usePreference(),english=useLanguage().language==='en';
 return <label className="care-field load-unit-picker">
  <span>{english?'Display load unit':'יחידת משקל לתצוגה'}</span>
  <select value={unit} onChange={e=>choose(e.target.value==='lb'?'lb':'kg')}>
   <option value="kg">kg · {english?'Kilograms':'קילוגרם'}</option>
   <option value="lb">lb · {english?'Pounds':'פאונד'}</option>
  </select>
  {temporary&&<small role="status">{english?'Unit preference could not be saved. Check the unit after reloading.':'לא ניתן לשמור את בחירת היחידה. בדקו את היחידה אחרי רענון הדף.'}</small>}
 </label>;
}
