import {careStore,type CareConfig} from './care-store.ts';
import {careConnectionGuard,combineCareGuards} from './care-write-guard.ts';
import {healthConsentGuard} from './consent-server.ts';
import {programAuthorGuard} from './program-author.ts';
import {workspaceClientGuard,workspaceAssignmentGuard,workspaceProgramId} from './coach-workspace-guard.ts';
import {trainingAccess,assignedPlan} from './training-access.ts';
import {trainingSessionFromRow} from './training-store.ts';
import {israelDateStart} from './retrospective-workout.ts';
import {shiftCalendarDay,type CalendarEntry} from './training-calendar.ts';
import {workoutDayId} from './workout-days.ts';
import {TrainingError,type PlanItem} from './training.ts';
import {validId,textField} from './care.ts';
import {isStaff,type StaffIdentity} from './staff.ts';
import {buildSmartReport,reportWindows,reportMetrics,type SmartReport,type ReportWindow} from './smart-reports.ts';
import type {WellnessRecord} from './wellness.ts';
import type {PersonalGoal} from './smart-goals.ts';
type Guard={sql:string;args:(string|number)[]};
type Context={clientId?:string;workspaceId?:string;period:unknown;anchor:unknown;kind:unknown;metrics:unknown};
type WellnessRow={id:string;kind:WellnessRecord['kind'];slot:string;day:string;content_json:string;version:number;updated_at:string;author_name:string};
type CalendarRow={id:string;day:string;kind:'workout'|'rest';day_id:string|null;plan_mode:'self'|'coached';program_id:string|null;reminder:number;version:number};
type GoalRow={id:string;author_id:string;owner_id:string;program_id:string|null;kind:PersonalGoal['kind'];selector_json:string;target:number;start_day:string;end_day:string;status:PersonalGoal['status'];version:number};
const deletion=(owner:string):Guard=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[owner]});
const wellnessRecord=(r:WellnessRow):WellnessRecord=>({id:r.id,kind:r.kind,slot:r.slot,day:r.day,data:JSON.parse(r.content_json),version:r.version,updatedAt:r.updated_at,authorName:r.author_name});
const decodeCalendar=(r:CalendarRow):CalendarEntry=>({id:r.id,day:r.day,kind:r.kind,dayId:r.day_id,planMode:r.plan_mode,programId:r.program_id,reminder:false,version:r.version});
export function smartReportStore(db:D1Database,config:CareConfig={}){
 async function requireGate(g:Guard){if(!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed)throw new TrainingError('הרשאות הדוח השתנו. רעננו.',403);}
 async function report(u:StaffIdentity,c:Context,now=new Date()):Promise<SmartReport>{
  const {kind,metrics}=reportMetrics(c.kind,c.metrics),ranges=reportWindows(c.period,c.anchor,now),owner=c.clientId?textField(c.clientId,'מתאמן',200,1):u.userId,staff=owner!==u.userId,workspace=c.workspaceId?validId(c.workspaceId):'';
  if(!staff&&(c.clientId||workspace))throw new TrainingError('הקשר דוח לא תקין.');
  let gate=combineCareGuards(healthConsentGuard(owner),deletion(owner)),scope:SmartReport['scope']='personal',programId:string|null=null,plan:PlanItem[]=[];
  if(staff){
   if(isStaff(u,config.operationsEmails))throw new TrainingError('נדרשת הרשאה לדוח.',403);
   gate=combineCareGuards(gate,deletion(u.userId));
   const care=careStore(db,config);
   if(kind==='rehab'){
    if(workspace)throw new TrainingError('דוח שיקום זמין לבעל התיק ולרופא מורשה בלבד.',403);
    const a=await care.authorize(u,owner);if(!a.medical||!a.staff)throw new TrainingError('נדרשת הרשאה רפואית.',403);
    gate=combineCareGuards(gate,careConnectionGuard({clientId:owner,email:a.staff.email,role:'clinician',grant:'medical_access'},config));scope='clinical';
   }else{
    if(metrics.some(m=>m==='cardio'||m==='recovery'))throw new TrainingError('דוח המאמן מוגבל למדדי התוכנית המשויכת.',403);
    const access=await trainingAccess(db,owner,config);programId=access.programId;if(!programId)throw new TrainingError('נדרשת תוכנית פעילה ששויכה על ידך.',403);
    if(workspace){
     if(!workspaceProgramId(programId))throw new TrainingError('התוכנית אינה משויכת לסביבת המאמן.',403);
     gate=combineCareGuards(gate,workspaceClientGuard(u.userId,workspace,owner),workspaceAssignmentGuard(owner,programId),{sql:'EXISTS(SELECT 1 FROM workspace_programs WHERE id=? AND client_id=? AND workspace_id=?)',args:[programId,owner,workspace]});
    }else{
     const a=await care.authorize(u,owner);if(!a.program||!a.staff)throw new TrainingError('נדרשת הרשאת מאמן.',403);
     const author=programAuthorGuard(config);
     gate=combineCareGuards(gate,{sql:`EXISTS(SELECT 1 FROM training_access a JOIN care_programs p ON p.id=a.program_id AND p.client_id=a.user_id JOIN care_connections c ON c.client_id=p.client_id AND c.staff_email=p.author_email LEFT JOIN care_staff s ON s.email=p.author_email WHERE a.user_id=? AND a.mode='coached' AND p.id=? AND p.author_email=? AND p.applied_at IS NOT NULL AND c.active=1 AND c.scope='care' AND ${author.sql})`,args:[owner,programId,a.staff.email,...author.args]});
    }
    await requireGate(gate);const p=await assignedPlan(db,owner,programId,config);if(!p)throw new TrainingError('התוכנית השתנתה.',403);plan=JSON.parse(p.items_json);scope='coached';
   }
  }
  await requireGate(gate);
  async function sessions(w:Pick<ReportWindow,'start'|'end'>,limit=1000){
   const next=shiftCalendarDay(w.end,1),rows=(await db.prepare(`SELECT * FROM training_sessions WHERE owner_id=? AND status='completed' ${scope==='coached'?"AND plan_mode='coached' AND program_id=?":''} AND ((retrospective_json IS NOT NULL AND json_extract(retrospective_json,'$.date')>=? AND json_extract(retrospective_json,'$.date')<?) OR (retrospective_json IS NULL AND finished_at>=? AND finished_at<?)) ORDER BY started_at,id LIMIT ?`).bind(owner,...(scope==='coached'?[programId!]:[]),w.start,next,israelDateStart(w.start),israelDateStart(next),limit+1).all<Parameters<typeof trainingSessionFromRow>[0]>()).results;
   const saved=rows.slice(0,limit).map(trainingSessionFromRow);
   return {rows:scope==='coached'?saved.filter(s=>s.retrospective?.source!=='free').map(s=>({...s,items:s.items.filter(i=>!i.cardio&&!i.exerciseId.startsWith('cardio:')),retrospective:s.retrospective?{...s.retrospective,prescription:s.retrospective.prescription?.filter(i=>!i.cardio&&!i.exerciseId.startsWith('cardio:'))??[]}:null})):saved,partial:rows.length>limit};
  }
  async function wellness(w:Pick<ReportWindow,'start'|'end'>,type:'rehab'|'readiness',limit=2000){
   const rows=(await db.prepare('SELECT id,kind,slot,day,content_json,version,updated_at,author_name FROM wellness_records WHERE client_id=? AND kind=? AND day BETWEEN ? AND ? ORDER BY day,id LIMIT ?').bind(owner,type,w.start,w.end,limit+1).all<WellnessRow>()).results;
   return {rows:rows.slice(0,limit).map(wellnessRecord),partial:rows.length>limit};
  }
  const needTraining=metrics.some(m=>['attendance','strength','cardio'].includes(m)),needWellness=metrics.includes('recovery')||metrics.includes('rehab'),type=kind==='rehab'?'rehab':'readiness';
  const blank={rows:[],partial:false},[s1,s2,w1,w2]=await Promise.all([needTraining?sessions(ranges.current):blank,needTraining?sessions(ranges.previous):blank,needWellness?wellness(ranges.current,type):blank,needWellness?wellness(ranges.previous,type):blank]);
  let calendar:CalendarEntry[]=[];
  if(metrics.includes('attendance')){
   const rows=(await db.prepare(`SELECT id,day,kind,day_id,plan_mode,program_id,version FROM training_calendar_entries WHERE owner_id=? AND day BETWEEN ? AND ? AND kind='workout' ${scope==='coached'?"AND plan_mode='coached' AND program_id=?":''}`).bind(owner,ranges.previous.start,ranges.current.end,...(scope==='coached'?[programId!]:[])).all<CalendarRow>()).results;
   const strengthSlots=new Set(plan.filter(i=>!i.cardio&&!i.exerciseId.startsWith('cardio:')).map(workoutDayId));
   calendar=rows.filter(r=>scope!=='coached'||r.day_id!==null&&strengthSlots.has(r.day_id)).map(decodeCalendar);
  }
  let goalDefinitions:PersonalGoal[]=[],goalSessions:Awaited<ReturnType<typeof sessions>>={rows:[],partial:false},goalRecords:Awaited<ReturnType<typeof wellness>>={rows:[],partial:false},goalPartial=false;
  if(metrics.includes('goals')){
   const rows=(await db.prepare(`SELECT id,author_id,owner_id,program_id,kind,selector_json,target,start_day,end_day,status,version FROM personal_goals WHERE owner_id=? AND status='active' AND start_day<=? AND end_day>=? AND created_at<? AND updated_at<? ${scope==='coached'?'AND author_id=? AND workspace_id=? AND program_id=?':''} ORDER BY id LIMIT 21`).bind(owner,ranges.current.end,ranges.current.start,israelDateStart(shiftCalendarDay(ranges.current.end,1)),israelDateStart(shiftCalendarDay(ranges.current.end,1)),...(scope==='coached'?[u.userId,workspace,programId!]:[])).all<GoalRow>()).results;
   goalDefinitions=rows.slice(0,20).map(r=>({id:r.id,kind:r.kind,selector:JSON.parse(r.selector_json),target:r.target,startDay:r.start_day,endDay:r.end_day,status:r.status,version:r.version,shared:r.author_id!==r.owner_id,programId:r.program_id,shareAvailable:false}));
   if(goalDefinitions.length){const start=goalDefinitions.map(g=>g.startDay).sort()[0],w={start,end:ranges.current.end};if(goalDefinitions.some(g=>g.kind!=='rom'))goalSessions=await sessions(w,1500);if(scope==='personal'&&goalDefinitions.some(g=>g.kind==='rom'))goalRecords=await wellness(w,'rehab',2000);}
   goalPartial=rows.length>20||goalSessions.partial||goalRecords.partial;
  }
  const result=buildSmartReport({sessions:[...s1.rows,...s2.rows],wellness:[...w1.rows,...w2.rows],calendar,partialTraining:s1.partial||s2.partial,partialWellness:w1.partial||w2.partial},{ownerId:owner,viewerId:u.userId,kind,scope,period:ranges.period,anchor:ranges.anchor,current:ranges.current,previous:ranges.previous,metrics,generatedAt:now.toISOString()},ranges.today,goalDefinitions,goalSessions.rows,goalRecords.rows,goalPartial);
  await requireGate(gate);return result;
 }
 return {report};
}
