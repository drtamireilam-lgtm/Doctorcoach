/**
 * Coalesce lifecycle refresh requests, not health observations. The caller
 * supplies the live visibility/network/operation fence and starts a fresh
 * authenticated read. This in-memory flag cannot resume a closed process.
 */
export function createActivityRecoveryQueue(canRun:()=>boolean,run:()=>void){
 let pending=false,scheduled=false;
 const flush=()=>{
  if(!pending||!canRun())return;
  pending=false;
  run();
 };
 return {
  request(){pending=true;flush();},
  settled(){
   if(!pending||scheduled)return;
   scheduled=true;
   queueMicrotask(()=>{scheduled=false;flush();});
  },
  cancel(){pending=false;}
 };
}
