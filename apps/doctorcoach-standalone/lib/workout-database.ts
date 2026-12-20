// Bound connection setup only. Once a transaction starts, its actual outcome
// must decide whether to retry a write or acknowledge a queued set.
const openTimeoutMs=4000;
export function workoutDatabase(name:string,unavailable:string,upgrade:(db:IDBDatabase)=>void){
 let opening:Promise<IDBDatabase>|undefined;
 return function database(){
  if(opening)return opening;
  const pending=new Promise<IDBDatabase>((resolve,reject)=>{
   if(typeof indexedDB==='undefined'){reject(new Error(unavailable));return;}
   const request=indexedDB.open(name,1);
   let settled=false;
   const fail=(error:Error)=>{
    if(settled)return;
    settled=true;
    clearTimeout(timer);
    reject(error);
   };
   const timer=setTimeout(()=>fail(new DOMException(unavailable,'TimeoutError')),openTimeoutMs);
   // A delayed initial upgrade must still create the schema for a later retry.
   request.onupgradeneeded=()=>upgrade(request.result);
   request.onerror=()=>fail(request.error??new Error(unavailable));
   request.onblocked=()=>fail(new Error(unavailable));
   request.onsuccess=()=>{
    const db=request.result;
    if(settled){db.close();return;}
    settled=true;
    clearTimeout(timer);
    const invalidate=()=>{if(opening===pending)opening=undefined;};
    db.onclose=invalidate;
    db.onversionchange=()=>{db.close();invalidate();};
    resolve(db);
   };
  });
  opening=pending;
  void pending.catch(()=>{if(opening===pending)opening=undefined;});
  return pending;
 };
}
