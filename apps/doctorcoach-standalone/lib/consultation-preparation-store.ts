import {privateDocumentStore} from './private-document-store.ts';
import {combineCareGuards} from './care-write-guard.ts';
import {healthConsentGuard} from './consent-server.ts';
import {inputRecord,integerField,textField,validId} from './care.ts';
import {TrainingError} from './training.ts';
import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import type {ConsultationPreparation,PreparationContent,PreparationDocument} from './consultation-preparation.ts';

type Row={id:string;appointment_id:string;actor_id:string;version:number;changes_text:string;questions_text:string;documents_json:string;created_at:string};
export function parsePreparation(value:unknown):PreparationContent{
 const p=inputRecord(value),changes=textField(p.changes??'','עדכון לקראת הייעוץ',2000),questions=textField(p.questions??'','שאלות לייעוץ',2000);
 if(!Array.isArray(p.documentIds)||p.documentIds.length>5)throw new TrainingError('בחרו עד חמישה מסמכים מהתיק.');
 const documentIds=p.documentIds.map(validId);
 if(new Set(documentIds).size!==documentIds.length)throw new TrainingError('מסמך נבחר יותר מפעם אחת.');
 return {changes,questions,documentIds};
}
export function consultationPreparationStore(db:D1Database,config:CareConfig={}){
 const docs=privateDocumentStore(db,config);
 async function context(u:StaffIdentity,target:string,appointment:string,write=false){
  const clientId=textField(target,'מטופל',200,1),id=validId(appointment),self=u.userId===clientId;
  if(write&&!self)throw new TrainingError('רק המטופל יכול לעדכן את ההכנה.',403);
  const guard=combineCareGuards(await docs.permission(u,clientId,'medical','',write),{sql:'NOT EXISTS(SELECT 1 FROM account_deletions WHERE user_id=?)',args:[clientId]});
  await docs.requireGuard(guard);
  const a=await db.prepare(`SELECT id,state,starts_at FROM care_appointments WHERE id=? AND client_id=? AND provider='tamir' AND (${guard.sql})`).bind(id,clientId,...guard.args).first<{id:string;state:string;starts_at:string|null}>();
  await docs.requireGuard(guard);if(!a)throw new TrainingError('הייעוץ אינו זמין בתיק הזה.',404);
  const identity=combineCareGuards(guard,{sql:"EXISTS(SELECT 1 FROM care_appointments WHERE id=? AND client_id=? AND provider='tamir')",args:[id,clientId]});
  const edit=combineCareGuards(identity,healthConsentGuard(clientId),{sql:"EXISTS(SELECT 1 FROM care_appointments WHERE id=? AND client_id=? AND provider='tamir' AND state='scheduled' AND starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))",args:[id,clientId]});
  return {clientId,id,self,identity,edit};
 }
 const latest=(id:string)=>db.prepare('SELECT * FROM consultation_preparation_events WHERE appointment_id=? ORDER BY version DESC LIMIT 1').bind(id).first<Row>();
 const fileGuard=(clientId:string,ids:string[])=>({sql:"NOT EXISTS(SELECT 1 FROM json_each(?) x WHERE NOT EXISTS(SELECT 1 FROM private_documents d WHERE d.id=x.value AND d.client_id=? AND d.purpose='medical' AND d.channel='' AND d.status='ready'))",args:[JSON.stringify(ids),clientId]});
 async function get(u:StaffIdentity,target:string,appointment:string):Promise<ConsultationPreparation>{
  const {clientId,id,self,identity,edit}=await context(u,target,appointment);
  const row=await db.prepare(`SELECT * FROM consultation_preparation_events WHERE appointment_id=? AND actor_id=? AND (${identity.sql}) ORDER BY version DESC LIMIT 1`).bind(id,clientId,...identity.args).first<Row>();
  const canEdit=self&&!!(await db.prepare(`SELECT CASE WHEN ${edit.sql} THEN 1 ELSE 0 END allowed`).bind(...edit.args).first<{allowed:number}>())?.allowed;
  const content:PreparationContent={changes:row?.changes_text??'',questions:row?.questions_text??'',documentIds:row?JSON.parse(row.documents_json) as string[]:[]};
  const selected=content.documentIds;
  const files=selected.length?(await db.prepare(`SELECT id,filename,category FROM private_documents WHERE client_id=? AND purpose='medical' AND channel='' AND status='ready' AND id IN(SELECT value FROM json_each(?)) AND (${identity.sql})`).bind(clientId,JSON.stringify(selected),...identity.args).all<PreparationDocument>()).results:[];
  const available=canEdit?(await db.prepare(`SELECT id,filename,category FROM private_documents WHERE client_id=? AND purpose='medical' AND channel='' AND status='ready' AND (${edit.sql}) ORDER BY created_at DESC,id LIMIT 100`).bind(clientId,...edit.args).all<PreparationDocument>()).results:[];
  const final=combineCareGuards(identity,fileGuard(clientId,[...new Set([...files,...available].map(f=>f.id))]));
  await docs.requireGuard(final);
  await db.prepare('INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),u.userId,clientId,'consultation_preparation.read',new Date().toISOString()).run();
  await docs.requireGuard(final);
  const editable=canEdit&&!!(await db.prepare(`SELECT CASE WHEN ${edit.sql} THEN 1 ELSE 0 END allowed`).bind(...edit.args).first<{allowed:number}>())?.allowed;
  await docs.requireGuard(final);
  return {appointmentId:id,clientId,isPatient:self,canEdit:editable,version:row?.version??0,submittedAt:row?.created_at??null,content:{...content,documentIds:files.map(f=>f.id)},documents:files,availableDocuments:editable?available:[]};
 }
 return {get,async save(u:StaffIdentity,input:unknown){
  const p=inputRecord(input),version=integerField(p.version,'גרסה',0,1000000),request=validId(p.requestId),content=parsePreparation(p.content);
  if(p.confirmed!==true)throw new TrainingError('יש לאשר שיתוף עם הרופא.');
  const {clientId,id,identity,edit}=await context(u,textField(p.clientId,'מטופל',200,1),validId(p.appointmentId),true);
  const json=JSON.stringify(content.documentIds),same=(r:Row|null)=>r?.appointment_id===id&&r.actor_id===u.userId&&r.version===version+1&&r.changes_text===content.changes&&r.questions_text===content.questions&&r.documents_json===json;
  const prior=await db.prepare('SELECT * FROM consultation_preparation_events WHERE id=?').bind(request).first<Row>();
  if(prior){if(!same(prior))throw new TrainingError('מזהה השמירה כבר בשימוש.',409);await docs.requireGuard(identity);return get(u,clientId,id);}
  if(!content.changes&&!content.questions&&!content.documentIds.length&&version===0)throw new TrainingError('אין עדכון לשיתוף.');
  const guard=combineCareGuards(edit,fileGuard(clientId,content.documentIds));await docs.requireGuard(guard);
  const at=new Date().toISOString();
  const mutation=db.prepare(`INSERT INTO consultation_preparation_events(id,appointment_id,actor_id,version,changes_text,questions_text,documents_json,created_at) SELECT ?,?,?,?,?,?,?,? WHERE (${guard.sql}) AND COALESCE((SELECT MAX(version) FROM consultation_preparation_events WHERE appointment_id=?),0)=? AND NOT EXISTS(SELECT 1 FROM audit_events WHERE id=?) ON CONFLICT DO NOTHING`).bind(request,id,u.userId,version+1,content.changes,content.questions,json,at,...guard.args,id,version,request);
  const audit=db.prepare("INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM consultation_preparation_events WHERE id=? AND appointment_id=? AND actor_id=? AND version=? AND changes_text=? AND questions_text=? AND documents_json=?) ON CONFLICT DO NOTHING").bind(request,u.userId,clientId,'consultation_preparation.share',at,request,id,u.userId,version+1,content.changes,content.questions,json);
  await db.batch([mutation,audit]);const saved=await db.prepare('SELECT * FROM consultation_preparation_events WHERE id=?').bind(request).first<Row>();
  if(!same(saved)){await docs.requireGuard(guard);throw new TrainingError('ההכנה השתנתה. רעננו לפני שמירה.',409);}
  await docs.requireGuard(identity);return get(u,clientId,id);
 }};
}
