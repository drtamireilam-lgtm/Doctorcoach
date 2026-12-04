import {TrainingError} from './training.ts';
import {inputRecord,textField} from './care.ts';
import {calendarDate} from './training-calendar.ts';
import {planGoals,type PlanGoal} from './personal-nutrition-plan.ts';
export const followupKinds=['read','question','change','checkin'] as const;
export type FollowupKind=typeof followupKinds[number];
export const followupExperiences=['comfortable','mixed','difficult','not-reported'] as const;
export type FollowupExperience=typeof followupExperiences[number];
export const followupKindCopy:Record<FollowupKind,{he:string;en:string}>={read:{he:'קראתי את התוכנית',en:'I read the plan'},question:{he:'שאלה על התוכנית',en:'Question about the plan'},change:{he:'בקשת התאמה',en:'Adjustment request'},checkin:{he:'משוב על יעד אישי',en:'Personal goal check-in'}};
export const experienceCopy:Record<FollowupExperience,{he:string;en:string}>={comfortable:{he:'נוח לי',en:'Comfortable'},mixed:{he:'משתנה',en:'Mixed'},difficult:{he:'יש קושי',en:'Difficult'},'not-reported':{he:'לא צוין',en:'Not reported'}};
export type PlanFollowup={id:string;planId:string;planRevision:number;kind:FollowupKind;goal:PlanGoal|null;experience:FollowupExperience|null;note:string;state:'pending'|'reviewed'|'withdrawn';version:number;createdAt:string;reviewedAt:string|null;response:string|null};
export type PlanFollowupBundle={viewer:'patient'|'dietitian';available:boolean;active:{id:string;revision:number;goals:PlanGoal[];followupDay:string|null}|null;items:PlanFollowup[];limited:boolean;offset:number;today:string};
export function parsePlanFollowup(value:unknown){
 const p=inputRecord(value),kind=followupKinds.find(k=>k===p.kind);if(!kind)throw new TrainingError('בחרו סוג משוב.');
 const note=textField(p.note??'','הערה',2000,kind==='question'||kind==='change'?2:0);
 const goal=kind==='checkin'?planGoals.find(k=>k===p.goal):null;
 const experience=kind==='checkin'?followupExperiences.find(k=>k===p.experience):null;
 if(kind==='checkin'&&(!goal||!experience))throw new TrainingError('בחרו יעד ותחושה כפי שדווחו.');
 if(kind==='read'&&note)throw new TrainingError('אישור קריאה אינו משוב חופשי.');
 return {kind,note,goal:goal??null,experience:experience??null};
}
export type LabRecord={id:string;analyte:string;day:string;numericValue:number|null;textValue:string|null;unit:string;sourceNote:string;state:'pending'|'reviewed'|'withdrawn';version:number;createdAt:string;reviewNote:string|null;reviewedAt:string|null};
export type LabBundle={viewer:'patient'|'physician';items:LabRecord[];limited:boolean;offset:number;today:string};
export type LabQueue={items:{clientId:string;clientName:string;pending:number;latestDay:string}[];limited:boolean;today:string};
export function parseLabRecord(value:unknown,today:string){
 const p=inputRecord(value),analyte=textField(p.analyte,'שם הבדיקה כפי שמופיע בדוח',100,1),day=calendarDate(p.day),unit=textField(p.unit??'','יחידה כפי שמופיעה בדוח',50,0),sourceNote=textField(p.sourceNote??'','מקור או הערה',500,0);
 if(day>today||day<'1900-01-01')throw new TrainingError('בחרו תאריך בדיקה תקין שאינו בעתיד.');
 if(p.kind==='numeric'){if(typeof p.value!=='number'||!Number.isFinite(p.value)||Math.abs(p.value)>1e12||!unit)throw new TrainingError('יש להזין תוצאה מספרית סופית עם יחידה.');return {analyte,day,unit,sourceNote,numericValue:p.value,textValue:null};}
 if(p.kind==='text')return {analyte,day,unit,sourceNote,numericValue:null,textValue:textField(p.value,'תוצאה כפי שנרשמה',300,1)};
 throw new TrainingError('בחרו סוג תוצאה.');
}
export function labSeries(rows:readonly LabRecord[]){
 const map=new Map<string,{key:string;label:string;unit:string;points:{id:string;day:string;value:number;reviewed:boolean}[]}>();
 for(const x of rows){if(x.state==='withdrawn'||x.numericValue===null||!Number.isFinite(x.numericValue)||!x.unit)continue;
 const key=JSON.stringify([x.analyte.trim().toLocaleLowerCase(),x.unit.trim()]);if(!map.has(key))map.set(key,{key,label:x.analyte,unit:x.unit,points:[]});
 map.get(key)!.points.push({id:x.id,day:x.day,value:x.numericValue,reviewed:x.state==='reviewed'});}
 return [...map.values()].map(x=>({...x,points:x.points.sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id))}));
}
