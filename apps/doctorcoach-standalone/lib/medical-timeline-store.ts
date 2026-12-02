import {privateDocumentStore} from './private-document-store.ts';
import {combineCareGuards} from './care-write-guard.ts';
import type {CareConfig} from './care-store.ts';
import type {StaffIdentity} from './staff.ts';
import {TrainingError} from './training.ts';
import {textField,validId} from './care.ts';
import type {MedicalTimeline,MedicalTimelineRecord,MedicalVisitDetails,MedicalVisitResponse} from './medical-timeline.ts';

export function medicalTimelineStore(db:D1Database,config:CareConfig={}){
 const docs=privateDocumentStore(db,config);
 const audit=(user:StaffIdentity,clientId:string,action:string)=>db.prepare('INSERT INTO audit_events(id,actor_id,subject_id,action,created_at) VALUES(?,?,?,?,?)').bind(crypto.randomUUID(),user.userId,clientId,action,new Date().toISOString()).run();
 return {
  async list(user:StaffIdentity,target:string):Promise<MedicalTimeline>{
   const clientId=textField(target,'מטופל',200,1),guard=await docs.permission(user,clientId,'medical');await docs.requireGuard(guard);
   // A single scoped snapshot of existing records. Never return clinical note bodies,
   // old shared comments, flags, payment data, private attachments or other patients.
   // D1 has a smaller compound-SELECT limit than the desktop SQLite fixture.
   // Materialize bounded groups in ONE SQL snapshot; never split authorization
   // or the read across separate statements. Each group keeps its top 301 so
   // the merged top 301 and deterministic tie ordering are unchanged.
   const rows=await db.prepare(`WITH allowed AS MATERIALIZED (SELECT ? AS client_id WHERE (${guard.sql})),
     document_rows AS MATERIALIZED (SELECT d.* FROM private_documents d JOIN allowed c ON d.client_id=c.client_id WHERE d.purpose='medical' AND d.channel='' AND d.status='ready' ORDER BY d.created_at DESC LIMIT 100),
     note_rows AS MATERIALIZED (SELECT n.* FROM care_notes n JOIN allowed c ON n.client_id=c.client_id WHERE n.kind='medical' AND n.shared=1 ORDER BY n.created_at DESC LIMIT 100),
     review_rows AS MATERIALIZED (SELECT r.* FROM medical_reviews r JOIN allowed c ON r.client_id=c.client_id ORDER BY r.updated_at DESC LIMIT 50),
     visit_events AS MATERIALIZED (
       SELECT 'visit:'||a.id AS id,'visit' AS kind,a.id AS recordId,COALESCE(a.starts_at,a.created_at) AS at,a.title AS label,a.state AS state,'' AS actor FROM care_appointments a JOIN allowed c ON a.client_id=c.client_id WHERE a.provider='tamir'
       UNION ALL SELECT 'consultation-summary:'||a.id,'consultation_summary',a.id,s.created_at,a.title,'shared',s.author_name FROM care_appointments a JOIN allowed c ON a.client_id=c.client_id JOIN consultation_summary_events s ON s.appointment_id=a.id AND s.state='shared' AND s.version=(SELECT MAX(v.version) FROM consultation_summary_events v WHERE v.appointment_id=a.id AND v.state='shared') WHERE a.provider='tamir'
       ORDER BY at DESC,id LIMIT 301),
     document_events AS MATERIALIZED (
       SELECT 'document:'||d.id AS id,'document_upload' AS kind,d.id AS recordId,d.created_at AS at,d.filename AS label,'' AS state,d.uploader_name AS actor FROM document_rows d
       UNION ALL SELECT 'document-review:'||e.id,'document_review',d.id,e.created_at,d.filename,e.state,e.reviewer_name FROM document_review_events e JOIN document_rows d ON d.id=e.document_id
       ORDER BY at DESC,id LIMIT 301),
     review_events AS MATERIALIZED (
       SELECT 'recommendation:'||n.id AS id,'recommendation' AS kind,n.id AS recordId,n.created_at AS at,'' AS label,'' AS state,n.author_name AS actor FROM note_rows n
       UNION ALL SELECT 'review-request:'||r.id,'review_request',r.id,r.created_at,'',r.state,'' FROM review_rows r
       UNION ALL SELECT 'review-response:'||r.id,'review_response',r.id,r.updated_at,'',r.state,COALESCE(r.reviewer,'') FROM review_rows r WHERE length(trim(r.response))>0
       ORDER BY at DESC,id LIMIT 301),
     background_events AS MATERIALIZED (
       SELECT 'background:'||u.user_id AS id,'background' AS kind,u.user_id AS recordId,u.updated_at AS at,'' AS label,'' AS state,'' AS actor FROM user_intakes u JOIN allowed c ON u.user_id=c.client_id
       UNION ALL SELECT 'injury:'||w.id,'injury',w.id,w.updated_at,'','','' FROM wellness_records w JOIN allowed c ON w.client_id=c.client_id WHERE w.kind='episode'
       ORDER BY at DESC,id LIMIT 301),
     events AS (
       SELECT * FROM visit_events UNION ALL SELECT * FROM document_events UNION ALL SELECT * FROM review_events UNION ALL SELECT * FROM background_events
     ) SELECT id,kind,recordId,at,label,state,actor FROM events ORDER BY at DESC,id LIMIT 301`).bind(clientId,...guard.args).all<MedicalTimelineRecord>();
   const events=rows.results.slice(0,300);
   const ids=[...new Set(events.filter(e=>e.kind==='document_upload'||e.kind==='document_review').map(e=>e.recordId))];
   const final=combineCareGuards(guard,{sql:"NOT EXISTS(SELECT 1 FROM json_each(?) x WHERE NOT EXISTS(SELECT 1 FROM private_documents d WHERE d.id=x.value AND d.client_id=? AND d.purpose='medical' AND d.channel='' AND d.status='ready'))",args:[JSON.stringify(ids),clientId]});
   await docs.requireGuard(final);await audit(user,clientId,'medical_timeline.read');await docs.requireGuard(final);
   return {clientId,events,limited:rows.results.length>300};
  },
  async visit(user:StaffIdentity,target:string,appointmentId:string):Promise<MedicalVisitResponse>{
   const clientId=textField(target,'מטופל',200,1),id=validId(appointmentId),guard=await docs.permission(user,clientId,'medical');await docs.requireGuard(guard);
   // These are the same team update and response that the existing appointment card exposes.
   const visit=await db.prepare(`SELECT id,title,state,starts_at AS startsAt,created_at AS createdAt,staff_note AS staffNote,feedback_response AS feedbackResponse FROM care_appointments WHERE id=? AND client_id=? AND provider='tamir' AND (${guard.sql})`).bind(id,clientId,...guard.args).first<MedicalVisitDetails>();
   await docs.requireGuard(guard);if(!visit)throw new TrainingError('הייעוץ אינו זמין בתיק הזה.',404);
   await audit(user,clientId,'medical_timeline.visit');await docs.requireGuard(guard);return {clientId,visit};
  },
 };
}
