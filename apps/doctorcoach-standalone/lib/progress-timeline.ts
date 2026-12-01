import {performedCardioSeconds,reportedCardioMinutes} from './cardio.ts';
import type {TrainingFeed} from './training.ts';
import type {MedicalTimelineRecord} from './medical-timeline.ts';
import type {ReturnPlanRevision,WellnessRecord} from './wellness.ts';
import {israelDay,duringPain} from './workout-context.ts';
export type ProgressCategory='training'|'nutrition'|'recovery'|'readiness'|'medical'|'documents'|'visits';
export type ProgressEvent={id:string;day:string;category:ProgressCategory;title:string;details:string[];destination:'history'|'nutrition'|'recovery'|'readiness'|'passport'|'appointment'|'return';at?:string;recordId?:string;medicalKind?:MedicalTimelineRecord['kind'];titleEn?:string;detailsEn?:string[]};
const number=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value:null;
const measurement=(label:string,value:unknown,unit:string)=>number(value)===null?null:`${label}: ${value}${unit}`;
const compact=(values:(string|null)[])=>values.filter((v):v is string=>v!==null);
export function progressTimeline(feed:TrainingFeed,records:WellnessRecord[]):ProgressEvent[]{
 const events:ProgressEvent[]=[];
 for(const s of feed.history){
  if(s.status!=='completed')continue;
  const at=s.finishedAt??s.startedAt;if(!Number.isFinite(Date.parse(at)))continue;
  const cardio=s.items.filter(i=>i.cardio&&i.cardioResult?.status==='completed');
  events.push({id:'workout:'+s.id,day:israelDay(at),category:'training',title:'אימון הושלם',destination:'history',details:compact([
   s.plannedSets?`${s.completedSets} מתוך ${s.plannedSets} סטים`:null,cardio.length?`${cardio.length} פעילויות אירובי · ${reportedCardioMinutes(cardio)===null?'משך לא דווח':Math.round(reportedCardioMinutes(cardio)!*10)/10+' דקות'}`:null,measurement('כאב לפני',s.before,'/10'),measurement('כאב במהלך — הגבוה שדווח',duringPain(s.items),'/10'),measurement('כאב אחרי',s.after,'/10'),
  ])});
  if(s.followup)events.push({id:'followup:'+s.id,day:s.followup.day,category:'recovery',title:'דיווח למחרת האימון',destination:'history',details:[`כאב: ${s.followup.pain}/10`,`האימון: ${israelDay(at)}`]});
 }
 // Only the already-authorized response is accepted. Never infer private data
 // from summary fields or include free text, clinical notes, plans or assessments.
 for(const r of records){const d=r.data;
  if(r.kind==='daily')events.push({id:'wellness:'+r.id,day:r.day,category:'nutrition',title:'תזונה ומדידות',destination:'nutrition',details:compact([measurement('משקל גוף',d.weight,' ק״ג'),measurement('התמדה בתזונה',d.adherence,'/10'),measurement('היקף מותניים',d.waist,' ס״מ'),measurement('היקף אגן',d.hip,' ס״מ')])});
  if(r.kind==='rehab')events.push({id:'wellness:'+r.id,day:r.day,category:'recovery',title:`${d.region} · ${d.side} · ${d.motion}`,destination:'recovery',details:compact([String(d.response),measurement('כאב',d.pain,'/10'),measurement('טווח תנועה',d.rom,'°'),measurement('תפקוד',d.functionScore,'/10')])});
  if(r.kind==='readiness')events.push({id:'wellness:'+r.id,day:r.day,category:'readiness',title:'מוכנות לאימון',destination:'readiness',details:compact([measurement('שינה',d.sleep,' שעות'),measurement('אנרגיה',d.energy,'/10'),measurement('עומס מורגש',d.stress,'/10')])});
 }
 return [...new Map(events.map(e=>[e.id,e])).values()].sort((a,b)=>b.day.localeCompare(a.day)||a.id.localeCompare(b.id));
}
export function filterProgress(events:ProgressEvent[],category:ProgressCategory|'all',from:string,to:string){return events.filter(e=>(category==='all'||e.category===category)&&(!from||e.day>=from)&&(!to||e.day<=to));}

const visitStates:Record<string,[string,string]>={requested:['בקשה לתור','Appointment requested'],scheduled:['תור רפואי שנקבע','Medical visit scheduled'],completed:['ייעוץ רפואי שבוצע','Completed medical visit'],followup:['ייעוץ שסומן למעקב','Visit marked for follow-up'],cancel_requested:['בקשת ביטול תור','Cancellation requested'],cancelled:['תור שבוטל','Appointment cancelled'],no_show:['תור שלא התקיים','Appointment not attended']};
export function combinedProgressTimeline(feed:TrainingFeed,records:WellnessRecord[],clinical:MedicalTimelineRecord[]=[],returnHistory:ReturnPlanRevision[]=[]):ProgressEvent[]{
 const events=progressTimeline(feed,records);
 for(const item of clinical){
  if(!Number.isFinite(Date.parse(item.at)))continue;
  let title:[string,string],category:ProgressCategory='medical',destination:ProgressEvent['destination']='passport';
  switch(item.kind){
   case 'consultation_summary':title=['סיכום ייעוץ רפואי שותף','Medical consultation summary shared'];category='visits';destination='appointment';break;
   case 'visit':title=visitStates[item.state]??['תור רפואי מתועד','Recorded medical visit'];category='visits';destination='appointment';break;
   case 'document_upload':title=['מסמך רפואי הועלה','Medical document uploaded'];category='documents';break;
   case 'document_review':title=item.state==='reviewed'?['מסמך רפואי נבדק','Medical document reviewed']:['מסמך רפואי סומן בבדיקה','Medical document marked in review'];category='documents';break;
   case 'recommendation':title=['המלצה רפואית שותפה','Medical recommendation shared'];break;
   case 'review_request':title=['בקשת בדיקה רפואית נפתחה','Medical review requested'];break;
   case 'review_response':title=['רשומת בדיקה רפואית עודכנה','Medical review record updated'];break;
   case 'background':title=['עודכן שאלון ההיכרות','Intake questionnaire updated'];break;
   case 'injury':title=['תיעוד פציעה עודכן','Injury record updated'];break;
   default:continue;
  }
  const details=[item.label,item.actor].filter(Boolean);
  events.push({id:item.id,day:israelDay(item.at),at:item.at,category,title:title[0],titleEn:title[1],details,detailsEn:details,destination,recordId:item.recordId,medicalKind:item.kind});
 }
 // Use only revisions already projected by the authorized wellness API. A restored
 // baseline is a documented snapshot, not evidence that a plan was created then.
 for(const r of returnHistory){
  if(!Number.isFinite(Date.parse(r.updatedAt)))continue;
  const details=[typeof r.data.stage==='string'?r.data.stage:''].filter(Boolean);
  events.push({id:'return-revision:'+r.id,day:israelDay(r.updatedAt),at:r.updatedAt,category:'recovery',title:r.baseline?'גרסת שיקום מתועדת':'תוכנית השיקום עודכנה',titleEn:r.baseline?'Recorded rehabilitation plan version':'Rehabilitation plan updated',details,destination:'return',recordId:typeof r.data.episodeId==='string'&&r.data.episodeId!=='current'?r.data.episodeId:undefined});
 }
 return [...new Map(events.map(e=>[e.id,e])).values()].sort((a,b)=>b.day.localeCompare(a.day)||(b.at??'').localeCompare(a.at??'')||a.id.localeCompare(b.id));
}
