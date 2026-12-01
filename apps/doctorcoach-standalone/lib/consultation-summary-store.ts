import {followupTaskWrites} from './followup-task-write.ts';
import {careStore,type CareConfig} from './care-store.ts';
import {privateDocumentStore} from './private-document-store.ts';
import {combineCareGuards,staffRoleGuard} from './care-write-guard.ts';
import {inputRecord,integerField,textField,validId} from './care.ts';
import {TrainingError} from './training.ts';
import type {StaffIdentity} from './staff.ts';
import {consultationFields,emptyConsultation,consultationFilled,canDraftConsultation,canShareConsultation,type ConsultationContent,type ConsultationSnapshot,type ConsultationSummary} from './consultation-summary.ts';

type AppointmentTarget={id:string;title:string;clientName:string;state:string;startsAt:string|null;clientId:string};
type Row={id:string;version:number;state:'draft'|'shared';content_json:string;author_id:string;author_name:string;created_at:string};
const snapshot=(row:Row|null):ConsultationSnapshot|null=>row?{version:row.version,state:row.state,content:JSON.parse(row.content_json) as ConsultationContent,authorName:row.author_name,createdAt:row.created_at}:null;
export function parseConsultationContent(input:unknown):ConsultationContent{
 const p=inputRecord(input),out=emptyConsultation();
 for(const f of consultationFields)out[f.key]=textField(p[f.key]??'',f.he,4000);
 const day=textField(p.followupDate??'','מועד מעקב',10);
 if(day&&(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day+'T12:00:00Z'))||new Date(day+'T12:00:00Z').toISOString().slice(0,10)!==day||day<'2000-01-01'||day>'2100-12-31'))throw new TrainingError('בחרו מועד מעקב תקין.');
 out.followupDate=day;
 if(p.actions!==undefined){if(!Array.isArray(p.actions)||p.actions.length>12)throw new TrainingError('ניתן לבחור עד 12 משימות למטופל.');const ids=new Set<string>();const actions=p.actions.map(value=>{const action=inputRecord(value),id=validId(action.id),title=textField(action.title,'הנחיה למטופל',300,2);if(ids.has(id))throw new TrainingError('מזהה משימה כפול.');ids.add(id);const dueDay=textField(action.dueDay??'','מועד יעד למשימה',10);if(dueDay&&(!/^\d{4}-\d{2}-\d{2}$/.test(dueDay)||!Number.isFinite(Date.parse(dueDay+'T12:00:00Z'))||new Date(dueDay+'T12:00:00Z').toISOString().slice(0,10)!==dueDay||dueDay<'2000-01-01'||dueDay>'2100-12-31'))throw new TrainingError('בחרו מועד יעד תקין למשימה.');return {id,title,...(dueDay?{dueDay}:{})};});if(actions.length)out.actions=actions;}
 return out;
}
export function consultationSummaryStore(db:D1Database,config:CareConfig={}){
 const care=careStore(db,config),docs=privateDocumentStore(db,config);
 const audit=(user:StaffIdentity,clientId:string,action:string)=>db.prepare('INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),user.userId,clientId,action,new Date().toISOString()).run();
 async function context(user:StaffIdentity,target:string,appointmentId:string,write=false){
  const clientId=textField(target,'מטופל',200,1),id=validId(appointmentId),self=user.userId===clientId;
  if(write&&self)throw new TrainingError('סיכום ייעוץ ניתן לכתיבה על ידי רופא מורשה בלבד.',403);
  const guard=await docs.permission(user,clientId,'medical','',write);await docs.requireGuard(guard);
  const a=await db.prepare(`SELECT id,title,client_name AS clientName,state,starts_at AS startsAt,client_id AS clientId FROM care_appointments WHERE id=? AND client_id=? AND provider='tamir' AND (${guard.sql})`).bind(id,clientId,...guard.args).first<AppointmentTarget>();
  await docs.requireGuard(guard);if(!a)throw new TrainingError('הייעוץ אינו זמין בתיק הזה.',404);
  const identity=combineCareGuards(guard,{sql:"EXISTS(SELECT 1 FROM care_appointments WHERE id=? AND client_id=? AND provider='tamir')",args:[id,clientId]});
  return {a,self,guard:identity};
 }
 async function get(user:StaffIdentity,clientId:string,id:string):Promise<ConsultationSummary>{
  const {a,self,guard}=await context(user,clientId,id);
  // The patient query never reads or reveals the draft state, version or content.
  let shared:Row|null=null,latest:Row|null=null;
  if(self){shared=await db.prepare(`SELECT * FROM consultation_summary_events WHERE appointment_id=? AND state='shared' AND (${guard.sql}) ORDER BY version DESC LIMIT 1`).bind(a.id,...guard.args).first<Row>();}
  else{
   // The current editor and last shared snapshot must describe the same read snapshot.
   const rows=(await db.prepare(`SELECT * FROM consultation_summary_events WHERE appointment_id=? AND (version=(SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=?) OR (state='shared' AND version=(SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=? AND state='shared'))) AND (${guard.sql}) ORDER BY version DESC`).bind(a.id,a.id,a.id,...guard.args).all<Row>()).results;
   latest=rows[0]??null;shared=rows.find(r=>r.state==='shared')??null;
  }
  await docs.requireGuard(guard);await audit(user,a.clientId,'consultation_summary.read');await docs.requireGuard(guard);
  return {clientId:a.clientId,appointment:{id:a.id,title:a.title,clientName:a.clientName,state:a.state,startsAt:a.startsAt},canEdit:!self&&canDraftConsultation(a.state),canShare:!self&&canShareConsultation(a.state),...(!self?{editor:{version:latest?.version??0,latest:snapshot(latest)}}:{}),shared:snapshot(shared)};
 }
 return {get,async ensureFollowup(user:StaffIdentity,clientId:string,id:string){
  const {a,guard}=await context(user,clientId,id,true),staff=await care.requireStaff(user);
  if(staff.role!=='clinician')throw new TrainingError('רק הרופא יכול ליצור מעקב.',403);
  const role=staffRoleGuard(staff.email,'clinician',config),permission=combineCareGuards(guard,role);
  const shared=await db.prepare("SELECT * FROM consultation_summary_events WHERE appointment_id=? AND state='shared' ORDER BY version DESC LIMIT 1").bind(a.id).first<Row>();
  const due=snapshot(shared)?.content.followupDate;
  if(!shared||!due)throw new TrainingError('לא קיים מועד מעקב בסיכום ששיתפת.',409);
  const current=combineCareGuards(permission,{sql:"EXISTS(SELECT 1 FROM consultation_summary_events WHERE id=? AND appointment_id=? AND state='shared' AND version=(SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=? AND state='shared'))",args:[shared.id,a.id,a.id]});
  await docs.requireGuard(current);
  await db.batch(followupTaskWrites(db,{appointmentId:a.id,clientId:a.clientId,actor:user,doctorEmail:staff.email,at:new Date().toISOString(),due,guard:current,changed:false,medical:true,config}));
  await docs.requireGuard(current);return {ok:true};
 },async save(user:StaffIdentity,payload:unknown){
  const p=inputRecord(payload),id=validId(p.appointmentId),clientId=textField(p.clientId,'מטופל',200,1),version=integerField(p.version,'גרסה',0,1000000),request=validId(p.requestId);
  if(p.state!=='draft'&&p.state!=='shared')throw new TrainingError('בחרו שמירת טיוטה או שיתוף.');
  const state=p.state,content=parseConsultationContent(p.content),json=JSON.stringify(content);
  if(state==='shared'&&(p.confirmed!==true||!consultationFilled(content)))throw new TrainingError('יש להזין סיכום ולאשר במפורש את שיתופו עם המטופל.');
  const {a,guard}=await context(user,clientId,id,true),staff=await care.requireStaff(user);
  if(staff.role!=='clinician')throw new TrainingError('סיכום ייעוץ זמין לרופא מורשה בלבד.',403);
  const role=staffRoleGuard(staff.email,'clinician',config);
  const permission=combineCareGuards(guard,role);
  const prior=await db.prepare('SELECT * FROM consultation_summary_events WHERE id=? AND appointment_id=?').bind(request,id).first<Row>();
  if(prior){if(prior.version!==version+1||prior.state!==state||prior.content_json!==json||prior.author_id!==user.userId)throw new TrainingError('מזהה השמירה כבר בשימוש.',409);await docs.requireGuard(permission);return get(user,clientId,id);}
  if(!canDraftConsultation(a.state)||state==='shared'&&!canShareConsultation(a.state))throw new TrainingError('אפשר לשתף סיכום רק לאחר שהייעוץ סומן כבוצע או למעקב.',409);
  const eligible=combineCareGuards(permission,{sql:`EXISTS(SELECT 1 FROM care_appointments WHERE id=? AND client_id=? AND provider='tamir' AND state IN (${state==='shared'?"'completed','followup'":"'scheduled','completed','followup'"}))`,args:[id,clientId]});
  await docs.requireGuard(eligible);
  const at=new Date().toISOString();
  const mutation=db.prepare(`INSERT INTO consultation_summary_events(id,appointment_id,version,state,content_json,author_id,author_name,created_at) SELECT ?,?,?,?,?,?,?,? WHERE (${eligible.sql}) AND COALESCE((SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=?),0)=? AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id=?) ON CONFLICT DO NOTHING`).bind(request,id,version+1,state,json,user.userId,staff.name,at,...eligible.args,id,version,request);
  const event=db.prepare("INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM consultation_summary_events WHERE id=? AND appointment_id=? AND version=? AND author_id=? AND content_json=? AND state=?) ON CONFLICT DO NOTHING").bind(request,user.userId,clientId,'consultation_summary.'+state,at,request,id,version+1,user.userId,json,state);
  const previous=state==='shared'?await db.prepare("SELECT content_json FROM consultation_summary_events WHERE appointment_id=? AND state='shared' AND version<=? ORDER BY version DESC LIMIT 1").bind(id,version).first<{content_json:string}>():null;
  const oldDate=previous?(JSON.parse(previous.content_json) as ConsultationContent).followupDate:'';
  const written=combineCareGuards(eligible,{sql:"EXISTS(SELECT 1 FROM consultation_summary_events WHERE id=? AND appointment_id=? AND version=? AND author_id=? AND content_json=? AND state='shared' AND version=(SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=? AND state='shared'))",args:[request,id,version+1,user.userId,json,id]});
  const tasks=state==='shared'&&(content.followupDate||oldDate)?followupTaskWrites(db,{appointmentId:id,clientId,actor:user,doctorEmail:staff.email,at,due:content.followupDate||null,guard:written,changed:oldDate!==content.followupDate,medical:true,config}):[];
  await db.batch([mutation,event,...tasks]);
  const saved=await db.prepare('SELECT * FROM consultation_summary_events WHERE id=? AND appointment_id=?').bind(request,id).first<Row>();
  if(!saved||saved.version!==version+1||saved.state!==state||saved.content_json!==json||saved.author_id!==user.userId){await docs.requireGuard(eligible);throw new TrainingError('סיכום הייעוץ השתנה. רעננו לפני שמירה.',409);}
  await docs.requireGuard(permission);return get(user,clientId,id);
 }};
}


