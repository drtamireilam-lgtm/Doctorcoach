import {allowPublicRequest} from './live-public-policy.mjs';

// A response event only means headers arrived. Keep a request until the body
// finishes or fails, and distinguish simultaneous requests for the same path.
export function trackPublicReads(page,now=()=>performance.now()){
 const pending=new Map();
 page.on('request',request=>{
  if(allowPublicRequest(request.url(),request.method())){
   pending.set(request,{path:new URL(request.url()).pathname,start:now(),status:null});
  }
 });
 page.on('response',response=>{
  const read=pending.get(response.request());
  if(read)read.status=response.status();
 });
 const remove=request=>pending.delete(request);
 page.on('requestfinished',remove);
 page.on('requestfailed',remove);
 return ()=>{
  const end=now();
  return [...pending.values()].map(({path,start,status})=>({path,status,elapsedMs:Math.round(end-start)}));
 };
}
