'use client';
import {careRequest,CareRequestError} from '../lib/care-request';
export {careRequest,CareRequestError} from '../lib/care-request';
import {useCallback,useEffect,useRef,useState} from 'react';
import {emptyResource,resourceForUrl,failedResource} from '../lib/care-resource-state';
export function useCareResource<T>(requestUrl:string,privateSearch=''){
 // Different searches share the same wire URL but must never share a response.
 const search=privateSearch.trim()?new URLSearchParams({q:privateSearch.trim()}).toString():'';
 const url=search?requestUrl+'#'+search:requestUrl;
 const [state,setState]=useState(()=>emptyResource<T>(url));
 const scope=useRef({url,epoch:0});const sequence=useRef(0);
 if(scope.current.url!==url)scope.current={url,epoch:scope.current.epoch+1};
 const epoch=scope.current.epoch;
 const setData=useCallback((data:T|null)=>{
  if(scope.current.epoch!==epoch)return;
  // A saved response is newer than any GET already in flight.
  sequence.current++;
  setState({url,data,error:'',status:200,loading:false});
 },[url,epoch]);
 const reload=useCallback(async()=>{
  if(scope.current.epoch!==epoch)return;
  const seq=++sequence.current;
  const current=()=>seq===sequence.current&&epoch===scope.current.epoch;
  setState(previous=>({...resourceForUrl(previous,url),loading:true,error:''}));
  try{
   const data=search
    ?await careRequest<T>(requestUrl+(requestUrl.includes('?')?'&':'?')+'search=1',undefined,'GET',{
      fetcher:(input,init)=>fetch(input,{...init,headers:{'X-DC-Search':search}}),
     })
    :await careRequest<T>(requestUrl);
   if(current())setState({url,data,error:'',status:200,loading:false});
  }catch(e){
   if(current())setState(previous=>failedResource(previous,url,(e as Error).message,e instanceof CareRequestError?e.status:0));
  }
 },[url,epoch,requestUrl,search]);
 useEffect(()=>{
  const timer=search?setTimeout(()=>void reload(),250):undefined;
  if(!search)void reload();
  return()=>{clearTimeout(timer);sequence.current++;};
 },[reload,search]);
 return {...resourceForUrl(state,url),setData,reload};
}
export function useCareAction(){const lock=useRef(false);const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [error,setError]=useState('');async function run<T>(task:()=>Promise<T>,success:string|((value:T)=>string|{error:string})='נשמר בהצלחה.'):Promise<T|undefined>{if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');try{const value=await task();const notice=typeof success==='function'?success(value):success;if(typeof notice==='string')setMessage(notice);else setError(notice.error);return value;}catch(e){setError((e as Error).message);return undefined;}finally{lock.current=false;setBusy(false);}}return {busy,message,error,run,setError};}
