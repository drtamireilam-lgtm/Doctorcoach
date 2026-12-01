import {privateDocumentStore} from './private-document-store.ts';
import {combineCareGuards} from './care-write-guard.ts';
import {healthConsentGuard} from './consent-server.ts';
import {inputRecord,textField,integerField,validId} from './care.ts';
import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {TrainingError} from './training.ts';
import type {ConsultationContent} from './consultation-summary.ts';
import type {ConsultationActionList,ConsultationActionListItem,ConsultationPatientProgress,ConsultationTaskDocument} from './consultation-patient-progress.ts';
type Event={id:string;summary_id:string;item_id:string;revision:number;action:string;reported_done:number;documents_json:string;changed_document_id:string|null;actor_id:string;created_at:string};
type Summary={id:string;version:number;content_json:string};
const actions=(s:Summary)=>(JSON.parse(s.content_json) as ConsultationContent).actions??[];
export function consultationPatientProgressStore(db:D1Database,config:CareConfig={}){
 const docs=privateDocumentStore(db,config);
 async function access(user:StaffIdentity,target:string,write=false){
  const clientId=textField(target,'מטופל',200,1),self=user.userId===clientId;
  if(write&&!self)throw new TrainingError('רק המטופל יכול לאשר ולדווח על ביצוע.',403);
  const guard=combineCareGuards(await docs.permission(user,clientId,'medical','',write),{sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[clientId]});
  await docs.requireGuard(guard);return {clientId,self,guard};
 }
 async function context(user:StaffIdentity,target:string,appointment:string,version:number,write=false){
  const {clientId,self,guard}=await access(user,target,write),appointmentId=validId(appointment);
  const s=await db.prepare(`SELECT s.id,s.version,s.content_json FROM consultation_summary_events s JOIN care_appointments a ON a.id=s.appointment_id WHERE a.id=? AND a.client_id=? AND a.provider='tamir' AND s.state='shared' AND (${guard.sql}) ORDER BY s.version DESC LIMIT 1`).bind(appointmentId,clientId,...guard.args).first<Summary>();
  if(!s)throw new TrainingError('לא קיים סיכום ששותף.',404);if(s.version!==version)throw new TrainingError('התפרסמה גרסת סיכום חדשה. רעננו.',409);
  const current=combineCareGuards(guard,{sql:"EXISTS(SELECT 1 FROM consultation_summary_events s JOIN care_appointments a ON a.id=s.appointment_id WHERE s.id=? AND s.appointment_id=? AND a.client_id=? AND a.provider='tamir' AND s.state='shared' AND s.version=(SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=a.id AND state='shared'))",args:[s.id,appointmentId,clientId]});
  await docs.requireGuard(current);return {clientId,self,appointmentId,s,current};
 }
 const latest=(summary:string,item:string)=>db.prepare('SELECT * FROM consultation_patient_events WHERE summary_id=? AND item_id=? ORDER BY revision DESC LIMIT 1').bind(summary,item).first<Event>();
 async function get(user:StaffIdentity,target:string,appointment:string,version:number):Promise<ConsultationPatientProgress>{
  const {clientId,self,appointmentId,s,current}=await context(user,target,appointment,version);
  const rows=(await db.prepare(`SELECT e.* FROM consultation_patient_events e WHERE e.summary_id=? AND e.actor_id=? AND e.revision=(SELECT MAX(revision) FROM consultation_patient_events WHERE summary_id=e.summary_id AND item_id=e.item_id) AND (${current.sql})`).bind(s.id,clientId,...current.args).all<Event>()).results;
  const ids=[...new Set(rows.flatMap(r=>JSON.parse(r.documents_json) as string[]))],files=ids.length?(await db.prepare(`SELECT id,filename,category FROM private_documents WHERE client_id=? AND uploader_id=? AND purpose='medical' AND status='ready' AND id IN(SELECT value FROM json_each(?)) AND (${current.sql})`).bind(clientId,clientId,JSON.stringify(ids),...current.args).all<ConsultationTaskDocument>()).results:[];
  const fileMap=new Map(files.map(f=>[f.id,{id:f.id,filename:f.filename,category:f.category}])),byItem=new Map(rows.map(r=>[r.item_id,r])),ack=byItem.get('ack');
  const consent=healthConsentGuard(clientId),canRespond=self&&!!(await db.prepare(`SELECT CASE WHEN ${consent.sql} THEN 1 ELSE 0 END allowed`).bind(...consent.args).first<{allowed:number}>())?.allowed;
  const finalGuard=combineCareGuards(current,{sql:"NOT EXISTS(SELECT 1 FROM json_each(?) captured WHERE NOT EXISTS(SELECT 1 FROM private_documents d WHERE d.id=captured.value AND d.client_id=? AND d.uploader_id=? AND d.purpose='medical' AND d.status='ready'))",args:[JSON.stringify(files.map(f=>f.id)),clientId,clientId]});
  await docs.requireGuard(finalGuard);
  return {appointmentId,clientId,summaryVersion:s.version,isPatient:self,canRespond,acknowledgedAt:ack?.created_at??null,items:actions(s).map(a=>{const e=byItem.get(a.id);return {...a,revision:e?.revision??0,reportedDone:!!e?.reported_done,updatedAt:e?.created_at??null,documents:e?(JSON.parse(e.documents_json) as string[]).flatMap(id=>fileMap.has(id)?[fileMap.get(id)!]:[]):[]};})};
 }
 return {get,async list(user:StaffIdentity,target:string,focus?:string):Promise<ConsultationActionList>{
  const {clientId,guard}=await access(user,target);
  const rows=(await db.prepare(`SELECT a.id appointmentId,a.title,a.starts_at startsAt,s.version summaryVersion,
   (SELECT e.created_at FROM consultation_patient_events e WHERE e.summary_id=s.id AND e.item_id='ack' AND e.actor_id=a.client_id ORDER BY e.revision DESC LIMIT 1) acknowledgedAt,
   COALESCE(json_array_length(json_extract(s.content_json,'$.actions')),0) taskCount,
   (SELECT COUNT(*) FROM json_each(s.content_json,'$.actions') item WHERE COALESCE((SELECT e.reported_done FROM consultation_patient_events e WHERE e.summary_id=s.id AND e.item_id=json_extract(item.value,'$.id') AND e.actor_id=a.client_id ORDER BY e.revision DESC LIMIT 1),0)=1) reportedCount
   FROM consultation_summary_events s JOIN care_appointments a ON a.id=s.appointment_id WHERE a.client_id=? AND a.provider='tamir' AND s.state='shared' AND s.version=(SELECT MAX(version) FROM consultation_summary_events WHERE appointment_id=a.id AND state='shared') AND (${guard.sql}) ORDER BY CASE WHEN a.id=? THEN 0 ELSE 1 END,s.created_at DESC,a.id LIMIT 31`).bind(clientId,...guard.args,focus??'').all<ConsultationActionListItem>()).results;
  await docs.requireGuard(guard);return {items:rows.slice(0,30),limited:rows.length>30};
 },async update(user:StaffIdentity,input:unknown){
  const p=inputRecord(input),version=integerField(p.summaryVersion,'גרסת סיכום',1,1000000),revision=integerField(p.revision,'גרסת דיווח',0,1000),request=validId(p.requestId);
  if(p.action!=='acknowledge'&&p.action!=='report'&&p.action!=='attach'&&p.action!=='detach')throw new TrainingError('פעולה אינה תקינה.');
  if(p.confirmed!==true)throw new TrainingError('יש לאשר את הפעולה במפורש.');
  const action=p.action,{clientId,appointmentId,s,current}=await context(user,textField(p.clientId,'מטופל',200,1),validId(p.appointmentId),version,true);
  const item=action==='acknowledge'?'ack':validId(p.itemId);
  if(item!=='ack'&&!actions(s).some(a=>a.id===item))throw new TrainingError('המשימה אינה קיימת בסיכום ששותף.',404);
  if(action==='report'&&typeof p.done!=='boolean')throw new TrainingError('יש לבחור סטטוס דיווח.');
  const documentId=action==='attach'||action==='detach'?validId(p.documentId):null;
  const prior=await db.prepare('SELECT * FROM consultation_patient_events WHERE id=?').bind(request).first<Event>();
  if(prior){if(prior.summary_id!==s.id||prior.actor_id!==user.userId||prior.item_id!==item||prior.action!==action||prior.revision!==revision+1||prior.changed_document_id!==documentId||action==='report'&&!!prior.reported_done!==p.done)throw new TrainingError('מזהה הדיווח כבר בשימוש.',409);return get(user,clientId,appointmentId,version);}
  const prev=await latest(s.id,item);if(action==='acknowledge'&&prev)return get(user,clientId,appointmentId,version);
  if((prev?.revision??0)!==revision)throw new TrainingError('הדיווח השתנה. רעננו.',409);
  if(revision>=1000)throw new TrainingError('מכסת עדכונים הושלמה.',409);
  let files=prev?JSON.parse(prev.documents_json) as string[]:[],done=action==='acknowledge'||action==='report'&&p.done===true||action!=='report'&&!!prev?.reported_done;
  // Archived/removed documents remain in historical events but no longer occupy
  // a slot in the current editable attachment state.
  if(files.length&&action==='attach'){const ready=(await db.prepare("SELECT id FROM private_documents WHERE client_id=? AND uploader_id=? AND purpose='medical' AND status='ready' AND id IN(SELECT value FROM json_each(?))").bind(clientId,clientId,JSON.stringify(files)).all<{id:string}>()).results;const allowed=new Set(ready.map(r=>r.id));files=files.filter(id=>allowed.has(id));}
  if(action==='attach'&&documentId){if(files.includes(documentId))return get(user,clientId,appointmentId,version);if(files.length>=5)throw new TrainingError('ניתן לשייך עד 5 מסמכים לכל משימה.');files=[...files,documentId];}
  if(action==='detach'&&documentId){if(!files.includes(documentId))return get(user,clientId,appointmentId,version);files=files.filter(id=>id!==documentId);}
  const documentGuard=action==='attach'?{sql:"EXISTS(SELECT 1 FROM private_documents WHERE id=? AND client_id=? AND uploader_id=? AND purpose='medical' AND status='ready')",args:[documentId!,clientId,clientId]}:{sql:'1=1',args:[]};
  const eligible=combineCareGuards(current,documentGuard);await docs.requireGuard(eligible);
  const at=new Date().toISOString(),json=JSON.stringify(files);
  const mutation=db.prepare(`INSERT INTO consultation_patient_events(id,summary_id,item_id,revision,action,reported_done,documents_json,changed_document_id,actor_id,created_at) SELECT ?,?,?,?,?,?,?,?,?,? WHERE (${eligible.sql}) AND COALESCE((SELECT MAX(revision) FROM consultation_patient_events WHERE summary_id=? AND item_id=?),0)=? AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id=?) ON CONFLICT DO NOTHING`).bind(request,s.id,item,revision+1,action,done?1:0,json,documentId,user.userId,at,...eligible.args,s.id,item,revision,request);
  const audit=db.prepare("INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM consultation_patient_events WHERE id=? AND summary_id=? AND actor_id=? AND item_id=? AND revision=? AND action=? AND documents_json=? AND reported_done=?) ON CONFLICT DO NOTHING").bind(request,user.userId,clientId,'consultation_patient.'+action,at,request,s.id,user.userId,item,revision+1,action,json,done?1:0);
  await db.batch([mutation,audit]);const saved=await db.prepare('SELECT * FROM consultation_patient_events WHERE id=?').bind(request).first<Event>();
  if(!saved||saved.summary_id!==s.id||saved.item_id!==item||saved.revision!==revision+1||saved.actor_id!==user.userId||saved.action!==action||saved.documents_json!==json||!!saved.reported_done!==done||saved.changed_document_id!==documentId){await docs.requireGuard(eligible);throw new TrainingError('הדיווח או ההרשאות השתנו. רעננו.',409);}
  await docs.requireGuard(current);return get(user,clientId,appointmentId,version);
 }};
}
