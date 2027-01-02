'use client';
import {createContext,useCallback,useContext,useEffect,useState,type ReactNode} from 'react';
import {saveWorkoutReadiness} from '../lib/pre-workout-readiness';
import {careRequest,CareRequestError} from '../hooks/use-care';
import type {CareBundle} from '../lib/care';
import type {WellnessBundle} from '../lib/wellness';
import {useLanguage} from './language-provider';

type Save = (payload:Record<string,unknown>)=>Promise<WellnessBundle>;
const SaveContext=createContext<Save|null>(null);

const StaffDenial=createContext<(()=>void)|null>(null);

// Drop the roster as well as sibling panels and dialogs that still have
// copies of the patient's data. Only a fresh page can restore the staff view.
export function StaffAccessBoundary({children}:{children:ReactNode}){
 const en=useLanguage().language==='en';
 const [blocked,setBlocked]=useState(false);
 const block=useCallback(()=>setBlocked(true),[]);
 if(blocked)return <section className="panel care-stack" data-staff-access-denied>
  <p role="alert">{en?'Access to this file could not be verified. Reload to check your permissions.':'לא ניתן לאמת את הגישה לתיק. טענו מחדש לבדיקת ההרשאות.'}</p>
  <button type="button" className="button secondary" onClick={()=>window.location.reload()}>{en?'Reload':'טעינה מחדש'}</button>
 </section>;
 return <StaffDenial.Provider value={block}>{children}</StaffDenial.Provider>;
}

// A successful refresh of an assigned file can narrow access without a 403.
// Child panels keep their own responses and drafts, so invalidate the entire
// staff view when the file's access changes. ClientWorkspace is keyed by patient.
type FileAccess=Pick<CareBundle,'viewerRole'|'canViewMedical'|'canViewNutrition'|'canPlanNutrition'>&{viewerId:string};
const StaffFileContext=createContext<Pick<FileAccess,'viewerId'|'canPlanNutrition'>|null>(null);
export function StaffFileAccess({access,rosterViewerId,children}:{access:FileAccess;rosterViewerId:string;children:ReactNode}){
 const block=useContext(StaffDenial);
 const {viewerId,viewerRole,canViewMedical,canViewNutrition,canPlanNutrition}=access;
 const [initial]=useState({viewerId,viewerRole,canViewMedical,canViewNutrition,canPlanNutrition});
 const changed=!viewerId||initial.viewerId!==viewerId||rosterViewerId!==viewerId||
  initial.viewerRole!==viewerRole||initial.canViewMedical!==canViewMedical||
  initial.canViewNutrition!==canViewNutrition||initial.canPlanNutrition!==canPlanNutrition;
 useEffect(()=>{if(changed)block?.();},[changed,block]);
 return changed?null:<StaffFileContext.Provider value={initial}>{children}</StaffFileContext.Provider>;
}

export function useStaffFileSession(){
 const file=useContext(StaffFileContext);
 const onDenied=useContext(StaffDenial);
 return {viewerId:file?.viewerId,onDenied};
}

type StaffDraft={
 note:{clientId:string;id:string;kind:string;content:string;shared:boolean;mentionEmail?:string};
 reviewCheckin:{clientId:string;id:string;response:string};
};
export function useStaffDraft<Action extends keyof StaffDraft>(action:Action){
 const file=useContext(StaffFileContext);
 const block=useContext(StaffDenial);
 return async (draft:StaffDraft[Action])=>{
  try{
   if(!file?.viewerId)throw new CareRequestError('יש לטעון מחדש.',403);
   return await careRequest('/api/care/team',{...draft,action,expectedViewerId:file.viewerId});
  }catch(e){
   if(e instanceof CareRequestError&&(e.status===401||e.status===403))block?.();
   throw e;
  }
 };
}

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
 const blockStaff=useContext(StaffDenial);
 // The nested panel can refresh independently, leaving the rest of the file stale.
 const file=useContext(StaffFileContext);
 const mismatched=(value:WellnessBundle)=>file&&(file.viewerId!==value.viewerId||file.canPlanNutrition!==value.canPlan);
 const [viewer,setViewer]=useState(bundle?.viewerId);
 const [denied,setDenied]=useState(false);
 // The first anonymous read still needs the public service information and sign-in gate.
 const changed=denied||((status===401||status===403)&&!!(viewer||trainingOwner||blockStaff))||!!(bundle&&(
  mismatched(bundle)||
  !bundle.viewerId||(viewer&&viewer!==bundle.viewerId)||
  (trainingOwner!==undefined&&(bundle.self!==true||bundle.viewerId!==trainingOwner||
    (bundle.ownerId!==undefined&&bundle.ownerId!==trainingOwner)))
 ));
 useEffect(()=>{
  if(changed){
   blockStaff?.();
   onBlocked?.();
  }
 },[changed,blockStaff,onBlocked]);
 if(!viewer&&bundle?.viewerId)setViewer(bundle.viewerId);
 if(changed&&!denied)setDenied(true);
 if(changed)return <section className="panel care-stack" data-wellness-account-changed>
  <p role="alert">{en?'Your account could not be verified. Reload and check your account before continuing.':'לא ניתן לאמת את החשבון. טענו מחדש ובדקו באיזה חשבון אתם לפני המשך הדיווח.'}</p>
  <button type="button" className="button secondary" onClick={()=>window.location.reload()}>{en?'Reload':'טעינה מחדש'}</button>
 </section>;
 const save:Save=async payload=>{
  try{
   if(!viewer)throw new CareRequestError('יש לטעון מחדש.',401);
   if(trainingOwner!==undefined&&payload.kind==='readiness'){
    if(viewer!==trainingOwner)throw new CareRequestError('יש לטעון מחדש.',401);
    // Await here so a denial during confirmation also clears this editor.
    return await saveWorkoutReadiness(payload,trainingOwner,en);
   }
   const result=await careRequest<WellnessBundle>('/api/wellness',{...payload,expectedViewerId:viewer});
   if(result.viewerId!==viewer)throw new CareRequestError('יש לטעון מחדש.',401);
   if(mismatched(result))throw new CareRequestError('יש לטעון מחדש.',403);
   return result;
  }catch(e){
   if(e instanceof CareRequestError&&(e.status===401||e.status===403)){
    // A user may already have switched tabs while this save was in flight.
    blockStaff?.();
    setDenied(true);
   }
   throw e;
  }
 };
 return <SaveContext.Provider value={save}>{children}</SaveContext.Provider>;
}
