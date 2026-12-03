import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {configuredDietitian} from './nutrition-exchanges-store.ts';
import {careConnectionGuard,combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {TrainingError} from './training.ts';
import {inputRecord,integerField,textField,validId} from './care.ts';
import {todayIsrael} from './wellness.ts';
import {calendarDate,shiftCalendarDay} from './training-calendar.ts';
import {israelAppointmentTime} from './appointments.ts';
import {journalPredicate,journalTextKeys,journalAppetites,type JournalEntry,type JournalReview,type JournalContext,type NutritionJournalBundle} from './nutrition-journal.ts';
type Config=CareConfig&{liorEmail?:string};
const notDeleted=(id:string)=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[id]});
const denied=()=>new TrainingError('אין הרשאה ליומן התזונתי.',403);
export function nutritionJournalStore(db:D1Database,config:Config={}){
 const diet=configuredDietitian(config);
 const role=(u:StaffIdentity,c:string)=>u.userId===c?'patient' as const:diet&&u.email.toLowerCase()===diet?'dietitian' as const:null;
 const guard=(u:StaffIdentity,c:string)=>diet?combineCareGuards(notDeleted(c),notDeleted(u.userId),healthConsentGuard(c),staffRoleGuard(diet,'dietitian',config),nutritionCredentialGuard(diet),careConnectionGuard({clientId:c,email:diet,role:'dietitian',grant:'nutrition_access'},config),{sql:'EXISTS(SELECT 1 FROM care_profiles WHERE user_id=?)',args:[c]}):{sql:'0=1',args:[] as string[]};
 async function allowed(g:{sql:string;args:(string|number)[]}){return !!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;}
 function range(from?:string,to?:string){
  const today=todayIsrael(),a=from===undefined?shiftCalendarDay(today,-29):calendarDate(from),b=to===undefined?today:calendarDate(to);
  if(a>b||b>today||a<shiftCalendarDay(b,-89)||a<'2000-01-01')throw new TrainingError('יש לבחור תקופה של עד 90 ימים, עד היום.');
  return {today,from:a,to:b};
 }
 async function list(u:StaffIdentity,c:string,from?:string,to?:string):Promise<NutritionJournalBundle>{
  const viewer=role(u,c);if(!viewer||!await allowed(notDeleted(u.userId)))throw denied();
  const r=range(from,to),g=guard(u,c),self=viewer==='patient',gate=self?notDeleted(c):g;
  const empty:NutritionJournalBundle={viewer,...r,available:false,canReview:false,entries:[],reviews:[],context:[],reviewHistoryLimited:false};
  if(!self&&!await allowed(g))return empty;
  const [entries,reviews]=await Promise.all([
   db.prepare(`SELECT w.id,w.day,w.version,w.content_json AS content,
    EXISTS(SELECT 1 FROM nutrition_journal_reviews j WHERE j.client_id=w.client_id AND j.record_id=w.id AND j.record_version=w.version ${self?'':'AND j.dietitian_email=?'}) AS reviewed
    FROM wellness_records w WHERE w.client_id=? AND w.kind='daily' AND w.day BETWEEN ? AND ? AND ${journalPredicate('w')} AND (${gate.sql}) ORDER BY w.day DESC LIMIT 90`)
    .bind(...(self?[]:[diet!]),c,r.from,r.to,...gate.args).all<{id:string;day:string;version:number;content:string;reviewed:number}>(),
   db.prepare(`SELECT id,record_id AS recordId,record_version AS recordVersion,day,note,created_at AS createdAt FROM nutrition_journal_reviews WHERE client_id=? AND day BETWEEN ? AND ? ${self?'':'AND dietitian_email=?'} AND (${gate.sql}) ORDER BY day DESC,created_at DESC,id LIMIT 201`)
    .bind(c,r.from,r.to,...(self?[]:[diet!]),...gate.args).all<JournalReview>(),
  ]);
  // Private training/recovery context is never supplied to staff by this endpoint.
  const context:JournalContext[]=[];
  if(self){
   const readiness=await db.prepare("SELECT day,content_json AS content FROM wellness_records WHERE client_id=? AND kind='readiness' AND day BETWEEN ? AND ? AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?) ORDER BY day").bind(c,r.from,r.to,c).all<{day:string;content:string}>();
   const workouts=await db.prepare("SELECT finished_at AS finishedAt FROM training_sessions WHERE owner_id=? AND status='completed' AND julianday(finished_at)>=julianday(?) AND julianday(finished_at)<julianday(?) AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)").bind(c,israelAppointmentTime(r.from+'T00:00'),israelAppointmentTime(shiftCalendarDay(r.to,1)+'T00:00'),c).all<{finishedAt:string}>();
   const map=new Map<string,JournalContext>(),get=(day:string)=>{if(!map.has(day))map.set(day,{day,completedWorkouts:0,sleep:null,energy:null});return map.get(day)!;};
   for(const row of readiness.results){const d=JSON.parse(row.content),x=get(row.day);x.sleep=typeof d.sleep==='number'&&Number.isFinite(d.sleep)?d.sleep:null;x.energy=typeof d.energy==='number'&&Number.isFinite(d.energy)?d.energy:null;}
   const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'});
   for(const row of workouts.results){const d=new Date(row.finishedAt);if(Number.isFinite(d.getTime()))get(fmt.format(d)).completedWorkouts++;}
   context.push(...[...map.values()].sort((a,b)=>b.day.localeCompare(a.day)));
  }
  if(!await allowed(notDeleted(u.userId)))throw denied();
  if(!self&&!await allowed(g))return empty;
  return {...empty,available:true,canReview:!self,context,reviewHistoryLimited:reviews.results.length>200,reviews:reviews.results.slice(0,200),entries:entries.results.map(row=>{
   const data=JSON.parse(row.content),entry:JournalEntry={id:row.id,day:row.day,version:row.version,reviewed:!!row.reviewed};
   for(const key of journalTextKeys)if(typeof data[key]==='string'&&data[key].trim())entry[key]=data[key];
   if(journalAppetites.some(k=>k===data.appetiteDaily))entry.appetiteDaily=data.appetiteDaily;
   if(data.dayType==='training'||data.dayType==='rest')entry.dayType=data.dayType;
   return entry;
  })};
 }
 return {list,async review(u:StaffIdentity,c:string,payload:unknown,from?:string,to?:string){
  if(role(u,c)!=='dietitian'||!diet)throw denied();const g=guard(u,c);if(!await allowed(g))throw denied();
  const r=range(from,to),p=inputRecord(payload),id=validId(p.id),recordId=validId(p.recordId),version=integerField(p.recordVersion,'גרסת יומן',1,1000000),note=textField(p.note,'משוב מקצועי',2000,2);
  if(p.confirmed!==true)throw new TrainingError('נדרש אישור מפורש של הדיאטן.');
  // The record version, current authorization and qualification are checked in the write itself.
  const row=await db.prepare(`INSERT INTO nutrition_journal_reviews(id,client_id,dietitian_email,reviewer_id,record_id,record_version,day,note,created_at)
   SELECT ?,?,?,?,?,w.version,w.day,?,? FROM wellness_records w WHERE w.id=? AND w.client_id=? AND w.kind='daily' AND w.version=? AND w.day BETWEEN ? AND ? AND ${journalPredicate('w')} AND (${g.sql})
   ON CONFLICT DO NOTHING RETURNING id`).bind(id,c,diet,u.userId,recordId,note,new Date().toISOString(),recordId,c,version,r.from,r.to,...g.args).first();
  if(!row)throw new TrainingError('היומן, המענה או ההרשאה השתנו. רעננו לפני בדיקה נוספת.',409);
  return list(u,c,from,to);
 }};
}
