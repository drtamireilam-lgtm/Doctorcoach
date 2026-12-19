import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {careConnectionGuard,combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {nutritionCredentialGuard} from './nutrition-authority.ts';
import {healthConsentGuard} from './consent-server.ts';
import {TrainingError} from './training.ts';
import {inputRecord,integerField,validId,textField} from './care.ts';
import {calendarDate,shiftCalendarDay} from './training-calendar.ts';
import {israelAppointmentTime} from './appointments.ts';
import {todayIsrael} from './wellness.ts';
import type {ClinicalWorkspaceBundle,JointPeriodReport,JointWorkspaceRole,NutritionAppointmentSummary} from './clinical-workspace.ts';
type Config=CareConfig&{liorEmail?:string};
const emails=(v?:string)=>[...new Set((v??'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))];
const deny=()=>new TrainingError('אין הרשאה לסביבת העבודה המשותפת.',403);
const columns='id,title,state,starts_at AS startsAt,ends_at AS endsAt,duration,version';
const notDeleted=(id:string)=>({sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[id]});
export function clinicalWorkspaceStore(db:D1Database,config:Config={}){
 const owners=emails(config.ownerProgramEmails),diets=emails(config.liorEmail),team=owners.length===1&&diets.length===1&&owners[0]!==diets[0]?{physician:owners[0],dietitian:diets[0]}:null;
 const role=(u:StaffIdentity,c:string):JointWorkspaceRole|null=>u.userId===c?'patient':team&&u.email.toLowerCase()===team.physician?'physician':team&&u.email.toLowerCase()===team.dietitian?'dietitian':null;
 const guard=(u:StaffIdentity,c:string)=>team?combineCareGuards(notDeleted(c),notDeleted(u.userId),healthConsentGuard(c),staffRoleGuard(team.physician,'clinician',config),staffRoleGuard(team.dietitian,'dietitian',config),nutritionCredentialGuard(team.dietitian),careConnectionGuard({clientId:c,email:team.physician,role:'clinician',grant:'medical_access'},config),careConnectionGuard({clientId:c,email:team.dietitian,role:'dietitian',grant:'nutrition_access'},config)):{sql:'0=1',args:[] as string[]};
 async function allowed(g:{sql:string;args:(string|number)[]}){return !!(await db.prepare(`SELECT CASE WHEN ${g.sql} THEN 1 ELSE 0 END allowed`).bind(...g.args).first<{allowed:number}>())?.allowed;}
 function dates(from?:string,to?:string){
  const today=todayIsrael(),a=from===undefined?shiftCalendarDay(today,-29):calendarDate(from),b=to===undefined?today:calendarDate(to);
  if(a>b||b>today||a<shiftCalendarDay(b,-365))throw new TrainingError('יש לבחור תקופה תקינה של עד 366 ימים, עד היום.');
  try{return {today,from:a,to:b,start:israelAppointmentTime(a+'T00:00'),end:israelAppointmentTime(shiftCalendarDay(b,1)+'T00:00')};}catch{throw new TrainingError('טווח התאריכים אינו תקין באזור הזמן הישראלי.');}
 }
 async function list(u:StaffIdentity,clientId:string,from?:string,to?:string):Promise<ClinicalWorkspaceBundle>{
  const viewer=role(u,clientId),range=dates(from,to),g=guard(u,clientId);
  if(!viewer&&!( !team&&owners.includes(u.email.toLowerCase())))throw deny();
  const empty:ClinicalWorkspaceBundle={viewer:'unavailable',today:range.today,from:range.from,to:range.to,canManageAppointments:false,report:null,appointments:[],limited:false};
  if(!team||!viewer||!await allowed(g))return empty;
  const pairArgs=[team.physician,team.dietitian],bounds=[range.start,range.end];
  // Counts are based on CURRENT consent and status; no reconstruction of historical status.
  const report=await db.prepare(`WITH items AS (
    SELECT kind,progress,progress_at,updated_at,due_day FROM joint_care_items
    WHERE client_id=? AND physician_email=? AND dietitian_email=? AND consent_state='shared'
   ), paths AS (
    SELECT id FROM condition_pathways WHERE client_id=? AND physician_email=? AND dietitian_email=? AND consent_state='shared'
   ), refs AS (
    SELECT updated_at,state FROM coordinated_care_referrals WHERE client_id=? AND
     ((direction='physician-to-dietitian' AND sender_email=? AND recipient_email=?) OR (direction='dietitian-to-physician' AND sender_email=? AND recipient_email=?))
    AND state IN ('shared','completed')
   )
   SELECT (SELECT count(*) FROM items WHERE kind='goal' AND progress<>'done') AS openGoals,
    (SELECT count(*) FROM items WHERE kind='task' AND progress<>'done') AS openTasks,
    (SELECT count(*) FROM items WHERE progress='needs-review') AS reviewRequests,
    (SELECT count(*) FROM paths) AS activePathways,
    (SELECT count(*) FROM items WHERE progress='done' AND julianday(progress_at)>=julianday(?) AND julianday(progress_at)<julianday(?)) AS completedItems,
    (SELECT count(*) FROM refs WHERE state='completed' AND julianday(updated_at)>=julianday(?) AND julianday(updated_at)<julianday(?)) AS completedReferrals,
    (SELECT count(*) FROM condition_pathway_checkins c JOIN paths p ON p.id=c.pathway_id WHERE c.client_id=? AND c.state='shared' AND julianday(c.created_at)>=julianday(?) AND julianday(c.created_at)<julianday(?)) AS sharedCheckins,
    (SELECT count(*) FROM items WHERE julianday(updated_at)>=julianday(?) AND julianday(updated_at)<julianday(?)) AS updatedItems,
    (SELECT min(due_day) FROM items WHERE progress<>'done') AS nextDueDay
   WHERE ${g.sql}`).bind(clientId,...pairArgs,clientId,...pairArgs,clientId,...pairArgs,...pairArgs.slice().reverse(),...bounds,...bounds,clientId,...bounds,...bounds,...g.args).first<JointPeriodReport>();
  if(!report)return empty;
  // Existing appointments only. Do not include private link, staff note, client preference, payment or reference.
  const appointments=await db.prepare(`SELECT ${columns} FROM care_appointments WHERE client_id=? AND provider='lior' AND
   (state IN ('requested','scheduled','cancel_requested','followup') OR (julianday(starts_at)>=julianday(?) AND julianday(starts_at)<julianday(?))) AND (${g.sql})
   ORDER BY CASE WHEN state IN ('requested','followup','cancel_requested') THEN 0 WHEN state='scheduled' THEN 1 ELSE 2 END,CASE WHEN state='scheduled' THEN starts_at END ASC,starts_at DESC,id LIMIT 101`).bind(clientId,...bounds,...g.args).all<NutritionAppointmentSummary>();
  if(!await allowed(g))return empty;
  return {viewer,today:range.today,from:range.from,to:range.to,report:{...report},appointments:appointments.results.slice(0,100),limited:appointments.results.length>100,canManageAppointments:viewer==='dietitian'};
 }
 return {list,async change(u:StaffIdentity,clientId:string,input:unknown,from?:string,to?:string){
  if(role(u,clientId)!=='dietitian'||!team)throw deny();
  const g=guard(u,clientId);if(!await allowed(g))throw deny();
  dates(from,to);
  const p=inputRecord(input),id=validId(p.id),version=integerField(p.version,'גרסה',1,1000000),at=new Date().toISOString();
  if(p.confirmed!==true)throw new TrainingError('נדרש אישור מפורש.');
  let set:string,values:(string|number)[],where:string,args:(string|number)[];
  if(p.action==='schedule'){
   const wall=textField(p.localTime,'מועד בישראל',16,16);
   let start:string;try{start=israelAppointmentTime(wall);}catch{throw new TrainingError('יש לבחור מועד מקומי תקין שאינו במעבר שעון.');}
   if(start<=at)throw new TrainingError('יש לבחור מועד עתידי.');
   // Only an existing request for a previously configured service; never creates,
   // prices, charges, cancels or enables a service. Preserve all private/payment fields.
   set="state='scheduled',starts_at=?,ends_at=strftime('%Y-%m-%dT%H:%M:%fZ',?, '+'||duration||' minutes')";
   values=[start,start];
   where=`state IN ('requested','scheduled','followup') AND duration BETWEEN 1 AND 480
    AND EXISTS(SELECT 1 FROM consultation_services s WHERE s.id=care_appointments.service_id AND s.provider='lior' AND s.status<>'draft' AND s.price_confirmed=1 AND s.price_agorot=care_appointments.price_agorot AND s.duration_minutes=care_appointments.duration)
    AND NOT EXISTS(SELECT 1 FROM care_appointments other WHERE other.id<>care_appointments.id AND other.provider='lior' AND other.state IN ('scheduled','cancel_requested','followup') AND julianday(other.starts_at)<julianday(?, '+'||care_appointments.duration||' minutes') AND julianday(other.ends_at)>julianday(?))`;
   args=[start,start];
  }else if(p.action==='complete'||p.action==='noShow'){
   set='state=?';values=[p.action==='complete'?'completed':'no_show'];
   where="state='scheduled' AND ends_at IS NOT NULL AND julianday(ends_at)<=julianday(?)";args=[at];
  }else throw new TrainingError('פעולה זו אינה זמינה בסביבת התיאום התזונתי.');
  const saved=await db.prepare(`UPDATE care_appointments SET ${set},version=version+1,updated_at=?
   WHERE id=? AND client_id=? AND provider='lior' AND version=? AND (${where}) AND (${g.sql}) RETURNING id`).bind(...values,at,id,clientId,version,...args,...g.args).first<{id:string}>();
  if(!saved)throw new TrainingError('המועד, פרטי השירות או ההרשאה השתנו, או שקיים מועד חופף. רעננו לפני פעולה נוספת.',409);
  return list(u,clientId,from,to);
 }};
}
