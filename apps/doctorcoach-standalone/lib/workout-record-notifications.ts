import type {TrainingSession} from './training.ts';
import {workoutFinishSummary} from './workout-finish.ts';
import type {NotificationItem} from './notification-center.ts';
/** A stable alert per recently saved workout, using exactly the finish-screen bests. No first-result awards or private metric values in notification text. */
export function workoutRecordNotifications(history:readonly TrainingSession[],now=new Date()):NotificationItem[]{
 const cutoff=now.getTime()-7*86400000;
 const latest=new Map<string,TrainingSession>();for(const s of history){const old=latest.get(s.id);if(!old||s.version>old.version)latest.set(s.id,s);}
 const sessions=[...latest.values()].filter(s=>s.status==='completed'&&s.finishedAt&&Number.isFinite(Date.parse(s.finishedAt))&&Date.parse(s.finishedAt)<=now.getTime()&&Number.isFinite(Date.parse(s.startedAt)));
 return sessions.filter(s=>Date.parse(s.finishedAt!)>=cutoff).flatMap(s=>{
  const count=workoutFinishSummary(s,sessions).recordCount;
  return count>0?[{id:'record:'+s.id,category:'progress' as const,section:'history',kind:'record' as const,text:'שיאים חדשים תועדו באימון. אפשר לצפות בפרטים בהתקדמות.',at:s.finishedAt!,count}]:[];
 }).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||a.id.localeCompare(b.id));
}
