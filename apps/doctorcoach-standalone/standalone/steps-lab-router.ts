// Dedicated, independently administered, same-origin Steps LAB front door.
// No DB, DO, signer, identity-provider secret or generic fetch here. Only
// fixed service bindings. Not wired into the ordinary app or deployed.
// Worker service bindings forward Request objects without a public URL.
// https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/http/
import {isStepsLabTarget,STEPS_LAB_ORIGIN} from './staging-policy.ts';

type Env=Cloudflare.Env&{
 DC_STEPS_LAB_ROUTER_ENABLED?:string;
 DC_STEPS_OPERATOR_SERVICE_ENABLED?:string;
 DC_STEPS_REVIEW_INGRESS_ENABLED?:string;
 DC_STEPS_REVIEW_UI_ENABLED?:string;
 STEPS_LAB_APP?:Fetcher;
 STEPS_PARTICIPANT_INGRESS?:Fetcher;
 STEPS_OPERATOR_INGRESS?:Fetcher;
};
const participantAPI=new Set(['/api/steps-review/participant/open','/api/steps-review/participant/cancel']);
const operatorAPI=new Set(['/api/steps-review/operator/approve']);
const participantUI=new Set(['/steps-review/participant/en','/steps-review/participant/he']);
const operatorUI=new Set(['/steps-review/operator/en','/steps-review/operator/he']);
const deny=(status:404|503)=>new Response(status===404?'Not found':'Steps LAB unavailable',{
 status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}
});
function reserved(path:string){
 // There is no app fallback for review namespaces, including aliases.
 // Never normalize a path into an allowed review route; decoding is only
 // for rejection. Bound successive decoding and fail closed on ambiguity.
 try{
  for(let n=0;n<5;n++){
   if(path.toLowerCase().includes('steps-review'))return true;
   if(!path.includes('%'))return false;
   const decoded=decodeURIComponent(path);
   if(decoded===path)return false;
   path=decoded;
  }
  return true;
 }catch{return true;}
}
export default {async fetch(request:Request,env:Env):Promise<Response>{
 try{
  const url=new URL(request.url);
  if(!isStepsLabTarget(env)||env.DC_STEPS_LAB_ROUTER_ENABLED!=='true'||
      url.origin!==STEPS_LAB_ORIGIN||url.username||url.password||url.hash)return deny(404);
  const path=url.pathname;
  const pUI=participantUI.has(path),oUI=operatorUI.has(path);
  const participant=pUI||participantAPI.has(path),operator=oUI||operatorAPI.has(path);
  const review=participant||operator;
  let target:Fetcher|undefined;
  if(review){
   if(url.search||env.DC_STEPS_BACKGROUND_API_ENABLED!=='true'||
      env.DC_STEPS_OPERATOR_SERVICE_ENABLED!=='true'||env.DC_STEPS_REVIEW_INGRESS_ENABLED!=='true'||
      ((pUI||oUI)&&env.DC_STEPS_REVIEW_UI_ENABLED!=='true'))return deny(404);
   target=participant?env.STEPS_PARTICIPANT_INGRESS:env.STEPS_OPERATOR_INGRESS;
  }else{
   if(reserved(path))return deny(404);
   target=env.STEPS_LAB_APP;
  }
  if(!target)return deny(503);
  // Preserve the exact URL, headers and one-shot body. Never follow a
  // redirect with session material and never try a second binding on error.
  const response=await target.fetch(new Request(request,{redirect:'manual'}));
  if(!review)return response;
  // Review ingress serves only fixed pages or exact redacted receipts;
  // redirects and new cookies are not part of its contract.
  if((response.status>=300&&response.status<400)||response.headers.has('location')||response.headers.has('set-cookie'))return deny(503);
  const headers=new Headers(response.headers);
  headers.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
 }catch{return deny(503);}
}};
