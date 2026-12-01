import {traineeNextStep} from './trainee-next-step.ts';
import {isOnboardingCarePath,type OnboardingData} from './intake.ts';
import type {TrainingAccess} from './training-access.ts';
export type WeekTask='profile'|'connection'|'program'|'workout'|'tour';
export type WeekAction='onboarding'|'care'|'membership'|'plan'|'workout'|'messages'|'tour'|'contact';
export type WeekJourney={path:'setup'|'patient'|'independent'|'unsure';day:number|null;tasks:{id:WeekTask;done:boolean}[];done:number;total:number;complete:boolean;blocked:boolean;action:WeekAction|null;tourDone:boolean};
export function firstWeekJourney(input:{ownerId:string|undefined;data:OnboardingData;access:TrainingAccess;planCount:number;active:boolean;completedWorkouts:number;now:number}):WeekJourney|null{
 const {ownerId,data,access,planCount,active,completedWorkouts,now}=input,record=data.firstWeek;
 if(!ownerId||record?.ownerId!==ownerId||typeof record.careConnected!=='boolean')return null;
 const state=traineeNextStep({onboarding:data,access,planCount,active,completedWorkouts});
 const chosen=data.intake?.answers?.care_path;
 // A historical completed profile without a selected journey is not a new account.
 if(state.profile&&!isOnboardingCarePath(chosen))return null;
 const path=isOnboardingCarePath(chosen)?chosen:'setup';
 const start=record.startedAt===null?NaN:Date.parse(record.startedAt);
 const elapsed=Number.isFinite(start)&&now>=start?Math.floor((now-start)/86400000):null;
 const day=elapsed!==null&&elapsed<7?elapsed+1:null;
 const tourDone=state.profile&&data.intake?.tourCompleted===true;
 const tasks:WeekJourney['tasks']=[{id:'profile',done:state.profile}];
 if(path==='patient')tasks.push({id:'connection',done:state.profile&&record.careConnected});
 if(path==='independent')tasks.push({id:'program',done:state.profile&&state.program},{id:'workout',done:state.firstWorkout});
 if(path==='unsure')tasks.push({id:'tour',done:tourDone});
 const done=tasks.filter(t=>t.done).length,total=tasks.length;
 // Completed journeys disappear after the first week. A returning exerciser with saved workouts is not a new trainee just because a program was removed.
 const complete=state.profile&&(path==='patient'?record.careConnected:path==='independent'?state.program&&state.firstWorkout:path==='unsure'?tourDone:false);
 if(day===null&&(complete||path==='independent'&&state.profile&&state.firstWorkout))return null;
 let action:WeekAction|null=null;
 if(data.trainingBlocked)action='messages';
 else if(!state.profile)action='onboarding';
 else if(!complete){
  if(path==='patient')action='care';
  else if(path==='unsure')action='tour';
  else if(path==='independent')action=state.next==='resume'?'workout':state.next==='access'?'membership':state.next==='waiting'?'contact':'plan';
 }
 return {path,day,tasks,done,total,complete,blocked:data.trainingBlocked,action,tourDone};
}
