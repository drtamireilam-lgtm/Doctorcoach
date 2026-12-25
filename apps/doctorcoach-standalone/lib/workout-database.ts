// Bound connection setup and readonly snapshots. Writes must always wait
// for their actual transaction outcome before retry or acknowledgement.
const storageTimeoutMs=4000;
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
   const timer=setTimeout(()=>fail(new DOMException(unavailable,'TimeoutError')),storageTimeoutMs);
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

// A successful request can still be followed by a transaction abort.
export function readWorkoutRecords<T>(db:IDBDatabase,table:string,index:string|null,key:IDBValidKey){
 return new Promise<T[]>((resolve,reject)=>{
  const tx=db.transaction(table,'readonly');
  const store=tx.objectStore(table);
  const request=(index===null?store:store.index(index)).getAll(key);
  const timer=setTimeout(()=>{
   reject(new DOMException('Workout storage read timed out','TimeoutError'));
   try{tx.abort();}catch{ /* The transaction may have already finished. */ }
  },storageTimeoutMs);
  tx.oncomplete=()=>{clearTimeout(timer);resolve(request.result);};
  tx.onabort=tx.onerror=()=>{
   clearTimeout(timer);
   reject(tx.error??new Error('Workout storage read failed'));
  };
 });
}
