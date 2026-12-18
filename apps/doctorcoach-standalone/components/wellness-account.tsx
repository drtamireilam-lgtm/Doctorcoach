'use client';
import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {careRequest,CareRequestError} from '../hooks/use-care';
import type {WellnessBundle} from '../lib/wellness';
import {useLanguage} from './language-provider';

type Save = (payload:Record<string,unknown>)=>Promise<WellnessBundle>;
const SaveContext=createContext<Save|null>(null);

export function useWellnessSave(){
 const save=useContext(SaveContext);
 if(!save)throw new Error('Wellness form requires an account');
 return save;
}

// Pin the first verified viewer across refreshes. An empty form can have the
// same date, version and React key in two different accounts.
export function WellnessAccount({bundle,status,trainingOwner,onBlocked,children}:{
 bundle:WellnessBundle|null;status:number;trainingOwner?:string;onBlocked?:()=>void;children:ReactNode;
}){
 const en=useLanguage().language==='en';
 const [viewer,setViewer]=useState(bundle?.viewerId);
 const [denied,setDenied]=useState(false);
 // The first anonymous read still needs the public service information and sign-in gate.
 const changed=denied||(status===401&&!!(viewer||trainingOwner))||!!(bundle&&(
  !bundle.viewerId||(viewer&&viewer!==bundle.viewerId)||
  (trainingOwner!==undefined&&(!bundle.self||bundle.viewerId!==trainingOwner))
 ));
 useEffect(()=>{if(changed)onBlocked?.();},[changed,onBlocked]);
 if(!viewer&&bundle?.viewerId)setViewer(bundle.viewerId);
 if(changed&&!denied)setDenied(true);
 if(changed)return <section className="panel care-stack" data-wellness-account-changed>
  <p role="alert">{en?'Your account could not be verified. Reload and check your account before continuing.':'לא ניתן לאמת את החשבון. טענו מחדש ובדקו באיזה חשבון אתם לפני המשך הדיווח.'}</p>
  <button type="button" className="button secondary" onClick={()=>window.location.reload()}>{en?'Reload':'טעינה מחדש'}</button>
 </section>;
 const save:Save=async payload=>{
  try{
   if(!viewer)throw new CareRequestError('יש לטעון מחדש.',401);
   const result=await careRequest<WellnessBundle>('/api/wellness',{...payload,expectedViewerId:viewer});
   if(result.viewerId!==viewer)throw new CareRequestError('יש לטעון מחדש.',401);
   return result;
  }catch(e){
   if(e instanceof CareRequestError&&e.status===401)setDenied(true);
   throw e;
  }
 };
 return <SaveContext.Provider value={save}>{children}</SaveContext.Provider>;
}
