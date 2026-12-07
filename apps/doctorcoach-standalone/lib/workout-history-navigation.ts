import {requestProgressTopic} from './progress-topics.ts';
export const workoutHistoryAnchor=(sessionId:string)=>'workout-history-'+encodeURIComponent(sessionId);
/** Select the right existing topic before revealing a history entry. No URL or data mutation. */
function revealTarget(target:HTMLElement|null){
 if(!target)return false;
 const topic=target.closest?.<HTMLElement>('[data-progress-topic-panel]');
 if(topic?.hidden){requestProgressTopic('strength');return false;}
 let node:HTMLElement|null=target;
 while(node){if(node.tagName==='DETAILS')(node as HTMLDetailsElement).open=true;node=node.parentElement;}
 target.focus({preventScroll:true});target.scrollIntoView({block:'start',behavior:'auto'});return true;
}
export function revealWorkoutHistory(sessionId:string,doc:Pick<Document,'getElementById'>=document){const target=doc.getElementById(workoutHistoryAnchor(sessionId));if(!target){requestProgressTopic('strength');return false;}return revealTarget(target);}
export function revealWorkoutHistoryList(doc:Pick<Document,'getElementById'>=document){const target=doc.getElementById('workout-history-list');if(!target){requestProgressTopic('strength');return false;}return revealTarget(target);}

let cancelPendingReveal:(()=>void)|undefined;
/** Wait for the lazy history workspace and its selected topic, without following the user away from history. */
export function scheduleWorkoutHistoryReveal(sessionId:string|null,runtime:Pick<Window,'location'|'performance'|'setTimeout'|'clearTimeout'>=window,doc:Pick<Document,'getElementById'>=document){
 cancelPendingReveal?.();
 const deadline=runtime.performance.now()+15000;
 let timer:number|undefined,cancelled=false;
 const cancel=()=>{cancelled=true;if(timer!==undefined)runtime.clearTimeout(timer);if(cancelPendingReveal===cancel)cancelPendingReveal=undefined;};
 cancelPendingReveal=cancel;
 const attempt=()=>{
  timer=undefined;
  if(cancelled||runtime.location.hash.split('?')[0]!=='#history'||runtime.performance.now()>=deadline){cancel();return;}
  if(sessionId?revealWorkoutHistory(sessionId,doc):revealWorkoutHistoryList(doc)){cancel();return;}
  timer=runtime.setTimeout(attempt,100);
 };
 timer=runtime.setTimeout(attempt,0);
 return cancel;
}
