import {readWorkoutRecords,workoutDatabase} from './workout-database.ts';
import {queuedSetTime,validQueuedSet,type QueuedSet} from './workout-sync.ts';
const table='pending-sets';
const database=workoutDatabase('doctorcoach-workout-sync','Offline storage unavailable',db=>{
 db.createObjectStore(table,{keyPath:'key'}).createIndex('owner','ownerId');
});
async function transaction<T>(action:(store:IDBObjectStore,done:(result:T)=>void)=>void){
 const db=await database();return new Promise<T>((resolve,reject)=>{const tx=db.transaction(table,'readwrite');let value:T;tx.oncomplete=()=>resolve(value);tx.onabort=tx.onerror=()=>reject(tx.error??new Error('Offline storage transaction failed'));action(tx.objectStore(table),result=>{value=result;});});
}
/** No overwrite across tabs: one immutable queued action per exercise occurrence and set. */
export async function queueWorkoutSet(q:QueuedSet,prepare?:(entries:QueuedSet[])=>QueuedSet){
 if(!validQueuedSet(q))throw new Error('Invalid queued set');
 // A different tab may have appended a set since this tab prepared its
 // record. Read and append in one transaction, including without Web Locks.
 return transaction<boolean>((store,done)=>{
  const request=store.index('owner').getAll(q.ownerId);
  request.onsuccess=()=>{
   const entries:QueuedSet[]=request.result;
   if(entries.some(entry=>entry.key===q.key)){done(false);return;}
   // The same snapshot must determine replay order and the evidence for
   // any earlier shared target, even when two tabs have no Web Locks.
   let record=q;
   try{if(prepare)record=prepare(entries.filter(validQueuedSet));}
   catch{store.transaction.abort();return;}
   if(!validQueuedSet(record)||record.key!==q.key){store.transaction.abort();return;}
   const createdAt=queuedSetTime(q.ownerId,q.sessionId,entries,record.createdAt);
   store.add({...record,createdAt});
   done(true);
  };
 });
}
export async function queuedWorkoutSets(owner:string,mode:'required'|'if-supported'='required',key?:string){
 // In online-only browsers no queue can be created. A failed read on a
 // supported browser must still surface so that pending sets are protected.
 if(mode==='if-supported'&&typeof indexedDB==='undefined')return [];
 // Recheck a single primary key during unlocked replay without reading the whole queue per set.
 const records=await readWorkoutRecords<QueuedSet>(await database(),table,key===undefined?'owner':null,key??owner);
 return records.filter(validQueuedSet).filter(q=>q.ownerId===owner);
}
/** A delayed acknowledgement cannot delete another tab's newer entry. */
export async function acknowledgeQueuedSet(q:QueuedSet){
 return transaction<boolean>((store,done)=>{const r=store.get(q.key);r.onsuccess=()=>{if(!r.result){done(true);return;}if(r.result.revision!==q.revision){done(false);return;}store.delete(q.key);done(true);};});
}
