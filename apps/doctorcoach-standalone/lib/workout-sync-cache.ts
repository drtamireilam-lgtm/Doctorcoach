import {validQueuedSet,type QueuedSet} from './workout-sync.ts';
const table='pending-sets';
let opening:Promise<IDBDatabase>|undefined;
function database(){
 if(!opening){
  const p=new Promise<IDBDatabase>((resolve,reject)=>{
   if(typeof indexedDB==='undefined'){reject(new Error('Offline storage unavailable'));return;}
   const request=indexedDB.open('doctorcoach-workout-sync',1);let settled=false;
   request.onupgradeneeded=()=>{request.result.createObjectStore(table,{keyPath:'key'}).createIndex('owner','ownerId');};
   request.onsuccess=()=>{
    const db=request.result;
    if(settled){db.close();return;}
    settled=true;
    const invalidate=()=>{if(opening===p)opening=undefined;};
    db.onclose=invalidate;
    db.onversionchange=()=>{db.close();invalidate();};
    resolve(db);
   };
   request.onerror=request.onblocked=()=>{settled=true;reject(new Error('Offline storage unavailable'));};
  });
  opening=p;void p.catch(()=>{if(opening===p)opening=undefined;});
 }
 return opening;
}
async function transaction<T>(action:(store:IDBObjectStore,done:(result:T)=>void)=>void,mode:IDBTransactionMode='readwrite'){
 const db=await database();return new Promise<T>((resolve,reject)=>{const tx=db.transaction(table,mode);let value:T;tx.oncomplete=()=>resolve(value);tx.onabort=tx.onerror=()=>reject(tx.error??new Error('Offline storage transaction failed'));action(tx.objectStore(table),result=>{value=result;});});
}
/** No overwrite across tabs: one immutable queued action per exercise occurrence and set. */
export async function queueWorkoutSet(q:QueuedSet){
 if(!validQueuedSet(q))throw new Error('Invalid queued set');
 return transaction<boolean>((store,done)=>{const r=store.get(q.key);r.onsuccess=()=>{if(r.result){done(false);return;}store.add(q);done(true);};});
}
export async function queuedWorkoutSets(owner:string,mode:'required'|'if-supported'='required'){
 // In online-only browsers no queue can be created. A failed read on a
 // supported browser must still surface so that pending sets are protected.
 if(mode==='if-supported'&&typeof indexedDB==='undefined')return [];
 return transaction<QueuedSet[]>((store,done)=>{const r=store.index('owner').getAll(IDBKeyRange.only(owner));r.onsuccess=()=>done(r.result.filter(validQueuedSet).filter(q=>q.ownerId===owner));},'readonly');
}
/** A delayed acknowledgement cannot delete another tab's newer entry. */
export async function acknowledgeQueuedSet(q:QueuedSet){
 return transaction<boolean>((store,done)=>{const r=store.get(q.key);r.onsuccess=()=>{if(!r.result){done(true);return;}if(r.result.revision!==q.revision){done(false);return;}store.delete(q.key);done(true);};});
}
