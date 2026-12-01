import {careStore,type CareConfig} from './care-store.ts';
import {careConnectionGuard,staffRoleGuard,combineCareGuards} from './care-write-guard.ts';
import {healthConsentGuard} from './consent-server.ts';
import {israelDay} from './workout-context.ts';
import {TrainingError} from './training.ts';
import type {StaffIdentity} from './staff.ts';
import type {ConsultationReminders,OpenConsultationTask} from './consultation-reminders.ts';
const due="NULLIF(json_extract(item.value,'$.dueDay'),'')";
const pending=`FROM consultation_summary_events s JOIN care_appointments a ON a.id=s.appointment_id JOIN json_each(s.content_json,'$.actions') item
 WHERE a.provider='tamir' AND s.state='shared' AND s.version=(SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=a.id AND state='shared')
 AND NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=a.client_id)
 AND COALESCE((SELECT e.reported_done FROM consultation_patient_events e WHERE e.summary_id=s.id AND e.item_id=json_extract(item.value,'$.id') AND e.actor_id=a.client_id ORDER BY e.revision DESC LIMIT 1),0)=0`;
export function consultationRemindersStore(db:D1Database,config:CareConfig={}){
 return {
 async list(user:StaffIdentity,overdue=false,now=new Date()):Promise<ConsultationReminders>{
  const today=israelDay(now.toISOString());
  const self={sql:'a.client_id=?',args:[user.userId]};
  let guard:{sql:string;args:(string|number)[]}=self;
  if(overdue){
   const staff=await careStore(db,config).requireStaff(user);
   if(staff.role!=='clinician')throw new TrainingError('אין הרשאה למשימות רפואיות.',403);
   const connection=careConnectionGuard({clientId:'placeholder',email:staff.email,role:'clinician',scope:'care',grant:'medical_access'},config);
   const health=healthConsentGuard('placeholder');
   guard=combineCareGuards(staffRoleGuard(staff.email,'clinician',config),{sql:connection.sql.replace('c.client_id=?','c.client_id=a.client_id'),args:connection.args.slice(1)},{sql:health.sql.replaceAll('user_id=?','user_id=a.client_id'),args:health.args.filter((_,i)=>i%3!==1)});
  }
  const query=`SELECT a.id appointmentId,a.client_id clientId,a.client_name clientName,json_extract(item.value,'$.id') itemId,json_extract(item.value,'$.title') title,${due} dueDay,s.version summaryVersion ${pending} AND (${guard.sql}) ${overdue?`AND ${due}<?`:''} ORDER BY CASE WHEN ${due} IS NULL THEN 1 ELSE 0 END,${due},a.id,item.key LIMIT 51`;
  const rows=(await db.prepare(query).bind(...guard.args,...(overdue?[today]:[])).all<OpenConsultationTask>()).results;
  return {ownerId:user.userId,today,items:rows.slice(0,50),limited:rows.length>50};
 },
 async dueCount(userId:string,now=new Date()){
  const consent=healthConsentGuard(userId),today=israelDay(now.toISOString());
  const row=await db.prepare(`SELECT COUNT(*) n ${pending} AND a.client_id=? AND ${due}<=? AND (${consent.sql})`).bind(userId,today,...consent.args).first<{n:number}>();
  return {today,n:row?.n??0};
 }
 };
}
