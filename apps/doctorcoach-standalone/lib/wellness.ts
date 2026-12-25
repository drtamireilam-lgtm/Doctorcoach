import {inputRecord,integerField,textField,validId} from './care.ts';
import {TrainingError} from './training.ts';
import {bodyMetrics} from './body-measurements.ts';
import {nutritionAssessmentFields,nutritionDiaryFields,nutritionReviewFields,nutritionWeeklyFields,nutritionWeeklyOptions} from './nutrition-care-pathway.ts';
import {rehabStages,parseMilestones} from './rehab-journey.ts';
export const recoveryOptionalFields=['sleepQuality','recovery','soreness','fatigue'] as const;
export const bodyRegions=['כתף','מרפק','שורש כף יד','צוואר','גב תחתון','ירך','ברך','קרסול'] as const;
export type WellnessKind='assessment'|'plan'|'daily'|'weekly'|'weeklyReview'|'nutritionObservation'|'nutritionVisit'|'rehab'|'episode'|'return'|'readiness';
export type WellnessRecord={id:string;kind:WellnessKind;slot:string;day:string;data:Record<string,string|number|boolean|null>;version:number;authorName:string;updatedAt:string};
export type ReturnPlanRevision=WellnessRecord&{baseline:boolean};
export type WellnessBundle={viewerId?:string;ownerId?:string;personalPlanRecorded?:boolean;records:WellnessRecord[];returnHistory?:ReturnPlanRevision[];returnHistoryTotal?:number;returnHistoryTotals?:Record<string,number>;self:boolean;canNutrition:boolean;canPlan:boolean;canReturn:boolean;canFollowup?:boolean;canDocumentVisit?:boolean;today:string;summary:{weight:number|null;adherence:number|null;lastDay:string;planUpdatedAt:string|null}|null;nutritionShared:boolean};
export function todayIsrael(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
export function dayField(value:unknown){const day=textField(value,'תאריך',10,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||Number.isNaN(Date.parse(day+'T12:00:00Z'))||new Date(day+'T12:00:00Z').toISOString().slice(0,10)!==day||day>todayIsrael()||day<'2000-01-01')throw new TrainingError('בחרו תאריך תקין שאינו בעתיד.');return day;}
function numberField(v:unknown,label:string,min:number,max:number,required=false):number|null {if((v===null||v===''||v===undefined)&&!required)return null;if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw new TrainingError(`${label}: הזינו מספר בין ${min} ל־${max}.`);return v;}
function pick(v:unknown,label:string,values:readonly string[]){if(typeof v!=='string'||!values.includes(v))throw new TrainingError(`${label}: בחרו ערך מהרשימה.`);return v;}
export function parseWellness(kind:WellnessKind,input:unknown):WellnessRecord['data'] {
 const p=inputRecord(input);const text=(key:string,label:string,max=2000,min=0)=>textField(p[key]??'',label,max,min);const num=(key:string,label:string,min:number,max:number,required=false)=>numberField(p[key],label,min,max,required);
 switch(kind){
 case 'assessment':return {goal:text('goal','מטרת הליווי',1500,2),routine:text('routine','שגרת אכילה'),preferences:text('preferences','העדפות ומגבלות'),allergies:text('allergies','אלרגיות'),history:text('history','רקע תזונתי'),shareTeam:p.shareTeam===true,...Object.fromEntries(nutritionAssessmentFields.filter(key=>p[key]!==undefined).map(key=>[key,text(key,key,1500)]))};
 case 'plan':return {mode:pick(p.mode,'סוג תוכנית',['flexible','macros']),principles:text('principles','עקרונות התוכנית',5000,2),calories:num('calories','קלוריות',500,10000),protein:num('protein','חלבון',0,600),carbs:num('carbs','פחמימות',0,1500),fat:num('fat','שומן',0,500),trainingDay:text('trainingDay','יום אימון'),restDay:text('restDay','יום מנוחה')};
 case 'daily':{
  const measurements=Object.fromEntries(bodyMetrics.filter(m=>['weight','waist','hip'].includes(m.key)||p[m.key]!==undefined).map(m=>[m.key,num(m.key,m.he,m.min,m.max)]));
  const hasMeasurement=Object.values(measurements).some(v=>v!==null);
  const adherence=p.adherence===undefined||p.adherence===null||p.adherence===''?null:integerField(p.adherence,'התמדה בתוכנית',0,10);
  const diary=Object.fromEntries(nutritionDiaryFields.filter(key=>key!=='appetiteDaily'&&p[key]!==undefined).map(key=>[key,text(key,key,1500)]));
  const note=text('note','דיווח תזונה',1500);
  if(!hasMeasurement&&adherence===null&&!note.trim()&&!Object.values(diary).some(v=>v.trim())&&(!p.appetiteDaily||p.appetiteDaily==='not-reported'))throw new TrainingError('יש להזין לפחות מדידה אחת, דיווח התמדה או תיעוד ביומן.');
  const dayType=(p.dayType===undefined||p.dayType===null||p.dayType===''||p.dayType==='unspecified')?null:pick(p.dayType,'סוג יום',['training','rest']);
  const {weight,waist,hip,...extra}=measurements;
  return {weight,waist,hip,adherence,dayType,note,...extra,...diary,...(p.appetiteDaily!==undefined?{appetiteDaily:pick(p.appetiteDaily,'תיאבון',nutritionWeeklyOptions.appetite)}:{})};
 }
 case 'nutritionObservation':return {testName:text('testName','שם הבדיקה כפי שנרשם',120,2),unit:text('unit','יחידות כפי שנרשמו',40,1),value:num('value','תוצאה מספרית',-100000000,100000000,true),context:text('context','הערה או מקור',1500)};
 case 'nutritionVisit':return {summary:text('summary','סיכום הערכה',1500,2),recommendations:text('recommendations','המלצות שתועדו במפגש',1500,2),followup:text('followup','נושאים להמשך מעקב',1500)};
 case 'readiness':return {sleep:num('sleep','שעות שינה',0,24,true),energy:integerField(p.energy,'אנרגיה',0,10),stress:integerField(p.stress,'עומס מורגש',0,10),note:text('note','תחושה היום',1000),...Object.fromEntries(recoveryOptionalFields.filter(key=>p[key]!==undefined).map(key=>[key,p[key]===null||p[key]===''?null:integerField(p[key],'מדד התאוששות',0,10)]))};
 case 'weekly':return {success:text('success','מה עבד השבוע',2000,2),difficulty:text('difficulty','מה היה קשה'),question:text('question','שאלה לדיאטן'),...Object.fromEntries(nutritionWeeklyFields.filter(key=>p[key]!==undefined).map(key=>[key,pick(p[key],key,nutritionWeeklyOptions[key])]))};
 case 'weeklyReview':return {response:text('response','מענה הדיאטן',4000,2),...Object.fromEntries(nutritionReviewFields.filter(key=>p[key]!==undefined).map(key=>[key,text(key,'נושאים למעקב',1500)]))};
 case 'rehab':return {...(p.episodeId?{episodeId:validId(p.episodeId)}:{}),region:pick(p.region,'אזור בגוף',bodyRegions),side:pick(p.side,'צד',['ימין','שמאל','מרכז']),motion:text('motion','תנועה שנמדדה',100,2),pain:integerField(p.pain,'כאב',0,10),rom:num('rom','טווח תנועה במעלות',0,360),functionScore:integerField(p.functionScore,'תפקוד',0,10),response:pick(p.response,'תגובה לאימון',['לפני אימון','אחרי אימון','למחרת','ללא אימון']),note:text('note','הערה',1500)};
 case 'episode':return {label:text('label','שם הפציעה או הבעיה',150,2),region:pick(p.region,'אזור בגוף',bodyRegions),side:pick(p.side,'צד',['ימין','שמאל','מרכז']),status:pick(p.status,'מצב',['active','closed'])};
 case 'return':return {...(p.episodeId?{episodeId:validId(p.episodeId)}:{}),stage:pick(p.stage,'שלב חזרה',rehabStages),goal:text('goal','יעד',1500,2),criteria:text('criteria','תנאים להתקדמות',3000,2),limits:text('limits','מגבלות והנחיות',3000),milestones:parseMilestones(p.milestones)};
 default:throw new TrainingError('סוג רשומה לא מוכר.');
 }
}
