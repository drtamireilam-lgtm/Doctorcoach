import type {WellnessBundle} from './wellness.ts';
import type {Thread} from './messaging.ts';
import {notificationKind,type NotificationItem} from './notification-center.ts';
import type {TraineeNextStep} from './trainee-next-step.ts';
import type {WeekAction} from './first-week.ts';

export type HomeNotificationFeed={ownerId:string;enabled:boolean;quiet?:boolean;items:NotificationItem[]};
export type HomeMessageFeed={ownerId:string;threads:Thread[]};
export type HomeActionTarget='onboarding'|'care'|'membership'|'plan'|'workout'|'messages'|'tour'|'contact'|'readiness'|'recovery'|'appointments';
export type PersonalHomeActions={ownerId:string;profileReady:boolean;blocked:boolean;canTrain:boolean;active:boolean;primaryTarget:HomeActionTarget|null;notifications:HomeNotificationFeed|null};
export type HomeActionItem={kind:'messages'|'program'|'appointment'|'checkin'|'recovery'|'readiness';target:HomeActionTarget;count?:number;at?:string;reported?:boolean;trainingChannel?:boolean};

export function homePrimaryTarget(step:TraineeNextStep|null,journey:WeekAction|null,blocked:boolean):HomeActionTarget|null {
 if(blocked||step==='medical')return 'messages';
 // A saved in-progress workout must not disappear behind a non-training welcome task.
 if(step==='profile')return 'onboarding';
 if(step==='resume')return 'workout';
 if(journey)return journey;
 switch(step){
  case 'care':case 'program':return 'care';
  case 'build':case 'start':case 'ready':return 'plan';
  case 'access':return 'membership';
  case 'waiting':return 'contact';
  default:return null;
 }
}
export function hasPendingHomeProgram(ownerId:string,feed:HomeNotificationFeed|null){
 return !!(feed?.ownerId===ownerId&&feed.enabled&&!feed.quiet&&Array.isArray(feed.items)&&feed.items.some(i=>notificationKind(i)==='program'&&i.section==='care'));
}
export function ownedWellness(ownerId:string,wellness:WellnessBundle|null):WellnessBundle|null{
 return wellness?.self&&wellness.ownerId===ownerId&&Array.isArray(wellness.records)?wellness:null;
}
/** The home surfaces existing, owner-verified tasks. No clinical decisions, new training privileges or inferred feedback. */
export function homeActionItems(context:PersonalHomeActions,wellness:WellnessBundle|null,messages:HomeMessageFeed|null,today:string,now=new Date()){
 if(!context.profileReady||!context.ownerId)return [];
 const rows:HomeActionItem[]=[];
 const add=(item:HomeActionItem)=>{if(item.target!==context.primaryTarget&&!rows.some(r=>r.target===item.target))rows.push(item);};
 const own=ownedWellness(context.ownerId,wellness);
 const feed=context.notifications;
 const updates=feed?.ownerId===context.ownerId&&feed.enabled&&!feed.quiet&&Array.isArray(feed.items)?feed.items:[];
 const threads=messages?.ownerId===context.ownerId&&Array.isArray(messages.threads)?messages.threads.filter(t=>t.clientId===context.ownerId&&Number.isSafeInteger(t.unread)&&t.unread>0):null;
 const unread=threads?.reduce((n,t)=>n+t.unread,0)??null;
 if(unread!==null&&unread>0)add({kind:'messages',target:'messages',count:unread,trainingChannel:threads!.every(t=>t.channel==='training')});
 // Current inbox state is not a notification; the other prompts respect the existing notification preferences.
 if(!context.blocked&&hasPendingHomeProgram(context.ownerId,feed))add({kind:'program',target:'care'});
 const appointment=updates.filter(i=>notificationKind(i)==='appointment'&&i.section==='appointments'&&i.at&&Number.isFinite(Date.parse(i.at))&&Date.parse(i.at)>=now.getTime()&&Date.parse(i.at)<=now.getTime()+86400000).sort((a,b)=>Date.parse(a.at!)-Date.parse(b.at!))[0];
 if(appointment)add({kind:'appointment',target:'appointments',at:appointment.at});
 if(updates.some(i=>notificationKind(i)==='checkin'&&i.section==='care'))add({kind:'checkin',target:'care'});
 const activeEpisode=own?.records.some(r=>r.kind==='episode'&&r.data.status==='active');
 // Only show a rehabilitation prompt for a known active episode or an existing authorized tracking reminder.
 if(activeEpisode||updates.some(i=>notificationKind(i)==='rom'&&i.section==='recovery'))add({kind:'recovery',target:'recovery'});
 if(context.canTrain&&!context.active&&!context.blocked&&own&&own.today===today)add({kind:'readiness',target:'readiness',reported:own.records.some(r=>r.kind==='readiness'&&r.day===today)});
 return rows;
}
export type HomeWeeklyReport={ownerId?:string;self?:boolean;week?:string;smart?:{week:string;workouts:number;planned:number|null}};
export function homeWeeklyProgress(report:HomeWeeklyReport|null,ownerId:string,week:string){
 const s=report?.smart;
 if(report?.ownerId!==ownerId||report.self!==true||report.week!==week||s?.week!==week||!Number.isSafeInteger(s.workouts)||s.workouts<0||s.planned!==null&&(!Number.isSafeInteger(s.planned)||s.planned<0))return null;
 return {completed:s.workouts,planned:s.planned};
}
