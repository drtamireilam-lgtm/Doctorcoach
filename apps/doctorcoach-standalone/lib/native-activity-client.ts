import {parseDays,requireNativeReportingWindow,type ActivityDay,type ActivityPlatform} from './activity.ts';

export type NativeActivityCommand={command:'bind'|'invalidate'|'connect'|'sync'|'disconnect'|'cancel';accountScope:string;connection?:{id:string;generation:string};revision?:number};
export type NativeActivityResult={requestId:string;accountScope:string;status:'available'|'unavailable'|'permission-required'|'provider-required'|'no-readable-data'|'ok'|'error';platform?:ActivityPlatform;days?:ActivityDay[];message?:string};
export type NativeActivityTransport={request:(payload:NativeActivityCommand&{requestId:string})=>void};
type NativeWindow=Window&{webkit?:{messageHandlers?:{doctorcoach?:{postMessage:(message:unknown)=>void}}};doctorcoach?:{postMessage:(message:string)=>void}};

export function nativeActivityTransport():NativeActivityTransport|undefined{
 if(typeof window==='undefined')return;
 const surface=window as NativeWindow;
 if(surface.webkit?.messageHandlers?.doctorcoach)return {request:p=>surface.webkit!.messageHandlers!.doctorcoach!.postMessage(p)};
 if(surface.doctorcoach?.postMessage)return {request:p=>surface.doctorcoach!.postMessage(JSON.stringify(p))};
}

/** A read reply describes one native observation, never the WebView's live timezone.
 * Validate before any source connect/rotation or sync mutation. A failed read
 * carries no observation, and must refer to the connected physical platform.
 */
export function nativeActivityObservation(result:NativeActivityResult,expectedPlatform?:ActivityPlatform):{platform:ActivityPlatform;timezone:string;days:ActivityDay[]}|null{
 const platform=result.platform;
 if((platform!=='healthkit'&&platform!=='health_connect')||(expectedPlatform&&platform!==expectedPlatform))
  throw new Error('Health platform did not match the requested source.');
 if(result.status!=='ok'&&result.status!=='no-readable-data'){
  if(!['unavailable','error',...(platform==='health_connect'?['permission-required','provider-required']:[])].includes(result.status))throw new Error('Unexpected health read status.');
  return null;
 }
 const days=parseDays(result.days,platform),zone=days[0].timezone;
 requireNativeReportingWindow(days,zone);
 const provenance=platform==='healthkit'?'healthkit:platform-aggregate':'health-connect:platform-aggregate';
 if(days.some(d=>d.provenance.length!==1||d.provenance[0]!==provenance)||
    (result.status==='ok')!==days.some(d=>d.steps!==null))
  throw new Error('Invalid native steps observation.');
 return {platform,timezone:zone,days};
}

/** Requests carry no bearer credentials. Identity comes from the authenticated server connection. */
export function nativeActivityRequest(command:NativeActivityCommand,transport=nativeActivityTransport(),events:EventTarget=window,timeoutMs=60000,signal?:AbortSignal):Promise<NativeActivityResult>{
 return new Promise((resolve,reject)=>{
  if(!transport){reject(new Error('Native health connection requires the DoctorCoach mobile app.'));return;}
  const requestId=crypto.randomUUID();
  let dispatched=false,settled=false;
  const cleanup=()=>{settled=true;clearTimeout(timeout);events.removeEventListener('doctorcoach:native-result',receive);signal?.removeEventListener('abort',abort);};
  const fail=(error:unknown)=>{
   if(settled)return;
   cleanup();
   // Cancel only this dispatched read, never a whole binding or a successor.
   // An OS permission dialog/call may still exist; native retains its fence
   // until it returns. Older wrappers can ignore the best-effort command.
   if(dispatched&&(command.command==='connect'||command.command==='sync')){
    try{transport.request({command:'cancel',requestId,accountScope:command.accountScope});}catch{/* keep original failure */}
   }
   reject(error);
  };
  const abort=()=>fail(new Error('Native health request aborted.'));
  const receive=(event:Event)=>{
   const result=(event as CustomEvent<NativeActivityResult>).detail;
   if(settled||!result||result.requestId!==requestId||result.accountScope!==command.accountScope)return;
   if(!['available','unavailable','permission-required','provider-required','no-readable-data','ok','error'].includes(result.status))return;
   cleanup();resolve(result);
  };
  const timeout=setTimeout(()=>fail(new Error('Native health request timed out.')),timeoutMs);
  events.addEventListener('doctorcoach:native-result',receive);signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted){abort();return;}
  dispatched=true;
  try{transport.request({...command,requestId});}catch(error){fail(error);}
 });
}

export function invalidateNativeActivity(accountScope:string){
 nativeActivityTransport()?.request({command:'invalidate',accountScope,requestId:crypto.randomUUID()});
}
