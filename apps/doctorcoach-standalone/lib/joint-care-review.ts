import {inputRecord,textField} from './care.ts';
import {calendarDate,shiftCalendarDay} from './training-calendar.ts';
import {TrainingError} from './training.ts';
export type ReviewRole='physician'|'dietitian'|'patient';
export type ReviewState='pending'|'shared'|'published'|'declined'|'revoked'|'cancelled';
export type JointReview={id:string;author:Exclude<ReviewRole,'patient'>;title:string;periodFrom:string;periodTo:string;meetingDay:string|null;nextReviewDay:string|null;summary:string;nextSteps:string;state:ReviewState;currentPair:boolean;version:number;createdAt:string;updatedAt:string;consentAt:string|null;reviewer:Exclude<ReviewRole,'patient'>|null;reviewedAt:string|null;closedAt:string|null};
export type JointReviewBundle={viewer:ReviewRole|'setup-pending';available:boolean;items:JointReview[];limited:boolean;today:string;offset:number};
export function parseJointReview(value:unknown,today:string){
 const p=inputRecord(value),allowed=new Set(['action','id','confirmed','title','periodFrom','periodTo','meetingDay','nextReviewDay','summary','nextSteps']);
 if(Object.keys(p).some(k=>!allowed.has(k)))throw new TrainingError('שדה לא נתמך.');
 const title=textField(p.title,'כותרת',180,2),summary=textField(p.summary,'סיכום מקצועי',3000,2),nextSteps=textField(p.nextSteps??'','נושאים למעקב',2000,0),periodFrom=calendarDate(p.periodFrom),periodTo=calendarDate(p.periodTo);
 const optional=(v:unknown)=>v===undefined||v===null||v===''?null:calendarDate(v);
 const meetingDay=optional(p.meetingDay),nextReviewDay=optional(p.nextReviewDay);
 if(periodFrom>'9999-12-31'||periodFrom<'1900-01-01'||periodFrom>periodTo||periodTo>today||periodFrom<shiftCalendarDay(periodTo,-365)||meetingDay&&(meetingDay<periodFrom||meetingDay>periodTo)||nextReviewDay&&(nextReviewDay<today||nextReviewDay>shiftCalendarDay(today,365)))throw new TrainingError('בחרו תקופת מעקב תקינה, תאריך מפגש בתקופה ומועד מעקב עתידי עד שנה.');
 return {title,summary,nextSteps,periodFrom,periodTo,meetingDay,nextReviewDay};
}
