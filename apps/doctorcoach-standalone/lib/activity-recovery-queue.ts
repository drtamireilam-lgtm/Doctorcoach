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

/**
 * A browser/WebView foreground read is not the native background grant.
 * Retire its exact request when the page hides or goes offline, and recheck
 * before the next side effect even if a lifecycle event was missed. The one
 * exception is waiting for an explicit native connect permission UI: that
 * dialog may hide the WebView. Its result still requires a visible, online
 * page before it can be used, and loss of connectivity always retires it.
 */
export function createForegroundActivityFence(controller:AbortController,visible:()=>boolean,online:()=>boolean){
 let awaitingPermission=false;
 return {
  current(){
   if(!visible()||!online())controller.abort();
   return !controller.signal.aborted;
  },
  permissionPrompt(pending:boolean){awaitingPermission=pending;},
  suspend(){if(!online()||(!visible()&&!awaitingPermission))controller.abort();}
 };
}
