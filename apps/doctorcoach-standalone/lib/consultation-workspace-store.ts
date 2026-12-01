import {privateDocumentStore} from './private-document-store.ts';
import {passportStore} from './passport-store.ts';
import {careStore,type CareConfig} from './care-store.ts';
import {combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {asText} from './intake.ts';
import {textField,validId} from './care.ts';
import {TrainingError} from './training.ts';
import type {StaffIdentity} from './staff.ts';
import type {ConsultationContent} from './consultation-summary.ts';
import type {ConsultationWorkspaceContext} from './consultation-workspace.ts';
type Prior={id:string;appointment_id:string;title:string;starts_at:string|null;version:number;content_json:string;author_name:string;created_at:string};
export function consultationWorkspaceStore(db:D1Database,config:CareConfig={}){
 const docs=privateDocumentStore(db,config);
 return {async get(user:StaffIdentity,target:string,appointment:string):Promise<ConsultationWorkspaceContext>{
  const clientId=textField(target,'מטופל',200,1),appointmentId=validId(appointment);
  if(user.userId===clientId)throw new TrainingError('סביבת העבודה מיועדת לרופא המטפל בלבד.',403);
  const staff=await careStore(db,config).requireStaff(user);
  if(staff.role!=='clinician')throw new TrainingError('אין הרשאה לסביבת העבודה הרפואית.',403);
  const guard=combineCareGuards(await docs.permission(user,clientId,'medical'),staffRoleGuard(staff.email,'clinician',config),{sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[clientId]});
  await docs.requireGuard(guard);
  const current=await db.prepare(`SELECT id,COALESCE(starts_at,created_at) visit_at FROM care_appointments WHERE id=? AND client_id=? AND provider='tamir' AND state IN ('scheduled','completed','followup') AND (${guard.sql})`).bind(appointmentId,clientId,...guard.args).first<{id:string;visit_at:string}>();
  await docs.requireGuard(guard);if(!current)throw new TrainingError('הייעוץ אינו זמין בתיק הזה.',404);
  const identity=combineCareGuards(guard,{sql:"EXISTS(SELECT 1 FROM care_appointments WHERE id=? AND client_id=? AND provider='tamir' AND state IN ('scheduled','completed','followup') AND COALESCE(starts_at,created_at)=?)",args:[appointmentId,clientId,current.visit_at]});
  const passport=await passportStore(db,config).get(user,clientId);
  const previous=await db.prepare(`SELECT s.id,s.appointment_id,a.title,a.starts_at,s.version,s.content_json,s.author_name,s.created_at FROM consultation_summary_events s JOIN care_appointments a ON a.id=s.appointment_id WHERE a.client_id=? AND a.provider='tamir' AND a.id<>? AND COALESCE(a.starts_at,a.created_at)<? AND s.state='shared' AND s.version=(SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=a.id AND state='shared') AND (${identity.sql}) ORDER BY COALESCE(a.starts_at,a.created_at) DESC,s.created_at DESC,a.id LIMIT 1`).bind(clientId,appointmentId,current.visit_at,...identity.args).first<Prior>();
  const a=passport.answers,documents=[...passport.documents].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.id.localeCompare(b.id)).slice(0,5).map(f=>({id:f.id,filename:f.filename,category:f.category,createdAt:f.createdAt,reviewState:f.review?.state??'pending'}));
  const final=combineCareGuards(identity,{sql:"NOT EXISTS(SELECT 1 FROM json_each(?) captured WHERE NOT EXISTS(SELECT 1 FROM private_documents d WHERE d.id=captured.value AND d.client_id=? AND d.purpose='medical' AND d.channel='' AND d.status='ready'))",args:[JSON.stringify(documents.map(x=>x.id)),clientId]},...(previous?[{sql:"EXISTS(SELECT 1 FROM consultation_summary_events s JOIN care_appointments a ON a.id=s.appointment_id WHERE s.id=? AND a.client_id=? AND a.provider='tamir' AND s.state='shared' AND s.version=(SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=a.id AND state='shared') AND COALESCE(a.starts_at,a.created_at)<?)",args:[previous.id,clientId,current.visit_at]}]:[]));
  await docs.requireGuard(final);
  await db.prepare('INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),user.userId,clientId,'consultation_workspace.read',new Date().toISOString()).run();
  await docs.requireGuard(final);
  return {clientId,appointmentId,background:{age:asText(a.age),history:asText(a.medical_history),additionalHistory:asText(a.medical_history_other),medications:asText(a.medications),allergies:passport.details?.allergies??'',priorInjuries:asText(a.prior_injuries),priorSurgeries:asText(a.prior_surgeries),restrictions:asText(a.professional_restrictions),reportedDiagnosis:asText(a.diagnosis_text),updatedAt:passport.answersUpdatedAt},documents,previous:previous?{appointmentId:previous.appointment_id,title:previous.title,startsAt:previous.starts_at,summary:{version:previous.version,state:'shared',content:JSON.parse(previous.content_json) as ConsultationContent,authorName:previous.author_name,createdAt:previous.created_at}}:null};
 }};
}
