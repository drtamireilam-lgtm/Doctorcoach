// A signal can only invalidate local state. Identity always comes from the server.
export const sessionChannel='dc-session-v1';
export const signoutSignal='signed-out';
export const sessionChangedSignal='session-changed';
const invalidatesSession=(value:unknown)=>value===signoutSignal||value===sessionChangedSignal;

export function listenForSessionChange(reset:()=>void){
 let channel:BroadcastChannel|undefined;
 try{
  channel=new BroadcastChannel(sessionChannel);
  channel.onmessage=event=>{if(invalidatesSession(event.data))reset();};
 }catch{/* Storage events also work in browsers without BroadcastChannel. */}
 const storage=(event:StorageEvent)=>{
  if(event.key===sessionChannel&&invalidatesSession(event.newValue))reset();
 };
 window.addEventListener('storage',storage);
 return ()=>{
  channel?.close();
  window.removeEventListener('storage',storage);
 };
}
